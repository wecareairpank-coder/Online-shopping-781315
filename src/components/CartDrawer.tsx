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
      className="fixed inset-0 z-50 flex justify-end bg-black/75 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Shopping bag"
      onClick={onClose}
    >
      <aside
        className="flex h-full w-full max-w-md flex-col bg-[#0F0F0F] text-white shadow-2xl ring-1 ring-white/10"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-white/10 bg-black px-6 py-4 text-white">
          <h2 className="font-display text-lg font-bold">
            Your Bag
            <span className="ml-2 text-sm font-normal text-[#29B6F6] tabular-nums">
              ({validItems.reduce((sum, i) => sum + i.quantity, 0)})
            </span>
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-lg text-neutral-300 transition-colors hover:bg-white/10 hover:text-white"
            aria-label="Close bag"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {validItems.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 px-8 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-full bg-[#1C1C1C] text-neutral-400">
              <ShoppingBag className="h-6 w-6" aria-hidden="true" />
            </div>
            <h3 className="font-display text-lg font-semibold text-white">Your bag is empty</h3>
            <p className="max-w-xs text-sm text-neutral-400">
              Add items and use code <strong className="font-mono text-[#29B6F6]">{settings.promoCode}</strong> for {settings.promoDiscountPercent}% off.
            </p>
            <button
              type="button"
              onClick={onClose}
              className="mt-2 inline-flex min-h-[42px] cursor-pointer items-center justify-center rounded-full bg-[#1B9E00] px-6 py-2 text-sm font-bold text-white hover:bg-[#158000]"
            >
              Browse Products
            </button>
          </div>
        ) : (
          <>
            {totals && !totals.allDigital && (
              <div className="border-b border-white/10 bg-[#0A161D] px-6 py-2.5 text-xs text-[#7DD3FC]">
                {remainingForFreeShipping > 0 ? (
                  <span>
                    Add <strong className="font-semibold text-white tabular-nums">{formatMoney(remainingForFreeShipping, currency)}</strong> more for free {totals.shippingZone === 'international' ? 'worldwide' : ''} shipping to {countryMeta.name}.
                  </span>
                ) : (
                  <span className="font-semibold text-[#4ADE80]">
                    Free {totals.shippingZone === 'international' ? 'worldwide' : 'standard'} shipping unlocked ({countryMeta.name}).
                  </span>
                )}
              </div>
            )}

            <ul className="flex-1 divide-y divide-white/10 overflow-y-auto px-6">
              {validItems.map((item) => {
                const product = getProductById(catalog, item.productId);
                if (!product) return null;
                const unitPrice = getUnitPrice(product, item.variant);

                return (
                  <li key={`${item.productId}-${item.variant}`} className="flex gap-4 py-4">
                    <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-[#1A1A1A]">
                      {product.isDigital && !product.imageUrl ? (
                        <div className="flex h-full w-full items-center justify-center bg-[#18181B] text-[10px] font-semibold text-[#29B6F6]">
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
                        <Package className="h-6 w-6 text-neutral-500" aria-hidden="true" />
                      )}
                    </div>

                    <div className="flex flex-1 flex-col">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <h3 className="text-sm font-semibold text-white">{product.name}</h3>
                          <p className="text-xs text-[#29B6F6]">{item.variant}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => onRemoveItem(item.productId, item.variant)}
                          className="cursor-pointer rounded p-1 text-neutral-400 transition-colors hover:bg-white/10 hover:text-red-400"
                          aria-label={`Remove ${product.name}`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>

                      <div className="mt-auto flex items-center justify-between pt-3">
                        <div className="inline-flex h-8 items-center rounded-md bg-[#1D1D1D] p-0.5 ring-1 ring-white/10">
                          <button
                            type="button"
                            onClick={() => onUpdateQuantity(item.productId, item.variant, -1)}
                            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded text-neutral-200 hover:bg-white/10"
                            aria-label={`Decrease quantity of ${product.name}`}
                          >
                            <Minus className="h-3.5 w-3.5" />
                          </button>
                          <span className="w-7 text-center font-mono text-xs font-medium text-white tabular-nums">
                            {item.quantity}
                          </span>
                          <button
                            type="button"
                            onClick={() => onUpdateQuantity(item.productId, item.variant, 1)}
                            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded text-neutral-200 hover:bg-white/10"
                            aria-label={`Increase quantity of ${product.name}`}
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                        </div>

                        <span className="font-mono text-sm font-bold text-white tabular-nums">
                          {formatMoney(unitPrice * item.quantity, currency)}
                        </span>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>

            {totals && (
              <div className="border-t border-white/10 bg-black px-6 py-5">
                <div className="mb-4">
                  <div className="flex items-center gap-2 rounded-lg border border-dashed border-[#29B6F6]/70 bg-[#0A161D] p-1.5">
                    <Tag className="ml-1.5 h-3.5 w-3.5 shrink-0 text-[#29B6F6]" aria-hidden="true" />
                    <input
                      type="text"
                      value={promoInput}
                      onChange={(e) => setPromoInput(e.target.value.toUpperCase())}
                      placeholder={`Code (e.g. ${settings.promoCode})`}
                      aria-label="Promo code"
                      className="min-w-0 flex-1 bg-transparent font-mono text-xs font-semibold uppercase text-white placeholder:font-sans placeholder:font-normal placeholder:normal-case placeholder:text-neutral-500 focus:outline-none"
                    />
                    {totals.appliedPromoCode ? (
                      <button
                        type="button"
                        onClick={() => {
                          onClearPromo();
                          setPromoInput('');
                          setPromoFeedback(null);
                        }}
                        className="cursor-pointer rounded-md px-2.5 py-1.5 text-xs font-semibold text-neutral-200 hover:bg-white/10"
                      >
                        Remove
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={handleApply}
                        className="cursor-pointer rounded-md bg-[#29B6F6] px-3 py-1.5 text-xs font-bold text-black hover:bg-[#7DD3FC]"
                      >
                        Apply
                      </button>
                    )}
                  </div>
                  {promoFeedback && (
                    <p
                      className={`mt-1.5 text-[11px] font-medium ${
                        promoFeedback.type === 'ok' ? 'text-[#4ADE80]' : 'text-red-400'
                      }`}
                    >
                      {promoFeedback.text}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5 text-sm">
                  <div className="flex justify-between text-neutral-400">
                    <span>Subtotal</span>
                    <span className="font-mono text-white tabular-nums">{formatMoney(totals.subtotalInr, currency)}</span>
                  </div>
                  {totals.discountInr > 0 && (
                    <div className="flex justify-between text-[#4ADE80]">
                      <span>Discount ({totals.appliedPromoCode})</span>
                      <span className="font-mono font-medium tabular-nums">
                        −{formatMoney(totals.discountInr, currency)}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between text-neutral-400">
                    <span>Shipping ({totals.shippingZone === 'international' ? 'Worldwide' : countryMeta.name})</span>
                    <span className="font-mono text-white tabular-nums">
                      {totals.shippingInr === 0 ? 'Free' : formatMoney(totals.shippingInr, currency)}
                    </span>
                  </div>
                  <div className="flex justify-between border-t border-white/10 pt-2.5 text-base font-bold text-white">
                    <span>Total</span>
                    <span className="font-mono tabular-nums">{formatMoney(totals.totalInr, currency)}</span>
                  </div>
                  {currency !== 'INR' && (
                    <p className="text-[11px] text-neutral-400">
                      Estimated display total · Charged {formatMoney(totals.totalInr, 'INR')} via Razorpay
                    </p>
                  )}
                </div>

                <button
                  type="button"
                  onClick={onProceedToCheckout}
                  className="mt-4 flex min-h-[46px] w-full cursor-pointer items-center justify-center rounded-full bg-[#1B9E00] px-5 py-3 text-sm font-bold text-white transition-colors hover:bg-[#158000]"
                >
                  Checkout with Razorpay
                </button>

                <p className="mt-2.5 text-center text-[11px] text-neutral-400">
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
