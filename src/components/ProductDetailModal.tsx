import { TouchEvent, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Maximize2, Minus, Package, Plus, ShieldCheck, X } from 'lucide-react';
import { formatMoney } from '../catalog/pricing';
import { getDiscountPercent, getProductGallery, getUnitPrice } from '../catalog/products';
import { CurrencyCode, Product } from '../types';
import { PhotoLightbox } from './PhotoLightbox';

interface ProductDetailModalProps {
  product: Product | null;
  currency: CurrencyCode;
  onClose: () => void;
  onAddToBag: (product: Product, variant: string, quantity: number) => void;
  onBuyNow: (product: Product, variant: string, quantity: number) => void;
}

export function ProductDetailModal({
  product,
  currency,
  onClose,
  onAddToBag,
  onBuyNow,
}: ProductDetailModalProps) {
  const [selectedVariant, setSelectedVariant] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [activeImgIdx, setActiveImgIdx] = useState(0);
  const [imgFailed, setImgFailed] = useState(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const touchStartX = useRef<number | null>(null);

  useEffect(() => {
    if (product) {
      setSelectedVariant(product.variants[0]);
      setQuantity(1);
      setActiveImgIdx(0);
      setImgFailed(false);
      setLightboxOpen(false);
    }
  }, [product]);

  useEffect(() => {
    if (!product || lightboxOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [product, lightboxOpen, onClose]);

  if (!product) return null;

  const activeVariant = selectedVariant || product.variants[0];
  const unitPrice = getUnitPrice(product, activeVariant);
  const gallery = getProductGallery(product);
  const safeIdx = activeImgIdx < gallery.length ? activeImgIdx : 0;
  const activeImage = gallery[safeIdx];
  const showGiftCardGraphic = Boolean(product.isDigital && (!activeImage || imgFailed));
  const discountPct = showGiftCardGraphic ? 0 : getDiscountPercent(product.mrpInr, unitPrice);

  useEffect(() => {
    setImgFailed(false);
  }, [activeImage]);

  const prevPhoto = () => {
    setImgFailed(false);
    setActiveImgIdx((i) => (i - 1 + gallery.length) % gallery.length);
  };

  const nextPhoto = () => {
    setImgFailed(false);
    setActiveImgIdx((i) => (i + 1) % gallery.length);
  };

  const handleTouchStart = (e: TouchEvent<HTMLDivElement>) => {
    touchStartX.current = e.touches[0]?.clientX ?? null;
  };

  const handleTouchEnd = (e: TouchEvent<HTMLDivElement>) => {
    if (touchStartX.current === null || gallery.length <= 1) return;
    const endX = e.changedTouches[0]?.clientX ?? touchStartX.current;
    const delta = endX - touchStartX.current;
    touchStartX.current = null;
    if (delta > 45) prevPhoto();
    else if (delta < -45) nextPhoto();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-0 backdrop-blur-[2px] sm:items-center sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="product-modal-title"
      onClick={onClose}
    >
      <div
        className="relative grid max-h-[92vh] w-full max-w-4xl grid-cols-1 overflow-y-auto rounded-t-2xl bg-white shadow-2xl sm:rounded-2xl md:grid-cols-2"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          className="absolute right-4 top-4 z-10 inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-lg bg-white/90 text-slate-700 shadow-sm ring-1 ring-slate-200 transition-colors hover:bg-slate-100"
          aria-label="Close product details"
        >
          <X className="h-5 w-5" />
        </button>

        {/* Left: Multi-Photo Gallery */}
        <div className="flex flex-col bg-[#ECEEF1]">
          <div
            className="relative flex-1"
            onTouchStart={handleTouchStart}
            onTouchEnd={handleTouchEnd}
          >
            {activeImage && !imgFailed ? (
              <button
                type="button"
                onClick={() => setLightboxOpen(true)}
                aria-label="Open full-screen photo viewer"
                className="group relative flex aspect-[4/3] h-full w-full cursor-zoom-in items-center justify-center bg-white md:aspect-auto md:min-h-[390px]"
              >
                <img
                  src={activeImage}
                  alt={`${product.name} photo ${safeIdx + 1}`}
                  referrerPolicy="no-referrer"
                  onError={() => setImgFailed(true)}
                  className="max-h-[460px] h-full w-full object-contain"
                />
                <span className="absolute bottom-3 right-3 inline-flex items-center gap-1.5 rounded-full bg-[#1C2B33]/80 px-2.5 py-1 text-[11px] font-semibold text-white shadow-sm backdrop-blur-sm transition-colors group-hover:bg-[#EA8C1E] group-hover:text-[#141E24]">
                  <Maximize2 className="h-3 w-3" aria-hidden="true" />
                  <span>
                    {gallery.length > 1 ? `${safeIdx + 1}/${gallery.length} · Zoom` : 'Tap to zoom'}
                  </span>
                </span>
              </button>
            ) : showGiftCardGraphic ? (
              <div className="flex aspect-[4/3] w-full items-center justify-center bg-gradient-to-br from-[#F1F5F9] via-[#E2E8F0] to-[#CBD5E1] p-8 md:aspect-auto md:h-full md:min-h-[420px]">
                <div className="flex aspect-[1.6/1] w-full max-w-[300px] flex-col justify-between rounded-2xl bg-[#111827] p-6 text-white shadow-xl">
                  <div className="flex items-start justify-between">
                    <span className="font-display text-base font-semibold tracking-tight">Saidul Store</span>
                    <span className="text-xs text-slate-300">Gift Card</span>
                  </div>
                  <div className="space-y-1">
                    <p className="font-display text-3xl font-semibold tracking-tight tabular-nums">
                      {formatMoney(unitPrice, currency)}
                    </p>
                    <p className="text-xs text-slate-400">Redeemable storewide · No expiry</p>
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex aspect-[4/3] w-full flex-col items-center justify-center gap-2 text-slate-500 md:h-full md:min-h-[390px]">
                <Package className="h-10 w-10" aria-hidden="true" />
                <span className="text-sm font-medium">{product.name}</span>
              </div>
            )}

            {gallery.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={prevPhoto}
                  aria-label="Previous product photo"
                  className="absolute left-3 top-1/2 flex h-9 w-9 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full bg-white/90 text-slate-800 shadow-sm ring-1 ring-slate-200 hover:bg-white"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={nextPhoto}
                  aria-label="Next product photo"
                  className="absolute right-3 top-1/2 flex h-9 w-9 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full bg-white/90 text-slate-800 shadow-sm ring-1 ring-slate-200 hover:bg-white"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </>
            )}
          </div>

          {/* Thumbnail strip (up to 5 photos) */}
          {gallery.length > 1 && (
            <div className="flex items-center gap-2 overflow-x-auto bg-white px-4 py-3 border-t border-slate-200/80">
              {gallery.map((src, idx) => {
                const active = idx === safeIdx;
                return (
                  <button
                    key={`${src}-${idx}`}
                    type="button"
                    onClick={() => {
                      setImgFailed(false);
                      setActiveImgIdx(idx);
                    }}
                    aria-label={`Show photo ${idx + 1}`}
                    className={`h-14 w-16 shrink-0 cursor-pointer overflow-hidden rounded-md transition-opacity ${
                      active ? 'ring-2 ring-[#EA8C1E] opacity-100' : 'opacity-65 hover:opacity-100'
                    }`}
                  >
                    <img
                      src={src}
                      alt={`${product.name} thumbnail ${idx + 1}`}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Right: Contiguous Purchase Module */}
        <div className="flex flex-col p-6 sm:p-8">
          <p className="text-xs text-slate-500">
            {product.category}
            <span className="mx-1.5" aria-hidden="true">·</span>
            {product.availability}
          </p>

          <h2
            id="product-modal-title"
            className="mt-2 font-display text-2xl font-bold tracking-tight text-slate-900"
          >
            {product.name}
          </h2>

          {/* Selling price + MRP + Discount */}
          <div className="mt-2 flex flex-wrap items-baseline gap-2.5">
            <p className="font-mono text-xl font-semibold text-slate-900 tabular-nums">
              {formatMoney(unitPrice, currency)}
            </p>
            {!showGiftCardGraphic && product.mrpInr && product.mrpInr > unitPrice && (
              <>
                <span className="font-mono text-sm text-slate-400 line-through tabular-nums">
                  MRP {formatMoney(product.mrpInr, currency)}
                </span>
                {discountPct > 0 && (
                  <span className="text-xs font-semibold text-emerald-700 tabular-nums">
                    Save {discountPct}%
                  </span>
                )}
              </>
            )}
          </div>

          <p className="mt-4 text-sm leading-relaxed text-slate-600">{product.description}</p>

          {/* Variant Selector */}
          <div className="mt-5">
            <span className="text-xs font-semibold text-slate-900">
              {product.isDigital ? 'Select value' : 'Select finish'}
            </span>
            <div className="mt-2 flex flex-wrap gap-2">
              {product.variants.map((variant) => {
                const active = variant === activeVariant;
                return (
                  <button
                    key={variant}
                    type="button"
                    onClick={() => setSelectedVariant(variant)}
                    className={`min-h-[38px] cursor-pointer whitespace-nowrap rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                      active
                        ? 'bg-[#1C2B33] text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {variant}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Quantity */}
          <div className="mt-5 flex items-center gap-3">
            <span className="text-xs font-semibold text-slate-900">Qty</span>
            <div className="inline-flex h-10 items-center rounded-lg bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-md text-slate-700 hover:bg-white"
                aria-label="Decrease quantity"
              >
                <Minus className="h-4 w-4" />
              </button>
              <span className="w-8 text-center font-mono text-sm font-medium text-slate-900 tabular-nums">
                {quantity}
              </span>
              <button
                type="button"
                onClick={() => setQuantity((q) => Math.min(20, q + 1))}
                className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-md text-slate-700 hover:bg-white"
                aria-label="Increase quantity"
              >
                <Plus className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Add to cart & Buy buttons */}
          <div className="mt-5 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => {
                onAddToBag(product, activeVariant, quantity);
                onClose();
              }}
              className="inline-flex min-h-[44px] cursor-pointer items-center justify-center whitespace-nowrap rounded-lg bg-slate-100 px-4 py-2.5 text-sm font-semibold text-[#1C2B33] transition-colors hover:bg-slate-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1C2B33]"
            >
              Add to cart
            </button>
            <button
              type="button"
              onClick={() => {
                onBuyNow(product, activeVariant, quantity);
                onClose();
              }}
              className="inline-flex min-h-[44px] cursor-pointer items-center justify-center whitespace-nowrap rounded-lg bg-[#EA8C1E] px-4 py-2.5 text-sm font-semibold text-[#1C2B33] transition-colors hover:bg-[#D97C12] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#EA8C1E]"
            >
              Buy — {formatMoney(unitPrice * quantity, currency)}
            </button>
          </div>

          {/* Specifications */}
          {product.specs.length > 0 && (
            <dl className="mt-6 space-y-2 border-t border-slate-200 pt-4 text-xs">
              {product.specs.map((spec) => (
                <div key={spec.label} className="flex items-start justify-between gap-4">
                  <dt className="text-slate-500">{spec.label}</dt>
                  <dd className="text-right font-medium text-slate-900">{spec.value}</dd>
                </div>
              ))}
            </dl>
          )}

          <p className="mt-5 flex items-center gap-2 border-t border-slate-200 pt-4 text-xs text-slate-600">
            <ShieldCheck className="h-4 w-4 shrink-0 text-[#EA8C1E]" aria-hidden="true" />
            <span>Prepaid online checkout via Razorpay only. Cash on Delivery unavailable.</span>
          </p>
        </div>
      </div>

      {lightboxOpen && gallery.length > 0 && (
        <PhotoLightbox
          images={gallery}
          initialIndex={safeIdx}
          title={product.name}
          onClose={() => setLightboxOpen(false)}
        />
      )}
    </div>
  );
}
