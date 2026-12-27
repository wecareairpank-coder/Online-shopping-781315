import dotenv from 'dotenv';
import crypto from 'crypto';
import express, { NextFunction, Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  ALL_PAYMENT_METHODS,
  computeOrderTotals,
  CURRENCY_CODE,
  DEFAULT_STORE_SETTINGS,
  isSafeImageUrl,
  OrderItemInput,
  SEED_PRODUCTS,
} from './src/catalog/pricing.ts';
import type {
  BankRefundDetails,
  OrderFulfillmentStatus,
  OrderRecord,
  Product,
  ProductCategory,
  ProductReview,
  ProductStats,
  RazorpayMethod,
  ReferralRecord,
  ResellerBlockRecord,
  ResellerOrderRecord,
  ReturnRequestStatus,
  SavedAddressRecord,
  StoreNotification,
  StoreSettings,
  UserProfileRecord,
  WalletRecord,
  WithdrawalRequest,
} from './src/types.ts';
import {
  sanitizeVariantImageIndex,
  sanitizeVariantImageIndices,
} from './src/utils/variantAndDelivery.ts';
import { validateCountryBankDetails } from './src/utils/bankValidation.ts';
import { sanitizeSizes } from './src/utils/sizeHelpers.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DATA_DIR = path.resolve(__dirname, 'data');
const STORE_FILE = path.resolve(DATA_DIR, 'store.json');
const UPLOADS_DIR = path.resolve(__dirname, 'uploads');

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(UPLOADS_DIR, { recursive: true });

interface ServerShortLinkRecord {
  code: string;
  ownerId: string;
  productId: string;
  resellerId?: string;
  marginInr?: number;
  resellerName?: string;
  createdAt: string;
}

interface PersistedStore {
  adminHash: string | null;
  products: Product[];
  settings: StoreSettings;
  orders: OrderRecord[];
  productStats: Record<string, ProductStats>;
  reviews: Record<string, ProductReview[]>;
  reviewRewards: Record<string, { claimedAt: string; userId: string }>;
  wishlists: Record<string, string[]>;
  addresses: Record<string, SavedAddressRecord[]>;
  notifications: StoreNotification[];
  wallets: Record<string, WalletRecord>;
  referrals: ReferralRecord[];
  withdrawals: WithdrawalRequest[];
  resellerOrders: ResellerOrderRecord[];
  userProfiles: Record<string, UserProfileRecord>;
  resellerBlocks: Record<string, ResellerBlockRecord>;
  bankAccountLocks: Record<string, { ownerId: string; lockedAt: string }>;
  shortLinks: Record<string, ServerShortLinkRecord>;
}

function emptyStoreDefaults(): PersistedStore {
  return {
    adminHash: null,
    products: SEED_PRODUCTS,
    settings: DEFAULT_STORE_SETTINGS,
    orders: [],
    productStats: {},
    reviews: {},
    reviewRewards: {},
    wishlists: {},
    addresses: {},
    notifications: [],
    wallets: {},
    referrals: [],
    withdrawals: [],
    resellerOrders: [],
    userProfiles: {},
    resellerBlocks: {},
    bankAccountLocks: {},
    shortLinks: {},
  };
}

function loadStore(): PersistedStore {
  const defaults = emptyStoreDefaults();
  try {
    if (fs.existsSync(STORE_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(STORE_FILE, 'utf8')) as Partial<PersistedStore>;
      return {
        adminHash: typeof parsed.adminHash === 'string' ? parsed.adminHash : null,
        products: Array.isArray(parsed.products) ? parsed.products : defaults.products,
        settings: {
          ...DEFAULT_STORE_SETTINGS,
          ...(parsed.settings ?? {}),
          codEnabled:
            typeof parsed.settings?.codEnabled === 'boolean'
              ? parsed.settings.codEnabled
              : DEFAULT_STORE_SETTINGS.codEnabled,
        },
        orders: Array.isArray(parsed.orders) ? parsed.orders : [],
        productStats:
          parsed.productStats && typeof parsed.productStats === 'object' ? parsed.productStats : {},
        reviews: parsed.reviews && typeof parsed.reviews === 'object' ? parsed.reviews : {},
        reviewRewards:
          parsed.reviewRewards && typeof parsed.reviewRewards === 'object' ? parsed.reviewRewards : {},
        wishlists: parsed.wishlists && typeof parsed.wishlists === 'object' ? parsed.wishlists : {},
        addresses: parsed.addresses && typeof parsed.addresses === 'object' ? parsed.addresses : {},
        notifications: Array.isArray(parsed.notifications) ? parsed.notifications : [],
        wallets: parsed.wallets && typeof parsed.wallets === 'object' ? parsed.wallets : {},
        referrals: Array.isArray(parsed.referrals) ? parsed.referrals : [],
        withdrawals: Array.isArray(parsed.withdrawals) ? parsed.withdrawals : [],
        resellerOrders: Array.isArray(parsed.resellerOrders) ? parsed.resellerOrders : [],
        userProfiles:
          parsed.userProfiles && typeof parsed.userProfiles === 'object' ? parsed.userProfiles : {},
        resellerBlocks:
          parsed.resellerBlocks && typeof parsed.resellerBlocks === 'object' ? parsed.resellerBlocks : {},
        bankAccountLocks:
          parsed.bankAccountLocks && typeof parsed.bankAccountLocks === 'object'
            ? parsed.bankAccountLocks
            : {},
        shortLinks:
          parsed.shortLinks && typeof parsed.shortLinks === 'object' ? parsed.shortLinks : {},
      };
    }
  } catch (err) {
    console.error('Failed to read store.json, initializing defaults:', err);
  }
  return defaults;
}

let store: PersistedStore = loadStore();

