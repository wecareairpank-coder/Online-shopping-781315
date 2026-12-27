import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import type {
  CustomerDetails,
  OrderRecord,
  Product,
  ProductReview,
  ProductStats,
  ReferralRecord,
  ResellerBlockRecord,
  ResellerOrderRecord,
  SavedAddressRecord,
  SavedBankDetails,
  StoreNotification,
  StoreNotificationType,
  StoreSettings,
  UserProfileRecord,
  WalletRecord,
  WithdrawalRequest,
  WithdrawalStatus,
} from '../types';
import { loadCatalogFromIdb, saveCatalogToIdb } from '../utils/catalogIdbCache';
import { sanitizeVariantImageIndex, sanitizeVariantImageIndices } from '../utils/variantAndDelivery';
import { auth, db, isVerifiedAdminEmail, logFirestoreWarning, OperationType } from './firebase';

/* ==================== QUOTA-SAFE FIRESTORE STORE (GITHUB PAGES READY) ==================== */

const SETTINGS_DOC_ID = 'storeConfig';
const CATALOG_VERSION_KEY = 'brand_store_catalog_version_v1';
const CATALOG_SYNCED_AT_KEY = 'brand_store_catalog_synced_at_v1';
const CATALOG_MAX_CACHE_AGE_MS = 30 * 60 * 1000; // 30 minutes
const STATS_CACHE_KEY = 'brand_store_stats_synced_at_v1';
const STATS_MAX_CACHE_AGE_MS = 15 * 60 * 1000; // 15 minutes
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

// Safe no-op exports kept for compatibility
export function setServerAdminToken(_token: string | null): void {}
export function getServerAdminToken(): string | null {
  return null;
}

export function sanitizeDocId(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 128);
  return cleaned || 'item';
}

function stripUndefined<T extends Record<string, unknown>>(obj: T): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) out[k] = v;
  }
  return out as T;
}

export function isQuotaError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || '');
  const code = (err as { code?: string })?.code || '';
  return (
    code === 'resource-exhausted' ||
    /quota exceeded|free daily read|free daily write|resource-exhausted/i.test(msg)
  );
}

export function formatFirestoreUserError(err: unknown, fallback: string): string {
  if (isQuotaError(err)) {
    return 'Daily free Firebase limit reached — cached products stay visible and will refresh automatically after reset (~1:30 PM IST).';
  }
  return err instanceof Error && err.message ? err.message : fallback;
}

function saveCatalogVersionMarker(versionIso?: string): void {
  try {
    if (versionIso) localStorage.setItem(CATALOG_VERSION_KEY, versionIso);
    localStorage.setItem(CATALOG_SYNCED_AT_KEY, String(Date.now()));
  } catch {
    // ignore storage errors
  }
}

function readCatalogVersionMarker(): { version: string; syncedAt: number } {
  try {
    return {
      version: localStorage.getItem(CATALOG_VERSION_KEY) || '',
      syncedAt: Number(localStorage.getItem(CATALOG_SYNCED_AT_KEY) || '0') || 0,
    };
  } catch {
    return { version: '', syncedAt: 0 };
  }
}

function normalizeProductDoc(docId: string, raw: Partial<Product> | undefined): Product | null {
  if (!raw) return null;
  const id = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : docId;
  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  if (!id || !name) return null;
  return { ...(raw as Product), id, name };
}

async function touchCatalogVersion(): Promise<void> {
  const user = auth.currentUser;
  if (!user || !isVerifiedAdminEmail(user)) return;
  const nowIso = new Date().toISOString();
  try {
    await updateDoc(doc(db, 'settings', SETTINGS_DOC_ID), { updatedAt: nowIso });
    saveCatalogVersionMarker(nowIso);
  } catch {
    // If settings doc doesn't exist yet, ignore safely
  }
}

/* ==================== CATALOG & SETTINGS (98% FEWER READS) ==================== */

export async function fetchCloudCatalogDetailed(): Promise<{
  products: Product[] | null;
  error?: string;
  quotaExceeded?: boolean;
}> {
  const q = query(collection(db, 'products'), limit(100));
  try {
    const snap = await getDocs(q);
    if (snap.empty) return { products: [] };
    const list: Product[] = [];
    snap.forEach((docSnap) => {
      const normalized = normalizeProductDoc(docSnap.id, docSnap.data() as Partial<Product>);
      if (normalized) list.push(normalized);
    });
    if (list.length > 0) {
      void saveCatalogToIdb(list);
      saveCatalogVersionMarker();
    }
    return { products: list };
  } catch (err) {
    const quotaHit = isQuotaError(err);
    logFirestoreWarning(err, OperationType.LIST, 'products');
    return {
      products: null,
      error: formatFirestoreUserError(err, 'Could not load products from Firebase.'),
      quotaExceeded: quotaHit,
    };
  }
}

export async function fetchCloudCatalog(): Promise<Product[] | null> {
  const res = await fetchCloudCatalogDetailed();
  if (!res.products || res.products.length === 0) return null;
  return res.products;
}

export async function fetchCloudProductById(productId: string): Promise<Product | null> {
  const rawId = productId.trim();
  if (!rawId) return null;
  const cleanId = sanitizeDocId(rawId);
  if (!cleanId) return null;
  try {
    const snap = await getDoc(doc(db, 'products', cleanId));
    if (!snap.exists()) return null;
    return normalizeProductDoc(snap.id, snap.data() as Partial<Product>);
  } catch (err) {
    logFirestoreWarning(err, OperationType.GET, `products/${cleanId}`);
    return null;
  }
}

/**
 * Quota-smart catalog sync:
 * - Immediately paints from IndexedDB cache (0 Firestore reads).
 * - Checks ONLY the tiny 1-KB `settings/storeConfig` doc (1 read unit) instead of scanning every product doc.
 * - Downloads the full `products` collection ONLY when the cache is empty or `settings.updatedAt` changed!
 */
export function subscribeCloudProducts(
  onUpdate: (products: Product[], newlyAdded: Product[]) => void,
  onError?: (errorMessage: string) => void
): () => void {
  let disposed = false;
  let knownIds = new Set<string>();
  let seeded = false;

  const checkAndSync = async (remoteVersion?: string) => {
    if (disposed) return;
    const cached = await loadCatalogFromIdb();
    const hasCached = Array.isArray(cached) && cached.length > 0;
    const marker = readCatalogVersionMarker();

    if (hasCached && !seeded) {
      seeded = true;
      for (const p of cached) knownIds.add(p.id);
      onUpdate(cached, []);
    }

    const cacheFresh = hasCached && Date.now() - marker.syncedAt < CATALOG_MAX_CACHE_AGE_MS;
    const versionMatches = Boolean(remoteVersion && marker.version && remoteVersion === marker.version);

    // Zero product reads when local cache matches the server version!
    if (hasCached && (versionMatches || (!remoteVersion && cacheFresh))) {
      return;
    }

    const res = await fetchCloudCatalogDetailed();
    if (disposed) return;
    if (res.error && !res.products) {
      onError?.(res.error);
      return;
    }
    const list = res.products ?? [];
    if (list.length > 0) {
      const newlyAdded = seeded ? list.filter((p) => !knownIds.has(p.id)) : [];
      knownIds = new Set(list.map((p) => p.id));
      seeded = true;
      saveCatalogVersionMarker(remoteVersion || marker.version || new Date().toISOString());
      onUpdate(list, newlyAdded);
    }
  };

  void (async () => {
    const cached = await loadCatalogFromIdb();
    if (cached && cached.length > 0 && !disposed) {
      seeded = true;
      for (const p of cached) knownIds.add(p.id);
      onUpdate(cached, []);
    }
    // Check tiny settings doc once (1 read unit!) to see if catalog changed
    const settings = await fetchCloudSettings();
    if (disposed) return;
    await checkAndSync(typeof settings?.updatedAt === 'string' ? settings.updatedAt : undefined);
  })();

  const onLocalCatalogEvt = () => {
    void loadCatalogFromIdb().then((cached) => {
      if (!disposed && cached && cached.length > 0) {
        knownIds = new Set(cached.map((p) => p.id));
        seeded = true;
        onUpdate(cached, []);
      }
    });
  };

  window.addEventListener('brandstore:catalog-updated', onLocalCatalogEvt);

  return () => {
    disposed = true;
    window.removeEventListener('brandstore:catalog-updated', onLocalCatalogEvt);
  };
}

