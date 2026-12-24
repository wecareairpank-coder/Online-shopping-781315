import { FormEvent, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Banknote,
  Building2,
  Check,
  CreditCard,
  Lock,
  MapPin,
  Plus,
  ShieldCheck,
  Smartphone,
  Tag,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import {
  computeOrderTotals,
  COUNTRIES,
  formatMoney,
  getCountryByCode,
  isCartCodEligible,
} from '../catalog/pricing';
import { getProductById } from '../catalog/products';
import {
  CartItem,
  CurrencyCode,
  CustomerDetails,
  OrderRecord,
  PaymentMethod,
  Product,
  RazorpayMethod,
  SavedAddressRecord,
  StoreSettings,
} from '../types';
import {
  createServerRazorpayOrder,
  fetchRazorpayConfig,
  loadRazorpayScript,
  openRazorpayModal,
  RazorpayConfigStatus,
  verifyServerRazorpayPayment,
} from '../utils/razorpay';
import { getCartDeliveryEstimate } from '../utils/variantAndDelivery';

interface CheckoutViewProps {
  items: CartItem[];
  catalog: Product[];
  settings: StoreSettings;
  currency: CurrencyCode;
  country: string;
  onCountryChange: (countryCode: string) => void;
  appliedPromo: string;
  onApplyPromo: (code: string) => void;
  onClearPromo: () => void;
  onBackToStore: () => void;
  onOrderComplete: (order: OrderRecord) => void;
  defaultName?: string;
  defaultEmail?: string;
  walletBalanceInr?: number;
  resellerCodDisabled?: boolean;
  savedAddresses?: SavedAddressRecord[];
  onDeleteSavedAddress?: (addressId: string) => void;
}

const INDIAN_STATES = [
  'Andhra Pradesh',
  'Assam',
  'Bihar',
  'Delhi',
  'Gujarat',
  'Karnataka',
  'Kerala',
  'Maharashtra',
  'Odisha',
  'Punjab',
  'Rajasthan',
  'Tamil Nadu',
  'Telangana',
  'Uttar Pradesh',
  'West Bengal',
  'Other',
];

const PAYMENT_METHOD_META: Array<{ id: RazorpayMethod; label: string; detail: string; icon: typeof Smartphone }> = [
  { id: 'Card', label: 'Card', detail: 'Visa, Mastercard, Amex (Global & India)', icon: CreditCard },
  { id: 'UPI', label: 'UPI', detail: 'GPay, PhonePe, Paytm, BHIM (India)', icon: Smartphone },
  { id: 'Net Banking', label: 'Net Banking', detail: '50+ Indian banks', icon: Building2 },
  { id: 'Wallet', label: 'Wallet', detail: 'Paytm, Mobikwik, Freecharge', icon: Wallet },
];

export function CheckoutView({
  items,
  catalog,
  settings,
  currency,
  country,
  onCountryChange,
  appliedPromo,
  onApplyPromo,
  onClearPromo,
  onBackToStore,
  onOrderComplete,
  defaultName = '',
  defaultEmail = '',
  walletBalanceInr = 0,
  resellerCodDisabled = false,
  savedAddresses = [],
  onDeleteSavedAddress,
}: CheckoutViewProps) {
  const activeMethods = PAYMENT_METHOD_META.filter((m) =>
    settings.enabledPaymentMethods.includes(m.id)
  );
  const availableMethods = activeMethods.length > 0 ? activeMethods : PAYMENT_METHOD_META;

  const [step, setStep] = useState<1 | 2>(1);
  const [useWallet, setUseWallet] = useState(false);
  const [customer, setCustomer] = useState<CustomerDetails>({
    fullName: defaultName,
    email: defaultEmail,
    phone: '',
    country: country || 'IN',
    address: '',
    landmark: '',
    city: '',
    state: country === 'IN' ? 'West Bengal' : '',
    pincode: '',
  });
  const [selectedMethod, setSelectedMethod] = useState<PaymentMethod>(availableMethods[0].id);
  const [promoInput, setPromoInput] = useState(appliedPromo || '');
  const [promoMsg, setPromoMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [config, setConfig] = useState<RazorpayConfigStatus>({ mode: 'preview', keyId: null });
  const [previewModalOpen, setPreviewModalOpen] = useState(false);
  const [previewMethod, setPreviewMethod] = useState<RazorpayMethod>(availableMethods[0].id);
  const [selectedAddressId, setSelectedAddressId] = useState<string | 'new'>('new');
  const [editingSavedAddress, setEditingSavedAddress] = useState(false);
  const didAutoSelectAddressRef = useRef(false);

  const applySavedAddress = (addr: SavedAddressRecord, syncCountry = true) => {
    const nextCountry = addr.country || country || 'IN';
    setCustomer({
      fullName: addr.fullName || defaultName,
      email: addr.email || defaultEmail,
      phone: addr.phone || '',
      country: nextCountry,
      address: addr.address || '',
      landmark: addr.landmark || '',
      city: addr.city || '',
      state: addr.state || (nextCountry === 'IN' ? 'West Bengal' : ''),
      pincode: addr.pincode || '',
    });
    setSelectedAddressId(addr.id);
    setEditingSavedAddress(false);
    setErrorMsg(null);
    if (syncCountry && nextCountry !== country) {
      onCountryChange(nextCountry);
    }
  };

  const startNewAddress = () => {
    const currentCountry = country || 'IN';
    setCustomer({
      fullName: defaultName,
      email: defaultEmail,
      phone: '',
      country: currentCountry,
      address: '',
      landmark: '',
      city: '',
      state: currentCountry === 'IN' ? 'West Bengal' : '',
      pincode: '',
    });
    setSelectedAddressId('new');
    setEditingSavedAddress(false);
    setErrorMsg(null);
  };

  useEffect(() => {
    if (didAutoSelectAddressRef.current) return;
    if (savedAddresses.length === 0) return;
    if (customer.address.trim().length > 0) {
      didAutoSelectAddressRef.current = true;
      return;
    }
    didAutoSelectAddressRef.current = true;
    applySavedAddress(savedAddresses[0], true);
  }, [savedAddresses]);

  useEffect(() => {
    if (selectedAddressId === 'new') return;
    if (!savedAddresses.some((a) => a.id === selectedAddressId)) {
      if (savedAddresses.length > 0) {
        applySavedAddress(savedAddresses[0], true);
      } else {
        startNewAddress();
      }
    }
  }, [savedAddresses, selectedAddressId]);

  useEffect(() => {
    setCustomer((prev) => ({
      ...prev,
      fullName: prev.fullName || defaultName,
      email: prev.email || defaultEmail,
    }));
  }, [defaultName, defaultEmail]);

  useEffect(() => {
    setCustomer((prev) => {
      if (prev.country === country) return prev;
      return {
        ...prev,
        country,
        state: country === 'IN' ? 'West Bengal' : '',
      };
    });
  }, [country]);

  useEffect(() => {
    setPromoInput(appliedPromo || '');
  }, [appliedPromo]);

  useEffect(() => {
    if (selectedMethod !== 'COD' && !availableMethods.some((m) => m.id === selectedMethod)) {
      setSelectedMethod(availableMethods[0].id);
      setPreviewMethod(availableMethods[0].id);
    }
  }, [availableMethods, selectedMethod]);

  const codAvailableForCurrentCart =
    !resellerCodDisabled &&
    isCartCodEligible(
      items.filter((i) => Boolean(getProductById(catalog, i.productId))),
      catalog,
      settings.codEnabled,
      customer.country
    );

  useEffect(() => {
    if (!codAvailableForCurrentCart && selectedMethod === 'COD') {
      setSelectedMethod(availableMethods[0].id);
    }
  }, [codAvailableForCurrentCart, selectedMethod, availableMethods]);

  useEffect(() => {
    let active = true;
    fetchRazorpayConfig().then((status) => {
      if (active) setConfig(status);
    });
    return () => {
      active = false;
    };
  }, []);

  const validItems = items.filter((i) => Boolean(getProductById(catalog, i.productId)));

  if (validItems.length === 0) {
    return (
      <section className="mx-auto max-w-2xl px-4 py-20 text-center sm:px-6">
        <h1 className="font-display text-2xl font-bold text-[#111827] dark:text-white">Your bag is empty</h1>
        <p className="mt-2 text-sm text-slate-500 dark:text-neutral-400">Add a product before proceeding to checkout.</p>
        <button
          type="button"
          onClick={onBackToStore}
          className="mt-6 inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-full bg-[#1B9E00] px-6 py-2.5 text-sm font-semibold text-white hover:bg-[#158000]"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Shop
        </button>
      </section>
    );
  }

  const activeCountryMeta = getCountryByCode(customer.country);
  const isIndia = activeCountryMeta.code === 'IN';
  const baseTotals = computeOrderTotals(validItems, catalog, settings, appliedPromo, customer.country, false);
  const codAllowed =
    !resellerCodDisabled &&
    isCartCodEligible(validItems, catalog, settings.codEnabled, customer.country);
  const isCod = selectedMethod === 'COD' && codAllowed;
  const totals = isCod
    ? computeOrderTotals(validItems, catalog, settings, '', customer.country, true)
    : baseTotals;
  const walletAppliedInr =
    useWallet && walletBalanceInr > 0
      ? Math.min(Math.round(walletBalanceInr), Math.max(0, totals.totalInr - (isCod ? 0 : 1)))
      : 0;
  const finalPayableInr = Math.max(0, totals.totalInr - walletAppliedInr);
  const finalPayablePaise = Math.max(100, finalPayableInr * 100);

  const handleApplyPromo = () => {
    if (isCod) {
      setPromoMsg({
        type: 'err',
        text: 'Promo code cannot be used with Cash on Delivery. Choose Razorpay prepaid to apply.',
      });
      return;
    }
    const clean = promoInput.trim().toUpperCase();
    const expected = (settings.promoCode || '').trim().toUpperCase();
    if (!clean) {
      setPromoMsg({ type: 'err', text: 'Enter a promo code.' });
      return;
    }
    if (expected && clean === expected && settings.promoDiscountPercent > 0) {
      onApplyPromo(clean);
      setPromoMsg({
        type: 'ok',
        text: `${clean} applied — ${settings.promoDiscountPercent}% discount unlocked!`,
      });
    } else {
      setPromoMsg({ type: 'err', text: `Invalid code. Use ${expected} for ${settings.promoDiscountPercent}% off.` });
    }
  };

  const validateForm = (): string | null => {
    if (customer.fullName.trim().length < 2) return 'Please enter your full name.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customer.email.trim())) {
      return 'Please enter a valid email address for your receipt.';
    }
    const digits = customer.phone.replace(/\D/g, '');
    if (digits.length < 7 || digits.length > 15) {
      return 'Please enter a valid phone number (include country code for international orders).';
    }
    if (!totals.allDigital) {
      if (customer.address.trim().length < 8) {
        return 'Please enter your complete delivery address (house/flat no., road, area).';
      }
      if (customer.city.trim().length < 2) return 'Please enter your city or town.';
      if (customer.state.trim().length < 2) {
        return isIndia ? 'Please select your state.' : 'Please enter your state, province, or region.';
      }
      if (isIndia) {
        if (!/^\d{6}$/.test(customer.pincode.trim())) return 'Please enter a valid 6-digit PIN code.';
      } else if (customer.pincode.trim().length < 3 || customer.pincode.trim().length > 12) {
        return 'Please enter a valid Postal / ZIP code.';
      }
    }
    return null;
  };

  const finalizeOrder = (
    orderNumber: string,
    razorpayOrderId: string,
    razorpayPaymentId: string,
    paymentMethod: PaymentMethod,
    mode: 'live' | 'preview',
    paymentStatus: 'Verified' | 'Preview Paid' | 'COD Pending'
  ) => {
    const orderIsCod = paymentMethod === 'COD';
    const orderTotals = orderIsCod
      ? computeOrderTotals(validItems, catalog, settings, '', customer.country, true)
      : totals;
    const order: OrderRecord = {
      orderNumber,
      razorpayOrderId,
      razorpayPaymentId,
      paymentMethod,
      paymentStatus,
      fulfillmentStatus: 'Confirmed',
      mode,
      createdAt: new Date().toISOString(),
      customer: {
        ...customer,
        fullName: customer.fullName.trim(),
        email: customer.email.trim(),
        phone: customer.phone.replace(/[^\d+]/g, ''),
        country: activeCountryMeta.code,
        address: customer.address.trim(),
        landmark: customer.landmark?.trim() || undefined,
        city: customer.city.trim(),
        state: customer.state.trim(),
        pincode: customer.pincode.trim(),
      },
      displayCurrency: currency,
      items: orderTotals.lineItems,
      subtotalInr: orderTotals.subtotalInr,
      promoCode: orderIsCod ? undefined : orderTotals.appliedPromoCode || undefined,
      discountInr: orderIsCod ? 0 : orderTotals.discountInr,
      walletUsedInr: walletAppliedInr > 0 ? walletAppliedInr : undefined,
      shippingInr: orderTotals.shippingInr,
      shippingZone: orderTotals.shippingZone,
      totalInr: Math.max(0, orderTotals.totalInr - walletAppliedInr),
    };
    fetch('./api/orders/record', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(order),
    }).catch(() => {
      // Static GitHub Pages builds rely on localStorage order history
    });
    onOrderComplete(order);
  };

  const handleNextStep = () => {
    setErrorMsg(null);
    const validationError = validateForm();
    if (validationError) {
      setErrorMsg(validationError);
      return;
    }
    setStep(2);
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const validationError = validateForm();
    if (validationError) {
      setErrorMsg(validationError);
      setStep(1);
      return;
    }

    if (step === 1) {
      setStep(2);
      window.scrollTo({ top: 0, behavior: 'auto' });
      return;
    }

    setSubmitting(true);

    // Cash on Delivery skips Razorpay and explicitly excludes promo codes
    if (isCod) {
      const orderNo = `BRAND-${Date.now().toString().slice(-6)}`;
      finalizeOrder(orderNo, 'COD', 'COD_PENDING', 'COD', 'live', 'COD Pending');
      setSubmitting(false);
      return;
    }

    const rzpMethod: RazorpayMethod = selectedMethod === 'COD' ? availableMethods[0].id : selectedMethod;

    try {
      if (config.mode === 'live-server') {
        const orderRes = await createServerRazorpayOrder(
          validItems,
          customer,
          totals.appliedPromoCode || '',
          currency
        );
        if (!orderRes.ok) {
          setErrorMsg(orderRes.error);
          setSubmitting(false);
          return;
        }
        const loaded = await loadRazorpayScript();
        if (!loaded) {
          setErrorMsg('Unable to load Razorpay Checkout. Check your internet connection.');
          setSubmitting(false);
          return;
        }
        openRazorpayModal({
          key: orderRes.keyId,
          amount: orderRes.amount,
          currency: orderRes.currency,
          name: settings.storeName,
          description: `Prepaid Order (${validItems.length} ${validItems.length === 1 ? 'item' : 'items'})`,
          order_id: orderRes.orderId,
          prefill: {
            name: customer.fullName.trim(),
            email: customer.email.trim(),
            contact: customer.phone.replace(/\D/g, ''),
          },
          notes: {
            payment_policy: 'Prepaid only — No Cash on Delivery',
            promo_code: totals.appliedPromoCode || 'NONE',
          },
          theme: { color: '#000000' },
          handler: async (response) => {
            const verified = await verifyServerRazorpayPayment(response);
            setSubmitting(false);
            if (!verified) {
              setErrorMsg('Payment received, but signature verification failed. Please contact support.');
              return;
            }
            finalizeOrder(
              orderRes.receipt,
              response.razorpay_order_id || orderRes.orderId,
              response.razorpay_payment_id,
              rzpMethod,
              'live',
              'Verified'
            );
          },
          modal: {
            ondismiss: () => setSubmitting(false),
          },
        });
        return;
      }

      if (config.mode === 'client-only' && config.keyId) {
        const loaded = await loadRazorpayScript();
        if (!loaded) {
          setErrorMsg('Unable to load Razorpay Checkout. Check your internet connection.');
          setSubmitting(false);
          return;
        }
        const orderNo = `BRAND-${Date.now().toString().slice(-6)}`;
        openRazorpayModal({
          key: config.keyId,
          amount: finalPayablePaise,
          currency: 'INR',
          name: settings.storeName,
          description: `Prepaid Order ${orderNo}`,
          prefill: {
            name: customer.fullName.trim(),
            email: customer.email.trim(),
            contact: customer.phone.replace(/\D/g, ''),
          },
          theme: { color: '#000000' },
          handler: (response) => {
            setSubmitting(false);
            finalizeOrder(
              orderNo,
              response.razorpay_order_id || `order_static_${Date.now()}`,
              response.razorpay_payment_id,
              rzpMethod,
              'live',
              'Verified'
            );
          },
          modal: {
            ondismiss: () => setSubmitting(false),
          },
        });
        return;
      }

      setPreviewMethod(rzpMethod);
      setPreviewModalOpen(true);
      setSubmitting(false);
    } catch (err) {
      setSubmitting(false);
      setErrorMsg(err instanceof Error ? err.message : 'Something went wrong starting Razorpay checkout.');
    }
  };

  const confirmPreviewPayment = () => {
    const suffix = Math.random().toString(36).slice(2, 8).toUpperCase();
    const orderNo = `BRAND-${Date.now().toString().slice(-6)}`;
    setPreviewModalOpen(false);
    finalizeOrder(
      orderNo,
      `order_preview_${suffix}`,
      `pay_preview_${suffix}`,
      previewMethod,
      'preview',
      'Preview Paid'
    );
  };

  return (
    <section className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-10 lg:px-8">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-3xl font-bold tracking-tight text-[#111827] dark:text-white">Checkout</h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-neutral-400">
            {codAllowed
              ? 'Choose Razorpay online payment (promo eligible) or Cash on Delivery (India only · no promo code on COD).'
              : 'Secure prepaid online payment via Razorpay. Cash on Delivery is available for Indian products inside India only.'}
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-neutral-400">
          <Lock className="h-3.5 w-3.5 text-[#0284C7] dark:text-[#29B6F6]" aria-hidden="true" />
          256-bit encrypted checkout
        </span>
      </div>

      {/* 2-Step Checkout Progress */}
      <div className="mt-6 flex items-center gap-3">
        <button
          type="button"
          onClick={() => {
            setErrorMsg(null);
            setStep(1);
          }}
          className={`flex flex-1 cursor-pointer items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-left text-xs font-semibold transition-colors sm:text-sm ${
            step === 1
              ? 'bg-sky-50 text-[#0284C7] ring-2 ring-[#0284C7] dark:bg-[#0A161D] dark:text-[#29B6F6] dark:ring-[#29B6F6]'
              : 'bg-emerald-50 text-[#15803D] ring-1 ring-emerald-200 dark:bg-[#072111] dark:text-emerald-300 dark:ring-emerald-500/35'
          }`}
        >
          <span
            className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
              step === 1
                ? 'bg-[#0284C7] text-white dark:bg-[#29B6F6] dark:text-black'
                : 'bg-[#1B9E00] text-white'
            }`}
          >
            {step > 1 ? <Check className="h-3.5 w-3.5" /> : '1'}
          </span>
          <span className="truncate">Full Address</span>
        </button>

        <div className="h-0.5 w-5 shrink-0 rounded bg-slate-200 sm:w-8 dark:bg-white/15" aria-hidden="true" />

        <div
          className={`flex flex-1 items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-left text-xs font-semibold transition-colors sm:text-sm ${
            step === 2
              ? 'bg-sky-50 text-[#0284C7] ring-2 ring-[#0284C7] dark:bg-[#0A161D] dark:text-[#29B6F6] dark:ring-[#29B6F6]'
              : 'bg-slate-100 text-slate-500 ring-1 ring-slate-200 dark:bg-white/5 dark:text-neutral-400 dark:ring-white/10'
          }`}
        >
          <span
            className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
              step === 2
                ? 'bg-[#0284C7] text-white dark:bg-[#29B6F6] dark:text-black'
                : 'bg-slate-300 text-slate-700 dark:bg-white/15 dark:text-neutral-300'
            }`}
          >
            2
          </span>
          <span className="truncate">Payment / COD</span>
        </div>
      </div>

      <form
        onSubmit={handleSubmit}
        className={`mt-6 ${step === 1 ? 'mx-auto max-w-2xl' : 'grid grid-cols-1 gap-8 lg:grid-cols-12'}`}
        noValidate
      >
        <div className={`space-y-6 ${step === 2 ? 'lg:col-span-7' : ''}`}>
          {step === 1 && (
          <div className="rounded-xl bg-white p-6 shadow-sm ring-1 ring-slate-200 sm:p-7 dark:bg-[#121212] dark:shadow-none dark:ring-white/12">
            <h2 className="font-display text-lg font-semibold text-[#111827] dark:text-white">
              {totals.allDigital ? 'Step 1: Recipient Details' : 'Step 1: Full Delivery Address'}
            </h2>

            {!totals.allDigital && savedAddresses.length > 0 && (
              <div className="mt-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-neutral-300">
                    Saved Addresses
                  </p>
                  <span className="text-[11px] font-medium text-slate-500 dark:text-neutral-400">
                    {savedAddresses.length} saved
                  </span>
                </div>

                <div className="space-y-2">
                  {savedAddresses.map((addr) => {
                    const isSelected = selectedAddressId === addr.id;
                    const addrCountry = getCountryByCode(addr.country).name;
                    const fullLine = [
                      addr.address,
                      addr.landmark,
                      `${addr.city}, ${addr.state} - ${addr.pincode}`,
                      addrCountry,
                    ]
                      .filter(Boolean)
                      .join(', ');
                    return (
                      <div
                        key={addr.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => applySavedAddress(addr, true)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            applySavedAddress(addr, true);
                          }
                        }}
                        className={`flex cursor-pointer items-start gap-3 rounded-xl p-3.5 text-left transition-colors ${
                          isSelected
                            ? 'bg-emerald-50/70 ring-2 ring-[#1B9E00] dark:bg-[#0B1E12] dark:ring-[#22C55E]'
                            : 'bg-slate-50 ring-1 ring-slate-200 hover:bg-slate-100 dark:bg-[#181818] dark:ring-white/12 dark:hover:bg-[#222222]'
                        }`}
                      >
                        <span
                          className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors ${
                            isSelected
                              ? 'border-[#1B9E00] bg-[#1B9E00] text-white dark:border-[#22C55E] dark:bg-[#22C55E] dark:text-black'
                              : 'border-slate-300 bg-white dark:border-white/25 dark:bg-transparent'
                          }`}
                          aria-hidden="true"
                        >
                          {isSelected && <Check className="h-3 w-3 stroke-[3]" />}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <p className="text-sm font-bold text-[#111827] dark:text-white">
                              {addr.fullName}
                            </p>
                            <span className="font-mono text-xs text-slate-500 tabular-nums dark:text-neutral-400">
                              {addr.phone}
                            </span>
                            {isSelected && (
                              <span className="rounded-full bg-[#1B9E00]/15 px-2 py-0.5 text-[10px] font-bold text-[#15803D] dark:bg-[#22C55E]/20 dark:text-[#4ADE80]">
                                Selected
                              </span>
                            )}
                          </div>
                          <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-neutral-300">
                            {fullLine}
                          </p>
                          {isSelected && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setEditingSavedAddress((prev) => !prev);
                              }}
                              className="mt-2 cursor-pointer text-[11px] font-semibold text-[#0284C7] underline underline-offset-2 hover:text-[#0369A1] dark:text-[#29B6F6]"
                            >
                              {editingSavedAddress ? 'Hide address form' : 'Edit this address'}
                            </button>
                          )}
                        </div>
                        {onDeleteSavedAddress && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onDeleteSavedAddress(addr.id);
                            }}
                            aria-label={`Remove saved address for ${addr.fullName}`}
                            title="Remove saved address"
                            className="shrink-0 cursor-pointer rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-500/15 dark:hover:text-red-400"
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>

                <button
                  type="button"
                  onClick={startNewAddress}
                  className={`flex min-h-[44px] w-full cursor-pointer items-center justify-center gap-2 rounded-xl border-2 border-dashed px-4 py-2.5 text-xs font-bold transition-colors sm:text-sm ${
                    selectedAddressId === 'new'
                      ? 'border-[#0284C7] bg-sky-50 text-[#0284C7] dark:border-[#29B6F6] dark:bg-[#0A161D] dark:text-[#29B6F6]'
                      : 'border-slate-300 bg-white text-slate-700 hover:border-[#0284C7] hover:text-[#0284C7] dark:border-white/20 dark:bg-[#121212] dark:text-neutral-200 dark:hover:border-[#29B6F6] dark:hover:text-[#29B6F6]'
                  }`}
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  <span>Use a Different / New Address</span>
                </button>
              </div>
            )}

            {(totals.allDigital || savedAddresses.length === 0 || selectedAddressId === 'new' || editingSavedAddress) && (
            <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label htmlFor="country" className="block text-xs font-semibold text-slate-700 dark:text-neutral-200">
                  Country / Region
                </label>
                <select
                  id="country"
                  value={customer.country}
                  onChange={(e) => {
                    const nextCode = e.target.value;
                    onCountryChange(nextCode);
                    setCustomer((c) => ({
                      ...c,
                      country: nextCode,
                      state: nextCode === 'IN' ? 'West Bengal' : '',
                    }));
                  }}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-[#111827] focus:border-[#0284C7] focus:outline-none dark:border-white/20 dark:bg-[#121212] dark:text-white dark:focus:border-[#29B6F6]"
                >
                  {COUNTRIES.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.name} ({c.dialCode})
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="fullName" className="block text-xs font-semibold text-slate-700 dark:text-neutral-200">
                  Full Name
                </label>
                <input
                  id="fullName"
                  type="text"
                  required
                  value={customer.fullName}
                  onChange={(e) => setCustomer((c) => ({ ...c, fullName: e.target.value }))}
                  placeholder="Enter your full name"
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-[#111827] placeholder:text-slate-400 focus:border-[#0284C7] focus:outline-none focus:ring-2 focus:ring-[#0284C7]/25 dark:border-white/20 dark:bg-[#121212] dark:text-white dark:placeholder:text-neutral-500 dark:focus:border-[#29B6F6] dark:focus:ring-[#29B6F6]/25"
                />
              </div>

              <div>
                <label htmlFor="email" className="block text-xs font-semibold text-slate-700 dark:text-neutral-200">
                  Email Address
                </label>
                <input
                  id="email"
                  type="email"
                  required
                  value={customer.email}
                  onChange={(e) => setCustomer((c) => ({ ...c, email: e.target.value }))}
                  placeholder="you@example.com"
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-[#111827] placeholder:text-slate-400 focus:border-[#0284C7] focus:outline-none focus:ring-2 focus:ring-[#0284C7]/25 dark:border-white/20 dark:bg-[#121212] dark:text-white dark:placeholder:text-neutral-500 dark:focus:border-[#29B6F6] dark:focus:ring-[#29B6F6]/25"
                />
              </div>

              <div>
                <label htmlFor="phone" className="block text-xs font-semibold text-slate-700 dark:text-neutral-200">
                  Phone Number ({activeCountryMeta.dialCode})
                </label>
                <input
                  id="phone"
                  type="tel"
                  required
                  inputMode="tel"
                  value={customer.phone}
                  onChange={(e) => setCustomer((c) => ({ ...c, phone: e.target.value }))}
                  placeholder={`${activeCountryMeta.dialCode} 9876543210`}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-[#111827] tabular-nums placeholder:text-slate-400 focus:border-[#0284C7] focus:outline-none focus:ring-2 focus:ring-[#0284C7]/25 dark:border-white/20 dark:bg-[#121212] dark:text-white dark:placeholder:text-neutral-500 dark:focus:border-[#29B6F6] dark:focus:ring-[#29B6F6]/25"
                />
              </div>

              {!totals.allDigital && (
                <>
                  <div className="sm:col-span-2">
                    <label htmlFor="address" className="block text-xs font-semibold text-slate-700 dark:text-neutral-200">
                      Full Delivery Address (House/Flat, Road, Area) <span className="text-red-500">*</span>
                    </label>
                    <textarea
                      id="address"
                      rows={2}
                      required
                      value={customer.address}
                      onChange={(e) => setCustomer((c) => ({ ...c, address: e.target.value }))}
                      placeholder={isIndia ? 'House 14, Park Street, Flat 3B, Near Metro Gate 2' : '221B Baker Street, Apt 4, Westminster'}
                      className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-[#111827] placeholder:text-slate-400 focus:border-[#0284C7] focus:outline-none focus:ring-2 focus:ring-[#0284C7]/25 dark:border-white/20 dark:bg-[#121212] dark:text-white dark:placeholder:text-neutral-500 dark:focus:border-[#29B6F6] dark:focus:ring-[#29B6F6]/25"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label htmlFor="landmark" className="block text-xs font-semibold text-slate-700 dark:text-neutral-200">
                      Landmark / Village / Nearby Place (optional)
                    </label>
                    <input
                      id="landmark"
                      type="text"
                      value={customer.landmark || ''}
                      onChange={(e) => setCustomer((c) => ({ ...c, landmark: e.target.value }))}
                      placeholder={isIndia ? 'Opposite City Hospital / Near Bus Stand' : 'Near Central Park / Main Plaza'}
                      className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-[#111827] placeholder:text-slate-400 focus:border-[#0284C7] focus:outline-none focus:ring-2 focus:ring-[#0284C7]/25 dark:border-white/20 dark:bg-[#121212] dark:text-white dark:placeholder:text-neutral-500 dark:focus:border-[#29B6F6] dark:focus:ring-[#29B6F6]/25"
                    />
                  </div>

                  <div>
                    <label htmlFor="city" className="block text-xs font-semibold text-slate-700 dark:text-neutral-200">
                      City / Town <span className="text-red-500">*</span>
                    </label>
                    <input
                      id="city"
                      type="text"
                      required
                      value={customer.city}
                      onChange={(e) => setCustomer((c) => ({ ...c, city: e.target.value }))}
                      placeholder={isIndia ? 'Kolkata' : 'London / Dhaka / New York'}
                      className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-[#111827] placeholder:text-slate-400 focus:border-[#0284C7] focus:outline-none focus:ring-2 focus:ring-[#0284C7]/25 dark:border-white/20 dark:bg-[#121212] dark:text-white dark:placeholder:text-neutral-500 dark:focus:border-[#29B6F6] dark:focus:ring-[#29B6F6]/25"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="state" className="block text-xs font-semibold text-slate-700 dark:text-neutral-200">
                        {isIndia ? 'State' : 'State / Region'}
                      </label>
                      {isIndia ? (
                        <select
                          id="state"
                          value={customer.state}
                          onChange={(e) => setCustomer((c) => ({ ...c, state: e.target.value }))}
                          className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-[#111827] focus:border-[#0284C7] focus:outline-none dark:border-white/20 dark:bg-[#121212] dark:text-white dark:focus:border-[#29B6F6]"
                        >
                          {INDIAN_STATES.map((s) => (
                            <option key={s} value={s}>
                              {s}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <input
                          id="state"
                          type="text"
                          required
                          value={customer.state}
                          onChange={(e) => setCustomer((c) => ({ ...c, state: e.target.value }))}
                          placeholder="Province / State"
                          className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-[#111827] placeholder:text-slate-400 focus:border-[#0284C7] focus:outline-none focus:ring-2 focus:ring-[#0284C7]/25 dark:border-white/20 dark:bg-[#121212] dark:text-white dark:placeholder:text-neutral-500 dark:focus:border-[#29B6F6] dark:focus:ring-[#29B6F6]/25"
                        />
                      )}
                    </div>
                    <div>
                      <label htmlFor="pincode" className="block text-xs font-semibold text-slate-700 dark:text-neutral-200">
                        {isIndia ? 'PIN Code' : 'Postal / ZIP'}
                      </label>
                      <input
                        id="pincode"
                        type="text"
                        required
                        maxLength={12}
                        value={customer.pincode}
                        onChange={(e) =>
                          setCustomer((c) => ({
                            ...c,
                            pincode: isIndia ? e.target.value.replace(/\D/g, '').slice(0, 6) : e.target.value,
                          }))
                        }
                        placeholder={isIndia ? '700016' : 'SW1A 1AA'}
                        className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-[#111827] tabular-nums placeholder:text-slate-400 focus:border-[#0284C7] focus:outline-none focus:ring-2 focus:ring-[#0284C7]/25 dark:border-white/20 dark:bg-[#121212] dark:text-white dark:placeholder:text-neutral-500 dark:focus:border-[#29B6F6] dark:focus:ring-[#29B6F6]/25"
                      />
                    </div>
                  </div>
                </>
              )}
            </div>
            )}

            {!totals.allDigital && (savedAddresses.length === 0 || selectedAddressId === 'new' || editingSavedAddress) && (
              <p className="mt-3 text-[11px] text-slate-500 dark:text-neutral-400">
                This address will be saved automatically for quick selection on your next order.
              </p>
            )}

            {errorMsg && step === 1 && (
              <p
                role="alert"
                className="mt-4 rounded-lg bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700 ring-1 ring-red-200 dark:bg-[#260B0D] dark:text-red-300 dark:ring-red-500/35"
              >
                {errorMsg}
              </p>
            )}

            <button
              type="button"
              onClick={handleNextStep}
              className="mt-6 flex min-h-[48px] w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-[#1B9E00] px-6 py-3 text-sm font-bold text-white transition-colors hover:bg-[#158000]"
            >
              <span>Next: Select Payment Method</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
          )}

          {step === 2 && (
            <>
              {/* Saved Address Summary with Edit option */}
              <div className="flex items-start justify-between gap-4 rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-200 sm:p-5 dark:bg-[#121212] dark:ring-white/12">
                <div className="flex min-w-0 items-start gap-3">
                  <MapPin className="mt-0.5 h-5 w-5 shrink-0 text-[#1B9E00]" aria-hidden="true" />
                  <div className="min-w-0 text-xs sm:text-sm">
                    <p className="font-bold text-[#111827] dark:text-white">
                      {customer.fullName}
                      <span className="ml-2 font-mono text-xs font-normal text-slate-500 dark:text-neutral-400">
                        {customer.phone}
                      </span>
                    </p>
                    <p className="mt-0.5 text-slate-600 dark:text-neutral-300">
                      {totals.allDigital
                        ? customer.email
                        : [
                            customer.address,
                            customer.landmark,
                            `${customer.city}, ${customer.state} - ${customer.pincode}`,
                            activeCountryMeta.name,
                          ]
                            .filter(Boolean)
                            .join(', ')}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setErrorMsg(null);
                    setStep(1);
                  }}
                  className="shrink-0 cursor-pointer rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-[#0284C7] hover:bg-sky-50 dark:border-white/15 dark:text-[#29B6F6] dark:hover:bg-white/10"
                >
                  Edit
                </button>
              </div>

              <div className="rounded-xl bg-white p-6 shadow-sm ring-1 ring-slate-200 sm:p-7 dark:bg-[#121212] dark:shadow-none dark:ring-white/12">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-display text-lg font-semibold text-[#111827] dark:text-white">
                    Step 2: Choose Payment Method
                  </h2>
                  <span className="text-xs font-medium text-slate-500 dark:text-neutral-400">
                    {codAllowed ? 'Online or Cash on Delivery (India)' : 'Razorpay prepaid only'}
                  </span>
                </div>

            <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {availableMethods.map((m) => {
                const Icon = m.icon;
                const active = selectedMethod === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      setSelectedMethod(m.id);
                      setPromoMsg(null);
                    }}
                    className={`flex min-h-[60px] cursor-pointer items-center gap-3 rounded-lg px-4 py-3 text-left transition-colors ${
                      active
                        ? 'bg-sky-50 ring-2 ring-[#0284C7] dark:bg-[#0A161D] dark:ring-[#29B6F6]'
                        : 'bg-slate-50 ring-1 ring-slate-200 hover:bg-slate-100 dark:bg-[#181818] dark:ring-white/12 dark:hover:bg-[#262626]'
                    }`}
                  >
                    <Icon
                      className={`h-5 w-5 shrink-0 ${
                        active ? 'text-[#0284C7] dark:text-[#29B6F6]' : 'text-slate-500 dark:text-neutral-400'
                      }`}
                      aria-hidden="true"
                    />
                    <span>
                      <span className="block text-sm font-semibold text-[#111827] dark:text-white">{m.label}</span>
                      <span className="block text-xs text-slate-500 dark:text-neutral-400">{m.detail}</span>
                    </span>
                  </button>
                );
              })}

              {codAllowed && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedMethod('COD');
                    setPromoMsg(null);
                  }}
                  className={`flex min-h-[60px] cursor-pointer items-center gap-3 rounded-lg px-4 py-3 text-left transition-colors sm:col-span-2 ${
                    isCod
                      ? 'bg-emerald-50 ring-2 ring-[#1B9E00] dark:bg-[#072111] dark:ring-[#22C55E]'
                      : 'bg-slate-50 ring-1 ring-slate-200 hover:bg-slate-100 dark:bg-[#181818] dark:ring-white/12 dark:hover:bg-[#262626]'
                  }`}
                >
                  <Banknote
                    className={`h-5 w-5 shrink-0 ${
                      isCod ? 'text-[#15803D] dark:text-[#4ADE80]' : 'text-slate-500 dark:text-neutral-400'
                    }`}
                    aria-hidden="true"
                  />
                  <span>
                    <span className="block text-sm font-semibold text-[#111827] dark:text-white">
                      Cash on Delivery (COD)
                    </span>
                    <span className="block text-xs text-slate-500 dark:text-neutral-400">
                      Pay cash when your order arrives · Promo codes are disabled for COD orders
                    </span>
                  </span>
                </button>
              )}
            </div>

            <div className="mt-4 rounded-lg bg-slate-50 px-4 py-3 text-xs leading-relaxed text-slate-600 ring-1 ring-slate-200 dark:bg-[#181818] dark:text-neutral-400 dark:ring-white/10">
              {isCod ? (
                <>
                  <strong className="font-semibold text-[#111827] dark:text-white">Cash on Delivery selected.</strong>{' '}
                  No online payment is charged now. Promo codes cannot be applied to COD orders — switch to Razorpay prepaid above to use your discount.
                </>
              ) : (
                <>
                  <strong className="font-semibold text-[#111827] dark:text-white">Prepaid Razorpay checkout.</strong>{' '}
                  {!codAllowed && settings.codEnabled && !baseTotals.allDigital && (
                    <span>
                      {resellerCodDisabled
                        ? 'Cash on Delivery is turned off for this reseller order — please complete payment online via Razorpay. '
                        : 'Cash on Delivery is unavailable for international orders/products. '}
                    </span>
                  )}
                  Use promo code <strong className="font-mono text-[#0284C7] dark:text-[#29B6F6]">{settings.promoCode}</strong> for {settings.promoDiscountPercent}% off.
                  {config.mode === 'preview' && (
                    <span className="mt-1.5 block text-slate-500 dark:text-neutral-400">
                      Preview mode is active here until Razorpay keys are set in server Secrets — no real money will be charged during checkout preview.
                    </span>
                  )}
                </>
              )}
            </div>
          </div>
            </>
          )}
        </div>

        {/* Right: Order Summary with Promo Code — shown on Step 2 (Next Page) only */}
        {step === 2 && (
        <aside className="lg:col-span-5">
          <div className="sticky top-24 rounded-xl bg-white p-6 shadow-sm ring-1 ring-slate-200 sm:p-7 dark:bg-[#121212] dark:shadow-none dark:ring-white/12">
            <h2 className="font-display text-lg font-semibold text-[#111827] dark:text-white">Order Summary</h2>

            <ul className="mt-4 divide-y divide-slate-200 dark:divide-white/10">
              {totals.lineItems.map((line) => (
                <li key={`${line.productId}-${line.variant}`} className="flex items-start justify-between gap-4 py-3.5 text-sm">
                  <div>
                    <p className="font-medium text-[#111827] dark:text-white">{line.name}</p>
                    <p className="text-xs text-slate-500 dark:text-neutral-400">
                      {line.variant}
                      <span className="mx-1.5" aria-hidden="true">·</span>
                      Qty {line.quantity}
                    </p>
                  </div>
                  <span className="font-mono font-medium text-[#111827] tabular-nums dark:text-white">
                    {formatMoney(line.lineTotalInr, currency)}
                  </span>
                </li>
              ))}
            </ul>

            {/* Promo code box (disabled on COD) */}
            <div className="mt-4 border-t border-slate-200 pt-4 dark:border-white/12">
              {isCod ? (
                <div className="rounded-lg bg-amber-50 px-3.5 py-2.5 text-xs leading-relaxed text-amber-900 ring-1 ring-amber-200 dark:bg-[#1F1707] dark:text-amber-200 dark:ring-amber-500/35">
                  <strong className="font-semibold">Promo code unavailable for Cash on Delivery.</strong>{' '}
                  Choose Razorpay prepaid (Card / UPI / Net Banking / Wallet) to unlock your{' '}
                  {settings.promoDiscountPercent}% discount.
                </div>
              ) : (
                <>
                  <div className="flex items-center gap-2 rounded-lg border border-dashed border-[#0284C7] bg-sky-50/70 p-1.5 dark:border-[#29B6F6] dark:bg-[#0A161D]">
                    <Tag className="ml-2 h-4 w-4 shrink-0 text-[#0284C7] dark:text-[#29B6F6]" aria-hidden="true" />
                    <input
                      type="text"
                      value={promoInput}
                      onChange={(e) => setPromoInput(e.target.value.toUpperCase())}
                      placeholder={`Use code ${settings.promoCode}`}
                      aria-label="Coupon code"
                      className="min-w-0 flex-1 bg-transparent font-mono text-xs font-semibold uppercase text-[#111827] placeholder:font-sans placeholder:font-normal placeholder:normal-case placeholder:text-slate-500 focus:outline-none dark:text-white dark:placeholder:text-neutral-400"
                    />
                    {totals.appliedPromoCode ? (
                      <button
                        type="button"
                        onClick={() => {
                          onClearPromo();
                          setPromoInput('');
                          setPromoMsg(null);
                        }}
                        className="cursor-pointer rounded-md px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-200 dark:text-neutral-200 dark:hover:bg-[#262626]"
                      >
                        Remove
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={handleApplyPromo}
                        className="cursor-pointer rounded-md bg-[#1B9E00] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#158000]"
                      >
                        Apply
                      </button>
                    )}
                  </div>
                  {promoMsg && (
                    <p
                      className={`mt-1.5 text-xs font-medium ${
                        promoMsg.type === 'ok'
                          ? 'text-[#15803D] dark:text-[#4ADE80]'
                          : 'text-red-600 dark:text-red-400'
                      }`}
                    >
                      {promoMsg.text}
                    </p>
                  )}
                  {!totals.appliedPromoCode && settings.promoCode && settings.promoDiscountPercent > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        onApplyPromo(settings.promoCode);
                        setPromoInput(settings.promoCode);
                        setPromoMsg({
                          type: 'ok',
                          text: `${settings.promoCode} applied — ${settings.promoDiscountPercent}% off!`,
                        });
                      }}
                      className="mt-2 cursor-pointer text-xs font-semibold text-[#0284C7] underline underline-offset-2 hover:text-[#111827] dark:text-[#29B6F6] dark:hover:text-white"
                    >
                      Tap to apply {settings.promoCode} for {settings.promoDiscountPercent}% off
                    </button>
                  )}
                </>
              )}
            </div>

            <dl className="mt-4 space-y-2 border-t border-slate-200 pt-4 text-sm dark:border-white/12">
              <div className="flex justify-between text-slate-600 dark:text-neutral-400">
                <dt>Subtotal</dt>
                <dd className="font-mono text-[#111827] tabular-nums dark:text-white">{formatMoney(totals.subtotalInr, currency)}</dd>
              </div>
              {totals.discountInr > 0 && (
                <div className="flex justify-between text-[#15803D] dark:text-[#4ADE80]">
                  <dt>Promo discount ({totals.appliedPromoCode})</dt>
                  <dd className="font-mono font-semibold tabular-nums">
                    −{formatMoney(totals.discountInr, currency)}
                  </dd>
                </div>
              )}
              {walletBalanceInr > 0 && (
                <label className="flex cursor-pointer items-center justify-between gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 ring-1 ring-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-300 dark:ring-emerald-500/30">
                  <span className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={useWallet}
                      onChange={(e) => setUseWallet(e.target.checked)}
                      className="h-4 w-4 accent-[#1B9E00]"
                    />
                    <span>Use Wallet Balance ({formatMoney(walletBalanceInr, currency)})</span>
                  </span>
                  {walletAppliedInr > 0 && (
                    <span className="font-mono font-bold tabular-nums">
                      −{formatMoney(walletAppliedInr, currency)}
                    </span>
                  )}
                </label>
              )}
              <div className="flex justify-between text-slate-600 dark:text-neutral-400">
                <dt>
                  Shipping ({totals.shippingZone === 'international' ? 'Worldwide' : totals.shippingZone === 'digital' ? 'Digital' : 'India'})
                </dt>
                <dd className="font-mono text-[#111827] tabular-nums dark:text-white">
                  {totals.shippingInr === 0 ? 'Free' : formatMoney(totals.shippingInr, currency)}
                </dd>
              </div>
              {(() => {
                const deliv = getCartDeliveryEstimate(validItems, catalog, customer.country);
                return (
                  <div className="flex justify-between text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                    <dt>Estimated delivery</dt>
                    <dd className="text-right">
                      {deliv.label}
                      {!deliv.isDigital && ` (by ${deliv.estimatedDateLabel})`}
                    </dd>
                  </div>
                );
              })()}
              <div className="flex justify-between text-slate-600 dark:text-neutral-400">
                <dt>Payment mode</dt>
                <dd className="font-medium text-[#111827] dark:text-white">
                  {isCod ? 'Cash on Delivery (COD)' : `Razorpay (${selectedMethod})`}
                </dd>
              </div>
              <div className="flex justify-between border-t border-slate-200 pt-3 text-base font-bold text-[#111827] dark:border-white/12 dark:text-white">
                <dt>{isCod ? 'Total due on delivery' : 'Total payable'}</dt>
                <dd className="font-mono tabular-nums">{formatMoney(finalPayableInr, currency)}</dd>
              </div>
            </dl>

            {currency !== 'INR' && !isCod && (
              <p className="mt-2.5 rounded-lg bg-slate-50 px-3 py-2 text-[11px] leading-relaxed text-slate-600 ring-1 ring-slate-200 dark:bg-[#181818] dark:text-neutral-400 dark:ring-white/12">
                Display estimate in <strong>{currency}</strong>. Razorpay settles international cards in{' '}
                <strong className="font-mono">{formatMoney(totals.totalInr, 'INR')}</strong> — your bank converts automatically.
              </p>
            )}

            {errorMsg && (
              <p
                role="alert"
                className="mt-4 rounded-lg bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700 ring-1 ring-red-200 dark:bg-[#260B0D] dark:text-red-300 dark:ring-red-500/35"
              >
                {errorMsg}
              </p>
            )}

            <div className="mt-5 space-y-2.5">
              <button
                type="submit"
                disabled={submitting}
                className="flex min-h-[48px] w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-[#1B9E00] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#158000] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isCod ? <Banknote className="h-4 w-4" aria-hidden="true" /> : <ShieldCheck className="h-4 w-4" aria-hidden="true" />}
                <span>
                  {submitting
                    ? 'Please wait...'
                    : isCod
                      ? `Confirm COD Order (${formatMoney(finalPayableInr, currency)})`
                      : `Pay ${formatMoney(finalPayableInr, currency)} with Razorpay`}
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setErrorMsg(null);
                  setStep(1);
                }}
                className="flex min-h-[40px] w-full cursor-pointer items-center justify-center gap-1.5 rounded-full text-xs font-semibold text-slate-600 hover:bg-slate-100 hover:text-[#111827] dark:text-neutral-300 dark:hover:bg-white/10 dark:hover:text-white"
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Back to Address</span>
              </button>
            </div>

            <p className="mt-3 text-center text-[11px] text-slate-500 dark:text-neutral-400">
              {isCod
                ? 'Pay cash on delivery · Promo code discount disabled on COD'
                : 'Worldwide encrypted Razorpay checkout'}
            </p>
          </div>
        </aside>
        )}
      </form>

      {previewModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-label="Razorpay checkout preview"
          onClick={() => setPreviewModalOpen(false)}
        >
          <div
            className="w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-2xl ring-1 ring-slate-200 dark:bg-[#121212] dark:ring-white/12"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between border-b border-slate-200 bg-slate-50 px-6 py-5 text-[#111827] dark:border-white/10 dark:bg-[#0A0A0A] dark:text-white">
              <div>
                <p className="text-xs font-medium text-[#0284C7] dark:text-[#29B6F6]">Razorpay Checkout Preview</p>
                <p className="mt-0.5 font-display text-lg font-semibold">{settings.storeName}</p>
                <p className="mt-1 font-mono text-2xl font-medium tabular-nums">
                  {formatMoney(totals.totalInr, currency)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewModalOpen(false)}
                className="cursor-pointer rounded-lg p-1.5 text-slate-600 hover:bg-slate-200 hover:text-[#111827] dark:text-neutral-300 dark:hover:bg-white/10 dark:hover:text-white"
                aria-label="Close payment preview"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-6">
              <p className="rounded-lg bg-amber-50 px-3.5 py-2.5 text-xs leading-relaxed text-amber-900 ring-1 ring-amber-200 dark:bg-[#1F1707] dark:text-amber-200 dark:ring-amber-500/35">
                Preview only — add your rotated <code className="font-mono">RAZORPAY_KEY_ID</code> and{' '}
                <code className="font-mono">RAZORPAY_KEY_SECRET</code> in <strong>Settings → Secrets</strong> to accept live payments.
              </p>

              <div className="mt-5">
                <span className="text-xs font-semibold text-slate-700 dark:text-neutral-200">Selected payment method</span>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  {availableMethods.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setPreviewMethod(m.id)}
                      className={`min-h-[40px] cursor-pointer rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                        previewMethod === m.id
                          ? 'bg-[#1B9E00] text-white'
                          : 'bg-slate-100 text-slate-800 hover:bg-slate-200 dark:bg-[#1E1E1E] dark:text-neutral-200 dark:hover:bg-[#262626]'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="mt-5 space-y-1.5 border-t border-slate-200 pt-4 text-xs text-slate-600 dark:border-white/12 dark:text-neutral-400">
                {totals.discountInr > 0 && (
                  <div className="flex justify-between text-[#15803D] dark:text-[#4ADE80]">
                    <span>Promo ({totals.appliedPromoCode})</span>
                    <span className="font-mono font-semibold tabular-nums">−{formatMoney(totals.discountInr, currency)}</span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span>Customer</span>
                  <span className="font-medium text-[#111827] dark:text-white">{customer.fullName}</span>
                </div>
                <div className="flex justify-between">
                  <span>Destination</span>
                  <span className="font-medium text-[#111827] dark:text-white">{activeCountryMeta.name}</span>
                </div>
                <div className="flex justify-between">
                  <span>Contact</span>
                  <span className="font-mono text-[#111827] tabular-nums dark:text-white">{customer.phone}</span>
                </div>
              </div>

              <button
                type="button"
                onClick={confirmPreviewPayment}
                className="mt-5 flex min-h-[46px] w-full cursor-pointer items-center justify-center rounded-full bg-[#1B9E00] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#158000]"
              >
                Complete Preview Payment ({formatMoney(totals.totalInr, currency)})
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