function saveStore(): void {
  const tmpFile = `${STORE_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(store, null, 2), 'utf8');
  fs.renameSync(tmpFile, STORE_FILE);
}

// Scrypt password hashing helpers
function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

function getEnvAdminPassword(): string | null {
  const raw = process.env.ADMIN_PASSWORD?.trim() ?? '';
  return raw.length > 0 ? raw : null;
}

function checkAdminPassword(password: string): boolean {
  const envPass = getEnvAdminPassword();
  if (envPass) {
    const a = Buffer.from(password, 'utf8');
    const b = Buffer.from(envPass, 'utf8');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  }
  if (store.adminHash) {
    return verifyPassword(password, store.adminHash);
  }
  return false;
}

// In-memory Bearer session store (never persisted to localStorage)
const adminSessions = new Map<string, number>();
const SESSION_TTL_MS = 1000 * 60 * 60 * 12;

function createSessionToken(): string {
  const token = crypto.randomBytes(32).toString('hex');
  adminSessions.set(token, Date.now() + SESSION_TTL_MS);
  return token;
}

function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Admin sign-in required.' });
    return;
  }
  const token = auth.slice(7).trim();
  const expiresAt = adminSessions.get(token);
  if (!expiresAt || Date.now() > expiresAt) {
    adminSessions.delete(token);
    res.status(401).json({ error: 'Session expired. Please sign in again.' });
    return;
  }
  next();
}

function getRazorpayCredentials(): { keyId: string; keySecret: string } | null {
  const keyId = process.env.RAZORPAY_KEY_ID?.trim() ?? '';
  const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim() ?? '';
  if (!keyId || !keySecret) {
    return null;
  }
  return { keyId, keySecret };
}

function validateItems(raw: unknown): OrderItemInput[] {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 50) {
    throw new Error('Order must contain between 1 and 50 line items.');
  }
  return raw.map((entry) => {
    if (!entry || typeof entry !== 'object') {
      throw new Error('Invalid cart item payload.');
    }
    const candidate = entry as Record<string, unknown>;
    const productId = typeof candidate.productId === 'string' ? candidate.productId.trim() : '';
    const variant = typeof candidate.variant === 'string' ? candidate.variant.trim().slice(0, 80) : '';
    const quantity = Number(candidate.quantity);
    const rawMargin = Number(candidate.resellerMarginInr);
    const resellerMarginInr =
      Number.isFinite(rawMargin) && rawMargin > 0
        ? Math.min(Math.round(rawMargin), 50000)
        : undefined;
    if (!productId || !variant || !Number.isInteger(quantity) || quantity < 1 || quantity > 20) {
      throw new Error('Invalid item details.');
    }
    return { productId, variant, quantity, resellerMarginInr };
  });
}

function validateCustomer(raw: unknown): {
  fullName: string;
  email: string;
  phone: string;
  country: string;
} {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Customer details are required.');
  }
  const c = raw as Record<string, unknown>;
  const fullName = typeof c.fullName === 'string' ? c.fullName.trim() : '';
  const email = typeof c.email === 'string' ? c.email.trim() : '';
  const phone = typeof c.phone === 'string' ? c.phone.replace(/\D/g, '') : '';
  const rawCountry = typeof c.country === 'string' ? c.country.trim().toUpperCase().slice(0, 10) : 'IN';
  const country = /^[A-Z]{2,10}$/.test(rawCountry) ? rawCountry : 'IN';
  if (fullName.length < 2 || fullName.length > 100) {
    throw new Error('Please enter a valid full name.');
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('Please enter a valid email address.');
  }
  if (phone.length < 7 || phone.length > 15) {
    throw new Error('Please enter a valid phone number (with country code).');
  }
  return { fullName, email, phone, country };
}

function validateProductPayload(raw: unknown, existingId?: string): Product {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Invalid product payload.');
  }
  const p = raw as Record<string, unknown>;
  const name = typeof p.name === 'string' ? p.name.trim().slice(0, 90) : '';
  const subtitle = typeof p.subtitle === 'string' ? p.subtitle.trim().slice(0, 120) : '';
  const description = typeof p.description === 'string' ? p.description.trim().slice(0, 1200) : '';
  const category = (
    typeof p.category === 'string'
      ? p.category.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, 40)
      : ''
  ) as Exclude<ProductCategory, 'All'>;
  const priceInr = Math.round(Number(p.priceInr));
  const rawMrp = p.mrpInr !== undefined && p.mrpInr !== null && p.mrpInr !== '' ? Math.round(Number(p.mrpInr)) : undefined;
  const availability = p.availability === 'Limited Run' ? 'Limited Run' : 'In Stock';
  const rawStock =
    p.stockQuantity !== undefined && p.stockQuantity !== null && p.stockQuantity !== ''
      ? Math.floor(Number(p.stockQuantity))
      : undefined;
  const stockQuantity =
    rawStock !== undefined && Number.isFinite(rawStock) && rawStock >= 0 && rawStock <= 1000000
      ? rawStock
      : undefined;
  const isDigital = category === 'Gift' && Boolean(p.isDigital);

  if (name.length < 2) throw new Error('Product name must be at least 2 characters.');
  if (!category || category.toLowerCase() === 'all') {
    throw new Error('Please choose or type a valid category name.');
  }
  if (!Number.isFinite(priceInr) || priceInr < 1 || priceInr > 1000000) {
    throw new Error('Price must be between ₹1 and ₹10,00,000.');
  }

  let mrpInr: number | undefined;
  if (rawMrp !== undefined) {
    if (!Number.isFinite(rawMrp) || rawMrp < priceInr || rawMrp > 2000000) {
      throw new Error('MRP must be equal to or higher than the selling price.');
    }
    if (rawMrp > priceInr) {
      mrpInr = rawMrp;
    }
  }

  const rawVariants = Array.isArray(p.variants) ? p.variants : [];
  const variants = rawVariants
    .map((v) =>
      typeof v === 'string'
        ? v.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, 50)
        : ''
    )
    .filter(Boolean)
    .slice(0, 20);
  if (variants.length === 0) {
    variants.push('Standard');
  }

  const rawImages: unknown[] = Array.isArray(p.images) ? p.images : [];
  const images: string[] = [];
  for (const candidate of rawImages) {
    if (typeof candidate !== 'string') continue;
    const trimmed = candidate.trim();
    if (!trimmed) continue;
    if (!isSafeImageUrl(trimmed)) {
      throw new Error('All image URLs must be uploaded images or valid https:// links.');
    }
    if (!images.includes(trimmed)) {
      images.push(trimmed);
    }
    if (images.length >= 30) break;
  }

  if (images.length === 0 && typeof p.imageUrl === 'string' && p.imageUrl.trim().length > 0) {
    const candidate = p.imageUrl.trim();
    if (!isSafeImageUrl(candidate)) {
      throw new Error('Image URL must be an uploaded image or a valid https:// link.');
    }
    images.push(candidate);
  }

  const imageUrl = images[0];

  const rawVideoUrl = typeof p.videoUrl === 'string' ? p.videoUrl.trim() : '';
  let videoUrl: string | undefined;
  if (rawVideoUrl) {
    if (
      (rawVideoUrl.startsWith('data:video/') && rawVideoUrl.length <= 750_000) ||
      rawVideoUrl.startsWith('./assets/') ||
      rawVideoUrl.startsWith('/assets/') ||
      rawVideoUrl.startsWith('https://') ||
      rawVideoUrl.startsWith('http://')
    ) {
      videoUrl = rawVideoUrl;
    } else {
      throw new Error('Video URL must be a valid https:// link or a short uploaded video clip.');
    }
  }

  const rawSpecs = Array.isArray(p.specs) ? p.specs : [];
  const specs = rawSpecs
    .map((s) => {
      if (!s || typeof s !== 'object') return null;
      const obj = s as Record<string, unknown>;
      const label = typeof obj.label === 'string' ? obj.label.trim().slice(0, 40) : '';
      const value = typeof obj.value === 'string' ? obj.value.trim().slice(0, 120) : '';
      return label && value ? { label, value } : null;
    })
    .filter((x): x is { label: string; value: string } => Boolean(x))
    .slice(0, 10);

  const id = existingId || `kora-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`;

  const sizes = sanitizeSizes(p.sizes, category);

  const rawTargetMarket = p.targetMarket;
  const targetMarket =
    rawTargetMarket === 'india' ||
    rawTargetMarket === 'international' ||
    rawTargetMarket === 'both'
      ? rawTargetMarket
      : undefined;

  return {
    id,
    name,
    category,
    subtitle: subtitle || `${category} collection`,
    description: description || `${name} available for online payment via Razorpay or Cash on Delivery.`,
    priceInr,
    mrpInr,
    variants,
    sizes: sizes.length > 0 ? sizes : undefined,
    variantImageIndex: sanitizeVariantImageIndex(
      p.variantImageIndex as Record<string, unknown> | undefined,
      variants,
      Array.isArray(images) ? images.length : 0
    ),
    variantImageIndices: sanitizeVariantImageIndices(
      p.variantImageIndices as Record<string, unknown> | undefined,
      variants,
      Array.isArray(images) ? images.length : 0
    ),
    specs,
    imageUrl,
    images,
    videoUrl,
    imageAlt: name,
    availability,
    targetMarket,
    codAvailable:
      targetMarket === 'international'
        ? false
        : typeof p.codAvailable === 'boolean'
          ? p.codAvailable
          : undefined,
    stockQuantity,
    isDigital,
  };
}

function detectImageExtension(buf: Buffer, declaredType: string): 'jpg' | 'png' | 'webp' | null {
  if (declaredType === 'image/jpeg' && buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'jpg';
  }
  if (
    declaredType === 'image/png' &&
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47
  ) {
    return 'png';
  }
  if (
    declaredType === 'image/webp' &&
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'webp';
  }
  return null;
}

const app = express();
app.use(express.json({ limit: '16mb' }));

app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

// Public catalog & settings
app.get('/api/catalog', (_req: Request, res: Response) => {
  res.json({
    products: store.products,
    settings: store.settings,
  });
});

// Serve safely confined uploaded images
app.get('/api/uploads/:filename', (req: Request, res: Response) => {
  const filename = String(req.params.filename || '');
  if (!/^[a-f0-9-]+\.(jpg|png|webp)$/i.test(filename)) {
    res.status(400).end();
    return;
  }
  const resolved = path.resolve(UPLOADS_DIR, filename);
  if (!resolved.startsWith(UPLOADS_DIR + path.sep) || !fs.existsSync(resolved)) {
    res.status(404).end();
    return;
  }
  res.sendFile(resolved);
});

// Public Razorpay runtime config (never exposes RAZORPAY_KEY_SECRET)
app.get('/api/razorpay/config', (_req: Request, res: Response) => {
  const creds = getRazorpayCredentials();
  res.json({
    configured: Boolean(creds),
    keyId: creds ? creds.keyId : null,
    currency: CURRENCY_CODE,
    codEnabled: Boolean(store.settings.codEnabled),
    enabledPaymentMethods: store.settings.enabledPaymentMethods,
  });
});

// Create a Razorpay order using server-calculated totals from live store catalog
app.post('/api/razorpay/create-order', async (req: Request, res: Response) => {
  try {
    const items = validateItems(req.body?.items);
    const customer = validateCustomer(req.body?.customer);
    const promoCode = typeof req.body?.promoCode === 'string' ? req.body.promoCode.trim().slice(0, 32) : '';
    const displayCurrency =
      typeof req.body?.displayCurrency === 'string' ? req.body.displayCurrency.trim().toUpperCase().slice(0, 6) : 'INR';
    const totals = computeOrderTotals(items, store.products, store.settings, promoCode, customer.country, false);
    const receipt = `BRAND-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

    const creds = getRazorpayCredentials();
    if (!creds) {
      res.status(503).json({
        configured: false,
        error: 'Razorpay credentials are not configured on the server.',
      });
      return;
    }

    const authHeader = Buffer.from(`${creds.keyId}:${creds.keySecret}`).toString('base64');
    const rzpResponse = await fetch('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${authHeader}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        amount: totals.totalPaise,
        currency: CURRENCY_CODE,
        receipt,
        notes: {
          customer_name: customer.fullName,
          customer_email: customer.email,
          country: customer.country,
          shipping_zone: totals.shippingZone,
          display_currency: displayCurrency,
          payment_policy: 'PREPAID_ONLY_NO_COD',
          promo_code: totals.appliedPromoCode || 'NONE',
          discount_inr: String(totals.discountInr),
        },
      }),
    });

    if (!rzpResponse.ok) {
      const errText = await rzpResponse.text();
      console.error('Razorpay order API error:', rzpResponse.status, errText);
      res.status(502).json({ error: 'Unable to initialize Razorpay order. Please check your Razorpay credentials.' });
      return;
    }

    const orderData = (await rzpResponse.json()) as {
      id: string;
      amount: number;
      currency: string;
      receipt: string;
    };

    res.json({
      configured: true,
      keyId: creds.keyId,
      orderId: orderData.id,
      amount: orderData.amount,
      currency: orderData.currency,
      receipt: orderData.receipt,
      totals,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Invalid order request.';
    res.status(400).json({ error: message });
  }
});

// Verify Razorpay payment signature using HMAC-SHA256
app.post('/api/razorpay/verify-payment', (req: Request, res: Response) => {
  const creds = getRazorpayCredentials();
  if (!creds) {
    res.status(503).json({ verified: false, error: 'Razorpay credentials are not configured.' });
    return;
  }

  const orderId = typeof req.body?.razorpay_order_id === 'string' ? req.body.razorpay_order_id.trim() : '';
  const paymentId = typeof req.body?.razorpay_payment_id === 'string' ? req.body.razorpay_payment_id.trim() : '';
  const signature = typeof req.body?.razorpay_signature === 'string' ? req.body.razorpay_signature.trim() : '';

  if (!orderId || !paymentId || !signature) {
    res.status(400).json({ verified: false, error: 'Missing Razorpay verification fields.' });
    return;
  }

  const expectedSignature = crypto
    .createHmac('sha256', creds.keySecret)
    .update(`${orderId}|${paymentId}`)
    .digest('hex');

  const expectedBuf = Buffer.from(expectedSignature, 'utf8');
  const receivedBuf = Buffer.from(signature, 'utf8');

  if (expectedBuf.length !== receivedBuf.length || !crypto.timingSafeEqual(expectedBuf, receivedBuf)) {
    res.status(400).json({ verified: false, error: 'Payment signature verification failed.' });
    return;
  }

  res.json({
    verified: true,
    razorpayOrderId: orderId,
    razorpayPaymentId: paymentId,
  });
});