export async function fetchCloudSettings(): Promise<Partial<StoreSettings> & { updatedAt?: string } | null> {
  try {
    const snap = await getDoc(doc(db, 'settings', SETTINGS_DOC_ID));
    if (!snap.exists()) return null;
    return snap.data() as Partial<StoreSettings> & { updatedAt?: string };
  } catch (err) {
    logFirestoreWarning(err, OperationType.GET, `settings/${SETTINGS_DOC_ID}`);
    return null;
  }
}

export function subscribeCloudSettings(
  onUpdate: (settings: Partial<StoreSettings>) => void
): () => void {
  // Single lightweight doc listener (~1 read unit total, never scans product docs!)
  let disposed = false;
  let unsub: (() => void) | null = null;
  try {
    unsub = onSnapshot(
      doc(db, 'settings', SETTINGS_DOC_ID),
      (snap) => {
        if (disposed || !snap.exists()) return;
        const data = snap.data() as Partial<StoreSettings> & { updatedAt?: string };
        onUpdate(data);
        // If Admin published a catalog update while visitor has app open, trigger version check
        const marker = readCatalogVersionMarker();
        if (data.updatedAt && marker.version && data.updatedAt !== marker.version) {
          void fetchCloudCatalogDetailed().then((res) => {
            if (!disposed && res.products && res.products.length > 0) {
              saveCatalogVersionMarker(data.updatedAt);
              window.dispatchEvent(new CustomEvent('brandstore:catalog-updated'));
            }
          });
        }
      },
      (err) => {
        logFirestoreWarning(err, OperationType.GET, `settings/${SETTINGS_DOC_ID}`);
        if (isQuotaError(err) && unsub) {
          unsub();
          unsub = null;
        }
      }
    );
  } catch {
    void fetchCloudSettings().then((s) => {
      if (!disposed && s) onUpdate(s);
    });
  }
  return () => {
    disposed = true;
    unsub?.();
  };
}

export async function saveCloudProduct(product: Product): Promise<boolean> {
  const user = auth.currentUser;
  if (!user || !isVerifiedAdminEmail(user)) return false;

  const id = sanitizeDocId(product.id);
  const safeImages = (Array.isArray(product.images) ? product.images : product.imageUrl ? [product.imageUrl] : [])
    .filter((u): u is string => typeof u === 'string' && u.trim().length > 0)
    .slice(0, 30);

  const safeVideo =
    typeof product.videoUrl === 'string' &&
    product.videoUrl.trim().length > 0 &&
    product.videoUrl.trim().length <= 750_000
      ? product.videoUrl.trim()
      : undefined;

  const safeVariants =
    Array.isArray(product.variants) && product.variants.length > 0
      ? product.variants.slice(0, 20)
      : ['Standard'];

  const safeCategory =
    (product.category || '')
      .replace(/[\u0000-\u001F\u007F]/g, '')
      .trim()
      .slice(0, 40) || 'Other';

  const nowIso = new Date().toISOString();
  const payload = stripUndefined({
    id,
    name: product.name.trim().slice(0, 160),
    category: safeCategory,
    subtitle: (product.subtitle || '').trim().slice(0, 240),
    description: (product.description || '').trim().slice(0, 3000),
    priceInr: Math.max(0, Number(product.priceInr) || 0),
    mrpInr:
      typeof product.mrpInr === 'number' && Number.isFinite(product.mrpInr)
        ? Math.max(0, product.mrpInr)
        : undefined,
    variants: safeVariants,
    sizes:
      Array.isArray(product.sizes) && product.sizes.length > 0
        ? product.sizes.slice(0, 25)
        : undefined,
    variantPrices: product.variantPrices,
    variantImageIndex: sanitizeVariantImageIndex(
      product.variantImageIndex as Record<string, unknown> | undefined,
      safeVariants,
      safeImages.length
    ),
    variantImageIndices: sanitizeVariantImageIndices(
      product.variantImageIndices as Record<string, unknown> | undefined,
      safeVariants,
      safeImages.length
    ),
    specs: Array.isArray(product.specs) ? product.specs.slice(0, 20) : [],
    imageUrl: safeImages[0] && safeImages[0].length <= 400_000 ? safeImages[0] : undefined,
    images: safeImages,
    videoUrl: safeVideo,
    imageAlt: (product.imageAlt || product.name).trim().slice(0, 200),
    availability: product.availability === 'Limited Run' ? 'Limited Run' : 'In Stock',
    targetMarket:
      product.targetMarket === 'india' ||
      product.targetMarket === 'international' ||
      product.targetMarket === 'both'
        ? product.targetMarket
        : undefined,
    codAvailable:
      product.targetMarket === 'international'
        ? false
        : typeof product.codAvailable === 'boolean'
          ? product.codAvailable
          : undefined,
    stockQuantity:
      typeof product.stockQuantity === 'number' && Number.isFinite(product.stockQuantity)
        ? Math.max(0, Math.floor(product.stockQuantity))
        : undefined,
    isDigital: Boolean(product.isDigital),
    ownerId: user.uid,
    updatedAt: nowIso,
  });

  try {
    await setDoc(doc(db, 'products', id), payload, { merge: true });
    void touchCatalogVersion();
    return true;
  } catch (err) {
    logFirestoreWarning(err, OperationType.WRITE, `products/${id}`);
    return false;
  }
}

export async function deleteCloudProduct(productId: string): Promise<boolean> {
  const user = auth.currentUser;
  if (!user || !isVerifiedAdminEmail(user)) return false;
  const id = sanitizeDocId(productId);
  try {
    await deleteDoc(doc(db, 'products', id));
    void touchCatalogVersion();
    return true;
  } catch (err) {
    logFirestoreWarning(err, OperationType.DELETE, `products/${id}`);
    return false;
  }
}

export async function saveCloudSettings(settings: StoreSettings): Promise<boolean> {
  const user = auth.currentUser;
  if (!user || !isVerifiedAdminEmail(user)) return false;
  const nowIso = new Date().toISOString();
  const payload = stripUndefined({
    storeName: (settings.storeName || 'Brand Store').trim().slice(0, 80),
    supportEmail: (settings.supportEmail || '').trim().slice(0, 120),
    supportPhone: (settings.supportPhone || '').trim().slice(0, 30),
    supportWhatsapp: (settings.supportWhatsapp || '').trim().slice(0, 30),
    freeShippingThresholdInr: Math.max(0, Math.round(Number(settings.freeShippingThresholdInr) || 0)),
    flatShippingInr: Math.max(0, Math.round(Number(settings.flatShippingInr) || 0)),
    internationalShippingInr: Math.max(0, Math.round(Number(settings.internationalShippingInr) || 0)),
    freeInternationalShippingThresholdInr: Math.max(
      0,
      Math.round(Number(settings.freeInternationalShippingThresholdInr) || 0)
    ),
    enabledPaymentMethods: Array.isArray(settings.enabledPaymentMethods)
      ? settings.enabledPaymentMethods.slice(0, 10)
      : ['UPI', 'Card'],
    promoCode: (settings.promoCode || '').trim().slice(0, 32),
    promoDiscountPercent: Math.min(90, Math.max(0, Math.round(Number(settings.promoDiscountPercent) || 0))),
    codEnabled: Boolean(settings.codEnabled),
    referralRewardInr: Math.max(0, Math.round(Number(settings.referralRewardInr ?? 50))),
    minWithdrawalInr: Math.max(1, Math.round(Number(settings.minWithdrawalInr ?? 50))),
    reviewMediaRewardInr: Math.max(0, Math.round(Number(settings.reviewMediaRewardInr ?? 10))),
    updatedAt: nowIso,
  });
  try {
    await setDoc(doc(db, 'settings', SETTINGS_DOC_ID), payload);
    saveCatalogVersionMarker(nowIso);
    return true;
  } catch (err) {
    logFirestoreWarning(err, OperationType.WRITE, `settings/${SETTINGS_DOC_ID}`);
    return false;
  }
}

