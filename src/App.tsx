import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  ArrowUpDown,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  Globe,
  Mail,
  MessageCircle,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Truck,
} from 'lucide-react';
import { AdminPanel } from './components/AdminPanel';
import { CartDrawer } from './components/CartDrawer';
import { CheckoutView } from './components/CheckoutView';
import { AppView, Header } from './components/Header';
import { OrdersView } from './components/OrdersView';
import { ProductCard } from './components/ProductCard';
import { ProductDetailView } from './components/ProductDetailView';
import {
  COUNTRIES,
  DEFAULT_STORE_SETTINGS,
  formatMoney,
  getCountryByCode,
  SUPPORTED_CURRENCIES,
} from './catalog/pricing';
import { HERO_POSTER, hydrateProductImages, PRODUCTS } from './catalog/products';
import { CartItem, CurrencyCode, OrderRecord, Product, ProductCategory, StoreSettings } from './types';

const CART_STORAGE_KEY = 'saidul_store_cart_v1';
const ORDERS_STORAGE_KEY = 'saidul_store_orders_v1';
const PROMO_STORAGE_KEY = 'saidul_store_promo_v1';
const COUNTRY_STORAGE_KEY = 'saidul_store_country_v1';
const CURRENCY_STORAGE_KEY = 'saidul_store_currency_v1';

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
  const [orders, setOrders] = useState<OrderRecord[]>(() =>
    readStorage<OrderRecord[]>(ORDERS_STORAGE_KEY, [])
  );
  const [appliedPromo, setAppliedPromo] = useState<string>(() =>
    readStorage<string>(PROMO_STORAGE_KEY, '')
  );
  const [country, setCountry] = useState<string>(() =>
    readStorage<string>(COUNTRY_STORAGE_KEY, 'IN')
  );
  const [currency, setCurrency] = useState<CurrencyCode>(() =>
    readStorage<CurrencyCode>(CURRENCY_STORAGE_KEY, 'INR')
  );
  const [bagOpen, setBagOpen] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [activeCategory, setActiveCategory] = useState<ProductCategory>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<'featured' | 'price-asc' | 'price-desc'>('featured');
  const [copiedCode, setCopiedCode] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [highlightedOrder, setHighlightedOrder] = useState<string | null>(null);
  const [posterImgFailed, setPosterImgFailed] = useState(false);

  const bagOpenRef = useRef(bagOpen);
  const catalogRef = useRef(catalog);
  const viewRef = useRef(view);
  const selectedProductRef = useRef(selectedProduct);
  const closingBagFromPopRef = useRef(false);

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

  // Sync browser/mobile hardware Back button with app views
  useEffect(() => {
    window.history.replaceState({ view: 'store', productId: null }, '');
    const handlePopState = (event: PopStateEvent) => {
      const state = event.state as {
        view?: AppView;
        productId?: string | null;
        lightbox?: boolean;
        drawer?: boolean;
      } | null;
      if (state?.lightbox || state?.drawer) return;
      if (bagOpenRef.current) {
        closingBagFromPopRef.current = true;
        setBagOpen(false);
        return;
      }
      const nextView = state?.view || 'store';
      if (nextView === 'product' && state?.productId) {
        const found = catalogRef.current.find((p) => p.id === state.productId);
        if (found) {
          setSelectedProduct(found);
          setView('product');
          window.scrollTo({ top: 0, behavior: 'auto' });
          return;
        }
      }
      setView(nextView === 'product' ? 'store' : nextView);
      window.scrollTo({ top: 0, behavior: 'auto' });
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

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
    const applyLocalFallback = () => {
      if (!active) return;
      const localProducts = readStorage<Product[] | null>('saidul_store_catalog_v1', null);
      if (Array.isArray(localProducts) && localProducts.length > 0) {
        setCatalog(hydrateProductImages(localProducts));
      }
      const localSettings = readStorage<Partial<StoreSettings> | null>('saidul_store_settings_v1', null);
      if (localSettings) {
        setSettings({
          ...DEFAULT_STORE_SETTINGS,
          ...localSettings,
          storeName: localSettings.storeName || DEFAULT_STORE_SETTINGS.storeName,
          promoCode: localSettings.promoCode || DEFAULT_STORE_SETTINGS.promoCode,
          promoDiscountPercent:
            typeof localSettings.promoDiscountPercent === 'number'
              ? localSettings.promoDiscountPercent
              : DEFAULT_STORE_SETTINGS.promoDiscountPercent,
          codEnabled: false,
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
        if (Array.isArray(data.products) && data.products.length > 0) {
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
            codEnabled: false,
          });
        }
      })
      .catch(() => {
        applyLocalFallback();
      });
    return () => {
      active = false;
    };
  }, []);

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
    if (!toastMsg) return;
    const timer = window.setTimeout(() => setToastMsg(null), 2800);
    return () => window.clearTimeout(timer);
  }, [toastMsg]);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = catalog.filter((p) => {
      const matchesCat = activeCategory === 'All' || p.category === activeCategory;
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
  }, [catalog, activeCategory, searchQuery, sortBy]);

  const cartCount = useMemo(() => cart.reduce((sum, item) => sum + item.quantity, 0), [cart]);

  const activePromoCode = settings.promoCode || 'SAIDUL10';
  const activePromoPct = settings.promoDiscountPercent ?? 10;

  const faqs = useMemo(
    () => [
      {
        q: `How do I get ${activePromoPct}% off my order?`,
        a: `Copy code ${activePromoCode} from the top offer box, add any item to your cart, and apply ${activePromoCode} in your bag or at checkout before paying with Razorpay.`,
      },
      {
        q: 'Why is Cash on Delivery not available?',
        a: 'All orders require prepaid online confirmation through Razorpay so inventory is reserved instantly and dispatches move out without delays.',
      },
      {
        q: 'Which payment methods does Razorpay accept?',
        a: `Currently enabled prepaid methods: ${settings.enabledPaymentMethods.join(', ')}.`,
      },
      {
        q: 'Can I replace a damaged product?',
        a: `Yes. Unopened items and manufacturing defects qualify for a 7-day replacement. Reach us at ${settings.supportEmail}${settings.supportPhone ? ` or ${settings.supportPhone}` : ''}.`,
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
    setToastMsg(`Code ${activePromoCode} copied & applied (${activePromoPct}% off)`);
    window.setTimeout(() => setCopiedCode(false), 2200);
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

  const handleNavigate = (nextView: AppView, sectionId?: string) => {
    setView(nextView);
    window.history.pushState({ view: nextView, productId: null }, '');
    if (nextView === 'orders') {
      refreshOrders();
    }
    if (nextView === 'store' && sectionId) {
      window.setTimeout(() => {
        const el = document.getElementById(sectionId);
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 40);
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const addToBag = (product: Product, variant: string, quantity: number) => {
    setCart((prev) => {
      const idx = prev.findIndex((i) => i.productId === product.id && i.variant === variant);
      if (idx >= 0) {
        return prev.map((item, i) =>
          i === idx ? { ...item, quantity: Math.min(20, item.quantity + quantity) } : item
        );
      }
      return [...prev, { productId: product.id, variant, quantity }];
    });
    setToastMsg(`Added ${product.name} to bag`);
  };

  const handleQuickAdd = (product: Product) => {
    addToBag(product, product.variants[0], 1);
  };

  const handleOpenProduct = (product: Product) => {
    setSelectedProduct(product);
    setView('product');
    window.history.pushState({ view: 'product', productId: product.id }, '');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleBuyNow = (product: Product, variant?: string, quantity = 1) => {
    const chosenVariant = variant || product.variants[0];
    setCart((prev) => {
      const idx = prev.findIndex((i) => i.productId === product.id && i.variant === chosenVariant);
      if (idx >= 0) {
        return prev.map((item, i) =>
          i === idx ? { ...item, quantity: Math.min(20, item.quantity + quantity) } : item
        );
      }
      return [...prev, { productId: product.id, variant: chosenVariant, quantity }];
    });
    setView('checkout');
    window.history.pushState({ view: 'checkout', productId: null }, '');
    window.scrollTo({ top: 0, behavior: 'smooth' });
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
    setOrders((prev) => {
      const next = [order, ...prev];
      try {
        localStorage.setItem(ORDERS_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
    setCart([]);
    setHighlightedOrder(order.orderNumber);
    setView('orders');
    window.history.pushState({ view: 'orders', productId: null }, '');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const whatsappDigits = (settings.supportWhatsapp || '').replace(/\D/g, '');
  const activeCountryMeta = getCountryByCode(country);

  const handleCountryChange = (nextCode: string) => {
    setCountry(nextCode);
    const meta = getCountryByCode(nextCode);
    setCurrency(meta.currency);
  };

  return (
    <div className="flex min-h-screen flex-col bg-[#FAFAFA] text-[#1C2B33]">
      <Header
        storeName={settings.storeName}
        activeView={view}
        cartCount={cartCount}
        orderCount={orders.length}
        onNavigate={handleNavigate}
        onOpenBag={openBagDrawer}
      />

      {/* Sleek Worldwide Country & Currency Bar */}
      <div className="border-b border-slate-200 bg-white print:hidden">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-2 text-xs text-slate-600 sm:px-6 lg:px-8">
          <div className="flex items-center gap-1.5 font-medium text-[#1C2B33]">
            <Globe className="h-3.5 w-3.5 text-[#EA8C1E]" aria-hidden="true" />
            <span>Worldwide shipping to {activeCountryMeta.name === 'Other Country (Worldwide)' ? 'all countries' : `${activeCountryMeta.name} & worldwide`}</span>
          </div>
          <div className="flex items-center gap-2">
            <label htmlFor="global-country" className="sr-only">
              Ship to country
            </label>
            <select
              id="global-country"
              value={country}
              onChange={(e) => handleCountryChange(e.target.value)}
              className="h-8 max-w-[155px] cursor-pointer rounded-md border border-slate-200 bg-slate-50 px-2 text-xs font-medium text-[#1C2B33] focus:border-[#EA8C1E] focus:outline-none"
            >
              {COUNTRIES.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.name}
                </option>
              ))}
            </select>
            <label htmlFor="global-currency" className="sr-only">
              Display currency
            </label>
            <select
              id="global-currency"
              value={currency}
              onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
              className="h-8 cursor-pointer rounded-md border border-slate-200 bg-slate-50 px-2 text-xs font-semibold text-[#1C2B33] focus:border-[#EA8C1E] focus:outline-none"
            >
              {SUPPORTED_CURRENCIES.map((cur) => (
                <option key={cur.code} value={cur.code}>
                  {cur.label}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      <main className="flex-1">
        {view === 'admin' ? (
          <AdminPanel
            onCatalogUpdated={(nextProducts, nextSettings) => {
              setCatalog(nextProducts);
              setSettings(nextSettings);
            }}
            onOrdersUpdated={(nextOrders) => {
              setOrders(nextOrders);
            }}
          />
        ) : view === 'checkout' ? (
          <CheckoutView
            items={cart}
            catalog={catalog}
            settings={settings}
            currency={currency}
            country={country}
            onCountryChange={handleCountryChange}
            appliedPromo={appliedPromo}
            onApplyPromo={setAppliedPromo}
            onClearPromo={() => setAppliedPromo('')}
            onBackToStore={() => handleNavigate('store', 'collection')}
            onOrderComplete={handleOrderComplete}
          />
        ) : view === 'product' && selectedProduct ? (
          <ProductDetailView
            product={selectedProduct}
            catalog={catalog}
            storeName={settings.storeName}
            currency={currency}
            freeShippingLabel={`Worldwide shipping · Free ${country === 'IN' ? 'domestic' : 'worldwide'} shipping over ${formatMoney(country === 'IN' ? settings.freeShippingThresholdInr : settings.freeInternationalShippingThresholdInr, currency)}`}
            onBack={() => handleNavigate('store', 'collection')}
            onSelectProduct={handleOpenProduct}
            onAddToBag={addToBag}
            onBuyNow={(p, variant, qty) => handleBuyNow(p, variant, qty)}
          />
        ) : view === 'orders' ? (
          <OrdersView
            orders={orders}
            settings={settings}
            highlightedOrderNumber={highlightedOrder}
            onBackToStore={() => handleNavigate('store', 'collection')}
            onRefreshOrders={refreshOrders}
            onOrderUpdated={handleOrderUpdated}
          />
        ) : (
          <>
            {/* Section 1: Saidul Store Top Poster Banner */}
            <section className="mx-auto max-w-6xl px-4 pt-5 sm:px-6 lg:px-8">
              <div className="relative overflow-hidden rounded-2xl bg-[#1C2B33] shadow-sm">
                {!posterImgFailed ? (
                  <img
                    src={HERO_POSTER.src}
                    alt={HERO_POSTER.alt}
                    referrerPolicy="no-referrer"
                    onError={() => setPosterImgFailed(true)}
                    className="h-[250px] w-full object-cover object-right sm:h-[320px] lg:h-[360px]"
                  />
                ) : (
                  <div className="h-[250px] w-full bg-[#1C2B33] sm:h-[320px]" />
                )}

                {/* Measured gradient scrim for crisp contrast on text */}
                <div className="absolute inset-0 bg-gradient-to-r from-[#141E24]/95 via-[#1C2B33]/75 to-transparent" />

                <div className="absolute inset-0 flex flex-col justify-center p-6 sm:p-10 lg:p-14">
                  <p className="text-xs font-semibold text-[#F5B041]">
                    Official Storefront
                    <span className="mx-1.5" aria-hidden="true">·</span>
                    Prepaid Online via Razorpay
                  </p>
                  <h1 className="mt-2 max-w-xl text-balance font-display text-[clamp(2rem,4.4vw,3.5rem)] font-bold leading-[1.05] tracking-tight text-white">
                    {settings.storeName}
                  </h1>
                  <p className="mt-3 max-w-md text-sm leading-relaxed text-slate-200 sm:text-[15px]">
                    Everyday audio, desk lighting, carry, and essentials — shipped worldwide with prepaid Razorpay checkout.
                  </p>
                  <div className="mt-5 flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={() => handleNavigate('store', 'collection')}
                      className="inline-flex min-h-[42px] cursor-pointer items-center gap-2 whitespace-nowrap rounded-full bg-[#EA8C1E] px-5 py-2.5 text-sm font-bold text-[#141E24] transition-colors hover:bg-[#F59E0B]"
                    >
                      <span>Shop Now</span>
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </button>
                    <span className="text-xs font-medium text-slate-200">
                      Extra {activePromoPct}% off with {activePromoCode}
                    </span>
                  </div>
                </div>
              </div>
            </section>

            {/* Section 2: Screenshot-Inspired Special Offer & Copy-Code Box */}
            {activePromoPct > 0 && (
              <section className="mx-auto max-w-6xl px-4 pt-8 sm:px-6 lg:px-8">
                <div className="rounded-2xl bg-white p-6 ring-1 ring-slate-200/90 sm:p-8">
                  <div className="grid grid-cols-1 items-center gap-6 lg:grid-cols-12">
                    <div className="lg:col-span-7">
                      <h2 className="font-display text-2xl font-bold tracking-tight text-[#1C2B33] sm:text-3xl">
                        Special Offer:{' '}
                        <span className="text-[#EA8C1E]">Flat {activePromoPct}% Off</span>
                      </h2>
                      <div className="mt-3 inline-block bg-[#EA8C1E] px-3 py-1 text-xs font-bold uppercase tracking-wide text-[#141E24]">
                        Use Code {activePromoCode} on Every Product
                      </div>

                      <div className="mt-5">
                        <span className="inline-block bg-[#1C2B33] px-2.5 py-0.5 text-xs font-semibold text-white">
                          How to avail:
                        </span>
                        <ul className="mt-2.5 space-y-1.5 text-sm text-slate-700">
                          <li>• Add any product from {settings.storeName} to your cart or tap Buy.</li>
                          <li>
                            • Apply code <strong className="font-mono text-[#1C2B33]">{activePromoCode}</strong> in your bag or at checkout.
                          </li>
                          <li>• Get an instant {activePromoPct}% discount when paying with Razorpay.</li>
                        </ul>
                      </div>
                    </div>

                    {/* Signature dashed promo copy box */}
                    <div className="lg:col-span-5">
                      <div className="flex items-center justify-between gap-3 rounded-xl border-2 border-dashed border-[#EA8C1E] bg-[#FFF9F0] px-5 py-4">
                        <div className="min-w-0">
                          <span className="text-xs font-medium text-slate-600">Use code</span>
                          <p className="truncate font-mono text-xl font-bold tracking-wide text-[#1C2B33] sm:text-2xl">
                            {activePromoCode}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={handleCopyCode}
                          className="inline-flex min-h-[44px] shrink-0 cursor-pointer items-center gap-2 rounded-full bg-[#1C2B33] px-6 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#EA8C1E] hover:text-[#141E24]"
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
                      <p className="mt-2 text-center text-xs text-slate-500">
                        {appliedPromo === activePromoCode
                          ? `Code ${activePromoCode} is active in your bag.`
                          : `Prepaid Razorpay orders · Free ${country === 'IN' ? 'domestic' : 'worldwide'} shipping over ${formatMoney(country === 'IN' ? settings.freeShippingThresholdInr : settings.freeInternationalShippingThresholdInr, currency)}`}
                      </p>
                    </div>
                  </div>
                </div>
              </section>
            )}

            {/* Section 3: Pick Your Products Grid */}
            <section id="collection" className="mx-auto max-w-6xl scroll-mt-20 px-4 py-10 sm:px-6 lg:px-8 lg:py-14">
              <div className="flex flex-col gap-4">
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <div>
                    <h2 className="font-display text-2xl font-bold uppercase tracking-tight text-[#1C2B33] sm:text-3xl">
                      Pick Your Products
                    </h2>
                    <p className="mt-1 text-sm text-slate-600">
                      {filteredProducts.length}{' '}
                      {filteredProducts.length === 1 ? 'product' : 'products'}
                    </p>
                  </div>

                  {/* Clean search input */}
                  <div className="relative w-full sm:w-64">
                    <Search
                      className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                      aria-hidden="true"
                    />
                    <input
                      type="search"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search products..."
                      aria-label="Search products"
                      className="min-h-[42px] w-full rounded-full border border-slate-300 bg-white pl-10 pr-4 text-sm text-[#1C2B33] placeholder:text-slate-400 focus:border-[#EA8C1E] focus:outline-none focus:ring-2 focus:ring-[#EA8C1E]/20"
                    />
                  </div>
                </div>

                {/* Screenshot-style rounded Filter & Sort controls */}
                <div className="grid grid-cols-2 gap-3 sm:flex sm:items-center">
                  <button
                    type="button"
                    onClick={() => setFilterOpen((v) => !v)}
                    className={`inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-full border px-5 text-sm font-semibold transition-colors ${
                      filterOpen || activeCategory !== 'All'
                        ? 'border-[#1C2B33] bg-[#1C2B33] text-white'
                        : 'border-slate-300 bg-white text-[#1C2B33] hover:border-slate-400'
                    }`}
                  >
                    <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
                    <span>{activeCategory === 'All' ? 'Filter' : `Filter: ${activeCategory}`}</span>
                  </button>

                  <div className="relative">
                    <ArrowUpDown
                      className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-600"
                      aria-hidden="true"
                    />
                    <select
                      value={sortBy}
                      onChange={(e) => setSortBy(e.target.value as 'featured' | 'price-asc' | 'price-desc')}
                      aria-label="Sort products"
                      className="min-h-[44px] w-full cursor-pointer appearance-none rounded-full border border-slate-300 bg-white pl-10 pr-8 text-sm font-semibold text-[#1C2B33] hover:border-slate-400 focus:border-[#EA8C1E] focus:outline-none"
                    >
                      <option value="featured">Featured</option>
                      <option value="price-asc">Price: Low to High</option>
                      <option value="price-desc">Price: High to Low</option>
                    </select>
                  </div>
                </div>

                {/* Expandable category tabs */}
                {filterOpen && (
                  <div className="flex flex-wrap items-center gap-2 pt-1" role="tablist" aria-label="Product categories">
                    {CATEGORIES.map((category) => {
                      const active = activeCategory === category;
                      return (
                        <button
                          key={category}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => setActiveCategory(category)}
                          className={`min-h-[38px] cursor-pointer whitespace-nowrap rounded-full px-4 py-1.5 text-xs font-semibold transition-colors ${
                            active
                              ? 'bg-[#EA8C1E] text-[#141E24]'
                              : 'bg-slate-200/70 text-[#1C2B33] hover:bg-slate-200'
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
                <div className="mt-8 rounded-xl bg-white px-6 py-14 text-center ring-1 ring-slate-200/80">
                  <p className="font-display text-lg font-semibold text-[#1C2B33]">No matching products</p>
                  <p className="mt-1 text-sm text-slate-600">Try clearing your search or selecting another category.</p>
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setActiveCategory('All');
                    }}
                    className="mt-4 inline-flex min-h-[40px] cursor-pointer items-center rounded-full bg-[#1C2B33] px-5 py-2 text-xs font-semibold text-white hover:bg-[#EA8C1E] hover:text-[#141E24]"
                  >
                    Reset Filters
                  </button>
                </div>
              ) : (
                <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-6 lg:grid-cols-3 lg:gap-7">
                  {filteredProducts.map((product) => (
                    <ProductCard
                      key={product.id}
                      product={product}
                      storeName={settings.storeName}
                      currency={currency}
                      onSelect={handleOpenProduct}
                      onAddToCart={handleQuickAdd}
                      onBuyNow={(p) => handleBuyNow(p)}
                    />
                  ))}
                </div>
              )}
            </section>

            {/* Section 4: Payment & Shipping Guarantees */}
            <section
              id="guarantees"
              className="mx-auto max-w-6xl scroll-mt-20 px-4 py-10 sm:px-6 lg:px-8 lg:py-14"
            >
              <div className="grid grid-cols-1 divide-y divide-slate-200 border-y border-slate-200 md:grid-cols-3 md:divide-x md:divide-y-0">
                <div className="py-7 md:pr-8">
                  <CreditCard className="h-5 w-5 text-[#EA8C1E]" aria-hidden="true" />
                  <h3 className="mt-3 font-display text-lg font-semibold text-[#1C2B33]">
                    Razorpay Prepaid Only
                  </h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                    Secure {settings.enabledPaymentMethods.join(', ')} payments via Razorpay. Cash on Delivery is not offered on any item.
                  </p>
                </div>
                <div className="py-7 md:px-8">
                  <Truck className="h-5 w-5 text-[#EA8C1E]" aria-hidden="true" />
                  <h3 className="mt-3 font-display text-lg font-semibold text-[#1C2B33]">
                    Worldwide Express Dispatch
                  </h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                    Shipping to India and international destinations worldwide. Free shipping above {formatMoney(country === 'IN' ? settings.freeShippingThresholdInr : settings.freeInternationalShippingThresholdInr, currency)}.
                  </p>
                </div>
                <div className="py-7 md:pl-8">
                  <RotateCcw className="h-5 w-5 text-[#EA8C1E]" aria-hidden="true" />
                  <h3 className="mt-3 font-display text-lg font-semibold text-[#1C2B33]">
                    7-Day Easy Replacement
                  </h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                    Every physical product carries a 7-day replacement window for transit damage or manufacturing issues.
                  </p>
                </div>
              </div>
            </section>

            {/* Section 5: Customer Support (WhatsApp & Email) + FAQ */}
            <section id="support" className="mx-auto max-w-6xl scroll-mt-20 px-4 pb-16 pt-4 sm:px-6 lg:px-8">
              <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
                <div className="lg:col-span-4">
                  <h2 className="font-display text-2xl font-bold tracking-tight text-[#1C2B33]">
                    Customer Support &amp; FAQ
                  </h2>
                  <p className="mt-2 text-sm leading-relaxed text-slate-600">
                    Need help with an order, promo code, or delivery? Contact us directly on WhatsApp or email.
                  </p>
                  <div className="mt-5 flex flex-col gap-2.5 sm:flex-row lg:flex-col">
                    {whatsappDigits && (
                      <a
                        href={`https://wa.me/${whatsappDigits}?text=${encodeURIComponent(`Hi ${settings.storeName}, I need help with a product or order.`)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-full bg-[#16A34A] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#15803D]"
                      >
                        <MessageCircle className="h-4 w-4" aria-hidden="true" />
                        <span>WhatsApp Support</span>
                      </a>
                    )}
                    {settings.supportEmail && (
                      <a
                        href={`mailto:${settings.supportEmail}?subject=${encodeURIComponent(`${settings.storeName} Customer Support`)}`}
                        className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-full bg-[#1C2B33] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#EA8C1E] hover:text-[#141E24]"
                      >
                        <Mail className="h-4 w-4" aria-hidden="true" />
                        <span>Email Support</span>
                      </a>
                    )}
                  </div>
                  <p className="mt-3 text-xs text-slate-500">
                    {settings.supportEmail}
                    {settings.supportPhone ? ` · ${settings.supportPhone}` : ''}
                  </p>
                </div>

                <div className="divide-y divide-slate-200 border-t border-slate-200 lg:col-span-8">
                  {faqs.map((item) => (
                    <div key={item.q} className="py-5">
                      <h3 className="text-sm font-semibold text-[#1C2B33]">{item.q}</h3>
                      <p className="mt-1.5 text-sm leading-relaxed text-slate-600">{item.a}</p>
                    </div>
                  ))}
                </div>
              </div>
            </section>
          </>
        )}
      </main>

      <footer className="border-t border-slate-200 bg-[#1C2B33] text-slate-300 print:hidden">
        <div className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-8 text-xs sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-display text-sm font-semibold text-white">{settings.storeName}</span>
            <span aria-hidden="true">·</span>
            <span>Prepaid online checkout via Razorpay (No COD)</span>
          </div>
          <div className="flex items-center gap-5">
            <button
              type="button"
              onClick={() => handleNavigate('store', 'collection')}
              className="cursor-pointer hover:text-white"
            >
              Shop
            </button>
            <button
              type="button"
              onClick={() => handleNavigate('orders')}
              className="cursor-pointer hover:text-white"
            >
              Orders
            </button>
            <button
              type="button"
              onClick={() => handleNavigate('admin')}
              className="cursor-pointer hover:text-white"
            >
              Admin
            </button>
            <button
              type="button"
              onClick={() => handleNavigate('store', 'support')}
              className="cursor-pointer hover:text-white"
            >
              Support
            </button>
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
          setView('checkout');
          window.history.pushState({ view: 'checkout', productId: null }, '');
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
      />

      {toastMsg && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 right-5 z-50 flex items-center gap-2.5 rounded-full bg-[#1C2B33] px-5 py-3 text-xs font-medium text-white shadow-xl"
        >
          <CheckCircle2 className="h-4 w-4 text-[#EA8C1E]" aria-hidden="true" />
          <span>{toastMsg}</span>
          <button
            type="button"
            onClick={() => {
              setToastMsg(null);
              openBagDrawer();
            }}
            className="ml-2 cursor-pointer font-semibold text-[#F5B041] underline underline-offset-2 hover:text-white"
          >
            View Bag
          </button>
        </div>
      )}
    </div>
  );
}