// Record completed orders for Admin visibility and customer tracking
app.post('/api/orders/record', (req: Request, res: Response) => {
  try {
    const order = req.body as OrderRecord;
    if (!order || typeof order.orderNumber !== 'string' || !Array.isArray(order.items)) {
      res.status(400).json({ error: 'Invalid order record.' });
      return;
    }
    const rawCust = (order.customer ?? {}) as unknown as Record<string, unknown>;
    const isCod = order.paymentMethod === 'COD' || order.paymentStatus === 'COD Pending';
    if (isCod && !store.settings.codEnabled) {
      res.status(400).json({ error: 'Cash on Delivery is currently disabled.' });
      return;
    }
    const custCountry =
      typeof rawCust.country === 'string' ? rawCust.country.trim().toUpperCase().slice(0, 10) : 'IN';
    let cleanSubtotal = Number(order.subtotalInr) || 0;
    let cleanShipping = Number(order.shippingInr) || 0;
    let cleanDiscount = Number(order.discountInr) || 0;
    let cleanTotal = Number(order.totalInr) || 0;
    let cleanPromo = order.promoCode;
    let cleanZone = order.shippingZone;

    // Server-side rule: Cash on Delivery is ONLY for Indian physical products delivered inside India
    if (isCod) {
      if (custCountry !== 'IN') {
        res.status(400).json({ error: 'Cash on Delivery is available for orders within India only.' });
        return;
      }
      const hasInternationalProduct = order.items.some((i) => {
        const matched = store.products.find((p) => p.id === i.productId);
        return matched?.targetMarket === 'international';
      });
      if (hasInternationalProduct) {
        res.status(400).json({
          error: 'Cash on Delivery is not available for international products. Please pay online.',
        });
        return;
      }
      cleanPromo = undefined;
      cleanDiscount = 0;
      const canRecompute =
        order.items.length > 0 &&
        order.items.every((i) => store.products.some((p) => p.id === i.productId));
      if (canRecompute) {
        const recomputed = computeOrderTotals(
          order.items.map((i) => ({
            productId: i.productId,
            variant: i.variant,
            quantity: i.quantity,
          })),
          store.products,
          store.settings,
          '',
          custCountry,
          true
        );
        if (recomputed.allDigital) {
          res.status(400).json({ error: 'Cash on Delivery is not available for digital gift cards.' });
          return;
        }
        cleanSubtotal = recomputed.subtotalInr;
        cleanShipping = recomputed.shippingInr;
        cleanTotal = recomputed.totalInr;
        cleanZone = recomputed.shippingZone;
      } else {
        cleanTotal = Math.max(0, cleanSubtotal + cleanShipping);
      }
    }

    if (order.items.length === 0 || order.items.length > 50) {
      res.status(400).json({ error: 'Invalid order items count.' });
      return;
    }
    const validZones = new Set(['domestic', 'international', 'digital']);
    const safeZone =
      typeof cleanZone === 'string' && validZones.has(cleanZone)
        ? (cleanZone as OrderRecord['shippingZone'])
        : custCountry === 'IN'
          ? 'domestic'
          : 'international';
    if (!Number.isFinite(cleanTotal) || cleanTotal < 1 || cleanTotal > 10000000) {
      res.status(400).json({ error: 'Invalid order total.' });
      return;
    }

    const clean: OrderRecord = {
      ...order,
      items: order.items.slice(0, 50),
      orderNumber: order.orderNumber.trim().slice(0, 60),
      paymentMethod: isCod ? 'COD' : order.paymentMethod,
      paymentStatus: isCod ? 'COD Pending' : order.paymentStatus,
      razorpayOrderId: isCod ? 'COD' : String(order.razorpayOrderId || ''),
      razorpayPaymentId: isCod ? 'COD_PENDING' : String(order.razorpayPaymentId || ''),
      subtotalInr: cleanSubtotal,
      promoCode: cleanPromo,
      discountInr: cleanDiscount,
      shippingInr: cleanShipping,
      shippingZone: safeZone,
      totalInr: cleanTotal,
      fulfillmentStatus: 'Confirmed',
      cancelBankDetails: undefined,
      returnRequest: undefined,
      updatedAt: new Date().toISOString(),
      createdAt: order.createdAt || new Date().toISOString(),
      customer: {
        fullName: typeof rawCust.fullName === 'string' ? rawCust.fullName.trim().slice(0, 100) : '',
        email: typeof rawCust.email === 'string' ? rawCust.email.trim().slice(0, 120) : '',
        phone: typeof rawCust.phone === 'string' ? rawCust.phone.replace(/[^\d+]/g, '').slice(0, 20) : '',
        country: custCountry,
        address: typeof rawCust.address === 'string' ? rawCust.address.trim().slice(0, 400) : '',
        landmark:
          typeof rawCust.landmark === 'string' && rawCust.landmark.trim()
            ? rawCust.landmark.trim().slice(0, 200)
            : undefined,
        city: typeof rawCust.city === 'string' ? rawCust.city.trim().slice(0, 80) : '',
        state: typeof rawCust.state === 'string' ? rawCust.state.trim().slice(0, 80) : '',
        pincode: typeof rawCust.pincode === 'string' ? rawCust.pincode.trim().slice(0, 16) : '',
      },
    };
    const exists = store.orders.some((o) => o.orderNumber === clean.orderNumber);
    if (!exists) {
      store.orders.unshift(clean);
      store.orders = store.orders.slice(0, 500);
      saveStore();
    }
    res.json({ ok: true });
  } catch {
    res.status(400).json({ error: 'Could not save order.' });
  }
});

// Public non-sensitive order status tracking by Order ID
app.get('/api/orders/track/:orderNumber', (req: Request, res: Response) => {
  const queryId = String(req.params.orderNumber || '').trim().toUpperCase();
  if (!queryId || queryId.length < 4) {
    res.status(400).json({ error: 'Enter a valid Order ID.' });
    return;
  }
  const order = store.orders.find((o) => o.orderNumber.toUpperCase() === queryId);
  if (!order) {
    res.status(404).json({ error: 'No order found with that Order ID.' });
    return;
  }
  res.json({
    orderNumber: order.orderNumber,
    fulfillmentStatus: order.fulfillmentStatus || 'Confirmed',
    courierName: order.courierName || '',
    trackingNumber: order.trackingNumber || '',
    statusNote: order.statusNote || '',
    deliveredAt: order.deliveredAt || '',
    cancelledAt: order.cancelledAt || '',
    cancelReason: order.cancelReason || '',
    returnSummary: order.returnRequest
      ? {
          requestedAt: order.returnRequest.requestedAt,
          reason: order.returnRequest.reason,
          status: order.returnRequest.status,
          adminNote: order.returnRequest.adminNote || '',
        }
      : null,
    updatedAt: order.updatedAt || order.createdAt,
    createdAt: order.createdAt,
    paymentMethod: order.paymentMethod,
    paymentStatus: order.paymentStatus,
    shippingZone: order.shippingZone,
    totalInr: order.totalInr,
    items: order.items.map((i) => ({
      name: i.name,
      variant: i.variant,
      quantity: i.quantity,
      lineTotalInr: i.lineTotalInr,
    })),
    destination: {
      city: order.customer.city,
      state: order.customer.state,
      country: order.customer.country,
    },
  });
});

// Customer cancels order ONLY before admin packs it (status must be Confirmed).
// Paid online orders REQUIRE valid country-specific bank details for refund.
app.post('/api/orders/:orderNumber/cancel', (req: Request, res: Response) => {
  const orderNumber = String(req.params.orderNumber || '').trim();
  const order = store.orders.find((o) => o.orderNumber.toUpperCase() === orderNumber.toUpperCase());
  if (!order) {
    res.status(404).json({ error: 'Order not found.' });
    return;
  }
  const reqEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const orderEmail = (order.customer?.email || '').trim().toLowerCase();
  if (orderEmail && reqEmail !== orderEmail) {
    res.status(403).json({ error: 'Email does not match the customer on this order.' });
    return;
  }
  const current = order.fulfillmentStatus || 'Confirmed';
  if (current !== 'Confirmed') {
    res.status(400).json({ error: 'Order has already been packed and cannot be cancelled.' });
    return;
  }

  const paid = order.paymentMethod !== 'COD' && order.paymentStatus !== 'COD Pending';
  let cancelBankDetails: BankRefundDetails | undefined;

  if (paid) {
    const check = validateCountryBankDetails({
      country: String(order.customer.country || 'IN'),
      bankAccountHolder: String(req.body?.bankAccountHolder || ''),
      bankName: String(req.body?.bankName || ''),
      accountNumber: String(req.body?.accountNumber || ''),
      confirmAccountNumber:
        typeof req.body?.confirmAccountNumber === 'string'
          ? req.body.confirmAccountNumber
          : undefined,
      ifscCode: String(req.body?.ifscCode || ''),
      upiId: typeof req.body?.upiId === 'string' ? req.body.upiId : undefined,
    });
    if (!check.valid || !check.sanitized) {
      res.status(400).json({ error: check.error || 'Enter valid refund bank account details.' });
      return;
    }
    cancelBankDetails = check.sanitized;
  }

  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 200) : '';
  const nowIso = new Date().toISOString();
  order.fulfillmentStatus = 'Cancelled';
  order.cancelledAt = nowIso;
  order.cancelReason = reason || 'Cancelled by customer before packing';
  if (cancelBankDetails) {
    order.cancelBankDetails = cancelBankDetails;
  }
  order.updatedAt = nowIso;
  saveStore();
  res.json({
    ok: true,
    cancelledAt: nowIso,
    cancelReason: order.cancelReason,
    cancelBankSummary: cancelBankDetails
      ? {
          bankName: cancelBankDetails.bankName,
          last4: cancelBankDetails.accountNumber.slice(-4),
          country: cancelBankDetails.country,
        }
      : null,
  });
});

