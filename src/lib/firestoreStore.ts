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
import type { OrderRecord, Product, ProductReview, ProductStats, StoreSettings } from '../types';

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

export async function saveCloudProduct(product: Product): Promise<boolean> {
  const user = auth.currentUser;
  if (!user || !isVerifiedAdminEmail(user)) return false;
  const id = sanitizeDocId(product.id);

  // Keep Firestore product doc safely under 1 MB by capping inline base64 images
  const rawImages =
    Array.isArray(product.images) && product.images.length > 0
      ? product.images
      : product.imageUrl
        ? [product.imageUrl]
        : [];
  const safeImages: string[] = [];
  let runningBytes = 0;
  for (const img of rawImages.slice(0, 6)) {
    const compressed = await compressDataUrlForFirestore(img);
    if (compressed.startsWith('data:') && runningBytes + compressed.length > 780_000) {
      break;
    }
    safeImages.push(compressed);
    if (compressed.startsWith('data:')) runningBytes += compressed.length;
  }

  const nowIso = new Date().toISOString();
  const payload = stripUndefined({
    id,
    name: product.name.trim().slice(0, 160),
    category: product.category,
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
    specs: Array.isArray(product.specs) ? product.specs.slice(0, 20) : [],
    imageUrl: safeImages[0],
    images: safeImages,
    imageAlt: (product.imageAlt || product.name).trim().slice(0, 200),
    availability: product.availability === 'Limited Run' ? 'Limited Run' : 'In Stock',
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

export async function submitCloudReview(
  review: ProductReview,
  nextReviewCount: number,
  nextAvgRating: number,
  currentLikeCount: number
): Promise<boolean> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return false;
  const pid = sanitizeDocId(review.productId);
  const rid = sanitizeDocId(review.id);
  const nowIso = new Date().toISOString();
  const batch = writeBatch(db);
  batch.set(doc(db, 'products', pid, 'reviews', rid), {
    id: rid,
    productId: pid,
    userId: user.uid,
    authorName: review.authorName.trim().slice(0, 80),
    rating: Math.min(5, Math.max(1, Math.round(review.rating))),
    comment: review.comment.trim().slice(0, 1000),
    createdAt: review.createdAt || nowIso,
  });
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
  try {
    await batch.commit();
    return true;
  } catch (err) {
    logFirestoreWarning(err, OperationType.WRITE, `products/${pid}/reviews/${rid}`);
    return false;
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
