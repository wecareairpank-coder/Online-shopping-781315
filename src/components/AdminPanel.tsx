import { ChangeEvent, FormEvent, useCallback, useEffect, useState } from 'react';
import {
  Check,
  Download,
  ImagePlus,
  Lock,
  LogOut,
  MessageCircle,
  Package,
  Pencil,
  Plus,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import {
  ALL_PAYMENT_METHODS,
  DEFAULT_STORE_SETTINGS,
  formatInr,
  getCountryByCode,
  SEED_PRODUCTS,
} from '../catalog/pricing';
import { hydrateProductImages } from '../catalog/products';
import {
  OrderFulfillmentStatus,
  OrderRecord,
  Product,
  ProductCategory,
  RazorpayMethod,
  ReturnRequestStatus,
  StoreSettings,
} from '../types';
import { buildCustomerWhatsAppUrl, formatFullAddress } from '../utils/orderHelpers';

interface AdminPanelProps {
  onCatalogUpdated: (products: Product[], settings: StoreSettings) => void;
  onOrdersUpdated?: (orders: OrderRecord[]) => void;
}

type AdminTab = 'products' | 'payments' | 'orders';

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
  availability: 'In Stock' | 'Limited Run';
  images: string[];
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
  availability: 'In Stock',
  images: [],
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

async function compressImageToDataUrl(file: File): Promise<string> {
  const rawUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read file.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Could not decode image.'));
    el.src = rawUrl;
  });

  const maxSide = 760;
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
  ctx.drawImage(img, 0, 0, width, height);
  return canvas.toDataURL('image/jpeg', 0.72);
}