// Customer submits return request with country-specific bank details within 6 days of delivery
const RETURN_WINDOW_MS = 6 * 24 * 60 * 60 * 1000;
app.post('/api/orders/:orderNumber/return', (req: Request, res: Response) => {
  const orderNumber = String(req.params.orderNumber || '').trim();
  const order = store.orders.find((o) => o.orderNumber.toUpperCase() === orderNumber.toUpperCase());
  if (!order) {
    res.status(404).json({ error: 'Order not found.' });
    return;
  }
  const reqEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const orderEmail = (order.customer?.email || '').trim().toLowerCase();
  if (orderEmail && reqEmail !== orderEmail) {
    res.status(403).json({ error: 'Email does not match the customer on this order.' });
    return;
  }
  if (order.returnRequest) {
    res.status(409).json({ error: 'Return request already submitted for this order.' });
    return;
  }
  if (order.fulfillmentStatus !== 'Delivered' || !order.deliveredAt) {
    res.status(400).json({ error: 'Returns are available only after delivery.' });
    return;
  }
  const deliveredMs = new Date(order.deliveredAt).getTime();
  if (!Number.isFinite(deliveredMs) || Date.now() - deliveredMs > RETURN_WINDOW_MS) {
    res.status(400).json({ error: 'The 6-day return window for this order has expired.' });
    return;
  }
  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 200) : '';
  if (reason.length < 3) {
    res.status(400).json({ error: 'Please select or enter a return reason.' });
    return;
  }

  const check = validateCountryBankDetails({
    country: String(order.customer.country || 'IN'),
    bankAccountHolder: String(req.body?.bankAccountHolder || ''),
    bankName: String(req.body?.bankName || ''),
    accountNumber: String(req.body?.accountNumber || ''),
    confirmAccountNumber:
      typeof req.body?.confirmAccountNumber === 'string'
        ? req.body.confirmAccountNumber
        : undefined,
    ifscCode: String(req.body?.ifscCode || ''),
    upiId: typeof req.body?.upiId === 'string' ? req.body.upiId : undefined,
  });
  if (!check.valid || !check.sanitized) {
    res.status(400).json({ error: check.error || 'Enter valid refund bank account details.' });
    return;
  }

  const nowIso = new Date().toISOString();
  order.returnRequest = {
    requestedAt: nowIso,
    reason,
    ...check.sanitized,
    status: 'Requested',
  };
  order.updatedAt = nowIso;
  saveStore();
  res.json({
    ok: true,
    returnSummary: {
      requestedAt: order.returnRequest.requestedAt,
      reason: order.returnRequest.reason,
      status: order.returnRequest.status,
    },
  });
});

// Admin Auth Status (never leaks credentials)
app.get('/api/admin/status', (_req: Request, res: Response) => {
  const envConfigured = Boolean(getEnvAdminPassword());
  const claimed = envConfigured || Boolean(store.adminHash);
  res.json({
    needsSetup: !claimed,
    managedByEnv: envConfigured,
    razorpayConfigured: Boolean(getRazorpayCredentials()),
  });
});

// One-time admin setup when ADMIN_PASSWORD env var is unset and not yet claimed
app.post('/api/admin/setup', (req: Request, res: Response) => {
  if (getEnvAdminPassword() || store.adminHash) {
    res.status(409).json({ error: 'Admin password is already configured.' });
    return;
  }
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (password.length < 6 || password.length > 128) {
    res.status(400).json({ error: 'Password must be at least 6 characters.' });
    return;
  }
  store.adminHash = hashPassword(password);
  saveStore();
  const token = createSessionToken();
  res.json({ ok: true, token });
});

app.post('/api/admin/login', (req: Request, res: Response) => {
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!password) {
    res.status(400).json({ error: 'Please enter your admin password.' });
    return;
  }
  if (!getEnvAdminPassword() && !store.adminHash) {
    res.status(409).json({ error: 'Complete first-run admin setup first.' });
    return;
  }
  if (!checkAdminPassword(password)) {
    res.status(401).json({ error: 'Incorrect admin password.' });
    return;
  }
  const token = createSessionToken();
  res.json({ ok: true, token });
});

app.post('/api/admin/logout', (req: Request, res: Response) => {
  const auth = req.headers.authorization;
  if (auth && auth.startsWith('Bearer ')) {
    adminSessions.delete(auth.slice(7).trim());
  }
  res.json({ ok: true });
});

// Protected Admin Dashboard Data
app.get('/api/admin/overview', requireAdmin, (_req: Request, res: Response) => {
  res.json({
    products: store.products,
    settings: store.settings,
    orders: store.orders,
    razorpayConfigured: Boolean(getRazorpayCredentials()),
    managedByEnv: Boolean(getEnvAdminPassword()),
  });
});

// Protected Product Image Upload
app.post('/api/admin/upload', requireAdmin, (req: Request, res: Response) => {
  try {
    const contentType = typeof req.body?.contentType === 'string' ? req.body.contentType.trim() : '';
    const base64 = typeof req.body?.base64 === 'string' ? req.body.base64.trim() : '';
    if (!base64 || !['image/jpeg', 'image/png', 'image/webp'].includes(contentType)) {
      res.status(400).json({ error: 'Upload a JPG, PNG, or WebP image.' });
      return;
    }
    const cleanBase64 = base64.replace(/^data:image\/[a-z+]+;base64,/, '');
    const buffer = Buffer.from(cleanBase64, 'base64');
    if (buffer.length === 0 || buffer.length > 10 * 1024 * 1024) {
      res.status(400).json({ error: 'Image must be smaller than 10 MB.' });
      return;
    }
    const ext = detectImageExtension(buffer, contentType);
    if (!ext) {
      res.status(400).json({ error: 'Uploaded file is not a valid image.' });
      return;
    }
    const filename = `${crypto.randomUUID()}.${ext}`;
    const targetPath = path.resolve(UPLOADS_DIR, filename);
    if (!targetPath.startsWith(UPLOADS_DIR + path.sep)) {
      res.status(400).json({ error: 'Invalid upload destination.' });
      return;
    }
    fs.writeFileSync(targetPath, buffer);
    res.json({ imageUrl: `./api/uploads/${filename}` });
  } catch {
    res.status(400).json({ error: 'Image upload failed.' });
  }
});

// Protected Product CRUD
app.post('/api/admin/products', requireAdmin, (req: Request, res: Response) => {
  try {
    const product = normalizeProductImagesOnDisk(validateProductPayload(req.body));
    store.products.unshift(product);
    saveStore();
    res.status(201).json({ product, products: store.products });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid product.' });
  }
});

app.put('/api/admin/products/:id', requireAdmin, (req: Request, res: Response) => {
  const id = String(req.params.id || '');
  const idx = store.products.findIndex((p) => p.id === id);
  if (idx === -1) {
    res.status(404).json({ error: 'Product not found.' });
    return;
  }
  try {
    const existing = store.products[idx];
    const updated = normalizeProductImagesOnDisk(validateProductPayload(req.body, id));
    if (existing.variantPrices && !req.body?.variantPrices) {
      updated.variantPrices = existing.variantPrices;
    }
    store.products[idx] = updated;
    saveStore();
    res.json({ product: updated, products: store.products });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid product update.' });
  }
});

app.delete('/api/admin/products/:id', requireAdmin, (req: Request, res: Response) => {
  const id = String(req.params.id || '');
  const next = store.products.filter((p) => p.id !== id);
  if (next.length === store.products.length) {
    res.status(404).json({ error: 'Product not found.' });
    return;
  }
  store.products = next;
  saveStore();
  res.json({ ok: true, products: store.products });
});

// Protected Payment & Store Settings (no API key fields)
app.put('/api/admin/settings', requireAdmin, (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const storeName =
    typeof body.storeName === 'string' && body.storeName.trim().length >= 2
      ? body.storeName.trim().slice(0, 60)
      : store.settings.storeName;
  const supportEmail =
    typeof body.supportEmail === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.supportEmail.trim())
      ? body.supportEmail.trim().slice(0, 120)
      : store.settings.supportEmail;
  const supportPhone =
    typeof body.supportPhone === 'string'
      ? body.supportPhone.trim().slice(0, 30)
      : store.settings.supportPhone;
  const supportWhatsapp =
    typeof body.supportWhatsapp === 'string'
      ? body.supportWhatsapp.replace(/\D/g, '').slice(0, 15)
      : store.settings.supportWhatsapp;
  const freeThreshold = Math.round(Number(body.freeShippingThresholdInr));
  const flatFee = Math.round(Number(body.flatShippingInr));
  const intlFee = Math.round(Number(body.internationalShippingInr));
  const intlFreeThreshold = Math.round(Number(body.freeInternationalShippingThresholdInr));

  const rawMethods = Array.isArray(body.enabledPaymentMethods) ? body.enabledPaymentMethods : [];
  const enabledPaymentMethods = rawMethods.filter((m): m is RazorpayMethod =>
    ALL_PAYMENT_METHODS.includes(m as RazorpayMethod)
  );
  if (enabledPaymentMethods.length === 0) {
    res.status(400).json({ error: 'Enable at least one Razorpay prepaid payment method.' });
    return;
  }

  const promoCode =
    typeof body.promoCode === 'string'
      ? body.promoCode.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 24)
      : store.settings.promoCode;
  const rawPct = Number(body.promoDiscountPercent);
  const promoDiscountPercent = Number.isFinite(rawPct)
    ? Math.min(Math.max(Math.round(rawPct), 0), 80)
    : store.settings.promoDiscountPercent;
  const rawReferralReward = Number(body.referralRewardInr);
  const referralRewardInr = Number.isFinite(rawReferralReward)
    ? Math.min(Math.max(Math.round(rawReferralReward), 0), 50000)
    : store.settings.referralRewardInr ?? 50;
  const rawMinWithdraw = Number(body.minWithdrawalInr);
  const minWithdrawalInr = Number.isFinite(rawMinWithdraw)
    ? Math.min(Math.max(Math.round(rawMinWithdraw), 10), 100000)
    : store.settings.minWithdrawalInr ?? 50;
  const rawReviewReward = Number(body.reviewMediaRewardInr);
  const reviewMediaRewardInr = Number.isFinite(rawReviewReward)
    ? Math.min(Math.max(Math.round(rawReviewReward), 0), 5000)
    : store.settings.reviewMediaRewardInr ?? 10;

  store.settings = {
    storeName,
    supportEmail,
    supportPhone,
    supportWhatsapp,
    freeShippingThresholdInr:
      Number.isFinite(freeThreshold) && freeThreshold >= 0 ? Math.min(freeThreshold, 500000) : store.settings.freeShippingThresholdInr,
    flatShippingInr:
      Number.isFinite(flatFee) && flatFee >= 0 ? Math.min(flatFee, 50000) : store.settings.flatShippingInr,
    internationalShippingInr:
      Number.isFinite(intlFee) && intlFee >= 0 ? Math.min(intlFee, 50000) : store.settings.internationalShippingInr,
    freeInternationalShippingThresholdInr:
      Number.isFinite(intlFreeThreshold) && intlFreeThreshold >= 0 ? Math.min(intlFreeThreshold, 500000) : store.settings.freeInternationalShippingThresholdInr,
    enabledPaymentMethods,
    promoCode,
    promoDiscountPercent,
    codEnabled: typeof body.codEnabled === 'boolean' ? body.codEnabled : store.settings.codEnabled,
    referralRewardInr,
    minWithdrawalInr,
    reviewMediaRewardInr,
  };
  saveStore();
  res.json({ settings: store.settings });
});

const VALID_FULFILLMENT = new Set<OrderFulfillmentStatus>([
  'Confirmed',
  'Packed',
  'Shipped',
  'Delivered',
  'Cancelled',
]);

