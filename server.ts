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
  RazorpayMethod,
  ReturnRequestStatus,
  StoreSettings,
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

interface PersistedStore {
  adminHash: string | null;
  products: Product[];
  settings: StoreSettings;
  orders: OrderRecord[];
}

function loadStore(): PersistedStore {
  try {
    if (fs.existsSync(STORE_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(STORE_FILE, 'utf8')) as Partial<PersistedStore>;
      return {
        adminHash: typeof parsed.adminHash === 'string' ? parsed.adminHash : null,
        products: Array.isArray(parsed.products) ? parsed.products : SEED_PRODUCTS,
        settings: {
          ...DEFAULT_STORE_SETTINGS,
          ...(parsed.settings ?? {}),
          codEnabled:
            typeof parsed.settings?.codEnabled === 'boolean'
              ? parsed.settings.codEnabled
              : DEFAULT_STORE_SETTINGS.codEnabled,
        },
        orders: Array.isArray(parsed.orders) ? parsed.orders : [],
      };
    }
  } catch (err) {
    console.error('Failed to read store.json, initializing defaults:', err);
  }
  return {
    adminHash: null,
    products: SEED_PRODUCTS,
    settings: DEFAULT_STORE_SETTINGS,
    orders: [],
  };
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
    const product = validateProductPayload(req.body);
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
    const updated = validateProductPayload(req.body, id);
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
  order.fulfillmentStatus = status;
  if (status === 'Delivered' && !order.deliveredAt) {
    order.deliveredAt = new Date().toISOString();
  }
  if (status === 'Cancelled' && !order.cancelledAt) {
    order.cancelledAt = new Date().toISOString();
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
  order.updatedAt = new Date().toISOString();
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
