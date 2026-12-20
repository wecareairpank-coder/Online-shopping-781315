import { FormEvent, useEffect, useState } from 'react';
import {
  ArrowLeft,
  Building2,
  CreditCard,
  Lock,
  ShieldCheck,
  Smartphone,
  Tag,
  Wallet,
  X,
} from 'lucide-react';
import {
  computeOrderTotals,
  COUNTRIES,
  formatMoney,
  getCountryByCode,
} from '../catalog/pricing';
import { getProductById } from '../catalog/products';
import {
  CartItem,
  CurrencyCode,
  CustomerDetails,
  OrderRecord,
  Product,
  RazorpayMethod,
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
}: CheckoutViewProps) {
  const activeMethods = PAYMENT_METHOD_META.filter((m) =>
    settings.enabledPaymentMethods.includes(m.id)
  );
  const availableMethods = activeMethods.length > 0 ? activeMethods : PAYMENT_METHOD_META;

  const [customer, setCustomer] = useState<CustomerDetails>({
    fullName: '',
    email: '',
    phone: '',
    country: country || 'IN',
    address: '',
    landmark: '',
    city: '',
    state: country === 'IN' ? 'West Bengal' : '',
    pincode: '',
  });
  const [selectedMethod, setSelectedMethod] = useState<RazorpayMethod>(availableMethods[0].id);
  const [promoInput, setPromoInput] = useState(appliedPromo || '');
  const [promoMsg, setPromoMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [config, setConfig] = useState<RazorpayConfigStatus>({ mode: 'preview', keyId: null });
  const [previewModalOpen, setPreviewModalOpen] = useState(false);
  const [previewMethod, setPreviewMethod] = useState<RazorpayMethod>(availableMethods[0].id);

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
    if (!availableMethods.some((m) => m.id === selectedMethod)) {
      setSelectedMethod(availableMethods[0].id);
      setPreviewMethod(availableMethods[0].id);
    }
  }, [availableMethods, selectedMethod]);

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
        <h1 className="font-display text-2xl font-bold text-[#1C2B33]">Your bag is empty</h1>
        <p className="mt-2 text-sm text-slate-600">Add a product before proceeding to Razorpay checkout.</p>
        <button
          type="button"
          onClick={onBackToStore}
          className="mt-6 inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-full bg-[#1C2B33] px-6 py-2.5 text-sm font-semibold text-white hover:bg-[#EA8C1E] hover:text-[#141E24]"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Shop
        </button>
      </section>
    );
  }

  const activeCountryMeta = getCountryByCode(customer.country);
  const isIndia = activeCountryMeta.code === 'IN';
  const totals = computeOrderTotals(validItems, catalog, settings, appliedPromo, customer.country);

  const handleApplyPromo = () => {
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
    paymentMethod: RazorpayMethod,
    mode: 'live' | 'preview',
    paymentStatus: 'Verified' | 'Preview Paid'
  ) => {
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
      items: totals.lineItems,
      subtotalInr: totals.subtotalInr,
      promoCode: totals.appliedPromoCode || undefined,
      discountInr: totals.discountInr,
      shippingInr: totals.shippingInr,
      shippingZone: totals.shippingZone,
      totalInr: totals.totalInr,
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

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const validationError = validateForm();
    if (validationError) {
      setErrorMsg(validationError);
      return;
    }

    setSubmitting(true);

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
          theme: { color: '#1C2B33' },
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
              selectedMethod,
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
        const orderNo = `SAIDUL-${Date.now().toString().slice(-6)}`;
        openRazorpayModal({
          key: config.keyId,
          amount: totals.totalPaise,
          currency: 'INR',
          name: settings.storeName,
          description: `Prepaid Order ${orderNo}`,
          prefill: {
            name: customer.fullName.trim(),
            email: customer.email.trim(),
            contact: customer.phone.replace(/\D/g, ''),
          },
          theme: { color: '#1C2B33' },
          handler: (response) => {
            setSubmitting(false);
            finalizeOrder(
              orderNo,
              response.razorpay_order_id || `order_static_${Date.now()}`,
              response.razorpay_payment_id,
              selectedMethod,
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

      setPreviewMethod(selectedMethod);
      setPreviewModalOpen(true);
      setSubmitting(false);
    } catch (err) {
      setSubmitting(false);
      setErrorMsg(err instanceof Error ? err.message : 'Something went wrong starting Razorpay checkout.');
    }
  };

  const confirmPreviewPayment = () => {
    const suffix = Math.random().toString(36).slice(2, 8).toUpperCase();
    const orderNo = `SAIDUL-${Date.now().toString().slice(-6)}`;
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
    <section className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:px-8">
      <button
        type="button"
        onClick={onBackToStore}
        className="inline-flex cursor-pointer items-center gap-1.5 text-sm font-medium text-slate-600 transition-colors hover:text-[#1C2B33]"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        Back to Store
      </button>

      <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-3xl font-bold tracking-tight text-[#1C2B33]">Checkout</h1>
          <p className="mt-1 text-sm text-slate-600">
            Prepaid online payment via Razorpay only. Cash on Delivery is not available.
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600">
          <Lock className="h-3.5 w-3.5 text-[#EA8C1E]" aria-hidden="true" />
          256-bit encrypted Razorpay checkout
        </span>
      </div>

      <form onSubmit={handleSubmit} className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-12" noValidate>
        <div className="space-y-6 lg:col-span-7">
          <div className="rounded-xl bg-white p-6 ring-1 ring-slate-200/90 sm:p-7">
            <h2 className="font-display text-lg font-semibold text-[#1C2B33]">
              {totals.allDigital ? 'Recipient Details' : 'Shipping Details'}
            </h2>
            <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label htmlFor="country" className="block text-xs font-semibold text-slate-700">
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
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-[#EA8C1E] focus:outline-none"
                >
                  {COUNTRIES.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.name} ({c.dialCode})
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="fullName" className="block text-xs font-semibold text-slate-700">
                  Full Name
                </label>
                <input
                  id="fullName"
                  type="text"
                  required
                  value={customer.fullName}
                  onChange={(e) => setCustomer((c) => ({ ...c, fullName: e.target.value }))}
                  placeholder="Saidul Islam"
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#EA8C1E] focus:outline-none focus:ring-2 focus:ring-[#EA8C1E]/25"
                />
              </div>

              <div>
                <label htmlFor="email" className="block text-xs font-semibold text-slate-700">
                  Email Address
                </label>
                <input
                  id="email"
                  type="email"
                  required
                  value={customer.email}
                  onChange={(e) => setCustomer((c) => ({ ...c, email: e.target.value }))}
                  placeholder="you@example.com"
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#EA8C1E] focus:outline-none focus:ring-2 focus:ring-[#EA8C1E]/25"
                />
              </div>

              <div>
                <label htmlFor="phone" className="block text-xs font-semibold text-slate-700">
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
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 tabular-nums placeholder:text-slate-400 focus:border-[#EA8C1E] focus:outline-none focus:ring-2 focus:ring-[#EA8C1E]/25"
                />
              </div>

              {!totals.allDigital && (
                <>
                  <div className="sm:col-span-2">
                    <label htmlFor="address" className="block text-xs font-semibold text-slate-700">
                      Full Delivery Address (House/Flat, Road, Area) <span className="text-red-500">*</span>
                    </label>
                    <textarea
                      id="address"
                      rows={2}
                      required
                      value={customer.address}
                      onChange={(e) => setCustomer((c) => ({ ...c, address: e.target.value }))}
                      placeholder={isIndia ? 'House 14, Park Street, Flat 3B, Near Metro Gate 2' : '221B Baker Street, Apt 4, Westminster'}
                      className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#EA8C1E] focus:outline-none focus:ring-2 focus:ring-[#EA8C1E]/25"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label htmlFor="landmark" className="block text-xs font-semibold text-slate-700">
                      Landmark / Village / Nearby Place (optional)
                    </label>
                    <input
                      id="landmark"
                      type="text"
                      value={customer.landmark || ''}
                      onChange={(e) => setCustomer((c) => ({ ...c, landmark: e.target.value }))}
                      placeholder={isIndia ? 'Opposite City Hospital / Near Bus Stand' : 'Near Central Park / Main Plaza'}
                      className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#EA8C1E] focus:outline-none focus:ring-2 focus:ring-[#EA8C1E]/25"
                    />
                  </div>

                  <div>
                    <label htmlFor="city" className="block text-xs font-semibold text-slate-700">
                      City / Town <span className="text-red-500">*</span>
                    </label>
                    <input
                      id="city"
                      type="text"
                      required
                      value={customer.city}
                      onChange={(e) => setCustomer((c) => ({ ...c, city: e.target.value }))}
                      placeholder={isIndia ? 'Kolkata' : 'London / Dhaka / New York'}
                      className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#EA8C1E] focus:outline-none focus:ring-2 focus:ring-[#EA8C1E]/25"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="state" className="block text-xs font-semibold text-slate-700">
                        {isIndia ? 'State' : 'State / Region'}
                      </label>
                      {isIndia ? (
                        <select
                          id="state"
                          value={customer.state}
                          onChange={(e) => setCustomer((c) => ({ ...c, state: e.target.value }))}
                          className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 focus:border-[#EA8C1E] focus:outline-none"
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
                          className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#EA8C1E] focus:outline-none focus:ring-2 focus:ring-[#EA8C1E]/25"
                        />
                      )}
                    </div>
                    <div>
                      <label htmlFor="pincode" className="block text-xs font-semibold text-slate-700">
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
                        className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 tabular-nums placeholder:text-slate-400 focus:border-[#EA8C1E] focus:outline-none focus:ring-2 focus:ring-[#EA8C1E]/25"
                      />
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>

          <div className="rounded-xl bg-white p-6 ring-1 ring-slate-200/90 sm:p-7">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-lg font-semibold text-[#1C2B33]">
                Payment Method — Razorpay
              </h2>
              <span className="text-xs font-medium text-slate-500">Prepaid online only</span>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {availableMethods.map((m) => {
                const Icon = m.icon;
                const active = selectedMethod === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setSelectedMethod(m.id)}
                    className={`flex min-h-[60px] cursor-pointer items-center gap-3 rounded-lg px-4 py-3 text-left transition-colors ${
                      active
                        ? 'bg-[#FFF8EE] ring-2 ring-[#EA8C1E]'
                        : 'bg-slate-50 ring-1 ring-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <Icon
                      className={`h-5 w-5 shrink-0 ${active ? 'text-[#C26D0B]' : 'text-slate-500'}`}
                      aria-hidden="true"
                    />
                    <span>
                      <span className="block text-sm font-semibold text-[#1C2B33]">{m.label}</span>
                      <span className="block text-xs text-slate-500">{m.detail}</span>
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="mt-4 rounded-lg bg-slate-50 px-4 py-3 text-xs leading-relaxed text-slate-600 ring-1 ring-slate-200/70">
              <strong className="font-semibold text-[#1C2B33]">Cash on Delivery is unavailable.</strong>{' '}
              Every order is processed online through Razorpay so dispatch begins immediately after payment confirmation.
              {config.mode === 'preview' && (
                <span className="mt-1.5 block text-slate-500">
                  Preview mode is active here until Razorpay keys are set in server Secrets — no real money will be charged during checkout preview.
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Right: Order Summary with Promo Code */}
        <aside className="lg:col-span-5">
          <div className="sticky top-24 rounded-xl bg-white p-6 ring-1 ring-slate-200/90 sm:p-7">
            <h2 className="font-display text-lg font-semibold text-[#1C2B33]">Order Summary</h2>

            <ul className="mt-4 divide-y divide-slate-200">
              {totals.lineItems.map((line) => (
                <li key={`${line.productId}-${line.variant}`} className="flex items-start justify-between gap-4 py-3.5 text-sm">
                  <div>
                    <p className="font-medium text-[#1C2B33]">{line.name}</p>
                    <p className="text-xs text-slate-500">
                      {line.variant}
                      <span className="mx-1.5" aria-hidden="true">·</span>
                      Qty {line.quantity}
                    </p>
                  </div>
                  <span className="font-mono font-medium text-[#1C2B33] tabular-nums">
                    {formatMoney(line.lineTotalInr, currency)}
                  </span>
                </li>
              ))}
            </ul>

            {/* Promo code box */}
            <div className="mt-4 border-t border-slate-200 pt-4">
              <div className="flex items-center gap-2 rounded-lg border border-dashed border-[#EA8C1E] bg-[#FFF8EE] p-1.5">
                <Tag className="ml-2 h-4 w-4 shrink-0 text-[#C26D0B]" aria-hidden="true" />
                <input
                  type="text"
                  value={promoInput}
                  onChange={(e) => setPromoInput(e.target.value.toUpperCase())}
                  placeholder={`Use code ${settings.promoCode}`}
                  aria-label="Coupon code"
                  className="min-w-0 flex-1 bg-transparent font-mono text-xs font-semibold uppercase text-[#1C2B33] placeholder:font-sans placeholder:font-normal placeholder:normal-case placeholder:text-slate-500 focus:outline-none"
                />
                {totals.appliedPromoCode ? (
                  <button
                    type="button"
                    onClick={() => {
                      onClearPromo();
                      setPromoInput('');
                      setPromoMsg(null);
                    }}
                    className="cursor-pointer rounded-md px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-white"
                  >
                    Remove
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleApplyPromo}
                    className="cursor-pointer rounded-md bg-[#1C2B33] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#EA8C1E] hover:text-[#141E24]"
                  >
                    Apply
                  </button>
                )}
              </div>
              {promoMsg && (
                <p className={`mt-1.5 text-xs font-medium ${promoMsg.type === 'ok' ? 'text-emerald-700' : 'text-red-600'}`}>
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
                  className="mt-2 cursor-pointer text-xs font-semibold text-[#C26D0B] underline underline-offset-2 hover:text-[#1C2B33]"
                >
                  Tap to apply {settings.promoCode} for {settings.promoDiscountPercent}% off
                </button>
              )}
            </div>

            <dl className="mt-4 space-y-2 border-t border-slate-200 pt-4 text-sm">
              <div className="flex justify-between text-slate-600">
                <dt>Subtotal</dt>
                <dd className="font-mono tabular-nums">{formatMoney(totals.subtotalInr, currency)}</dd>
              </div>
              {totals.discountInr > 0 && (
                <div className="flex justify-between text-emerald-700">
                  <dt>Promo discount ({totals.appliedPromoCode})</dt>
                  <dd className="font-mono font-semibold tabular-nums">
                    −{formatMoney(totals.discountInr, currency)}
                  </dd>
                </div>
              )}
              <div className="flex justify-between text-slate-600">
                <dt>
                  Shipping ({totals.shippingZone === 'international' ? 'Worldwide' : totals.shippingZone === 'digital' ? 'Digital' : 'India'})
                </dt>
                <dd className="font-mono tabular-nums">
                  {totals.shippingInr === 0 ? 'Free' : formatMoney(totals.shippingInr, currency)}
                </dd>
              </div>
              <div className="flex justify-between text-slate-600">
                <dt>Payment mode</dt>
                <dd className="font-medium text-[#1C2B33]">Razorpay ({selectedMethod})</dd>
              </div>
              <div className="flex justify-between border-t border-slate-200 pt-3 text-base font-bold text-[#1C2B33]">
                <dt>Total payable</dt>
                <dd className="font-mono tabular-nums">{formatMoney(totals.totalInr, currency)}</dd>
              </div>
            </dl>

            {currency !== 'INR' && (
              <p className="mt-2.5 rounded-lg bg-slate-50 px-3 py-2 text-[11px] leading-relaxed text-slate-600 ring-1 ring-slate-200/80">
                Display estimate in <strong>{currency}</strong>. Razorpay settles international cards in{' '}
                <strong className="font-mono">{formatMoney(totals.totalInr, 'INR')}</strong> — your bank converts automatically.
              </p>
            )}

            {errorMsg && (
              <p
                role="alert"
                className="mt-4 rounded-lg bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700 ring-1 ring-red-200"
              >
                {errorMsg}
              </p>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="mt-5 flex min-h-[48px] w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-[#1C2B33] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#EA8C1E] hover:text-[#141E24] disabled:cursor-not-allowed disabled:opacity-60"
            >
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              <span>
                {submitting
                  ? 'Opening Razorpay...'
                  : `Pay ${formatMoney(totals.totalInr, currency)} with Razorpay`}
              </span>
            </button>

            <p className="mt-3 text-center text-[11px] text-slate-500">
              Worldwide prepaid Razorpay checkout · No Cash on Delivery
            </p>
          </div>
        </aside>
      </form>

      {previewModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-label="Razorpay checkout preview"
          onClick={() => setPreviewModalOpen(false)}
        >
          <div
            className="w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between bg-[#1C2B33] px-6 py-5 text-white">
              <div>
                <p className="text-xs font-medium text-[#F5B041]">Razorpay Checkout Preview</p>
                <p className="mt-0.5 font-display text-lg font-semibold">{settings.storeName}</p>
                <p className="mt-1 font-mono text-2xl font-medium tabular-nums">
                  {formatMoney(totals.totalInr, currency)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewModalOpen(false)}
                className="cursor-pointer rounded-lg p-1.5 text-slate-200 hover:bg-white/10"
                aria-label="Close payment preview"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-6">
              <p className="rounded-lg bg-amber-50 px-3.5 py-2.5 text-xs leading-relaxed text-amber-900 ring-1 ring-amber-200">
                Preview only — add your rotated <code className="font-mono">RAZORPAY_KEY_ID</code> and{' '}
                <code className="font-mono">RAZORPAY_KEY_SECRET</code> in <strong>Settings → Secrets</strong> to accept live payments.
              </p>

              <div className="mt-5">
                <span className="text-xs font-semibold text-slate-700">Selected payment method</span>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  {availableMethods.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setPreviewMethod(m.id)}
                      className={`min-h-[40px] cursor-pointer rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                        previewMethod === m.id
                          ? 'bg-[#1C2B33] text-white'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="mt-5 space-y-1.5 border-t border-slate-200 pt-4 text-xs text-slate-600">
                {totals.discountInr > 0 && (
                  <div className="flex justify-between text-emerald-700">
                    <span>Promo ({totals.appliedPromoCode})</span>
                    <span className="font-mono font-semibold tabular-nums">−{formatMoney(totals.discountInr, currency)}</span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span>Customer</span>
                  <span className="font-medium text-slate-900">{customer.fullName}</span>
                </div>
                <div className="flex justify-between">
                  <span>Destination</span>
                  <span className="font-medium text-slate-900">{activeCountryMeta.name}</span>
                </div>
                <div className="flex justify-between">
                  <span>Contact</span>
                  <span className="font-mono text-slate-900 tabular-nums">{customer.phone}</span>
                </div>
              </div>

              <button
                type="button"
                onClick={confirmPreviewPayment}
                className="mt-5 flex min-h-[46px] w-full cursor-pointer items-center justify-center rounded-full bg-[#1C2B33] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#EA8C1E] hover:text-[#141E24]"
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