const VALID_RETURN_STATUS = new Set<ReturnRequestStatus>([
  'Requested',
  'Approved',
  'Rejected',
  'Refunded',
]);

function persistDataImageToDisk(dataUrl: string): string {
  const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl.trim());
  if (!match) return dataUrl;
  const declaredType = match[1];
  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.length === 0 || buffer.length > 10 * 1024 * 1024) return dataUrl;
  const ext = detectImageExtension(buffer, declaredType);
  if (!ext) return dataUrl;
  const filename = `${crypto.randomUUID()}.${ext}`;
  const targetPath = path.resolve(UPLOADS_DIR, filename);
  if (!targetPath.startsWith(UPLOADS_DIR + path.sep)) return dataUrl;
  fs.writeFileSync(targetPath, buffer);
  return `./api/uploads/${filename}`;
}

function normalizeProductImagesOnDisk(product: Product): Product {
  const rawList = Array.isArray(product.images) ? product.images : [];
  const nextImages = rawList.map((img) =>
    typeof img === 'string' && img.startsWith('data:image/') ? persistDataImageToDisk(img) : img
  );
  let nextMain = product.imageUrl;
  if (typeof nextMain === 'string' && nextMain.startsWith('data:image/')) {
    nextMain = nextImages[0] && !nextImages[0].startsWith('data:image/')
      ? nextImages[0]
      : persistDataImageToDisk(nextMain);
  } else if (!nextMain && nextImages.length > 0) {
    nextMain = nextImages[0];
  }
  return {
    ...product,
    imageUrl: nextMain,
    images: nextImages.length > 0 ? nextImages : nextMain ? [nextMain] : undefined,
  };
}

function sanitizeSimpleId(raw: string, maxLen = 128): string {
  return raw
    .trim()
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .slice(0, maxLen);
}

function getOrCreateWallet(uid: string, email = '', displayName = ''): WalletRecord {
  const cleanUid = sanitizeSimpleId(uid);
  const existing = store.wallets[cleanUid];
  if (existing) {
    if (email && !existing.email) existing.email = email.slice(0, 160);
    if (displayName && !existing.displayName) existing.displayName = displayName.slice(0, 100);
    return existing;
  }
  const created: WalletRecord = {
    userId: cleanUid,
    email: email.slice(0, 160),
    displayName: displayName.slice(0, 100),
    balanceInr: 0,
    totalEarnedInr: 0,
    totalWithdrawnInr: 0,
    updatedAt: new Date().toISOString(),
  };
  store.wallets[cleanUid] = created;
  return created;
}

function recomputeProductStats(productId: string): ProductStats {
  const list = store.reviews[productId] || [];
  const prev = store.productStats[productId] || { likeCount: 0, reviewCount: 0, avgRating: 0 };
  const reviewCount = list.length;
  const avgRating =
    reviewCount > 0
      ? Number((list.reduce((sum, r) => sum + (Number(r.rating) || 0), 0) / reviewCount).toFixed(1))
      : 0;
  const next: ProductStats = {
    likeCount: Math.max(0, Number(prev.likeCount) || 0),
    reviewCount,
    avgRating,
  };
  store.productStats[productId] = next;
  return next;
}

const RESELLER_HOLD_MS = 7 * 24 * 60 * 60 * 1000;

function applyOrderStatusSideEffects(order: OrderRecord, status: OrderFulfillmentStatus, nowIso: string): void {
  if (status === 'Delivered') {
    for (const ref of store.referrals) {
      if (ref.orderNumber === order.orderNumber && ref.status !== 'Completed') {
        ref.orderDeliveredAt = ref.orderDeliveredAt || order.deliveredAt || nowIso;
        ref.updatedAt = nowIso;
      }
    }
    const eligibleAt = new Date(new Date(order.deliveredAt || nowIso).getTime() + RESELLER_HOLD_MS).toISOString();
    for (const rec of store.resellerOrders) {
      if (rec.orderNumber === order.orderNumber && rec.status !== 'Credited' && rec.status !== 'Cancelled') {
        rec.orderDeliveredAt = rec.orderDeliveredAt || order.deliveredAt || nowIso;
        rec.eligibleAt = rec.eligibleAt || eligibleAt;
        rec.status = 'Processing';
        rec.updatedAt = nowIso;
      }
    }
  } else if (status === 'Cancelled') {
    for (const rec of store.resellerOrders) {
      if (rec.orderNumber === order.orderNumber && rec.status !== 'Credited') {
        rec.status = 'Cancelled';
        rec.updatedAt = nowIso;
      }
    }
  }
}

app.put('/api/admin/orders/:orderNumber/status', requireAdmin, (req: Request, res: Response) => {
  const orderNumber = String(req.params.orderNumber || '');
  const status = String(req.body?.status || '') as OrderFulfillmentStatus;
  if (!VALID_FULFILLMENT.has(status)) {
    res.status(400).json({ error: 'Invalid fulfillment status.' });
    return;
  }
  const order = store.orders.find((o) => o.orderNumber === orderNumber);
  if (!order) {
    res.status(404).json({ error: 'Order not found.' });
    return;
  }
  const nowIso = new Date().toISOString();
  order.fulfillmentStatus = status;
  if (status === 'Delivered' && !order.deliveredAt) {
    order.deliveredAt = nowIso;
  }
  if (status === 'Cancelled' && !order.cancelledAt) {
    order.cancelledAt = nowIso;
  }
  if (typeof req.body?.courierName === 'string') {
    order.courierName = req.body.courierName.trim().slice(0, 80) || undefined;
  }
  if (typeof req.body?.trackingNumber === 'string') {
    order.trackingNumber = req.body.trackingNumber.trim().slice(0, 80) || undefined;
  }
  if (typeof req.body?.statusNote === 'string') {
    order.statusNote = req.body.statusNote.trim().slice(0, 200) || undefined;
  }
  if (order.returnRequest && typeof req.body?.returnStatus === 'string') {
    const rStatus = req.body.returnStatus as ReturnRequestStatus;
    if (VALID_RETURN_STATUS.has(rStatus)) {
      order.returnRequest.status = rStatus;
    }
    if (typeof req.body?.returnAdminNote === 'string') {
      order.returnRequest.adminNote = req.body.returnAdminNote.trim().slice(0, 200) || undefined;
    }
  }
  order.updatedAt = nowIso;
  applyOrderStatusSideEffects(order, status, nowIso);
  saveStore();
  res.json({ order, orders: store.orders });
});

// Log order update email sent via Gmail / Email App (no SMTP secrets needed)
app.post('/api/admin/orders/:orderNumber/email-log', requireAdmin, (req: Request, res: Response) => {
  const orderNumber = String(req.params.orderNumber || '').trim();
  const order = store.orders.find((o) => o.orderNumber === orderNumber);
  if (!order) {
    res.status(404).json({ error: 'Order not found.' });
    return;
  }
  const subject = typeof req.body?.subject === 'string' ? req.body.subject.trim().slice(0, 160) : '';
  const sentAt = new Date().toISOString();
  order.lastEmailedAt = sentAt;
  order.lastEmailSubject = subject || `Order ${order.orderNumber} update`;
  order.updatedAt = sentAt;
  saveStore();
  res.json({ ok: true, sentAt, order, orders: store.orders });
});

/* ==================== STOREFRONT DATA APIS (NO FIREBASE DB NEEDED) ==================== */

// Single product lookup (for direct ?p=<id> links)
app.get('/api/products/:id', (req: Request, res: Response) => {
  const rawId = String(req.params.id || '').trim();
  const lower = rawId.toLowerCase();
  const found =
    store.products.find((p) => p.id === rawId) ||
    store.products.find((p) => p.id.toLowerCase() === lower);
  if (!found) {
    res.status(404).json({ error: 'Product not found.' });
    return;
  }
  res.json({ product: found });
});

// Stats & likes
app.get('/api/stats', (_req: Request, res: Response) => {
  res.json({ stats: store.productStats });
});

app.post('/api/stats/:productId/like', (req: Request, res: Response) => {
  const pid = sanitizeSimpleId(String(req.params.productId || ''));
  if (!pid) {
    res.status(400).json({ error: 'Invalid product ID.' });
    return;
  }
  const nextLiked = Boolean(req.body?.nextLiked);
  const existing = store.productStats[pid] || { likeCount: 0, reviewCount: 0, avgRating: 0 };
  const nextCount = Math.max(0, (Number(existing.likeCount) || 0) + (nextLiked ? 1 : -1));
  store.productStats[pid] = {
    ...existing,
    likeCount: nextCount,
  };
  saveStore();
  res.json({ ok: true, stats: store.productStats[pid] });
});

// Reviews
app.get('/api/products/:id/reviews', (req: Request, res: Response) => {
  const pid = sanitizeSimpleId(String(req.params.id || ''));
  const list = (store.reviews[pid] || []).slice().sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  res.json({ reviews: list });
});

app.get('/api/products/:id/review-reward', (req: Request, res: Response) => {
  const pid = sanitizeSimpleId(String(req.params.id || ''));
  const uid = sanitizeSimpleId(String(req.query.userId || ''));
  if (!pid || !uid) {
    res.json({ claimed: false });
    return;
  }
  const claimId = `${uid}_${pid}`;
  res.json({ claimed: Boolean(store.reviewRewards[claimId]) });
});

app.post('/api/reviews/mine', (req: Request, res: Response) => {
  const uid = sanitizeSimpleId(String(req.body?.userId || ''));
  if (!uid) {
    res.json({ reviews: [] });
    return;
  }
  const list: ProductReview[] = [];
  for (const reviewsForProduct of Object.values(store.reviews)) {
    for (const r of reviewsForProduct) {
      if (r.userId === uid) list.push(r);
    }
  }
  list.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  res.json({ reviews: list });
});

