import { ChangeEvent, FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Banknote,
  Bell,
  Check,
  ChevronRight,
  Cloud,
  Copy,
  Download,
  FileText,
  Gift,
  Globe,
  ImagePlus,
  Lock,
  Mail,
  MessageCircle,
  Package,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  TrendingUp,
  Users,
  Video,
  Wallet,
  X,
} from 'lucide-react';
import { processProductImage } from '../utils/productImageCleaner';
import {
  ALL_PAYMENT_METHODS,
  COUNTRIES,
  DEFAULT_STORE_SETTINGS,
  formatInr,
  getCountryByCode,
  SEED_PRODUCTS,
  SUPPORTED_CURRENCIES,
} from '../catalog/pricing';
import { hydrateProductImages } from '../catalog/products';
import {
  auth,
  isVerifiedAdminEmail,
  onAuthStateChanged,
  signInWithGoogle,
  signOutFirebase,
  type User as FirebaseUser,
} from '../lib/firebase';
import {
  approveAndCreditReferral,
  attachDeliveryToReferral,
  attachDeliveryToResellerOrders,
  autoCreditEligibleResellerMargins,
  broadcastStoreNotification,
  cancelResellerOrdersForOrder,
  creditResellerOrderMargin,
  deleteCloudProduct,
  fetchAllReferrals,
  fetchAllResellerBlocks,
  fetchAllResellerOrders,
  fetchCloudCatalogDetailed,
  fetchCloudOrders,
  saveCloudOrder,
  saveCloudProduct,
  saveCloudSettings,
  setResellerBlockedStatus,
  setServerAdminToken,
  subscribeAllUserProfiles,
  subscribeAllWithdrawals,
  syncAllCatalogToCloud,
  updateWithdrawalStatus,
} from '../lib/firestoreStore';
import { loadCatalogFromIdb, saveCatalogToIdb } from '../utils/catalogIdbCache';
import { InvoiceModal } from './InvoiceModal';
import {
  CurrencyCode,
  OrderFulfillmentStatus,
  OrderRecord,
  Product,
  ProductCategory,
  RazorpayMethod,
  ReferralRecord,
  ResellerBlockRecord,
  ResellerOrderRecord,
  ReturnRequestStatus,
  StoreSettings,
  UserProfileRecord,
  WithdrawalRequest,
} from '../types';
import { playNotificationChime } from '../utils/productAlerts';
import {
  getGoogleDriveVideoEmbedUrl,
  getYouTubeEmbedUrl,
  isLikelyUnsupportedMobileVideo,
  isSafeVideoUrl,
  normalizeDirectVideoUrl,
} from '../utils/videoHelpers';
import {
  getColorHex,
  getVariantThumbnailUrl,
  isLightSwatchHex,
  parseColorVariants,
  sanitizeVariantImageIndex,
  sanitizeVariantImageIndices,
} from '../utils/variantAndDelivery';
import { getBankFieldConfig } from '../utils/bankValidation';
import {
  buildCustomerGmailComposeUrl,
  buildCustomerMailtoUrl,
  buildCustomerWhatsAppUrl,
  buildOrderUpdateEmailContent,
  formatFullAddress,
} from '../utils/orderHelpers';
import {
  getCategorySizeGroup,
  getDefaultSizesForCategory,
  getProductSizes,
  getSizePresetsForCategory,
  sanitizeSizes,
} from '../utils/sizeHelpers';

interface AdminPanelProps {
  country?: string;
  currency?: CurrencyCode;
  cloudCatalog?: Product[];
  cloudSettings?: StoreSettings;
  onCountryChange?: (countryCode: string) => void;
  onAutoDetectCountry?: () => void;
  onCurrencyChange?: (currency: CurrencyCode) => void;
  onCatalogUpdated: (products: Product[], settings: StoreSettings) => void;
  onOrdersUpdated?: (orders: OrderRecord[]) => void;
}

type AdminTab = 'products' | 'payments' | 'orders' | 'rewards' | 'customers';

interface AuthStatus {
  loading: boolean;
  serverAvailable: boolean;
  needsSetup: boolean;
  managedByEnv: boolean;
  razorpayConfigured: boolean;
}

interface ProductFormState {
  id?: string;
  name: string;
  category: Exclude<ProductCategory, 'All'>;
  subtitle: string;
  description: string;
  priceInr: string;
  mrpInr: string;
  variantsText: string;
  sizes: string[];
  availability: 'In Stock' | 'Limited Run';
  targetMarket: 'india' | 'international' | 'both';
  codAvailable: boolean;
  stockQuantity: string;
  images: string[];
  variantImageIndex: Record<string, number>;
  variantImageIndices: Record<string, number[]>;
  videoUrl: string;
  isDigital: boolean;
}

const EMPTY_FORM: ProductFormState = {
  name: '',
  category: 'Audio',
  subtitle: '',
  description: '',
  priceInr: '',
  mrpInr: '',
  variantsText: 'Standard',
  sizes: [],
  availability: 'In Stock',
  targetMarket: 'both',
  codAvailable: true,
  stockQuantity: '',
  images: [],
  variantImageIndex: {},
  variantImageIndices: {},
  videoUrl: '',
  isDigital: false,
};

const PRODUCT_CATEGORIES: Array<Exclude<ProductCategory, 'All'>> = [
  'Electronics',
  'Fashion & Dress',
  'Audio',
  'Desk',
  'Carry',
  'Home',
  'Beauty',
  'Watches',
  'Shoes',
  'Accessories',
  'Toys & Kids',
  'Sports',
  'Gift',
  'Other',
];

const FULFILLMENT_OPTIONS: OrderFulfillmentStatus[] = [
  'Confirmed',
  'Packed',
  'Shipped',
  'Delivered',
  'Cancelled',
];

const RETURN_STATUS_OPTIONS: ReturnRequestStatus[] = [
  'Requested',
  'Approved',
  'Rejected',
  'Refunded',
];

const LOCAL_ADMIN_HASH_KEY = 'saidul_store_admin_hash_v1';
const LOCAL_CATALOG_KEY = 'saidul_store_catalog_v1';
const LOCAL_SETTINGS_KEY = 'saidul_store_settings_v1';
const LOCAL_ORDERS_KEY = 'saidul_store_orders_v1';
const MAX_PRODUCT_IMAGES = 30;
const MAX_PHOTOS_PER_COLOR = 5;

async function sha256Hex(text: string): Promise<string> {
  const encoded = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', encoded);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function readLocalJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeLocalJson(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

function fileToDataUrl(file: File): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read file.'));
    reader.readAsDataURL(file);
  });
}

async function encodeHdDataUrl(
  rawUrl: string,
  preferredMime: string,
  maxSide: number,
  quality: number
): Promise<string> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Could not decode image.'));
    el.src = rawUrl;
  });

  let { width, height } = img;
  if (width > maxSide || height > maxSide) {
    const scale = maxSide / Math.max(width, height);
    width = Math.round(width * scale);
    height = Math.round(height * scale);
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return rawUrl;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, width, height);

  const targetMime = preferredMime === 'image/png' ? 'image/webp' : preferredMime === 'image/webp' ? 'image/webp' : 'image/jpeg';
  const encoded = canvas.toDataURL(targetMime, quality);
  if (targetMime === 'image/webp' && !encoded.startsWith('data:image/webp')) {
    return canvas.toDataURL('image/jpeg', quality);
  }
  return encoded;
}

/**
 * Lightweight HD uploader optimized for Free Firebase Spark + GitHub Pages:
 * converts photos to crisp compact WebP (960px, q=0.74) so Firestore docs stay tiny
 * and consume far fewer 4 KiB read units while staying sharp on mobile & desktop.
 */
async function compressImageToDataUrl(file: File, compactForMulti = false): Promise<string> {
  const rawUrl = await fileToDataUrl(file);
  if (compactForMulti) {
    return encodeHdDataUrl(rawUrl, 'image/webp', 880, 0.72);
  }
  return encodeHdDataUrl(rawUrl, 'image/webp', 960, 0.76);
}

