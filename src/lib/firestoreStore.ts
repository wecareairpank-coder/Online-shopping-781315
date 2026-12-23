import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  where,
  writeBatch,
  getDoc,
} from 'firebase/firestore';
import {
  auth,
  db,
  isVerifiedAdminEmail,
  logFirestoreWarning,
  OperationType,
} from './firebase';
import type {
  OrderRecord,
  Product,
  ProductReview,
  ProductStats,
  ReferralRecord,
  ResellerOrderRecord,
  StoreNotification,
  StoreNotificationType,
  StoreSettings,
  WalletRecord,
  WithdrawalRequest,
  WithdrawalStatus,
} from '../types';
import {
  sanitizeVariantImageIndex,
  sanitizeVariantImageIndices,
} from '../utils/variantAndDelivery';
import { isSafeImageUrl } from '../catalog/pricing';

const SETTINGS_DOC_ID = 'storeConfig';

export function sanitizeDocId(raw: string): string {
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 120);
  return cleaned || `item-${Date.now()}`;
}

/**
 * Compress a data URL image so a Firestore product document always stays safely under 1 MB.
 * External HTTPS URLs and local asset paths are returned untouched.
 */
async function compressDataUrlForFirestore(
  dataUrl: string,
  maxWidth = 1080,
  quality = 0.78
): Promise<string> {
  if (!dataUrl.startsWith('data:image/')) return dataUrl;
  if (dataUrl.length <= 220_000) return dataUrl;
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxWidth / Math.max(1, img.width));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(dataUrl.slice(0, 390_000));
        return;
      }
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      let out = canvas.toDataURL('image/jpeg', quality);
      if (out.length > 350_000) {
        out = canvas.toDataURL('image/jpeg', 0.62);
      }
      resolve(out);
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

function stripUndefined<T extends Record<string, unknown>>(obj: T): Record<string, unknown> {
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) {
      clean[k] = v;
    }
  }
  return clean;
}

export async function fetchCloudCatalog(): Promise<Product[] | null> {
  try {
    const q = query(collection(db, 'products'), limit(100));
    const snap = await getDocs(q);
    if (snap.empty) return null;
    const list: Product[] = [];
    snap.forEach((docSnap) => {
      const data = docSnap.data() as Product;
      if (data && data.id && data.name) {
        list.push(data);
      }
    });
    return list.length > 0 ? list : null;
  } catch (err) {
    logFirestoreWarning(err, OperationType.LIST, 'products');
    return null;
  }
}

/**
 * Subscribe to live product changes in Firestore.
 * First snapshot only seeds the current list; subsequent added documents are reported in `newlyAdded`.
 */
export function subscribeCloudProducts(
  onUpdate: (products: Product[], newlyAdded: Product[]) => void
): () => void {
  let initialized = false;
  const seenIds = new Set<string>();
  const q = query(collection(db, 'products'), limit(100));

  return onSnapshot(
    q,
    (snap) => {
      const list: Product[] = [];
      snap.forEach((docSnap) => {
        const data = docSnap.data() as Product;
        if (data && data.id && data.name) {
          list.push(data);
        }
      });

      if (!initialized) {
        for (const p of list) seenIds.add(p.id);
        initialized = true;
        if (list.length > 0) {
          onUpdate(list, []);
        }
        return;
      }

      const newlyAdded: Product[] = [];
      for (const change of snap.docChanges()) {
        if (change.type === 'added') {
          const data = change.doc.data() as Product;
          if (data && data.id && data.name && !seenIds.has(data.id)) {
            newlyAdded.push(data);
          }
        }
      }
      for (const p of list) seenIds.add(p.id);
      onUpdate(list, newlyAdded);
    },
    (err) => {
      logFirestoreWarning(err, OperationType.LIST, 'products');
    }
  );
}

export async function fetchCloudSettings(): Promise<Partial<StoreSettings> | null> {
  try {
    const snap = await getDoc(doc(db, 'settings', SETTINGS_DOC_ID));
    if (!snap.exists()) return null;
    return snap.data() as Partial<StoreSettings>;
  } catch (err) {
    logFirestoreWarning(err, OperationType.GET, `settings/${SETTINGS_DOC_ID}`);
    return null;
  }
}