app.post('/api/products/:id/reviews', (req: Request, res: Response) => {
  const pid = sanitizeSimpleId(String(req.params.id || ''));
  if (!pid) {
    res.status(400).json({ error: 'Invalid product ID.' });
    return;
  }
  const body = (req.body ?? {}) as Record<string, unknown>;
  const rating = Math.min(5, Math.max(1, Math.round(Number(body.rating) || 0)));
  const comment = typeof body.comment === 'string' ? body.comment.trim().slice(0, 1000) : '';
  const authorName = typeof body.authorName === 'string' ? body.authorName.trim().slice(0, 80) : 'Customer';
  const userId = typeof body.userId === 'string' && body.userId.trim() ? sanitizeSimpleId(body.userId) : undefined;
  const userEmail = typeof body.userEmail === 'string' ? body.userEmail.trim().slice(0, 160) : '';

  if (comment.length < 2) {
    res.status(400).json({ error: 'Please write a short review comment.' });
    return;
  }

  const rawMediaList = Array.isArray(body.mediaUrls) ? body.mediaUrls : [];
  const cleanMediaUrls: string[] = [];
  for (const entry of rawMediaList.slice(0, 5)) {
    if (typeof entry !== 'string') continue;
    const t = entry.trim();
    if (t.startsWith('data:image/')) {
      cleanMediaUrls.push(persistDataImageToDisk(t));
    } else if (t.startsWith('data:video/') && t.length <= 750_000) {
      cleanMediaUrls.push(t);
    } else if (isSafeImageUrl(t)) {
      cleanMediaUrls.push(t);
    }
  }
  let mediaUrl = typeof body.mediaUrl === 'string' ? body.mediaUrl.trim() : undefined;
  if (mediaUrl && mediaUrl.startsWith('data:image/')) {
    mediaUrl = persistDataImageToDisk(mediaUrl);
  } else if (mediaUrl && !mediaUrl.startsWith('data:video/') && !isSafeImageUrl(mediaUrl)) {
    mediaUrl = undefined;
  }
  if (!mediaUrl && cleanMediaUrls.length > 0) {
    mediaUrl = cleanMediaUrls[0];
  }

  const mediaType =
    body.mediaType === 'video' || (mediaUrl && mediaUrl.startsWith('data:video/'))
      ? 'video'
      : mediaUrl
        ? 'image'
        : undefined;

  const rewardAmount = Math.max(0, Math.round(Number(store.settings.reviewMediaRewardInr ?? 10)));
  let rewardCredited = false;
  let rewardAmountInr: number | undefined;
  const nowIso = new Date().toISOString();

  if (userId && mediaUrl && rewardAmount > 0) {
    const claimId = `${userId}_${pid}`;
    if (!store.reviewRewards[claimId]) {
      store.reviewRewards[claimId] = { claimedAt: nowIso, userId };
      const wallet = getOrCreateWallet(userId, userEmail, authorName);
      wallet.balanceInr += rewardAmount;
      wallet.totalEarnedInr += rewardAmount;
      wallet.lastRewardClaimId = claimId;
      wallet.updatedAt = nowIso;
      rewardCredited = true;
      rewardAmountInr = rewardAmount;
    }
  }

  const review: ProductReview = {
    id: `rev_${Date.now().toString(36)}_${crypto.randomBytes(2).toString('hex')}`,
    productId: pid,
    authorName: authorName || 'Customer',
    rating,
    comment,
    userId,
    mediaUrl,
    mediaUrls: cleanMediaUrls.length > 0 ? cleanMediaUrls : undefined,
    mediaType,
    videoDurationSec:
      typeof body.videoDurationSec === 'number' && Number.isFinite(body.videoDurationSec)
        ? Math.max(0, Math.min(300, body.videoDurationSec))
        : undefined,
    rewardCredited: rewardCredited || undefined,
    rewardAmountInr,
    createdAt: nowIso,
  };

  if (!store.reviews[pid]) store.reviews[pid] = [];
  store.reviews[pid].unshift(review);
  const stats = recomputeProductStats(pid);
  saveStore();
  res.status(201).json({ review, stats, rewardCredited, rewardAmountInr: rewardAmountInr ?? 0 });
});

app.delete('/api/products/:id/reviews/:reviewId', (req: Request, res: Response) => {
  const pid = sanitizeSimpleId(String(req.params.id || ''));
  const rid = sanitizeSimpleId(String(req.params.reviewId || ''));
  const list = store.reviews[pid] || [];
  const target = list.find((r) => r.id === rid);
  if (!target) {
    res.status(404).json({ error: 'Review not found.' });
    return;
  }
  const authHeader = req.headers.authorization;
  let isAuthedAdmin = false;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const t = authHeader.slice(7).trim();
    const exp = adminSessions.get(t);
    isAuthedAdmin = Boolean(exp && Date.now() <= exp);
  }
  const reqUserId = sanitizeSimpleId(String(req.body?.userId || req.query.userId || ''));
  if (!isAuthedAdmin && (!target.userId || target.userId !== reqUserId)) {
    res.status(403).json({ error: 'You can only delete your own review.' });
    return;
  }
  store.reviews[pid] = list.filter((r) => r.id !== rid);
  const stats = recomputeProductStats(pid);
  saveStore();
  res.json({ ok: true, stats });
});

// Public notifications
app.get('/api/notifications', (_req: Request, res: Response) => {
  res.json({ notifications: store.notifications.slice(0, 20) });
});

// User wishlist
app.get('/api/users/:uid/wishlist', (req: Request, res: Response) => {
  const uid = sanitizeSimpleId(String(req.params.uid || ''));
  res.json({ wishlist: store.wishlists[uid] || [] });
});

app.post('/api/users/:uid/wishlist', (req: Request, res: Response) => {
  const uid = sanitizeSimpleId(String(req.params.uid || ''));
  const productId = sanitizeSimpleId(String(req.body?.productId || ''));
  const saved = Boolean(req.body?.saved);
  if (!uid || !productId) {
    res.status(400).json({ error: 'Invalid wishlist request.' });
    return;
  }
  const current = new Set(store.wishlists[uid] || []);
  if (saved) current.add(productId);
  else current.delete(productId);
  store.wishlists[uid] = Array.from(current).slice(0, 200);
  saveStore();
  res.json({ ok: true, wishlist: store.wishlists[uid] });
});

// User saved delivery addresses
app.get('/api/users/:uid/addresses', (req: Request, res: Response) => {
  const uid = sanitizeSimpleId(String(req.params.uid || ''));
  const list = (store.addresses[uid] || [])
    .slice()
    .sort((a, b) => (b.lastUsedAt || b.updatedAt || '').localeCompare(a.lastUsedAt || a.updatedAt || ''));
  res.json({ addresses: list });
});

app.post('/api/users/:uid/addresses', (req: Request, res: Response) => {
  const uid = sanitizeSimpleId(String(req.params.uid || ''));
  const body = (req.body ?? {}) as Partial<SavedAddressRecord>;
  if (!uid || !body.id || !body.address || !body.city || !body.pincode) {
    res.status(400).json({ error: 'Incomplete address.' });
    return;
  }
  const id = sanitizeSimpleId(body.id);
  const nowIso = new Date().toISOString();
  const list = store.addresses[uid] || [];
  const existing = list.find((a) => a.id === id);
  const payload: SavedAddressRecord = {
    id,
    userId: uid,
    fullName: String(body.fullName || '').trim().slice(0, 120),
    email: body.email ? String(body.email).trim().slice(0, 160) : '',
    phone: String(body.phone || '').replace(/[^\d+]/g, '').slice(0, 32),
    country: String(body.country || 'IN').trim().toUpperCase().slice(0, 12),
    address: String(body.address || '').trim().slice(0, 400),
    landmark: body.landmark ? String(body.landmark).trim().slice(0, 200) : undefined,
    city: String(body.city || '').trim().slice(0, 100),
    state: String(body.state || '').trim().slice(0, 100),
    pincode: String(body.pincode || '').trim().slice(0, 20),
    createdAt: existing?.createdAt || nowIso,
    updatedAt: nowIso,
    lastUsedAt: nowIso,
  };
  store.addresses[uid] = [payload, ...list.filter((a) => a.id !== id)].slice(0, 20);
  saveStore();
  res.json({ address: payload });
});

app.delete('/api/users/:uid/addresses/:id', (req: Request, res: Response) => {
  const uid = sanitizeSimpleId(String(req.params.uid || ''));
  const aid = sanitizeSimpleId(String(req.params.id || ''));
  store.addresses[uid] = (store.addresses[uid] || []).filter((a) => a.id !== aid);
  saveStore();
  res.json({ ok: true });
});

// User orders
app.get('/api/users/:uid/orders', (req: Request, res: Response) => {
  const uid = sanitizeSimpleId(String(req.params.uid || ''));
  const email = String(req.query.email || '').trim().toLowerCase();
  const list = store.orders.filter(
    (o) =>
      (uid && o.userId === uid) ||
      (email && (o.customer?.email || '').trim().toLowerCase() === email)
  );
  res.json({ orders: list });
});

// User wallet
app.get('/api/users/:uid/wallet', (req: Request, res: Response) => {
  const uid = sanitizeSimpleId(String(req.params.uid || ''));
  if (!uid) {
    res.status(400).json({ error: 'Invalid user ID.' });
    return;
  }
  const email = String(req.query.email || '').trim();
  const name = String(req.query.name || '').trim();
  const wallet = getOrCreateWallet(uid, email, name);
  saveStore();
  res.json({ wallet });
});

app.post('/api/users/:uid/wallet/deduct', (req: Request, res: Response) => {
  const uid = sanitizeSimpleId(String(req.params.uid || ''));
  const amount = Math.round(Number(req.body?.amountInr) || 0);
  if (!uid || amount <= 0) {
    res.status(400).json({ error: 'Invalid deduction amount.' });
    return;
  }
  const wallet = getOrCreateWallet(uid);
  const actualDeduct = Math.min(wallet.balanceInr, amount);
  wallet.balanceInr = Math.max(0, wallet.balanceInr - actualDeduct);
  wallet.updatedAt = new Date().toISOString();
  saveStore();
  res.json({ wallet, deducted: actualDeduct });
});

// User profiles & bank details
app.get('/api/users/:uid/profile', (req: Request, res: Response) => {
  const uid = sanitizeSimpleId(String(req.params.uid || ''));
  res.json({ profile: store.userProfiles[uid] || null });
});