export async function syncAllCatalogToCloud(
  products: Product[],
  settings: StoreSettings
): Promise<{ syncedCount: number; ok: boolean; error?: string }> {
  const user = auth.currentUser;
  if (!user || !isVerifiedAdminEmail(user)) {
    return { syncedCount: 0, ok: false, error: 'Please sign in with your verified admin Google account.' };
  }
  let syncedCount = 0;
  for (const product of products.slice(0, 60)) {
    const ok = await saveCloudProduct(product);
    if (ok) syncedCount += 1;
  }
  const settingsOk = await saveCloudSettings(settings);
  if (!settingsOk && syncedCount === 0 && products.length > 0) {
    return {
      syncedCount,
      ok: false,
      error: 'Could not sync to Firebase right now. Check connection or daily limit.',
    };
  }
  return { syncedCount, ok: true };
}

/* ==================== ORDERS ==================== */

export async function saveCloudOrder(order: OrderRecord): Promise<boolean> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return false;
  const orderId = sanitizeDocId(order.orderNumber);
  const nowIso = new Date().toISOString();
  const payload = stripUndefined({
    ...order,
    orderNumber: orderId,
    userId: order.userId || user.uid,
    fulfillmentStatus: order.fulfillmentStatus || 'Confirmed',
    createdAt: order.createdAt || nowIso,
    updatedAt: nowIso,
  });
  try {
    await setDoc(doc(db, 'orders', orderId), payload, { merge: true });
    return true;
  } catch (err) {
    logFirestoreWarning(err, OperationType.WRITE, `orders/${orderId}`);
    return false;
  }
}

export async function fetchCloudOrders(): Promise<OrderRecord[] | null> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return null;
  try {
    const q = isVerifiedAdminEmail(user)
      ? query(collection(db, 'orders'), limit(200))
      : query(collection(db, 'orders'), where('userId', '==', user.uid), limit(100));
    const snap = await getDocs(q);
    const list: OrderRecord[] = [];
    snap.forEach((docSnap) => {
      const data = docSnap.data() as OrderRecord;
      if (data && data.orderNumber) list.push(data);
    });
    list.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    return list;
  } catch (err) {
    logFirestoreWarning(err, OperationType.LIST, 'orders');
    return null;
  }
}

/* ==================== STATS & LIKES ==================== */

export async function fetchCloudProductStats(): Promise<Record<string, ProductStats>> {
  try {
    const last = Number(localStorage.getItem(STATS_CACHE_KEY) || '0') || 0;
    if (Date.now() - last < STATS_MAX_CACHE_AGE_MS) {
      return {};
    }
  } catch {
    // ignore storage errors
  }
  try {
    const snap = await getDocs(query(collection(db, 'productStats'), limit(100)));
    const map: Record<string, ProductStats> = {};
    snap.forEach((d) => {
      const data = d.data() as ProductStats;
      if (data) map[d.id] = data;
    });
    try {
      localStorage.setItem(STATS_CACHE_KEY, String(Date.now()));
    } catch {
      // ignore storage errors
    }
    return map;
  } catch (err) {
    logFirestoreWarning(err, OperationType.LIST, 'productStats');
    return {};
  }
}

export async function toggleCloudProductLike(
  productId: string,
  nextLiked: boolean,
  nextLikeCount: number,
  currentStats: ProductStats
): Promise<boolean> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return false;
  const pid = sanitizeDocId(productId);
  const nowIso = new Date().toISOString();
  try {
    const batch = writeBatch(db);
    const likeRef = doc(db, 'products', pid, 'likes', user.uid);
    if (nextLiked) {
      batch.set(likeRef, { userId: user.uid, productId: pid, createdAt: nowIso });
    } else {
      batch.delete(likeRef);
    }
    batch.set(
      doc(db, 'productStats', pid),
      {
        likeCount: Math.max(0, nextLikeCount),
        reviewCount: Math.max(0, currentStats.reviewCount || 0),
        avgRating: Math.min(5, Math.max(0, currentStats.avgRating || 0)),
        updatedAt: nowIso,
      },
      { merge: true }
    );
    await batch.commit();
    return true;
  } catch (err) {
    logFirestoreWarning(err, OperationType.WRITE, `products/${pid}/likes/${user.uid}`);
    return false;
  }
}

/* ==================== REVIEWS ==================== */

export async function fetchCloudReviews(productId: string): Promise<ProductReview[]> {
  const pid = sanitizeDocId(productId);
  try {
    const snap = await getDocs(query(collection(db, 'products', pid, 'reviews'), limit(50)));
    const list: ProductReview[] = [];
    snap.forEach((d) => list.push(d.data() as ProductReview));
    list.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    return list;
  } catch (err) {
    logFirestoreWarning(err, OperationType.LIST, `products/${pid}/reviews`);
    return [];
  }
}

export function subscribeCloudReviews(
  productId: string,
  onUpdate: (reviews: ProductReview[]) => void
): () => void {
  // Single fetch instead of persistent listener to protect free daily quota
  let disposed = false;
  void fetchCloudReviews(productId).then((list) => {
    if (!disposed) onUpdate(list);
  });
  return () => {
    disposed = true;
  };
}

export function buildReviewRewardClaimId(userId: string, productId: string): string {
  return `${sanitizeDocId(userId)}_${sanitizeDocId(productId)}`;
}

export async function hasClaimedReviewReward(productId: string): Promise<boolean> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return false;
  const claimId = buildReviewRewardClaimId(user.uid, productId);
  try {
    const snap = await getDoc(doc(db, 'reviewRewards', claimId));
    return snap.exists();
  } catch (err) {
    logFirestoreWarning(err, OperationType.GET, `reviewRewards/${claimId}`);
    return false;
  }
}

