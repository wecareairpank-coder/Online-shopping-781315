import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpDown,
  Bell,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  Mail,
  MessageCircle,
  RotateCcw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Truck,
  X,
} from 'lucide-react';
import { AdminPanel } from './components/AdminPanel';
import { CartDrawer } from './components/CartDrawer';
import { CheckoutView } from './components/CheckoutView';
import { Header, AppView } from './components/Header';
import { OfflineIndicator } from './components/OfflineIndicator';
import { OrdersView } from './components/OrdersView';
import { PolicyModal } from './components/PolicyModal';
import { ProductCard } from './components/ProductCard';
import { ProductDetailView, type ResellerContext } from './components/ProductDetailView';
import { ReferralModal } from './components/ReferralModal';
import { WishlistDrawer } from './components/WishlistDrawer';
import {
  DEFAULT_STORE_SETTINGS,
  fetchLiveExchangeRates,
  formatMoney,
  getCountryByCode,
  isProductCodEligible,
} from './catalog/pricing';
import { HERO_POSTER, hydrateProductImages, PRODUCTS } from './catalog/products';
import {
  auth,
  isVerifiedAdminEmail,
  onAuthStateChanged,
  signInWithGoogle,
  signOutFirebase,
  testConnection,
  type User,
} from './lib/firebase';
import {
  buildSavedAddressId,
  createResellerOrdersForOrder,
  createShortLink,
  deductWalletForOrder,
  deleteCloudSavedAddress,
  fetchCloudCatalog,
  fetchCloudOrders,
  fetchCloudProductStats,
  fetchCloudSavedAddresses,
  fetchCloudSettings,
  fetchCloudWishlist,
  fetchWallet,
  isResellerBlocked,
  markReferralProcessingOnOrder,
  registerPendingReferral,
  resolveShortLink,
  saveCloudOrder,
  saveCloudSavedAddress,
  subscribeCloudNotifications,
  subscribeCloudProducts,
  subscribeCloudSettings,
  toggleCloudProductLike,
  toggleCloudWishlist,
  upsertMyUserProfile,
} from './lib/firestoreStore';
import {
  CartItem,
  CurrencyCode,
  OrderRecord,
  PolicyTab,
  Product,
  ProductCategory,
  ProductReview,
  ProductStats,
  SavedAddressRecord,
  StoreNotification,
  StoreSettings,
  UserProfileRecord,
  WalletRecord,
} from './types';
import { detectVisitorCountryCode, guessInitialCountryCode } from './utils/countryDetect';
import { buildProductShareUrl, buildShortCodeUrl } from './utils/orderHelpers';
import {
  getNotificationPermission,
  playNotificationChime,
  playOrderSuccessSound,
  requestProductAlertPermission,
  showNewProductNotification,
  showStoreNotification,
  unlockNotificationAudio,
} from './utils/productAlerts';
import { getProductSizes } from './utils/sizeHelpers';
import { getMaxSelectableQuantity, isOutOfStock } from './utils/stockHelpers';

const CART_STORAGE_KEY = 'saidul_store_cart_v1';
const ORDERS_STORAGE_KEY = 'saidul_store_orders_v1';
const PROMO_STORAGE_KEY = 'saidul_store_promo_v1';
const COUNTRY_STORAGE_KEY = 'saidul_store_country_v1';
const CURRENCY_STORAGE_KEY = 'saidul_store_currency_v1';
const ADMIN_PREVIEW_COUNTRY_KEY = 'brand_store_admin_country_override_v1';
const THEME_STORAGE_KEY = 'brand_store_theme_v1';
const WISHLIST_STORAGE_KEY = 'brand_store_wishlist_v1';
const LIKES_STORAGE_KEY = 'brand_store_likes_v1';
const STATS_STORAGE_KEY = 'brand_store_stats_v1';
const REVIEWS_STORAGE_KEY = 'brand_store_reviews_v1';
const ALERTS_STORAGE_KEY = 'brand_store_alerts_v2';
const LAST_SEEN_NOTIF_KEY = 'brand_store_last_seen_notif_v1';
const PENDING_REF_KEY = 'brand_store_pending_ref_v1';
const SAVED_ADDRESSES_STORAGE_KEY = 'brand_store_saved_addresses_v1';
const DELETED_ADDRESS_IDS_KEY = 'brand_store_deleted_address_ids_v1';