app.put('/api/users/:uid/profile', (req: Request, res: Response) => {
  const uid = sanitizeSimpleId(String(req.params.uid || ''));
  if (!uid) {
    res.status(400).json({ error: 'Invalid user ID.' });
    return;
  }
  const body = (req.body ?? {}) as Record<string, unknown>;
  const nowIso = new Date().toISOString();
  const prev = store.userProfiles[uid];
  const profile: UserProfileRecord = {
    userId: uid,
    displayName: typeof body.displayName === 'string' && body.displayName.trim()
      ? body.displayName.trim().slice(0, 100)
      : prev?.displayName || 'Customer',
    email: typeof body.email === 'string' && body.email.trim()
      ? body.email.trim().slice(0, 160)
      : prev?.email || '',
    photoURL: typeof body.photoURL === 'string' && body.photoURL.startsWith('https://')
      ? body.photoURL.slice(0, 500)
      : prev?.photoURL,
    country: typeof body.country === 'string' && body.country.trim()
      ? body.country.trim().toUpperCase().slice(0, 12)
      : prev?.country,
    joinedAt: prev?.joinedAt || nowIso,
    lastSeenAt: nowIso,
    payoutCountry: prev?.payoutCountry,
    payoutMethod: prev?.payoutMethod,
    savedUpiId: prev?.savedUpiId,
    savedBankDetails: prev?.savedBankDetails,
    resellerBlocked: Boolean(store.resellerBlocks[uid]?.blocked),
    resellerBlockedAt: store.resellerBlocks[uid]?.updatedAt,
    resellerBlockReason: store.resellerBlocks[uid]?.reason,
    updatedAt: nowIso,
  };
  store.userProfiles[uid] = profile;
  saveStore();
  res.json({ profile });
});

app.post('/api/users/:uid/bank-claim', (req: Request, res: Response) => {
  const uid = sanitizeSimpleId(String(req.params.uid || ''));
  const lockIds = Array.isArray(req.body?.lockIds) ? req.body.lockIds : [];
  const nowIso = new Date().toISOString();
  for (const rawId of lockIds) {
    const lockId = sanitizeSimpleId(String(rawId || ''));
    if (!lockId) continue;
    const existing = store.bankAccountLocks[lockId];
    if (existing && existing.ownerId !== uid) {
      res.status(409).json({
        ok: false,
        error: 'This bank account or UPI ID is already linked to another account.',
      });
      return;
    }
  }
  for (const rawId of lockIds) {
    const lockId = sanitizeSimpleId(String(rawId || ''));
    if (!lockId) continue;
    store.bankAccountLocks[lockId] = { ownerId: uid, lockedAt: nowIso };
  }
  saveStore();
  res.json({ ok: true });
});

app.put('/api/users/:uid/profile/bank', (req: Request, res: Response) => {
  const uid = sanitizeSimpleId(String(req.params.uid || ''));
  if (!uid) {
    res.status(400).json({ error: 'Invalid user ID.' });
    return;
  }
  const body = (req.body ?? {}) as Record<string, unknown>;
  const nowIso = new Date().toISOString();
  const prev = store.userProfiles[uid] || {
    userId: uid,
    displayName: 'Customer',
    email: '',
    joinedAt: nowIso,
    lastSeenAt: nowIso,
    updatedAt: nowIso,
  };
  const next: UserProfileRecord = {
    ...prev,
    payoutCountry: typeof body.payoutCountry === 'string' ? body.payoutCountry.slice(0, 12) : prev.payoutCountry,
    payoutMethod: body.payoutMethod === 'UPI' || body.payoutMethod === 'Bank' ? body.payoutMethod : prev.payoutMethod,
    savedUpiId: typeof body.savedUpiId === 'string' ? body.savedUpiId.trim().slice(0, 120) : prev.savedUpiId,
    savedBankDetails:
      body.savedBankDetails && typeof body.savedBankDetails === 'object'
        ? (body.savedBankDetails as UserProfileRecord['savedBankDetails'])
        : prev.savedBankDetails,
    updatedAt: nowIso,
  };
  store.userProfiles[uid] = next;
  saveStore();
  res.json({ ok: true, profile: next });
});

// Referrals
app.get('/api/users/:uid/referrals', (req: Request, res: Response) => {
  const uid = sanitizeSimpleId(String(req.params.uid || ''));
  const list = store.referrals
    .filter((r) => r.referrerId === uid)
    .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  res.json({ referrals: list });
});