export function AdminPanel({
  country = 'IN',
  currency = 'INR',
  cloudCatalog,
  cloudSettings,
  onCountryChange,
  onAutoDetectCountry,
  onCurrencyChange,
  onCatalogUpdated,
  onOrdersUpdated,
}: AdminPanelProps) {
  const [authStatus, setAuthStatus] = useState<AuthStatus>({
    loading: true,
    serverAvailable: true,
    needsSetup: false,
    managedByEnv: false,
    razorpayConfigured: false,
  });
  // Session token lives strictly in React memory (never persisted to localStorage)
  const [token, setToken] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authSubmitting, setAuthSubmitting] = useState(false);

  const [activeTab, setActiveTab] = useState<AdminTab>('products');
  const [products, setProducts] = useState<Product[]>([]);
  const [settings, setSettings] = useState<StoreSettings | null>(null);
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [notice, setNotice] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);

  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<ProductFormState>(EMPTY_FORM);
  const [customSizeDraft, setCustomSizeDraft] = useState('');
  const [colorDraft, setColorDraft] = useState('');
  const [previewColor, setPreviewColor] = useState('');
  const [uploadingColorKey, setUploadingColorKey] = useState<string | null>(null);
  const [imageUrlDraft, setImageUrlDraft] = useState('');
  const [uploadingImage, setUploadingImage] = useState(false);
  const [autoCleanHd, setAutoCleanHd] = useState(true);
  const [cleaningExisting, setCleaningExisting] = useState(false);
  const [uploadingVideo, setUploadingVideo] = useState(false);
  const [videoPreviewError, setVideoPreviewError] = useState(false);
  const [savingProduct, setSavingProduct] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [emailOrder, setEmailOrder] = useState<OrderRecord | null>(null);
  const [emailSubject, setEmailSubject] = useState('');
  const [emailBody, setEmailBody] = useState('');
  const [emailFeedback, setEmailFeedback] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);
  const [orderDrafts, setOrderDrafts] = useState<
    Record<
      string,
      {
        status: OrderFulfillmentStatus;
        courierName: string;
        trackingNumber: string;
        statusNote: string;
        returnStatus: ReturnRequestStatus;
        returnAdminNote: string;
      }
    >
  >({});
  const [savingOrderId, setSavingOrderId] = useState<string | null>(null);
  const [cloudUser, setCloudUser] = useState<FirebaseUser | null>(auth.currentUser);
  const [cloudBusy, setCloudBusy] = useState(false);
  const [orderSearch, setOrderSearch] = useState('');
  const [orderStatusFilter, setOrderStatusFilter] = useState<
    'All' | OrderFulfillmentStatus | 'Returns'
  >('All');
  const [orderDateFilter, setOrderDateFilter] = useState<'all' | 'today' | '7d' | '30d'>('all');
  const [orderFiltersOpen, setOrderFiltersOpen] = useState(false);
  const [selectedAdminOrderNumber, setSelectedAdminOrderNumber] = useState<string | null>(null);
  const [invoiceOrder, setInvoiceOrder] = useState<OrderRecord | null>(null);
  const [referrals, setReferrals] = useState<ReferralRecord[]>([]);
  const [resellerOrders, setResellerOrders] = useState<ResellerOrderRecord[]>([]);
  const [withdrawals, setWithdrawals] = useState<WithdrawalRequest[]>([]);
  const [rewardsLoading, setRewardsLoading] = useState(false);
  const [payoutNoteMap, setPayoutNoteMap] = useState<Record<string, string>>({});
  const [busyWithdrawalId, setBusyWithdrawalId] = useState<string | null>(null);
  const [busyReferralId, setBusyReferralId] = useState<string | null>(null);
  const [busyResellerId, setBusyResellerId] = useState<string | null>(null);
  const [userProfiles, setUserProfiles] = useState<UserProfileRecord[]>([]);
  const [resellerBlocks, setResellerBlocks] = useState<Record<string, ResellerBlockRecord>>({});
  const [customerSearch, setCustomerSearch] = useState('');
  const [busyBlockUserId, setBusyBlockUserId] = useState<string | null>(null);
  const [nowTick, setNowTick] = useState<number>(() => Date.now());
  const [announcementTitle, setAnnouncementTitle] = useState('');
  const [announcementMsg, setAnnouncementMsg] = useState('');
  const [sendingAnnouncement, setSendingAnnouncement] = useState(false);

  useEffect(() => {
    const id = window.setInterval(() => setNowTick(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => setCloudUser(u));
    return unsub;
  }, []);

  useEffect(() => {
    setServerAdminToken(token);
    return () => {
      if (!token) setServerAdminToken(null);
    };
  }, [token]);

  const isCloudAdminUser = Boolean(cloudUser && isVerifiedAdminEmail(cloudUser));

  useEffect(() => {
    if (!isCloudAdminUser) {
      setWithdrawals([]);
      setReferrals([]);
      setResellerOrders([]);
      setUserProfiles([]);
      setResellerBlocks({});
      return;
    }
    let initialLoaded = false;
    let knownPendingIds = new Set<string>();

    const unsubWithdrawals = subscribeAllWithdrawals((list) => {
      const pending = list.filter((w) => w.status === 'Pending');
      if (initialLoaded) {
        const hasNewPending = pending.some((w) => !knownPendingIds.has(w.id));
        if (hasNewPending) {
          playNotificationChime();
          setNotice({
            type: 'ok',
            text: 'New withdrawal request received! Check Referrals & Payouts tab (24h payout).',
          });
        }
      }
      knownPendingIds = new Set(pending.map((w) => w.id));
      initialLoaded = true;
      setWithdrawals(list);
    });

    const unsubProfiles = subscribeAllUserProfiles((list) => {
      setUserProfiles(list);
    });

    setRewardsLoading(true);
    Promise.all([fetchAllReferrals(), fetchAllResellerOrders(), fetchAllResellerBlocks()])
      .then(async ([refList, resellerList, blockMap]) => {
        setReferrals(refList);
        setResellerOrders(resellerList);
        setResellerBlocks(blockMap);
        const autoCount = await autoCreditEligibleResellerMargins();
        if (autoCount > 0) {
          const refreshed = await fetchAllResellerOrders();
          setResellerOrders(refreshed);
          setNotice({
            type: 'ok',
            text: `Auto-credited ${autoCount} reseller margin payout(s) after 7 days of delivery!`,
          });
        }
      })
      .finally(() => setRewardsLoading(false));

    return () => {
      unsubWithdrawals();
      unsubProfiles();
    };
  }, [isCloudAdminUser]);

  // Reuse live settings passed from App.tsx (zero duplicate Firestore listeners)
  useEffect(() => {
    if (!cloudSettings) return;
    setSettings((prev) => (prev ? prev : cloudSettings));
  }, [cloudSettings]);

  const hasLoadedCloudProductsRef = useRef(false);

  // Reuse live catalog passed from App.tsx & persist to IndexedDB (zero duplicate Firestore reads)
  useEffect(() => {
    if (Array.isArray(cloudCatalog) && cloudCatalog.length > 0) {
      hasLoadedCloudProductsRef.current = true;
      setProducts(hydrateProductImages(cloudCatalog));
      void saveCatalogToIdb(cloudCatalog);
    }
  }, [cloudCatalog]);

  const checkStatus = useCallback(async () => {
    const localKeyConfigured = Boolean(import.meta.env.VITE_RAZORPAY_KEY_ID?.trim());
    const localNeedsSetup = !localStorage.getItem(LOCAL_ADMIN_HASH_KEY);
    try {
      const res = await fetch('./api/admin/status', { headers: { Accept: 'application/json' } });
      const contentType = res.headers.get('content-type') || '';
      if (!res.ok || !contentType.includes('application/json')) {
        setAuthStatus({
          loading: false,
          serverAvailable: false,
          needsSetup: localNeedsSetup,
          managedByEnv: false,
          razorpayConfigured: localKeyConfigured,
        });
        return;
      }
      const data = (await res.json()) as {
        needsSetup: boolean;
        managedByEnv: boolean;
        razorpayConfigured: boolean;
      };
      setAuthStatus({
        loading: false,
        serverAvailable: true,
        needsSetup: data.needsSetup,
        managedByEnv: data.managedByEnv,
        razorpayConfigured: data.razorpayConfigured,
      });
    } catch {
      setAuthStatus({
        loading: false,
        serverAvailable: false,
        needsSetup: localNeedsSetup,
        managedByEnv: false,
        razorpayConfigured: localKeyConfigured,
      });
    }
  }, []);

  const loadLocalOverview = useCallback(() => {
    const savedProducts = readLocalJson<Product[]>(LOCAL_CATALOG_KEY, SEED_PRODUCTS);
    const localSavedSettings = readLocalJson<Partial<StoreSettings>>(LOCAL_SETTINGS_KEY, {});
    const savedSettings: StoreSettings = {
      ...DEFAULT_STORE_SETTINGS,
      ...localSavedSettings,
      storeName:
        !localSavedSettings.storeName || localSavedSettings.storeName === 'Saidul Store'
          ? DEFAULT_STORE_SETTINGS.storeName
          : localSavedSettings.storeName,
      codEnabled:
        typeof localSavedSettings.codEnabled === 'boolean'
          ? localSavedSettings.codEnabled
          : DEFAULT_STORE_SETTINGS.codEnabled,
    };
    const savedOrders = readLocalJson<OrderRecord[]>(LOCAL_ORDERS_KEY, []);
    const hydrated = hydrateProductImages(
      Array.isArray(savedProducts) && savedProducts.length > 0 ? savedProducts : SEED_PRODUCTS
    );
    if (!hasLoadedCloudProductsRef.current) {
      setProducts(hydrated);
    }
    setSettings(savedSettings);
    setOrders(Array.isArray(savedOrders) ? savedOrders : []);

    // Hydrate from IndexedDB first (zero Firestore reads) if App hasn't already supplied live cloud products
    if (!hasLoadedCloudProductsRef.current) {
      void loadCatalogFromIdb().then((cached) => {
        if (!hasLoadedCloudProductsRef.current && cached && cached.length > 0) {
          setProducts(hydrateProductImages(cached));
        }
      });
    }
  }, []);

  const loadOverview = useCallback(
    async (bearer: string) => {
      if (bearer === 'local-mode' || bearer === 'cloud-admin') {
        loadLocalOverview();
        if (bearer === 'cloud-admin' || isVerifiedAdminEmail(auth.currentUser)) {
          const cloudOrders = await fetchCloudOrders();
          if (cloudOrders) {
            const sorted = [...cloudOrders].sort((a, b) =>
              (b.createdAt || '').localeCompare(a.createdAt || '')
            );
            setOrders(sorted);
            onOrdersUpdated?.(sorted);
          }
        }
        return;
      }
      const res = await fetch('./api/admin/overview', {
        headers: { Authorization: `Bearer ${bearer}`, Accept: 'application/json' },
      });
      if (res.status === 401) {
        setToken(null);
        setAuthError('Session expired. Please sign in again.');
        return;
      }
      if (!res.ok) return;
      const data = (await res.json()) as {
        products: Product[];
        settings: StoreSettings;
        orders: OrderRecord[];
        razorpayConfigured: boolean;
        managedByEnv: boolean;
      };
      setProducts(hydrateProductImages(data.products));
      setSettings(data.settings);
      setOrders(data.orders);
      setAuthStatus((prev) => ({
        ...prev,
        razorpayConfigured: data.razorpayConfigured,
        managedByEnv: data.managedByEnv,
      }));
    },
    [loadLocalOverview, onOrdersUpdated]
  );

  useEffect(() => {
    checkStatus();
  }, [checkStatus]);

  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(null), 3200);
    return () => window.clearTimeout(t);
  }, [notice]);

  const handleAuthSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setAuthError(null);

    if (authStatus.needsSetup) {
      if (password.length < 6) {
        setAuthError('Choose a password with at least 6 characters.');
        return;
      }
      if (password !== confirmPassword) {
        setAuthError('Passwords do not match.');
        return;
      }
    }

    setAuthSubmitting(true);
    try {
      if (!authStatus.serverAvailable) {
        const hash = await sha256Hex(password);
        if (authStatus.needsSetup) {
          writeLocalJson(LOCAL_ADMIN_HASH_KEY, hash);
          setAuthStatus((prev) => ({ ...prev, needsSetup: false }));
        } else {
          const savedHash = readLocalJson<string>(LOCAL_ADMIN_HASH_KEY, '');
          if (!savedHash || hash !== savedHash) {
            setAuthError('Incorrect admin password.');
            setAuthSubmitting(false);
            return;
          }
        }
        setPassword('');
        setConfirmPassword('');
        setToken('local-mode');
        loadLocalOverview();
        return;
      }

      const endpoint = authStatus.needsSetup ? './api/admin/setup' : './api/admin/login';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      const data = (await res.json()) as { token?: string; error?: string };
      if (!res.ok || !data.token) {
        setAuthError(data.error || 'Authentication failed.');
        setAuthSubmitting(false);
        return;
      }
      setPassword('');
      setConfirmPassword('');
      setToken(data.token);
      setAuthStatus((prev) => ({ ...prev, needsSetup: false }));
      await loadOverview(data.token);
    } catch {
      setAuthError('Could not complete sign in. Please try again.');
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleLogout = async () => {
    if (token && token !== 'local-mode' && token !== 'cloud-admin') {
      try {
        await fetch('./api/admin/logout', {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
        });
      } catch {
        // ignore network error on logout
      }
    }
    if (auth.currentUser) {
      await signOutFirebase().catch(() => {});
    }
    setServerAdminToken(null);
    setToken(null);
    setFormOpen(false);
    await checkStatus();
  };

  const openNewProductForm = () => {
    setForm(EMPTY_FORM);
    setCustomSizeDraft('');
    setColorDraft('');
    setPreviewColor('');
    setImageUrlDraft('');
    setVideoPreviewError(false);
    setFormOpen(true);
  };

  const openEditProductForm = (product: Product) => {
    const existingImages = (
      Array.isArray(product.images) && product.images.length > 0
        ? product.images
        : product.imageUrl
          ? [product.imageUrl]
          : []
    ).filter((u) => !u.includes('/assets/'));

    const loadedImages = existingImages.slice(0, MAX_PRODUCT_IMAGES);
    const legacyMap =
      sanitizeVariantImageIndex(
        product.variantImageIndex as Record<string, unknown> | undefined,
        product.variants,
        loadedImages.length
      ) || {};
    const multiMap =
      sanitizeVariantImageIndices(
        product.variantImageIndices as Record<string, unknown> | undefined,
        product.variants,
        loadedImages.length
      ) || {};
    // Backfill multiMap from legacy single index when not yet stored
    for (const [k, idx] of Object.entries(legacyMap)) {
      if (!multiMap[k] || multiMap[k].length === 0) {
        multiMap[k] = [idx];
      }
    }
    const targetMarket = product.targetMarket || 'both';
    setForm({
      id: product.id,
      name: product.name,
      category: product.category,
      subtitle: product.subtitle,
      description: product.description,
      priceInr: String(product.priceInr),
      mrpInr: product.mrpInr ? String(product.mrpInr) : '',
      variantsText: product.variants.join(', '),
      sizes: getProductSizes(product),
      availability: product.availability,
      targetMarket,
      codAvailable:
        targetMarket === 'international' ? false : product.codAvailable !== false,
      stockQuantity:
        typeof product.stockQuantity === 'number' ? String(product.stockQuantity) : '',
      images: loadedImages,
      variantImageIndex: legacyMap,
      variantImageIndices: multiMap,
      videoUrl: product.videoUrl || '',
      isDigital: Boolean(product.isDigital),
    });
    setCustomSizeDraft('');
    setColorDraft('');
    setPreviewColor(product.variants[0] || '');
    setImageUrlDraft('');
    setVideoPreviewError(false);
    setFormOpen(true);
  };

  const handleCategoryChange = (nextCat: Exclude<ProductCategory, 'All'>) => {
    setForm((prev) => {
      const nextGroup = getCategorySizeGroup(nextCat);
      const prevGroup = getCategorySizeGroup(prev.category);
      let nextSizes = prev.sizes;
      if (!nextGroup) {
        // Strictly clear sizes for Electronics and non-sized categories
        nextSizes = [];
      } else if (nextGroup !== prevGroup) {
        nextSizes = prev.id ? [] : getDefaultSizesForCategory(nextCat);
      }
      return {
        ...prev,
        category: nextCat,
        sizes: nextSizes,
        isDigital: nextCat === 'Gift' ? prev.isDigital : false,
      };
    });
    setCustomSizeDraft('');
  };

  const toggleFormSize = (size: string) => {
    setForm((prev) => {
      const exists = prev.sizes.some((s) => s.toUpperCase() === size.toUpperCase());
      return {
        ...prev,
        sizes: exists
          ? prev.sizes.filter((s) => s.toUpperCase() !== size.toUpperCase())
          : [...prev.sizes, size].slice(0, 20),
      };
    });
  };

  const handleAddCustomSize = () => {
    const clean = customSizeDraft.trim().slice(0, 20);
    if (!clean || !getCategorySizeGroup(form.category)) return;
    setForm((prev) => {
      if (prev.sizes.some((s) => s.toUpperCase() === clean.toUpperCase())) return prev;
      return { ...prev, sizes: [...prev.sizes, clean].slice(0, 20) };
    });
    setCustomSizeDraft('');
  };

  const handleImageFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const fileList = Array.from(e.target.files ?? []);
    if (fileList.length === 0 || !token) return;

    const remainingSlots = MAX_PRODUCT_IMAGES - form.images.length;
    if (remainingSlots <= 0) {
      setNotice({ type: 'error', text: `You can upload up to ${MAX_PRODUCT_IMAGES} photos per product.` });
      e.target.value = '';
      return;
    }

    const filesToUpload = fileList.slice(0, remainingSlots);
    const useCompact = form.images.length + filesToUpload.length > 3;
    setUploadingImage(true);
    const uploadedUrls: string[] = [];
    let serialRemovedCount = 0;

    try {
      for (const file of filesToUpload) {
        if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
          setNotice({ type: 'error', text: `${file.name}: Use JPG, PNG, or WebP format.` });
          continue;
        }
        const maxSizeBytes = 10 * 1024 * 1024;
        if (file.size > maxSizeBytes) {
          setNotice({
            type: 'error',
            text: `${file.name}: Image must be under 10 MB.`,
          });
          continue;
        }

        if (!authStatus.serverAvailable || token === 'cloud-admin' || isVerifiedAdminEmail(auth.currentUser)) {
          if (autoCleanHd) {
            const processed = await processProductImage(file, {
              removeSerial: true,
              enhanceHd: true,
              maxSide: useCompact ? 880 : 960,
              minLongSide: 720,
              quality: useCompact ? 0.72 : 0.76,
            });
            if (processed.serialRemoved) serialRemovedCount++;
            uploadedUrls.push(processed.dataUrl);
          } else {
            const dataUrl = await compressImageToDataUrl(file, useCompact);
            uploadedUrls.push(dataUrl);
          }
          continue;
        }

        // Server mode: optionally clean bottom-left serial code & HD enhance before upload
        let base64 = '';
        let contentType = file.type;
        if (autoCleanHd) {
          const processed = await processProductImage(file, {
            removeSerial: true,
            enhanceHd: true,
          });
          if (processed.serialRemoved) serialRemovedCount++;
          base64 = processed.dataUrl;
          contentType = processed.dataUrl.startsWith('data:image/webp')
            ? 'image/webp'
            : processed.dataUrl.startsWith('data:image/png')
              ? 'image/png'
              : 'image/jpeg';
        } else {
          base64 = await fileToDataUrl(file);
        }

        const res = await fetch('./api/admin/upload', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            contentType,
            base64,
          }),
        });
        const data = (await res.json()) as { imageUrl?: string; error?: string };
        if (res.ok && data.imageUrl) {
          uploadedUrls.push(data.imageUrl);
        } else {
          setNotice({ type: 'error', text: data.error || 'Image upload failed.' });
        }
      }

      if (uploadedUrls.length > 0) {
        setForm((prev) => ({
          ...prev,
          images: [...prev.images, ...uploadedUrls].slice(0, MAX_PRODUCT_IMAGES),
        }));
        const extras: string[] = [];
        if (autoCleanHd) extras.push('HD enhanced');
        if (serialRemovedCount > 0) {
          extras.push(`${serialRemovedCount} serial ${serialRemovedCount === 1 ? 'no.' : 'nos.'} removed`);
        }
        setNotice({
          type: 'ok',
          text: `${uploadedUrls.length} ${uploadedUrls.length === 1 ? 'photo' : 'photos'} uploaded${
            extras.length > 0 ? ` · ${extras.join(' · ')}` : ''
          }.`,
        });
      }
    } catch {
      setNotice({ type: 'error', text: 'Failed to upload image.' });
    } finally {
      setUploadingImage(false);
      e.target.value = '';
    }
  };

  const handleCleanExistingPhotos = async () => {
    if (form.images.length === 0 || cleaningExisting) return;
    setCleaningExisting(true);
    let serialRemovedCount = 0;
    let enhancedCount = 0;
    try {
      const cleanedImages: string[] = [];
      for (const src of form.images) {
        const processed = await processProductImage(src, {
          removeSerial: true,
          enhanceHd: true,
          maxSide: 960,
          minLongSide: 720,
          quality: 0.76,
        });
        if (processed.serialRemoved) serialRemovedCount++;
        if (processed.enhanced) enhancedCount++;
        cleanedImages.push(processed.dataUrl);
      }
      setForm((prev) => ({
        ...prev,
        images: cleanedImages,
      }));
      setNotice({
        type: 'ok',
        text:
          enhancedCount === 0
            ? 'Could not process external photos (try re-uploading them directly).'
            : `${enhancedCount} ${enhancedCount === 1 ? 'photo' : 'photos'} HD enhanced${
                serialRemovedCount > 0
                  ? ` · ${serialRemovedCount} serial ${serialRemovedCount === 1 ? 'no.' : 'nos.'} removed`
                  : ' · no bottom-left serial code found'
              }. Remember to Save Product!`,
      });
    } catch {
      setNotice({ type: 'error', text: 'Could not clean existing photos.' });
    } finally {
      setCleaningExisting(false);
    }
  };

  const handleAddColor = (rawName: string) => {
    const clean = rawName
      .replace(/[\u0000-\u001F\u007F]/g, '')
      .replace(/,/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 40);
    if (!clean) return;
    setForm((prev) => {
      const current = parseColorVariants(prev.variantsText).filter(
        (v) => v.toLowerCase() !== 'standard'
      );
      if (current.some((c) => c.toLowerCase() === clean.toLowerCase())) {
        return prev;
      }
      const next = [...current, clean].slice(0, 20);
      return { ...prev, variantsText: next.join(', ') };
    });
    setPreviewColor(clean);
    setColorDraft('');
  };

  const handleRemoveColor = (colorToRemove: string) => {
    const targetLower = colorToRemove.toLowerCase();
    setForm((prev) => {
      const current = parseColorVariants(prev.variantsText).filter(
        (v) => v.toLowerCase() !== targetLower
      );
      const nextMap: Record<string, number> = {};
      for (const [k, v] of Object.entries(prev.variantImageIndex || {})) {
        if (k.toLowerCase() !== targetLower) {
          nextMap[k] = v;
        }
      }
      const nextMultiMap: Record<string, number[]> = {};
      for (const [k, arr] of Object.entries(prev.variantImageIndices || {})) {
        if (k.toLowerCase() !== targetLower) {
          nextMultiMap[k] = arr;
        }
      }
      return {
        ...prev,
        variantsText: current.length > 0 ? current.join(', ') : 'Standard',
        variantImageIndex: nextMap,
        variantImageIndices: nextMultiMap,
      };
    });
  };

  const handleUploadColorPhoto = async (
    colorName: string,
    e: ChangeEvent<HTMLInputElement>
  ) => {
    const fileList = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (fileList.length === 0 || !token) return;
    const existingForColor = (
      form.variantImageIndices[colorName] ||
      (typeof form.variantImageIndex[colorName] === 'number'
        ? [form.variantImageIndex[colorName]]
        : [])
    ).filter((idx) => idx >= 0 && idx < form.images.length);
    const remainingColorSlots = MAX_PHOTOS_PER_COLOR - existingForColor.length;
    if (remainingColorSlots <= 0) {
      setNotice({
        type: 'error',
        text: `"${colorName}" already has ${MAX_PHOTOS_PER_COLOR} photos. Remove one first to replace it.`,
      });
      return;
    }
    const remainingSlots = Math.min(MAX_PRODUCT_IMAGES - form.images.length, remainingColorSlots);
    if (remainingSlots <= 0) {
      setNotice({
        type: 'error',
        text: `Maximum ${MAX_PRODUCT_IMAGES} total photos per product. Remove an unused photo first.`,
      });
      return;
    }
    const filesToUpload = fileList.slice(0, remainingSlots);
    setUploadingColorKey(colorName);
    const uploadedUrls: string[] = [];
    let serialRemovedCount = 0;
    try {
      for (const file of filesToUpload) {
        if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
          setNotice({ type: 'error', text: `${file.name}: Use JPG, PNG, or WebP format.` });
          continue;
        }
        if (file.size > 10 * 1024 * 1024) {
          setNotice({ type: 'error', text: `${file.name}: Image must be under 10 MB.` });
          continue;
        }
        let imageUrl = '';
        if (!authStatus.serverAvailable || token === 'cloud-admin' || isVerifiedAdminEmail(auth.currentUser)) {
          if (autoCleanHd) {
            const processed = await processProductImage(file, {
              removeSerial: true,
              enhanceHd: true,
              maxSide: 880,
              minLongSide: 720,
              quality: 0.72,
            });
            if (processed.serialRemoved) serialRemovedCount++;
            imageUrl = processed.dataUrl;
          } else {
            imageUrl = await compressImageToDataUrl(file, true);
          }
        } else {
          let base64 = '';
          let contentType = file.type;
          if (autoCleanHd) {
            const processed = await processProductImage(file, {
              removeSerial: true,
              enhanceHd: true,
            });
            if (processed.serialRemoved) serialRemovedCount++;
            base64 = processed.dataUrl;
            contentType = processed.dataUrl.startsWith('data:image/webp')
              ? 'image/webp'
              : processed.dataUrl.startsWith('data:image/png')
                ? 'image/png'
                : 'image/jpeg';
          } else {
            base64 = await fileToDataUrl(file);
          }
          const res = await fetch('./api/admin/upload', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({ contentType, base64 }),
          });
          const data = (await res.json()) as { imageUrl?: string; error?: string };
          if (!res.ok || !data.imageUrl) {
            setNotice({ type: 'error', text: data.error || 'Color photo upload failed.' });
            continue;
          }
          imageUrl = data.imageUrl;
        }
        uploadedUrls.push(imageUrl);
      }

      if (uploadedUrls.length > 0) {
        setForm((prev) => {
          const nextImages = [...prev.images];
          const existingMulti =
            prev.variantImageIndices[colorName] ||
            (typeof prev.variantImageIndex[colorName] === 'number'
              ? [prev.variantImageIndex[colorName]]
              : []);
          const addedIndices: number[] = [];
          for (const url of uploadedUrls) {
            if (nextImages.length >= MAX_PRODUCT_IMAGES) break;
            if (existingMulti.length + addedIndices.length >= MAX_PHOTOS_PER_COLOR) break;
            nextImages.push(url);
            addedIndices.push(nextImages.length - 1);
          }
          const combined = Array.from(new Set([...existingMulti, ...addedIndices]))
            .filter((idx) => idx >= 0 && idx < nextImages.length)
            .slice(0, MAX_PHOTOS_PER_COLOR);
          return {
            ...prev,
            images: nextImages,
            variantImageIndex: {
              ...prev.variantImageIndex,
              ...(combined.length > 0 ? { [colorName]: combined[0] } : {}),
            },
            variantImageIndices: {
              ...prev.variantImageIndices,
              [colorName]: combined,
            },
          };
        });
        setPreviewColor(colorName);
        const extras: string[] = [];
        if (autoCleanHd) extras.push('HD enhanced');
        if (serialRemovedCount > 0) {
          extras.push(`${serialRemovedCount} serial ${serialRemovedCount === 1 ? 'no.' : 'nos.'} removed`);
        }
        setNotice({
          type: 'ok',
          text: `${uploadedUrls.length} ${uploadedUrls.length === 1 ? 'photo' : 'photos'} linked to "${colorName}" color${
            extras.length > 0 ? ` · ${extras.join(' · ')}` : ''
          }!`,
        });
      }
    } catch {
      setNotice({ type: 'error', text: 'Could not upload color photos.' });
    } finally {
      setUploadingColorKey(null);
    }
  };

  const handleToggleColorImageIndex = (colorName: string, imgIdx: number) => {
    const existingForColor = (
      form.variantImageIndices[colorName] ||
      (typeof form.variantImageIndex[colorName] === 'number'
        ? [form.variantImageIndex[colorName]]
        : [])
    ).filter((idx) => idx >= 0 && idx < form.images.length);
    if (!existingForColor.includes(imgIdx) && existingForColor.length >= MAX_PHOTOS_PER_COLOR) {
      setNotice({
        type: 'error',
        text: `Maximum ${MAX_PHOTOS_PER_COLOR} photos per color ("${colorName}"). Tap × on a slot to remove one first.`,
      });
      return;
    }
    setForm((prev) => {
      const currentList = (
        prev.variantImageIndices[colorName] ||
        (typeof prev.variantImageIndex[colorName] === 'number'
          ? [prev.variantImageIndex[colorName]]
          : [])
      ).filter((idx) => idx >= 0 && idx < prev.images.length);
      const exists = currentList.includes(imgIdx);
      const nextList = exists
        ? currentList.filter((idx) => idx !== imgIdx)
        : [...currentList, imgIdx].sort((a, b) => a - b).slice(0, MAX_PHOTOS_PER_COLOR);
      const nextSingle = { ...prev.variantImageIndex };
      const nextMulti = { ...prev.variantImageIndices };
      if (nextList.length > 0) {
        nextSingle[colorName] = nextList[0];
        nextMulti[colorName] = nextList;
      } else {
        delete nextSingle[colorName];
        delete nextMulti[colorName];
      }
      return {
        ...prev,
        variantImageIndex: nextSingle,
        variantImageIndices: nextMulti,
      };
    });
    setPreviewColor(colorName);
  };

  const handleAddImageUrl = () => {
    const trimmed = imageUrlDraft.trim();
    if (!trimmed) return;
    if (!trimmed.startsWith('https://')) {
      setNotice({ type: 'error', text: 'Image link must start with https://' });
      return;
    }
    if (form.images.length >= MAX_PRODUCT_IMAGES) {
      setNotice({ type: 'error', text: `Maximum ${MAX_PRODUCT_IMAGES} photos per product.` });
      return;
    }
    if (!form.images.includes(trimmed)) {
      setForm((prev) => ({ ...prev, images: [...prev.images, trimmed] }));
    }
    setImageUrlDraft('');
  };

  const handleRemoveImage = (index: number) => {
    setForm((prev) => {
      const nextImages = prev.images.filter((_, i) => i !== index);
      const nextMap: Record<string, number> = {};
      for (const [k, v] of Object.entries(prev.variantImageIndex || {})) {
        if (v === index) continue;
        nextMap[k] = v > index ? v - 1 : v;
      }
      const nextMultiMap: Record<string, number[]> = {};
      for (const [k, arr] of Object.entries(prev.variantImageIndices || {})) {
        const updated = arr
          .filter((v) => v !== index)
          .map((v) => (v > index ? v - 1 : v));
        if (updated.length > 0) {
          nextMultiMap[k] = updated;
          if (nextMap[k] === undefined) nextMap[k] = updated[0];
        }
      }
      return {
        ...prev,
        images: nextImages,
        variantImageIndex: nextMap,
        variantImageIndices: nextMultiMap,
      };
    });
  };

  const handleMakePrimary = (index: number) => {
    if (index === 0) return;
    setForm((prev) => {
      const next = [...prev.images];
      const [chosen] = next.splice(index, 1);
      next.unshift(chosen);
      const remapIdx = (v: number) => (v === index ? 0 : v < index ? v + 1 : v);
      const nextMap: Record<string, number> = {};
      for (const [k, v] of Object.entries(prev.variantImageIndex || {})) {
        nextMap[k] = remapIdx(v);
      }
      const nextMultiMap: Record<string, number[]> = {};
      for (const [k, arr] of Object.entries(prev.variantImageIndices || {})) {
        nextMultiMap[k] = arr.map(remapIdx);
      }
      return {
        ...prev,
        images: next,
        variantImageIndex: nextMap,
        variantImageIndices: nextMultiMap,
      };
    });
  };

  const handleVideoFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('video/')) {
      setNotice({ type: 'error', text: 'Select a valid video file (MP4 H.264 or WebM).' });
      return;
    }
    if (
      isLikelyUnsupportedMobileVideo(file.name) ||
      isLikelyUnsupportedMobileVideo(`data:${file.type}`)
    ) {
      setNotice({
        type: 'error',
        text: 'MOV / AVI / MKV files often fail on Android Chrome. Please convert to MP4 (H.264) or upload to YouTube / Google Drive and paste the link!',
      });
      return;
    }
    const maxBytes = 500 * 1024;
    if (file.size > maxBytes) {
      setNotice({
        type: 'error',
        text: 'For direct free upload, keep video under 500 KB — or upload to YouTube / Google Drive and paste the link below!',
      });
      return;
    }
    setUploadingVideo(true);
    try {
      const dataUrl = await fileToDataUrl(file);
      if (!dataUrl.startsWith('data:video/') || dataUrl.length > 750_000) {
        setNotice({
          type: 'error',
          text: 'Video clip is too large after encoding. Use a shorter clip or paste a YouTube / Google Drive link.',
        });
        return;
      }
      const canPlay = await new Promise<boolean>((resolve) => {
        const probe = document.createElement('video');
        let settled = false;
        const done = (ok: boolean) => {
          if (settled) return;
          settled = true;
          probe.removeAttribute('src');
          probe.load();
          resolve(ok);
        };
        const timer = window.setTimeout(() => done(false), 3000);
        probe.muted = true;
        probe.playsInline = true;
        probe.preload = 'metadata';
        probe.onloadedmetadata = () => {
          window.clearTimeout(timer);
          done(probe.videoWidth > 0 && Number.isFinite(probe.duration) && probe.duration > 0);
        };
        probe.onerror = () => {
          window.clearTimeout(timer);
          done(false);
        };
        probe.src = dataUrl;
      });
      if (!canPlay) {
        setNotice({
          type: 'error',
          text: 'This video codec cannot play in mobile browsers. Please upload an MP4 (H.264) clip or paste a YouTube / Google Drive link.',
        });
        return;
      }
      setVideoPreviewError(false);
      setForm((prev) => ({ ...prev, videoUrl: dataUrl }));
      setNotice({ type: 'ok', text: 'Product video attached & verified! Click Save to publish.' });
    } catch {
      setNotice({ type: 'error', text: 'Could not read video file. Please try again.' });
    } finally {
      setUploadingVideo(false);
    }
  };

  const handleSaveProduct = async (e: FormEvent) => {
    e.preventDefault();
    if (!token || !settings) return;

    const priceNum = Number(form.priceInr);
    const mrpRaw = form.mrpInr.trim();
    const mrpNum = mrpRaw ? Number(mrpRaw) : undefined;

    const cleanCategory = form.category
      .replace(/[\u0000-\u001F\u007F]/g, '')
      .trim()
      .slice(0, 40);
    if (!cleanCategory || cleanCategory.toLowerCase() === 'all') {
      setNotice({ type: 'error', text: 'Please select or write a valid category name.' });
      return;
    }
    if (form.name.trim().length < 2) {
      setNotice({ type: 'error', text: 'Product name is required.' });
      return;
    }
    if (!Number.isFinite(priceNum) || priceNum < 1) {
      setNotice({ type: 'error', text: 'Enter a valid selling price in INR.' });
      return;
    }
    if (mrpNum !== undefined && (!Number.isFinite(mrpNum) || mrpNum < priceNum)) {
      setNotice({ type: 'error', text: 'MRP must be equal to or higher than the selling price.' });
      return;
    }

    const variants = parseColorVariants(form.variantsText);

    // Auto-include any pasted https:// image link even if the user skipped clicking "Add URL"
    const pendingUrl = imageUrlDraft.trim();
    let finalImages = [...form.images];
    if (pendingUrl) {
      if (!pendingUrl.startsWith('https://')) {
        setNotice({ type: 'error', text: 'Image URL must start with https://' });
        return;
      }
      if (!finalImages.includes(pendingUrl) && finalImages.length < MAX_PRODUCT_IMAGES) {
        finalImages.push(pendingUrl);
      }
    }
    finalImages = finalImages.slice(0, MAX_PRODUCT_IMAGES);

    setSavingProduct(true);
    try {
      const isEdit = Boolean(form.id);
      const cleanSizes = sanitizeSizes(form.sizes, cleanCategory);
      const rawStock = form.stockQuantity.trim();
      const parsedStock =
        rawStock === ''
          ? undefined
          : Number.isFinite(Number(rawStock))
            ? Math.max(0, Math.floor(Number(rawStock)))
            : undefined;
      const effectiveVariants = variants.length > 0 ? variants : ['Standard'];
      const effectiveCod =
        form.targetMarket === 'international' ? false : Boolean(form.codAvailable);
      const cleanMultiMap = sanitizeVariantImageIndices(
        form.variantImageIndices,
        effectiveVariants,
        finalImages.length
      );
      const cleanSingleMap = sanitizeVariantImageIndex(
        form.variantImageIndex,
        effectiveVariants,
        finalImages.length
      );
      const payload = {
        name: form.name.trim(),
        category: cleanCategory,
        subtitle: form.subtitle.trim() || `${cleanCategory} collection`,
        description:
          form.description.trim() ||
          (!effectiveCod
            ? `${form.name.trim()} available for prepaid online order via Razorpay.`
            : `${form.name.trim()} available for online order via Razorpay or Cash on Delivery (India).`),
        priceInr: Math.round(priceNum),
        mrpInr: mrpNum !== undefined && mrpNum > priceNum ? Math.round(mrpNum) : undefined,
        variants: effectiveVariants,
        sizes: cleanSizes.length > 0 ? cleanSizes : undefined,
        availability: form.availability,
        targetMarket: form.targetMarket,
        codAvailable: effectiveCod,
        stockQuantity: parsedStock,
        imageUrl: finalImages[0] || undefined,
        images: finalImages,
        variantImageIndex: cleanSingleMap,
        variantImageIndices: cleanMultiMap,
        videoUrl: (() => {
          const v = form.videoUrl.trim();
          if (!v) return undefined;
          return isSafeVideoUrl(v) ? normalizeDirectVideoUrl(v) : undefined;
        })(),
        imageAlt: form.name.trim(),
        isDigital: cleanCategory === 'Gift' && form.isDigital,
      };

      if (form.videoUrl.trim() && !isSafeVideoUrl(form.videoUrl.trim())) {
        setNotice({
          type: 'error',
          text: 'Video URL must start with https:// (YouTube, Google Drive, or MP4 link) or be an uploaded clip under 500 KB.',
        });
        setSavingProduct(false);
        return;
      }

      const isCloudAdmin = isVerifiedAdminEmail(auth.currentUser);
      if (!authStatus.serverAvailable || token === 'cloud-admin' || isCloudAdmin) {
        const buildList = (imgs: string[]): Product[] => {
          const itemPayload = { ...payload, imageUrl: imgs[0] || undefined, images: imgs };
          return isEdit
            ? products.map((p) => (p.id === form.id ? { ...p, ...itemPayload, id: p.id } : p))
            : [
                {
                  ...itemPayload,
                  id: `brand-${Date.now().toString(36)}`,
                  specs: [],
                },
                ...products,
              ];
        };

        let nextList = buildList(finalImages);
        let cloudSynced = false;

        // Cloud-first save to Firebase Firestore for verified Google Admins (works on GitHub Pages & preview!)
        if (isCloudAdmin) {
          const cloudHydrated = hydrateProductImages(nextList);
          const cloudTarget = isEdit
            ? cloudHydrated.find((p) => p.id === form.id)
            : cloudHydrated[0];
          if (cloudTarget) {
            cloudSynced = await saveCloudProduct(cloudTarget);
            if (cloudSynced) {
              void broadcastStoreNotification({
                title: isEdit ? 'Product Updated!' : 'New Product Added!',
                message: `${cloudTarget.name} · ${formatInr(cloudTarget.priceInr)}${isEdit ? ' has been updated.' : ' is now live in the store!'}`,
                type: isEdit ? 'product_update' : 'product',
                targetProductId: cloudTarget.id,
                imageUrl: cloudTarget.imageUrl,
              });
              void saveCatalogToIdb(nextList);
              writeLocalJson(LOCAL_CATALOG_KEY, nextList);
              window.dispatchEvent(new CustomEvent('brandstore:catalog-updated'));
              setProducts(cloudHydrated);
              onCatalogUpdated(cloudHydrated, settings);
              setImageUrlDraft('');
              setFormOpen(false);
              setNotice({
                type: 'ok',
                text: isEdit
                  ? 'Product updated & synced to Firebase Cloud!'
                  : 'Product uploaded & live in Firebase Cloud!',
              });
              return;
            }
          }
        }

        // Fallback: save to IndexedDB + localStorage with compact WebP compression
        void saveCatalogToIdb(nextList);
        let saved = writeLocalJson(LOCAL_CATALOG_KEY, nextList);
        if (!saved && finalImages.some((u) => u.startsWith('data:image/'))) {
          const steps: Array<[number, number]> = [
            [900, 0.72],
            [800, 0.68],
            [680, 0.62],
          ];
          for (const [maxSide, quality] of steps) {
            const optimized = await Promise.all(
              finalImages.map((src) =>
                src.startsWith('data:image/')
                  ? encodeHdDataUrl(src, 'image/webp', maxSide, quality).catch(() => src)
                  : Promise.resolve(src)
              )
            );
            nextList = buildList(optimized);
            void saveCatalogToIdb(nextList);
            saved = writeLocalJson(LOCAL_CATALOG_KEY, nextList);
            if (saved) break;
          }
        }

        const hydrated = hydrateProductImages(nextList);
        window.dispatchEvent(new CustomEvent('brandstore:catalog-updated'));
        setProducts(hydrated);
        onCatalogUpdated(hydrated, settings);
        setImageUrlDraft('');
        setFormOpen(false);
        setNotice({
          type: isCloudAdmin && !cloudSynced ? 'error' : 'ok',
          text: isCloudAdmin && !cloudSynced
            ? 'Saved on this device — tap Connect/Sync Catalog when Firebase is ready.'
            : isEdit
              ? 'Product updated on this device.'
              : 'Product added on this device.',
        });
        return;
      }

      const url = isEdit ? `./api/admin/products/${encodeURIComponent(form.id!)}` : './api/admin/products';
      const method = isEdit ? 'PUT' : 'POST';

      const res = await fetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as { products?: Product[]; error?: string };
      if (!res.ok || !data.products) {
        setNotice({ type: 'error', text: data.error || 'Could not save product.' });
        return;
      }
      const hydrated = hydrateProductImages(data.products);
      const savedTarget = isEdit
        ? hydrated.find((p) => p.id === form.id)
        : hydrated[0];
      if (savedTarget) {
        void broadcastStoreNotification({
          title: isEdit ? 'Product Updated!' : 'New Product Added!',
          message: `${savedTarget.name} · ${formatInr(savedTarget.priceInr)}${isEdit ? ' has been updated.' : ' is now live in the store!'}`,
          type: isEdit ? 'product_update' : 'product',
          targetProductId: savedTarget.id,
          imageUrl: savedTarget.imageUrl,
        });
      }
      setProducts(hydrated);
      onCatalogUpdated(hydrated, settings);
      void saveCatalogToIdb(data.products);
      window.dispatchEvent(new CustomEvent('brandstore:catalog-updated'));
      setFormOpen(false);
      setNotice({ type: 'ok', text: isEdit ? 'Product updated on server.' : 'Product added to store.' });
    } catch {
      setNotice({ type: 'error', text: 'Network error while saving product.' });
    } finally {
      setSavingProduct(false);
    }
  };

  const handleDeleteProduct = async (product: Product) => {
    if (!token || !settings) return;
    if (!authStatus.serverAvailable || token === 'cloud-admin' || isVerifiedAdminEmail(auth.currentUser)) {
      const nextList = products.filter((p) => p.id !== product.id);
      void saveCatalogToIdb(nextList);
      writeLocalJson(LOCAL_CATALOG_KEY, nextList);
      const hydrated = hydrateProductImages(nextList);
      if (isVerifiedAdminEmail(auth.currentUser)) {
        const deleted = await deleteCloudProduct(product.id);
        if (deleted) {
          void broadcastStoreNotification({
            type: 'product_update',
            title: 'Catalog Updated',
            message: `${product.name} is no longer available. Check out our latest products!`,
          });
        }
      }
      window.dispatchEvent(new CustomEvent('brandstore:catalog-updated'));
      setProducts(hydrated);
      onCatalogUpdated(hydrated, settings);
      setNotice({ type: 'ok', text: `Deleted ${product.name}.` });
      return;
    }
    try {
      const res = await fetch(`./api/admin/products/${encodeURIComponent(product.id)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = (await res.json()) as { products?: Product[]; error?: string };
      if (!res.ok || !data.products) {
        setNotice({ type: 'error', text: data.error || 'Could not delete product.' });
        return;
      }
      const hydrated = hydrateProductImages(data.products);
      void broadcastStoreNotification({
        type: 'product_update',
        title: 'Catalog Updated',
        message: `${product.name} is no longer available. Check out our latest products!`,
      });
      setProducts(hydrated);
      onCatalogUpdated(hydrated, settings);
      void saveCatalogToIdb(data.products);
      window.dispatchEvent(new CustomEvent('brandstore:catalog-updated'));
      setNotice({ type: 'ok', text: `Deleted ${product.name}.` });
    } catch {
      setNotice({ type: 'error', text: 'Network error while deleting product.' });
    }
  };

  const togglePaymentMethod = (method: RazorpayMethod) => {
    if (!settings) return;
    const exists = settings.enabledPaymentMethods.includes(method);
    if (exists && settings.enabledPaymentMethods.length === 1) {
      setNotice({ type: 'error', text: 'Keep at least one Razorpay prepaid method enabled.' });
      return;
    }
    const next = exists
      ? settings.enabledPaymentMethods.filter((m) => m !== method)
      : [...settings.enabledPaymentMethods, method];
    setSettings({ ...settings, enabledPaymentMethods: next });
  };

  const handleSaveSettings = async (e: FormEvent) => {
    e.preventDefault();
    if (!token || !settings) return;
    setSavingSettings(true);
    try {
      if (!authStatus.serverAvailable || token === 'cloud-admin' || isVerifiedAdminEmail(auth.currentUser)) {
        const cleanSettings: StoreSettings = {
          ...settings,
          codEnabled: Boolean(settings.codEnabled),
        };
        writeLocalJson(LOCAL_SETTINGS_KEY, cleanSettings);
        let synced = false;
        if (isVerifiedAdminEmail(auth.currentUser)) {
          synced = await saveCloudSettings(cleanSettings);
          if (synced) {
            void broadcastStoreNotification({
              title: 'Store Offers & Settings Updated!',
              message: `Check out the latest updates: ${cleanSettings.promoCode} (${cleanSettings.promoDiscountPercent}% off prepaid), ₹${cleanSettings.referralRewardInr ?? 50} referral bonus & ₹${cleanSettings.reviewMediaRewardInr ?? 10} photo/video review reward!`,
              type: 'settings',
            });
          }
        }
        window.dispatchEvent(new CustomEvent('brandstore:catalog-updated'));
        setSettings(cleanSettings);
        onCatalogUpdated(products, cleanSettings);
        setNotice({
          type: 'ok',
          text: synced ? 'Settings saved & synced to Firebase Cloud!' : 'Settings saved on this device.',
        });
        return;
      }
      const res = await fetch('./api/admin/settings', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(settings),
      });
      const data = (await res.json()) as { settings?: StoreSettings; error?: string };
      if (!res.ok || !data.settings) {
        setNotice({ type: 'error', text: data.error || 'Could not save settings.' });
        return;
      }
      void broadcastStoreNotification({
        title: 'Store Offers & Settings Updated!',
        message: `Check out the latest updates: ${data.settings.promoCode} (${data.settings.promoDiscountPercent}% off prepaid), ₹${data.settings.referralRewardInr ?? 50} referral bonus & ₹${data.settings.reviewMediaRewardInr ?? 10} photo/video review reward!`,
        type: 'settings',
      });
      setSettings(data.settings);
      onCatalogUpdated(products, data.settings);
      window.dispatchEvent(new CustomEvent('brandstore:catalog-updated'));
      setNotice({ type: 'ok', text: 'Payment & store settings saved on server.' });
    } catch {
      setNotice({ type: 'error', text: 'Network error while saving settings.' });
    } finally {
      setSavingSettings(false);
    }
  };

  const getOrderDraft = (order: OrderRecord) =>
    orderDrafts[order.orderNumber] || {
      status: (order.fulfillmentStatus || 'Confirmed') as OrderFulfillmentStatus,
      courierName: order.courierName || '',
      trackingNumber: order.trackingNumber || '',
      statusNote: order.statusNote || '',
      returnStatus: (order.returnRequest?.status || 'Requested') as ReturnRequestStatus,
      returnAdminNote: order.returnRequest?.adminNote || '',
    };

  const updateOrderDraft = (
    order: OrderRecord,
    patch: Partial<{
      status: OrderFulfillmentStatus;
      courierName: string;
      trackingNumber: string;
      statusNote: string;
      returnStatus: ReturnRequestStatus;
      returnAdminNote: string;
    }>
  ) => {
    const current = getOrderDraft(order);
    setOrderDrafts((prev) => ({
      ...prev,
      [order.orderNumber]: { ...current, ...patch },
    }));
  };

  const handleSaveOrderUpdate = async (order: OrderRecord) => {
    if (!token) return;
    const draft = getOrderDraft(order);
    setSavingOrderId(order.orderNumber);
    const updatedAt = new Date().toISOString();

    if (!authStatus.serverAvailable || token === 'cloud-admin' || isVerifiedAdminEmail(auth.currentUser)) {
      const nextOrders: OrderRecord[] = orders.map((o) =>
        o.orderNumber === order.orderNumber
          ? {
              ...o,
              fulfillmentStatus: draft.status,
              deliveredAt:
                draft.status === 'Delivered' ? o.deliveredAt || updatedAt : o.deliveredAt,
              cancelledAt:
                draft.status === 'Cancelled' ? o.cancelledAt || updatedAt : o.cancelledAt,
              courierName: draft.courierName.trim() || undefined,
              trackingNumber: draft.trackingNumber.trim() || undefined,
              statusNote: draft.statusNote.trim() || undefined,
              returnRequest: o.returnRequest
                ? {
                    ...o.returnRequest,
                    status: draft.returnStatus,
                    adminNote: draft.returnAdminNote.trim() || undefined,
                  }
                : o.returnRequest,
              updatedAt,
            }
          : o
      );
      writeLocalJson(LOCAL_ORDERS_KEY, nextOrders);
      const updatedTarget = nextOrders.find((o) => o.orderNumber === order.orderNumber);
      if (updatedTarget && isVerifiedAdminEmail(auth.currentUser)) {
        void saveCloudOrder(updatedTarget);
        if (draft.status === 'Delivered') {
          void attachDeliveryToReferral(
            updatedTarget.orderNumber,
            updatedTarget.deliveredAt || updatedAt
          );
          void attachDeliveryToResellerOrders(
            updatedTarget.orderNumber,
            updatedTarget.deliveredAt || updatedAt
          );
        } else if (draft.status === 'Cancelled') {
          void cancelResellerOrdersForOrder(updatedTarget.orderNumber);
        }
      }
      setOrders(nextOrders);
      onOrdersUpdated?.(nextOrders);
      setSavingOrderId(null);
      setNotice({ type: 'ok', text: `Order ${order.orderNumber} updated to ${draft.status}.` });
      return;
    }

    try {
      const res = await fetch(`./api/admin/orders/${encodeURIComponent(order.orderNumber)}/status`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          status: draft.status,
          courierName: draft.courierName.trim(),
          trackingNumber: draft.trackingNumber.trim(),
          statusNote: draft.statusNote.trim(),
          ...(order.returnRequest
            ? {
                returnStatus: draft.returnStatus,
                returnAdminNote: draft.returnAdminNote.trim(),
              }
            : {}),
        }),
      });
      const data = (await res.json()) as { orders?: OrderRecord[]; error?: string };
      if (!res.ok || !data.orders) {
        setNotice({ type: 'error', text: data.error || 'Could not update order status.' });
        return;
      }
      const updatedTarget = data.orders.find((o) => o.orderNumber === order.orderNumber);
      if (updatedTarget && isVerifiedAdminEmail(auth.currentUser)) {
        void saveCloudOrder(updatedTarget);
        if (draft.status === 'Delivered') {
          void attachDeliveryToReferral(
            updatedTarget.orderNumber,
            updatedTarget.deliveredAt || updatedAt
          );
          void attachDeliveryToResellerOrders(
            updatedTarget.orderNumber,
            updatedTarget.deliveredAt || updatedAt
          );
        } else if (draft.status === 'Cancelled') {
          void cancelResellerOrdersForOrder(updatedTarget.orderNumber);
        }
      }
      setOrders(data.orders);
      onOrdersUpdated?.(data.orders);
      setNotice({ type: 'ok', text: `Order ${order.orderNumber} updated to ${draft.status}.` });
    } catch {
      setNotice({ type: 'error', text: 'Network error updating order.' });
    } finally {
      setSavingOrderId(null);
    }
  };

  const handleExportCatalog = () => {
    if (!settings) return;
    const blob = new Blob([JSON.stringify({ products, settings }, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'brand-store-catalog.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    setNotice({ type: 'ok', text: 'Catalog backup downloaded.' });
  };

  if (authStatus.loading) {
    return (
      <section className="mx-auto max-w-md px-4 py-20 text-center text-sm text-neutral-600 dark:text-neutral-400">
        Loading admin panel...
      </section>
    );
  }

  // First-run setup or Admin Sign-In
  if (!token) {
    return (
      <section className="mx-auto max-w-md px-4 py-12 sm:px-6">
        <div className="rounded-2xl bg-white p-7 shadow-sm ring-1 ring-black/10 dark:bg-[#121212] dark:ring-white/12">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#29B6F6] text-black">
            <Lock className="h-5 w-5" aria-hidden="true" />
          </div>
          <h1 className="mt-4 font-display text-2xl font-bold tracking-tight text-[#111827] dark:text-white">
            {authStatus.needsSetup ? 'Set up Admin Password' : 'Admin Sign In'}
          </h1>
          <p className="mt-1.5 text-sm text-neutral-600 dark:text-neutral-400">
            {authStatus.needsSetup
              ? 'Create your admin password once to upload products, adjust pricing, and manage Razorpay & COD payment options.'
              : 'Sign in with your admin password to manage products, payment settings, and orders.'}
          </p>

          <form onSubmit={handleAuthSubmit} className="mt-6 space-y-4">
            <div>
              <label htmlFor="admin-password" className="block text-xs font-semibold text-neutral-700 dark:text-neutral-200">
                {authStatus.needsSetup ? 'New Admin Password' : 'Admin Password'}
              </label>
              <input
                id="admin-password"
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={authStatus.needsSetup ? 'Minimum 6 characters' : 'Enter password'}
                className="mt-1.5 w-full rounded-lg border border-black/15 bg-white px-3.5 py-2.5 text-sm text-[#111827] focus:border-[#29B6F6] focus:outline-none focus:ring-2 focus:ring-[#29B6F6]/25 dark:border-white/20 dark:bg-[#121212] dark:text-white"
              />
            </div>

            {authStatus.needsSetup && (
              <div>
                <label htmlFor="admin-confirm" className="block text-xs font-semibold text-neutral-700 dark:text-neutral-200">
                  Confirm Password
                </label>
                <input
                  id="admin-confirm"
                  type="password"
                  required
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter password"
                  className="mt-1.5 w-full rounded-lg border border-black/15 bg-white px-3.5 py-2.5 text-sm text-[#111827] focus:border-[#29B6F6] focus:outline-none focus:ring-2 focus:ring-[#29B6F6]/25 dark:border-white/20 dark:bg-[#121212] dark:text-white"
                />
              </div>
            )}

            {authError && (
              <p role="alert" className="rounded-lg bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700 ring-1 ring-red-200 dark:bg-[#260B0D] dark:text-red-300 dark:ring-red-500/35">
                {authError}
              </p>
            )}

            <button
              type="submit"
              disabled={authSubmitting}
              className="flex min-h-[44px] w-full cursor-pointer items-center justify-center rounded-lg bg-[#1B9E00] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#158000] hover:text-white disabled:opacity-60"
            >
              {authSubmitting
                ? 'Please wait...'
                : authStatus.needsSetup
                  ? 'Save Password & Open Admin'
                  : 'Sign In to Admin'}
            </button>
          </form>

          {!authStatus.serverAvailable && (
            <div className="mt-5 border-t border-black/10 pt-4 dark:border-white/12">
              <button
                type="button"
                disabled={authSubmitting}
                onClick={async () => {
                  setAuthError(null);
                  setAuthSubmitting(true);
                  try {
                    const user = await signInWithGoogle();
                    if (!user || !isVerifiedAdminEmail(user)) {
                      setAuthError('Please sign in with an authorized admin Google account.');
                      setAuthSubmitting(false);
                      return;
                    }
                    setToken('cloud-admin');
                    await loadOverview('cloud-admin');
                  } catch {
                    setAuthError('Could not complete Google sign-in. Please try again.');
                  } finally {
                    setAuthSubmitting(false);
                  }
                }}
                className="flex min-h-[44px] w-full cursor-pointer items-center justify-center gap-2 rounded-lg border border-black/15 bg-white px-4 py-2.5 text-sm font-semibold text-[#111827] hover:bg-neutral-50 disabled:opacity-60 dark:border-white/20 dark:bg-[#1E1E1E] dark:text-white dark:hover:bg-[#262626]"
              >
                <Cloud className="h-4 w-4 text-[#0284C7]" aria-hidden="true" />
                <span>Sign in with Google Admin</span>
              </button>
            </div>
          )}
        </div>
      </section>
    );
  }

  return (
    <section className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-10 lg:px-8">
      <div className="border-b border-black/10 pb-5 dark:border-white/12">
        <h1 className="font-display text-3xl font-bold tracking-tight text-[#111827] dark:text-white">
          Admin Panel
        </h1>
        <p className="mt-0.5 text-sm text-neutral-600 dark:text-neutral-400">
          Upload products, configure Razorpay &amp; Cash on Delivery, and track customer orders.
        </p>
      </div>

      {/* Inline feedback banner */}
      {notice && (
        <div
          role="status"
          className={`mt-5 flex items-center justify-between rounded-lg px-4 py-3 text-xs font-medium ${
            notice.type === 'ok'
              ? 'bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200 dark:bg-[#072111] dark:text-emerald-200 dark:ring-emerald-500/35'
              : 'bg-red-50 text-red-700 ring-1 ring-red-200 dark:bg-[#260B0D] dark:text-red-300 dark:ring-red-500/35'
          }`}
        >
          <span>{notice.text}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="cursor-pointer p-1 opacity-70 hover:opacity-100"
            aria-label="Dismiss notification"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Compact Admin Action Bar: Connect Google Cloud / Sync Catalog, Pull Orders, Export Backup, Sign out */}
      <div className="mt-5 flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm dark:border-white/12 dark:bg-[#121212]">
        {!isCloudAdminUser ? (
          <button
            type="button"
            disabled={cloudBusy}
            onClick={async () => {
              setCloudBusy(true);
              try {
                const user = await signInWithGoogle();
                if (!user || !isVerifiedAdminEmail(user)) {
                  setNotice({
                    type: 'error',
                    text: 'Please sign in with your verified admin Google account.',
                  });
                  return;
                }
                setNotice({ type: 'ok', text: 'Google Cloud connected! Tap Sync Catalog to push any unsynced products.' });
                const cloudOrders = await fetchCloudOrders();
                if (cloudOrders) {
                  const sorted = [...cloudOrders].sort((a, b) =>
                    (b.createdAt || '').localeCompare(a.createdAt || '')
                  );
                  setOrders(sorted);
                  onOrdersUpdated?.(sorted);
                }
              } catch {
                setNotice({ type: 'error', text: 'Could not connect Google Cloud.' });
              } finally {
                setCloudBusy(false);
              }
            }}
            className="inline-flex min-h-[34px] cursor-pointer items-center gap-1.5 rounded-full bg-[#0284C7] px-3.5 py-1 text-xs font-bold text-white hover:bg-[#0369A1] disabled:opacity-60"
          >
            <Cloud className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{cloudBusy ? 'Connecting...' : 'Connect Google Cloud'}</span>
          </button>
        ) : (
          settings && (
            <>
              <button
                type="button"
                disabled={cloudBusy}
                onClick={async () => {
                  setCloudBusy(true);
                  const idbCache = (await loadCatalogFromIdb()) ?? [];
                  const localCache = readLocalJson<Product[]>(LOCAL_CATALOG_KEY, []);
                  const cloudFetch = await fetchCloudCatalogDetailed();
                  // Keep cached products visible even if daily free quota is reached!
                  if (cloudFetch.error && !cloudFetch.products) {
                    const fallbackList =
                      products.length > 0 ? products : idbCache.length > 0 ? idbCache : localCache;
                    if (fallbackList.length > 0) {
                      const hydrated = hydrateProductImages(fallbackList);
                      setProducts(hydrated);
                      onCatalogUpdated(hydrated, settings);
                    }
                    setCloudBusy(false);
                    setNotice({ type: 'error', text: cloudFetch.error });
                    return;
                  }
                  const cloudList = cloudFetch.products ?? [];
                  const cloudIds = new Set(cloudList.map((p) => p.id));
                  // Smart quota-safe merge: ONLY upload products missing from Firebase Cloud
                  const localCandidatesMap = new Map<string, Product>();
                  for (const p of localCache) {
                    if (p && p.id && p.name && !cloudIds.has(p.id)) localCandidatesMap.set(p.id, p);
                  }
                  for (const p of idbCache) {
                    if (p && p.id && p.name && !cloudIds.has(p.id)) localCandidatesMap.set(p.id, p);
                  }
                  for (const p of products) {
                    if (p && p.id && p.name && !cloudIds.has(p.id)) localCandidatesMap.set(p.id, p);
                  }
                  const missingInCloud = Array.from(localCandidatesMap.values());
                  if (missingInCloud.length > 0) {
                    const res = await syncAllCatalogToCloud(missingInCloud, settings);
                    const nextList = [...missingInCloud, ...cloudList];
                    const hydrated = hydrateProductImages(nextList);
                    setProducts(hydrated);
                    onCatalogUpdated(hydrated, settings);
                    void saveCatalogToIdb(nextList);
                    window.dispatchEvent(new CustomEvent('brandstore:catalog-updated'));
                    setCloudBusy(false);
                    setNotice(
                      res.ok
                        ? {
                            type: 'ok',
                            text: `Cloud synced! ${nextList.length} products ready (${res.syncedCount} new uploaded).`,
                          }
                        : { type: 'error', text: res.error || 'Could not sync missing products to cloud.' }
                    );
                  } else {
                    const hydrated = hydrateProductImages(cloudList);
                    setProducts(hydrated);
                    onCatalogUpdated(hydrated, settings);
                    void saveCatalogToIdb(cloudList);
                    window.dispatchEvent(new CustomEvent('brandstore:catalog-updated'));
                    setCloudBusy(false);
                    setNotice({
                      type: 'ok',
                      text: `Catalog up to date — ${cloudList.length} products in Firebase Cloud.`,
                    });
                  }
                }}
                className="inline-flex min-h-[34px] cursor-pointer items-center gap-1.5 rounded-full bg-[#1B9E00] px-3.5 py-1 text-xs font-bold text-white hover:bg-[#158000] disabled:opacity-60"
              >
                <Cloud className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{cloudBusy ? 'Syncing...' : 'Sync Catalog'}</span>
              </button>
              <button
                type="button"
                disabled={cloudBusy}
                onClick={async () => {
                  setCloudBusy(true);
                  const cloudOrders = await fetchCloudOrders();
                  setCloudBusy(false);
                  if (!cloudOrders) {
                    setNotice({ type: 'error', text: 'Could not pull orders from Firebase Cloud.' });
                    return;
                  }
                  const sorted = [...cloudOrders].sort((a, b) =>
                    (b.createdAt || '').localeCompare(a.createdAt || '')
                  );
                  setOrders(sorted);
                  onOrdersUpdated?.(sorted);
                  setNotice({ type: 'ok', text: `Loaded ${sorted.length} orders from Firebase Cloud.` });
                }}
                className="inline-flex min-h-[34px] cursor-pointer items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-[#111827] ring-1 ring-slate-200 hover:bg-slate-200 dark:bg-[#1E1E1E] dark:text-white dark:ring-white/10"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${cloudBusy ? 'animate-spin' : ''}`} aria-hidden="true" />
                <span>Pull Orders</span>
              </button>
            </>
          )
        )}
        <button
          type="button"
          onClick={() => {
            const backup = {
              exportedAt: new Date().toISOString(),
              settings,
              products,
              orders,
              referrals,
              resellerOrders,
              withdrawals,
              userProfiles,
            };
            const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `brand-store-backup-${new Date().toISOString().slice(0, 10)}.json`;
            document.body.appendChild(a);
            a.click();
            a.remove();
            URL.revokeObjectURL(url);
            setNotice({ type: 'ok', text: 'Store backup downloaded!' });
          }}
          className="inline-flex min-h-[34px] cursor-pointer items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-[#111827] ring-1 ring-slate-200 hover:bg-slate-200 dark:bg-[#1E1E1E] dark:text-white dark:ring-white/10"
        >
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Export Backup</span>
        </button>
        <button
          type="button"
          onClick={async () => {
            await handleLogout();
            setNotice({ type: 'ok', text: 'Signed out.' });
          }}
          className="inline-flex min-h-[34px] cursor-pointer items-center rounded-full px-3 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:text-neutral-400 dark:hover:bg-[#262626]"
        >
          Sign out
        </button>
      </div>

      {/* Live 24h Pending Withdrawal Alert */}
      {withdrawals.some((w) => w.status === 'Pending') && (
        <div
          role="alert"
          className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/40 bg-amber-50 px-4 py-3 text-xs text-amber-950 dark:border-amber-400/30 dark:bg-amber-950/35 dark:text-amber-100"
        >
          <div className="flex items-center gap-2 font-semibold">
            <Bell className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-300" aria-hidden="true" />
            <span>
              {withdrawals.filter((w) => w.status === 'Pending').length} withdrawal request(s) pending — Pay within 24 hours!
            </span>
          </div>
          <button
            type="button"
            onClick={() => setActiveTab('rewards')}
            className="cursor-pointer rounded-full bg-amber-600 px-3.5 py-1.5 text-[11px] font-bold text-white hover:bg-amber-700"
          >
            View Payouts
          </button>
        </div>
      )}

      {/* Admin-Only Store Country & Currency Preview */}
      {onCountryChange && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-sky-200 bg-sky-50/70 px-4 py-2.5 text-xs dark:border-sky-500/30 dark:bg-sky-950/25">
          <div className="flex items-center gap-2 font-semibold text-[#0284C7] dark:text-[#29B6F6]">
            <Globe className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Admin Country Preview (Customers see auto-detected country only)</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="admin-preview-country" className="sr-only">
              Preview country
            </label>
            <select
              id="admin-preview-country"
              value={country}
              onChange={(e) => onCountryChange(e.target.value)}
              className="h-8 max-w-[170px] cursor-pointer rounded-md border border-slate-300 bg-white px-2 text-xs font-medium text-[#111827] focus:border-[#0284C7] focus:outline-none dark:border-white/15 dark:bg-[#161616] dark:text-white dark:focus:border-[#29B6F6]"
            >
              {COUNTRIES.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.name}
                </option>
              ))}
            </select>
            {onAutoDetectCountry && (
              <button
                type="button"
                onClick={onAutoDetectCountry}
                className="h-8 shrink-0 cursor-pointer rounded-md border border-slate-300 bg-white px-2.5 text-[11px] font-semibold text-[#0284C7] hover:bg-sky-100 dark:border-white/15 dark:bg-[#161616] dark:text-[#29B6F6]"
              >
                Auto
              </button>
            )}
            {onCurrencyChange && (
              <select
                aria-label="Preview currency"
                value={currency}
                onChange={(e) => onCurrencyChange(e.target.value as CurrencyCode)}
                className="h-8 cursor-pointer rounded-md border border-slate-300 bg-white px-2 text-xs font-semibold text-[#111827] focus:border-[#0284C7] focus:outline-none dark:border-white/15 dark:bg-[#161616] dark:text-white dark:focus:border-[#29B6F6]"
              >
                {SUPPORTED_CURRENCIES.map((cur) => (
                  <option key={cur.code} value={cur.code}>
                    {cur.label}
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="mt-6 flex w-full items-center gap-1 overflow-x-auto rounded-xl bg-neutral-100 p-1 sm:w-fit dark:bg-[#1A1A1A]" role="tablist">
        {(
          [
            { id: 'products', label: `Products (${products.length})` },
            { id: 'payments', label: 'Payment & Shipping' },
            { id: 'orders', label: `Orders (${orders.length})` },
            {
              id: 'rewards',
              label:
                withdrawals.filter((w) => w.status === 'Pending').length > 0
                  ? `Referrals & Payouts (${withdrawals.filter((w) => w.status === 'Pending').length}!)`
                  : 'Referrals & Payouts',
            },
            {
              id: 'customers',
              label: `Customers & Resellers (${userProfiles.length})`,
            },
          ] as Array<{ id: AdminTab; label: string }>
        ).map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(tab.id)}
              className={`min-h-[38px] shrink-0 cursor-pointer whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors sm:px-4 ${
                active
                  ? 'bg-[#29B6F6] text-black shadow-sm'
                  : 'text-neutral-600 hover:text-[#111827] dark:text-neutral-400 dark:hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: PRODUCTS */}
      {activeTab === 'products' && (
        <div className="mt-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-display text-xl font-semibold text-[#111827] dark:text-white">Store Catalog</h2>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleExportCatalog}
                className="inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-lg bg-neutral-100 px-3.5 py-2 text-xs font-semibold text-[#111827] transition-colors hover:bg-neutral-200 dark:bg-[#1E1E1E] dark:text-white dark:hover:bg-[#262626]"
              >
                <Download className="h-3.5 w-3.5" />
                Export JSON
              </button>
              <button
                type="button"
                onClick={openNewProductForm}
                className="inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-lg bg-[#1B9E00] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#158000] hover:text-white"
              >
                <Plus className="h-4 w-4" />
                Upload Product
              </button>
            </div>
          </div>

          <div className="mt-4 overflow-x-auto rounded-xl bg-white shadow-sm ring-1 ring-black/10 dark:bg-[#121212] dark:shadow-none dark:ring-white/12">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="border-b border-black/10 bg-neutral-50 text-xs font-semibold text-neutral-600 dark:border-white/12 dark:bg-[#181818] dark:text-neutral-400">
                <tr>
                  <th className="px-5 py-3.5">Product</th>
                  <th className="px-4 py-3.5">Category</th>
                  <th className="px-4 py-3.5">Price</th>
                  <th className="px-4 py-3.5">Stock</th>
                  <th className="px-5 py-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-black/10 dark:divide-white/10">
                {products.map((product) => (
                  <tr key={product.id} className="hover:bg-neutral-50 dark:hover:bg-[#1A1A1A]">
                    <td className="px-5 py-3.5">
                      <div className="flex items-center gap-3">
                        <div className="flex h-12 w-14 shrink-0 items-center justify-center overflow-hidden rounded-md bg-neutral-100 dark:bg-[#1E1E1E]">
                          {product.imageUrl ? (
                            <img
                              src={product.imageUrl}
                              alt={product.name}
                              referrerPolicy="no-referrer"
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <Package className="h-5 w-5 text-neutral-500" aria-hidden="true" />
                          )}
                        </div>
                        <div>
                          <p className="font-semibold text-[#111827] dark:text-white">{product.name}</p>
                          <p className="text-xs text-neutral-600 dark:text-neutral-400">
                            {product.subtitle}
                            {Array.isArray(product.images) && product.images.length > 1 && (
                              <span> · {product.images.length} photos</span>
                            )}
                          </p>
                          {(() => {
                            const sizeGroup = getCategorySizeGroup(product.category);
                            const sizes = getProductSizes(product);
                            if (!sizeGroup) return null;
                            return sizes.length > 0 ? (
                              <p className="mt-0.5 text-[11px] font-semibold text-[#0284C7] dark:text-[#29B6F6]">
                                Sizes: {sizes.join(', ')}
                              </p>
                            ) : (
                              <p className="mt-0.5 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                                No sizes set · Edit to add {sizeGroup === 'shoes' ? 'shoe' : 'dress'} sizes
                              </p>
                            );
                          })()}
                          <div className="mt-1 flex flex-wrap items-center gap-1">
                            {product.targetMarket === 'india' ? (
                              <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-500/20 dark:text-amber-300">
                                India Only · {product.codAvailable === false ? 'Prepaid Only' : 'COD On'} · 7d
                              </span>
                            ) : product.targetMarket === 'international' ? (
                              <span className="rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-bold text-sky-800 dark:bg-sky-500/20 dark:text-sky-300">
                                International · Prepaid · 29d
                              </span>
                            ) : (
                              <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300">
                                All Countries · {product.codAvailable === false ? 'Prepaid Only' : 'COD On (IN)'} · 7d/29d
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-xs text-neutral-600 dark:text-neutral-400">{product.category}</td>
                    <td className="px-4 py-3.5">
                      <span className="font-mono text-sm font-medium text-[#111827] tabular-nums dark:text-white">
                        {formatInr(product.priceInr)}
                      </span>
                      {product.mrpInr && product.mrpInr > product.priceInr && (
                        <span className="ml-1.5 font-mono text-xs text-neutral-500 line-through tabular-nums">
                          {formatInr(product.mrpInr)}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3.5 text-xs">
                      {typeof product.stockQuantity === 'number' ? (
                        product.stockQuantity <= 0 ? (
                          <span className="rounded-full bg-red-100 px-2 py-0.5 font-bold text-red-700 dark:bg-[#3A1115] dark:text-red-300">
                            Out of Stock (0)
                          </span>
                        ) : product.stockQuantity <= 5 ? (
                          <span className="rounded-full bg-amber-100 px-2 py-0.5 font-bold text-amber-800 dark:bg-[#3A2807] dark:text-amber-200">
                            Low: {product.stockQuantity} left
                          </span>
                        ) : (
                          <span className="font-semibold text-emerald-700 dark:text-emerald-300">
                            {product.stockQuantity} in stock
                          </span>
                        )
                      ) : (
                        <span className="text-neutral-600 dark:text-neutral-400">
                          {product.availability}
                        </span>
                      )}
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditProductForm(product)}
                          className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg text-neutral-500 hover:bg-neutral-100 hover:text-[#111827] dark:text-neutral-400 dark:hover:bg-[#262626] dark:hover:text-white"
                          aria-label={`Edit ${product.name}`}
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteProduct(product)}
                          className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg text-neutral-500 hover:bg-red-50 hover:text-red-600 dark:text-neutral-400 dark:hover:bg-[#260B0D] dark:hover:text-red-400"
                          aria-label={`Delete ${product.name}`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: PAYMENT & SHIPPING */}
      {activeTab === 'payments' && settings && (
        <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
          <form
            onSubmit={handleSaveSettings}
            className="space-y-6 rounded-xl bg-white p-6 shadow-sm ring-1 ring-black/10 sm:p-7 lg:col-span-7 dark:bg-[#121212] dark:shadow-none dark:ring-white/12"
          >
            <div>
              <h2 className="font-display text-lg font-semibold text-[#111827] dark:text-white">
                Enabled Razorpay Payment Methods
              </h2>
              <p className="mt-1 text-xs text-neutral-600 dark:text-neutral-400">
                Choose which prepaid options customers see at checkout.
              </p>

              <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {ALL_PAYMENT_METHODS.map((method) => {
                  const active = settings.enabledPaymentMethods.includes(method);
                  return (
                    <button
                      key={method}
                      type="button"
                      onClick={() => togglePaymentMethod(method)}
                      className={`flex min-h-[48px] cursor-pointer items-center justify-between rounded-lg px-4 py-2.5 text-sm font-medium transition-colors ${
                        active
                          ? 'bg-[#29B6F6]/15 text-[#111827] ring-2 ring-[#29B6F6] dark:text-white'
                          : 'bg-neutral-50 text-neutral-600 ring-1 ring-black/10 hover:bg-neutral-100 dark:bg-[#181818] dark:text-neutral-400 dark:ring-white/12 dark:hover:bg-[#262626]'
                      }`}
                    >
                      <span>{method}</span>
                      <span
                        className={`flex h-5 w-5 items-center justify-center rounded ${
                          active ? 'bg-[#29B6F6] text-black' : 'border border-black/20 dark:border-white/25'
                        }`}
                      >
                        {active && <Check className="h-3.5 w-3.5" />}
                      </span>
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() =>
                  setSettings({ ...settings, codEnabled: !settings.codEnabled })
                }
                className={`mt-4 flex min-h-[56px] w-full cursor-pointer items-center justify-between gap-3 rounded-lg px-4 py-3 text-left transition-colors ${
                  settings.codEnabled
                    ? 'bg-emerald-50 text-emerald-950 ring-2 ring-emerald-500 dark:bg-[#072111] dark:text-emerald-100 dark:ring-emerald-500/70'
                    : 'bg-neutral-50 text-neutral-700 ring-1 ring-black/10 hover:bg-neutral-100 dark:bg-[#181818] dark:text-neutral-300 dark:ring-white/12 dark:hover:bg-[#262626]'
                }`}
              >
                <div>
                  <p className="text-xs font-bold">Cash on Delivery (COD — India only)</p>
                  <p className="mt-0.5 text-[11px] opacity-80">
                    Indian physical items delivered inside India only · International products are strictly prepaid online.
                  </p>
                </div>
                <span
                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded ${
                    settings.codEnabled
                      ? 'bg-[#1B9E00] text-white'
                      : 'border border-black/25 dark:border-white/25'
                  }`}
                >
                  {settings.codEnabled && <Check className="h-3.5 w-3.5" />}
                </span>
              </button>
            </div>

            <div className="grid grid-cols-1 gap-4 border-t border-black/10 pt-5 sm:grid-cols-2 dark:border-white/12">
              <div>
                <label htmlFor="store-name" className="block text-xs font-semibold text-neutral-700 dark:text-neutral-200">
                  Store Name
                </label>
                <input
                  id="store-name"
                  type="text"
                  value={settings.storeName}
                  onChange={(e) => setSettings({ ...settings, storeName: e.target.value })}
                  className="mt-1.5 w-full rounded-lg border border-black/15 bg-white px-3.5 py-2 text-sm text-[#111827] focus:border-[#29B6F6] focus:outline-none focus:ring-2 focus:ring-[#29B6F6]/25 dark:border-white/20 dark:bg-[#121212] dark:text-white"
                />
              </div>

              <div>
                <label htmlFor="support-email" className="block text-xs font-semibold text-neutral-700 dark:text-neutral-200">
                  Customer Support Email
                </label>
                <input
                  id="support-email"
                  type="email"
                  value={settings.supportEmail}
                  onChange={(e) => setSettings({ ...settings, supportEmail: e.target.value })}
                  className="mt-1.5 w-full rounded-lg border border-black/15 bg-white px-3.5 py-2 text-sm text-[#111827] focus:border-[#29B6F6] focus:outline-none focus:ring-2 focus:ring-[#29B6F6]/25 dark:border-white/20 dark:bg-[#121212] dark:text-white"
                />
              </div>

              <div>
                <label htmlFor="support-phone" className="block text-xs font-semibold text-neutral-700 dark:text-neutral-200">
                  Customer Support Phone
                </label>
                <input
                  id="support-phone"
                  type="tel"
                  value={settings.supportPhone || ''}
                  onChange={(e) => setSettings({ ...settings, supportPhone: e.target.value })}
                  placeholder="+91 98765 43210"
                  className="mt-1.5 w-full rounded-lg border border-black/15 bg-white px-3.5 py-2 font-mono text-sm text-[#111827] tabular-nums focus:border-[#29B6F6] focus:outline-none focus:ring-2 focus:ring-[#29B6F6]/25 dark:border-white/20 dark:bg-[#121212] dark:text-white"
                />
              </div>

              <div>
                <label htmlFor="support-whatsapp" className="block text-xs font-semibold text-neutral-700 dark:text-neutral-200">
                  WhatsApp Support Number (with country code)
                </label>
                <input
                  id="support-whatsapp"
                  type="tel"
                  inputMode="numeric"
                  value={settings.supportWhatsapp || ''}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      supportWhatsapp: e.target.value.replace(/\D/g, '').slice(0, 15),
                    })
                  }
                  placeholder="919876543210"
                  className="mt-1.5 w-full rounded-lg border border-black/15 bg-white px-3.5 py-2 font-mono text-sm text-[#111827] tabular-nums focus:border-[#29B6F6] focus:outline-none focus:ring-2 focus:ring-[#29B6F6]/25 dark:border-white/20 dark:bg-[#121212] dark:text-white"
                />
              </div>

              <div>
                <label htmlFor="free-threshold" className="block text-xs font-semibold text-neutral-700 dark:text-neutral-200">
                  Free Shipping Over (INR)
                </label>
                <input
                  id="free-threshold"
                  type="number"
                  min={0}
                  value={settings.freeShippingThresholdInr}
                  onChange={(e) =>
                    setSettings({ ...settings, freeShippingThresholdInr: Number(e.target.value) })
                  }
                  className="mt-1.5 w-full rounded-lg border border-black/15 bg-white px-3.5 py-2 font-mono text-sm text-[#111827] tabular-nums focus:border-[#29B6F6] focus:outline-none focus:ring-2 focus:ring-[#29B6F6]/25 dark:border-white/20 dark:bg-[#121212] dark:text-white"
                />
              </div>

              <div>
                <label htmlFor="flat-shipping" className="block text-xs font-semibold text-neutral-700 dark:text-neutral-200">
                  Domestic Shipping Fee (INR)
                </label>
                <input
                  id="flat-shipping"
                  type="number"
                  min={0}
                  value={settings.flatShippingInr}
                  onChange={(e) => setSettings({ ...settings, flatShippingInr: Number(e.target.value) })}
                  className="mt-1.5 w-full rounded-lg border border-black/15 bg-white px-3.5 py-2 font-mono text-sm text-[#111827] tabular-nums focus:border-[#29B6F6] focus:outline-none focus:ring-2 focus:ring-[#29B6F6]/25 dark:border-white/20 dark:bg-[#121212] dark:text-white"
                />
              </div>

              <div>
                <label htmlFor="intl-free-threshold" className="block text-xs font-semibold text-neutral-700 dark:text-neutral-200">
                  Free Worldwide Shipping Over (INR)
                </label>
                <input
                  id="intl-free-threshold"
                  type="number"
                  min={0}
                  value={settings.freeInternationalShippingThresholdInr ?? 7999}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      freeInternationalShippingThresholdInr: Number(e.target.value),
                    })
                  }
                  className="mt-1.5 w-full rounded-lg border border-black/15 bg-white px-3.5 py-2 font-mono text-sm text-[#111827] tabular-nums focus:border-[#29B6F6] focus:outline-none focus:ring-2 focus:ring-[#29B6F6]/25 dark:border-white/20 dark:bg-[#121212] dark:text-white"
                />
              </div>

              <div>
                <label htmlFor="intl-shipping" className="block text-xs font-semibold text-neutral-700 dark:text-neutral-200">
                  International Shipping Fee (INR)
                </label>
                <input
                  id="intl-shipping"
                  type="number"
                  min={0}
                  value={settings.internationalShippingInr ?? 999}
                  onChange={(e) =>
                    setSettings({ ...settings, internationalShippingInr: Number(e.target.value) })
                  }
                  className="mt-1.5 w-full rounded-lg border border-black/15 bg-white px-3.5 py-2 font-mono text-sm text-[#111827] tabular-nums focus:border-[#29B6F6] focus:outline-none focus:ring-2 focus:ring-[#29B6F6]/25 dark:border-white/20 dark:bg-[#121212] dark:text-white"
                />
              </div>

              <div>
                <label htmlFor="promo-code" className="block text-xs font-semibold text-neutral-700 dark:text-neutral-200">
                  Offer Promo Code (Prepaid only)
                </label>
                <input
                  id="promo-code"
                  type="text"
                  value={settings.promoCode || ''}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      promoCode: e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 24),
                    })
                  }
                  placeholder="BRAND10"
                  className="mt-1.5 w-full rounded-lg border border-black/15 bg-white px-3.5 py-2 font-mono text-sm font-semibold uppercase text-[#111827] focus:border-[#29B6F6] focus:outline-none focus:ring-2 focus:ring-[#29B6F6]/25 dark:border-white/20 dark:bg-[#121212] dark:text-white"
                />
              </div>

              <div>
                <label htmlFor="promo-pct" className="block text-xs font-semibold text-neutral-700 dark:text-neutral-200">
                  Promo Discount (%)
                </label>
                <input
                  id="promo-pct"
                  type="number"
                  min={0}
                  max={80}
                  value={settings.promoDiscountPercent ?? 10}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      promoDiscountPercent: Math.min(Math.max(Number(e.target.value) || 0, 0), 80),
                    })
                  }
                  className="mt-1.5 w-full rounded-lg border border-black/15 bg-white px-3.5 py-2 font-mono text-sm text-[#111827] tabular-nums focus:border-[#29B6F6] focus:outline-none focus:ring-2 focus:ring-[#29B6F6]/25 dark:border-white/20 dark:bg-[#121212] dark:text-white"
                />
              </div>
            </div>

            {/* Refer & Earn + Review Photo/Video Reward Settings */}
            <div className="rounded-xl border border-emerald-500/25 bg-emerald-50/50 p-4 dark:border-emerald-500/20 dark:bg-emerald-950/20">
              <p className="text-xs font-bold text-emerald-900 dark:text-emerald-200">
                Refer &amp; Earn + Review Media Rewards
              </p>
              <p className="mt-0.5 text-[11px] text-emerald-800/80 dark:text-emerald-300/80">
                Customers earn wallet rupees from referrals (7 days after delivery) and from posting ratings with a photo or video.
              </p>
              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label htmlFor="ref-reward" className="block text-xs font-semibold text-neutral-700 dark:text-neutral-200">
                    Referral Reward (₹)
                  </label>
                  <input
                    id="ref-reward"
                    type="number"
                    min={0}
                    max={50000}
                    value={settings.referralRewardInr ?? 50}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        referralRewardInr: Math.max(0, Math.round(Number(e.target.value) || 0)),
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-black/15 bg-white px-3 py-2 font-mono text-sm text-[#111827] tabular-nums focus:border-[#29B6F6] focus:outline-none dark:border-white/20 dark:bg-[#121212] dark:text-white"
                  />
                </div>
                <div>
                  <label htmlFor="min-withdraw" className="block text-xs font-semibold text-neutral-700 dark:text-neutral-200">
                    Min Withdrawal (₹)
                  </label>
                  <input
                    id="min-withdraw"
                    type="number"
                    min={10}
                    max={100000}
                    value={settings.minWithdrawalInr ?? 50}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        minWithdrawalInr: Math.max(10, Math.round(Number(e.target.value) || 10)),
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-black/15 bg-white px-3 py-2 font-mono text-sm text-[#111827] tabular-nums focus:border-[#29B6F6] focus:outline-none dark:border-white/20 dark:bg-[#121212] dark:text-white"
                  />
                </div>
                <div>
                  <label htmlFor="review-reward" className="block text-xs font-semibold text-neutral-700 dark:text-neutral-200">
                    Review Photo/Video (₹)
                  </label>
                  <input
                    id="review-reward"
                    type="number"
                    min={0}
                    max={5000}
                    value={settings.reviewMediaRewardInr ?? 10}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        reviewMediaRewardInr: Math.max(0, Math.round(Number(e.target.value) || 0)),
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-black/15 bg-white px-3 py-2 font-mono text-sm text-[#111827] tabular-nums focus:border-[#29B6F6] focus:outline-none dark:border-white/20 dark:bg-[#121212] dark:text-white"
                  />
                </div>
              </div>
            </div>

            <button
              type="submit"
              disabled={savingSettings}
              className="inline-flex min-h-[42px] cursor-pointer items-center justify-center rounded-lg bg-[#1B9E00] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#158000] hover:text-white disabled:opacity-60"
            >
              {savingSettings ? 'Saving...' : 'Save Settings'}
            </button>
          </form>

          {/* Read-only credential status (no API key input boxes) */}
          <aside className="rounded-xl bg-white p-6 shadow-sm ring-1 ring-black/10 sm:p-7 lg:col-span-5 dark:bg-[#121212] dark:shadow-none dark:ring-white/12">
            <div className="flex items-center gap-2 text-[#111827] dark:text-white">
              <ShieldCheck className="h-5 w-5 text-[#29B6F6]" aria-hidden="true" />
              <h2 className="font-display text-lg font-semibold">Razorpay Account Link</h2>
            </div>

            <p className="mt-3 text-sm text-neutral-600 dark:text-neutral-400">
              {authStatus.serverAvailable
                ? 'For security, Razorpay keys are never entered in the browser UI. Set them in server environment Secrets:'
                : 'On GitHub Pages static hosting, only the public Key ID is bundled at build time via GitHub Actions Secrets:'}
            </p>

            <dl className="mt-5 space-y-3 border-t border-black/10 pt-4 text-xs dark:border-white/12">
              {authStatus.serverAvailable ? (
                <>
                  <div className="flex items-center justify-between">
                    <dt className="font-mono text-neutral-600 dark:text-neutral-400">RAZORPAY_KEY_ID</dt>
                    <dd className="font-semibold text-[#111827] dark:text-white">
                      {authStatus.razorpayConfigured ? 'Configured on server' : 'Not set yet'}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between">
                    <dt className="font-mono text-neutral-600 dark:text-neutral-400">RAZORPAY_KEY_SECRET</dt>
                    <dd className="font-semibold text-[#111827] dark:text-white">
                      {authStatus.razorpayConfigured ? 'Protected on server' : 'Not set yet'}
                    </dd>
                  </div>
                </>
              ) : (
                <div className="flex items-center justify-between">
                  <dt className="font-mono text-neutral-600 dark:text-neutral-400">VITE_RAZORPAY_KEY_ID</dt>
                  <dd className="font-semibold text-[#111827] dark:text-white">
                    {authStatus.razorpayConfigured ? 'Configured in GitHub' : 'Not set yet'}
                  </dd>
                </div>
              )}
              <div className="flex items-center justify-between">
                <dt className="text-neutral-600 dark:text-neutral-400">Checkout mode</dt>
                <dd className="font-semibold text-[#111827] dark:text-white">
                  {authStatus.razorpayConfigured
                    ? authStatus.serverAvailable
                      ? 'Live / Test verified'
                      : 'GitHub Pages Razorpay'
                    : 'Preview mode'}
                </dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-neutral-600 dark:text-neutral-400">Customer email updates</dt>
                <dd className="font-semibold text-[#111827] dark:text-white">
                  Gmail &amp; Email App ready (no setup)
                </dd>
              </div>
            </dl>

            <p className="mt-5 rounded-lg bg-neutral-50 px-4 py-3 text-xs leading-relaxed text-neutral-600 ring-1 ring-black/10 dark:bg-[#181818] dark:text-neutral-400 dark:ring-white/10">
              {authStatus.serverAvailable ? (
                <>
                  Open <strong>Settings → Secrets</strong> (or your hosting provider environment variables) and add{' '}
                  <code className="font-mono">RAZORPAY_KEY_ID</code> and{' '}
                  <code className="font-mono">RAZORPAY_KEY_SECRET</code>.
                </>
              ) : (
                <>
                  In GitHub, add your Razorpay Key ID under{' '}
                  <strong>Settings → Secrets → Actions</strong> as{' '}
                  <code className="font-mono">VITE_RAZORPAY_KEY_ID</code> (never put your Key Secret there).
                </>
              )}{' '}
              To accept foreign cards worldwide, enable <strong>International Payments</strong> in Razorpay Dashboard.
            </p>
          </aside>
        </div>
      )}

      {/* TAB 3: ORDERS */}
      {activeTab === 'orders' && (() => {
        const nowMs = Date.now();
        const startOfToday = new Date();
        startOfToday.setHours(0, 0, 0, 0);
        const q = orderSearch.trim().toLowerCase();
        const filteredOrders = orders.filter((order) => {
          const status = order.fulfillmentStatus || 'Confirmed';
          if (orderStatusFilter === 'Returns' && !order.returnRequest) return false;
          if (
            orderStatusFilter !== 'All' &&
            orderStatusFilter !== 'Returns' &&
            status !== orderStatusFilter
          ) {
            return false;
          }
          if (orderDateFilter !== 'all') {
            const createdMs = new Date(order.createdAt).getTime();
            if (orderDateFilter === 'today' && createdMs < startOfToday.getTime()) return false;
            if (orderDateFilter === '7d' && nowMs - createdMs > 7 * 86400000) return false;
            if (orderDateFilter === '30d' && nowMs - createdMs > 30 * 86400000) return false;
          }
          if (q) {
            const hay = [
              order.orderNumber,
              order.customer.fullName,
              order.customer.phone,
              order.customer.email,
              ...order.items.map((i) => i.name),
            ]
              .join(' ')
              .toLowerCase();
            if (!hay.includes(q)) return false;
          }
          return true;
        });

        const totalRevenue = orders
          .filter((o) => (o.fulfillmentStatus || 'Confirmed') !== 'Cancelled')
          .reduce((sum, o) => sum + (Number(o.totalInr) || 0), 0);
        const pendingCount = orders.filter((o) => {
          const s = o.fulfillmentStatus || 'Confirmed';
          return s === 'Confirmed' || s === 'Packed';
        }).length;
        const deliveredCount = orders.filter(
          (o) => (o.fulfillmentStatus || 'Confirmed') === 'Delivered'
        ).length;
        const returnCount = orders.filter((o) => Boolean(o.returnRequest)).length;

        const handleExportOrdersCsv = () => {
          const rows = [
            ['Order ID', 'Date', 'Status', 'Payment', 'Customer', 'Phone', 'Email', 'Total INR'],
            ...filteredOrders.map((o) => [
              o.orderNumber,
              new Date(o.createdAt).toISOString(),
              o.fulfillmentStatus || 'Confirmed',
              o.paymentMethod,
              o.customer.fullName,
              o.customer.phone,
              o.customer.email,
              String(o.totalInr),
            ]),
          ];
          const csv = rows
            .map((r) => r.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
            .join('\n');
          const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `brand-store-orders-${new Date().toISOString().slice(0, 10)}.csv`;
          a.click();
          URL.revokeObjectURL(url);
        };

        const catalogProductMap = new Map<string, Product>();
        for (const p of products) {
          catalogProductMap.set(p.id, p);
        }

        const formatShortDate = (iso?: string): string => {
          if (!iso) return '';
          const d = new Date(iso);
          if (Number.isNaN(d.getTime())) return '';
          return d.toLocaleDateString('en-US', {
            month: 'short',
            day: '2-digit',
            year: 'numeric',
          });
        };

        const getAdminOrderHeadline = (order: OrderRecord): string => {
          const st: OrderFulfillmentStatus = order.fulfillmentStatus || 'Confirmed';
          if (order.returnRequest?.status === 'Refunded') return 'Refund Completed';
          if (st === 'Cancelled') {
            const dt = formatShortDate(order.cancelledAt || order.updatedAt || order.createdAt);
            return dt ? `Cancelled on ${dt}` : 'Order Cancelled';
          }
          if (st === 'Delivered') {
            const dt = formatShortDate(order.deliveredAt || order.updatedAt || order.createdAt);
            return dt ? `Delivered on ${dt}` : 'Delivered';
          }
          if (st === 'Shipped') {
            const dt = formatShortDate(order.updatedAt || order.createdAt);
            return dt ? `Shipped on ${dt}` : 'Shipped';
          }
          if (st === 'Packed') {
            const dt = formatShortDate(order.updatedAt || order.createdAt);
            return dt ? `Packed on ${dt}` : 'Packed';
          }
          const dt = formatShortDate(order.createdAt);
          return dt ? `Ordered on ${dt}` : 'Order Confirmed';
        };

        const selectedOrder = selectedAdminOrderNumber
          ? orders.find((o) => o.orderNumber === selectedAdminOrderNumber) ?? null
          : null;

        const hasActiveFilter = orderStatusFilter !== 'All' || orderDateFilter !== 'all';

        return (
        <div className="mt-6">
          {!selectedOrder && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="font-display text-xl font-semibold text-[#111827] dark:text-white">
                  Customer Orders &amp; Sales
                </h2>
                {orders.length > 0 && (
                  <button
                    type="button"
                    onClick={handleExportOrdersCsv}
                    className="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-lg bg-slate-100 px-3.5 py-1.5 text-xs font-semibold text-[#111827] ring-1 ring-slate-200 hover:bg-slate-200 dark:bg-[#1E1E1E] dark:text-white dark:ring-white/10"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Export CSV</span>
                  </button>
                )}
              </div>

              {/* Sales Summary KPI Cards */}
              <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-xl bg-white p-4 shadow-sm ring-1 ring-black/10 dark:bg-[#121212] dark:ring-white/12">
                  <p className="text-[11px] font-semibold text-slate-500 dark:text-neutral-400">
                    Total Revenue
                  </p>
                  <p className="mt-1 font-mono text-lg font-bold text-[#1B9E00] tabular-nums sm:text-xl">
                    {formatInr(totalRevenue)}
                  </p>
                </div>
                <div className="rounded-xl bg-white p-4 shadow-sm ring-1 ring-black/10 dark:bg-[#121212] dark:ring-white/12">
                  <p className="text-[11px] font-semibold text-slate-500 dark:text-neutral-400">
                    Total Orders
                  </p>
                  <p className="mt-1 font-mono text-lg font-bold text-[#111827] tabular-nums sm:text-xl dark:text-white">
                    {orders.length}
                  </p>
                </div>
                <div className="rounded-xl bg-white p-4 shadow-sm ring-1 ring-black/10 dark:bg-[#121212] dark:ring-white/12">
                  <p className="text-[11px] font-semibold text-slate-500 dark:text-neutral-400">
                    Pending Dispatch
                  </p>
                  <p className="mt-1 font-mono text-lg font-bold text-[#0284C7] tabular-nums sm:text-xl dark:text-[#29B6F6]">
                    {pendingCount}
                  </p>
                </div>
                <div className="rounded-xl bg-white p-4 shadow-sm ring-1 ring-black/10 dark:bg-[#121212] dark:ring-white/12">
                  <p className="text-[11px] font-semibold text-slate-500 dark:text-neutral-400">
                    Delivered / Returns
                  </p>
                  <p className="mt-1 font-mono text-lg font-bold text-[#111827] tabular-nums sm:text-xl dark:text-white">
                    {deliveredCount} / <span className="text-amber-600 dark:text-amber-400">{returnCount}</span>
                  </p>
                </div>
              </div>

              {/* Compact Search + Filters Bar */}
              <div className="mt-4 overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-200 dark:bg-[#121212] dark:ring-white/12">
                {orders.length > 0 && (
                  <div className="border-b border-slate-200 px-4 py-3.5 dark:border-white/10">
                    <div className="flex items-center gap-3">
                      <div className="relative flex-1">
                        <Search
                          className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-neutral-500"
                          aria-hidden="true"
                        />
                        <input
                          type="search"
                          value={orderSearch}
                          onChange={(e) => setOrderSearch(e.target.value)}
                          placeholder="Search orders, customer, or product..."
                          aria-label="Search orders"
                          className="min-h-[42px] w-full rounded-xl border border-slate-300 bg-white pl-10 pr-8 text-sm text-[#111827] placeholder:text-slate-400 focus:border-[#0284C7] focus:outline-none focus:ring-2 focus:ring-[#0284C7]/20 dark:border-white/20 dark:bg-[#181818] dark:text-white dark:placeholder:text-neutral-500 dark:focus:border-[#29B6F6]"
                        />
                        {orderSearch && (
                          <button
                            type="button"
                            onClick={() => setOrderSearch('')}
                            aria-label="Clear order search"
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer rounded-full p-0.5 text-slate-400 hover:text-slate-600 dark:hover:text-white"
                          >
                            <X className="h-4 w-4" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => setOrderFiltersOpen((v) => !v)}
                        aria-expanded={orderFiltersOpen}
                        className={`inline-flex min-h-[42px] shrink-0 cursor-pointer items-center gap-2 rounded-xl px-3 text-sm font-semibold transition-colors ${
                          hasActiveFilter || orderFiltersOpen
                            ? 'bg-sky-50 text-[#0284C7] ring-1 ring-sky-200 dark:bg-sky-500/15 dark:text-[#29B6F6] dark:ring-sky-500/30'
                            : 'text-[#111827] hover:bg-slate-100 dark:text-white dark:hover:bg-white/10'
                        }`}
                      >
                        <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
                        <span>Filters</span>
                        {hasActiveFilter && (
                          <span className="h-2 w-2 rounded-full bg-[#0284C7] dark:bg-[#29B6F6]" aria-hidden="true" />
                        )}
                      </button>
                    </div>

                    {orderFiltersOpen && (
                      <div className="mt-3 space-y-2.5 pt-1">
                        <div className="flex flex-wrap gap-1.5">
                          {(['All', 'Confirmed', 'Packed', 'Shipped', 'Delivered', 'Cancelled', 'Returns'] as const).map(
                            (f) => {
                              const active = orderStatusFilter === f;
                              return (
                                <button
                                  key={f}
                                  type="button"
                                  onClick={() => setOrderStatusFilter(f)}
                                  className={`cursor-pointer rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                                    active
                                      ? 'bg-[#111827] text-white dark:bg-white dark:text-black'
                                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-[#1E1E1E] dark:text-neutral-300 dark:hover:bg-[#2A2A2A]'
                                  }`}
                                >
                                  {f}
                                </button>
                              );
                            }
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <select
                            value={orderDateFilter}
                            onChange={(e) =>
                              setOrderDateFilter(e.target.value as 'all' | 'today' | '7d' | '30d')
                            }
                            aria-label="Filter orders by date"
                            className="min-h-[36px] cursor-pointer rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-[#111827] focus:border-[#0284C7] focus:outline-none dark:border-white/15 dark:bg-[#181818] dark:text-white"
                          >
                            <option value="all">All dates</option>
                            <option value="today">Today</option>
                            <option value="7d">Last 7 days</option>
                            <option value="30d">Last 30 days</option>
                          </select>
                          {hasActiveFilter && (
                            <button
                              type="button"
                              onClick={() => {
                                setOrderStatusFilter('All');
                                setOrderDateFilter('all');
                              }}
                              className="cursor-pointer rounded-lg px-2.5 py-1.5 text-xs font-semibold text-[#0284C7] hover:bg-sky-50 dark:text-[#29B6F6] dark:hover:bg-white/5"
                            >
                              Clear filters
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {orders.length === 0 ? (
                  <div className="px-6 py-14 text-center text-sm text-neutral-600 dark:text-neutral-400">
                    Orders placed via Razorpay or Cash on Delivery will appear here automatically with product photos, customer address, and refund bank details if cancelled or returned.
                  </div>
                ) : filteredOrders.length === 0 ? (
                  <div className="px-6 py-10 text-center text-sm text-neutral-600 dark:text-neutral-400">
                    <p>No orders match your current search or filter.</p>
                    <button
                      type="button"
                      onClick={() => {
                        setOrderSearch('');
                        setOrderStatusFilter('All');
                        setOrderDateFilter('all');
                      }}
                      className="mt-3 cursor-pointer rounded-full bg-slate-100 px-4 py-1.5 text-xs font-semibold text-[#111827] hover:bg-slate-200 dark:bg-[#1E1E1E] dark:text-white"
                    >
                      Reset Search &amp; Filter
                    </button>
                  </div>
                ) : (
                  <div className="divide-y divide-slate-200 dark:divide-white/10">
                    {filteredOrders.map((order) => {
                      const firstItem = order.items[0];
                      const totalQty = order.items.reduce((sum, i) => sum + (i.quantity || 1), 0);
                      const thumb = firstItem
                        ? getVariantThumbnailUrl(catalogProductMap.get(firstItem.productId), firstItem.variant)
                        : undefined;
                      const headline = getAdminOrderHeadline(order);
                      const st: OrderFulfillmentStatus = order.fulfillmentStatus || 'Confirmed';
                      const itemLabel = firstItem
                        ? order.items.length > 1
                          ? `${firstItem.name} (+${order.items.length - 1} more)`
                          : firstItem.name
                        : order.orderNumber;
                      const subtitle =
                        st === 'Cancelled' && order.cancelReason
                          ? `${order.cancelReason} · ${order.customer.fullName}`
                          : `${itemLabel} · ${order.customer.fullName} · ${formatInr(order.totalInr)}`;

                      return (
                        <button
                          key={order.orderNumber}
                          type="button"
                          onClick={() => {
                            setSelectedAdminOrderNumber(order.orderNumber);
                            window.scrollTo({ top: 0, behavior: 'auto' });
                          }}
                          className="flex w-full cursor-pointer items-center gap-4 px-4 py-4 text-left transition-colors hover:bg-slate-50 active:bg-slate-100 sm:px-6 dark:hover:bg-white/5 dark:active:bg-white/10"
                        >
                          <div className="relative h-16 w-16 shrink-0 overflow-hidden rounded-xl bg-slate-100 ring-1 ring-slate-200/80 dark:bg-[#1E1E1E] dark:ring-white/10">
                            {thumb ? (
                              <img
                                src={thumb}
                                alt={firstItem?.name || 'Ordered product'}
                                referrerPolicy="no-referrer"
                                className="h-full w-full object-cover"
                              />
                            ) : (
                              <div className="flex h-full w-full items-center justify-center text-slate-400 dark:text-neutral-500">
                                <Package className="h-7 w-7" aria-hidden="true" />
                              </div>
                            )}
                            {totalQty > 1 && (
                              <span className="absolute top-1 left-1 rounded-md bg-black/80 px-1.5 py-0.5 text-[10px] font-bold text-white tabular-nums">
                                x{totalQty}
                              </span>
                            )}
                          </div>

                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <p className="truncate text-[15px] font-bold text-[#111827] dark:text-white">
                                {headline}
                              </p>
                              {order.paymentMethod === 'COD' && (
                                <span className="shrink-0 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-[#15803D] dark:bg-emerald-500/20 dark:text-emerald-300">
                                  COD
                                </span>
                              )}
                              {order.returnRequest && (
                                <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-500/20 dark:text-amber-300">
                                  Return
                                </span>
                              )}
                            </div>
                            <p className="mt-0.5 truncate text-[13px] text-slate-500 dark:text-neutral-400">
                              {subtitle}
                            </p>
                          </div>

                          <ChevronRight className="h-5 w-5 shrink-0 text-slate-400 dark:text-neutral-500" aria-hidden="true" />
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          )}

          {selectedOrder && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3 rounded-xl bg-white px-4 py-3 shadow-sm ring-1 ring-slate-200 dark:bg-[#121212] dark:ring-white/12">
                <button
                  type="button"
                  onClick={() => setSelectedAdminOrderNumber(null)}
                  className="inline-flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1 text-sm font-bold text-[#111827] hover:bg-slate-100 dark:text-white dark:hover:bg-white/10"
                >
                  <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                  <span>Back to Orders ({orders.length})</span>
                </button>
                <span className="font-mono text-xs font-semibold text-slate-500 dark:text-neutral-400">
                  {selectedOrder.orderNumber}
                </span>
              </div>

              {[selectedOrder].map((order) => {
                const draft = getOrderDraft(order);
                const customerWaUrl = settings ? buildCustomerWhatsAppUrl(order, settings) : null;
                const isCodOrder = order.paymentMethod === 'COD';
                const cancelBank = order.cancelBankDetails;
                const returnBank = order.returnRequest;
                return (
                  <article
                    key={order.orderNumber}
                    className="rounded-xl bg-white p-5 shadow-sm ring-1 ring-black/10 sm:p-6 dark:bg-[#121212] dark:shadow-none dark:ring-white/12"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-black/10 pb-4 dark:border-white/10">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-sm font-bold text-[#111827] tabular-nums dark:text-white">
                            {order.orderNumber}
                          </span>
                          <span className="rounded-full bg-[#29B6F6]/15 px-2.5 py-0.5 text-[11px] font-bold text-[#0284C7] dark:text-[#29B6F6]">
                            {order.fulfillmentStatus || 'Confirmed'}
                          </span>
                        </div>
                        <p className="mt-0.5 text-xs text-neutral-600 dark:text-neutral-400">
                          {new Date(order.createdAt).toLocaleString('en-IN')} ·{' '}
                          {isCodOrder
                            ? `Cash on Delivery (Collect on delivery · ${order.paymentStatus})`
                            : `Razorpay ${order.paymentMethod} (${order.paymentStatus})`}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="font-mono text-lg font-bold text-[#111827] tabular-nums dark:text-white">
                          {formatInr(order.totalInr)}
                        </p>
                        <p className="font-mono text-[11px] text-neutral-500 dark:text-neutral-400">
                          {isCodOrder ? 'Pay on delivery' : order.razorpayPaymentId}
                        </p>
                      </div>
                    </div>

                    <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
                      <div className="rounded-lg bg-neutral-50 p-3.5 text-xs text-neutral-700 ring-1 ring-black/10 dark:bg-[#181818] dark:text-neutral-200 dark:ring-white/10">
                        <p className="font-semibold text-[#111827] dark:text-white">Customer &amp; Full Address</p>
                        <p className="mt-1.5 font-semibold text-[#111827] dark:text-white">{order.customer.fullName}</p>
                        <p className="font-mono text-neutral-700 dark:text-neutral-200">{order.customer.phone}</p>
                        <p className="text-neutral-600 dark:text-neutral-400">{order.customer.email}</p>
                        <p className="mt-2 leading-relaxed text-[#111827] dark:text-neutral-100">
                          {formatFullAddress(order.customer)}
                        </p>
                        <p className="mt-1 text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
                          Zone: {order.shippingZone === 'international' ? 'Worldwide' : order.shippingZone === 'digital' ? 'Digital' : 'India'}
                          {' · '}
                          {getCountryByCode(order.customer.country).name}
                        </p>
                      </div>

                      <div className="rounded-lg bg-neutral-50 p-3.5 text-xs text-neutral-700 ring-1 ring-black/10 dark:bg-[#181818] dark:text-neutral-200 dark:ring-white/10">
                        <p className="font-semibold text-[#111827] dark:text-white">Ordered Products</p>
                        <ul className="mt-2 space-y-2">
                          {order.items.map((item) => {
                            const itemThumb = getVariantThumbnailUrl(
                              catalogProductMap.get(item.productId),
                              item.variant
                            );
                            return (
                              <li
                                key={`${order.orderNumber}-${item.productId}-${item.variant}`}
                                className="flex items-center justify-between gap-2.5"
                              >
                                <div className="flex min-w-0 items-center gap-2.5">
                                  <div className="h-10 w-10 shrink-0 overflow-hidden rounded-lg bg-slate-100 ring-1 ring-black/10 dark:bg-[#121212] dark:ring-white/10">
                                    {itemThumb ? (
                                      <img
                                        src={itemThumb}
                                        alt={item.name}
                                        referrerPolicy="no-referrer"
                                        className="h-full w-full object-cover"
                                      />
                                    ) : (
                                      <div className="flex h-full w-full items-center justify-center text-slate-400">
                                        <Package className="h-4 w-4" aria-hidden="true" />
                                      </div>
                                    )}
                                  </div>
                                  <span className="min-w-0">
                                    <strong className="block truncate">{item.name}</strong>
                                    <span className="text-[11px] text-neutral-500 dark:text-neutral-400">
                                      {item.variant} · ×{item.quantity}
                                    </span>
                                  </span>
                                </div>
                                <span className="shrink-0 font-mono font-medium text-[#111827] tabular-nums dark:text-white">
                                  {formatInr(item.lineTotalInr)}
                                </span>
                              </li>
                            );
                          })}
                        </ul>
                        {order.discountInr && order.discountInr > 0 ? (
                          <p className="mt-2 border-t border-black/10 pt-1.5 text-emerald-700 dark:border-white/12 dark:text-[#4ADE80]">
                            Discount ({order.promoCode}): −{formatInr(order.discountInr)}
                          </p>
                        ) : null}
                      </div>
                    </div>

                    {order.fulfillmentStatus === 'Cancelled' && (order.cancelReason || cancelBank) && (
                      <div className="mt-3 rounded-lg bg-red-50 px-3.5 py-3 text-xs text-red-900 ring-1 ring-red-200 dark:bg-[#260B0D] dark:text-red-200 dark:ring-red-500/35">
                        {order.cancelReason && (
                          <p>
                            <strong>Cancelled by customer:</strong> {order.cancelReason}
                          </p>
                        )}
                        {cancelBank && (
                          <div className="mt-2 border-t border-red-200 pt-2 dark:border-red-500/30">
                            <p className="font-bold text-red-800 dark:text-red-300">
                              Refund Bank Details (Prepaid Order Cancellation)
                            </p>
                            <div className="mt-1.5 grid grid-cols-1 gap-1 sm:grid-cols-2">
                              <p>
                                <strong>Country:</strong> {getCountryByCode(cancelBank.country).name}
                              </p>
                              <p>
                                <strong>Account Holder:</strong> {cancelBank.bankAccountHolder}
                              </p>
                              <p>
                                <strong>Bank Name:</strong> {cancelBank.bankName}
                              </p>
                              <p className="font-mono">
                                <strong>A/C No:</strong> {cancelBank.accountNumber}
                              </p>
                              <p className="font-mono sm:col-span-2">
                                <strong>{getBankFieldConfig(cancelBank.country).codeLabel}:</strong> {cancelBank.ifscCode}
                              </p>
                              {cancelBank.upiId && (
                                <p className="sm:col-span-2">
                                  <strong>UPI ID:</strong> {cancelBank.upiId}
                                </p>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {returnBank && (
                      <div className="mt-3 rounded-lg bg-amber-50 p-3.5 text-xs text-amber-950 ring-1 ring-amber-200 dark:bg-[#1F1707] dark:text-amber-100 dark:ring-amber-500/35">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-bold">
                            Return Request — {returnBank.status}
                          </span>
                          <span className="text-[11px] text-amber-700 dark:text-amber-300">
                            {new Date(returnBank.requestedAt).toLocaleString('en-IN')}
                          </span>
                        </div>
                        <p className="mt-1">
                          <strong>Reason:</strong> {returnBank.reason}
                        </p>
                        <div className="mt-2 grid grid-cols-1 gap-1 border-t border-amber-200 pt-2 sm:grid-cols-2 dark:border-amber-500/30">
                          <p>
                            <strong>Country:</strong> {getCountryByCode(returnBank.country).name}
                          </p>
                          <p>
                            <strong>Account Holder:</strong> {returnBank.bankAccountHolder}
                          </p>
                          <p>
                            <strong>Bank Name:</strong> {returnBank.bankName}
                          </p>
                          <p className="font-mono">
                            <strong>A/C No:</strong> {returnBank.accountNumber}
                          </p>
                          <p className="font-mono sm:col-span-2">
                            <strong>{getBankFieldConfig(returnBank.country).codeLabel}:</strong> {returnBank.ifscCode}
                          </p>
                          {returnBank.upiId && (
                            <p className="sm:col-span-2">
                              <strong>UPI ID:</strong> {returnBank.upiId}
                            </p>
                          )}
                        </div>
                        <div className="mt-3 grid grid-cols-1 gap-2.5 border-t border-amber-200 pt-3 sm:grid-cols-3 dark:border-amber-500/30">
                          <div>
                            <label className="block text-[11px] font-semibold text-amber-900 dark:text-amber-200">
                              Return Status
                            </label>
                            <select
                              value={draft.returnStatus}
                              onChange={(e) =>
                                updateOrderDraft(order, {
                                  returnStatus: e.target.value as ReturnRequestStatus,
                                })
                              }
                              aria-label={`Return status for ${order.orderNumber}`}
                              className="mt-1 w-full cursor-pointer rounded-lg border border-amber-300 bg-white px-2.5 py-2 text-xs font-medium text-[#111827] focus:border-[#29B6F6] focus:outline-none dark:border-amber-500/40 dark:bg-[#121212] dark:text-neutral-100"
                            >
                              {RETURN_STATUS_OPTIONS.map((st) => (
                                <option key={st} value={st}>
                                  {st}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="sm:col-span-2">
                            <label className="block text-[11px] font-semibold text-amber-900 dark:text-amber-200">
                              Admin Return / Refund Note
                            </label>
                            <input
                              type="text"
                              value={draft.returnAdminNote}
                              onChange={(e) =>
                                updateOrderDraft(order, { returnAdminNote: e.target.value })
                              }
                              placeholder="e.g. Pickup scheduled / Refund sent via IMPS"
                              className="mt-1 w-full rounded-lg border border-amber-300 bg-white px-2.5 py-2 text-xs text-[#111827] focus:border-[#29B6F6] focus:outline-none dark:border-amber-500/40 dark:bg-[#121212] dark:text-neutral-100"
                            />
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Fulfillment & Tracking Editor */}
                    <div className="mt-4 grid grid-cols-1 gap-3 border-t border-black/10 pt-4 sm:grid-cols-4 dark:border-white/10">
                      <div>
                        <label className="block text-[11px] font-semibold text-neutral-600 dark:text-neutral-400">Order Status</label>
                        <select
                          value={draft.status}
                          onChange={(e) =>
                            updateOrderDraft(order, { status: e.target.value as OrderFulfillmentStatus })
                          }
                          aria-label={`Fulfillment status for ${order.orderNumber}`}
                          className="mt-1 w-full cursor-pointer rounded-lg border border-black/15 bg-white px-2.5 py-2 text-xs font-medium text-[#111827] focus:border-[#29B6F6] focus:outline-none dark:border-white/20 dark:bg-[#121212] dark:text-neutral-100"
                        >
                          {FULFILLMENT_OPTIONS.map((st) => (
                            <option key={st} value={st}>
                              {st}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-neutral-600 dark:text-neutral-400">Courier Name</label>
                        <input
                          type="text"
                          value={draft.courierName}
                          onChange={(e) => updateOrderDraft(order, { courierName: e.target.value })}
                          placeholder="e.g. Delhivery / DHL"
                          className="mt-1 w-full rounded-lg border border-black/15 bg-white px-2.5 py-2 text-xs text-[#111827] focus:border-[#29B6F6] focus:outline-none dark:border-white/20 dark:bg-[#121212] dark:text-neutral-100"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-neutral-600 dark:text-neutral-400">Tracking ID</label>
                        <input
                          type="text"
                          value={draft.trackingNumber}
                          onChange={(e) => updateOrderDraft(order, { trackingNumber: e.target.value })}
                          placeholder="Optional tracking #"
                          className="mt-1 w-full rounded-lg border border-black/15 bg-white px-2.5 py-2 font-mono text-xs text-[#111827] focus:border-[#29B6F6] focus:outline-none dark:border-white/20 dark:bg-[#121212] dark:text-neutral-100"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-neutral-600 dark:text-neutral-400">Customer Note</label>
                        <input
                          type="text"
                          value={draft.statusNote}
                          onChange={(e) => updateOrderDraft(order, { statusNote: e.target.value })}
                          placeholder="e.g. Arriving Tuesday"
                          className="mt-1 w-full rounded-lg border border-black/15 bg-white px-2.5 py-2 text-xs text-[#111827] focus:border-[#29B6F6] focus:outline-none dark:border-white/20 dark:bg-[#121212] dark:text-neutral-100"
                        />
                      </div>
                    </div>

                    {order.lastEmailedAt && (
                      <p className="mt-2 text-right text-[11px] font-medium text-sky-700 dark:text-sky-300">
                        Last emailed: {new Date(order.lastEmailedAt).toLocaleString('en-IN')}
                        {order.lastEmailSubject ? ` · ${order.lastEmailSubject}` : ''}
                      </p>
                    )}

                    <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setInvoiceOrder(order)}
                        className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-lg bg-slate-100 px-3.5 py-2 text-xs font-semibold text-[#111827] ring-1 ring-slate-200 transition-colors hover:bg-slate-200 dark:bg-[#1E1E1E] dark:text-white dark:ring-white/10 dark:hover:bg-[#262626]"
                      >
                        <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Bill</span>
                      </button>
                      {order.customer.email && (
                        <button
                          type="button"
                          onClick={() => {
                            if (!settings) return;
                            const tpl = buildOrderUpdateEmailContent(
                              {
                                ...order,
                                fulfillmentStatus: draft.status,
                                courierName: draft.courierName.trim() || order.courierName,
                                trackingNumber: draft.trackingNumber.trim() || order.trackingNumber,
                                statusNote: draft.statusNote.trim() || order.statusNote,
                              },
                              settings
                            );
                            setEmailOrder(order);
                            setEmailSubject(tpl.subject);
                            setEmailBody(tpl.body);
                            setEmailFeedback(null);
                          }}
                          className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-lg bg-[#0284C7] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#0369A1]"
                        >
                          <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Email Customer</span>
                        </button>
                      )}
                      {customerWaUrl && (
                        <a
                          href={customerWaUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#1B9E00] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#158000]"
                        >
                          <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>WhatsApp Customer</span>
                        </a>
                      )}
                      <button
                        type="button"
                        disabled={savingOrderId === order.orderNumber}
                        onClick={() => handleSaveOrderUpdate(order)}
                        className="inline-flex min-h-[38px] cursor-pointer items-center justify-center rounded-lg bg-[#1B9E00] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#158000] hover:text-white disabled:opacity-60"
                      >
                        {savingOrderId === order.orderNumber ? 'Saving...' : 'Save Status Update'}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
        );
      })()}

      {/* TAB 4: REFERRALS, WITHDRAWALS & BROADCAST ANNOUNCEMENTS */}
      {activeTab === 'rewards' && (
        <div className="mt-6 space-y-6">
          {/* Broadcast Live Notification to All Customers */}
          <div className="rounded-xl bg-white p-5 shadow-sm ring-1 ring-black/10 sm:p-6 dark:bg-[#121212] dark:ring-white/12">
            <div className="flex items-center gap-2 text-[#111827] dark:text-white">
              <Bell className="h-5 w-5 text-[#1B9E00]" aria-hidden="true" />
              <h2 className="font-display text-lg font-bold">Send Update Notification to All Customers</h2>
            </div>
            <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
              Every customer online gets a live alert, sound chime, browser notification, and auto-minimizing update card.
            </p>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!announcementTitle.trim() || !announcementMsg.trim()) {
                  setNotice({ type: 'error', text: 'Enter both a notification title and message.' });
                  return;
                }
                setSendingAnnouncement(true);
                const ok = await broadcastStoreNotification({
                  title: announcementTitle.trim(),
                  message: announcementMsg.trim(),
                  type: 'announcement',
                });
                setSendingAnnouncement(false);
                if (ok) {
                  setAnnouncementTitle('');
                  setAnnouncementMsg('');
                  setNotice({ type: 'ok', text: 'Update notification sent live to all customers!' });
                } else {
                  setNotice({ type: 'error', text: 'Could not send notification. Check Firebase admin login.' });
                }
              }}
              className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-12"
            >
              <input
                type="text"
                value={announcementTitle}
                onChange={(e) => setAnnouncementTitle(e.target.value)}
                placeholder="Title (e.g. Flash Sale 20% Off!)"
                maxLength={120}
                className="rounded-lg border border-black/15 bg-white px-3.5 py-2 text-sm text-[#111827] focus:border-[#29B6F6] focus:outline-none sm:col-span-4 dark:border-white/20 dark:bg-[#1A1A1A] dark:text-white"
              />
              <input
                type="text"
                value={announcementMsg}
                onChange={(e) => setAnnouncementMsg(e.target.value)}
                placeholder="Message (e.g. Use code BRAND10 before midnight!)"
                maxLength={400}
                className="rounded-lg border border-black/15 bg-white px-3.5 py-2 text-sm text-[#111827] focus:border-[#29B6F6] focus:outline-none sm:col-span-6 dark:border-white/20 dark:bg-[#1A1A1A] dark:text-white"
              />
              <button
                type="submit"
                disabled={sendingAnnouncement}
                className="inline-flex min-h-[40px] cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-[#1B9E00] px-4 py-2 text-xs font-bold text-white hover:bg-[#158000] disabled:opacity-60 sm:col-span-2"
              >
                <Send className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{sendingAnnouncement ? 'Sending...' : 'Send Alert'}</span>
              </button>
            </form>
          </div>

          {/* Withdrawal Requests (24-hour manual payout) */}
          <div className="rounded-xl bg-white p-5 shadow-sm ring-1 ring-black/10 sm:p-6 dark:bg-[#121212] dark:ring-white/12">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-[#111827] dark:text-white">
                <Wallet className="h-5 w-5 text-amber-500" aria-hidden="true" />
                <h2 className="font-display text-lg font-bold">
                  Withdrawal Requests ({withdrawals.length})
                </h2>
              </div>
              <span className="text-xs font-medium text-neutral-500 dark:text-neutral-400">
                Payout SLA: 24 hours · Min ₹{settings?.minWithdrawalInr ?? 50}
              </span>
            </div>

            {withdrawals.length === 0 ? (
              <p className="mt-4 rounded-lg bg-slate-50 px-4 py-6 text-center text-xs text-slate-500 dark:bg-[#1A1A1A] dark:text-neutral-400">
                No withdrawal requests yet.
              </p>
            ) : (
              <div className="mt-4 space-y-3">
                {withdrawals.map((req) => {
                  const isPending = req.status === 'Pending';
                  const noteVal = payoutNoteMap[req.id] ?? req.adminNote ?? '';
                  return (
                    <article
                      key={req.id}
                      className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-white/10 dark:bg-[#181818]"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-[#111827] dark:text-white">
                            {req.userName || 'Customer'}{' '}
                            <span className="font-mono text-emerald-700 dark:text-emerald-400">
                              · ₹{req.amountInr}
                            </span>
                            {req.country && (
                              <span className="ml-2 rounded bg-sky-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#0284C7] dark:bg-sky-500/20 dark:text-[#29B6F6]">
                                {req.country}
                              </span>
                            )}
                          </p>
                          <p className="text-xs text-slate-500 dark:text-neutral-400">
                            {req.userEmail} · {new Date(req.createdAt).toLocaleString()}
                          </p>
                          {req.bankDetails ? (
                            <div className="mt-1.5 space-y-0.5 rounded bg-white px-2.5 py-1.5 font-mono text-[11px] text-[#111827] ring-1 ring-slate-200 dark:bg-[#121212] dark:text-white dark:ring-white/10">
                              <p className="font-bold">
                                {req.payoutMethod} · {req.bankDetails.country} — {req.bankDetails.bankAccountHolder}
                              </p>
                              <p>
                                Bank: {req.bankDetails.bankName} · A/C: {req.bankDetails.accountNumber} · Code: {req.bankDetails.ifscCode}
                              </p>
                              {req.bankDetails.upiId && <p>UPI: {req.bankDetails.upiId}</p>}
                            </div>
                          ) : (
                            <p className="mt-1.5 rounded bg-white px-2.5 py-1 font-mono text-xs text-[#111827] ring-1 ring-slate-200 dark:bg-[#121212] dark:text-white dark:ring-white/10">
                              {req.payoutMethod}: {req.payoutDetails}
                            </p>
                          )}
                        </div>
                        <span
                          className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${
                            req.status === 'Paid'
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300'
                              : req.status === 'Rejected'
                                ? 'bg-red-100 text-red-700 dark:bg-red-500/20 dark:text-red-300'
                                : 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300'
                          }`}
                        >
                          {req.status}
                        </span>
                      </div>

                      {isPending && (
                        <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
                          <input
                            type="text"
                            value={noteVal}
                            onChange={(e) =>
                              setPayoutNoteMap((prev) => ({ ...prev, [req.id]: e.target.value }))
                            }
                            placeholder="Optional UTR / payout note..."
                            className="flex-1 rounded-lg border border-black/15 bg-white px-3 py-1.5 text-xs text-[#111827] focus:border-[#29B6F6] focus:outline-none dark:border-white/20 dark:bg-[#121212] dark:text-white"
                          />
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={busyWithdrawalId === req.id}
                              onClick={async () => {
                                setBusyWithdrawalId(req.id);
                                const ok = await updateWithdrawalStatus(req, 'Paid', noteVal);
                                setBusyWithdrawalId(null);
                                setNotice(
                                  ok
                                    ? { type: 'ok', text: `Marked ₹${req.amountInr} withdrawal as Paid.` }
                                    : { type: 'error', text: 'Could not update withdrawal status.' }
                                );
                              }}
                              className="cursor-pointer rounded-lg bg-[#1B9E00] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[#158000] disabled:opacity-60"
                            >
                              Approve &amp; Mark Paid
                            </button>
                            <button
                              type="button"
                              disabled={busyWithdrawalId === req.id}
                              onClick={async () => {
                                setBusyWithdrawalId(req.id);
                                const ok = await updateWithdrawalStatus(req, 'Rejected', noteVal);
                                setBusyWithdrawalId(null);
                                setNotice(
                                  ok
                                    ? { type: 'ok', text: `Rejected & refunded ₹${req.amountInr} to customer wallet.` }
                                    : { type: 'error', text: 'Could not reject withdrawal.' }
                                );
                              }}
                              className="cursor-pointer rounded-lg bg-red-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-red-700 disabled:opacity-60"
                            >
                              Reject &amp; Refund
                            </button>
                          </div>
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </div>

          {/* Referrals Tracker (Pending -> Processing -> Delivered + 7 days -> Completed) */}
          <div className="rounded-xl bg-white p-5 shadow-sm ring-1 ring-black/10 sm:p-6 dark:bg-[#121212] dark:ring-white/12">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-[#111827] dark:text-white">
                <Gift className="h-5 w-5 text-[#0284C7]" aria-hidden="true" />
                <h2 className="font-display text-lg font-bold">
                  Referrals Tracker ({referrals.length})
                </h2>
              </div>
              <button
                type="button"
                disabled={rewardsLoading}
                onClick={async () => {
                  setRewardsLoading(true);
                  const list = await fetchAllReferrals();
                  setReferrals(list);
                  setRewardsLoading(false);
                }}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-semibold text-[#111827] hover:bg-slate-200 dark:bg-[#1E1E1E] dark:text-white"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${rewardsLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
                <span>Refresh</span>
              </button>
            </div>

            {referrals.length === 0 ? (
              <p className="mt-4 rounded-lg bg-slate-50 px-4 py-6 text-center text-xs text-slate-500 dark:bg-[#1A1A1A] dark:text-neutral-400">
                No referrals tracked yet.
              </p>
            ) : (
              <div className="mt-4 space-y-2.5">
                {referrals.map((ref) => {
                  const deliveredMs = ref.orderDeliveredAt
                    ? new Date(ref.orderDeliveredAt).getTime()
                    : null;
                  const unlockMs =
                    deliveredMs !== null && Number.isFinite(deliveredMs)
                      ? deliveredMs + 7 * 24 * 60 * 60 * 1000
                      : null;
                  const daysLeft =
                    unlockMs !== null
                      ? Math.max(0, Math.ceil((unlockMs - Date.now()) / (24 * 60 * 60 * 1000)))
                      : null;
                  const ready = unlockMs !== null && Date.now() >= unlockMs;
                  return (
                    <div
                      key={ref.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs dark:border-white/10 dark:bg-[#181818]"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <p className="font-semibold text-[#111827] dark:text-white">
                          Friend: {ref.referredName || ref.referredEmail} ({ref.referredEmail})
                        </p>
                        <p className="text-slate-500 dark:text-neutral-400">
                          Referrer ID: <span className="font-mono">{ref.referrerId}</span> · Reward: ₹{ref.rewardAmountInr}
                        </p>
                        {ref.orderNumber && (
                          <p className="text-slate-600 dark:text-neutral-300">
                            Order: <span className="font-mono font-semibold">{ref.orderNumber}</span>
                            {ref.orderDeliveredAt
                              ? ready
                                ? ' · 7 days complete (ready to credit!)'
                                : ` · Delivered (${daysLeft}d left)`
                              : ' · Awaiting delivery'}
                          </p>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        <span
                          className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${
                            ref.status === 'Completed'
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300'
                              : ref.status === 'Processing'
                                ? 'bg-sky-100 text-sky-800 dark:bg-sky-500/20 dark:text-sky-300'
                                : 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300'
                          }`}
                        >
                          {ref.status}
                        </span>
                        {ref.status !== 'Completed' && (
                          <button
                            type="button"
                            disabled={busyReferralId === ref.id}
                            onClick={async () => {
                              setBusyReferralId(ref.id);
                              const ok = await approveAndCreditReferral(ref);
                              setBusyReferralId(null);
                              if (ok) {
                                setReferrals((prev) =>
                                  prev.map((item) =>
                                    item.id === ref.id ? { ...item, status: 'Completed' } : item
                                  )
                                );
                                setNotice({
                                  type: 'ok',
                                  text: `Credited ₹${ref.rewardAmountInr} referral bonus to referrer wallet!`,
                                });
                              } else {
                                setNotice({
                                  type: 'error',
                                  text: 'Could not credit referral bonus.',
                                });
                              }
                            }}
                            className="cursor-pointer rounded-lg bg-[#1B9E00] px-3 py-1.5 text-[11px] font-bold text-white hover:bg-[#158000] disabled:opacity-60"
                          >
                            Credit ₹{ref.rewardAmountInr}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Reseller Margin Orders (7 days after delivery -> wallet credit) */}
          <div className="rounded-xl bg-white p-5 shadow-sm ring-1 ring-black/10 sm:p-6 dark:bg-[#121212] dark:ring-white/12">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-[#111827] dark:text-white">
                <TrendingUp className="h-5 w-5 text-emerald-600" aria-hidden="true" />
                <h2 className="font-display text-lg font-bold">
                  Reseller Margin Orders ({resellerOrders.length})
                </h2>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={rewardsLoading}
                  onClick={async () => {
                    setRewardsLoading(true);
                    const autoCount = await autoCreditEligibleResellerMargins();
                    const list = await fetchAllResellerOrders();
                    setResellerOrders(list);
                    setRewardsLoading(false);
                    if (autoCount > 0) {
                      setNotice({
                        type: 'ok',
                        text: `Credited ${autoCount} eligible reseller margin order(s)!`,
                      });
                    }
                  }}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-semibold text-[#111827] hover:bg-slate-200 dark:bg-[#1E1E1E] dark:text-white"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${rewardsLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
                  <span>Sync &amp; Auto-Credit</span>
                </button>
              </div>
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-neutral-400">
              Customer margins are automatically credited to the reseller&apos;s wallet 7 days after the order is marked Delivered.
            </p>

            {resellerOrders.length === 0 ? (
              <p className="mt-4 rounded-lg bg-slate-50 px-4 py-6 text-center text-xs text-slate-500 dark:bg-[#1A1A1A] dark:text-neutral-400">
                No reseller margin orders yet.
              </p>
            ) : (
              <div className="mt-4 space-y-2.5">
                {resellerOrders.map((rs) => {
                  const eligibleMs = rs.eligibleAt ? Date.parse(rs.eligibleAt) : 0;
                  const daysLeft =
                    eligibleMs > 0
                      ? Math.max(0, Math.ceil((eligibleMs - Date.now()) / (24 * 60 * 60 * 1000)))
                      : null;
                  const ready = eligibleMs > 0 && Date.now() >= eligibleMs;
                  return (
                    <div
                      key={rs.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs dark:border-white/10 dark:bg-[#181818]"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <p className="font-semibold text-[#111827] dark:text-white">
                          {rs.productName}{' '}
                          <span className="font-mono text-emerald-700 dark:text-emerald-400">
                            · +₹{rs.totalMarginInr}
                          </span>{' '}
                          <span className="text-[11px] font-normal text-slate-500 dark:text-neutral-400">
                            (Qty {rs.quantity} × ₹{rs.marginPerUnitInr} margin)
                          </span>
                        </p>
                        <p className="text-slate-600 dark:text-neutral-300">
                          Order <span className="font-mono font-semibold">{rs.orderNumber}</span> · Buyer: {rs.buyerName} · Reseller: {rs.resellerName || rs.resellerEmail || rs.resellerId}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-neutral-400">
                          {rs.status === 'Credited'
                            ? `Credited to wallet${rs.creditedAt ? ` on ${new Date(rs.creditedAt).toLocaleDateString('en-IN')}` : ''}`
                            : rs.status === 'Cancelled'
                              ? 'Order cancelled — margin voided'
                              : rs.orderDeliveredAt
                                ? ready
                                  ? '7 days complete — ready to credit!'
                                  : `Delivered — credits in ${daysLeft} day(s) (${rs.eligibleAt ? new Date(rs.eligibleAt).toLocaleDateString('en-IN') : ''})`
                                : 'Awaiting delivery'}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <span
                          className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${
                            rs.status === 'Credited'
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300'
                              : rs.status === 'Processing'
                                ? 'bg-sky-100 text-sky-800 dark:bg-sky-500/20 dark:text-sky-300'
                                : rs.status === 'Cancelled'
                                  ? 'bg-red-100 text-red-700 dark:bg-red-500/20 dark:text-red-300'
                                  : 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300'
                          }`}
                        >
                          {rs.status}
                        </span>
                        {rs.status !== 'Credited' && rs.status !== 'Cancelled' && (
                          <button
                            type="button"
                            disabled={busyResellerId === rs.id}
                            onClick={async () => {
                              setBusyResellerId(rs.id);
                              const ok = await creditResellerOrderMargin(rs);
                              setBusyResellerId(null);
                              if (ok) {
                                setResellerOrders((prev) =>
                                  prev.map((item) =>
                                    item.id === rs.id
                                      ? { ...item, status: 'Credited', creditedAt: new Date().toISOString() }
                                      : item
                                  )
                                );
                                setNotice({
                                  type: 'ok',
                                  text: `Credited ₹${rs.totalMarginInr} reseller margin to wallet!`,
                                });
                              } else {
                                setNotice({
                                  type: 'error',
                                  text: 'Could not credit reseller margin.',
                                });
                              }
                            }}
                            className="cursor-pointer rounded-lg bg-[#1B9E00] px-3 py-1.5 text-[11px] font-bold text-white hover:bg-[#158000] disabled:opacity-60"
                          >
                            Credit ₹{rs.totalMarginInr}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 5: CUSTOMERS, ONLINE PRESENCE & RESELLERS */}
      {activeTab === 'customers' && (() => {
        const ONLINE_THRESHOLD_MS = 5 * 60 * 1000;
        const isUserOnline = (iso?: string) => {
          if (!iso) return false;
          const ms = Date.parse(iso);
          return Number.isFinite(ms) && nowTick - ms <= ONLINE_THRESHOLD_MS;
        };
        const onlineCount = userProfiles.filter((p) => isUserOnline(p.lastSeenAt)).length;
        const pendingWdCount = withdrawals.filter((w) => w.status === 'Pending').length;

        const profileById = new Map<string, UserProfileRecord>();
        for (const p of userProfiles) profileById.set(p.userId, p);

        type AggReseller = {
          userId: string;
          name: string;
          email: string;
          ordersCount: number;
          creditedInr: number;
          pendingInr: number;
          blocked: boolean;
        };
        const resellerMap = new Map<string, AggReseller>();
        for (const rs of resellerOrders) {
          const prof = profileById.get(rs.resellerId);
          const blockFlag = Boolean(
            resellerBlocks[rs.resellerId]?.blocked || prof?.resellerBlocked
          );
          const prev = resellerMap.get(rs.resellerId) || {
            userId: rs.resellerId,
            name: prof?.displayName || rs.resellerName || 'Reseller',
            email: prof?.email || rs.resellerEmail || '',
            ordersCount: 0,
            creditedInr: 0,
            pendingInr: 0,
            blocked: blockFlag,
          };
          prev.ordersCount += 1;
          if (rs.status === 'Credited') prev.creditedInr += rs.totalMarginInr;
          else if (rs.status === 'Pending' || rs.status === 'Processing') {
            prev.pendingInr += rs.totalMarginInr;
          }
          prev.blocked = blockFlag;
          resellerMap.set(rs.resellerId, prev);
        }
        // Also include any user who was explicitly blocked even without orders yet
        for (const [uid, blk] of Object.entries(resellerBlocks)) {
          if (blk?.blocked && !resellerMap.has(uid)) {
            const prof = profileById.get(uid);
            resellerMap.set(uid, {
              userId: uid,
              name: prof?.displayName || 'Customer',
              email: prof?.email || '',
              ordersCount: 0,
              creditedInr: 0,
              pendingInr: 0,
              blocked: true,
            });
          }
        }
        const resellerList = Array.from(resellerMap.values()).sort(
          (a, b) => b.ordersCount - a.ordersCount || Number(a.blocked) - Number(b.blocked)
        );
        const activeResellersCount = resellerList.length;

        const q = customerSearch.trim().toLowerCase();
        const filteredCustomers = userProfiles.filter((p) => {
          if (!q) return true;
          return (
            (p.displayName || '').toLowerCase().includes(q) ||
            (p.email || '').toLowerCase().includes(q) ||
            (p.country || '').toLowerCase().includes(q)
          );
        });

        const handleToggleResellerBlock = async (targetUserId: string, nextBlocked: boolean, label: string) => {
          setBusyBlockUserId(targetUserId);
          const ok = await setResellerBlockedStatus(
            targetUserId,
            nextBlocked,
            nextBlocked ? 'Disabled by store admin' : undefined
          );
          setBusyBlockUserId(null);
          if (ok) {
            const nowIso = new Date().toISOString();
            setResellerBlocks((prev) => ({
              ...prev,
              [targetUserId]: {
                resellerId: targetUserId,
                blocked: nextBlocked,
                reason: nextBlocked ? 'COD turned off by store admin' : undefined,
                updatedAt: nowIso,
              },
            }));
            setUserProfiles((prev) =>
              prev.map((p) =>
                p.userId === targetUserId
                  ? { ...p, resellerBlocked: nextBlocked, updatedAt: nowIso }
                  : p
              )
            );
            setNotice({
              type: 'ok',
              text: nextBlocked
                ? `Cash on Delivery turned OFF for ${label}.`
                : `Cash on Delivery turned ON for ${label}.`,
            });
          } else {
            setNotice({
              type: 'error',
              text: 'Could not update COD status. Please try again.',
            });
          }
        };

        return (
          <div className="mt-6 space-y-6">
            {/* Live KPI Cards */}
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <div className="rounded-xl bg-white p-4 shadow-sm ring-1 ring-black/10 dark:bg-[#121212] dark:ring-white/12">
                <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-neutral-400">
                  <span className="inline-flex h-2.5 w-2.5 rounded-full bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.75)]" aria-hidden="true" />
                  Online Now
                </p>
                <p className="mt-1.5 font-mono text-3xl font-extrabold text-[#15803D] tabular-nums dark:text-emerald-400">
                  {onlineCount}
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500 dark:text-neutral-400">
                  Active in last 5 min
                </p>
              </div>

              <div className="rounded-xl bg-white p-4 shadow-sm ring-1 ring-black/10 dark:bg-[#121212] dark:ring-white/12">
                <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-neutral-400">
                  <Users className="h-3.5 w-3.5 text-[#0284C7]" aria-hidden="true" />
                  Joined Customers
                </p>
                <p className="mt-1.5 font-mono text-3xl font-extrabold text-[#111827] tabular-nums dark:text-white">
                  {userProfiles.length}
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500 dark:text-neutral-400">
                  Verified Google accounts
                </p>
              </div>

              <div className="rounded-xl bg-white p-4 shadow-sm ring-1 ring-black/10 dark:bg-[#121212] dark:ring-white/12">
                <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-neutral-400">
                  <TrendingUp className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                  Active Resellers
                </p>
                <p className="mt-1.5 font-mono text-3xl font-extrabold text-[#0284C7] tabular-nums dark:text-[#29B6F6]">
                  {activeResellersCount}
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500 dark:text-neutral-400">
                  {resellerList.filter((r) => r.blocked).length} COD off
                </p>
              </div>

              <button
                type="button"
                onClick={() => setActiveTab('rewards')}
                className="cursor-pointer rounded-xl bg-white p-4 text-left shadow-sm ring-1 ring-black/10 transition-colors hover:bg-amber-50/70 dark:bg-[#121212] dark:ring-white/12 dark:hover:bg-amber-950/20"
              >
                <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-neutral-400">
                  <Wallet className="h-3.5 w-3.5 text-amber-500" aria-hidden="true" />
                  Pending Withdrawals
                </p>
                <p className="mt-1.5 font-mono text-3xl font-extrabold text-amber-600 tabular-nums dark:text-amber-400">
                  {pendingWdCount}
                </p>
                <p className="mt-0.5 text-[11px] font-semibold text-[#0284C7] dark:text-[#29B6F6]">
                  Review &amp; Approve →
                </p>
              </button>
            </div>

            {/* Resellers Management List */}
            <div className="rounded-xl bg-white p-5 shadow-sm ring-1 ring-black/10 sm:p-6 dark:bg-[#121212] dark:ring-white/12">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-[#111827] dark:text-white">
                  <TrendingUp className="h-5 w-5 text-[#15803D] dark:text-emerald-400" aria-hidden="true" />
                  <h2 className="font-display text-lg font-bold">
                    Resellers ({resellerList.length})
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    setRewardsLoading(true);
                    const [rsList, blockMap] = await Promise.all([
                      fetchAllResellerOrders(),
                      fetchAllResellerBlocks(),
                    ]);
                    setResellerOrders(rsList);
                    setResellerBlocks(blockMap);
                    setRewardsLoading(false);
                  }}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-semibold text-[#111827] hover:bg-slate-200 dark:bg-[#1E1E1E] dark:text-white"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${rewardsLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
                  <span>Refresh</span>
                </button>
              </div>

              {resellerList.length === 0 ? (
                <p className="mt-4 rounded-lg bg-slate-50 px-4 py-6 text-center text-xs text-slate-500 dark:bg-[#1A1A1A] dark:text-neutral-400">
                  No resellers have placed margin orders yet. You can also turn Cash on Delivery (COD) off for any customer in the list below.
                </p>
              ) : (
                <div className="mt-4 space-y-2.5">
                  {resellerList.map((r) => (
                    <div
                      key={r.userId}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs dark:border-white/10 dark:bg-[#181818]"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-bold text-[#111827] dark:text-white">{r.name}</p>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              r.blocked
                                ? 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300'
                                : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300'
                            }`}
                          >
                            {r.blocked ? 'COD OFF' : 'COD ON'}
                          </span>
                        </div>
                        <p className="truncate text-[11px] text-slate-500 dark:text-neutral-400">
                          {r.email || r.userId}
                        </p>
                        <p className="mt-0.5 text-[11px] text-slate-600 dark:text-neutral-300">
                          {r.ordersCount} resell order(s) · Credited:{' '}
                          <strong className="font-mono text-[#15803D] dark:text-emerald-400">
                            ₹{r.creditedInr}
                          </strong>{' '}
                          · Pending:{' '}
                          <strong className="font-mono text-[#0284C7] dark:text-[#29B6F6]">
                            ₹{r.pendingInr}
                          </strong>
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={busyBlockUserId === r.userId}
                        onClick={() => void handleToggleResellerBlock(r.userId, !r.blocked, r.name)}
                        className={`inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold text-white transition-colors disabled:opacity-60 ${
                          r.blocked
                            ? 'bg-[#1B9E00] hover:bg-[#158000]'
                            : 'bg-amber-600 hover:bg-amber-700'
                        }`}
                      >
                        <Banknote className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{r.blocked ? 'Turn COD ON' : 'Turn COD OFF'}</span>
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* All Joined Customers List */}
            <div className="rounded-xl bg-white p-5 shadow-sm ring-1 ring-black/10 sm:p-6 dark:bg-[#121212] dark:ring-white/12">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-[#111827] dark:text-white">
                  <Users className="h-5 w-5 text-[#0284C7]" aria-hidden="true" />
                  <h2 className="font-display text-lg font-bold">
                    Joined Customers ({filteredCustomers.length})
                  </h2>
                </div>
                <div className="relative w-full sm:w-64">
                  <Search
                    className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                    aria-hidden="true"
                  />
                  <input
                    type="text"
                    value={customerSearch}
                    onChange={(e) => setCustomerSearch(e.target.value)}
                    placeholder="Search name, email, country..."
                    className="w-full rounded-lg border border-black/15 bg-slate-50 py-1.5 pr-3 pl-8 text-xs text-[#111827] focus:border-[#29B6F6] focus:outline-none dark:border-white/20 dark:bg-[#181818] dark:text-white"
                  />
                </div>
              </div>

              {filteredCustomers.length === 0 ? (
                <p className="mt-4 rounded-lg bg-slate-50 px-4 py-6 text-center text-xs text-slate-500 dark:bg-[#1A1A1A] dark:text-neutral-400">
                  No customers found.
                </p>
              ) : (
                <div className="mt-4 space-y-2">
                  {filteredCustomers.map((prof) => {
                    const online = isUserOnline(prof.lastSeenAt);
                    const blocked = Boolean(
                      resellerBlocks[prof.userId]?.blocked || prof.resellerBlocked
                    );
                    const hasBank = Boolean(prof.savedBankDetails || prof.savedUpiId);
                    const initial = (prof.displayName || prof.email || 'U')
                      .trim()
                      .charAt(0)
                      .toUpperCase();
                    return (
                      <div
                        key={prof.userId}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs dark:border-white/10 dark:bg-[#181818]"
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          {prof.photoURL ? (
                            <img
                              src={prof.photoURL}
                              alt={prof.displayName || 'Customer'}
                              referrerPolicy="no-referrer"
                              className="h-9 w-9 shrink-0 rounded-full object-cover ring-1 ring-slate-300 dark:ring-white/20"
                            />
                          ) : (
                            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#0284C7] text-xs font-bold text-white">
                              {initial}
                            </div>
                          )}
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <p className="truncate font-bold text-[#111827] dark:text-white">
                                {prof.displayName || 'Customer'}
                              </p>
                              <span
                                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                  online
                                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300'
                                    : 'bg-slate-200 text-slate-600 dark:bg-white/10 dark:text-neutral-300'
                                }`}
                              >
                                <span
                                  className={`h-1.5 w-1.5 rounded-full ${
                                    online ? 'bg-emerald-500' : 'bg-slate-400'
                                  }`}
                                  aria-hidden="true"
                                />
                                {online ? 'Online' : 'Offline'}
                              </span>
                              {hasBank && (
                                <span className="rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-bold text-[#0284C7] dark:bg-sky-500/20 dark:text-[#29B6F6]">
                                  Bank Saved
                                </span>
                              )}
                              {blocked && (
                                <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-500/20 dark:text-amber-300">
                                  COD OFF
                                </span>
                              )}
                            </div>
                            <p className="truncate text-[11px] text-slate-500 dark:text-neutral-400">
                              {prof.email} {prof.country ? `· ${getCountryByCode(prof.country).name}` : ''}
                              {prof.joinedAt
                                ? ` · Joined ${new Date(prof.joinedAt).toLocaleDateString('en-IN')}`
                                : ''}
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={busyBlockUserId === prof.userId}
                          onClick={() =>
                            void handleToggleResellerBlock(
                              prof.userId,
                              !blocked,
                              prof.displayName || prof.email || 'customer'
                            )
                          }
                          className={`inline-flex min-h-[32px] shrink-0 cursor-pointer items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold transition-colors disabled:opacity-60 ${
                            blocked
                              ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200 dark:bg-emerald-500/20 dark:text-emerald-300'
                              : 'bg-amber-50 text-amber-800 ring-1 ring-amber-300 hover:bg-amber-100 dark:bg-amber-500/15 dark:text-amber-300 dark:ring-amber-500/30'
                          }`}
                        >
                          <Banknote className="h-3 w-3" aria-hidden="true" />
                          <span>{blocked ? 'COD ON' : 'COD OFF'}</span>
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {/* Product Upload / Edit Modal */}
      {formOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-[2px] dark:bg-black/80"
          role="dialog"
          aria-modal="true"
          aria-label={form.id ? 'Edit product' : 'Upload new product'}
          onClick={() => setFormOpen(false)}
        >
          <form
            onSubmit={handleSaveProduct}
            onClick={(e) => e.stopPropagation()}
            className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl ring-1 ring-black/10 sm:p-7 dark:bg-[#121212] dark:ring-white/12"
          >
            <div className="flex items-center justify-between border-b border-black/10 pb-4 dark:border-white/12">
              <h2 className="font-display text-xl font-bold text-[#111827] dark:text-white">
                {form.id ? 'Edit Product' : 'Upload New Product'}
              </h2>
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="cursor-pointer rounded-lg p-1.5 text-neutral-500 hover:bg-neutral-100 dark:text-neutral-400 dark:hover:bg-[#262626]"
                aria-label="Close modal"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label htmlFor="p-name" className="block text-xs font-semibold text-neutral-700 dark:text-neutral-200">
                  Product Name
                </label>
                <input
                  id="p-name"
                  type="text"
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="Minimal Leather Wallet"
                  className="mt-1.5 w-full rounded-lg border border-black/15 bg-white px-3.5 py-2 text-sm text-[#111827] focus:border-[#29B6F6] focus:outline-none focus:ring-2 focus:ring-[#29B6F6]/25 dark:border-white/20 dark:bg-[#121212] dark:text-white"
                />
              </div>

              <div>
                <label htmlFor="p-category" className="block text-xs font-semibold text-neutral-700 dark:text-neutral-200">
                  Category <span className="font-normal text-neutral-500">(pick or write your own)</span>
                </label>
                <div className="mt-1.5 flex gap-2">
                  <input
                    id="p-category"
                    type="text"
                    required
                    maxLength={40}
                    list="admin-category-suggestions"
                    value={form.category}
                    onChange={(e) => handleCategoryChange(e.target.value)}
                    placeholder="e.g. Kurti, Kitchen, Bags, Jewellery"
                    className="flex-1 rounded-lg border border-black/15 bg-white px-3.5 py-2 text-sm text-[#111827] focus:border-[#29B6F6] focus:outline-none focus:ring-2 focus:ring-[#29B6F6]/25 dark:border-white/20 dark:bg-[#121212] dark:text-white"
                  />
                  <select
                    aria-label="Choose preset category"
                    value={PRODUCT_CATEGORIES.includes(form.category) ? form.category : ''}
                    onChange={(e) => {
                      if (e.target.value) handleCategoryChange(e.target.value);
                    }}
                    className="w-32 shrink-0 rounded-lg border border-black/15 bg-white px-2 py-2 text-xs font-semibold text-[#111827] focus:border-[#29B6F6] focus:outline-none dark:border-white/20 dark:bg-[#121212] dark:text-white"
                  >
                    <option value="">Presets...</option>
                    {Array.from(
                      new Set([
                        ...PRODUCT_CATEGORIES,
                        ...products.map((p) => p.category).filter(Boolean),
                      ])
                    ).map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <datalist id="admin-category-suggestions">
                  {Array.from(
                    new Set([
                      ...PRODUCT_CATEGORIES,
                      ...products.map((p) => p.category).filter(Boolean),
                    ])
                  ).map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
              </div>

              <div>
                <label htmlFor="p-price" className="block text-xs font-semibold text-neutral-700 dark:text-neutral-200">
                  Selling / Original Price (INR)
                </label>
                <input
                  id="p-price"
                  type="number"
                  min={1}
                  required
                  value={form.priceInr}
                  onChange={(e) => setForm({ ...form, priceInr: e.target.value })}
                  placeholder="1499"
                  className="mt-1.5 w-full rounded-lg border border-black/15 bg-white px-3.5 py-2 font-mono text-sm text-[#111827] tabular-nums focus:border-[#29B6F6] focus:outline-none focus:ring-2 focus:ring-[#29B6F6]/25 dark:border-white/20 dark:bg-[#121212] dark:text-white"
                />
              </div>

              <div>
                <label htmlFor="p-mrp" className="block text-xs font-semibold text-neutral-700 dark:text-neutral-200">
                  MRP Price (INR, optional)
                </label>
                <input
                  id="p-mrp"
                  type="number"
                  min={1}
                  value={form.mrpInr}
                  onChange={(e) => setForm({ ...form, mrpInr: e.target.value })}
                  placeholder="1999"
                  className="mt-1.5 w-full rounded-lg border border-black/15 bg-white px-3.5 py-2 font-mono text-sm text-[#111827] tabular-nums focus:border-[#29B6F6] focus:outline-none focus:ring-2 focus:ring-[#29B6F6]/25 dark:border-white/20 dark:bg-[#121212] dark:text-white"
                />
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="p-subtitle" className="block text-xs font-semibold text-neutral-700 dark:text-neutral-200">
                  Short Subtitle
                </label>
                <input
                  id="p-subtitle"
                  type="text"
                  value={form.subtitle}
                  onChange={(e) => setForm({ ...form, subtitle: e.target.value })}
                  placeholder="Full-grain leather · Slim 6-card layout"
                  className="mt-1.5 w-full rounded-lg border border-black/15 bg-white px-3.5 py-2 text-sm text-[#111827] focus:border-[#29B6F6] focus:outline-none dark:border-white/20 dark:bg-[#121212] dark:text-white"
                />
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="p-desc" className="block text-xs font-semibold text-neutral-700 dark:text-neutral-200">
                  Description
                </label>
                <textarea
                  id="p-desc"
                  rows={3}
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  placeholder="Write product details, material, and warranty info..."
                  className="mt-1.5 w-full rounded-lg border border-black/15 bg-white px-3.5 py-2 text-sm text-[#111827] focus:border-[#29B6F6] focus:outline-none dark:border-white/20 dark:bg-[#121212] dark:text-white"
                />
              </div>

              {/* Category-Aware Size Picker (Shoes / Chappal & Fashion & Dress only — NEVER Electronics) */}
              {getCategorySizeGroup(form.category) && (
                <div className="sm:col-span-2 rounded-xl bg-sky-50/70 p-4 ring-1 ring-sky-200 dark:bg-[#0B1B24] dark:ring-[#29B6F6]/30">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-xs font-bold text-[#111827] dark:text-white">
                      {form.category === 'Shoes'
                        ? 'Available Shoe / Chappal Sizes'
                        : 'Available Dress / Clothing Sizes'}
                    </label>
                    <div className="flex items-center gap-2 text-[11px] font-semibold">
                      <button
                        type="button"
                        onClick={() =>
                          setForm((prev) => ({
                            ...prev,
                            sizes: getSizePresetsForCategory(prev.category),
                          }))
                        }
                        className="cursor-pointer text-[#0284C7] hover:underline dark:text-[#29B6F6]"
                      >
                        Select all
                      </button>
                      <span className="text-neutral-400">·</span>
                      <button
                        type="button"
                        onClick={() => setForm((prev) => ({ ...prev, sizes: [] }))}
                        className="cursor-pointer text-neutral-600 hover:underline dark:text-neutral-400"
                      >
                        Clear
                      </button>
                    </div>
                  </div>
                  <p className="mt-1 text-[11px] text-neutral-600 dark:text-neutral-400">
                    Tap the sizes available for customers to choose before ordering.
                  </p>

                  <div className="mt-2.5 flex flex-wrap gap-2">
                    {getSizePresetsForCategory(form.category).map((size) => {
                      const active = form.sizes.some((s) => s.toUpperCase() === size.toUpperCase());
                      return (
                        <button
                          key={size}
                          type="button"
                          onClick={() => toggleFormSize(size)}
                          className={`min-h-[36px] min-w-[46px] cursor-pointer rounded-lg px-3 py-1.5 text-xs font-bold transition-colors ${
                            active
                              ? 'bg-[#0284C7] text-white ring-2 ring-[#0284C7] dark:bg-[#29B6F6] dark:text-black dark:ring-[#29B6F6]'
                              : 'bg-white text-neutral-700 ring-1 ring-black/15 hover:bg-neutral-100 dark:bg-[#121212] dark:text-neutral-300 dark:ring-white/15 dark:hover:bg-[#1E1E1E]'
                          }`}
                        >
                          {size}
                        </button>
                      );
                    })}
                    {form.sizes
                      .filter(
                        (s) =>
                          !getSizePresetsForCategory(form.category).some(
                            (preset) => preset.toUpperCase() === s.toUpperCase()
                          )
                      )
                      .map((custom) => (
                        <button
                          key={custom}
                          type="button"
                          onClick={() => toggleFormSize(custom)}
                          className="min-h-[36px] cursor-pointer rounded-lg bg-[#0284C7] px-3 py-1.5 text-xs font-bold text-white ring-2 ring-[#0284C7] dark:bg-[#29B6F6] dark:text-black dark:ring-[#29B6F6]"
                          title="Tap to remove custom size"
                        >
                          {custom} ×
                        </button>
                      ))}
                  </div>

                  <div className="mt-3 flex gap-2">
                    <input
                      type="text"
                      value={customSizeDraft}
                      onChange={(e) => setCustomSizeDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddCustomSize();
                        }
                      }}
                      placeholder={
                        form.category === 'Shoes'
                          ? 'Add custom size (e.g. IND 7, EUR 42)'
                          : 'Add custom size (e.g. 32, 34, 4XL)'
                      }
                      className="flex-1 rounded-lg border border-black/15 bg-white px-3 py-1.5 text-xs text-[#111827] focus:border-[#29B6F6] focus:outline-none dark:border-white/20 dark:bg-[#121212] dark:text-white"
                    />
                    <button
                      type="button"
                      onClick={handleAddCustomSize}
                      className="cursor-pointer whitespace-nowrap rounded-lg bg-[#1B9E00] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#158000]"
                    >
                      Add Size
                    </button>
                  </div>
                </div>
              )}

              <div className="sm:col-span-2 rounded-xl border border-sky-200 bg-sky-50/50 p-3.5 dark:border-sky-500/25 dark:bg-sky-500/5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <label htmlFor="p-color-draft" className="block text-xs font-bold text-[#111827] dark:text-white">
                      Multiple Colors &amp; Photos (Up to 5 Photos per Color)
                    </label>
                    <p className="text-[11px] text-neutral-600 dark:text-neutral-400">
                      Upload up to 5 photos inside each color card below — when customers tap Black they see ONLY Black&apos;s photos, and when they tap Grey they see ONLY Grey&apos;s photos!
                    </p>
                  </div>
                  {(() => {
                    const currentColors = parseColorVariants(form.variantsText).filter(
                      (v) => v.toLowerCase() !== 'standard'
                    );
                    if (form.images.length === 0 || currentColors.length === 0) return null;
                    return (
                      <button
                        type="button"
                        onClick={() => {
                          const autoSingle: Record<string, number> = {};
                          const autoMulti: Record<string, number[]> = {};
                          currentColors.forEach((c, idx) => {
                            if (idx < form.images.length) {
                              autoSingle[c] = idx;
                              autoMulti[c] = [idx];
                            }
                          });
                          setForm((prev) => ({
                            ...prev,
                            variantImageIndex: autoSingle,
                            variantImageIndices: autoMulti,
                          }));
                        }}
                        className="cursor-pointer rounded-lg bg-[#0284C7] px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-[#0369A1] dark:bg-[#29B6F6] dark:text-black"
                      >
                        Auto-Match 1→1
                      </button>
                    );
                  })()}
                </div>

                {/* Add custom color input */}
                <div className="mt-2.5 flex gap-2">
                  <input
                    id="p-color-draft"
                    type="text"
                    maxLength={40}
                    value={colorDraft}
                    onChange={(e) => setColorDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddColor(colorDraft);
                      }
                    }}
                    placeholder="Type color name (e.g. Black, Red, Navy Blue)"
                    className="flex-1 rounded-lg border border-black/15 bg-white px-3 py-2 text-xs text-[#111827] focus:border-[#29B6F6] focus:outline-none dark:border-white/20 dark:bg-[#121212] dark:text-white"
                  />
                  <button
                    type="button"
                    onClick={() => handleAddColor(colorDraft)}
                    className="inline-flex cursor-pointer items-center gap-1 whitespace-nowrap rounded-lg bg-[#1B9E00] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#158000]"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Add Color</span>
                  </button>
                </div>

                {/* Quick 1-tap color presets */}
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {['Black', 'White', 'Red', 'Blue', 'Green', 'Yellow', 'Pink', 'Grey', 'Navy', 'Brown', 'Purple', 'Orange', 'Gold', 'Maroon'].map((preset) => {
                    const hex = getColorHex(preset);
                    const alreadyAdded = parseColorVariants(form.variantsText).some(
                      (c) => c.toLowerCase() === preset.toLowerCase()
                    );
                    return (
                      <button
                        key={preset}
                        type="button"
                        onClick={() =>
                          alreadyAdded ? handleRemoveColor(preset) : handleAddColor(preset)
                        }
                        className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold transition-all ${
                          alreadyAdded
                            ? 'bg-[#0284C7] text-white ring-1 ring-[#0284C7] dark:bg-[#29B6F6] dark:text-black'
                            : 'bg-white text-neutral-700 ring-1 ring-black/15 hover:bg-neutral-100 dark:bg-[#121212] dark:text-neutral-200 dark:ring-white/15'
                        }`}
                      >
                        {hex && (
                          <span
                            className={`h-2.5 w-2.5 rounded-full ${
                              isLightSwatchHex(hex) ? 'ring-1 ring-slate-300' : ''
                            }`}
                            style={{ backgroundColor: hex }}
                            aria-hidden="true"
                          />
                        )}
                        <span>{preset}</span>
                      </button>
                    );
                  })}
                </div>

                {/* Active Color Cards with Direct Photo Upload */}
                {(() => {
                  const activeColors = parseColorVariants(form.variantsText).filter(
                    (v) => v.toLowerCase() !== 'standard'
                  );
                  if (activeColors.length === 0) {
                    return (
                      <p className="mt-2.5 text-[11px] text-neutral-500 dark:text-neutral-400">
                        Optional: Leave empty for a single standard option, or tap/add multiple colors above.
                      </p>
                    );
                  }
                  const activePreview =
                    activeColors.find((c) => c === previewColor) || activeColors[0];
                  const previewIndices =
                    (form.variantImageIndices[activePreview] || []).filter(
                      (i) => i >= 0 && i < form.images.length
                    );
                  const effectivePreviewIndices =
                    previewIndices.length > 0
                      ? previewIndices
                      : typeof form.variantImageIndex[activePreview] === 'number' &&
                          form.images[form.variantImageIndex[activePreview]]
                        ? [form.variantImageIndex[activePreview]]
                        : [];

                  return (
                    <>
                      <div className="mt-3 space-y-2.5">
                        {activeColors.map((colorName) => {
                          const swatchHex = getColorHex(colorName);
                          const mappedIndices = (
                            form.variantImageIndices[colorName] ||
                            (typeof form.variantImageIndex[colorName] === 'number'
                              ? [form.variantImageIndex[colorName]]
                              : [])
                          )
                            .filter((i) => i >= 0 && i < form.images.length)
                            .slice(0, MAX_PHOTOS_PER_COLOR);
                          const primarySrc =
                            mappedIndices.length > 0 ? form.images[mappedIndices[0]] : undefined;
                          const isUploadingThis = uploadingColorKey === colorName;
                          const isFull = mappedIndices.length >= MAX_PHOTOS_PER_COLOR;
                          const remainingColorSlots = MAX_PHOTOS_PER_COLOR - mappedIndices.length;
                          const countBadgeClass = isFull
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300'
                            : mappedIndices.length > 0
                              ? 'bg-sky-100 text-[#0284C7] dark:bg-sky-500/20 dark:text-[#7DD3FC]'
                              : 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300';
                          return (
                            <div
                              key={colorName}
                              className="space-y-2.5 rounded-xl bg-white p-3 ring-1 ring-black/10 dark:bg-[#121212] dark:ring-white/12"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex items-center gap-2">
                                  {primarySrc ? (
                                    <img
                                      src={primarySrc}
                                      alt={colorName}
                                      referrerPolicy="no-referrer"
                                      className="h-9 w-9 shrink-0 rounded-md object-cover ring-1 ring-black/10 dark:ring-white/20"
                                    />
                                  ) : swatchHex ? (
                                    <span
                                      className={`h-6 w-6 shrink-0 rounded-full ${
                                        isLightSwatchHex(swatchHex)
                                          ? 'ring-1 ring-slate-300 dark:ring-white/40'
                                          : ''
                                      }`}
                                      style={{ backgroundColor: swatchHex }}
                                      aria-hidden="true"
                                    />
                                  ) : null}
                                  <div>
                                    <div className="flex items-center gap-1.5">
                                      <p className="text-xs font-bold text-[#111827] dark:text-white">
                                        {colorName}
                                      </p>
                                      <span
                                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold tabular-nums ${countBadgeClass}`}
                                      >
                                        {mappedIndices.length} / {MAX_PHOTOS_PER_COLOR} photos
                                      </span>
                                    </div>
                                    <p className="text-[10px] text-neutral-500 dark:text-neutral-400">
                                      {isFull
                                        ? 'All 5 photo slots filled for this color'
                                        : mappedIndices.length > 0
                                          ? `Upload ${remainingColorSlots} more photo${remainingColorSlots === 1 ? '' : 's'} for ${colorName}`
                                          : `Upload up to ${MAX_PHOTOS_PER_COLOR} photos for ${colorName}`}
                                    </p>
                                  </div>
                                </div>

                                <div className="flex items-center gap-1.5">
                                  <label
                                    className={`inline-flex min-h-[30px] items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-bold ${
                                      isFull || isUploadingThis || form.images.length >= MAX_PRODUCT_IMAGES
                                        ? 'cursor-not-allowed bg-neutral-100 text-neutral-400 dark:bg-[#1E1E1E] dark:text-neutral-500'
                                        : 'cursor-pointer bg-sky-100 text-[#0284C7] hover:bg-sky-200 dark:bg-sky-500/20 dark:text-[#7DD3FC]'
                                    }`}
                                  >
                                    <ImagePlus className="h-3 w-3" aria-hidden="true" />
                                    <span>
                                      {isUploadingThis
                                        ? 'Uploading...'
                                        : isFull
                                          ? '5/5 Full'
                                          : `Upload ${colorName}`}
                                    </span>
                                    <input
                                      type="file"
                                      multiple
                                      accept="image/jpeg,image/png,image/webp"
                                      disabled={isFull || isUploadingThis || form.images.length >= MAX_PRODUCT_IMAGES}
                                      onChange={(e) => handleUploadColorPhoto(colorName, e)}
                                      className="sr-only"
                                    />
                                  </label>
                                  <button
                                    type="button"
                                    onClick={() => handleRemoveColor(colorName)}
                                    aria-label={`Remove ${colorName} color`}
                                    className="cursor-pointer rounded p-1 text-neutral-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-500/15"
                                  >
                                    <X className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              </div>

                              {/* 5 Dedicated Photo Slots for this Color */}
                              <div className="grid grid-cols-5 gap-2">
                                {Array.from({ length: MAX_PHOTOS_PER_COLOR }).map((_, slotIdx) => {
                                  const imgIdx = mappedIndices[slotIdx];
                                  const hasImg = typeof imgIdx === 'number' && Boolean(form.images[imgIdx]);
                                  if (hasImg) {
                                    return (
                                      <div
                                        key={`${colorName}-slot-${slotIdx}`}
                                        className="relative aspect-square overflow-hidden rounded-lg bg-neutral-100 ring-1 ring-sky-300 dark:bg-[#1E1E1E] dark:ring-sky-500/40"
                                      >
                                        <img
                                          src={form.images[imgIdx]}
                                          alt={`${colorName} photo ${slotIdx + 1}`}
                                          referrerPolicy="no-referrer"
                                          className="h-full w-full object-cover"
                                        />
                                        <span className="absolute top-1 left-1 rounded bg-black/70 px-1 text-[9px] font-bold text-white tabular-nums">
                                          {slotIdx + 1}
                                        </span>
                                        <button
                                          type="button"
                                          onClick={() => handleToggleColorImageIndex(colorName, imgIdx)}
                                          title={`Remove this photo from ${colorName}`}
                                          aria-label={`Remove photo ${slotIdx + 1} from ${colorName}`}
                                          className="absolute top-1 right-1 flex h-5 w-5 cursor-pointer items-center justify-center rounded-full bg-red-600/95 text-white shadow hover:bg-red-700"
                                        >
                                          <X className="h-3 w-3" />
                                        </button>
                                      </div>
                                    );
                                  }
                                  return (
                                    <label
                                      key={`${colorName}-slot-empty-${slotIdx}`}
                                      title={`Upload photo ${slotIdx + 1} for ${colorName}`}
                                      className={`flex aspect-square flex-col items-center justify-center gap-0.5 rounded-lg border border-dashed text-[10px] font-semibold transition-colors ${
                                        isUploadingThis || form.images.length >= MAX_PRODUCT_IMAGES
                                          ? 'cursor-not-allowed border-neutral-200 bg-neutral-50 text-neutral-300 dark:border-white/10 dark:bg-[#1A1A1A] dark:text-neutral-600'
                                          : 'cursor-pointer border-sky-300/80 bg-sky-50/40 text-sky-600 hover:bg-sky-50 dark:border-sky-500/30 dark:bg-sky-500/5 dark:text-[#7DD3FC]'
                                      }`}
                                    >
                                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                                      <span className="tabular-nums">{slotIdx + 1}</span>
                                      <input
                                        type="file"
                                        multiple
                                        accept="image/jpeg,image/png,image/webp"
                                        disabled={isUploadingThis || form.images.length >= MAX_PRODUCT_IMAGES}
                                        onChange={(e) => handleUploadColorPhoto(colorName, e)}
                                        className="sr-only"
                                      />
                                    </label>
                                  );
                                })}
                              </div>

                              {/* Optional: link/unlink from already-uploaded gallery photos */}
                              {form.images.length > 0 && (
                                <div className="border-t border-black/5 pt-2 dark:border-white/10">
                                  <p className="mb-1.5 text-[10px] font-semibold text-neutral-500 dark:text-neutral-400">
                                    Or tap to link/unlink from gallery ({colorName}):
                                  </p>
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    {form.images.map((imgSrc, imgIdx) => {
                                      const selected = mappedIndices.includes(imgIdx);
                                      return (
                                        <button
                                          key={`${colorName}-pick-${imgIdx}`}
                                          type="button"
                                          title={
                                            selected
                                              ? `Remove Photo ${imgIdx + 1} from ${colorName}`
                                              : `Add Photo ${imgIdx + 1} to ${colorName}`
                                          }
                                          onClick={() => handleToggleColorImageIndex(colorName, imgIdx)}
                                          className={`relative h-8 w-8 cursor-pointer overflow-hidden rounded transition-all ${
                                            selected
                                              ? 'ring-2 ring-[#0284C7] dark:ring-[#29B6F6]'
                                              : 'opacity-45 ring-1 ring-black/10 hover:opacity-100'
                                          }`}
                                        >
                                          <img
                                            src={imgSrc}
                                            alt={`Photo ${imgIdx + 1}`}
                                            referrerPolicy="no-referrer"
                                            className="h-full w-full object-cover"
                                          />
                                          <span className="absolute right-0 bottom-0 rounded-tl bg-black/70 px-0.5 text-[8px] font-bold leading-tight text-white tabular-nums">
                                            {imgIdx + 1}
                                          </span>
                                        </button>
                                      );
                                    })}
                                  </div>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>

                      {/* Live Customer Preview */}
                      <div className="mt-3 rounded-lg bg-white p-2.5 ring-1 ring-emerald-200 dark:bg-[#121212] dark:ring-emerald-500/30">
                        <p className="text-[10px] font-bold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">
                          Live Customer Preview · Only {activePreview} ({effectivePreviewIndices.length}{' '}
                          {effectivePreviewIndices.length === 1 ? 'photo' : 'photos'})
                        </p>
                        <div className="mt-1.5 flex items-center gap-2 overflow-x-auto pb-1">
                          {effectivePreviewIndices.length > 0 ? (
                            effectivePreviewIndices.map((idx) => (
                              <img
                                key={`prev-img-${activePreview}-${idx}`}
                                src={form.images[idx]}
                                alt={`${activePreview} ${idx + 1}`}
                                referrerPolicy="no-referrer"
                                className="h-14 w-14 shrink-0 rounded-lg object-cover ring-1 ring-black/10 dark:ring-white/20"
                              />
                            ))
                          ) : form.images[0] ? (
                            <img
                              src={form.images[0]}
                              alt={activePreview}
                              referrerPolicy="no-referrer"
                              className="h-14 w-14 shrink-0 rounded-lg object-cover opacity-60 ring-1 ring-black/10"
                            />
                          ) : (
                            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-lg bg-neutral-100 text-[10px] font-semibold text-neutral-400 dark:bg-[#1E1E1E]">
                              Photo
                            </div>
                          )}
                        </div>
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {activeColors.map((c) => {
                            const hex = getColorHex(c);
                            const active = c === activePreview;
                            const count = (form.variantImageIndices[c] || []).length;
                            return (
                              <button
                                key={`prev-${c}`}
                                type="button"
                                onClick={() => setPreviewColor(c)}
                                className={`inline-flex cursor-pointer items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                                  active
                                    ? 'bg-sky-50 text-[#0284C7] ring-1 ring-[#0284C7] dark:bg-sky-500/20 dark:text-[#29B6F6] dark:ring-[#29B6F6]'
                                    : 'bg-neutral-100 text-neutral-700 dark:bg-[#1E1E1E] dark:text-neutral-300'
                                }`}
                              >
                                {hex && (
                                  <span
                                    className={`h-2.5 w-2.5 rounded-full ${
                                      isLightSwatchHex(hex) ? 'ring-1 ring-slate-300' : ''
                                    }`}
                                    style={{ backgroundColor: hex }}
                                  />
                                )}
                                <span>
                                  {c}
                                  {count > 0 ? ` (${count})` : ''}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </>
                  );
                })()}
              </div>

              <div>
                <label htmlFor="p-stock" className="block text-xs font-semibold text-neutral-700 dark:text-neutral-200">
                  Availability
                </label>
                <select
                  id="p-stock"
                  value={form.availability}
                  onChange={(e) =>
                    setForm({ ...form, availability: e.target.value as 'In Stock' | 'Limited Run' })
                  }
                  className="mt-1.5 w-full rounded-lg border border-black/15 bg-white px-3 py-2 text-sm text-[#111827] focus:border-[#29B6F6] focus:outline-none dark:border-white/20 dark:bg-[#121212] dark:text-white"
                >
                  <option value="In Stock">In Stock</option>
                  <option value="Limited Run">Limited Run</option>
                </select>
              </div>

              <div>
                <label htmlFor="p-qty" className="block text-xs font-semibold text-neutral-700 dark:text-neutral-200">
                  Stock Quantity <span className="font-normal text-neutral-500">(optional, 0 = Out of Stock)</span>
                </label>
                <input
                  id="p-qty"
                  type="number"
                  min={0}
                  max={1000000}
                  value={form.stockQuantity}
                  onChange={(e) => setForm({ ...form, stockQuantity: e.target.value })}
                  placeholder="Leave blank for unlimited"
                  className="mt-1.5 w-full rounded-lg border border-black/15 bg-white px-3.5 py-2 text-sm text-[#111827] focus:border-[#29B6F6] focus:outline-none dark:border-white/20 dark:bg-[#121212] dark:text-white"
                />
              </div>

              <div className="sm:col-span-2 space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-neutral-700 dark:text-neutral-200">
                    Target Region (Where this product shows) <span className="text-red-500">*</span>
                  </label>
                  <div className="mt-1.5 grid grid-cols-1 gap-2 sm:grid-cols-3">
                    {(
                      [
                        {
                          value: 'india',
                          label: 'India Only',
                          desc: 'Shows only in India · 7d delivery',
                          activeClass:
                            'border-amber-500 bg-amber-50 text-amber-900 ring-1 ring-amber-500 dark:bg-amber-500/15 dark:text-amber-200',
                        },
                        {
                          value: 'international',
                          label: 'International Only',
                          desc: 'Except India · Prepaid only · 29d',
                          activeClass:
                            'border-sky-500 bg-sky-50 text-sky-900 ring-1 ring-sky-500 dark:bg-sky-500/15 dark:text-sky-200',
                        },
                        {
                          value: 'both',
                          label: 'Both (All Countries)',
                          desc: 'India (7d) + Worldwide (29d)',
                          activeClass:
                            'border-emerald-500 bg-emerald-50 text-emerald-900 ring-1 ring-emerald-500 dark:bg-emerald-500/15 dark:text-emerald-200',
                        },
                      ] as const
                    ).map((opt) => {
                      const active = form.targetMarket === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() =>
                            setForm((prev) => ({
                              ...prev,
                              targetMarket: opt.value,
                              codAvailable:
                                opt.value === 'international' ? false : prev.codAvailable,
                            }))
                          }
                          className={`cursor-pointer rounded-xl border px-3 py-2.5 text-left transition-colors ${
                            active
                              ? opt.activeClass
                              : 'border-black/15 bg-white text-neutral-700 hover:bg-neutral-50 dark:border-white/15 dark:bg-[#121212] dark:text-neutral-300 dark:hover:bg-[#1C1C1C]'
                          }`}
                        >
                          <span className="block text-xs font-bold">{opt.label}</span>
                          <span className="mt-0.5 block text-[11px] opacity-80">{opt.desc}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Per-Product Cash on Delivery (COD) Availability Toggle */}
                {form.targetMarket !== 'international' ? (
                  <div className="rounded-xl border border-black/10 bg-neutral-50/70 p-3 dark:border-white/12 dark:bg-[#181818]">
                    <p className="text-xs font-semibold text-neutral-800 dark:text-neutral-100">
                      Cash on Delivery (India)
                    </p>
                    <p className="mt-0.5 text-[11px] text-neutral-500 dark:text-neutral-400">
                      Choose whether Indian customers can order this product with Cash on Delivery.
                    </p>
                    <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <button
                        type="button"
                        onClick={() => setForm((prev) => ({ ...prev, codAvailable: true }))}
                        className={`cursor-pointer rounded-lg border px-3 py-2 text-left text-xs font-bold transition-colors ${
                          form.codAvailable
                            ? 'border-emerald-500 bg-emerald-50 text-emerald-900 ring-1 ring-emerald-500 dark:bg-emerald-500/15 dark:text-emerald-200'
                            : 'border-black/15 bg-white text-neutral-600 hover:bg-neutral-100 dark:border-white/15 dark:bg-[#121212] dark:text-neutral-300'
                        }`}
                      >
                        COD Available (India)
                      </button>
                      <button
                        type="button"
                        onClick={() => setForm((prev) => ({ ...prev, codAvailable: false }))}
                        className={`cursor-pointer rounded-lg border px-3 py-2 text-left text-xs font-bold transition-colors ${
                          !form.codAvailable
                            ? 'border-red-500 bg-red-50 text-red-900 ring-1 ring-red-500 dark:bg-red-500/15 dark:text-red-200'
                            : 'border-black/15 bg-white text-neutral-600 hover:bg-neutral-100 dark:border-white/15 dark:bg-[#121212] dark:text-neutral-300'
                        }`}
                      >
                        COD Not Available (Prepaid Only)
                      </button>
                    </div>
                  </div>
                ) : (
                  <p className="rounded-lg bg-sky-50 px-3 py-2 text-[11px] font-medium text-sky-900 ring-1 ring-sky-200 dark:bg-sky-500/10 dark:text-sky-200 dark:ring-sky-500/25">
                    International-only products are always Prepaid Online (No Cash on Delivery).
                  </p>
                )}
              </div>

              <div className="sm:col-span-2">
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-semibold text-neutral-700 dark:text-neutral-200">
                    All Product Photos (up to {MAX_PRODUCT_IMAGES})
                  </label>
                  <span className="text-xs text-neutral-600 tabular-nums dark:text-neutral-400">
                    {form.images.length} / {MAX_PRODUCT_IMAGES} added
                  </span>
                </div>

                <div className="mt-1.5 flex flex-wrap items-center gap-2.5">
                  <label
                    className={`inline-flex min-h-[40px] items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold ${
                      form.images.length >= MAX_PRODUCT_IMAGES
                        ? 'cursor-not-allowed bg-neutral-100 text-neutral-400 dark:bg-[#1E1E1E] dark:text-neutral-500'
                        : 'cursor-pointer bg-neutral-100 text-[#111827] hover:bg-neutral-200 dark:bg-[#1E1E1E] dark:text-neutral-100 dark:hover:bg-[#262626]'
                    }`}
                  >
                    <ImagePlus className="h-4 w-4" aria-hidden="true" />
                    <span>
                      {uploadingImage ? 'Cleaning & Enhancing HD...' : 'Upload Photos (JPG/PNG/WebP · up to 10 MB)'}
                    </span>
                    <input
                      type="file"
                      multiple
                      disabled={form.images.length >= MAX_PRODUCT_IMAGES || uploadingImage || cleaningExisting}
                      accept="image/jpeg,image/png,image/webp"
                      onChange={handleImageFileChange}
                      className="sr-only"
                    />
                  </label>
                  {form.images.length > 0 && (
                    <button
                      type="button"
                      disabled={cleaningExisting || uploadingImage}
                      onClick={handleCleanExistingPhotos}
                      className="inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-lg bg-sky-50 px-3.5 py-2 text-xs font-semibold text-sky-800 ring-1 ring-sky-200 transition-colors hover:bg-sky-100 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-sky-500/15 dark:text-sky-200 dark:ring-sky-500/30 dark:hover:bg-sky-500/25"
                    >
                      <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{cleaningExisting ? 'Cleaning & HD...' : 'Clean Serial & HD'}</span>
                    </button>
                  )}
                </div>

                <label className="mt-2 inline-flex cursor-pointer items-center gap-2 text-[11px] font-medium text-neutral-700 dark:text-neutral-300">
                  <input
                    type="checkbox"
                    checked={autoCleanHd}
                    onChange={(e) => setAutoCleanHd(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-black/25 accent-[#1B9E00]"
                  />
                  <span>Auto-remove bottom-left serial no. &amp; HD enhance on upload</span>
                </label>

                <div className="mt-2 flex gap-2">
                  <input
                    type="url"
                    value={imageUrlDraft}
                    onChange={(e) => setImageUrlDraft(e.target.value)}
                    placeholder="Optional: paste https:// image link (skip if uploaded)"
                    className="flex-1 rounded-lg border border-black/15 bg-white px-3.5 py-2 text-xs text-[#111827] focus:border-[#29B6F6] focus:outline-none dark:border-white/20 dark:bg-[#121212] dark:text-white"
                  />
                  <button
                    type="button"
                    onClick={handleAddImageUrl}
                    disabled={form.images.length >= MAX_PRODUCT_IMAGES}
                    className="cursor-pointer whitespace-nowrap rounded-lg bg-[#1B9E00] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#158000] hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    Add URL
                  </button>
                </div>
                <p className="mt-1 text-[11px] text-neutral-500 dark:text-neutral-400">
                  Uploaded photos auto-compress to crisp WebP to save free Firebase quota. For even faster loading, you can paste free <span className="font-semibold">https://</span> links (ImgBB, PostImages, or Cloudinary).
                </p>

                {form.images.length > 0 && (
                  <div className="mt-3 grid grid-cols-3 gap-2.5 sm:grid-cols-5">
                    {form.images.map((src, idx) => (
                      <div
                        key={`${src}-${idx}`}
                        className="group relative overflow-hidden rounded-lg bg-neutral-100 ring-1 ring-black/10 dark:bg-[#1E1E1E] dark:ring-white/12"
                      >
                        <img
                          src={src}
                          alt={`Product photo ${idx + 1}`}
                          referrerPolicy="no-referrer"
                          className="aspect-[4/3] w-full object-cover"
                        />
                        <div className="flex items-center justify-between bg-white px-1.5 py-1 text-[10px] dark:bg-[#121212]">
                          {idx === 0 ? (
                            <span className="font-semibold text-[#0284C7] dark:text-[#29B6F6]">Main</span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleMakePrimary(idx)}
                              className="cursor-pointer font-medium text-neutral-600 hover:text-[#0284C7] dark:text-neutral-400 dark:hover:text-[#7DD3FC]"
                            >
                              Set main
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleRemoveImage(idx)}
                            className="cursor-pointer text-neutral-500 hover:text-red-500 dark:hover:text-red-400"
                            aria-label={`Remove photo ${idx + 1}`}
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Product Video Upload or YouTube / Google Drive / MP4 Link */}
              <div className="sm:col-span-2 rounded-xl border border-black/10 bg-neutral-50/70 p-3.5 dark:border-white/12 dark:bg-[#181818]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-neutral-800 dark:text-neutral-100">
                      Product Video (Optional)
                    </p>
                    <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                      Upload a short clip (under 500 KB) or paste a YouTube, Shorts, Google Drive, or MP4 link — visible to all customers.
                    </p>
                  </div>
                  <label className="inline-flex min-h-[34px] cursor-pointer items-center gap-1.5 rounded-lg bg-[#E51926] px-3 py-1.5 text-xs font-bold text-white transition-colors hover:bg-[#C91420]">
                    <Video className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{uploadingVideo ? 'Loading...' : 'Upload Video'}</span>
                    <input
                      type="file"
                      accept="video/mp4,video/webm,video/ogg"
                      onChange={handleVideoFileChange}
                      disabled={uploadingVideo}
                      className="sr-only"
                    />
                  </label>
                </div>

                <div className="mt-2.5 flex items-center gap-2">
                  <input
                    type="url"
                    value={form.videoUrl.startsWith('data:video/') ? '' : form.videoUrl}
                    onChange={(e) => {
                      setVideoPreviewError(false);
                      setForm({ ...form, videoUrl: e.target.value });
                    }}
                    placeholder={
                      form.videoUrl.startsWith('data:video/')
                        ? 'Uploaded video clip attached'
                        : 'Or paste YouTube / Google Drive / https://...mp4 link'
                    }
                    className="flex-1 rounded-lg border border-black/15 bg-white px-3 py-2 text-xs text-[#111827] focus:border-[#29B6F6] focus:outline-none dark:border-white/20 dark:bg-[#121212] dark:text-white"
                  />
                  {form.videoUrl && (
                    <button
                      type="button"
                      onClick={() => {
                        setVideoPreviewError(false);
                        setForm({ ...form, videoUrl: '' });
                      }}
                      className="inline-flex min-h-[34px] cursor-pointer items-center gap-1 rounded-lg bg-red-100 px-2.5 py-1 text-xs font-semibold text-red-700 hover:bg-red-200 dark:bg-red-500/20 dark:text-red-300"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Remove</span>
                    </button>
                  )}
                </div>

                {form.videoUrl && isSafeVideoUrl(form.videoUrl) && (() => {
                  const normalizedUrl = normalizeDirectVideoUrl(form.videoUrl);
                  const yt = getYouTubeEmbedUrl(normalizedUrl);
                  const gd = getGoogleDriveVideoEmbedUrl(normalizedUrl);
                  return (
                    <div className="mt-3 overflow-hidden rounded-lg bg-black ring-1 ring-black/15 dark:ring-white/15">
                      {yt ? (
                        <iframe
                          key={yt}
                          src={yt}
                          title="Product video preview"
                          className="aspect-video w-full"
                          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                          allowFullScreen
                        />
                      ) : gd ? (
                        <iframe
                          key={gd}
                          src={gd}
                          title="Product video preview"
                          className="aspect-video w-full"
                          allow="autoplay; fullscreen"
                          allowFullScreen
                        />
                      ) : videoPreviewError ? (
                        <div className="flex flex-col items-center justify-center gap-2 p-5 text-center text-xs text-neutral-300">
                          <p>
                            This browser could not play the video preview. Use an MP4 (H.264) clip or a YouTube / Google Drive link for best compatibility.
                          </p>
                          {!normalizedUrl.startsWith('data:') && (
                            <a
                              href={normalizedUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="rounded-lg bg-white/15 px-3 py-1.5 text-xs font-bold text-white hover:bg-white/25"
                            >
                              Open Video Link
                            </a>
                          )}
                        </div>
                      ) : (
                        <video
                          key={normalizedUrl}
                          src={normalizedUrl}
                          poster={form.images[0] || undefined}
                          controls
                          playsInline
                          preload="auto"
                          onError={() => setVideoPreviewError(true)}
                          className="max-h-52 w-full object-contain"
                        />
                      )}
                    </div>
                  );
                })()}
              </div>

              {form.category === 'Gift' && (
                <label className="sm:col-span-2 flex cursor-pointer items-center gap-2 text-xs font-medium text-neutral-700 dark:text-neutral-200">
                  <input
                    type="checkbox"
                    checked={form.isDigital}
                    onChange={(e) => setForm({ ...form, isDigital: e.target.checked })}
                    className="h-4 w-4 rounded border-black/20 accent-[#29B6F6] dark:border-white/20"
                  />
                  <span>Digital gift card / email voucher (no shipping address required)</span>
                </label>
              )}
            </div>

            <div className="mt-6 flex items-center justify-end gap-3 border-t border-black/10 pt-4 dark:border-white/12">
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="min-h-[40px] cursor-pointer rounded-lg px-4 py-2 text-xs font-semibold text-neutral-600 hover:bg-neutral-100 dark:text-neutral-400 dark:hover:bg-[#262626]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingProduct || uploadingImage || uploadingVideo}
                className="min-h-[40px] cursor-pointer rounded-lg bg-[#1B9E00] px-5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#158000] hover:text-white disabled:opacity-60"
              >
                {savingProduct ? 'Saving...' : form.id ? 'Save Changes' : 'Add Product'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Email Customer Order Update Modal */}
      {emailOrder && settings && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-[2px] dark:bg-black/80"
          role="dialog"
          aria-modal="true"
          aria-label={`Email update for order ${emailOrder.orderNumber}`}
          onClick={() => setEmailOrder(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl ring-1 ring-black/10 sm:p-7 dark:bg-[#121212] dark:ring-white/12"
          >
            <div className="flex items-center justify-between border-b border-black/10 pb-3.5 dark:border-white/12">
              <div>
                <h2 className="font-display text-lg font-bold text-[#111827] dark:text-white">
                  Email Order Update
                </h2>
                <p className="mt-0.5 text-xs text-neutral-600 dark:text-neutral-400">
                  To: <strong>{emailOrder.customer.fullName}</strong> ({emailOrder.customer.email})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEmailOrder(null)}
                className="cursor-pointer rounded-lg p-1.5 text-neutral-500 hover:bg-neutral-100 dark:text-neutral-400 dark:hover:bg-[#262626]"
                aria-label="Close email modal"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4">
              <p className="text-[11px] font-semibold text-neutral-600 dark:text-neutral-400">
                Quick status templates
              </p>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {FULFILLMENT_OPTIONS.map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => {
                      const draft = getOrderDraft(emailOrder);
                      const tpl = buildOrderUpdateEmailContent(
                        {
                          ...emailOrder,
                          fulfillmentStatus: st,
                          courierName: draft.courierName.trim() || emailOrder.courierName,
                          trackingNumber: draft.trackingNumber.trim() || emailOrder.trackingNumber,
                          statusNote: draft.statusNote.trim() || emailOrder.statusNote,
                        },
                        settings,
                        st
                      );
                      setEmailSubject(tpl.subject);
                      setEmailBody(tpl.body);
                      setEmailFeedback(null);
                    }}
                    className="cursor-pointer rounded-full bg-neutral-100 px-3 py-1 text-[11px] font-semibold text-neutral-700 hover:bg-[#0284C7] hover:text-white dark:bg-[#1E1E1E] dark:text-neutral-300 dark:hover:bg-[#29B6F6] dark:hover:text-black"
                  >
                    {st}
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-4 space-y-3">
              <div>
                <label htmlFor="mail-subject" className="block text-xs font-semibold text-neutral-700 dark:text-neutral-200">
                  Subject
                </label>
                <input
                  id="mail-subject"
                  type="text"
                  value={emailSubject}
                  onChange={(e) => setEmailSubject(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-black/15 bg-white px-3 py-2 text-xs text-[#111827] focus:border-[#29B6F6] focus:outline-none dark:border-white/20 dark:bg-[#121212] dark:text-white"
                />
              </div>

              <div>
                <label htmlFor="mail-body" className="block text-xs font-semibold text-neutral-700 dark:text-neutral-200">
                  Message
                </label>
                <textarea
                  id="mail-body"
                  rows={8}
                  value={emailBody}
                  onChange={(e) => setEmailBody(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-black/15 bg-white px-3 py-2 font-mono text-xs leading-relaxed text-[#111827] focus:border-[#29B6F6] focus:outline-none dark:border-white/20 dark:bg-[#121212] dark:text-white"
                />
              </div>
            </div>

            {emailFeedback && (
              <p
                role="status"
                className={`mt-3 rounded-lg px-3.5 py-2.5 text-xs font-medium ${
                  emailFeedback.type === 'ok'
                    ? 'bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200 dark:bg-[#072111] dark:text-emerald-200 dark:ring-emerald-500/35'
                    : 'bg-red-50 text-red-700 ring-1 ring-red-200 dark:bg-[#260B0D] dark:text-red-300 dark:ring-red-500/35'
                }`}
              >
                {emailFeedback.text}
              </p>
            )}

            <p className="mt-3 rounded-lg bg-emerald-50 px-3 py-2 text-[11px] leading-relaxed text-emerald-900 ring-1 ring-emerald-200 dark:bg-[#072111] dark:text-emerald-200 dark:ring-emerald-500/35">
              No password or setup needed. Tap <strong>Send via Gmail</strong> to open Gmail pre-filled with this order update, then just tap Send.
            </p>

            {(() => {
              const logEmailSent = (targetOrder: OrderRecord, subjectText: string, sourceLabel: string) => {
                const sentAt = new Date().toISOString();
                const cleanSubject = subjectText.trim() || `Order ${targetOrder.orderNumber} update`;
                const nextOrders = orders.map((o) =>
                  o.orderNumber === targetOrder.orderNumber
                    ? { ...o, lastEmailedAt: sentAt, lastEmailSubject: cleanSubject, updatedAt: sentAt }
                    : o
                );
                setOrders(nextOrders);
                onOrdersUpdated?.(nextOrders);
                if (!authStatus.serverAvailable || token === 'cloud-admin' || isVerifiedAdminEmail(auth.currentUser)) {
                  writeLocalJson(LOCAL_ORDERS_KEY, nextOrders);
                  const updatedTarget = nextOrders.find((o) => o.orderNumber === targetOrder.orderNumber);
                  if (updatedTarget && isVerifiedAdminEmail(auth.currentUser)) {
                    void saveCloudOrder(updatedTarget);
                  }
                } else if (token) {
                  void fetch(
                    `./api/admin/orders/${encodeURIComponent(targetOrder.orderNumber)}/email-log`,
                    {
                      method: 'POST',
                      headers: {
                        'Content-Type': 'application/json',
                        Authorization: `Bearer ${token}`,
                      },
                      body: JSON.stringify({ subject: cleanSubject }),
                    }
                  )
                    .then((res) => (res.ok ? res.json() : null))
                    .then((data: { ok?: boolean; orders?: OrderRecord[] } | null) => {
                      if (data?.ok && data.orders) {
                        setOrders(data.orders);
                        onOrdersUpdated?.(data.orders);
                      }
                    })
                    .catch(() => {
                      // Non-blocking log; user already has Gmail/Email App open
                    });
                }
                setEmailFeedback({
                  type: 'ok',
                  text: `Opened in ${sourceLabel} — just tap Send.`,
                });
              };

              const mailtoUrl = buildCustomerMailtoUrl(emailOrder, emailSubject, emailBody);
              const gmailUrl = buildCustomerGmailComposeUrl(emailOrder, emailSubject, emailBody);

              return (
                <div className="mt-5 flex flex-wrap items-center justify-end gap-2 border-t border-black/10 pt-4 dark:border-white/12">
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(`${emailSubject}\n\n${emailBody}`);
                        setEmailFeedback({ type: 'ok', text: 'Email message copied.' });
                      } catch {
                        setEmailFeedback({ type: 'error', text: 'Could not copy message.' });
                      }
                    }}
                    className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-lg bg-neutral-100 px-3 py-2 text-xs font-semibold text-[#111827] hover:bg-neutral-200 dark:bg-[#1E1E1E] dark:text-neutral-200 dark:hover:bg-[#262626]"
                  >
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Copy</span>
                  </button>

                  {mailtoUrl && (
                    <a
                      href={mailtoUrl}
                      onClick={() => logEmailSent(emailOrder, emailSubject, 'Email App')}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#0284C7] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0369A1]"
                    >
                      <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Open Email App</span>
                    </a>
                  )}

                  {gmailUrl && (
                    <a
                      href={gmailUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => logEmailSent(emailOrder, emailSubject, 'Gmail')}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#1B9E00] px-4 py-2 text-xs font-semibold text-white hover:bg-[#158000]"
                    >
                      <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Send via Gmail</span>
                    </a>
                  )}
                </div>
              );
            })()}
          </div>
        </div>
      )}

      {settings && (
        <InvoiceModal
          order={invoiceOrder}
          settings={settings}
          onClose={() => setInvoiceOrder(null)}
        />
      )}
    </section>
  );
}