export function subscribeCloudSettings(
  onUpdate: (settings: Partial<StoreSettings>) => void
): () => void {
  return onSnapshot(
    doc(db, 'settings', SETTINGS_DOC_ID),
    (snap) => {
      if (!snap.exists()) return;
      onUpdate(snap.data() as Partial<StoreSettings>);
    },
    (err) => {
      logFirestoreWarning(err, OperationType.GET, `settings/${SETTINGS_DOC_ID}`);
    }
  );
}

export async function saveCloudProduct(product: Product): Promise<boolean> {
  const user = auth.currentUser;
  if (!user || !isVerifiedAdminEmail(user)) return false;
  const id = sanitizeDocId(product.id);

  // Reserve room inside Firestore's 1 MB doc limit when an inline data:video/ clip is attached
  const rawVideo = typeof product.videoUrl === 'string' ? product.videoUrl.trim() : '';
  const safeVideo =
    rawVideo &&
    ((rawVideo.startsWith('data:video/') && rawVideo.length <= 750_000) ||
      rawVideo.startsWith('./assets/') ||
      rawVideo.startsWith('/assets/') ||
      rawVideo.startsWith('https://') ||
      rawVideo.startsWith('http://'))
      ? rawVideo
      : undefined;
  const videoBytes = safeVideo && safeVideo.startsWith('data:') ? safeVideo.length : 0;
  const maxInlineImageBytes = Math.max(120_000, 860_000 - videoBytes);

  const rawImages =
    Array.isArray(product.images) && product.images.length > 0
      ? product.images
      : product.imageUrl
        ? [product.imageUrl]
        : [];
  const validRawImages = rawImages
    .filter((img): img is string => typeof img === 'string' && isSafeImageUrl(img))
    .slice(0, 15);
  const safeImages: string[] = [];
  let runningBytes = 0;
  const maxWidth =
    videoBytes > 300_000
      ? 600
      : validRawImages.length > 10
        ? 600
        : validRawImages.length > 6
          ? 720
          : 1080;
  const quality =
    videoBytes > 300_000
      ? 0.58
      : validRawImages.length > 10
        ? 0.58
        : validRawImages.length > 6
          ? 0.66
          : 0.78;
  for (const img of validRawImages) {
    const compressed = await compressDataUrlForFirestore(img, maxWidth, quality);
    if (compressed.startsWith('data:') && runningBytes + compressed.length > maxInlineImageBytes) {
      break;
    }
    safeImages.push(compressed);
    if (compressed.startsWith('data:')) runningBytes += compressed.length;
  }

  const safeCategory = (product.category || '')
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
    variants:
      Array.isArray(product.variants) && product.variants.length > 0
        ? product.variants.slice(0, 20)
        : ['Standard'],
    sizes:
      Array.isArray(product.sizes) && product.sizes.length > 0
        ? product.sizes.slice(0, 25)
        : undefined,
    variantPrices: product.variantPrices,
    variantImageIndex: sanitizeVariantImageIndex(
      product.variantImageIndex as Record<string, unknown> | undefined,
      Array.isArray(product.variants) && product.variants.length > 0
        ? product.variants.slice(0, 20)
        : ['Standard'],
      safeImages.length
    ),
    variantImageIndices: sanitizeVariantImageIndices(
      product.variantImageIndices as Record<string, unknown> | undefined,
      Array.isArray(product.variants) && product.variants.length > 0
        ? product.variants.slice(0, 20)
        : ['Standard'],
      safeImages.length
    ),
    specs: Array.isArray(product.specs) ? product.specs.slice(0, 20) : [],
    imageUrl: safeImages[0],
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
    return true;
  } catch (err) {
    logFirestoreWarning(err, OperationType.DELETE, `products/${id}`);
    return false;
  }
}