export async function submitCloudReview(
  review: ProductReview,
  nextReviewCount: number,
  nextAvgRating: number,
  currentLikeCount: number,
  rewardCredit?: {
    amountInr: number;
    email?: string;
    displayName?: string;
  }
): Promise<{ ok: boolean; wallet?: WalletRecord | null; rewardApplied?: boolean }> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return { ok: false };
  const pid = sanitizeDocId(review.productId);
  const rid = sanitizeDocId(review.id);
  const nowIso = new Date().toISOString();

  try {
    let rewardApplied = false;
    let updatedWallet: WalletRecord | null = null;
    const claimId = buildReviewRewardClaimId(user.uid, pid);
    const shouldClaim = Boolean(rewardCredit && rewardCredit.amountInr > 0 && review.mediaUrl);
    let canClaim = false;
    if (shouldClaim) {
      const existingClaim = await getDoc(doc(db, 'reviewRewards', claimId));
      canClaim = !existingClaim.exists();
    }

    const batch = writeBatch(db);
    const cleanReview = stripUndefined({
      ...review,
      id: rid,
      productId: pid,
      userId: user.uid,
      authorName: (review.authorName || user.displayName || 'Customer').trim().slice(0, 80),
      rewardCredited: canClaim ? true : false,
      rewardAmountInr: canClaim ? rewardCredit!.amountInr : undefined,
      createdAt: review.createdAt || nowIso,
    });
    batch.set(doc(db, 'products', pid, 'reviews', rid), cleanReview);
    batch.set(
      doc(db, 'productStats', pid),
      {
        likeCount: Math.max(0, currentLikeCount),
        reviewCount: Math.max(0, nextReviewCount),
        avgRating: Math.min(5, Math.max(0, nextAvgRating)),
        updatedAt: nowIso,
      },
      { merge: true }
    );

    if (canClaim && rewardCredit) {
      batch.set(doc(db, 'reviewRewards', claimId), {
        id: claimId,
        userId: user.uid,
        productId: pid,
        reviewId: rid,
        rewardAmountInr: rewardCredit.amountInr,
        createdAt: nowIso,
      });
      const existingWallet = await fetchWallet(user.uid);
      updatedWallet = {
        userId: user.uid,
        email: rewardCredit.email || user.email || '',
        displayName: rewardCredit.displayName || user.displayName || '',
        balanceInr: (existingWallet?.balanceInr || 0) + rewardCredit.amountInr,
        totalEarnedInr: (existingWallet?.totalEarnedInr || 0) + rewardCredit.amountInr,
        totalWithdrawnInr: existingWallet?.totalWithdrawnInr || 0,
        lastRewardClaimId: claimId,
        updatedAt: nowIso,
      };
      batch.set(doc(db, 'wallets', user.uid), updatedWallet);
      rewardApplied = true;
    }

    await batch.commit();
    return { ok: true, wallet: updatedWallet, rewardApplied };
  } catch (err) {
    logFirestoreWarning(err, OperationType.WRITE, `products/${pid}/reviews/${rid}`);
    return { ok: false };
  }
}

export async function deleteCloudReview(
  productId: string,
  reviewId: string,
  nextReviewCount: number,
  nextAvgRating: number,
  currentLikeCount: number
): Promise<boolean> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return false;
  const pid = sanitizeDocId(productId);
  const rid = sanitizeDocId(reviewId);
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'products', pid, 'reviews', rid));
    batch.set(
      doc(db, 'productStats', pid),
      {
        likeCount: Math.max(0, currentLikeCount),
        reviewCount: Math.max(0, nextReviewCount),
        avgRating: Math.min(5, Math.max(0, nextAvgRating)),
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );
    await batch.commit();
    return true;
  } catch (err) {
    logFirestoreWarning(err, OperationType.DELETE, `products/${pid}/reviews/${rid}`);
    return false;
  }
}

export async function fetchMyReviews(productIds: string[]): Promise<ProductReview[]> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return [];
  const uniqueIds = Array.from(new Set(productIds.map((id) => sanitizeDocId(id)).filter(Boolean))).slice(0, 25);
  if (uniqueIds.length === 0) return [];
  const results: ProductReview[] = [];
  await Promise.all(
    uniqueIds.map(async (pid) => {
      try {
        const snap = await getDocs(
          query(collection(db, 'products', pid, 'reviews'), where('userId', '==', user.uid), limit(10))
        );
        snap.forEach((d) => results.push(d.data() as ProductReview));
      } catch {
        // ignore individual review lookup errors
      }
    })
  );
  results.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  return results;
}

/* ==================== WISHLIST ==================== */

export async function fetchCloudWishlist(): Promise<string[] | null> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return null;
  try {
    const snap = await getDocs(query(collection(db, 'users', user.uid, 'wishlist'), limit(100)));
    return snap.docs.map((d) => d.id);
  } catch (err) {
    logFirestoreWarning(err, OperationType.LIST, `users/${user.uid}/wishlist`);
    return null;
  }
}

export async function toggleCloudWishlist(productId: string, nextSaved: boolean): Promise<boolean> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return false;
  const pid = sanitizeDocId(productId);
  const ref = doc(db, 'users', user.uid, 'wishlist', pid);
  try {
    if (nextSaved) {
      await setDoc(ref, { userId: user.uid, productId: pid, createdAt: new Date().toISOString() });
    } else {
      await deleteDoc(ref);
    }
    return true;
  } catch (err) {
    logFirestoreWarning(err, OperationType.WRITE, `users/${user.uid}/wishlist/${pid}`);
    return false;
  }
}

/* ==================== NOTIFICATIONS ==================== */

export async function broadcastStoreNotification(input: {
  title: string;
  message: string;
  type: StoreNotificationType;
  targetProductId?: string;
  imageUrl?: string;
}): Promise<boolean> {
  const user = auth.currentUser;
  if (!user || !isVerifiedAdminEmail(user)) return false;
  const id = sanitizeDocId(`notif-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`);
  const safeImage =
    input.imageUrl && input.imageUrl.length <= 400_000 ? input.imageUrl : undefined;
  const payload = stripUndefined({
    id,
    title: input.title.trim().slice(0, 120),
    message: input.message.trim().slice(0, 400),
    type: input.type,
    targetProductId: input.targetProductId ? sanitizeDocId(input.targetProductId) : undefined,
    imageUrl: safeImage,
    ownerId: user.uid,
    createdAt: new Date().toISOString(),
  });
  try {
    await setDoc(doc(db, 'notifications', id), payload);
    return true;
  } catch (err) {
    logFirestoreWarning(err, OperationType.WRITE, `notifications/${id}`);
    return false;
  }
}

export function subscribeCloudNotifications(
  onNotification: (notif: StoreNotification, isInitial: boolean) => void
): () => void {
  // Fetch latest notifications once (saves continuous real-time units)
  let disposed = false;
  void getDocs(query(collection(db, 'notifications'), limit(6)))
    .then((snap) => {
      if (disposed) return;
      const list: StoreNotification[] = [];
      snap.forEach((d) => list.push(d.data() as StoreNotification));
      list.sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''));
      for (const n of list) onNotification(n, true);
    })
    .catch((err) => logFirestoreWarning(err, OperationType.LIST, 'notifications'));
  return () => {
    disposed = true;
  };
}

/* ==================== WALLETS ==================== */

export async function fetchWallet(userId?: string): Promise<WalletRecord | null> {
  const uid = userId || auth.currentUser?.uid;
  if (!uid || !auth.currentUser?.emailVerified) return null;
  const cleanUid = sanitizeDocId(uid);
  try {
    const snap = await getDoc(doc(db, 'wallets', cleanUid));
    if (!snap.exists()) return null;
    return snap.data() as WalletRecord;
  } catch (err) {
    logFirestoreWarning(err, OperationType.GET, `wallets/${cleanUid}`);
    return null;
  }
}

export async function creditWallet(
  targetUserId: string,
  amountInr: number,
  meta?: { email?: string; displayName?: string }
): Promise<WalletRecord | null> {
  const user = auth.currentUser;
  if (!user || !isVerifiedAdminEmail(user) || amountInr <= 0) return null;
  const cleanUid = sanitizeDocId(targetUserId);
  const existing = await fetchWallet(cleanUid);
  const nowIso = new Date().toISOString();
  const next: WalletRecord = {
    userId: cleanUid,
    email: meta?.email || existing?.email || '',
    displayName: meta?.displayName || existing?.displayName || '',
    balanceInr: (existing?.balanceInr || 0) + Math.round(amountInr),
    totalEarnedInr: (existing?.totalEarnedInr || 0) + Math.round(amountInr),
    totalWithdrawnInr: existing?.totalWithdrawnInr || 0,
    updatedAt: nowIso,
  };
  try {
    await setDoc(doc(db, 'wallets', cleanUid), next);
    return next;
  } catch (err) {
    logFirestoreWarning(err, OperationType.WRITE, `wallets/${cleanUid}`);
    return null;
  }
}