app.post('/api/referrals/pending', (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const referrerId = sanitizeSimpleId(String(body.referrerId || ''));
  const referredUserId = sanitizeSimpleId(String(body.referredUserId || ''));
  if (!referrerId || !referredUserId || referrerId === referredUserId) {
    res.json({ ok: false });
    return;
  }
  const existing = store.referrals.find((r) => r.referredUserId === referredUserId);
  if (existing) {
    res.json({ ok: false, referral: existing });
    return;
  }
  const referrerProfile = store.userProfiles[referrerId];
  const nowIso = new Date().toISOString();
  const record: ReferralRecord = {
    id: referredUserId,
    referrerId,
    referrerName: String(body.referrerName || referrerProfile?.displayName || 'Friend').slice(0, 80),
    referrerEmail: String(body.referrerEmail || referrerProfile?.email || '').slice(0, 160),
    referredUserId,
    referredName: String(body.referredName || 'Customer').slice(0, 80),
    referredEmail: String(body.referredEmail || '').slice(0, 160),
    status: 'Pending',
    rewardAmountInr: Math.max(0, Math.round(Number(body.rewardAmountInr ?? store.settings.referralRewardInr ?? 50))),
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  store.referrals.unshift(record);
  saveStore();
  res.json({ ok: true, referral: record });
});

app.post('/api/referrals/processing', (req: Request, res: Response) => {
  const referredUserId = sanitizeSimpleId(String(req.body?.referredUserId || ''));
  const orderNumber = sanitizeSimpleId(String(req.body?.orderNumber || ''), 60);
  const existing = store.referrals.find((r) => r.referredUserId === referredUserId);
  if (!existing || existing.status !== 'Pending') {
    res.json({ ok: false });
    return;
  }
  existing.status = 'Processing';
  existing.orderNumber = orderNumber;
  existing.updatedAt = new Date().toISOString();
  saveStore();
  res.json({ ok: true });
});

// Withdrawals
app.get('/api/users/:uid/withdrawals', (req: Request, res: Response) => {
  const uid = sanitizeSimpleId(String(req.params.uid || ''));
  const list = store.withdrawals
    .filter((w) => w.userId === uid)
    .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  res.json({ withdrawals: list });
});

app.post('/api/withdrawals', (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const userId = sanitizeSimpleId(String(body.userId || ''));
  const amountInr = Math.round(Number(body.amountInr) || 0);
  const minW = Math.max(10, Math.round(Number(store.settings.minWithdrawalInr ?? 50)));
  if (!userId || amountInr < minW) {
    res.status(400).json({ error: `Minimum withdrawal is ₹${minW}.` });
    return;
  }
  const wallet = getOrCreateWallet(userId, String(body.userEmail || ''), String(body.userName || ''));
  if (wallet.balanceInr < amountInr) {
    res.status(400).json({ error: 'Insufficient wallet balance.' });
    return;
  }
  const nowIso = new Date().toISOString();
  wallet.balanceInr -= amountInr;
  wallet.totalWithdrawnInr += amountInr;
  wallet.updatedAt = nowIso;

  const wr: WithdrawalRequest = {
    id: `wd_${Date.now().toString(36)}_${crypto.randomBytes(2).toString('hex')}`,
    userId,
    userName: String(body.userName || 'Customer').slice(0, 100),
    userEmail: String(body.userEmail || '').slice(0, 160),
    amountInr,
    payoutMethod: body.payoutMethod === 'Bank' ? 'Bank' : 'UPI',
    payoutDetails: String(body.payoutDetails || '').slice(0, 300),
    country: typeof body.country === 'string' ? body.country.slice(0, 12) : 'IN',
    bankDetails:
      body.bankDetails && typeof body.bankDetails === 'object'
        ? (body.bankDetails as WithdrawalRequest['bankDetails'])
        : undefined,
    status: 'Pending',
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  store.withdrawals.unshift(wr);
  saveStore();
  res.status(201).json({ ok: true, request: wr, wallet });
});

// Reseller orders & COD blocks
app.get('/api/users/:uid/reseller-orders', (req: Request, res: Response) => {
  const uid = sanitizeSimpleId(String(req.params.uid || ''));
  const list = store.resellerOrders
    .filter((r) => r.resellerId === uid)
    .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  res.json({ resellerOrders: list });
});

app.post('/api/reseller-orders', (req: Request, res: Response) => {
  const records = Array.isArray(req.body?.records) ? req.body.records : [];
  const nowIso = new Date().toISOString();
  for (const raw of records.slice(0, 50)) {
    if (!raw || typeof raw !== 'object') continue;
    const r = raw as Partial<ResellerOrderRecord>;
    if (!r.resellerId || !r.orderNumber || !r.productId || !r.totalMarginInr) continue;
    const id = sanitizeSimpleId(r.id || `rs_${r.orderNumber}_${r.productId}_${crypto.randomBytes(2).toString('hex')}`);
    if (store.resellerOrders.some((x) => x.id === id)) continue;
    store.resellerOrders.unshift({
      id,
      resellerId: sanitizeSimpleId(r.resellerId),
      resellerName: r.resellerName ? String(r.resellerName).slice(0, 80) : undefined,
      resellerEmail: r.resellerEmail ? String(r.resellerEmail).slice(0, 160) : undefined,
      buyerId: sanitizeSimpleId(String(r.buyerId || '')),
      buyerName: r.buyerName ? String(r.buyerName).slice(0, 80) : undefined,
      orderNumber: sanitizeSimpleId(r.orderNumber, 60),
      productId: sanitizeSimpleId(r.productId),
      productName: String(r.productName || 'Product').slice(0, 160),
      variant: r.variant ? String(r.variant).slice(0, 80) : undefined,
      quantity: Math.max(1, Math.round(Number(r.quantity) || 1)),
      baseUnitPriceInr: Math.max(0, Math.round(Number(r.baseUnitPriceInr) || 0)),
      marginPerUnitInr: Math.max(0, Math.round(Number(r.marginPerUnitInr) || 0)),
      totalMarginInr: Math.max(0, Math.min(250000, Math.round(Number(r.totalMarginInr) || 0))),
      status: 'Pending',
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  }
  saveStore();
  res.json({ ok: true });
});

app.get('/api/reseller-blocks/:resellerId', (req: Request, res: Response) => {
  const rid = sanitizeSimpleId(String(req.params.resellerId || ''));
  res.json({ blocked: Boolean(store.resellerBlocks[rid]?.blocked) });
});

// Short links (reseller & legacy)
app.post('/api/short-links', (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const productId = sanitizeSimpleId(String(body.productId || ''));
  if (!productId) {
    res.status(400).json({ error: 'Product ID required.' });
    return;
  }
  const chars = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  let code = '';
  for (let attempt = 0; attempt < 5; attempt++) {
    const bytes = crypto.randomBytes(6);
    code = Array.from(bytes)
      .map((b) => chars[b % chars.length])
      .join('');
    if (!store.shortLinks[code]) break;
  }
  const resellerId =
    typeof body.resellerId === 'string' && body.resellerId.trim()
      ? sanitizeSimpleId(body.resellerId)
      : undefined;
  const marginInr =
    resellerId && Number.isFinite(Number(body.marginInr)) && Number(body.marginInr) >= 1
      ? Math.min(50000, Math.round(Number(body.marginInr)))
      : undefined;
  store.shortLinks[code] = {
    code,
    ownerId: typeof body.ownerId === 'string' ? sanitizeSimpleId(body.ownerId) : 'store',
    productId,
    resellerId,
    marginInr,
    resellerName:
      resellerId && typeof body.resellerName === 'string' && body.resellerName.trim()
        ? body.resellerName.trim().slice(0, 80)
        : undefined,
    createdAt: new Date().toISOString(),
  };
  saveStore();
  res.status(201).json({ code });
});

app.get('/api/short-links/:code', (req: Request, res: Response) => {
  const code = String(req.params.code || '').trim();
  if (!/^[a-zA-Z0-9]{4,16}$/.test(code)) {
    res.status(400).json({ error: 'Invalid short code.' });
    return;
  }
  const rec = store.shortLinks[code];
  if (!rec) {
    res.status(404).json({ error: 'Short link not found.' });
    return;
  }
  res.json({ record: rec });
});

/* ==================== PROTECTED ADMIN DATA APIS ==================== */

app.post('/api/admin/catalog/sync', requireAdmin, (req: Request, res: Response) => {
  const incoming = Array.isArray(req.body?.products) ? (req.body.products as Product[]) : [];
  let added = 0;
  const existingIds = new Set(store.products.map((p) => p.id));
  for (const raw of incoming) {
    if (!raw || !raw.id || !raw.name) continue;
    if (existingIds.has(raw.id)) continue;
    const saved = normalizeProductImagesOnDisk(raw);
    store.products.push(saved);
    existingIds.add(saved.id);
    added += 1;
  }
  saveStore();
  res.json({ ok: true, added, products: store.products });
});

app.get('/api/admin/export', requireAdmin, (_req: Request, res: Response) => {
  const safeExport = {
    products: store.products,
    settings: store.settings,
    orders: store.orders,
    referrals: store.referrals,
    resellerOrders: store.resellerOrders,
    withdrawals: store.withdrawals,
    userProfiles: store.userProfiles,
    notifications: store.notifications,
    exportedAt: new Date().toISOString(),
  };
  res.setHeader('Content-Disposition', 'attachment; filename="brand-store-backup.json"');
  res.json(safeExport);
});

app.post('/api/admin/notifications', requireAdmin, (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const title = typeof body.title === 'string' ? body.title.trim().slice(0, 120) : '';
  const message = typeof body.message === 'string' ? body.message.trim().slice(0, 400) : '';
  if (!title || !message) {
    res.status(400).json({ error: 'Title and message are required.' });
    return;
  }
  const notif: StoreNotification = {
    id: `ntf_${Date.now().toString(36)}_${crypto.randomBytes(2).toString('hex')}`,
    title,
    message,
    type:
      body.type === 'product' ||
      body.type === 'product_update' ||
      body.type === 'settings' ||
      body.type === 'promo' ||
      body.type === 'reward' ||
      body.type === 'announcement'
        ? body.type
        : 'announcement',
    targetProductId: typeof body.targetProductId === 'string' ? body.targetProductId.slice(0, 120) : undefined,
    imageUrl: typeof body.imageUrl === 'string' && isSafeImageUrl(body.imageUrl) ? body.imageUrl : undefined,
    ownerId: 'admin',
    createdAt: new Date().toISOString(),
  };
  store.notifications.unshift(notif);
  store.notifications = store.notifications.slice(0, 50);
  saveStore();
  res.status(201).json({ ok: true, notification: notif });
});

app.get('/api/admin/referrals', requireAdmin, (_req: Request, res: Response) => {
  res.json({ referrals: store.referrals });
});

app.post('/api/admin/referrals/:id/approve', requireAdmin, (req: Request, res: Response) => {
  const rid = sanitizeSimpleId(String(req.params.id || ''));
  const ref = store.referrals.find((r) => r.id === rid || r.referredUserId === rid);
  if (!ref || ref.status === 'Completed') {
    res.status(404).json({ error: 'Referral not found or already completed.' });
    return;
  }
  const nowIso = new Date().toISOString();
  ref.status = 'Completed';
  ref.creditedAt = nowIso;
  ref.updatedAt = nowIso;
  const wallet = getOrCreateWallet(ref.referrerId, ref.referrerEmail, ref.referrerName);
  wallet.balanceInr += Math.max(0, Math.round(ref.rewardAmountInr || 0));
  wallet.totalEarnedInr += Math.max(0, Math.round(ref.rewardAmountInr || 0));
  wallet.updatedAt = nowIso;
  saveStore();
  res.json({ ok: true, referral: ref, wallet });
});

app.get('/api/admin/withdrawals', requireAdmin, (_req: Request, res: Response) => {
  res.json({ withdrawals: store.withdrawals });
});

app.put('/api/admin/withdrawals/:id/status', requireAdmin, (req: Request, res: Response) => {
  const wid = sanitizeSimpleId(String(req.params.id || ''));
  const wr = store.withdrawals.find((w) => w.id === wid);
  if (!wr) {
    res.status(404).json({ error: 'Withdrawal request not found.' });
    return;
  }
  const nextStatus = req.body?.status;
  if (nextStatus !== 'Pending' && nextStatus !== 'Paid' && nextStatus !== 'Rejected') {
    res.status(400).json({ error: 'Invalid status.' });
    return;
  }
  const prevStatus = wr.status;
  const nowIso = new Date().toISOString();
  wr.status = nextStatus;
  if (typeof req.body?.adminNote === 'string') {
    wr.adminNote = req.body.adminNote.trim().slice(0, 240) || undefined;
  }
  wr.updatedAt = nowIso;
  if (nextStatus === 'Rejected' && prevStatus !== 'Rejected') {
    const wallet = getOrCreateWallet(wr.userId, wr.userEmail, wr.userName);
    wallet.balanceInr += wr.amountInr;
    wallet.totalWithdrawnInr = Math.max(0, wallet.totalWithdrawnInr - wr.amountInr);
    wallet.updatedAt = nowIso;
  }
  saveStore();
  res.json({ ok: true, request: wr });
});

app.get('/api/admin/reseller-orders', requireAdmin, (_req: Request, res: Response) => {
  res.json({ resellerOrders: store.resellerOrders });
});

app.post('/api/admin/reseller-orders/:id/credit', requireAdmin, (req: Request, res: Response) => {
  const rid = sanitizeSimpleId(String(req.params.id || ''));
  const rec = store.resellerOrders.find((r) => r.id === rid);
  if (!rec || rec.status === 'Credited' || rec.status === 'Cancelled') {
    res.status(404).json({ error: 'Reseller order not eligible for credit.' });
    return;
  }
  const nowIso = new Date().toISOString();
  rec.status = 'Credited';
  rec.creditedAt = nowIso;
  rec.updatedAt = nowIso;
  const wallet = getOrCreateWallet(rec.resellerId, rec.resellerEmail, rec.resellerName);
  wallet.balanceInr += rec.totalMarginInr;
  wallet.totalEarnedInr += rec.totalMarginInr;
  wallet.updatedAt = nowIso;
  saveStore();
  res.json({ ok: true, record: rec });
});

app.post('/api/admin/reseller-orders/auto-credit', requireAdmin, (_req: Request, res: Response) => {
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  let count = 0;
  for (const rec of store.resellerOrders) {
    if (rec.status !== 'Processing' || !rec.eligibleAt) continue;
    if (new Date(rec.eligibleAt).getTime() <= nowMs) {
      rec.status = 'Credited';
      rec.creditedAt = nowIso;
      rec.updatedAt = nowIso;
      const wallet = getOrCreateWallet(rec.resellerId, rec.resellerEmail, rec.resellerName);
      wallet.balanceInr += rec.totalMarginInr;
      wallet.totalEarnedInr += rec.totalMarginInr;
      wallet.updatedAt = nowIso;
      count += 1;
    }
  }
  if (count > 0) saveStore();
  res.json({ ok: true, creditedCount: count });
});

app.get('/api/admin/users', requireAdmin, (_req: Request, res: Response) => {
  const list = Object.values(store.userProfiles).sort((a, b) =>
    (b.lastSeenAt || '').localeCompare(a.lastSeenAt || '')
  );
  res.json({ users: list });
});

app.get('/api/admin/reseller-blocks', requireAdmin, (_req: Request, res: Response) => {
  res.json({ blocks: store.resellerBlocks });
});

app.put('/api/admin/reseller-blocks/:resellerId', requireAdmin, (req: Request, res: Response) => {
  const rid = sanitizeSimpleId(String(req.params.resellerId || ''));
  const blocked = Boolean(req.body?.blocked);
  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 200) : undefined;
  const nowIso = new Date().toISOString();
  const rec: ResellerBlockRecord = { resellerId: rid, blocked, reason, updatedAt: nowIso };
  store.resellerBlocks[rid] = rec;
  if (store.userProfiles[rid]) {
    store.userProfiles[rid].resellerBlocked = blocked;
    store.userProfiles[rid].resellerBlockedAt = blocked ? nowIso : undefined;
    store.userProfiles[rid].resellerBlockReason = blocked ? reason : undefined;
    store.userProfiles[rid].updatedAt = nowIso;
  }
  saveStore();
  res.json({ ok: true, block: rec });
});

app.post('/api/admin/wallets/:uid/credit', requireAdmin, (req: Request, res: Response) => {
  const uid = sanitizeSimpleId(String(req.params.uid || ''));
  const amount = Math.round(Number(req.body?.amountInr) || 0);
  if (!uid || amount <= 0) {
    res.status(400).json({ error: 'Valid amount required.' });
    return;
  }
  const wallet = getOrCreateWallet(uid, String(req.body?.email || ''), String(req.body?.displayName || ''));
  wallet.balanceInr += amount;
  wallet.totalEarnedInr += amount;
  wallet.updatedAt = new Date().toISOString();
  saveStore();
  res.json({ ok: true, wallet });
});

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';
  const port = Number(process.env.PORT || 3000);

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.resolve(distDir, 'index.html'));
      });
    }
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`Brand Store server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