const CATEGORIES: ProductCategory[] = [
  'All',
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

function readStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export default function App() {
  const [view, setView] = useState<AppView>('store');
  const [catalog, setCatalog] = useState<Product[]>(PRODUCTS);
  const [settings, setSettings] = useState<StoreSettings>(DEFAULT_STORE_SETTINGS);
  const [cart, setCart] = useState<CartItem[]>(() => readStorage<CartItem[]>(CART_STORAGE_KEY, []));
  const [buyNowItems, setBuyNowItems] = useState<CartItem[] | null>(null);
  const activeCheckoutItems = buyNowItems ?? cart;
  const [orders, setOrders] = useState<OrderRecord[]>(() =>
    readStorage<OrderRecord[]>(ORDERS_STORAGE_KEY, [])
  );
  const [savedAddresses, setSavedAddresses] = useState<SavedAddressRecord[]>(() =>
    readStorage<SavedAddressRecord[]>(SAVED_ADDRESSES_STORAGE_KEY, [])
  );
  const [appliedPromo, setAppliedPromo] = useState<string>(() =>
    readStorage<string>(PROMO_STORAGE_KEY, '')
  );
  const [country, setCountry] = useState<string>(() => guessInitialCountryCode());
  const [currency, setCurrency] = useState<CurrencyCode>(
    () => getCountryByCode(guessInitialCountryCode()).currency
  );
  const [fxVersion, setFxVersion] = useState(0);
  const [bagOpen, setBagOpen] = useState(false);
  const [wishlistOpen, setWishlistOpen] = useState(false);
  const [policyModal, setPolicyModal] = useState<{ open: boolean; tab: PolicyTab }>({
    open: false,
    tab: 'privacy',
  });
  const [wishlistIds, setWishlistIds] = useState<string[]>(() =>
    readStorage<string[]>(WISHLIST_STORAGE_KEY, [])
  );
  const [likedIds, setLikedIds] = useState<string[]>(() =>
    readStorage<string[]>(LIKES_STORAGE_KEY, [])
  );
  const [productStatsMap, setProductStatsMap] = useState<Record<string, ProductStats>>(() =>
    readStorage<Record<string, ProductStats>>(STATS_STORAGE_KEY, {})
  );
  const [reviewsMap, setReviewsMap] = useState<Record<string, ProductReview[]>>(() =>
    readStorage<Record<string, ProductReview[]>>(REVIEWS_STORAGE_KEY, {})
  );
  const [filterOpen, setFilterOpen] = useState(false);
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [incomingReseller, setIncomingReseller] = useState<ResellerContext | null>(null);
  const [incomingResellerCodOff, setIncomingResellerCodOff] = useState(false);
  const [incomingResellerCodChecking, setIncomingResellerCodChecking] = useState(false);
  const [cartResellerCodDisabled, setCartResellerCodDisabled] = useState(false);
  const [cartResellerCodChecking, setCartResellerCodChecking] = useState(false);
  const resellerLinkCheckRef = useRef(0);
  const [activeCategory, setActiveCategory] = useState<ProductCategory>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<'featured' | 'price-asc' | 'price-desc'>('featured');
  const [copiedCode, setCopiedCode] = useState(false);
  const [toast, setToast] = useState<{ text: string; showBag?: boolean } | null>(null);
  const [highlightedOrder, setHighlightedOrder] = useState<string | null>(null);
  const [posterImgFailed, setPosterImgFailed] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(auth.currentUser);
  const [authLoading, setAuthLoading] = useState(false);
  const [authPromptOpen, setAuthPromptOpen] = useState(false);
  const [pendingAction, setPendingAction] = useState<
    | {
        type: 'buyNow';
        product: Product;
        variant?: string;
        quantity: number;
        resellerMeta?: {
          resellerId: string;
          resellerName?: string;
          resellerEmail?: string;
          resellerMarginInr: number;
        };
      }
    | { type: 'checkout' }
    | null
  >(null);
  const [alertsEnabled, setAlertsEnabled] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(ALERTS_STORAGE_KEY);
      if (saved !== null) return saved === 'true';
    } catch {
      // ignore storage errors
    }
    return true;
  });
  const [newProductAlert, setNewProductAlert] = useState<Product | null>(null);
  const [referralOpen, setReferralOpen] = useState(false);
  const [wallet, setWallet] = useState<WalletRecord | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfileRecord | null>(null);
  const countryRef = useRef<string>(country);
  const lastHeartbeatRef = useRef<number>(0);
  const [notificationsList, setNotificationsList] = useState<StoreNotification[]>([]);
  const [lastSeenNotifId, setLastSeenNotifId] = useState<string>(() => {
    try {
      return localStorage.getItem(LAST_SEEN_NOTIF_KEY) || '';
    } catch {
      return '';
    }
  });
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      const saved = localStorage.getItem(THEME_STORAGE_KEY);
      return saved === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });

  const bagOpenRef = useRef(bagOpen);
  const catalogRef = useRef(catalog);
  const viewRef = useRef(view);
  const selectedProductRef = useRef(selectedProduct);
  const alertsEnabledRef = useRef(alertsEnabled);
  const settingsRef = useRef(settings);
  const currencyRef = useRef(currency);
  const closingBagFromPopRef = useRef(false);
  const handledDeepLinkRef = useRef(false);
  const historySeqRef = useRef(0);
  const currentSeqRef = useRef(0);
  const scrollMapRef = useRef<Map<number, number>>(new Map());
  const pendingScrollRestoreRef = useRef<number | null>(null);
  const askedAlertPermRef = useRef(false);
  const didInitialViewRefreshRef = useRef(false);
  const [isRefreshingPage, setIsRefreshingPage] = useState(false);

  // Sync theme class on <html> and <meta name="theme-color">
  useEffect(() => {
    const isDark = theme === 'dark';
    document.documentElement.classList.toggle('dark', isDark);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // ignore storage errors
    }
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', isDark ? '#000000' : '#fafafa');
    }
  }, [theme]);

  const toggleTheme = () => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  };

  useEffect(() => {
    bagOpenRef.current = bagOpen;
  }, [bagOpen]);

  useEffect(() => {
    catalogRef.current = catalog;
  }, [catalog]);

  useEffect(() => {
    viewRef.current = view;
  }, [view]);

  useEffect(() => {
    selectedProductRef.current = selectedProduct;
  }, [selectedProduct]);

  useEffect(() => {
    alertsEnabledRef.current = alertsEnabled;
    try {
      localStorage.setItem(ALERTS_STORAGE_KEY, String(alertsEnabled));
    } catch {
      // ignore storage errors
    }
  }, [alertsEnabled]);

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
    currencyRef.current = currency;
  }, [currency]);

  useEffect(() => {
    countryRef.current = country;
  }, [country]);

  // Silently unlock audio context on first interaction so new-product chimes can play automatically
  // and gently prompt for browser notification permission once when alerts are ON
  useEffect(() => {
    const unlock = () => {
      unlockNotificationAudio();
      if (
        alertsEnabledRef.current &&
        !askedAlertPermRef.current &&
        getNotificationPermission() === 'default'
      ) {
        askedAlertPermRef.current = true;
        void requestProductAlertPermission();
      }
    };
    window.addEventListener('pointerdown', unlock, { once: true, passive: true });
    return () => window.removeEventListener('pointerdown', unlock);
  }, []);

  // Load live INR exchange rates and always auto-detect visitor country/currency on load
  useEffect(() => {
    let active = true;
    void fetchLiveExchangeRates().then((updated) => {
      if (active && updated) {
        setFxVersion((v) => v + 1);
      }
    });
    void detectVisitorCountryCode().then((detectedCode) => {
      if (!active || !detectedCode) return;
      // Preserve manual preview override only if the signed-in user is a verified admin
      try {
        if (
          isVerifiedAdminEmail(auth.currentUser) &&
          localStorage.getItem(ADMIN_PREVIEW_COUNTRY_KEY) === 'true'
        ) {
          const saved = readStorage<string>(COUNTRY_STORAGE_KEY, '');
          if (saved) {
            const adminMeta = getCountryByCode(saved);
            setCountry(adminMeta.code);
            setCurrency(adminMeta.currency);
            return;
          }
        }
      } catch {
        // ignore storage errors
      }
      const meta = getCountryByCode(detectedCode);
      setCountry(meta.code);
      setCurrency(meta.currency);
    });
    return () => {
      active = false;
    };
  }, []);

  // Capture referral code (?ref=<uid>) from invite links so it registers once the friend signs in
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const refUid = params.get('ref')?.trim();
      if (refUid && refUid.length >= 6 && refUid.length <= 128) {
        localStorage.setItem(PENDING_REF_KEY, refUid);
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  // Sync browser/mobile hardware Back button with app views & exact per-page scroll restoration
  useEffect(() => {
    if ('scrollRestoration' in window.history) {
      window.history.scrollRestoration = 'manual';
    }
    window.history.replaceState({ view: 'store', productId: null, seq: 0 }, '');
    currentSeqRef.current = 0;

    const handlePopState = (event: PopStateEvent) => {
      const state = event.state as {
        view?: AppView;
        productId?: string | null;
        seq?: number;
        lightbox?: boolean;
        drawer?: boolean;
      } | null;
      if (state?.lightbox || state?.drawer) return;
      if (bagOpenRef.current) {
        closingBagFromPopRef.current = true;
        setBagOpen(false);
        return;
      }
      // Remember current entry's scroll before moving
      scrollMapRef.current.set(currentSeqRef.current, window.scrollY);
      const targetSeq = typeof state?.seq === 'number' ? state.seq : 0;
      currentSeqRef.current = targetSeq;
      const savedY = scrollMapRef.current.get(targetSeq) ?? 0;
      pendingScrollRestoreRef.current = savedY;

      const nextView = state?.view || 'store';
      if (nextView === 'product' && state?.productId) {
        const found = catalogRef.current.find((p) => p.id === state.productId);
        if (found) {
          setSelectedProduct(found);
          setView('product');
          return;
        }
      }
      setView(nextView === 'product' ? 'store' : nextView);
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // Apply scroll position BEFORE browser paints the next view (zero visible scroll animation/jump)
  useLayoutEffect(() => {
    if (pendingScrollRestoreRef.current === null) return;
    const targetY = pendingScrollRestoreRef.current;
    pendingScrollRestoreRef.current = null;
    window.scrollTo(0, targetY);
  }, [view, selectedProduct?.id]);

  const openBagDrawer = () => {
    if (!bagOpenRef.current) {
      window.history.pushState(
        {
          view: viewRef.current,
          productId: viewRef.current === 'product' ? selectedProductRef.current?.id || null : null,
          drawer: true,
        },
        ''
      );
      setBagOpen(true);
    }
  };

  const closeBagDrawer = (fromProceed = false) => {
    if (!bagOpenRef.current) return;
    setBagOpen(false);
    if (!fromProceed && !closingBagFromPopRef.current) {
      const st = window.history.state as { drawer?: boolean } | null;
      if (st?.drawer) {
        window.history.back();
      }
    }
    closingBagFromPopRef.current = false;
  };

  // Sync live catalog and store settings from server (falls back to browser-local Admin edits on static GitHub Pages)
  useEffect(() => {
    let active = true;
    let hasCloudCatalog = false;
    const applyCloudCatalog = (cloudProducts: Product[]) => {
      if (!active || cloudProducts.length === 0) return;
      hasCloudCatalog = true;
      const hydrated = hydrateProductImages(cloudProducts);
      setCatalog(hydrated);
      // Keep the open product detail page updated live (e.g. new video, price, or stock changes)
      if (selectedProductRef.current) {
        const updatedSelected = hydrated.find((p) => p.id === selectedProductRef.current?.id);
        if (updatedSelected) setSelectedProduct(updatedSelected);
      }
    };

    const applyLocalFallback = () => {
      if (!active) return;
      if (!hasCloudCatalog) {
        const localProducts = readStorage<Product[] | null>('saidul_store_catalog_v1', null);
        if (Array.isArray(localProducts) && localProducts.length > 0) {
          setCatalog(hydrateProductImages(localProducts));
        }
      }
      const localSettings = readStorage<Partial<StoreSettings> | null>('saidul_store_settings_v1', null);
      if (localSettings) {
        setSettings({
          ...DEFAULT_STORE_SETTINGS,
          ...localSettings,
          storeName:
            localSettings.storeName && localSettings.storeName !== 'Saidul Store'
              ? localSettings.storeName
              : DEFAULT_STORE_SETTINGS.storeName,
          promoCode: localSettings.promoCode || DEFAULT_STORE_SETTINGS.promoCode,
          promoDiscountPercent:
            typeof localSettings.promoDiscountPercent === 'number'
              ? localSettings.promoDiscountPercent
              : DEFAULT_STORE_SETTINGS.promoDiscountPercent,
          codEnabled:
            typeof localSettings.codEnabled === 'boolean'
              ? localSettings.codEnabled
              : DEFAULT_STORE_SETTINGS.codEnabled,
        });
      }
    };

    fetch('./api/catalog', { headers: { Accept: 'application/json' } })
      .then(async (res) => {
        if (!res.ok) {
          applyLocalFallback();
          return;
        }
        const ct = res.headers.get('content-type') || '';
        if (!ct.includes('application/json')) {
          applyLocalFallback();
          return;
        }
        const data = (await res.json()) as { products?: Product[]; settings?: Partial<StoreSettings> };
        if (!active) return;
        // Never overwrite live Firebase Cloud products with an older server snapshot
        if (!hasCloudCatalog && Array.isArray(data.products) && data.products.length > 0) {
          setCatalog(hydrateProductImages(data.products));
        }
        if (data.settings) {
          setSettings({
            ...DEFAULT_STORE_SETTINGS,
            ...data.settings,
            storeName: data.settings.storeName || DEFAULT_STORE_SETTINGS.storeName,
            promoCode: data.settings.promoCode || DEFAULT_STORE_SETTINGS.promoCode,
            promoDiscountPercent:
              typeof data.settings.promoDiscountPercent === 'number'
                ? data.settings.promoDiscountPercent
                : DEFAULT_STORE_SETTINGS.promoDiscountPercent,
            codEnabled:
              typeof data.settings.codEnabled === 'boolean'
                ? data.settings.codEnabled
                : DEFAULT_STORE_SETTINGS.codEnabled,
          });
        }
      })
      .catch(() => {
        applyLocalFallback();
      });
    // Boot Firebase connectivity check, eager fetch, & subscribe to live cloud products
    void testConnection();
    void fetchCloudCatalog().then((cloudProducts) => {
      if (active && cloudProducts && cloudProducts.length > 0) {
        applyCloudCatalog(cloudProducts);
      }
    });
    const unsubProducts = subscribeCloudProducts((cloudProducts, newlyAdded) => {
      if (!active) return;
      if (cloudProducts.length > 0) {
        applyCloudCatalog(cloudProducts);
      }
      if (newlyAdded.length > 0) {
        const newest = hydrateProductImages([newlyAdded[0]])[0];
        setNewProductAlert(newest);
        if (alertsEnabledRef.current) {
          playNotificationChime();
          void showNewProductNotification(newest, settingsRef.current.storeName, currencyRef.current);
        }
      }
    });
    const unsubSettings = subscribeCloudSettings((cloudSettings) => {
      if (!active || !cloudSettings) return;
      setSettings((prev) => {
        const merged: StoreSettings = {
          ...prev,
          ...cloudSettings,
          storeName: cloudSettings.storeName || prev.storeName,
          promoCode: cloudSettings.promoCode || prev.promoCode,
          promoDiscountPercent:
            typeof cloudSettings.promoDiscountPercent === 'number'
              ? cloudSettings.promoDiscountPercent
              : prev.promoDiscountPercent,
          codEnabled:
            typeof cloudSettings.codEnabled === 'boolean'
              ? cloudSettings.codEnabled
              : prev.codEnabled,
          referralRewardInr:
            typeof cloudSettings.referralRewardInr === 'number'
              ? cloudSettings.referralRewardInr
              : prev.referralRewardInr ?? DEFAULT_STORE_SETTINGS.referralRewardInr,
          minWithdrawalInr:
            typeof cloudSettings.minWithdrawalInr === 'number'
              ? cloudSettings.minWithdrawalInr
              : prev.minWithdrawalInr ?? DEFAULT_STORE_SETTINGS.minWithdrawalInr,
          reviewMediaRewardInr:
            typeof cloudSettings.reviewMediaRewardInr === 'number'
              ? cloudSettings.reviewMediaRewardInr
              : prev.reviewMediaRewardInr ?? DEFAULT_STORE_SETTINGS.reviewMediaRewardInr,
        };
        try {
          localStorage.setItem('saidul_store_settings_v1', JSON.stringify(merged));
        } catch {
          // ignore storage errors
        }
        return merged;
      });
    });
    fetchCloudProductStats().then((cloudStats) => {
      if (active && Object.keys(cloudStats).length > 0) {
        setProductStatsMap((prev) => ({ ...prev, ...cloudStats }));
      }
    });

    const unsubNotifications = subscribeCloudNotifications((notif, isInitial) => {
      if (!active) return;
      setNotificationsList((prev) => {
        const filtered = prev.filter((item) => item.id !== notif.id);
        return [notif, ...filtered].slice(0, 6);
      });
      if (!isInitial && alertsEnabledRef.current) {
        playNotificationChime();
        void showStoreNotification(notif.title, notif.message, {
          icon: notif.imageUrl,
          tag: notif.id,
        });
      }
    });

    const unsubAuth = onAuthStateChanged(auth, (user) => {
      if (!active) return;
      setFirebaseUser(user);
      if (!user) {
        setWallet(null);
        setUserProfile(null);
        setSavedAddresses([]);
        if (viewRef.current === 'admin') {
          setView('store');
        }
        return;
      }
      if (!user.emailVerified) return;
      if (isVerifiedAdminEmail(user)) {
        try {
          if (localStorage.getItem(ADMIN_PREVIEW_COUNTRY_KEY) === 'true') {
            const saved = readStorage<string>(COUNTRY_STORAGE_KEY, '');
            if (saved) {
              const adminMeta = getCountryByCode(saved);
              setCountry(adminMeta.code);
              setCurrency(adminMeta.currency);
            }
          }
        } catch {
          // ignore storage errors
        }
      }
      fetchWallet(user.uid).then((w) => {
        if (active) setWallet(w);
      });
      lastHeartbeatRef.current = Date.now();
      upsertMyUserProfile(countryRef.current).then((prof) => {
        if (active && prof) setUserProfile(prof);
      });
      try {
        const pendingRef = localStorage.getItem(PENDING_REF_KEY);
        if (pendingRef && pendingRef !== user.uid) {
          void registerPendingReferral(
            pendingRef,
            settingsRef.current.referralRewardInr ?? 50
          ).finally(() => {
            try {
              localStorage.removeItem(PENDING_REF_KEY);
            } catch {
              // ignore storage errors
            }
          });
        }
      } catch {
        // ignore storage errors
      }
      fetchCloudWishlist().then((cloudIds) => {
        if (!active || !cloudIds) return;
        setWishlistIds((prev) => Array.from(new Set([...prev, ...cloudIds])));
      });
      fetchCloudSavedAddresses().then((cloudAddrs) => {
        if (!active || !cloudAddrs) return;
        const deletedIds = new Set(readStorage<string[]>(DELETED_ADDRESS_IDS_KEY, []));
        setSavedAddresses((prev) => {
          const map = new Map<string, SavedAddressRecord>();
          for (const a of cloudAddrs) {
            if (!deletedIds.has(a.id)) map.set(a.id, a);
          }
          for (const a of prev) {
            if (deletedIds.has(a.id)) continue;
            if (a.userId && a.userId !== user.uid) continue;
            if (!map.has(a.id)) map.set(a.id, a);
          }
          return Array.from(map.values())
            .sort((a, b) => (b.lastUsedAt || b.updatedAt || '').localeCompare(a.lastUsedAt || a.updatedAt || ''))
            .slice(0, 15);
        });
      });
      fetchCloudOrders().then((cloudOrders) => {
        if (!active || !cloudOrders || cloudOrders.length === 0) return;
        setOrders((prev) => {
          const map = new Map<string, OrderRecord>();
          for (const o of cloudOrders) map.set(o.orderNumber, o);
          for (const o of prev) {
            if (!map.has(o.orderNumber)) map.set(o.orderNumber, o);
          }
          return Array.from(map.values()).sort((a, b) =>
            (b.createdAt || '').localeCompare(a.createdAt || '')
          );
        });
      });
    });

    return () => {
      active = false;
      unsubProducts();
      unsubSettings();
      unsubNotifications();
      unsubAuth();
    };
  }, []);

  // Silently refresh latest store data whenever a page/product opens or tab becomes visible
  useEffect(() => {
    let active = true;
    const refreshLatestStoreData = () => {
      void fetchCloudCatalog().then((cloudProducts) => {
        if (!active || !cloudProducts || cloudProducts.length === 0) return;
        const hydrated = hydrateProductImages(cloudProducts);
        setCatalog(hydrated);
        if (selectedProductRef.current) {
          const updatedSelected = hydrated.find((p) => p.id === selectedProductRef.current?.id);
          if (updatedSelected) setSelectedProduct(updatedSelected);
        }
      });
      void fetchCloudSettings().then((cloudSettings) => {
        if (!active || !cloudSettings) return;
        setSettings((prev) => {
          const merged: StoreSettings = {
            ...prev,
            ...cloudSettings,
            storeName: cloudSettings.storeName || prev.storeName,
            promoCode: cloudSettings.promoCode || prev.promoCode,
            promoDiscountPercent:
              typeof cloudSettings.promoDiscountPercent === 'number'
                ? cloudSettings.promoDiscountPercent
                : prev.promoDiscountPercent,
            codEnabled:
              typeof cloudSettings.codEnabled === 'boolean'
                ? cloudSettings.codEnabled
                : prev.codEnabled,
            referralRewardInr:
              typeof cloudSettings.referralRewardInr === 'number'
                ? cloudSettings.referralRewardInr
                : prev.referralRewardInr ?? DEFAULT_STORE_SETTINGS.referralRewardInr,
            minWithdrawalInr:
              typeof cloudSettings.minWithdrawalInr === 'number'
                ? cloudSettings.minWithdrawalInr
                : prev.minWithdrawalInr ?? DEFAULT_STORE_SETTINGS.minWithdrawalInr,
            reviewMediaRewardInr:
              typeof cloudSettings.reviewMediaRewardInr === 'number'
                ? cloudSettings.reviewMediaRewardInr
                : prev.reviewMediaRewardInr ?? DEFAULT_STORE_SETTINGS.reviewMediaRewardInr,
          };
          try {
            localStorage.setItem('saidul_store_settings_v1', JSON.stringify(merged));
          } catch {
            // ignore storage errors
          }
          return merged;
        });
      });
      void fetchCloudProductStats().then((cloudStats) => {
        if (!active || !cloudStats) return;
        setProductStatsMap((prev) => ({ ...prev, ...cloudStats }));
      });
      if (auth.currentUser?.emailVerified) {
        void fetchWallet(auth.currentUser.uid).then((nextWallet) => {
          if (active && nextWallet) setWallet(nextWallet);
        });
        void fetchCloudOrders().then((cloudOrders) => {
          if (!active || !cloudOrders || cloudOrders.length === 0) return;
          setOrders((prev) => {
            const map = new Map<string, OrderRecord>();
            for (const o of cloudOrders) map.set(o.orderNumber, o);
            for (const o of prev) {
              if (!map.has(o.orderNumber)) map.set(o.orderNumber, o);
            }
            return Array.from(map.values()).sort((a, b) =>
              (b.createdAt || '').localeCompare(a.createdAt || '')
            );
          });
        });
      }
    };

    if (didInitialViewRefreshRef.current) {
      setIsRefreshingPage(true);
      refreshLatestStoreData();
      const doneTimer = window.setTimeout(() => {
        if (active) setIsRefreshingPage(false);
      }, 180);
      const onVisibilityChange = () => {
        if (document.visibilityState === 'visible') {
          refreshLatestStoreData();
        }
      };
      document.addEventListener('visibilitychange', onVisibilityChange);
      window.addEventListener('online', refreshLatestStoreData);
      return () => {
        active = false;
        window.clearTimeout(doneTimer);
        document.removeEventListener('visibilitychange', onVisibilityChange);
        window.removeEventListener('online', refreshLatestStoreData);
      };
    } else {
      didInitialViewRefreshRef.current = true;
    }

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        refreshLatestStoreData();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('online', refreshLatestStoreData);
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('online', refreshLatestStoreData);
    };
  }, [view, selectedProduct?.id]);

  const shortLinkCacheRef = useRef<Map<string, string>>(new Map());
  const shortLinkResolvingRef = useRef<string | null>(null);
  const [resolvedShortLink, setResolvedShortLink] = useState<{
    productId: string;
    resellerId?: string;
    marginInr?: number;
    resellerName?: string;
  } | null>(null);

  // Open product automatically when arriving via ?s=<code>, ?p=<id>, or legacy ?product=<id> link
  useEffect(() => {
    if (handledDeepLinkRef.current) return;
    const params = new URLSearchParams(window.location.search);
    const shortCode = params.get('s')?.trim();
    const directId = params.get('p')?.trim() || params.get('product')?.trim();

    if (shortCode && !resolvedShortLink) {
      if (shortLinkResolvingRef.current === shortCode) return;
      shortLinkResolvingRef.current = shortCode;
      void resolveShortLink(shortCode).then((record) => {
        if (!record) {
          handledDeepLinkRef.current = true;
          return;
        }
        setResolvedShortLink({
          productId: record.productId,
          resellerId: record.resellerId,
          marginInr: record.marginInr,
          resellerName: record.resellerName,
        });
      });
      return;
    }

    const sharedId = resolvedShortLink?.productId || directId;
    if (!sharedId) {
      handledDeepLinkRef.current = true;
      return;
    }
    const found = catalog.find((p) => p.id === sharedId);
    if (found) {
      handledDeepLinkRef.current = true;
      const resellerUid =
        resolvedShortLink?.resellerId ||
        params.get('r')?.trim() ||
        params.get('reseller')?.trim();
      const rawMargin =
        resolvedShortLink?.marginInr ??
        Number(params.get('m') ?? params.get('margin'));
      const resellerName =
        resolvedShortLink?.resellerName ||
        params.get('rn')?.trim() ||
        params.get('rname')?.trim() ||
        undefined;
      if (
        resellerUid &&
        resellerUid.length >= 4 &&
        resellerUid.length <= 128 &&
        Number.isFinite(rawMargin) &&
        rawMargin > 0
      ) {
        const candidate: ResellerContext = {
          resellerId: resellerUid,
          marginInr: Math.min(50000, Math.round(rawMargin)),
          resellerName,
        };
        setIncomingReseller(candidate);
        setIncomingResellerCodOff(false);
        setIncomingResellerCodChecking(true);
        const reqId = ++resellerLinkCheckRef.current;
        void isResellerBlocked(resellerUid).then((codOff) => {
          if (resellerLinkCheckRef.current !== reqId) return;
          setIncomingResellerCodOff(Boolean(codOff));
          setIncomingResellerCodChecking(false);
        });
      } else {
        resellerLinkCheckRef.current++;
        setIncomingReseller(null);
        setIncomingResellerCodOff(false);
        setIncomingResellerCodChecking(false);
      }
      setSelectedProduct(found);
      setView('product');
      window.history.replaceState({ view: 'product', productId: found.id }, '');
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, [catalog, resolvedShortLink]);

  // Check if COD is turned off for the signed-in reseller or any reseller item in active checkout
  useEffect(() => {
    let active = true;
    const selfCodOff = Boolean(userProfile?.resellerBlocked);
    if (selfCodOff) {
      setCartResellerCodDisabled(true);
      setCartResellerCodChecking(false);
      return () => {
        active = false;
      };
    }
    const resellerIds = Array.from(
      new Set(activeCheckoutItems.map((i) => i.resellerId).filter((id): id is string => Boolean(id)))
    );
    if (resellerIds.length === 0) {
      setCartResellerCodDisabled(false);
      setCartResellerCodChecking(false);
      return () => {
        active = false;
      };
    }
    setCartResellerCodChecking(true);
    void Promise.all(resellerIds.map((rid) => isResellerBlocked(rid))).then((flags) => {
      if (!active) return;
      setCartResellerCodDisabled(flags.some(Boolean));
      setCartResellerCodChecking(false);
    });
    return () => {
      active = false;
    };
  }, [activeCheckoutItems, userProfile?.resellerBlocked]);

  // Keep verified customer online presence heartbeat updated (every 2 minutes while tab visible)
  useEffect(() => {
    if (!firebaseUser || !firebaseUser.emailVerified) return;
    const pingPresence = (force = false) => {
      if (document.visibilityState !== 'visible') return;
      const now = Date.now();
      if (!force && now - lastHeartbeatRef.current < 110_000) return;
      lastHeartbeatRef.current = now;
      void upsertMyUserProfile(countryRef.current).then((prof) => {
        if (prof) setUserProfile(prof);
      });
    };
    const intervalId = window.setInterval(() => pingPresence(true), 120_000);
    const onVis = () => {
      if (document.visibilityState === 'visible') pingPresence(false);
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [firebaseUser?.uid, firebaseUser?.emailVerified]);

  useEffect(() => {
    try {
      localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart));
    } catch {
      // ignore storage errors
    }
  }, [cart]);

  useEffect(() => {
    try {
      localStorage.setItem(ORDERS_STORAGE_KEY, JSON.stringify(orders));
    } catch {
      // ignore storage errors
    }
  }, [orders]);

  useEffect(() => {
    try {
      localStorage.setItem(SAVED_ADDRESSES_STORAGE_KEY, JSON.stringify(savedAddresses));
    } catch {
      // ignore storage errors
    }
  }, [savedAddresses]);

  const visibleSavedAddresses = useMemo(() => {
    const deletedIds = new Set(readStorage<string[]>(DELETED_ADDRESS_IDS_KEY, []));
    const uid = firebaseUser?.uid;
    const map = new Map<string, SavedAddressRecord>();
    for (const addr of savedAddresses) {
      if (deletedIds.has(addr.id)) continue;
      if (uid && addr.userId && addr.userId !== uid) continue;
      map.set(addr.id, addr);
    }
    // Also surface previous non-digital order addresses so returning customers see them right away
    for (const ord of orders) {
      if (ord.shippingZone === 'digital') continue;
      if (uid && ord.userId && ord.userId !== uid) continue;
      if (!ord.customer?.address || ord.customer.address.trim().length < 8) continue;
      if (!ord.customer.city || !ord.customer.state || !ord.customer.pincode) continue;
      const addrId = buildSavedAddressId(ord.customer);
      if (deletedIds.has(addrId) || map.has(addrId)) continue;
      map.set(addrId, {
        ...ord.customer,
        id: addrId,
        userId: ord.userId || uid,
        createdAt: ord.createdAt,
        updatedAt: ord.updatedAt || ord.createdAt,
        lastUsedAt: ord.createdAt,
      });
    }
    return Array.from(map.values())
      .sort((a, b) => (b.lastUsedAt || b.updatedAt || '').localeCompare(a.lastUsedAt || a.updatedAt || ''))
      .slice(0, 15);
  }, [savedAddresses, orders, firebaseUser?.uid]);

  const handleDeleteSavedAddress = (addressId: string) => {
    try {
      const prevDeleted = readStorage<string[]>(DELETED_ADDRESS_IDS_KEY, []);
      if (!prevDeleted.includes(addressId)) {
        localStorage.setItem(DELETED_ADDRESS_IDS_KEY, JSON.stringify([...prevDeleted, addressId].slice(-50)));
      }
    } catch {
      // ignore storage errors
    }
    setSavedAddresses((prev) => prev.filter((a) => a.id !== addressId));
    if (auth.currentUser?.emailVerified) {
      void deleteCloudSavedAddress(addressId);
    }
    setToast({ text: 'Saved address removed' });
  };

  useEffect(() => {
    try {
      localStorage.setItem(PROMO_STORAGE_KEY, JSON.stringify(appliedPromo));
    } catch {
      // ignore storage errors
    }
  }, [appliedPromo]);

  useEffect(() => {
    try {
      localStorage.setItem(COUNTRY_STORAGE_KEY, JSON.stringify(country));
    } catch {
      // ignore storage errors
    }
  }, [country]);

  useEffect(() => {
    try {
      localStorage.setItem(CURRENCY_STORAGE_KEY, JSON.stringify(currency));
    } catch {
      // ignore storage errors
    }
  }, [currency]);

  useEffect(() => {
    try {
      localStorage.setItem(WISHLIST_STORAGE_KEY, JSON.stringify(wishlistIds));
    } catch {
      // ignore storage errors
    }
  }, [wishlistIds]);

  useEffect(() => {
    try {
      localStorage.setItem(LIKES_STORAGE_KEY, JSON.stringify(likedIds));
    } catch {
      // ignore storage errors
    }
  }, [likedIds]);

  useEffect(() => {
    try {
      localStorage.setItem(STATS_STORAGE_KEY, JSON.stringify(productStatsMap));
    } catch {
      // ignore storage errors
    }
  }, [productStatsMap]);

  useEffect(() => {
    try {
      localStorage.setItem(REVIEWS_STORAGE_KEY, JSON.stringify(reviewsMap));
    } catch {
      // ignore storage errors
    }
  }, [reviewsMap]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 2800);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const isProductVisibleInCountry = (p: Product, countryCode: string) => {
    if (p.targetMarket === 'india') return countryCode === 'IN';
    if (p.targetMarket === 'international') return countryCode !== 'IN';
    return true;
  };

  const visibleCatalog = useMemo(
    () => catalog.filter((p) => isProductVisibleInCountry(p, country)),
    [catalog, country]
  );

  const dynamicCategories = useMemo(() => {
    const out: ProductCategory[] = [...CATEGORIES];
    const seen = new Set(out.map((c) => c.toLowerCase()));
    for (const p of visibleCatalog) {
      const cat = (p.category || '').trim();
      if (cat && !seen.has(cat.toLowerCase())) {
        seen.add(cat.toLowerCase());
        out.push(cat);
      }
    }
    return out;
  }, [visibleCatalog]);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = visibleCatalog.filter((p) => {
      const matchesCat = activeCategory === 'All' || p.category.toLowerCase() === activeCategory.toLowerCase();
      const matchesQuery =
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.subtitle.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q);
      return matchesCat && matchesQuery;
    });

    if (sortBy === 'price-asc') return [...list].sort((a, b) => a.priceInr - b.priceInr);
    if (sortBy === 'price-desc') return [...list].sort((a, b) => b.priceInr - a.priceInr);
    return list;
  }, [visibleCatalog, activeCategory, searchQuery, sortBy]);

  const cartCount = useMemo(() => cart.reduce((sum, item) => sum + item.quantity, 0), [cart]);

  const activePromoCode = settings.promoCode || 'SAIDUL10';
  const activePromoPct = settings.promoDiscountPercent ?? 10;

  const faqs = useMemo(
    () => [
      {
        q: `How do I get ${activePromoPct}% off my order?`,
        a: `Copy code ${activePromoCode} from the top offer box, add any item to your cart, and apply ${activePromoCode} in your bag or at checkout. Note: promo codes apply to prepaid Razorpay orders only (not Cash on Delivery).`,
      },
      {
        q: 'Is Cash on Delivery (COD) available?',
        a: settings.codEnabled
          ? 'Yes, Cash on Delivery is available on eligible Indian physical products delivered within India. International products and digital gift cards require prepaid online payment, and promo codes cannot be combined with COD.'
          : 'Currently only online prepaid Razorpay payments are enabled.',
      },
      {
        q: 'Which payment methods does Razorpay accept?',
        a: `Currently enabled online methods: ${settings.enabledPaymentMethods.join(', ')}.`,
      },
      {
        q: 'How do cancellations and 6-day returns work?',
        a: `You can cancel before your order is packed (paid orders require valid country-specific bank details for refund). After delivery, you have 6 days to submit a return request with valid bank refund details. Need help? Contact ${settings.supportEmail}${settings.supportPhone ? ` or ${settings.supportPhone}` : ''}.`,
      },
    ],
    [activePromoCode, activePromoPct, settings]
  );

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(activePromoCode);
    } catch {
      // Clipboard API fallback ignored safely
    }
    setCopiedCode(true);
    setAppliedPromo(activePromoCode);
    setToast({ text: `Code ${activePromoCode} copied & applied (${activePromoPct}% off)`, showBag: true });
    window.setTimeout(() => setCopiedCode(false), 2200);
  };

  const handleShareProduct = async (product: Product) => {
    let shareUrl = shortLinkCacheRef.current.get(product.id) || '';
    if (!shareUrl && firebaseUser?.emailVerified) {
      const code = await createShortLink({ productId: product.id });
      if (code) {
        shareUrl = buildShortCodeUrl(code);
        shortLinkCacheRef.current.set(product.id, shareUrl);
      }
    }
    if (!shareUrl) {
      shareUrl = buildProductShareUrl(product.id);
    }
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: `${product.name} — ${settings.storeName}`,
          text: `${product.name} · ${formatMoney(product.priceInr, currency)}`,
          url: shareUrl,
        });
        return;
      } catch (err) {
        // Ignore user cancel; fallback to clipboard only on non-abort errors
        if (err instanceof DOMException && err.name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(shareUrl);
      setToast({ text: `Short link copied! Share "${product.name}"` });
    } catch {
      setToast({ text: shareUrl });
    }
  };

  const handleToggleWishlist = (product: Product) => {
    const currentlySaved = wishlistIds.includes(product.id);
    const nextSaved = !currentlySaved;
    setWishlistIds((prev) =>
      nextSaved ? Array.from(new Set([...prev, product.id])) : prev.filter((id) => id !== product.id)
    );
    setToast({
      text: nextSaved
        ? `Saved "${product.name}" to Wishlist`
        : `Removed "${product.name}" from Wishlist`,
    });
    void toggleCloudWishlist(product.id, nextSaved);
  };

  const handleToggleLike = (product: Product) => {
    const currentlyLiked = likedIds.includes(product.id);
    const nextLiked = !currentlyLiked;
    const currentStats = productStatsMap[product.id] || {
      likeCount: 0,
      reviewCount: 0,
      avgRating: 0,
    };
    const nextLikeCount = Math.max(0, currentStats.likeCount + (nextLiked ? 1 : -1));
    setLikedIds((prev) =>
      nextLiked ? Array.from(new Set([...prev, product.id])) : prev.filter((id) => id !== product.id)
    );
    setProductStatsMap((prev) => ({
      ...prev,
      [product.id]: {
        ...currentStats,
        likeCount: nextLikeCount,
      },
    }));
    void toggleCloudProductLike(product.id, nextLiked, nextLikeCount, currentStats);
  };

  const handleReviewsChange = (
    productId: string,
    reviews: ProductReview[],
    avgRating: number
  ) => {
    setReviewsMap((prev) => ({ ...prev, [productId]: reviews }));
    setProductStatsMap((prev) => ({
      ...prev,
      [productId]: {
        likeCount: prev[productId]?.likeCount || 0,
        reviewCount: reviews.length,
        avgRating,
      },
    }));
  };

  const openPolicy = (tab: PolicyTab) => {
    setPolicyModal({ open: true, tab });
  };

  const refreshOrders = async () => {
    const localOrders = readStorage<OrderRecord[]>(ORDERS_STORAGE_KEY, []);
    if (localOrders.length === 0) return;
    try {
      const updated = await Promise.all(
        localOrders.map(async (order) => {
          try {
            const res = await fetch(`./api/orders/track/${encodeURIComponent(order.orderNumber)}`, {
              headers: { Accept: 'application/json' },
            });
            const ct = res.headers.get('content-type') || '';
            if (!res.ok || !ct.includes('application/json')) return order;
            const live = (await res.json()) as {
              fulfillmentStatus?: OrderRecord['fulfillmentStatus'];
              courierName?: string;
              trackingNumber?: string;
              statusNote?: string;
              deliveredAt?: string;
              cancelledAt?: string;
              cancelReason?: string;
              returnSummary?: {
                requestedAt: string;
                reason: string;
                status: 'Requested' | 'Approved' | 'Rejected' | 'Refunded';
                adminNote?: string;
              } | null;
              updatedAt?: string;
            };
            return {
              ...order,
              fulfillmentStatus: live.fulfillmentStatus || order.fulfillmentStatus || 'Confirmed',
              courierName: live.courierName || undefined,
              trackingNumber: live.trackingNumber || undefined,
              statusNote: live.statusNote || undefined,
              deliveredAt: live.deliveredAt || order.deliveredAt,
              cancelledAt: live.cancelledAt || order.cancelledAt,
              cancelReason: live.cancelReason || order.cancelReason,
              returnRequest:
                live.returnSummary && order.returnRequest
                  ? {
                      ...order.returnRequest,
                      status: live.returnSummary.status,
                      adminNote: live.returnSummary.adminNote || order.returnRequest.adminNote,
                    }
                  : order.returnRequest,
              updatedAt: live.updatedAt || order.updatedAt,
            };
          } catch {
            return order;
          }
        })
      );
      setOrders(updated);
    } catch {
      setOrders(localOrders);
    }
  };

  const pushViewState = (nextView: AppView, productId: string | null = null) => {
    scrollMapRef.current.set(currentSeqRef.current, window.scrollY);
    const nextSeq = historySeqRef.current + 1;
    historySeqRef.current = nextSeq;
    currentSeqRef.current = nextSeq;
    window.history.pushState({ view: nextView, productId, seq: nextSeq }, '');
  };

  const handleBackNavigation = () => {
    if (currentSeqRef.current > 0) {
      window.history.back();
      return;
    }
    handleNavigate('store');
  };

  const handleNavigate = (nextView: AppView, sectionId?: string) => {
    const prevView = viewRef.current;
    if (nextView === 'store' && !sectionId && prevView === 'store') {
      window.scrollTo(0, 0);
      return;
    }
    if (nextView !== 'checkout' && prevView === 'checkout') {
      setBuyNowItems(null);
    }
    pushViewState(nextView, null);
    pendingScrollRestoreRef.current = sectionId ? null : 0;
    setView(nextView);
    if (nextView === 'orders') {
      refreshOrders();
    }
    if (nextView === 'store' && sectionId) {
      window.requestAnimationFrame(() => {
        const el = document.getElementById(sectionId);
        if (el) el.scrollIntoView({ behavior: 'auto', block: 'start' });
      });
    }
  };

  const addToBag = (
    product: Product,
    variant: string,
    quantity: number,
    resellerMeta?: {
      resellerId: string;
      resellerName?: string;
      resellerEmail?: string;
      resellerMarginInr: number;
    }
  ) => {
    if (isOutOfStock(product)) {
      setToast({ text: `"${product.name}" is currently out of stock` });
      return;
    }
    const maxAllowed = getMaxSelectableQuantity(product);
    const cleanReseller =
      resellerMeta && resellerMeta.resellerId && resellerMeta.resellerMarginInr > 0
        ? {
            resellerId: resellerMeta.resellerId,
            resellerName: resellerMeta.resellerName,
            resellerEmail: resellerMeta.resellerEmail,
            resellerMarginInr: Math.min(50000, Math.round(resellerMeta.resellerMarginInr)),
          }
        : null;
    setCart((prev) => {
      const idx = prev.findIndex((i) => i.productId === product.id && i.variant === variant);
      if (idx >= 0) {
        return prev.map((item, i) =>
          i === idx
            ? {
                ...item,
                quantity: Math.min(maxAllowed, item.quantity + quantity),
                ...(cleanReseller || {}),
              }
            : item
        );
      }
      return [
        ...prev,
        {
          productId: product.id,
          variant,
          quantity: Math.min(maxAllowed, quantity),
          ...(cleanReseller || {}),
        },
      ];
    });
    setToast({
      text: cleanReseller
        ? `Added ${product.name} with reseller price to bag`
        : `Added ${product.name} to bag`,
      showBag: true,
    });
  };

  const handleQuickAdd = (product: Product, variant?: string) => {
    if (isOutOfStock(product)) {
      setToast({ text: `"${product.name}" is currently out of stock` });
      return;
    }
    if (getProductSizes(product).length > 0) {
      handleOpenProduct(product);
      setToast({ text: 'Please select your size first' });
      return;
    }
    addToBag(product, variant || product.variants[0], 1);
  };

  const handleOpenProduct = (product: Product) => {
    resellerLinkCheckRef.current++;
    setIncomingReseller(null);
    setIncomingResellerCodOff(false);
    setIncomingResellerCodChecking(false);
    pushViewState('product', product.id);
    pendingScrollRestoreRef.current = 0;
    setSelectedProduct(product);
    setView('product');
  };

  const completeBuyNow = (
    product: Product,
    variant?: string,
    quantity = 1,
    resellerMeta?: {
      resellerId: string;
      resellerName?: string;
      resellerEmail?: string;
      resellerMarginInr: number;
    }
  ) => {
    const maxAllowed = getMaxSelectableQuantity(product);
    const chosenVariant = variant || product.variants[0];
    const cleanReseller =
      resellerMeta && resellerMeta.resellerId && resellerMeta.resellerMarginInr > 0
        ? {
            resellerId: resellerMeta.resellerId,
            resellerName: resellerMeta.resellerName,
            resellerEmail: resellerMeta.resellerEmail,
            resellerMarginInr: Math.min(50000, Math.round(resellerMeta.resellerMarginInr)),
          }
        : null;
    unlockNotificationAudio();
    setBuyNowItems([
      {
        productId: product.id,
        variant: chosenVariant,
        quantity: Math.min(maxAllowed, quantity),
        ...(cleanReseller || {}),
      },
    ]);
    pushViewState('checkout', null);
    pendingScrollRestoreRef.current = 0;
    setView('checkout');
  };

  const handleBuyNow = (
    product: Product,
    variant?: string,
    quantity = 1,
    resellerMeta?: {
      resellerId: string;
      resellerName?: string;
      resellerEmail?: string;
      resellerMarginInr: number;
    }
  ) => {
    if (isOutOfStock(product)) {
      setToast({ text: `"${product.name}" is currently out of stock` });
      return;
    }
    if (!variant && getProductSizes(product).length > 0) {
      handleOpenProduct(product);
      setToast({ text: 'Please select your size first' });
      return;
    }
    // Customers can browse freely, and sign in with Google when clicking Buy Now
    if (!firebaseUser) {
      setPendingAction({ type: 'buyNow', product, variant, quantity, resellerMeta });
      setAuthPromptOpen(true);
      return;
    }
    completeBuyNow(product, variant, quantity, resellerMeta);
  };

  const handleOrderUpdated = (updated: OrderRecord) => {
    setOrders((prev) => {
      const next = prev.map((o) => (o.orderNumber === updated.orderNumber ? updated : o));
      try {
        localStorage.setItem(ORDERS_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const handleUpdateQty = (productId: string, variant: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((item) =>
          item.productId === productId && item.variant === variant
            ? { ...item, quantity: item.quantity + delta }
            : item
        )
        .filter((item) => item.quantity > 0 && item.quantity <= 20)
    );
  };

  const handleRemoveItem = (productId: string, variant: string) => {
    setCart((prev) => prev.filter((item) => !(item.productId === productId && item.variant === variant)));
  };

  const handleOrderComplete = (order: OrderRecord) => {
    const orderWithUser: OrderRecord = auth.currentUser?.uid
      ? { ...order, userId: auth.currentUser.uid }
      : order;

    // Decrement finite stock quantities immediately on purchase
    setCatalog((prev) => {
      const next = prev.map((prod) => {
        if (typeof prod.stockQuantity !== 'number') return prod;
        const orderedQty = order.items
          .filter((i) => i.productId === prod.id)
          .reduce((sum, i) => sum + i.quantity, 0);
        if (orderedQty <= 0) return prod;
        return { ...prod, stockQuantity: Math.max(0, prod.stockQuantity - orderedQty) };
      });
      try {
        localStorage.setItem('saidul_store_catalog_v1', JSON.stringify(next));
      } catch {
        // ignore storage quota errors without deleting saved catalog cache
      }
      return next;
    });

    setOrders((prev) => {
      const next = [orderWithUser, ...prev];
      try {
        localStorage.setItem(ORDERS_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
    if (
      orderWithUser.shippingZone !== 'digital' &&
      orderWithUser.customer.address.trim().length >= 8
    ) {
      const nowIso = new Date().toISOString();
      const addrId = buildSavedAddressId(orderWithUser.customer);
      try {
        const prevDeleted = readStorage<string[]>(DELETED_ADDRESS_IDS_KEY, []);
        if (prevDeleted.includes(addrId)) {
          localStorage.setItem(
            DELETED_ADDRESS_IDS_KEY,
            JSON.stringify(prevDeleted.filter((id) => id !== addrId))
          );
        }
      } catch {
        // ignore storage errors
      }
      setSavedAddresses((prev) => {
        const existing = prev.find((a) => a.id === addrId);
        const entry: SavedAddressRecord = {
          ...orderWithUser.customer,
          id: addrId,
          userId: orderWithUser.userId,
          createdAt: existing?.createdAt || nowIso,
          updatedAt: nowIso,
          lastUsedAt: nowIso,
        };
        return [entry, ...prev.filter((a) => a.id !== addrId)].slice(0, 15);
      });
      if (auth.currentUser?.emailVerified) {
        void saveCloudSavedAddress(orderWithUser.customer);
      }
    }
    const orderSavePromise = saveCloudOrder(orderWithUser);
    if (orderWithUser.walletUsedInr && orderWithUser.walletUsedInr > 0) {
      void deductWalletForOrder(orderWithUser.walletUsedInr).then((nextWallet) => {
        if (nextWallet) setWallet(nextWallet);
      });
    }
    if (auth.currentUser) {
      void markReferralProcessingOnOrder(orderWithUser.orderNumber);
      const resellerEntries = activeCheckoutItems
        .filter((ci) => ci.resellerId && (ci.resellerMarginInr || 0) > 0)
        .map((ci) => {
          const prod = catalog.find((p) => p.id === ci.productId);
          return {
            resellerId: ci.resellerId!,
            resellerName: ci.resellerName,
            resellerEmail: ci.resellerEmail,
            productId: ci.productId,
            productName: prod?.name || 'Product',
            variant: ci.variant,
            quantity: ci.quantity,
            baseUnitPriceInr: prod?.priceInr || 0,
            marginPerUnitInr: ci.resellerMarginInr!,
          };
        });
      if (resellerEntries.length > 0) {
        void orderSavePromise.then((saved) => {
          if (!saved) return;
          return createResellerOrdersForOrder(
            orderWithUser.orderNumber,
            orderWithUser.customer.fullName,
            resellerEntries
          );
        });
      }
    }
    playOrderSuccessSound();
    resellerLinkCheckRef.current++;
    setIncomingReseller(null);
    setIncomingResellerCodOff(false);
    setIncomingResellerCodChecking(false);
    if (buyNowItems) {
      setBuyNowItems(null);
    } else {
      setCart([]);
    }
    setHighlightedOrder(orderWithUser.orderNumber);
    pushViewState('orders', null);
    pendingScrollRestoreRef.current = 0;
    setView('orders');
  };

  const whatsappDigits = (settings.supportWhatsapp || '').replace(/\D/g, '');
  const activeCountryMeta = getCountryByCode(country);

  const handleCountryChange = (nextCode: string, fromAdminPanel = false) => {
    if (fromAdminPanel) {
      try {
        localStorage.setItem(ADMIN_PREVIEW_COUNTRY_KEY, 'true');
      } catch {
        // ignore storage errors
      }
    }
    setCountry(nextCode);
    const meta = getCountryByCode(nextCode);
    setCurrency(meta.currency);
    if (
      viewRef.current === 'product' &&
      selectedProductRef.current &&
      !isProductVisibleInCountry(selectedProductRef.current, nextCode)
    ) {
      setToast({
        text: `This product is not available in ${meta.name}. Showing available products.`,
      });
      setView('store');
      window.history.replaceState({ view: 'store', productId: null, seq: currentSeqRef.current }, '');
    }
  };

  const handleAutoDetectCountry = () => {
    try {
      localStorage.removeItem(ADMIN_PREVIEW_COUNTRY_KEY);
    } catch {
      // ignore storage errors
    }
    const guessed = guessInitialCountryCode();
    const guessedMeta = getCountryByCode(guessed);
    setCountry(guessedMeta.code);
    setCurrency(guessedMeta.currency);
    void detectVisitorCountryCode().then((detectedCode) => {
      const code = detectedCode || guessedMeta.code;
      const meta = getCountryByCode(code);
      setCountry(meta.code);
      setCurrency(meta.currency);
      setToast({ text: `Auto-detected: ${meta.name} (${meta.currency})` });
    });
  };

  const isAdmin = isVerifiedAdminEmail(firebaseUser);

  const handleGoogleSignIn = async () => {
    if (authLoading) return;
    unlockNotificationAudio();
    setAuthLoading(true);
    try {
      const user = await signInWithGoogle();
      if (user) {
        setFirebaseUser(user);
        setAuthPromptOpen(false);
        const action = pendingAction;
        setPendingAction(null);
        if (action?.type === 'buyNow') {
          completeBuyNow(action.product, action.variant, action.quantity, action.resellerMeta);
        } else if (action?.type === 'checkout') {
          setBuyNowItems(null);
          pushViewState('checkout', null);
          pendingScrollRestoreRef.current = 0;
          setView('checkout');
        }
        setToast({
          text: isVerifiedAdminEmail(user)
            ? `Signed in as Admin (${user.email})`
            : `Signed in as ${user.displayName || user.email}`,
        });
      }
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code !== 'auth/popup-closed-by-user' && code !== 'auth/cancelled-popup-request') {
        setToast({
          text:
            code === 'auth/popup-blocked'
              ? 'Popup blocked by browser. Please allow popups and try again.'
              : 'Could not sign in with Google. Please try again.',
        });
      }
    } finally {
      setAuthLoading(false);
    }
  };

  const handleToggleAlerts = async () => {
    if (alertsEnabled) {
      setAlertsEnabled(false);
      setToast({ text: 'New product alerts muted' });
      return;
    }
    const perm = await requestProductAlertPermission();
    setAlertsEnabled(true);
    playNotificationChime();
    if (perm === 'granted') {
      setToast({ text: 'New product alerts & sound enabled!' });
    } else if (perm === 'denied') {
      setToast({ text: 'Browser notification blocked — in-app alert & sound enabled!' });
    } else {
      setToast({ text: 'In-app alert & sound enabled!' });
    }
  };

  const handleGoogleSignOut = async () => {
    try {
      await signOutFirebase();
      setFirebaseUser(null);
      if (view === 'admin') {
        setView('store');
        window.history.replaceState({ view: 'store', productId: null }, '');
      }
      setToast({ text: 'Signed out successfully' });
    } catch {
      setToast({ text: 'Could not sign out. Please try again.' });
    }
  };

  return (
    <div
      data-fx={fxVersion}
      className="flex min-h-screen flex-col bg-[#FAFAFA] text-[#111827] transition-colors dark:bg-black dark:text-white"
    >
      {/* Running promotional banner: Yellow background & Green text (live synced from Admin) */}
      <div
        className="brand-marquee-wrap overflow-hidden border-b border-yellow-500/40 bg-[#FDE047] py-1.5 text-[#15803D] print:hidden"
        role="region"
        aria-label="Store promotion banner"
      >
        <div className="brand-marquee-track items-center text-xs font-extrabold uppercase tracking-wider sm:text-[13px]">
          <div className="flex shrink-0 items-center gap-10 pr-10">
            <span>
              {activePromoPct > 0
                ? `${settings.storeName} ${activePromoPct}% Off Limited Time`
                : `${settings.storeName} — Refer & Earn ${formatMoney(settings.referralRewardInr ?? 50, currency)}`}
            </span>
            <span aria-hidden="true">•</span>
            <span>
              {activePromoPct > 0
                ? `${settings.storeName} ${activePromoPct}% Off Limited Time`
                : `${settings.storeName} — Refer & Earn ${formatMoney(settings.referralRewardInr ?? 50, currency)}`}
            </span>
            <span aria-hidden="true">•</span>
            <span>
              {`Refer & Earn ${formatMoney(settings.referralRewardInr ?? 50, currency)} · Review Photo/Video +${formatMoney(settings.reviewMediaRewardInr ?? 10, currency)}`}
            </span>
            <span aria-hidden="true">•</span>
          </div>
          <div className="flex shrink-0 items-center gap-10 pr-10" aria-hidden="true">
            <span>
              {activePromoPct > 0
                ? `${settings.storeName} ${activePromoPct}% Off Limited Time`
                : `${settings.storeName} — Refer & Earn ${formatMoney(settings.referralRewardInr ?? 50, currency)}`}
            </span>
            <span>•</span>
            <span>
              {activePromoPct > 0
                ? `${settings.storeName} ${activePromoPct}% Off Limited Time`
                : `${settings.storeName} — Refer & Earn ${formatMoney(settings.referralRewardInr ?? 50, currency)}`}
            </span>
            <span>•</span>
            <span>
              {`Refer & Earn ${formatMoney(settings.referralRewardInr ?? 50, currency)} · Review Photo/Video +${formatMoney(settings.reviewMediaRewardInr ?? 10, currency)}`}
            </span>
            <span>•</span>
          </div>
        </div>
      </div>

      <Header
        storeName={settings.storeName}
        activeView={view}
        cartCount={cartCount}
        wishlistCount={wishlistIds.length}
        orderCount={orders.length}
        theme={theme}
        currency={currency}
        currentUser={firebaseUser}
        isAdmin={isAdmin}
        authLoading={authLoading}
        alertsEnabled={alertsEnabled}
        notifications={notificationsList}
        hasUnreadNotification={
          notificationsList.length > 0 && notificationsList[0].id !== lastSeenNotifId
        }
        referralRewardInr={settings.referralRewardInr ?? 50}
        walletBalanceInr={wallet?.balanceInr || 0}
        onOpenReferral={() => setReferralOpen(true)}
        onToggleTheme={toggleTheme}
        onToggleAlerts={handleToggleAlerts}
        onMarkNotificationsRead={() => {
          const newestId = notificationsList[0]?.id;
          if (!newestId) return;
          setLastSeenNotifId(newestId);
          try {
            localStorage.setItem(LAST_SEEN_NOTIF_KEY, newestId);
          } catch {
            // ignore storage errors
          }
        }}
        onViewNotificationProduct={(productId) => {
          const found = catalog.find((p) => p.id === productId);
          if (found) handleOpenProduct(found);
        }}
        onDismissNotification={(id) => {
          setNotificationsList((prev) => prev.filter((item) => item.id !== id));
        }}
        onNavigate={handleNavigate}
        onOpenBag={openBagDrawer}
        onOpenWishlist={() => setWishlistOpen(true)}
        onSignIn={handleGoogleSignIn}
        onSignOut={handleGoogleSignOut}
      />

      <main className="relative flex-1">
        {isRefreshingPage && (
          <div
            key={`bar-${view}-${view === 'product' ? selectedProduct?.id ?? '' : ''}`}
            aria-hidden="true"
            className="pointer-events-none fixed top-0 right-0 left-0 z-[100] h-[2px] overflow-hidden print:hidden"
          >
            <div className="page-refresh-bar h-full w-full bg-gradient-to-r from-[#0284C7] via-[#29B6F6] to-[#1B9E00] opacity-85" />
          </div>
        )}
        <div
          key={`${view}-${view === 'product' ? selectedProduct?.id ?? '' : ''}`}
          className="page-smooth-enter"
        >
        {view === 'admin' ? (
          isAdmin ? (
            <AdminPanel
              country={country}
              currency={currency}
              onCountryChange={(nextCode) => handleCountryChange(nextCode, true)}
              onAutoDetectCountry={handleAutoDetectCountry}
              onCurrencyChange={(nextCur) => {
                try {
                  localStorage.setItem(ADMIN_PREVIEW_COUNTRY_KEY, 'true');
                } catch {
                  // ignore storage errors
                }
                setCurrency(nextCur);
              }}
              onCatalogUpdated={(nextProducts, nextSettings) => {
                setCatalog(nextProducts);
                setSettings(nextSettings);
              }}
              onOrdersUpdated={(nextOrders) => {
                setOrders(nextOrders);
              }}
            />
          ) : (
            <section className="mx-auto max-w-md px-4 py-16 text-center sm:px-6">
              <div className="rounded-2xl bg-white p-8 shadow-sm ring-1 ring-slate-200 dark:bg-[#121212] dark:ring-white/12">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-700 dark:bg-white/10 dark:text-white">
                  <ShieldCheck className="h-6 w-6" aria-hidden="true" />
                </div>
                <h1 className="mt-4 font-display text-xl font-bold text-[#111827] dark:text-white">
                  Owner Access Only
                </h1>
                <p className="mt-2 text-sm text-slate-600 dark:text-neutral-400">
                  {firebaseUser
                    ? `Signed in as ${firebaseUser.email}. Only the store owner account can open the Admin Panel.`
                    : 'Sign in with the store owner Google account to access the Admin Panel.'}
                </p>
                <div className="mt-6 flex flex-col gap-2.5">
                  {!firebaseUser ? (
                    <button
                      type="button"
                      onClick={handleGoogleSignIn}
                      disabled={authLoading}
                      className="inline-flex min-h-[44px] w-full cursor-pointer items-center justify-center rounded-full bg-[#1B9E00] px-5 py-2.5 text-sm font-bold text-white transition-colors hover:bg-[#158000] disabled:opacity-60"
                    >
                      {authLoading ? 'Signing in...' : 'Sign in with Google'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={handleGoogleSignOut}
                      className="inline-flex min-h-[44px] w-full cursor-pointer items-center justify-center rounded-full border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-[#111827] hover:bg-slate-50 dark:border-white/20 dark:bg-white/10 dark:text-white"
                    >
                      Switch Google Account
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleNavigate('store', 'collection')}
                    className="inline-flex min-h-[42px] w-full cursor-pointer items-center justify-center rounded-full text-sm font-semibold text-slate-600 hover:text-[#111827] dark:text-neutral-300 dark:hover:text-white"
                  >
                    Back to Store
                  </button>
                </div>
              </div>
            </section>
          )
        ) : view === 'checkout' ? (
          <CheckoutView
            items={activeCheckoutItems}
            catalog={catalog}
            settings={settings}
            currency={currency}
            country={country}
            onCountryChange={handleCountryChange}
            appliedPromo={appliedPromo}
            onApplyPromo={setAppliedPromo}
            onClearPromo={() => setAppliedPromo('')}
            onBackToStore={handleBackNavigation}
            onOrderComplete={handleOrderComplete}
            defaultName={firebaseUser?.displayName || ''}
            defaultEmail={firebaseUser?.email || ''}
            walletBalanceInr={wallet?.balanceInr || 0}
            resellerCodDisabled={cartResellerCodDisabled || cartResellerCodChecking}
            savedAddresses={visibleSavedAddresses}
            onDeleteSavedAddress={handleDeleteSavedAddress}
          />
        ) : view === 'product' && selectedProduct ? (
          <ProductDetailView
            product={selectedProduct}
            catalog={visibleCatalog}
            storeName={settings.storeName}
            currency={currency}
            countryCode={country}
            codEnabled={
              settings.codEnabled &&
              isProductCodEligible(selectedProduct, country) &&
              !(
                Boolean(userProfile?.resellerBlocked) ||
                (Boolean(incomingReseller) && (incomingResellerCodOff || incomingResellerCodChecking))
              )
            }
            wishlistIds={wishlistIds}
            likedIds={likedIds}
            productStatsMap={productStatsMap}
            productReviews={reviewsMap[selectedProduct.id] || []}
            reviewMediaRewardInr={settings.reviewMediaRewardInr ?? 10}
            hasOrderedProduct={orders.some((o) => {
              const matchesUser =
                !firebaseUser || !o.userId || o.userId === firebaseUser.uid;
              return (
                matchesUser &&
                o.fulfillmentStatus !== 'Cancelled' &&
                o.items.some((i) => i.productId === selectedProduct.id)
              );
            })}
            hasDeliveredProduct={Boolean(
              firebaseUser?.emailVerified &&
                orders.some((o) => {
                  const matchesUser = !o.userId || o.userId === firebaseUser.uid;
                  return (
                    matchesUser &&
                    o.fulfillmentStatus === 'Delivered' &&
                    o.items.some((i) => i.productId === selectedProduct.id)
                  );
                })
            )}
            currentUserId={firebaseUser?.uid}
            currentUserName={firebaseUser?.displayName || undefined}
            currentUserEmail={firebaseUser?.email || undefined}
            incomingReseller={incomingReseller}
            isResellerBlocked={Boolean(userProfile?.resellerBlocked)}
            onWalletUpdated={(nextWallet) => setWallet(nextWallet)}
            onSignIn={handleGoogleSignIn}
            freeShippingLabel={`Worldwide shipping · Free ${country === 'IN' ? 'domestic' : 'worldwide'} shipping over ${formatMoney(country === 'IN' ? settings.freeShippingThresholdInr : settings.freeInternationalShippingThresholdInr, currency)}`}
            onBack={handleBackNavigation}
            onSelectProduct={handleOpenProduct}
            onAddToBag={addToBag}
            onBuyNow={(p, variant, qty, resellerMeta) => handleBuyNow(p, variant, qty, resellerMeta)}
            onShare={handleShareProduct}
            onToggleWishlist={handleToggleWishlist}
            onToggleLike={handleToggleLike}
            onReviewsChange={handleReviewsChange}
          />
        ) : view === 'orders' ? (
          <OrdersView
            orders={orders}
            catalog={catalog}
            settings={settings}
            highlightedOrderNumber={highlightedOrder}
            onBackToStore={() => {
              setHighlightedOrder(null);
              handleNavigate('store');
            }}
            onRefreshOrders={refreshOrders}
            onOrderUpdated={handleOrderUpdated}
            onOpenProduct={(productId) => {
              const found = catalog.find((p) => p.id === productId);
              if (found) handleOpenProduct(found);
            }}
          />
        ) : (
          <>
            {/* Section 1: Brand Store Top Poster Banner */}
            <section className="mx-auto max-w-6xl px-3 pt-4 sm:px-6 sm:pt-5 lg:px-8">
              <button
                type="button"
                onClick={() => handleNavigate('store', 'collection')}
                aria-label="Brand Store — Shop Now"
                className="group block w-full cursor-pointer overflow-hidden rounded-2xl bg-[#04368A] shadow-sm ring-1 ring-slate-200 transition-transform duration-200 hover:shadow-md active:scale-[0.995] dark:shadow-none dark:ring-white/15"
              >
                {!posterImgFailed ? (
                  <img
                    src={HERO_POSTER.src}
                    alt={HERO_POSTER.alt}
                    onError={() => setPosterImgFailed(true)}
                    className="block aspect-[1106/238] w-full object-cover"
                  />
                ) : (
                  <div className="flex aspect-[1106/238] w-full items-center justify-center bg-[#04368A] px-4 text-center text-white">
                    <span className="font-display text-lg font-bold sm:text-2xl">
                      Welcome to Brand Store
                    </span>
                  </div>
                )}
              </button>
            </section>

            {/* Section 2: Special Offer & Copy-Code Box */}
            {activePromoPct > 0 && (
              <section className="mx-auto max-w-6xl px-3 pt-5 sm:px-6 sm:pt-7 lg:px-8">
                <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200 sm:p-7 dark:bg-[#121212] dark:shadow-none dark:ring-white/12">
                  <div className="grid grid-cols-1 items-center gap-5 lg:grid-cols-12">
                    <div className="lg:col-span-7">
                      <h2 className="font-display text-xl font-bold tracking-tight text-[#111827] sm:text-3xl dark:text-white">
                        Special Offer:{' '}
                        <span className="text-[#0284C7] dark:text-[#29B6F6]">Flat {activePromoPct}% Off</span>
                      </h2>
                      <p className="mt-2 text-xs text-slate-600 sm:text-sm dark:text-neutral-300">
                        Apply code <strong className="font-mono text-[#111827] dark:text-white">{activePromoCode}</strong> in your bag or at checkout for an instant {activePromoPct}% discount on prepaid Razorpay orders (not valid on Cash on Delivery).
                      </p>
                    </div>

                    <div className="lg:col-span-5">
                      <div className="flex items-center justify-between gap-3 rounded-xl border-2 border-dashed border-[#0284C7]/70 bg-sky-50 px-4 py-3.5 sm:px-5 sm:py-4 dark:border-[#29B6F6]/70 dark:bg-[#0A161D]">
                        <div className="min-w-0">
                          <span className="text-[11px] font-medium text-[#0284C7] dark:text-[#7DD3FC]">Use code (prepaid only)</span>
                          <p className="truncate font-mono text-lg font-bold tracking-wide text-[#111827] sm:text-2xl dark:text-white">
                            {activePromoCode}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={handleCopyCode}
                          className="inline-flex min-h-[42px] shrink-0 cursor-pointer items-center gap-2 rounded-full bg-[#1B9E00] px-5 py-2 text-xs font-bold text-white transition-colors hover:bg-[#158000] sm:text-sm"
                        >
                          {copiedCode ? (
                            <>
                              <Check className="h-4 w-4" aria-hidden="true" />
                              <span>Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-4 w-4" aria-hidden="true" />
                              <span>Copy</span>
                            </>
                          )}
                        </button>
                      </div>
                      <p className="mt-2 text-center text-[11px] text-slate-500 dark:text-neutral-400">
                        {appliedPromo === activePromoCode
                          ? `Code ${activePromoCode} is active for prepaid Razorpay checkout.`
                          : `Free ${country === 'IN' ? 'domestic' : 'worldwide'} shipping over ${formatMoney(country === 'IN' ? settings.freeShippingThresholdInr : settings.freeInternationalShippingThresholdInr, currency)}`}
                      </p>
                    </div>
                  </div>
                </div>
              </section>
            )}

            {/* Section 3: 2-Column Mobile / 3-Column Desktop Product Grid */}
            <section id="collection" className="mx-auto max-w-6xl scroll-mt-20 px-3 py-8 sm:px-6 sm:py-10 lg:px-8 lg:py-12">
              <div className="flex flex-col gap-3.5">
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <div>
                    <h2 className="font-display text-xl font-bold tracking-tight text-[#111827] sm:text-3xl dark:text-white">
                      Pick Your Products
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-500 sm:text-sm dark:text-neutral-400">
                      {filteredProducts.length}{' '}
                      {filteredProducts.length === 1 ? 'product' : 'products'}
                    </p>
                  </div>

                  <div className="relative w-full sm:w-64">
                    <Search
                      className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-neutral-400"
                      aria-hidden="true"
                    />
                    <input
                      type="search"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search products..."
                      aria-label="Search products"
                      className="min-h-[42px] w-full rounded-full border border-slate-300 bg-white pl-10 pr-4 text-sm text-[#111827] placeholder:text-slate-400 focus:border-[#0284C7] focus:outline-none focus:ring-2 focus:ring-[#0284C7]/25 dark:border-white/15 dark:bg-[#121212] dark:text-white dark:placeholder:text-neutral-500 dark:focus:border-[#29B6F6] dark:focus:ring-[#29B6F6]/25"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5 sm:flex sm:items-center sm:gap-3">
                  <button
                    type="button"
                    onClick={() => setFilterOpen((v) => !v)}
                    className={`inline-flex min-h-[42px] cursor-pointer items-center justify-center gap-2 rounded-full border px-4 text-xs font-semibold transition-colors sm:text-sm ${
                      filterOpen || activeCategory !== 'All'
                        ? 'border-[#0284C7] bg-[#0284C7] text-white dark:border-[#29B6F6] dark:bg-[#29B6F6] dark:text-black'
                        : 'border-slate-300 bg-white text-[#111827] hover:border-slate-400 dark:border-white/15 dark:bg-[#121212] dark:text-white dark:hover:border-white/30'
                    }`}
                  >
                    <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
                    <span className="truncate">{activeCategory === 'All' ? 'Filter' : activeCategory}</span>
                  </button>

                  <div className="relative">
                    <ArrowUpDown
                      className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-neutral-400"
                      aria-hidden="true"
                    />
                    <select
                      value={sortBy}
                      onChange={(e) => setSortBy(e.target.value as 'featured' | 'price-asc' | 'price-desc')}
                      aria-label="Sort products"
                      className="min-h-[42px] w-full cursor-pointer appearance-none rounded-full border border-slate-300 bg-white pl-9 pr-7 text-xs font-semibold text-[#111827] hover:border-slate-400 focus:border-[#0284C7] focus:outline-none sm:text-sm dark:border-white/15 dark:bg-[#121212] dark:text-white dark:hover:border-white/30 dark:focus:border-[#29B6F6]"
                    >
                      <option value="featured">Featured</option>
                      <option value="price-asc">Price: Low to High</option>
                      <option value="price-desc">Price: High to Low</option>
                    </select>
                  </div>
                </div>

                {filterOpen && (
                  <div className="flex flex-wrap items-center gap-2 pt-1" role="tablist" aria-label="Product categories">
                    {dynamicCategories.map((category) => {
                      const active = activeCategory === category;
                      return (
                        <button
                          key={category}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => setActiveCategory(category)}
                          className={`min-h-[36px] cursor-pointer whitespace-nowrap rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                            active
                              ? 'bg-[#0284C7] text-white dark:bg-[#29B6F6] dark:text-black'
                              : 'bg-slate-200/70 text-slate-800 hover:bg-slate-200 dark:bg-[#1A1A1A] dark:text-neutral-200 dark:ring-1 dark:ring-white/10 dark:hover:bg-[#262626]'
                          }`}
                        >
                          {category}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {filteredProducts.length === 0 ? (
                <div className="mt-6 rounded-xl bg-white px-6 py-14 text-center shadow-sm ring-1 ring-slate-200 dark:bg-[#121212] dark:shadow-none dark:ring-white/12">
                  <p className="font-display text-lg font-semibold text-[#111827] dark:text-white">
                    {catalog.length > 0 && visibleCatalog.length === 0
                      ? 'No products for detected region'
                      : 'No matching products'}
                  </p>
                  <p className="mt-1 text-sm text-slate-500 dark:text-neutral-400">
                    {catalog.length > 0 && visibleCatalog.length === 0
                      ? `Showing region: ${country}. Tap below to view the India store products.`
                      : 'Try clearing your search or selecting another category.'}
                  </p>
                  <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                    {catalog.length > 0 && visibleCatalog.length === 0 && country !== 'IN' && (
                      <button
                        type="button"
                        onClick={() => handleCountryChange('IN', false)}
                        className="inline-flex min-h-[40px] cursor-pointer items-center rounded-full bg-[#1B9E00] px-5 py-2 text-xs font-bold text-white hover:bg-[#158000]"
                      >
                        Switch to India Store (IN)
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery('');
                        setActiveCategory('All');
                      }}
                      className="inline-flex min-h-[40px] cursor-pointer items-center rounded-full bg-[#0284C7] px-5 py-2 text-xs font-bold text-white hover:bg-[#0369A1] dark:bg-[#29B6F6] dark:text-black dark:hover:bg-[#7DD3FC]"
                    >
                      Reset Filters
                    </button>
                  </div>
                </div>
              ) : (
                <div className="mt-5 grid grid-cols-2 gap-2.5 sm:mt-6 sm:gap-5 lg:grid-cols-3 lg:gap-6">
                  {filteredProducts.map((product) => (
                    <ProductCard
                      key={product.id}
                      product={product}
                      storeName={settings.storeName}
                      currency={currency}
                      countryCode={country}
                      isWishlisted={wishlistIds.includes(product.id)}
                      isLiked={likedIds.includes(product.id)}
                      stats={productStatsMap[product.id]}
                      onSelect={handleOpenProduct}
                      onAddToCart={handleQuickAdd}
                      onBuyNow={(p, variant) => handleBuyNow(p, variant)}
                      onShare={handleShareProduct}
                      onToggleWishlist={handleToggleWishlist}
                      onToggleLike={handleToggleLike}
                    />
                  ))}
                </div>
              )}
            </section>

            {/* Section 4: Payment & Shipping Guarantees */}
            <section
              id="guarantees"
              className="mx-auto max-w-6xl scroll-mt-20 px-3 py-8 sm:px-6 sm:py-12 lg:px-8"
            >
              <div className="grid grid-cols-1 divide-y divide-slate-200 border-y border-slate-200 md:grid-cols-3 md:divide-x md:divide-y-0 dark:divide-white/10 dark:border-white/10">
                <div className="py-6 md:pr-8">
                  <CreditCard className="h-5 w-5 text-[#0284C7] dark:text-[#29B6F6]" aria-hidden="true" />
                  <h3 className="mt-3 font-display text-base font-semibold text-[#111827] sm:text-lg dark:text-white">
                    Razorpay{settings.codEnabled && country === 'IN' ? ' & Cash on Delivery' : ' Prepaid'}
                  </h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-600 sm:text-sm dark:text-neutral-400">
                    {settings.codEnabled && country === 'IN'
                      ? `Pay online via ${settings.enabledPaymentMethods.join(', ')} (promo eligible) or choose Cash on Delivery on Indian physical items (no promo code on COD).`
                      : `Secure prepaid ${settings.enabledPaymentMethods.join(', ')} payments via Razorpay. Cash on Delivery is available on Indian products inside India only.`}
                  </p>
                </div>
                <div className="py-6 md:px-8">
                  <Truck className="h-5 w-5 text-[#0284C7] dark:text-[#29B6F6]" aria-hidden="true" />
                  <h3 className="mt-3 font-display text-base font-semibold text-[#111827] sm:text-lg dark:text-white">
                    {country === 'IN' ? '7-Day India Delivery' : '29-Day Global Delivery'}
                  </h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-600 sm:text-sm dark:text-neutral-400">
                    Indian products deliver within 7 days and international products within 29 days. Free shipping above {formatMoney(country === 'IN' ? settings.freeShippingThresholdInr : settings.freeInternationalShippingThresholdInr, currency)}.
                  </p>
                </div>
                <div className="py-6 md:pl-8">
                  <RotateCcw className="h-5 w-5 text-[#0284C7] dark:text-[#29B6F6]" aria-hidden="true" />
                  <h3 className="mt-3 font-display text-base font-semibold text-[#111827] sm:text-lg dark:text-white">
                    6-Day Easy Return &amp; Bank Refund
                  </h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-600 sm:text-sm dark:text-neutral-400">
                    Cancel before packing or request a return within 6 days of delivery with verified country-specific bank refund details.
                  </p>
                </div>
              </div>
            </section>

            {/* Section 5: Customer Support (WhatsApp & Email) + FAQ */}
            <section id="support" className="mx-auto max-w-6xl scroll-mt-20 px-3 pb-14 pt-4 sm:px-6 lg:px-8">
              <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
                <div className="lg:col-span-4">
                  <h2 className="font-display text-2xl font-bold tracking-tight text-[#111827] dark:text-white">
                    Customer Support &amp; FAQ
                  </h2>
                  <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-neutral-400">
                    Need help with an order, promo code, or delivery? Contact us directly on WhatsApp or email.
                  </p>
                  <div className="mt-5 flex flex-col gap-2.5 sm:flex-row lg:flex-col">
                    {whatsappDigits && (
                      <a
                        href={`https://wa.me/${whatsappDigits}?text=${encodeURIComponent(`Hi ${settings.storeName}, I need help with a product or order.`)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-full bg-[#1B9E00] px-5 py-2.5 text-sm font-bold text-white transition-colors hover:bg-[#158000]"
                      >
                        <MessageCircle className="h-4 w-4" aria-hidden="true" />
                        <span>WhatsApp Support</span>
                      </a>
                    )}
                    {settings.supportEmail && (
                      <a
                        href={`mailto:${settings.supportEmail}?subject=${encodeURIComponent(`${settings.storeName} Customer Support`)}`}
                        className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-full bg-slate-100 px-5 py-2.5 text-sm font-semibold text-[#111827] ring-1 ring-slate-300 transition-colors hover:bg-[#111827] hover:text-white dark:bg-[#1A1A1A] dark:text-white dark:ring-white/15 dark:hover:bg-white dark:hover:text-black"
                      >
                        <Mail className="h-4 w-4" aria-hidden="true" />
                        <span>Email Support</span>
                      </a>
                    )}
                  </div>
                  <p className="mt-3 text-xs text-slate-500 dark:text-neutral-400">
                    {settings.supportEmail}
                    {settings.supportPhone ? ` · ${settings.supportPhone}` : ''}
                  </p>
                </div>

                <div className="divide-y divide-slate-200 border-t border-slate-200 lg:col-span-8 dark:divide-white/10 dark:border-white/10">
                  {faqs.map((item) => (
                    <div key={item.q} className="py-5">
                      <h3 className="text-sm font-semibold text-[#111827] dark:text-white">{item.q}</h3>
                      <p className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-neutral-400">{item.a}</p>
                    </div>
                  ))}
                </div>
              </div>
            </section>
          </>
        )}
        </div>
      </main>

      <footer className="border-t border-slate-200 bg-white text-slate-600 print:hidden dark:border-white/10 dark:bg-[#0A0A0A] dark:text-neutral-400">
        <div className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-8 text-xs sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-display text-sm font-semibold text-[#111827] dark:text-white">{settings.storeName}</span>
            <span aria-hidden="true">·</span>
            <span>
              {settings.codEnabled && country === 'IN'
                ? 'Razorpay online & Cash on Delivery in India (no promo on COD)'
                : 'Secure prepaid online checkout via Razorpay'}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <button
              type="button"
              onClick={() => openPolicy('privacy')}
              className="cursor-pointer hover:text-[#111827] dark:hover:text-white"
            >
              Privacy
            </button>
            <button
              type="button"
              onClick={() => openPolicy('terms')}
              className="cursor-pointer hover:text-[#111827] dark:hover:text-white"
            >
              Terms
            </button>
            <button
              type="button"
              onClick={() => openPolicy('shipping')}
              className="cursor-pointer hover:text-[#111827] dark:hover:text-white"
            >
              Shipping
            </button>
            <button
              type="button"
              onClick={() => openPolicy('refund')}
              className="cursor-pointer hover:text-[#111827] dark:hover:text-white"
            >
              Return &amp; Refund
            </button>
            <button
              type="button"
              onClick={() => handleNavigate('orders')}
              className="cursor-pointer hover:text-[#111827] dark:hover:text-white"
            >
              Orders
            </button>
            {isAdmin && (
              <button
                type="button"
                onClick={() => handleNavigate('admin')}
                className="cursor-pointer hover:text-[#111827] dark:hover:text-white"
              >
                Admin
              </button>
            )}
            <span>© {new Date().getFullYear()}</span>
          </div>
        </div>
      </footer>

      <CartDrawer
        open={bagOpen}
        items={cart}
        catalog={catalog}
        settings={settings}
        currency={currency}
        country={country}
        appliedPromo={appliedPromo}
        onApplyPromo={setAppliedPromo}
        onClearPromo={() => setAppliedPromo('')}
        onClose={() => closeBagDrawer(false)}
        onUpdateQuantity={handleUpdateQty}
        onRemoveItem={handleRemoveItem}
        onProceedToCheckout={() => {
          closeBagDrawer(true);
          setBuyNowItems(null);
          if (!firebaseUser) {
            setPendingAction({ type: 'checkout' });
            setAuthPromptOpen(true);
            return;
          }
          pushViewState('checkout', null);
          pendingScrollRestoreRef.current = 0;
          setView('checkout');
        }}
      />

      <WishlistDrawer
        open={wishlistOpen}
        wishlistIds={wishlistIds}
        catalog={catalog}
        currency={currency}
        onClose={() => setWishlistOpen(false)}
        onSelectProduct={handleOpenProduct}
        onAddToCart={handleQuickAdd}
        onRemoveWishlist={(productId) => {
          const found = catalog.find((p) => p.id === productId);
          if (found) handleToggleWishlist(found);
          else setWishlistIds((prev) => prev.filter((id) => id !== productId));
        }}
      />

      <PolicyModal
        open={policyModal.open}
        activeTab={policyModal.tab}
        settings={settings}
        onChangeTab={(tab) => setPolicyModal({ open: true, tab })}
        onClose={() => setPolicyModal((prev) => ({ ...prev, open: false }))}
      />

      <ReferralModal
        open={referralOpen}
        currentUser={firebaseUser}
        isAdmin={isAdmin}
        settings={settings}
        country={country}
        currency={currency}
        wallet={wallet}
        userProfile={userProfile}
        catalog={catalog}
        orders={orders}
        wishlistCount={wishlistIds.length}
        reviewsMap={reviewsMap}
        onWalletUpdated={setWallet}
        onProfileUpdated={setUserProfile}
        onOpenProduct={(p) => handleOpenProduct(p)}
        onOpenOrders={() => handleNavigate('orders')}
        onOpenWishlist={() => setWishlistOpen(true)}
        onOpenPolicies={() => handleNavigate('store', 'guarantees')}
        onOpenSupport={() => handleNavigate('store', 'support')}
        onOpenAdmin={() => handleNavigate('admin')}
        onSignIn={handleGoogleSignIn}
        onSignOut={handleGoogleSignOut}
        onClose={() => setReferralOpen(false)}
      />

      <OfflineIndicator />

      {/* Google Sign-In Required Modal (triggered only when clicking Buy Now / Checkout) */}
      {authPromptOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Sign in with Google to continue your order"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-[2px]"
          onClick={() => {
            setAuthPromptOpen(false);
            setPendingAction(null);
          }}
        >
          <div
            className="w-full max-w-sm rounded-2xl bg-white p-6 text-center shadow-2xl ring-1 ring-slate-200 dark:bg-[#141414] dark:ring-white/15"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-sky-50 text-[#0284C7] dark:bg-sky-500/15 dark:text-[#29B6F6]">
              <svg className="h-6 w-6" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#4285F4"
                  d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96z"
                />
              </svg>
            </div>
            <h2 className="mt-4 font-display text-lg font-bold text-[#111827] dark:text-white">
              Sign in to Buy
            </h2>
            <p className="mt-1.5 text-sm text-slate-600 dark:text-neutral-300">
              Please sign in with Google to continue your order and track delivery updates.
            </p>
            <button
              type="button"
              onClick={handleGoogleSignIn}
              disabled={authLoading}
              className="mt-5 flex min-h-[46px] w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-[#1B9E00] px-5 py-2.5 text-sm font-bold text-white shadow-sm transition-colors hover:bg-[#158000] disabled:opacity-60"
            >
              {authLoading ? 'Signing in...' : 'Continue with Google'}
            </button>
            <button
              type="button"
              onClick={() => {
                setAuthPromptOpen(false);
                setPendingAction(null);
              }}
              className="mt-2 flex min-h-[40px] w-full cursor-pointer items-center justify-center rounded-full text-xs font-semibold text-slate-500 hover:text-[#111827] dark:text-neutral-400 dark:hover:text-white"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Real-time New Product Arrival Banner */}
      {newProductAlert && (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-20 right-4 left-4 z-50 mx-auto flex max-w-md items-center gap-3 rounded-2xl bg-white p-3 shadow-2xl ring-2 ring-emerald-500/60 sm:left-auto dark:bg-[#121A14] dark:ring-emerald-500/50"
        >
          {newProductAlert.imageUrl ? (
            <img
              src={newProductAlert.imageUrl}
              alt={newProductAlert.name}
              className="h-12 w-12 shrink-0 rounded-xl object-cover ring-1 ring-slate-200 dark:ring-white/10"
            />
          ) : (
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-[#1B9E00] dark:bg-emerald-500/20 dark:text-emerald-300">
              <Bell className="h-5 w-5" aria-hidden="true" />
            </div>
          )}
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-bold uppercase tracking-wide text-[#1B9E00] dark:text-emerald-400">
              New Product Arrived!
            </p>
            <p className="truncate text-sm font-semibold text-[#111827] dark:text-white">
              {newProductAlert.name}
            </p>
            <p className="font-mono text-xs text-slate-600 dark:text-neutral-300">
              {formatMoney(newProductAlert.priceInr, currency)}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              const prod = newProductAlert;
              setNewProductAlert(null);
              handleOpenProduct(prod);
            }}
            className="shrink-0 cursor-pointer rounded-full bg-[#1B9E00] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[#158000]"
          >
            View
          </button>
          <button
            type="button"
            onClick={() => setNewProductAlert(null)}
            aria-label="Dismiss new product notification"
            className="shrink-0 cursor-pointer rounded-full p-1 text-slate-400 hover:bg-slate-100 hover:text-[#111827] dark:hover:bg-white/10 dark:hover:text-white"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 right-4 left-4 z-50 mx-auto flex max-w-md items-center justify-between gap-2.5 rounded-full bg-[#111827] px-5 py-3 text-xs font-medium text-white shadow-2xl ring-1 ring-white/20 sm:left-auto dark:bg-[#1A1A1A]"
        >
          <span className="flex items-center gap-2 truncate">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-[#22C55E]" aria-hidden="true" />
            <span className="truncate">{toast.text}</span>
          </span>
          {toast.showBag && (
            <button
              type="button"
              onClick={() => {
                setToast(null);
                openBagDrawer();
              }}
              className="shrink-0 cursor-pointer font-bold text-[#29B6F6] underline underline-offset-2 hover:text-white"
            >
              View Bag
            </button>
          )}
        </div>
      )}
    </div>
  );
}