export async function deductWalletForOrder(amountInr: number): Promise<WalletRecord | null> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified || amountInr <= 0) return null;
  const existing = await fetchWallet(user.uid);
  if (!existing || existing.balanceInr <= 0) return null;
  const deduct = Math.min(existing.balanceInr, Math.round(amountInr));
  const next: WalletRecord = {
    ...existing,
    balanceInr: Math.max(0, existing.balanceInr - deduct),
    updatedAt: new Date().toISOString(),
  };
  try {
    await setDoc(doc(db, 'wallets', user.uid), next);
    return next;
  } catch (err) {
    logFirestoreWarning(err, OperationType.UPDATE, `wallets/${user.uid}`);
    return null;
  }
}

/* ==================== REFERRALS ==================== */

export async function registerPendingReferral(
  referrerId: string,
  rewardAmountInr: number
): Promise<boolean> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return false;
  const cleanReferrer = sanitizeDocId(referrerId);
  const cleanReferred = sanitizeDocId(user.uid);
  if (!cleanReferrer || cleanReferrer === cleanReferred) return false;
  const refDoc = doc(db, 'referrals', cleanReferred);
  try {
    const existing = await getDoc(refDoc);
    if (existing.exists()) return false;
    const nowIso = new Date().toISOString();
    const record: ReferralRecord = {
      id: cleanReferred,
      referrerId: cleanReferrer,
      referrerName: 'Friend',
      referrerEmail: '',
      referredUserId: cleanReferred,
      referredName: (user.displayName || user.email?.split('@')[0] || 'Customer').slice(0, 100),
      referredEmail: (user.email || '').slice(0, 120),
      status: 'Pending',
      rewardAmountInr: Math.max(0, Math.round(rewardAmountInr)),
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    await setDoc(refDoc, record);
    return true;
  } catch (err) {
    logFirestoreWarning(err, OperationType.CREATE, `referrals/${cleanReferred}`);
    return false;
  }
}

export async function markReferralProcessingOnOrder(orderNumber: string): Promise<boolean> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return false;
  const cleanReferred = sanitizeDocId(user.uid);
  const refDoc = doc(db, 'referrals', cleanReferred);
  try {
    const snap = await getDoc(refDoc);
    if (!snap.exists()) return false;
    const data = snap.data() as ReferralRecord;
    if (data.status !== 'Pending') return false;
    await updateDoc(refDoc, {
      status: 'Processing',
      orderNumber: sanitizeDocId(orderNumber),
      updatedAt: new Date().toISOString(),
    });
    return true;
  } catch (err) {
    logFirestoreWarning(err, OperationType.UPDATE, `referrals/${cleanReferred}`);
    return false;
  }
}

export async function fetchMyReferrals(): Promise<ReferralRecord[]> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return [];
  try {
    const q = query(collection(db, 'referrals'), where('referrerId', '==', user.uid), limit(100));
    const snap = await getDocs(q);
    const list: ReferralRecord[] = [];
    snap.forEach((d) => list.push(d.data() as ReferralRecord));
    list.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    return list;
  } catch (err) {
    logFirestoreWarning(err, OperationType.LIST, 'referrals');
    return [];
  }
}

export async function fetchAllReferrals(): Promise<ReferralRecord[]> {
  const user = auth.currentUser;
  if (!user || !isVerifiedAdminEmail(user)) return [];
  try {
    const snap = await getDocs(query(collection(db, 'referrals'), limit(200)));
    const list: ReferralRecord[] = [];
    snap.forEach((d) => list.push(d.data() as ReferralRecord));
    list.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    return list;
  } catch (err) {
    logFirestoreWarning(err, OperationType.LIST, 'referrals');
    return [];
  }
}

export async function attachDeliveryToReferral(orderNumber: string, deliveredAtIso: string): Promise<void> {
  const user = auth.currentUser;
  if (!user || !isVerifiedAdminEmail(user)) return;
  try {
    const q = query(collection(db, 'referrals'), where('orderNumber', '==', sanitizeDocId(orderNumber)), limit(1));
    const snap = await getDocs(q);
    if (snap.empty) return;
    await updateDoc(doc(db, 'referrals', snap.docs[0].id), {
      orderDeliveredAt: deliveredAtIso,
      updatedAt: new Date().toISOString(),
    });
  } catch (err) {
    logFirestoreWarning(err, OperationType.UPDATE, 'referrals');
  }
}

export async function approveAndCreditReferral(ref: ReferralRecord): Promise<boolean> {
  const user = auth.currentUser;
  if (!user || !isVerifiedAdminEmail(user)) return false;
  try {
    const nowIso = new Date().toISOString();
    await updateDoc(doc(db, 'referrals', sanitizeDocId(ref.id)), {
      status: 'Completed',
      creditedAt: nowIso,
      updatedAt: nowIso,
    });
    await creditWallet(ref.referrerId, ref.rewardAmountInr, {
      email: ref.referrerEmail,
      displayName: ref.referrerName,
    });
    return true;
  } catch (err) {
    logFirestoreWarning(err, OperationType.UPDATE, `referrals/${ref.id}`);
    return false;
  }
}

/* ==================== WITHDRAWALS ==================== */

export async function createWithdrawalRequest(input: {
  amountInr: number;
  payoutMethod: 'UPI' | 'Bank';
  payoutDetails: string;
  country?: string;
  bankDetails?: {
    country: string;
    bankAccountHolder: string;
    bankName: string;
    accountNumber: string;
    ifscCode: string;
    upiId?: string;
  };
}): Promise<{ ok: boolean; error?: string; request?: WithdrawalRequest; wallet?: WalletRecord | null }> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    return { ok: false, error: 'Please sign in with Google first.' };
  }
  const amount = Math.round(Number(input.amountInr) || 0);
  if (amount < 1) return { ok: false, error: 'Enter a valid withdrawal amount.' };
  const wallet = await fetchWallet(user.uid);
  if (!wallet || wallet.balanceInr < amount) {
    return { ok: false, error: 'Insufficient wallet balance.' };
  }
  const nowIso = new Date().toISOString();
  const id = sanitizeDocId(`wd-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`);
  const reqPayload: WithdrawalRequest = stripUndefined({
    id,
    userId: user.uid,
    userName: (user.displayName || user.email?.split('@')[0] || 'Customer').slice(0, 100),
    userEmail: (user.email || '').slice(0, 120),
    amountInr: amount,
    payoutMethod: input.payoutMethod,
    payoutDetails: input.payoutDetails.trim().slice(0, 400),
    country: input.country,
    bankDetails: input.bankDetails,
    status: 'Pending',
    createdAt: nowIso,
    updatedAt: nowIso,
  }) as unknown as WithdrawalRequest;
  const nextWallet: WalletRecord = {
    ...wallet,
    balanceInr: wallet.balanceInr - amount,
    updatedAt: nowIso,
  };
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'withdrawals', id), reqPayload);
    batch.set(doc(db, 'wallets', user.uid), nextWallet);
    await batch.commit();
    return { ok: true, request: reqPayload, wallet: nextWallet };
  } catch (err) {
    logFirestoreWarning(err, OperationType.WRITE, `withdrawals/${id}`);
    return { ok: false, error: formatFirestoreUserError(err, 'Could not submit withdrawal.') };
  }
}

export async function fetchMyWithdrawals(): Promise<WithdrawalRequest[]> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return [];
  try {
    const snap = await getDocs(
      query(collection(db, 'withdrawals'), where('userId', '==', user.uid), limit(100))
    );
    const list: WithdrawalRequest[] = [];
    snap.forEach((d) => list.push(d.data() as WithdrawalRequest));
    list.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    return list;
  } catch (err) {
    logFirestoreWarning(err, OperationType.LIST, 'withdrawals');
    return [];
  }
}