export async function saveCloudSettings(settings: StoreSettings): Promise<boolean> {
  const user = auth.currentUser;
  if (!user || !isVerifiedAdminEmail(user)) return false;
  const payload = stripUndefined({
    storeName: settings.storeName.trim().slice(0, 80) || 'Brand Store',
    supportEmail: (settings.supportEmail || '').trim().slice(0, 120),
    supportPhone: (settings.supportPhone || '').trim().slice(0, 30),
    supportWhatsapp: (settings.supportWhatsapp || '').trim().slice(0, 30),
    freeShippingThresholdInr: Math.max(0, Number(settings.freeShippingThresholdInr) || 0),
    flatShippingInr: Math.max(0, Number(settings.flatShippingInr) || 0),
    internationalShippingInr: Math.max(0, Number(settings.internationalShippingInr) || 0),
    freeInternationalShippingThresholdInr: Math.max(
      0,
      Number(settings.freeInternationalShippingThresholdInr) || 0
    ),
    enabledPaymentMethods: Array.isArray(settings.enabledPaymentMethods)
      ? settings.enabledPaymentMethods.slice(0, 10)
      : ['UPI', 'Card'],
    promoCode: (settings.promoCode || '').trim().slice(0, 32),
    promoDiscountPercent: Math.min(90, Math.max(0, Number(settings.promoDiscountPercent) || 0)),
    codEnabled: Boolean(settings.codEnabled),
    referralRewardInr: Math.max(0, Math.round(Number(settings.referralRewardInr ?? 50))),
    minWithdrawalInr: Math.max(1, Math.round(Number(settings.minWithdrawalInr ?? 50))),
    reviewMediaRewardInr: Math.max(0, Math.round(Number(settings.reviewMediaRewardInr ?? 10))),
    updatedAt: new Date().toISOString(),
  });
  try {
    await setDoc(doc(db, 'settings', SETTINGS_DOC_ID), payload, { merge: true });
    return true;
  } catch (err) {
    logFirestoreWarning(err, OperationType.WRITE, `settings/${SETTINGS_DOC_ID}`);
    return false;
  }
}

export async function syncAllCatalogToCloud(
  products: Product[],
  settings: StoreSettings
): Promise<{ syncedCount: number; ok: boolean }> {
  const user = auth.currentUser;
  if (!user || !isVerifiedAdminEmail(user)) return { syncedCount: 0, ok: false };
  let syncedCount = 0;
  for (const product of products.slice(0, 40)) {
    const ok = await saveCloudProduct(product);
    if (ok) syncedCount += 1;
  }
  const settingsOk = await saveCloudSettings(settings);
  return { syncedCount, ok: settingsOk && syncedCount > 0 };
}

export async function saveCloudOrder(order: OrderRecord): Promise<boolean> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return false;
  const id = sanitizeDocId(order.orderNumber);
  const payload = stripUndefined({
    ...order,
    orderNumber: id,
    userId: order.userId || user.uid,
    fulfillmentStatus: order.fulfillmentStatus || 'Confirmed',
    updatedAt: order.updatedAt || new Date().toISOString(),
  });
  try {
    await setDoc(doc(db, 'orders', id), payload, { merge: true });
    return true;
  } catch (err) {
    logFirestoreWarning(err, OperationType.WRITE, `orders/${id}`);
    return false;
  }
}

export async function fetchCloudOrders(): Promise<OrderRecord[] | null> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return null;
  try {
    const q = isVerifiedAdminEmail(user)
      ? query(collection(db, 'orders'), orderBy('createdAt', 'desc'), limit(100))
      : query(collection(db, 'orders'), where('userId', '==', user.uid), limit(50));
    const snap = await getDocs(q);
    const list: OrderRecord[] = [];
    snap.forEach((docSnap) => {
      list.push(docSnap.data() as OrderRecord);
    });
    list.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    return list;
  } catch (err) {
    logFirestoreWarning(err, OperationType.LIST, 'orders');
    return null;
  }
}

export async function fetchCloudProductStats(): Promise<Record<string, ProductStats>> {
  const map: Record<string, ProductStats> = {};
  try {
    const snap = await getDocs(query(collection(db, 'productStats'), limit(100)));
    snap.forEach((docSnap) => {
      const data = docSnap.data() as Partial<ProductStats>;
      map[docSnap.id] = {
        likeCount: Number(data.likeCount) || 0,
        reviewCount: Number(data.reviewCount) || 0,
        avgRating: Number(data.avgRating) || 0,
      };
    });
  } catch (err) {
    logFirestoreWarning(err, OperationType.LIST, 'productStats');
  }
  return map;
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
  const batch = writeBatch(db);
  const likeRef = doc(db, 'products', pid, 'likes', user.uid);
  const statsRef = doc(db, 'productStats', pid);
  const nowIso = new Date().toISOString();

  if (nextLiked) {
    batch.set(likeRef, { userId: user.uid, productId: pid, createdAt: nowIso });
  } else {
    batch.delete(likeRef);
  }
  batch.set(
    statsRef,
    {
      likeCount: Math.max(0, nextLikeCount),
      reviewCount: Math.max(0, currentStats.reviewCount || 0),
      avgRating: Math.min(5, Math.max(0, currentStats.avgRating || 0)),
      updatedAt: nowIso,
    },
    { merge: true }
  );
  try {
    await batch.commit();
    return true;
  } catch (err) {
    logFirestoreWarning(err, OperationType.WRITE, `products/${pid}/likes/${user.uid}`);
    return false;
  }
}