export function AdminPanel({ onCatalogUpdated, onOrdersUpdated }: AdminPanelProps) {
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
  const [imageUrlDraft, setImageUrlDraft] = useState('');
  const [uploadingImage, setUploadingImage] = useState(false);
  const [savingProduct, setSavingProduct] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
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
    const savedSettings = {
      ...DEFAULT_STORE_SETTINGS,
      ...readLocalJson<Partial<StoreSettings>>(LOCAL_SETTINGS_KEY, {}),
      codEnabled: false as const,
    };
    const savedOrders = readLocalJson<OrderRecord[]>(LOCAL_ORDERS_KEY, []);
    const hydrated = hydrateProductImages(
      Array.isArray(savedProducts) && savedProducts.length > 0 ? savedProducts : SEED_PRODUCTS
    );
    setProducts(hydrated);
    setSettings(savedSettings);
    setOrders(Array.isArray(savedOrders) ? savedOrders : []);
  }, []);

  const loadOverview = useCallback(
    async (bearer: string) => {
      if (bearer === 'local-mode') {
        loadLocalOverview();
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
      const hydrated = hydrateProductImages(data.products);
      setProducts(hydrated);
      setSettings(data.settings);
      setOrders(data.orders);
      setAuthStatus((prev) => ({
        ...prev,
        razorpayConfigured: data.razorpayConfigured,
        managedByEnv: data.managedByEnv,
      }));
    },
    [loadLocalOverview]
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
    if (token && token !== 'local-mode') {
      try {
        await fetch('./api/admin/logout', {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
        });
      } catch {
        // ignore network error on logout
      }
    }
    setToken(null);
    setFormOpen(false);
    await checkStatus();
  };

  const openNewProductForm = () => {
    setForm(EMPTY_FORM);
    setImageUrlDraft('');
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

    setForm({
      id: product.id,
      name: product.name,
      category: product.category,
      subtitle: product.subtitle,
      description: product.description,
      priceInr: String(product.priceInr),
      mrpInr: product.mrpInr ? String(product.mrpInr) : '',
      variantsText: product.variants.join(', '),
      availability: product.availability,
      images: existingImages.slice(0, 5),
      isDigital: Boolean(product.isDigital),
    });
    setImageUrlDraft('');
    setFormOpen(true);
  };

  const handleImageFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const fileList = Array.from(e.target.files ?? []);
    if (fileList.length === 0 || !token) return;

    const remainingSlots = 5 - form.images.length;
    if (remainingSlots <= 0) {
      setNotice({ type: 'error', text: 'You can upload up to 5 photos per product.' });
      e.target.value = '';
      return;
    }

    const filesToUpload = fileList.slice(0, remainingSlots);
    setUploadingImage(true);
    const uploadedUrls: string[] = [];

    try {
      for (const file of filesToUpload) {
        if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
          setNotice({ type: 'error', text: `${file.name}: Use JPG, PNG, or WebP format.` });
          continue;
        }
        const maxSizeBytes = authStatus.serverAvailable ? 4.5 * 1024 * 1024 : 10 * 1024 * 1024;
        if (file.size > maxSizeBytes) {
          setNotice({
            type: 'error',
            text: `${file.name}: Image must be under ${authStatus.serverAvailable ? '4.5 MB' : '10 MB'}.`,
          });
          continue;
        }

        if (!authStatus.serverAvailable) {
          const dataUrl = await compressImageToDataUrl(file);
          uploadedUrls.push(dataUrl);
          continue;
        }

        const base64 = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.onerror = () => reject(new Error('Could not read file.'));
          reader.readAsDataURL(file);
        });

        const res = await fetch('./api/admin/upload', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            contentType: file.type,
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
          images: [...prev.images, ...uploadedUrls].slice(0, 5),
        }));
        setNotice({
          type: 'ok',
          text: `${uploadedUrls.length} ${uploadedUrls.length === 1 ? 'photo' : 'photos'} uploaded.`,
        });
      }
    } catch {
      setNotice({ type: 'error', text: 'Failed to upload image.' });
    } finally {
      setUploadingImage(false);
      e.target.value = '';
    }
  };

  const handleAddImageUrl = () => {
    const trimmed = imageUrlDraft.trim();
    if (!trimmed) return;
    if (!trimmed.startsWith('https://')) {
      setNotice({ type: 'error', text: 'Image link must start with https://' });
      return;
    }
    if (form.images.length >= 5) {
      setNotice({ type: 'error', text: 'Maximum 5 photos per product.' });
      return;
    }
    if (!form.images.includes(trimmed)) {
      setForm((prev) => ({ ...prev, images: [...prev.images, trimmed] }));
    }
    setImageUrlDraft('');
  };

  const handleRemoveImage = (index: number) => {
    setForm((prev) => ({
      ...prev,
      images: prev.images.filter((_, i) => i !== index),
    }));
  };

  const handleMakePrimary = (index: number) => {
    if (index === 0) return;
    setForm((prev) => {
      const next = [...prev.images];
      const [chosen] = next.splice(index, 1);
      next.unshift(chosen);
      return { ...prev, images: next };
    });
  };

  const handleSaveProduct = async (e: FormEvent) => {
    e.preventDefault();
    if (!token || !settings) return;

    const priceNum = Number(form.priceInr);
    const mrpRaw = form.mrpInr.trim();
    const mrpNum = mrpRaw ? Number(mrpRaw) : undefined;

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

    const variants = form.variantsText
      .split(',')
      .map((v) => v.trim())
      .filter(Boolean);

    // Auto-include any pasted https:// image link even if the user skipped clicking "Add URL"
    const pendingUrl = imageUrlDraft.trim();
    let finalImages = [...form.images];
    if (pendingUrl) {
      if (!pendingUrl.startsWith('https://') && !pendingUrl.startsWith('http://')) {
        setNotice({ type: 'error', text: 'Image URL must start with https://' });
        return;
      }
      if (!finalImages.includes(pendingUrl) && finalImages.length < 5) {
        finalImages.push(pendingUrl);
      }
    }
    finalImages = finalImages.slice(0, 5);

    setSavingProduct(true);
    try {
      const isEdit = Boolean(form.id);
      const payload = {
        name: form.name.trim(),
        category: form.category,
        subtitle: form.subtitle.trim() || `${form.category} collection`,
        description:
          form.description.trim() || `${form.name.trim()} available for prepaid online order via Razorpay.`,
        priceInr: Math.round(priceNum),
        mrpInr: mrpNum !== undefined && mrpNum > priceNum ? Math.round(mrpNum) : undefined,
        variants: variants.length > 0 ? variants : ['Standard'],
        availability: form.availability,
        imageUrl: finalImages[0] || undefined,
        images: finalImages,
        imageAlt: form.name.trim(),
        isDigital: form.category === 'Gift' && form.isDigital,
      };

      if (!authStatus.serverAvailable) {
        const nextList: Product[] = isEdit
          ? products.map((p) => (p.id === form.id ? { ...p, ...payload, id: p.id } : p))
          : [
              {
                ...payload,
                id: `saidul-${Date.now().toString(36)}`,
                specs: [],
              },
              ...products,
            ];
        if (!writeLocalJson(LOCAL_CATALOG_KEY, nextList)) {
          setNotice({
            type: 'error',
            text: 'Browser storage full — try using https:// image URLs or fewer large photos.',
          });
          return;
        }
        const hydrated = hydrateProductImages(nextList);
        setProducts(hydrated);
        onCatalogUpdated(hydrated, settings);
        setImageUrlDraft('');
        setFormOpen(false);
        setNotice({
          type: 'ok',
          text: isEdit ? 'Product updated in this browser.' : 'Product added in this browser.',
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
      setProducts(hydrated);
      onCatalogUpdated(hydrated, settings);
      setFormOpen(false);
      setNotice({ type: 'ok', text: isEdit ? 'Product updated.' : 'Product added to store.' });
    } catch {
      setNotice({ type: 'error', text: 'Network error while saving product.' });
    } finally {
      setSavingProduct(false);
    }
  };

  const handleDeleteProduct = async (product: Product) => {
    if (!token || !settings) return;
    if (!authStatus.serverAvailable) {
      const nextList = products.filter((p) => p.id !== product.id);
      writeLocalJson(LOCAL_CATALOG_KEY, nextList);
      const hydrated = hydrateProductImages(nextList);
      setProducts(hydrated);
      onCatalogUpdated(hydrated, settings);
      setNotice({ type: 'ok', text: `Deleted ${product.name} from this browser.` });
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
      setProducts(hydrated);
      onCatalogUpdated(hydrated, settings);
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
      if (!authStatus.serverAvailable) {
        const cleanSettings: StoreSettings = { ...settings, codEnabled: false };
        writeLocalJson(LOCAL_SETTINGS_KEY, cleanSettings);
        setSettings(cleanSettings);
        onCatalogUpdated(products, cleanSettings);
        setNotice({ type: 'ok', text: 'Settings saved in this browser.' });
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
      setSettings(data.settings);
      onCatalogUpdated(products, data.settings);
      setNotice({ type: 'ok', text: 'Payment & store settings saved.' });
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

    if (!authStatus.serverAvailable) {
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
    a.download = 'saidul-store-catalog.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    setNotice({ type: 'ok', text: 'Catalog backup downloaded.' });
  };

  if (authStatus.loading) {
    return (
      <section className="mx-auto max-w-md px-4 py-20 text-center text-sm text-neutral-400">
        Loading admin panel...
      </section>
    );
  }

  // First-run setup or Admin Sign-In
  if (!token) {
    return (
      <section className="mx-auto max-w-md px-4 py-12 sm:px-6">
        <div className="rounded-2xl bg-[#121212] p-7 shadow-sm ring-1 ring-white/12">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#29B6F6] text-black">
            <Lock className="h-5 w-5" aria-hidden="true" />
          </div>
          <h1 className="mt-4 font-display text-2xl font-bold tracking-tight text-white">
            {authStatus.needsSetup ? 'Set up Admin Password' : 'Admin Sign In'}
          </h1>
          <p className="mt-1.5 text-sm text-neutral-400">
            {authStatus.needsSetup
              ? 'Create your admin password once to upload products, adjust pricing, and manage Razorpay payment options.'
              : 'Sign in with your admin password to manage products, payment settings, and orders.'}
          </p>

          <form onSubmit={handleAuthSubmit} className="mt-6 space-y-4">
            <div>
              <label htmlFor="admin-password" className="block text-xs font-semibold text-neutral-200">
                {authStatus.needsSetup ? 'New Admin Password' : 'Admin Password'}
              </label>
              <input
                id="admin-password"
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={authStatus.needsSetup ? 'Minimum 6 characters' : 'Enter password'}
                className="mt-1.5 w-full rounded-lg border border-white/20 bg-[#121212] px-3.5 py-2.5 text-sm text-white focus:border-[#29B6F6] focus:outline-none focus:ring-2 focus:ring-[#29B6F6]/25"
              />
            </div>

            {authStatus.needsSetup && (
              <div>
                <label htmlFor="admin-confirm" className="block text-xs font-semibold text-neutral-200">
                  Confirm Password
                </label>
                <input
                  id="admin-confirm"
                  type="password"
                  required
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter password"
                  className="mt-1.5 w-full rounded-lg border border-white/20 bg-[#121212] px-3.5 py-2.5 text-sm text-white focus:border-[#29B6F6] focus:outline-none focus:ring-2 focus:ring-[#29B6F6]/25"
                />
              </div>
            )}

            {authError && (
              <p role="alert" className="rounded-lg bg-[#260B0D] px-3.5 py-2.5 text-xs font-medium text-red-300 ring-1 ring-red-500/35">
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
        </div>
      </section>
    );
  }

  return (
    <section className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-10 lg:px-8">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/12 pb-6">
        <div>
          <h1 className="font-display text-3xl font-bold tracking-tight text-white">
            Admin Panel
          </h1>
          <p className="mt-0.5 text-sm text-neutral-400">
            Upload products, configure Razorpay prepaid methods, and track customer orders.
          </p>
        </div>

        <button
          type="button"
          onClick={handleLogout}
          className="inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-lg bg-[#1E1E1E] px-4 py-2 text-xs font-semibold text-neutral-100 transition-colors hover:bg-[#262626]"
        >
          <LogOut className="h-3.5 w-3.5" />
          Sign Out
        </button>
      </div>

      {/* Static GitHub Pages Mode Notice */}
      {!authStatus.serverAvailable && (
        <div className="mt-5 rounded-xl bg-[#1F1707] px-4 py-3 text-xs leading-relaxed text-amber-200 ring-1 ring-amber-500/35">
          <strong className="font-semibold">GitHub Pages Browser Mode:</strong> You can upload products, edit pricing, promo codes, shipping, and support details right here — saved immediately in this browser. For permanent updates visible to every visitor worldwide, click <strong>Export JSON</strong> below and update <code className="font-mono">src/catalog/pricing.ts</code> in GitHub (or deploy <code className="font-mono">server.ts</code> to Render/Railway).
        </div>
      )}

      {/* Inline feedback banner */}
      {notice && (
        <div
          role="status"
          className={`mt-5 flex items-center justify-between rounded-lg px-4 py-3 text-xs font-medium ${
            notice.type === 'ok'
              ? 'bg-[#072111] text-emerald-200 ring-1 ring-emerald-500/35'
              : 'bg-[#260B0D] text-red-300 ring-1 ring-red-500/35'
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

      {/* Navigation Tabs */}
      <div className="mt-6 flex w-full items-center gap-1 overflow-x-auto rounded-xl bg-[#1A1A1A] p-1 sm:w-fit" role="tablist">
        {(
          [
            { id: 'products', label: `Products (${products.length})` },
            { id: 'payments', label: 'Payment & Shipping' },
            { id: 'orders', label: `Orders (${orders.length})` },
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
                active ? 'bg-[#29B6F6] text-black shadow-sm' : 'text-neutral-400 hover:text-white'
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
            <h2 className="font-display text-xl font-semibold text-white">Store Catalog</h2>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleExportCatalog}
                className="inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-lg bg-[#1E1E1E] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#262626]"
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

          <div className="mt-4 overflow-x-auto rounded-xl bg-[#121212] ring-1 ring-white/12">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="border-b border-white/12 bg-[#181818] text-xs font-semibold text-neutral-400">
                <tr>
                  <th className="px-5 py-3.5">Product</th>
                  <th className="px-4 py-3.5">Category</th>
                  <th className="px-4 py-3.5">Price</th>
                  <th className="px-4 py-3.5">Stock</th>
                  <th className="px-5 py-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {products.map((product) => (
                  <tr key={product.id} className="hover:bg-[#1A1A1A]">
                    <td className="px-5 py-3.5">
                      <div className="flex items-center gap-3">
                        <div className="flex h-12 w-14 shrink-0 items-center justify-center overflow-hidden rounded-md bg-[#1E1E1E]">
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
                          <p className="font-semibold text-white">{product.name}</p>
                          <p className="text-xs text-neutral-400">
                            {product.subtitle}
                            {Array.isArray(product.images) && product.images.length > 1 && (
                              <span> · {product.images.length} photos</span>
                            )}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-xs text-neutral-400">{product.category}</td>
                    <td className="px-4 py-3.5">
                      <span className="font-mono text-sm font-medium text-white tabular-nums">
                        {formatInr(product.priceInr)}
                      </span>
                      {product.mrpInr && product.mrpInr > product.priceInr && (
                        <span className="ml-1.5 font-mono text-xs text-neutral-500 line-through tabular-nums">
                          {formatInr(product.mrpInr)}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3.5 text-xs text-neutral-400">{product.availability}</td>
                    <td className="px-5 py-3.5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditProductForm(product)}
                          className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg text-neutral-400 hover:bg-[#262626] hover:text-white"
                          aria-label={`Edit ${product.name}`}
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteProduct(product)}
                          className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg text-neutral-400 hover:bg-[#260B0D] hover:text-red-400"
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
            className="space-y-6 rounded-xl bg-[#121212] p-6 ring-1 ring-white/12 sm:p-7 lg:col-span-7"
          >
            <div>
              <h2 className="font-display text-lg font-semibold text-white">
                Enabled Razorpay Payment Methods
              </h2>
              <p className="mt-1 text-xs text-neutral-400">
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
                          ? 'bg-[#29B6F6]/15 text-white ring-2 ring-[#29B6F6]'
                          : 'bg-[#181818] text-neutral-400 ring-1 ring-white/12 hover:bg-[#262626]'
                      }`}
                    >
                      <span>{method}</span>
                      <span
                        className={`flex h-5 w-5 items-center justify-center rounded ${
                          active ? 'bg-[#29B6F6] text-black' : 'border border-white/25'
                        }`}
                      >
                        {active && <Check className="h-3.5 w-3.5" />}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="mt-4 flex items-center justify-between rounded-lg bg-[#181818] px-4 py-3 text-xs text-neutral-400 ring-1 ring-white/10">
                <span>Cash on Delivery (COD)</span>
                <span className="font-semibold text-white">Disabled — Prepaid only</span>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 border-t border-white/12 pt-5 sm:grid-cols-2">
              <div>
                <label htmlFor="store-name" className="block text-xs font-semibold text-neutral-200">
                  Store Name
                </label>
                <input
                  id="store-name"
                  type="text"
                  value={settings.storeName}
                  onChange={(e) => setSettings({ ...settings, storeName: e.target.value })}
                  className="mt-1.5 w-full rounded-lg border border-white/20 bg-[#121212] px-3.5 py-2 text-sm text-white focus:border-[#29B6F6] focus:outline-none focus:ring-2 focus:ring-[#29B6F6]/25"
                />
              </div>

              <div>
                <label htmlFor="support-email" className="block text-xs font-semibold text-neutral-200">
                  Customer Support Email
                </label>
                <input
                  id="support-email"
                  type="email"
                  value={settings.supportEmail}
                  onChange={(e) => setSettings({ ...settings, supportEmail: e.target.value })}
                  className="mt-1.5 w-full rounded-lg border border-white/20 bg-[#121212] px-3.5 py-2 text-sm text-white focus:border-[#29B6F6] focus:outline-none focus:ring-2 focus:ring-[#29B6F6]/25"
                />
              </div>

              <div>
                <label htmlFor="support-phone" className="block text-xs font-semibold text-neutral-200">
                  Customer Support Phone
                </label>
                <input
                  id="support-phone"
                  type="tel"
                  value={settings.supportPhone || ''}
                  onChange={(e) => setSettings({ ...settings, supportPhone: e.target.value })}
                  placeholder="+91 98765 43210"
                  className="mt-1.5 w-full rounded-lg border border-white/20 bg-[#121212] px-3.5 py-2 font-mono text-sm text-white tabular-nums focus:border-[#29B6F6] focus:outline-none focus:ring-2 focus:ring-[#29B6F6]/25"
                />
              </div>

              <div>
                <label htmlFor="support-whatsapp" className="block text-xs font-semibold text-neutral-200">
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
                  className="mt-1.5 w-full rounded-lg border border-white/20 bg-[#121212] px-3.5 py-2 font-mono text-sm text-white tabular-nums focus:border-[#29B6F6] focus:outline-none focus:ring-2 focus:ring-[#29B6F6]/25"
                />
              </div>

              <div>
                <label htmlFor="free-threshold" className="block text-xs font-semibold text-neutral-200">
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
                  className="mt-1.5 w-full rounded-lg border border-white/20 bg-[#121212] px-3.5 py-2 font-mono text-sm text-white tabular-nums focus:border-[#29B6F6] focus:outline-none focus:ring-2 focus:ring-[#29B6F6]/25"
                />
              </div>

              <div>
                <label htmlFor="flat-shipping" className="block text-xs font-semibold text-neutral-200">
                  Domestic Shipping Fee (INR)
                </label>
                <input
                  id="flat-shipping"
                  type="number"
                  min={0}
                  value={settings.flatShippingInr}
                  onChange={(e) => setSettings({ ...settings, flatShippingInr: Number(e.target.value) })}
                  className="mt-1.5 w-full rounded-lg border border-white/20 bg-[#121212] px-3.5 py-2 font-mono text-sm text-white tabular-nums focus:border-[#29B6F6] focus:outline-none focus:ring-2 focus:ring-[#29B6F6]/25"
                />
              </div>

              <div>
                <label htmlFor="intl-free-threshold" className="block text-xs font-semibold text-neutral-200">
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
                  className="mt-1.5 w-full rounded-lg border border-white/20 bg-[#121212] px-3.5 py-2 font-mono text-sm text-white tabular-nums focus:border-[#29B6F6] focus:outline-none focus:ring-2 focus:ring-[#29B6F6]/25"
                />
              </div>

              <div>
                <label htmlFor="intl-shipping" className="block text-xs font-semibold text-neutral-200">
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
                  className="mt-1.5 w-full rounded-lg border border-white/20 bg-[#121212] px-3.5 py-2 font-mono text-sm text-white tabular-nums focus:border-[#29B6F6] focus:outline-none focus:ring-2 focus:ring-[#29B6F6]/25"
                />
              </div>

              <div>
                <label htmlFor="promo-code" className="block text-xs font-semibold text-neutral-200">
                  Offer Promo Code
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
                  placeholder="SAIDUL10"
                  className="mt-1.5 w-full rounded-lg border border-white/20 bg-[#121212] px-3.5 py-2 font-mono text-sm font-semibold uppercase text-white focus:border-[#29B6F6] focus:outline-none focus:ring-2 focus:ring-[#29B6F6]/25"
                />
              </div>

              <div>
                <label htmlFor="promo-pct" className="block text-xs font-semibold text-neutral-200">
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
                  className="mt-1.5 w-full rounded-lg border border-white/20 bg-[#121212] px-3.5 py-2 font-mono text-sm text-white tabular-nums focus:border-[#29B6F6] focus:outline-none focus:ring-2 focus:ring-[#29B6F6]/25"
                />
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
          <aside className="rounded-xl bg-[#121212] p-6 ring-1 ring-white/12 sm:p-7 lg:col-span-5">
            <div className="flex items-center gap-2 text-white">
              <ShieldCheck className="h-5 w-5 text-[#29B6F6]" aria-hidden="true" />
              <h2 className="font-display text-lg font-semibold">Razorpay Account Link</h2>
            </div>

            <p className="mt-3 text-sm text-neutral-400">
              {authStatus.serverAvailable
                ? 'For security, Razorpay keys are never entered in the browser UI. Set them in server environment Secrets:'
                : 'On GitHub Pages static hosting, only the public Key ID is bundled at build time via GitHub Actions Secrets:'}
            </p>

            <dl className="mt-5 space-y-3 border-t border-white/12 pt-4 text-xs">
              {authStatus.serverAvailable ? (
                <>
                  <div className="flex items-center justify-between">
                    <dt className="font-mono text-neutral-400">RAZORPAY_KEY_ID</dt>
                    <dd className="font-semibold text-white">
                      {authStatus.razorpayConfigured ? 'Configured on server' : 'Not set yet'}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between">
                    <dt className="font-mono text-neutral-400">RAZORPAY_KEY_SECRET</dt>
                    <dd className="font-semibold text-white">
                      {authStatus.razorpayConfigured ? 'Protected on server' : 'Not set yet'}
                    </dd>
                  </div>
                </>
              ) : (
                <div className="flex items-center justify-between">
                  <dt className="font-mono text-neutral-400">VITE_RAZORPAY_KEY_ID</dt>
                  <dd className="font-semibold text-white">
                    {authStatus.razorpayConfigured ? 'Configured in GitHub' : 'Not set yet'}
                  </dd>
                </div>
              )}
              <div className="flex items-center justify-between">
                <dt className="text-neutral-400">Checkout mode</dt>
                <dd className="font-semibold text-white">
                  {authStatus.razorpayConfigured
                    ? authStatus.serverAvailable
                      ? 'Live / Test verified'
                      : 'GitHub Pages Razorpay'
                    : 'Preview mode'}
                </dd>
              </div>
            </dl>

            <p className="mt-5 rounded-lg bg-[#181818] px-4 py-3 text-xs leading-relaxed text-neutral-400 ring-1 ring-white/10">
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
      {activeTab === 'orders' && (
        <div className="mt-6">
          <h2 className="font-display text-xl font-semibold text-white">Customer Orders</h2>
          {orders.length === 0 ? (
            <div className="mt-4 rounded-xl bg-[#121212] px-6 py-14 text-center text-sm text-neutral-400 ring-1 ring-white/12">
              Orders completed through Razorpay checkout will appear here automatically with full customer address &amp; items.
            </div>
          ) : (
            <div className="mt-4 space-y-4">
              {orders.map((order) => {
                const draft = getOrderDraft(order);
                const customerWaUrl = settings ? buildCustomerWhatsAppUrl(order, settings) : null;
                return (
                  <article
                    key={order.orderNumber}
                    className="rounded-xl bg-[#121212] p-5 ring-1 ring-white/12 sm:p-6"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/10 pb-4">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-sm font-bold text-white tabular-nums">
                            {order.orderNumber}
                          </span>
                          <span className="rounded-full bg-[#29B6F6]/15 px-2.5 py-0.5 text-[11px] font-bold text-[#29B6F6]">
                            {order.fulfillmentStatus || 'Confirmed'}
                          </span>
                        </div>
                        <p className="mt-0.5 text-xs text-neutral-400">
                          {new Date(order.createdAt).toLocaleString('en-IN')} · Razorpay {order.paymentMethod} ({order.paymentStatus})
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="font-mono text-lg font-bold text-white tabular-nums">
                          {formatInr(order.totalInr)}
                        </p>
                        <p className="font-mono text-[11px] text-neutral-400">{order.razorpayPaymentId}</p>
                      </div>
                    </div>

                    <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
                      <div className="rounded-lg bg-[#181818] p-3.5 text-xs text-neutral-200 ring-1 ring-white/10">
                        <p className="font-semibold text-white">Customer &amp; Full Address</p>
                        <p className="mt-1.5 font-semibold text-white">{order.customer.fullName}</p>
                        <p className="font-mono text-neutral-200">{order.customer.phone}</p>
                        <p className="text-neutral-400">{order.customer.email}</p>
                        <p className="mt-2 leading-relaxed text-neutral-100">
                          {formatFullAddress(order.customer)}
                        </p>
                        <p className="mt-1 text-[11px] font-medium text-neutral-400">
                          Zone: {order.shippingZone === 'international' ? 'Worldwide' : order.shippingZone === 'digital' ? 'Digital' : 'India'}
                          {' · '}
                          {getCountryByCode(order.customer.country).name}
                        </p>
                      </div>

                      <div className="rounded-lg bg-[#181818] p-3.5 text-xs text-neutral-200 ring-1 ring-white/10">
                        <p className="font-semibold text-white">Ordered Products</p>
                        <ul className="mt-1.5 space-y-1.5">
                          {order.items.map((item) => (
                            <li
                              key={`${order.orderNumber}-${item.productId}-${item.variant}`}
                              className="flex items-start justify-between gap-2"
                            >
                              <span>
                                <strong>{item.name}</strong> ({item.variant}) ×{item.quantity}
                              </span>
                              <span className="font-mono font-medium text-white tabular-nums">
                                {formatInr(item.lineTotalInr)}
                              </span>
                            </li>
                          ))}
                        </ul>
                        {order.discountInr && order.discountInr > 0 ? (
                          <p className="mt-2 border-t border-white/12 pt-1.5 text-[#4ADE80]">
                            Discount ({order.promoCode}): −{formatInr(order.discountInr)}
                          </p>
                        ) : null}
                      </div>
                    </div>

                    {order.fulfillmentStatus === 'Cancelled' && order.cancelReason && (
                      <div className="mt-3 rounded-lg bg-[#260B0D] px-3.5 py-2.5 text-xs text-red-300 ring-1 ring-red-500/35">
                        <strong>Cancelled by customer:</strong> {order.cancelReason}
                      </div>
                    )}

                    {order.returnRequest && (
                      <div className="mt-3 rounded-lg bg-[#1F1707] p-3.5 text-xs text-amber-100 ring-1 ring-amber-500/35">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-bold">
                            Return Request — {order.returnRequest.status}
                          </span>
                          <span className="text-[11px] text-amber-300">
                            {new Date(order.returnRequest.requestedAt).toLocaleString('en-IN')}
                          </span>
                        </div>
                        <p className="mt-1">
                          <strong>Reason:</strong> {order.returnRequest.reason}
                        </p>
                        <div className="mt-2 grid grid-cols-1 gap-1 border-t border-amber-500/30 pt-2 sm:grid-cols-2">
                          <p>
                            <strong>Account Holder:</strong> {order.returnRequest.bankAccountHolder}
                          </p>
                          <p>
                            <strong>Bank Name:</strong> {order.returnRequest.bankName}
                          </p>
                          <p className="font-mono">
                            <strong>A/C No:</strong> {order.returnRequest.accountNumber}
                          </p>
                          <p className="font-mono">
                            <strong>IFSC/SWIFT:</strong> {order.returnRequest.ifscCode}
                          </p>
                          {order.returnRequest.upiId && (
                            <p className="sm:col-span-2">
                              <strong>UPI ID:</strong> {order.returnRequest.upiId}
                            </p>
                          )}
                        </div>
                        <div className="mt-3 grid grid-cols-1 gap-2.5 border-t border-amber-500/30 pt-3 sm:grid-cols-3">
                          <div>
                            <label className="block text-[11px] font-semibold text-amber-200">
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
                              className="mt-1 w-full cursor-pointer rounded-lg border border-amber-500/40 bg-[#121212] px-2.5 py-2 text-xs font-medium text-neutral-100 focus:border-[#29B6F6] focus:outline-none"
                            >
                              {RETURN_STATUS_OPTIONS.map((st) => (
                                <option key={st} value={st}>
                                  {st}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="sm:col-span-2">
                            <label className="block text-[11px] font-semibold text-amber-200">
                              Admin Return / Refund Note
                            </label>
                            <input
                              type="text"
                              value={draft.returnAdminNote}
                              onChange={(e) =>
                                updateOrderDraft(order, { returnAdminNote: e.target.value })
                              }
                              placeholder="e.g. Pickup scheduled / Refund sent via IMPS"
                              className="mt-1 w-full rounded-lg border border-amber-500/40 bg-[#121212] px-2.5 py-2 text-xs text-neutral-100 focus:border-[#29B6F6] focus:outline-none"
                            />
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Fulfillment & Tracking Editor */}
                    <div className="mt-4 grid grid-cols-1 gap-3 border-t border-white/10 pt-4 sm:grid-cols-4">
                      <div>
                        <label className="block text-[11px] font-semibold text-neutral-400">Order Status</label>
                        <select
                          value={draft.status}
                          onChange={(e) =>
                            updateOrderDraft(order, { status: e.target.value as OrderFulfillmentStatus })
                          }
                          aria-label={`Fulfillment status for ${order.orderNumber}`}
                          className="mt-1 w-full cursor-pointer rounded-lg border border-white/20 bg-[#121212] px-2.5 py-2 text-xs font-medium text-neutral-100 focus:border-[#29B6F6] focus:outline-none"
                        >
                          {FULFILLMENT_OPTIONS.map((st) => (
                            <option key={st} value={st}>
                              {st}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-neutral-400">Courier Name</label>
                        <input
                          type="text"
                          value={draft.courierName}
                          onChange={(e) => updateOrderDraft(order, { courierName: e.target.value })}
                          placeholder="e.g. Delhivery / DHL"
                          className="mt-1 w-full rounded-lg border border-white/20 bg-[#121212] px-2.5 py-2 text-xs text-neutral-100 focus:border-[#29B6F6] focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-neutral-400">Tracking ID</label>
                        <input
                          type="text"
                          value={draft.trackingNumber}
                          onChange={(e) => updateOrderDraft(order, { trackingNumber: e.target.value })}
                          placeholder="Optional tracking #"
                          className="mt-1 w-full rounded-lg border border-white/20 bg-[#121212] px-2.5 py-2 font-mono text-xs text-neutral-100 focus:border-[#29B6F6] focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-neutral-400">Customer Note</label>
                        <input
                          type="text"
                          value={draft.statusNote}
                          onChange={(e) => updateOrderDraft(order, { statusNote: e.target.value })}
                          placeholder="e.g. Arriving Tuesday"
                          className="mt-1 w-full rounded-lg border border-white/20 bg-[#121212] px-2.5 py-2 text-xs text-neutral-100 focus:border-[#29B6F6] focus:outline-none"
                        />
                      </div>
                    </div>

                    <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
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
      )}

      {/* Product Upload / Edit Modal */}
      {formOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-label={form.id ? 'Edit product' : 'Upload new product'}
          onClick={() => setFormOpen(false)}
        >
          <form
            onSubmit={handleSaveProduct}
            onClick={(e) => e.stopPropagation()}
            className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl bg-[#121212] p-6 shadow-2xl sm:p-7"
          >
            <div className="flex items-center justify-between border-b border-white/12 pb-4">
              <h2 className="font-display text-xl font-bold text-white">
                {form.id ? 'Edit Product' : 'Upload New Product'}
              </h2>
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="cursor-pointer rounded-lg p-1.5 text-neutral-400 hover:bg-[#262626]"
                aria-label="Close modal"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label htmlFor="p-name" className="block text-xs font-semibold text-neutral-200">
                  Product Name
                </label>
                <input
                  id="p-name"
                  type="text"
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="Minimal Leather Wallet"
                  className="mt-1.5 w-full rounded-lg border border-white/20 px-3.5 py-2 text-sm text-white focus:border-[#29B6F6] focus:outline-none focus:ring-2 focus:ring-[#29B6F6]/25"
                />
              </div>

              <div>
                <label htmlFor="p-category" className="block text-xs font-semibold text-neutral-200">
                  Category
                </label>
                <select
                  id="p-category"
                  value={form.category}
                  onChange={(e) =>
                    setForm({ ...form, category: e.target.value as Exclude<ProductCategory, 'All'> })
                  }
                  className="mt-1.5 w-full rounded-lg border border-white/20 bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#29B6F6] focus:outline-none"
                >
                  {PRODUCT_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="p-price" className="block text-xs font-semibold text-neutral-200">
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
                  className="mt-1.5 w-full rounded-lg border border-white/20 px-3.5 py-2 font-mono text-sm text-white tabular-nums focus:border-[#29B6F6] focus:outline-none focus:ring-2 focus:ring-[#29B6F6]/25"
                />
              </div>

              <div>
                <label htmlFor="p-mrp" className="block text-xs font-semibold text-neutral-200">
                  MRP Price (INR, optional)
                </label>
                <input
                  id="p-mrp"
                  type="number"
                  min={1}
                  value={form.mrpInr}
                  onChange={(e) => setForm({ ...form, mrpInr: e.target.value })}
                  placeholder="1999"
                  className="mt-1.5 w-full rounded-lg border border-white/20 px-3.5 py-2 font-mono text-sm text-white tabular-nums focus:border-[#29B6F6] focus:outline-none focus:ring-2 focus:ring-[#29B6F6]/25"
                />
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="p-subtitle" className="block text-xs font-semibold text-neutral-200">
                  Short Subtitle
                </label>
                <input
                  id="p-subtitle"
                  type="text"
                  value={form.subtitle}
                  onChange={(e) => setForm({ ...form, subtitle: e.target.value })}
                  placeholder="Full-grain leather · Slim 6-card layout"
                  className="mt-1.5 w-full rounded-lg border border-white/20 px-3.5 py-2 text-sm text-white focus:border-[#29B6F6] focus:outline-none"
                />
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="p-desc" className="block text-xs font-semibold text-neutral-200">
                  Description
                </label>
                <textarea
                  id="p-desc"
                  rows={3}
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  placeholder="Write product details, material, and warranty info..."
                  className="mt-1.5 w-full rounded-lg border border-white/20 px-3.5 py-2 text-sm text-white focus:border-[#29B6F6] focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="p-variants" className="block text-xs font-semibold text-neutral-200">
                  Variants (comma separated)
                </label>
                <input
                  id="p-variants"
                  type="text"
                  value={form.variantsText}
                  onChange={(e) => setForm({ ...form, variantsText: e.target.value })}
                  placeholder="Black, Brown, Slate"
                  className="mt-1.5 w-full rounded-lg border border-white/20 px-3.5 py-2 text-sm text-white focus:border-[#29B6F6] focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="p-stock" className="block text-xs font-semibold text-neutral-200">
                  Availability
                </label>
                <select
                  id="p-stock"
                  value={form.availability}
                  onChange={(e) =>
                    setForm({ ...form, availability: e.target.value as 'In Stock' | 'Limited Run' })
                  }
                  className="mt-1.5 w-full rounded-lg border border-white/20 bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#29B6F6] focus:outline-none"
                >
                  <option value="In Stock">In Stock</option>
                  <option value="Limited Run">Limited Run</option>
                </select>
              </div>

              <div className="sm:col-span-2">
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-semibold text-neutral-200">
                    Product Photos (up to 5)
                  </label>
                  <span className="text-xs text-neutral-400 tabular-nums">
                    {form.images.length} / 5 added
                  </span>
                </div>

                <div className="mt-1.5 flex flex-wrap items-center gap-3">
                  <label
                    className={`inline-flex min-h-[40px] items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold ${
                      form.images.length >= 5
                        ? 'cursor-not-allowed bg-[#1E1E1E] text-neutral-500'
                        : 'cursor-pointer bg-[#1E1E1E] text-neutral-100 hover:bg-[#262626]'
                    }`}
                  >
                    <ImagePlus className="h-4 w-4" aria-hidden="true" />
                    <span>
                      {uploadingImage ? 'Uploading...' : 'Upload Photos (JPG/PNG/WebP)'}
                    </span>
                    <input
                      type="file"
                      multiple
                      disabled={form.images.length >= 5 || uploadingImage}
                      accept="image/jpeg,image/png,image/webp"
                      onChange={handleImageFileChange}
                      className="sr-only"
                    />
                  </label>
                </div>

                <div className="mt-2 flex gap-2">
                  <input
                    type="url"
                    value={imageUrlDraft}
                    onChange={(e) => setImageUrlDraft(e.target.value)}
                    placeholder="Optional: paste https:// image link (skip if uploaded)"
                    className="flex-1 rounded-lg border border-white/20 px-3.5 py-2 text-xs text-white focus:border-[#29B6F6] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleAddImageUrl}
                    disabled={form.images.length >= 5}
                    className="cursor-pointer whitespace-nowrap rounded-lg bg-[#1B9E00] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#158000] hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    Add URL
                  </button>
                </div>
                <p className="mt-1 text-[11px] text-neutral-400">
                  Leave empty if you already uploaded photos from your phone gallery.
                </p>

                {form.images.length > 0 && (
                  <div className="mt-3 grid grid-cols-3 gap-2.5 sm:grid-cols-5">
                    {form.images.map((src, idx) => (
                      <div
                        key={`${src}-${idx}`}
                        className="group relative overflow-hidden rounded-lg bg-[#1E1E1E] ring-1 ring-white/12"
                      >
                        <img
                          src={src}
                          alt={`Product photo ${idx + 1}`}
                          referrerPolicy="no-referrer"
                          className="aspect-[4/3] w-full object-cover"
                        />
                        <div className="flex items-center justify-between bg-[#121212] px-1.5 py-1 text-[10px]">
                          {idx === 0 ? (
                            <span className="font-semibold text-[#29B6F6]">Main</span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleMakePrimary(idx)}
                              className="cursor-pointer font-medium text-neutral-400 hover:text-[#7DD3FC]"
                            >
                              Set main
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleRemoveImage(idx)}
                            className="cursor-pointer text-neutral-500 hover:text-red-400"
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

              {form.category === 'Gift' && (
                <label className="sm:col-span-2 flex cursor-pointer items-center gap-2 text-xs font-medium text-neutral-200">
                  <input
                    type="checkbox"
                    checked={form.isDigital}
                    onChange={(e) => setForm({ ...form, isDigital: e.target.checked })}
                    className="h-4 w-4 rounded border-white/20 accent-[#29B6F6]"
                  />
                  <span>Digital gift card / email voucher (no shipping address required)</span>
                </label>
              )}
            </div>

            <div className="mt-6 flex items-center justify-end gap-3 border-t border-white/12 pt-4">
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="min-h-[40px] cursor-pointer rounded-lg px-4 py-2 text-xs font-semibold text-neutral-400 hover:bg-[#262626]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingProduct || uploadingImage}
                className="min-h-[40px] cursor-pointer rounded-lg bg-[#1B9E00] px-5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#158000] hover:text-white disabled:opacity-60"
              >
                {savingProduct ? 'Saving...' : form.id ? 'Save Changes' : 'Add Product'}
              </button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}