export async function fetchAllWithdrawals(): Promise<WithdrawalRequest[]> {
  const user = auth.currentUser;
  if (!user || !isVerifiedAdminEmail(user)) return [];
  try {
    const snap = await getDocs(query(collection(db, 'withdrawals'), limit(200)));
    const list: WithdrawalRequest[] = [];
    snap.forEach((d) => list.push(d.data() as WithdrawalRequest));
    list.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    return list;
  } catch (err) {
    logFirestoreWarning(err, OperationType.LIST, 'withdrawals');
    return [];
  }
}

export function subscribeAllWithdrawals(
  onUpdate: (list: WithdrawalRequest[]) => void
): () => void {
  const user = auth.currentUser;
  if (!user || !isVerifiedAdminEmail(user)) return () => {};
  let disposed = false;
  void fetchAllWithdrawals().then((list) => {
    if (!disposed) onUpdate(list);
  });
  return () => {
    disposed = true;
  };
}

export async function updateWithdrawalStatus(
  req: WithdrawalRequest,
  nextStatus: WithdrawalStatus,
  adminNote?: string
): Promise<boolean> {
  const user = auth.currentUser;
  if (!user || !isVerifiedAdminEmail(user)) return false;
  const nowIso = new Date().toISOString();
  const cleanNote = (adminNote || '').trim().slice(0, 300);
  try {
    const wallet = await fetchWallet(req.userId);
    const batch = writeBatch(db);
    batch.update(
      doc(db, 'withdrawals', sanitizeDocId(req.id)),
      stripUndefined({ status: nextStatus, adminNote: cleanNote || undefined, updatedAt: nowIso })
    );
    if (wallet) {
      if (nextStatus === 'Paid') {
        batch.update(doc(db, 'wallets', sanitizeDocId(req.userId)), {
          totalWithdrawnInr: (wallet.totalWithdrawnInr || 0) + req.amountInr,
          updatedAt: nowIso,
        });
      } else if (nextStatus === 'Rejected') {
        batch.update(doc(db, 'wallets', sanitizeDocId(req.userId)), {
          balanceInr: (wallet.balanceInr || 0) + req.amountInr,
          updatedAt: nowIso,
        });
      }
    }
    await batch.commit();
    return true;
  } catch (err) {
    logFirestoreWarning(err, OperationType.UPDATE, `withdrawals/${req.id}`);
    return false;
  }
}

/* ==================== RESELLER ORDERS ==================== */

export async function createResellerOrdersForOrder(
  orderNumber: string,
  buyerName: string,
  entries: Array<{
    resellerId: string;
    resellerName?: string;
    resellerEmail?: string;
    productId: string;
    productName: string;
    variant?: string;
    quantity: number;
    baseUnitPriceInr: number;
    marginPerUnitInr: number;
  }>
): Promise<number> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified || entries.length === 0) return 0;
  const nowIso = new Date().toISOString();
  const cleanOrderNum = sanitizeDocId(orderNumber);
  let created = 0;
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    const resellerId = sanitizeDocId(e.resellerId);
    const qty = Math.min(50, Math.max(1, Math.floor(e.quantity)));
    const marginPerUnit = Math.min(50000, Math.max(1, Math.round(e.marginPerUnitInr)));
    const totalMargin = Math.min(100000, marginPerUnit * qty);
    const id = sanitizeDocId(`rs-${cleanOrderNum}-${i}`);
    const payload = stripUndefined({
      id,
      resellerId,
      resellerName: e.resellerName?.slice(0, 100),
      resellerEmail: e.resellerEmail?.slice(0, 120),
      buyerId: user.uid,
      buyerName: buyerName.slice(0, 100),
      orderNumber: cleanOrderNum,
      productId: sanitizeDocId(e.productId),
      productName: e.productName.slice(0, 160),
      variant: e.variant?.slice(0, 100),
      quantity: qty,
      baseUnitPriceInr: Math.max(0, Math.round(e.baseUnitPriceInr)),
      marginPerUnitInr: marginPerUnit,
      totalMarginInr: totalMargin,
      status: 'Pending',
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    try {
      await setDoc(doc(db, 'resellerOrders', id), payload);
      created += 1;
    } catch (err) {
      logFirestoreWarning(err, OperationType.CREATE, `resellerOrders/${id}`);
    }
  }
  return created;
}

export async function fetchMyResellerOrders(): Promise<ResellerOrderRecord[]> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return [];
  try {
    const snap = await getDocs(
      query(collection(db, 'resellerOrders'), where('resellerId', '==', user.uid), limit(100))
    );
    const list: ResellerOrderRecord[] = [];
    snap.forEach((d) => list.push(d.data() as ResellerOrderRecord));
    list.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    return list;
  } catch (err) {
    logFirestoreWarning(err, OperationType.LIST, 'resellerOrders');
    return [];
  }
}

export async function fetchAllResellerOrders(): Promise<ResellerOrderRecord[]> {
  const user = auth.currentUser;
  if (!user || !isVerifiedAdminEmail(user)) return [];
  try {
    const snap = await getDocs(query(collection(db, 'resellerOrders'), limit(200)));
    const list: ResellerOrderRecord[] = [];
    snap.forEach((d) => list.push(d.data() as ResellerOrderRecord));
    list.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    return list;
  } catch (err) {
    logFirestoreWarning(err, OperationType.LIST, 'resellerOrders');
    return [];
  }
}

export async function attachDeliveryToResellerOrders(
  orderNumber: string,
  deliveredAtIso: string
): Promise<void> {
  const user = auth.currentUser;
  if (!user || !isVerifiedAdminEmail(user)) return;
  try {
    const snap = await getDocs(
      query(collection(db, 'resellerOrders'), where('orderNumber', '==', sanitizeDocId(orderNumber)), limit(20))
    );
    const eligibleAt = new Date(new Date(deliveredAtIso).getTime() + SEVEN_DAYS_MS).toISOString();
    const nowIso = new Date().toISOString();
    await Promise.all(
      snap.docs.map((d) =>
        updateDoc(doc(db, 'resellerOrders', d.id), {
          orderDeliveredAt: deliveredAtIso,
          eligibleAt,
          status: 'Processing',
          updatedAt: nowIso,
        })
      )
    );
  } catch (err) {
    logFirestoreWarning(err, OperationType.UPDATE, 'resellerOrders');
  }
}

export async function cancelResellerOrdersForOrder(orderNumber: string): Promise<void> {
  const user = auth.currentUser;
  if (!user || !isVerifiedAdminEmail(user)) return;
  try {
    const snap = await getDocs(
      query(collection(db, 'resellerOrders'), where('orderNumber', '==', sanitizeDocId(orderNumber)), limit(20))
    );
    const nowIso = new Date().toISOString();
    await Promise.all(
      snap.docs.map((d) =>
        updateDoc(doc(db, 'resellerOrders', d.id), { status: 'Cancelled', updatedAt: nowIso })
      )
    );
  } catch (err) {
    logFirestoreWarning(err, OperationType.UPDATE, 'resellerOrders');
  }
}

export async function creditResellerOrderMargin(rec: ResellerOrderRecord): Promise<boolean> {
  const user = auth.currentUser;
  if (!user || !isVerifiedAdminEmail(user)) return false;
  try {
    const nowIso = new Date().toISOString();
    await updateDoc(doc(db, 'resellerOrders', sanitizeDocId(rec.id)), {
      status: 'Credited',
      creditedAt: nowIso,
      updatedAt: nowIso,
    });
    await creditWallet(rec.resellerId, rec.totalMarginInr, {
      email: rec.resellerEmail,
      displayName: rec.resellerName,
    });
    return true;
  } catch (err) {
    logFirestoreWarning(err, OperationType.UPDATE, `resellerOrders/${rec.id}`);
    return false;
  }
}

