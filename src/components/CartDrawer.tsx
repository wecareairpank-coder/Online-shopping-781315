import { useState } from 'react';
import { Minus, Package, Plus, ShoppingBag, Tag, Trash2, X } from 'lucide-react';
import { computeOrderTotals, formatMoney, getCountryByCode } from '../catalog/pricing';
import { getProductById, getUnitPrice } from '../catalog/products';
import { CartItem, CurrencyCode, Product, StoreSettings } from '../types';

interface CartDrawerProps {
  open: boolean;
  items: CartItem[];
  catalog: Product[];
  settings: StoreSettings;
  currency: CurrencyCode;
  country: string;
  appliedPromo: string;
  onApplyPromo: (code: string) => void;
  onClearPromo: () => void;
  onClose: () => void;
  onUpdateQuantity: (productId: string, variant: string, delta: number) => void;
  onRemoveItem: (productId: string, variant: string) => void;
  onProceedToCheckout: () => void;
}

export function CartDrawer({
  open,
  items,
  catalog,
  settings,
  currency,
  country,
  appliedPromo,
  onApplyPromo,
  onClearPromo,
  onClose,
  onUpdateQuantity,
  onRemoveItem,
  onProceedToCheckout,
}: CartDrawerProps) {
  const [promoInput, setPromoInput] = useState(appliedPromo || '');
  const [promoFeedback, setPromoFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  if (!open) return null;

  const validItems = items.filter((i) => Boolean(getProductById(catalog, i.productId)));
  const totals =
    validItems.length > 0 ? computeOrderTotals(validItems, catalog, settings, appliedPromo, country) : null;
  const countryMeta = getCountryByCode(country);
  const remainingForFreeShipping =
    totals && !totals.allDigital && totals.subtotalInr - totals.discountInr < totals.freeShippingThresholdInr
      ? totals.freeShippingThresholdInr - (totals.subtotalInr - totals.discountInr)
      : 0;

  const handleApply = () => {
    const clean = promoInput.trim().toUpperCase();
    const expected = (settings.promoCode || '').trim().toUpperCase();
    if (!clean) {
      setPromoFeedback({ type: 'err', text: 'Enter a promo code first.' });
      return;
    }
    if (expected && clean === expected && settings.promoDiscountPercent > 0) {
      onApplyPromo(clean);
      setPromoFeedback({
        type: 'ok',
        text: `${clean} applied — ${settings.promoDiscountPercent}% off your order!`,
      });
    } else {
      setPromoFeedback({ type: 'err', text: `Invalid code. Try ${expected || 'a valid offer code'}.` });
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/50 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Shopping bag"
      onClick={onClose}
    >
      <aside
        className="flex h-full w-full max-w-md flex-col bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-200 bg-[#1C2B33] px-6 py-4 text-white">
          <h2 className="font-display text-lg font-semibold">
            Your Bag
            <span className="ml-2 text-sm font-normal text-slate-300 tabular-nums">
              ({validItems.reduce((sum, i) => sum + i.quantity, 0)})
            </span>
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-lg text-slate-200 transition-colors hover:bg-white/10 hover:text-white"
            aria-label="Close bag"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {validItems.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 px-8 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-full bg-slate-100 text-slate-500">
              <ShoppingBag className="h-6 w-6" aria-hidden="true" />
            </div>
            <h3 className="font-display text-lg font-semibold text-[#1C2B33]">Your bag is empty</h3>
            <p className="max-w-xs text-sm text-slate-600">
              Add items and use code <strong className="font-mono text-[#1C2B33]">{settings.promoCode}</strong> for {settings.promoDiscountPercent}% off.
            </p>
            <button
              type="button"
              onClick={onClose}
              className="mt-2 inline-flex min-h-[42px] cursor-pointer items-center justify-center rounded-full bg-[#1C2B33] px-6 py-2 text-sm font-semibold text-white hover:bg-[#EA8C1E] hover:text-[#141E24]"
            >
              Browse Products
            </button>
          </div>
        ) : (
          <>
            {totals && !totals.allDigital && (
              <div className="border-b border-slate-200 bg-[#FFF8EE] px-6 py-2.5 text-xs text-[#6B3E07]">
                {remainingForFreeShipping > 0 ? (
                  <span>
                    Add <strong className="font-semibold tabular-nums">{formatMoney(remainingForFreeShipping, currency)}</strong> more for free {totals.shippingZone === 'international' ? 'worldwide' : ''} shipping to {countryMeta.name}.
                  </span>
                ) : (
                  <span className="font-semibold">
                    Free {totals.shippingZone === 'international' ? 'worldwide' : 'standard'} shipping unlocked ({countryMeta.name}).
                  </span>
                )}
              </div>
            )}

            <ul className="flex-1 divide-y divide-slate-200 overflow-y-auto px-6">
              {validItems.map((item) => {
                const product = getProductById(catalog, item.productId);
                if (!product) return null;
                const unitPrice = getUnitPrice(product, item.variant);

                return (
                  <li key={`${item.productId}-${item.variant}`} className="flex gap-4 py-4">
                    <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-[#F1F3F5]">
                      {product.isDigital ? (
                        <div className="flex h-full w-full items-center justify-center bg-[#1C2B33] text-[10px] font-semibold text-white">
                          Gift Card
                        </div>
                      ) : product.imageUrl ? (
                        <img
                          src={product.imageUrl}
                          alt={product.imageAlt}
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <Package className="h-6 w-6 text-slate-400" aria-hidden="true" />
                      )}
                    </div>

                    <div className="flex flex-1 flex-col">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <h3 className="text-sm font-semibold text-[#1C2B33]">{product.name}</h3>
                          <p className="text-xs text-slate-500">{item.variant}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => onRemoveItem(item.productId, item.variant)}
                          className="cursor-pointer rounded p-1 text-slate-400 transition-colors hover:bg-slate-100 hover:text-red-600"
                          aria-label={`Remove ${product.name}`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>

                      <div className="mt-auto flex items-center justify-between pt-3">
                        <div className="inline-flex h-8 items-center rounded-md bg-slate-100 p-0.5">
                          <button
                            type="button"
                            onClick={() => onUpdateQuantity(item.productId, item.variant, -1)}
                            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded text-slate-700 hover:bg-white"
                            aria-label={`Decrease quantity of ${product.name}`}
                          >
                            <Minus className="h-3.5 w-3.5" />
                          </button>
                          <span className="w-7 text-center font-mono text-xs font-medium text-[#1C2B33] tabular-nums">
                            {item.quantity}
                          </span>
                          <button
                            type="button"
                            onClick={() => onUpdateQuantity(item.productId, item.variant, 1)}
                            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded text-slate-700 hover:bg-white"
                            aria-label={`Increase quantity of ${product.name}`}
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                        </div>

                        <span className="font-mono text-sm font-medium text-[#1C2B33] tabular-nums">
                          {formatMoney(unitPrice * item.quantity, currency)}
                        </span>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>

            {totals && (
              <div className="border-t border-slate-200 bg-[#FAFAFA] px-6 py-5">
                {/* Promo Code Input */}
                <div className="mb-4">
                  <div className="flex items-center gap-2 rounded-lg border border-dashed border-[#EA8C1E] bg-[#FFF8EE] p-1.5">
                    <Tag className="ml-1.5 h-3.5 w-3.5 shrink-0 text-[#C26D0B]" aria-hidden="true" />
                    <input
                      type="text"
                      value={promoInput}
                      onChange={(e) => setPromoInput(e.target.value.toUpperCase())}
                      placeholder={`Code (e.g. ${settings.promoCode})`}
                      aria-label="Promo code"
                      className="min-w-0 flex-1 bg-transparent font-mono text-xs font-semibold uppercase text-[#1C2B33] placeholder:font-sans placeholder:font-normal placeholder:normal-case placeholder:text-slate-500 focus:outline-none"
                    />
                    {totals.appliedPromoCode ? (
                      <button
                        type="button"
                        onClick={() => {
                          onClearPromo();
                          setPromoInput('');
                          setPromoFeedback(null);
                        }}
                        className="cursor-pointer rounded-md px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-white"
                      >
                        Remove
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={handleApply}
                        className="cursor-pointer rounded-md bg-[#1C2B33] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#EA8C1E] hover:text-[#141E24]"
                      >
                        Apply
                      </button>
                    )}
                  </div>
                  {promoFeedback && (
                    <p
                      className={`mt-1.5 text-[11px] font-medium ${
                        promoFeedback.type === 'ok' ? 'text-emerald-700' : 'text-red-600'
                      }`}
                    >
                      {promoFeedback.text}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5 text-sm">
                  <div className="flex justify-between text-slate-600">
                    <span>Subtotal</span>
                    <span className="font-mono tabular-nums">{formatMoney(totals.subtotalInr, currency)}</span>
                  </div>
                  {totals.discountInr > 0 && (
                    <div className="flex justify-between text-emerald-700">
                      <span>Discount ({totals.appliedPromoCode})</span>
                      <span className="font-mono font-medium tabular-nums">
                        −{formatMoney(totals.discountInr, currency)}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between text-slate-600">
                    <span>Shipping ({totals.shippingZone === 'international' ? 'Worldwide' : countryMeta.name})</span>
                    <span className="font-mono tabular-nums">
                      {totals.shippingInr === 0 ? 'Free' : formatMoney(totals.shippingInr, currency)}
                    </span>
                  </div>
                  <div className="flex justify-between border-t border-slate-200 pt-2.5 text-base font-bold text-[#1C2B33]">
                    <span>Total</span>
                    <span className="font-mono tabular-nums">{formatMoney(totals.totalInr, currency)}</span>
                  </div>
                  {currency !== 'INR' && (
                    <p className="text-[11px] text-slate-500">
                      Estimated display total · Charged {formatMoney(totals.totalInr, 'INR')} via Razorpay
                    </p>
                  )}
                </div>

                <button
                  type="button"
                  onClick={onProceedToCheckout}
                  className="mt-4 flex min-h-[46px] w-full cursor-pointer items-center justify-center rounded-full bg-[#1C2B33] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#EA8C1E] hover:text-[#141E24]"
                >
                  Checkout with Razorpay
                </button>

                <p className="mt-2.5 text-center text-[11px] text-slate-500">
                  Prepaid online payment only · Cash on Delivery not available
                </p>
              </div>
            )}
          </>
        )}
      </aside>
    </div>
  );
}