export async function fetchCloudReviews(productId: string): Promise<ProductReview[]> {
  const pid = sanitizeDocId(productId);
  try {
    const snap = await getDocs(query(collection(db, 'products', pid, 'reviews'), limit(50)));
    const list: ProductReview[] = [];
    snap.forEach((docSnap) => {
      list.push(docSnap.data() as ProductReview);
    });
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
  const pid = sanitizeDocId(productId);
  const q = query(collection(db, 'products', pid, 'reviews'), limit(50));
  return onSnapshot(
    q,
    (snap) => {
      const list: ProductReview[] = [];
      snap.forEach((docSnap) => {
        list.push(docSnap.data() as ProductReview);
      });
      list.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      onUpdate(list);
    },
    (err) => {
      logFirestoreWarning(err, OperationType.LIST, `products/${pid}/reviews`);
    }
  );
}

export function buildReviewRewardClaimId(userId: string, productId: string): string {
  return `${sanitizeDocId(userId)}_${sanitizeDocId(productId)}`.slice(0, 160);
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

  const cleanRewardAmt =
    rewardCredit && rewardCredit.amountInr > 0 ? Math.round(rewardCredit.amountInr) : 0;
  let shouldCreditReward = Boolean(review.rewardCredited && cleanRewardAmt > 0);
  let nextWallet: WalletRecord | null = null;
  let claimId = '';

  if (shouldCreditReward) {
    claimId = buildReviewRewardClaimId(user.uid, pid);
    try {
      const existingClaim = await getDoc(doc(db, 'reviewRewards', claimId));
      if (existingClaim.exists()) {
        shouldCreditReward = false;
      }
    } catch {
      shouldCreditReward = false;
    }
  }

  if (shouldCreditReward) {
    const existingWallet = await fetchWallet(user.uid);
    nextWallet = {
      userId: sanitizeDocId(user.uid),
      email: (rewardCredit?.email || existingWallet?.email || user.email || '').slice(0, 120),
      displayName: (
        rewardCredit?.displayName ||
        existingWallet?.displayName ||
        user.displayName ||
        ''
      ).slice(0, 100),
      balanceInr: Math.max(0, Math.round((existingWallet?.balanceInr || 0) + cleanRewardAmt)),
      totalEarnedInr: Math.max(0, Math.round((existingWallet?.totalEarnedInr || 0) + cleanRewardAmt)),
      totalWithdrawnInr: Math.max(0, Math.round(existingWallet?.totalWithdrawnInr || 0)),
      lastRewardClaimId: claimId,
      updatedAt: nowIso,
    };
  }

  const batch = writeBatch(db);
  const cleanMediaUrls = Array.isArray(review.mediaUrls)
    ? review.mediaUrls.filter((u): u is string => typeof u === 'string' && u.length > 0).slice(0, 5)
    : undefined;
  const isMultiPhoto = review.mediaType === 'image' && Boolean(cleanMediaUrls && cleanMediaUrls.length >= 3);
  const reviewPayload = stripUndefined({
    id: rid,
    productId: pid,
    userId: user.uid,
    authorName: review.authorName.trim().slice(0, 80),
    rating: Math.min(5, Math.max(1, Math.round(review.rating))),
    comment: review.comment.trim().slice(0, 1000),
    mediaUrl:
      review.mediaType === 'video' && review.mediaUrl
        ? review.mediaUrl.slice(0, 740_000)
        : !isMultiPhoto && review.mediaUrl
          ? review.mediaUrl.slice(0, 650_000)
          : undefined,
    mediaUrls: isMultiPhoto ? cleanMediaUrls!.map((u) => u.slice(0, 165_000)) : undefined,
    mediaType: review.mediaType || (cleanMediaUrls && cleanMediaUrls.length > 0 ? 'image' : undefined),
    videoDurationSec:
      review.mediaType === 'video' && typeof review.videoDurationSec === 'number'
        ? Number(review.videoDurationSec.toFixed(1))
        : undefined,
    rewardCredited: shouldCreditReward,
    rewardAmountInr: shouldCreditReward ? cleanRewardAmt : undefined,
    createdAt: review.createdAt || nowIso,
  });
  batch.set(doc(db, 'products', pid, 'reviews', rid), reviewPayload);
  batch.set(
    doc(db, 'productStats', pid),
    {
      likeCount: Math.max(0, currentLikeCount),
      reviewCount: Math.max(0, nextReviewCount),
      avgRating: Math.min(5, Math.max(0, Number(nextAvgRating.toFixed(2)))),
      updatedAt: nowIso,
    },
    { merge: true }
  );
  if (shouldCreditReward && nextWallet && claimId) {
    batch.set(doc(db, 'reviewRewards', claimId), {
      id: claimId,
      userId: user.uid,
      productId: pid,
      reviewId: rid,
      rewardAmountInr: cleanRewardAmt,
      createdAt: nowIso,
    });
    batch.set(doc(db, 'wallets', sanitizeDocId(user.uid)), nextWallet, { merge: true });
  }
  try {
    await batch.commit();
    return { ok: true, wallet: nextWallet, rewardApplied: shouldCreditReward };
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
        avgRating: Math.min(5, Math.max(0, Number(nextAvgRating.toFixed(2)))),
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

export async function fetchCloudWishlist(): Promise<string[] | null> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return null;
  try {
    const snap = await getDocs(query(collection(db, 'users', user.uid, 'wishlist'), limit(100)));
    const ids: string[] = [];
    snap.forEach((docSnap) => {
      ids.push(docSnap.id);
    });
    return ids;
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
      await setDoc(ref, {
        userId: user.uid,
        productId: pid,
        createdAt: new Date().toISOString(),
      });
    } else {
      await deleteDoc(ref);
    }
    return true;
  } catch (err) {
    logFirestoreWarning(err, OperationType.WRITE, `users/${user.uid}/wishlist/${pid}`);
    return false;
  }
}

/* ==================== BROADCAST NOTIFICATIONS ==================== */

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
    input.imageUrl && input.imageUrl.startsWith('data:image/')
      ? await compressDataUrlForFirestore(input.imageUrl, 480, 0.72)
      : input.imageUrl;
  const payload = stripUndefined({
    id,
    title: input.title.trim().slice(0, 120),
    message: input.message.trim().slice(0, 400),
    type: input.type,
    targetProductId: input.targetProductId ? sanitizeDocId(input.targetProductId) : undefined,
    imageUrl: safeImage && safeImage.length <= 390_000 ? safeImage : undefined,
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
  onLatest: (latest: StoreNotification, isInitial: boolean) => void
): () => void {
  let initialized = false;
  let lastId: string | null = null;
  const q = query(collection(db, 'notifications'), orderBy('createdAt', 'desc'), limit(1));

  return onSnapshot(
    q,
    (snap) => {
      if (snap.empty) {
        initialized = true;
        return;
      }
      const data = snap.docs[0].data() as StoreNotification;
      if (!data || !data.id || !data.title) return;
      if (!initialized) {
        initialized = true;
        lastId = data.id;
        onLatest(data, true);
        return;
      }
      if (data.id !== lastId) {
        lastId = data.id;
        onLatest(data, false);
      }
    },
    (err) => {
      logFirestoreWarning(err, OperationType.LIST, 'notifications');
    }
  );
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
  if (!user || !user.emailVerified || amountInr <= 0) return null;
  const cleanUid = sanitizeDocId(targetUserId);
  const existing = await fetchWallet(cleanUid);
  const nowIso = new Date().toISOString();
  const next: WalletRecord = {
    userId: cleanUid,
    email: (meta?.email || existing?.email || (user.uid === cleanUid ? user.email || '' : '')).slice(0, 120),
    displayName: (meta?.displayName || existing?.displayName || (user.uid === cleanUid ? user.displayName || '' : '')).slice(0, 100),
    balanceInr: Math.max(0, Math.round((existing?.balanceInr || 0) + amountInr)),
    totalEarnedInr: Math.max(0, Math.round((existing?.totalEarnedInr || 0) + amountInr)),
    totalWithdrawnInr: Math.max(0, Math.round(existing?.totalWithdrawnInr || 0)),
    updatedAt: nowIso,
  };
  try {
    await setDoc(doc(db, 'wallets', cleanUid), next, { merge: true });
    return next;
  } catch (err) {
    logFirestoreWarning(err, OperationType.WRITE, `wallets/${cleanUid}`);
    return null;
  }
}

export async function deductWalletForOrder(amountInr: number): Promise<WalletRecord | null> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified || amountInr <= 0) return null;
  const cleanUid = sanitizeDocId(user.uid);
  const existing = await fetchWallet(cleanUid);
  if (!existing || existing.balanceInr < amountInr) return null;
  const nowIso = new Date().toISOString();
  const next: WalletRecord = {
    ...existing,
    balanceInr: Math.max(0, Math.round(existing.balanceInr - amountInr)),
    updatedAt: nowIso,
  };
  try {
    await setDoc(doc(db, 'wallets', cleanUid), next, { merge: true });
    return next;
  } catch (err) {
    logFirestoreWarning(err, OperationType.WRITE, `wallets/${cleanUid}`);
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
      referrerName: 'Brand Store Member',
      referrerEmail: '',
      referredUserId: cleanReferred,
      referredName: (user.displayName || 'New Customer').slice(0, 100),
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
    await setDoc(
      refDoc,
      {
        ...data,
        status: 'Processing',
        orderNumber: sanitizeDocId(orderNumber),
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );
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
    const q = query(
      collection(db, 'referrals'),
      where('referrerId', '==', user.uid),
      limit(100)
    );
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
    const d = snap.docs[0];
    const data = d.data() as ReferralRecord;
    if (data.status === 'Completed' || data.orderDeliveredAt) return;
    await setDoc(
      doc(db, 'referrals', d.id),
      {
        ...data,
        status: 'Processing',
        orderDeliveredAt: deliveredAtIso,
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );
  } catch (err) {
    logFirestoreWarning(err, OperationType.UPDATE, `referrals`);
  }
}

export async function approveAndCreditReferral(ref: ReferralRecord): Promise<boolean> {
  const user = auth.currentUser;
  if (!user || !isVerifiedAdminEmail(user) || ref.status === 'Completed') return false;
  const nowIso = new Date().toISOString();
  const credited = await creditWallet(ref.referrerId, ref.rewardAmountInr, {
    email: ref.referrerEmail,
    displayName: ref.referrerName,
  });
  if (!credited) return false;
  try {
    await setDoc(
      doc(db, 'referrals', sanitizeDocId(ref.id)),
      {
        ...ref,
        status: 'Completed',
        creditedAt: nowIso,
        updatedAt: nowIso,
      },
      { merge: true }
    );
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
  if (amount < 1) {
    return { ok: false, error: 'Enter a valid withdrawal amount.' };
  }
  const cleanPayoutDetails = input.payoutDetails.trim().slice(0, 400);
  if (cleanPayoutDetails.length < 3) {
    return { ok: false, error: 'Enter valid payout details.' };
  }
  const wallet = await fetchWallet(user.uid);
  if (!wallet || wallet.balanceInr < amount) {
    return { ok: false, error: 'Insufficient wallet balance.' };
  }
  const id = sanitizeDocId(`wd-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`);
  const nowIso = new Date().toISOString();
  const cleanCountry = (input.country || input.bankDetails?.country || '').trim().toUpperCase().slice(0, 12);
  const cleanBank = input.bankDetails
    ? stripUndefined({
        country: input.bankDetails.country.trim().toUpperCase().slice(0, 12),
        bankAccountHolder: input.bankDetails.bankAccountHolder.trim().slice(0, 100),
        bankName: input.bankDetails.bankName.trim().slice(0, 100),
        accountNumber: input.bankDetails.accountNumber.trim().slice(0, 48),
        ifscCode: input.bankDetails.ifscCode.trim().slice(0, 32),
        upiId: input.bankDetails.upiId ? input.bankDetails.upiId.trim().slice(0, 120) : undefined,
      })
    : undefined;
  const request: WithdrawalRequest = stripUndefined({
    id,
    userId: user.uid,
    userName: (user.displayName || 'Customer').slice(0, 100),
    userEmail: (user.email || '').slice(0, 120),
    amountInr: amount,
    payoutMethod: input.payoutMethod,
    payoutDetails: cleanPayoutDetails,
    country: cleanCountry || undefined,
    bankDetails: cleanBank,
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
    batch.set(doc(db, 'withdrawals', id), request);
    batch.set(doc(db, 'wallets', sanitizeDocId(user.uid)), nextWallet, { merge: true });
    await batch.commit();
    return { ok: true, request, wallet: nextWallet };
  } catch (err) {
    logFirestoreWarning(err, OperationType.CREATE, `withdrawals/${id}`);
    return { ok: false, error: 'Could not submit withdrawal request. Please try again.' };
  }
}

export async function fetchMyReviews(productIds: string[]): Promise<ProductReview[]> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return [];
  const uniqueIds = Array.from(new Set(productIds.map((id) => sanitizeDocId(id)).filter(Boolean))).slice(0, 60);
  if (uniqueIds.length === 0) return [];
  const results: ProductReview[] = [];
  await Promise.all(
    uniqueIds.map(async (pid) => {
      try {
        const q = query(
          collection(db, 'products', pid, 'reviews'),
          where('userId', '==', user.uid),
          limit(20)
        );
        const snap = await getDocs(q);
        snap.forEach((d) => {
          results.push(d.data() as ProductReview);
        });
      } catch (err) {
        logFirestoreWarning(err, OperationType.LIST, `products/${pid}/reviews`);
      }
    })
  );
  results.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  return results;
}

export async function fetchMyWithdrawals(): Promise<WithdrawalRequest[]> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return [];
  try {
    const q = query(
      collection(db, 'withdrawals'),
      where('userId', '==', user.uid),
      limit(50)
    );
    const snap = await getDocs(q);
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
  return onSnapshot(
    query(collection(db, 'withdrawals'), limit(200)),
    (snap) => {
      const list: WithdrawalRequest[] = [];
      snap.forEach((d) => list.push(d.data() as WithdrawalRequest));
      list.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      onUpdate(list);
    },
    (err) => {
      logFirestoreWarning(err, OperationType.LIST, 'withdrawals');
    }
  );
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
    batch.set(
      doc(db, 'withdrawals', sanitizeDocId(req.id)),
      stripUndefined({
        ...req,
        status: nextStatus,
        adminNote: cleanNote || req.adminNote,
        updatedAt: nowIso,
      }),
      { merge: true }
    );
    if (wallet) {
      if (nextStatus === 'Paid' && req.status === 'Pending') {
        batch.set(
          doc(db, 'wallets', sanitizeDocId(req.userId)),
          {
            ...wallet,
            totalWithdrawnInr: Math.round((wallet.totalWithdrawnInr || 0) + req.amountInr),
            updatedAt: nowIso,
          },
          { merge: true }
        );
      } else if (nextStatus === 'Rejected' && req.status === 'Pending') {
        // Refund wallet balance on rejection
        batch.set(
          doc(db, 'wallets', sanitizeDocId(req.userId)),
          {
            ...wallet,
            balanceInr: Math.round((wallet.balanceInr || 0) + req.amountInr),
            updatedAt: nowIso,
          },
          { merge: true }
        );
      }
    }
    await batch.commit();
    return true;
  } catch (err) {
    logFirestoreWarning(err, OperationType.UPDATE, `withdrawals/${req.id}`);
    return false;
  }
}

/* ==================== RESELLER MARGIN ORDERS (7-DAY POST-DELIVERY WALLET CREDIT) ==================== */

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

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
    const marginPerUnit = Math.min(50000, Math.max(1, Math.round(e.marginPerUnitInr)));
    const qty = Math.min(50, Math.max(1, Math.floor(e.quantity)));
    const totalMargin = Math.min(100000, marginPerUnit * qty);
    if (!resellerId || totalMargin < 1) continue;
    const id = sanitizeDocId(`rs-${cleanOrderNum}-${i}-${Math.random().toString(36).slice(2, 6)}`);
    const record: ResellerOrderRecord = {
      id,
      resellerId,
      resellerName: (e.resellerName || 'Brand Store Reseller').slice(0, 100),
      resellerEmail: (e.resellerEmail || '').slice(0, 120),
      buyerId: user.uid,
      buyerName: (buyerName || user.displayName || 'Customer').slice(0, 100),
      orderNumber: cleanOrderNum,
      productId: sanitizeDocId(e.productId),
      productName: (e.productName || 'Product').slice(0, 160),
      variant: e.variant ? e.variant.slice(0, 100) : undefined,
      quantity: qty,
      baseUnitPriceInr: Math.max(0, Math.round(e.baseUnitPriceInr)),
      marginPerUnitInr: marginPerUnit,
      totalMarginInr: totalMargin,
      status: 'Pending',
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    try {
      await setDoc(doc(db, 'resellerOrders', id), stripUndefined(record as unknown as Record<string, unknown>));
      created++;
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
    const q = query(
      collection(db, 'resellerOrders'),
      where('resellerId', '==', user.uid),
      limit(100)
    );
    const snap = await getDocs(q);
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
    const q = query(
      collection(db, 'resellerOrders'),
      where('orderNumber', '==', sanitizeDocId(orderNumber)),
      limit(20)
    );
    const snap = await getDocs(q);
    if (snap.empty) return;
    const deliveredMs = Date.parse(deliveredAtIso);
    const eligibleAtIso = new Date(
      (Number.isFinite(deliveredMs) ? deliveredMs : Date.now()) + SEVEN_DAYS_MS
    ).toISOString();
    const nowIso = new Date().toISOString();
    for (const d of snap.docs) {
      const data = d.data() as ResellerOrderRecord;
      if (data.status === 'Credited' || data.status === 'Cancelled' || data.orderDeliveredAt) continue;
      await setDoc(
        doc(db, 'resellerOrders', d.id),
        stripUndefined({
          ...data,
          status: 'Processing',
          orderDeliveredAt: deliveredAtIso,
          eligibleAt: eligibleAtIso,
          updatedAt: nowIso,
        }),
        { merge: true }
      );
    }
  } catch (err) {
    logFirestoreWarning(err, OperationType.UPDATE, 'resellerOrders');
  }
}

export async function cancelResellerOrdersForOrder(orderNumber: string): Promise<void> {
  const user = auth.currentUser;
  if (!user || !isVerifiedAdminEmail(user)) return;
  try {
    const q = query(
      collection(db, 'resellerOrders'),
      where('orderNumber', '==', sanitizeDocId(orderNumber)),
      limit(20)
    );
    const snap = await getDocs(q);
    if (snap.empty) return;
    const nowIso = new Date().toISOString();
    for (const d of snap.docs) {
      const data = d.data() as ResellerOrderRecord;
      if (data.status === 'Credited' || data.status === 'Cancelled') continue;
      await setDoc(
        doc(db, 'resellerOrders', d.id),
        stripUndefined({
          ...data,
          status: 'Cancelled',
          updatedAt: nowIso,
        }),
        { merge: true }
      );
    }
  } catch (err) {
    logFirestoreWarning(err, OperationType.UPDATE, 'resellerOrders');
  }
}

export async function creditResellerOrderMargin(rec: ResellerOrderRecord): Promise<boolean> {
  const user = auth.currentUser;
  if (!user || !isVerifiedAdminEmail(user) || rec.status === 'Credited' || rec.status === 'Cancelled') {
    return false;
  }
  const nowIso = new Date().toISOString();
  const credited = await creditWallet(rec.resellerId, rec.totalMarginInr, {
    email: rec.resellerEmail,
    displayName: rec.resellerName,
  });
  if (!credited) return false;
  try {
    await setDoc(
      doc(db, 'resellerOrders', sanitizeDocId(rec.id)),
      stripUndefined({
        ...rec,
        status: 'Credited',
        creditedAt: nowIso,
        updatedAt: nowIso,
      }),
      { merge: true }
    );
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
  const now = Date.now();
  let count = 0;
  for (const rec of all) {
    if (rec.status !== 'Processing' || !rec.eligibleAt) continue;
    const eligibleMs = Date.parse(rec.eligibleAt);
    if (Number.isFinite(eligibleMs) && now >= eligibleMs) {
      const ok = await creditResellerOrderMargin(rec);
      if (ok) count++;
    }
  }
  return count;
}