export async function autoCreditEligibleResellerMargins(): Promise<number> {
  const user = auth.currentUser;
  if (!user || !isVerifiedAdminEmail(user)) return 0;
  const all = await fetchAllResellerOrders();
  const nowMs = Date.now();
  let count = 0;
  for (const rec of all) {
    if (rec.status !== 'Processing' || !rec.eligibleAt) continue;
    if (new Date(rec.eligibleAt).getTime() <= nowMs) {
      const ok = await creditResellerOrderMargin(rec);
      if (ok) count += 1;
    }
  }
  return count;
}

/* ==================== USER PROFILES & BANK LOCKS ==================== */

function simpleHexHash(raw: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x811c9dc5 ^ 0x9e3779b9;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

export async function buildBankLockId(country: string, accountNumber: string): Promise<string> {
  const clean = `${country.trim().toUpperCase()}|${accountNumber.replace(/[^a-zA-Z0-9]/g, '').toUpperCase()}`;
  return `bank_${simpleHexHash(clean)}`;
}

export async function buildUpiLockId(upiId: string): Promise<string> {
  return `upi_${simpleHexHash(upiId.trim().toLowerCase())}`;
}

export async function upsertMyUserProfile(country?: string): Promise<UserProfileRecord | null> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return null;
  const uid = sanitizeDocId(user.uid);
  const ref = doc(db, 'userProfiles', uid);
  const nowIso = new Date().toISOString();
  try {
    const existingSnap = await getDoc(ref);
    const existing = existingSnap.exists() ? (existingSnap.data() as Partial<UserProfileRecord>) : null;
    const payload: UserProfileRecord = stripUndefined({
      userId: uid,
      displayName: (user.displayName || user.email?.split('@')[0] || 'Customer').slice(0, 100),
      email: (user.email || '').slice(0, 120),
      photoURL: user.photoURL && user.photoURL.length <= 500 ? user.photoURL : undefined,
      country: country || existing?.country,
      joinedAt: existing?.joinedAt || nowIso,
      lastSeenAt: nowIso,
      payoutCountry: existing?.payoutCountry,
      payoutMethod: existing?.payoutMethod,
      savedUpiId: existing?.savedUpiId,
      savedBankDetails: existing?.savedBankDetails,
      updatedAt: nowIso,
    }) as unknown as UserProfileRecord;
    await setDoc(ref, payload, { merge: true });
    return { ...existing, ...payload } as UserProfileRecord;
  } catch (err) {
    logFirestoreWarning(err, OperationType.WRITE, `userProfiles/${uid}`);
    return null;
  }
}

export async function fetchMyUserProfile(): Promise<UserProfileRecord | null> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return null;
  const uid = sanitizeDocId(user.uid);
  try {
    const snap = await getDoc(doc(db, 'userProfiles', uid));
    return snap.exists() ? (snap.data() as UserProfileRecord) : null;
  } catch (err) {
    logFirestoreWarning(err, OperationType.GET, `userProfiles/${uid}`);
    return null;
  }
}

export async function fetchAllUserProfiles(): Promise<UserProfileRecord[]> {
  const user = auth.currentUser;
  if (!user || !isVerifiedAdminEmail(user)) return [];
  try {
    const snap = await getDocs(query(collection(db, 'userProfiles'), limit(300)));
    const list: UserProfileRecord[] = [];
    snap.forEach((d) => list.push(d.data() as UserProfileRecord));
    list.sort((a, b) => (b.lastSeenAt || '').localeCompare(a.lastSeenAt || ''));
    return list;
  } catch (err) {
    logFirestoreWarning(err, OperationType.LIST, 'userProfiles');
    return [];
  }
}

export function subscribeAllUserProfiles(
  onUpdate: (list: UserProfileRecord[]) => void
): () => void {
  const user = auth.currentUser;
  if (!user || !isVerifiedAdminEmail(user)) return () => {};
  let disposed = false;
  void fetchAllUserProfiles().then((list) => {
    if (!disposed) onUpdate(list);
  });
  return () => {
    disposed = true;
  };
}

export async function verifyAndClaimBankPayout(input: {
  country: string;
  method: 'UPI' | 'Bank';
  bankDetails?: SavedBankDetails;
  upiId?: string;
}): Promise<{ ok: boolean; error?: string; lockIds?: string[] }> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    return { ok: false, error: 'Please sign in with Google first.' };
  }
  const uid = sanitizeDocId(user.uid);
  const locks: Array<{ id: string; type: 'bank' | 'upi' }> = [];
  if (input.method === 'UPI' && input.upiId) {
    locks.push({ id: await buildUpiLockId(input.upiId), type: 'upi' });
  }
  if (input.bankDetails?.accountNumber) {
    locks.push({ id: await buildBankLockId(input.country, input.bankDetails.accountNumber), type: 'bank' });
  }
  if (input.bankDetails?.upiId) {
    locks.push({ id: await buildUpiLockId(input.bankDetails.upiId), type: 'upi' });
  }
  const nowIso = new Date().toISOString();
  try {
    for (const lock of locks) {
      const snap = await getDoc(doc(db, 'bankAccountLocks', lock.id));
      if (snap.exists() && snap.data().ownerId !== uid) {
        return {
          ok: false,
          error: 'This bank account or UPI ID is already registered to another account.',
        };
      }
    }
    for (const lock of locks) {
      const snap = await getDoc(doc(db, 'bankAccountLocks', lock.id));
      if (!snap.exists()) {
        await setDoc(doc(db, 'bankAccountLocks', lock.id), {
          id: lock.id,
          ownerId: uid,
          type: lock.type,
          country: input.country.slice(0, 12),
          createdAt: nowIso,
          updatedAt: nowIso,
        });
      }
    }
    return { ok: true, lockIds: locks.map((l) => l.id) };
  } catch (err) {
    logFirestoreWarning(err, OperationType.WRITE, 'bankAccountLocks');
    return { ok: false, error: formatFirestoreUserError(err, 'Could not verify payout details.') };
  }
}

export async function saveMyProfileBankDetails(input: {
  country: string;
  method: 'UPI' | 'Bank';
  bankDetails?: SavedBankDetails;
  upiId?: string;
}): Promise<{ ok: boolean; error?: string; profile?: UserProfileRecord | null }> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    return { ok: false, error: 'Please sign in with Google first.' };
  }
  const claimRes = await verifyAndClaimBankPayout(input);
  if (!claimRes.ok) return { ok: false, error: claimRes.error };
  const uid = sanitizeDocId(user.uid);
  const nowIso = new Date().toISOString();
  try {
    const patch = stripUndefined({
      userId: uid,
      payoutCountry: input.country.slice(0, 12),
      payoutMethod: input.method,
      savedUpiId: input.upiId?.trim().slice(0, 120),
      savedBankDetails: input.bankDetails,
      updatedAt: nowIso,
    });
    await setDoc(doc(db, 'userProfiles', uid), patch, { merge: true });
    const updated = await fetchMyUserProfile();
    return { ok: true, profile: updated };
  } catch (err) {
    logFirestoreWarning(err, OperationType.UPDATE, `userProfiles/${uid}`);
    return { ok: false, error: 'Could not save payout details.' };
  }
}

/* ==================== RESELLER COD BLOCKS ==================== */

export async function isResellerBlocked(resellerId: string): Promise<boolean> {
  const cleanId = sanitizeDocId(resellerId);
  try {
    const snap = await getDoc(doc(db, 'resellerBlocks', cleanId));
    return snap.exists() && Boolean(snap.data()?.blocked);
  } catch {
    return false;
  }
}

export async function fetchAllResellerBlocks(): Promise<Record<string, ResellerBlockRecord>> {
  const user = auth.currentUser;
  if (!user || !isVerifiedAdminEmail(user)) return {};
  try {
    const snap = await getDocs(query(collection(db, 'resellerBlocks'), limit(300)));
    const map: Record<string, ResellerBlockRecord> = {};
    snap.forEach((d) => {
      map[d.id] = d.data() as ResellerBlockRecord;
    });
    return map;
  } catch (err) {
    logFirestoreWarning(err, OperationType.LIST, 'resellerBlocks');
    return {};
  }
}

export async function setResellerBlockedStatus(
  targetUserId: string,
  blocked: boolean,
  reason?: string
): Promise<boolean> {
  const user = auth.currentUser;
  if (!user || !isVerifiedAdminEmail(user)) return false;
  const cleanId = sanitizeDocId(targetUserId);
  const nowIso = new Date().toISOString();
  const cleanReason = (reason || '').trim().slice(0, 240);
  try {
    const batch = writeBatch(db);
    batch.set(
      doc(db, 'resellerBlocks', cleanId),
      stripUndefined({
        resellerId: cleanId,
        blocked,
        reason: cleanReason || undefined,
        updatedAt: nowIso,
      })
    );
    batch.set(
      doc(db, 'userProfiles', cleanId),
      stripUndefined({
        userId: cleanId,
        resellerBlocked: blocked,
        resellerBlockedAt: blocked ? nowIso : undefined,
        resellerBlockReason: blocked ? cleanReason || undefined : undefined,
        updatedAt: nowIso,
      }),
      { merge: true }
    );
    await batch.commit();
    return true;
  } catch (err) {
    logFirestoreWarning(err, OperationType.WRITE, `resellerBlocks/${cleanId}`);
    return false;
  }
}

/* ==================== SAVED DELIVERY ADDRESSES ==================== */

export function buildSavedAddressId(customer: CustomerDetails): string {
  const key = [
    (customer.country || 'IN').trim().toUpperCase(),
    customer.fullName.trim().toLowerCase().replace(/\s+/g, ' '),
    customer.phone.replace(/[^\d+]/g, ''),
    customer.address.trim().toLowerCase().replace(/\s+/g, ' '),
    customer.city.trim().toLowerCase().replace(/\s+/g, ' '),
    customer.state.trim().toLowerCase().replace(/\s+/g, ' '),
    customer.pincode.trim().toUpperCase().replace(/\s+/g, ''),
  ].join('|');
  return `addr_${simpleHexHash(key)}`;
}

export async function fetchCloudSavedAddresses(): Promise<SavedAddressRecord[] | null> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return null;
  try {
    const snap = await getDocs(query(collection(db, 'users', user.uid, 'addresses'), limit(20)));
    const list: SavedAddressRecord[] = [];
    snap.forEach((docSnap) => {
      const data = docSnap.data() as SavedAddressRecord;
      if (data && data.id && data.address && data.city && data.pincode) list.push(data);
    });
    list.sort((a, b) => (b.lastUsedAt || b.updatedAt || '').localeCompare(a.lastUsedAt || a.updatedAt || ''));
    return list;
  } catch (err) {
    logFirestoreWarning(err, OperationType.LIST, `users/${user.uid}/addresses`);
    return null;
  }
}

export async function saveCloudSavedAddress(
  customer: CustomerDetails
): Promise<SavedAddressRecord | null> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return null;
  const id = sanitizeDocId(buildSavedAddressId(customer));
  const ref = doc(db, 'users', user.uid, 'addresses', id);
  const nowIso = new Date().toISOString();
  try {
    const existingSnap = await getDoc(ref);
    const createdAt = existingSnap.exists()
      ? (existingSnap.data() as Partial<SavedAddressRecord>).createdAt || nowIso
      : nowIso;
    const payload: SavedAddressRecord = stripUndefined({
      id,
      userId: user.uid,
      fullName: customer.fullName.trim().slice(0, 120),
      email: (customer.email || '').trim().slice(0, 160),
      phone: customer.phone.replace(/[^\d+]/g, '').slice(0, 32),
      country: (customer.country || 'IN').trim().toUpperCase().slice(0, 12),
      address: customer.address.trim().slice(0, 400),
      landmark: customer.landmark?.trim().slice(0, 200) || undefined,
      city: customer.city.trim().slice(0, 100),
      state: customer.state.trim().slice(0, 100),
      pincode: customer.pincode.trim().slice(0, 20),
      createdAt,
      updatedAt: nowIso,
      lastUsedAt: nowIso,
    }) as unknown as SavedAddressRecord;
    await setDoc(ref, payload);
    return payload;
  } catch (err) {
    logFirestoreWarning(err, OperationType.WRITE, `users/${user.uid}/addresses/${id}`);
    return null;
  }
}

export async function deleteCloudSavedAddress(addressId: string): Promise<boolean> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return false;
  const aid = sanitizeDocId(addressId);
  try {
    await deleteDoc(doc(db, 'users', user.uid, 'addresses', aid));
    return true;
  } catch (err) {
    logFirestoreWarning(err, OperationType.DELETE, `users/${user.uid}/addresses/${aid}`);
    return false;
  }
}

/* ==================== SHORT LINKS ==================== */

export interface ShortLinkRecord {
  code: string;
  ownerId: string;
  productId: string;
  resellerId?: string;
  marginInr?: number;
  resellerName?: string;
  createdAt: string;
}

const SHORT_CODE_CHARS = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

function generateShortCode(length = 6): string {
  const bytes = new Uint8Array(length);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(bytes)
    .map((b) => SHORT_CODE_CHARS[b % SHORT_CODE_CHARS.length])
    .join('');
}

export function isValidShortCodeFormat(code: string): boolean {
  return /^[a-zA-Z0-9]{4,16}$/.test(code);
}

export async function createShortLink(input: {
  productId: string;
  resellerId?: string;
  marginInr?: number;
  resellerName?: string;
}): Promise<string | null> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return null;
  const cleanProductId = sanitizeDocId(input.productId);
  const isResell = Boolean(
    input.resellerId &&
      input.resellerId === user.uid &&
      typeof input.marginInr === 'number' &&
      Number.isFinite(input.marginInr) &&
      input.marginInr >= 1
  );
  for (let attempt = 0; attempt < 3; attempt++) {
    const code = generateShortCode(6);
    const ref = doc(db, 'shortLinks', code);
    try {
      const existing = await getDoc(ref);
      if (existing.exists()) continue;
      const payload = stripUndefined({
        code,
        ownerId: user.uid,
        productId: cleanProductId,
        ...(isResell ? { resellerId: user.uid, marginInr: Math.min(50000, Math.round(input.marginInr!)) } : {}),
        ...(isResell && input.resellerName ? { resellerName: input.resellerName.trim().slice(0, 80) } : {}),
        createdAt: new Date().toISOString(),
      });
      await setDoc(ref, payload);
      return code;
    } catch (err) {
      logFirestoreWarning(err, OperationType.CREATE, `shortLinks/${code}`);
      if (isQuotaError(err)) return null;
    }
  }
  return null;
}

export async function resolveShortLink(code: string): Promise<ShortLinkRecord | null> {
  const clean = code.trim();
  if (!isValidShortCodeFormat(clean)) return null;
  try {
    const snap = await getDoc(doc(db, 'shortLinks', clean));
    if (!snap.exists()) return null;
    const data = snap.data() as Partial<ShortLinkRecord>;
    if (!data || typeof data.productId !== 'string' || !data.productId.trim()) return null;
    return {
      code: typeof data.code === 'string' ? data.code : clean,
      ownerId: typeof data.ownerId === 'string' ? data.ownerId : '',
      productId: data.productId.trim(),
      resellerId: typeof data.resellerId === 'string' ? data.resellerId : undefined,
      marginInr:
        typeof data.marginInr === 'number' && Number.isFinite(data.marginInr) ? data.marginInr : undefined,
      resellerName: typeof data.resellerName === 'string' ? data.resellerName : undefined,
      createdAt: typeof data.createdAt === 'string' ? data.createdAt : '',
    };
  } catch (err) {
    logFirestoreWarning(err, OperationType.GET, `shortLinks/${clean}`);
    return null;
  }
}
