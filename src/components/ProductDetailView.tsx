import { TouchEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Maximize2,
  Minus,
  Package,
  Plus,
  ShieldCheck,
  Truck,
} from 'lucide-react';
import { formatMoney } from '../catalog/pricing';
import { getDiscountPercent, getProductGallery, getUnitPrice } from '../catalog/products';
import { CurrencyCode, Product } from '../types';
import { PhotoLightbox } from './PhotoLightbox';
import { ProductCard } from './ProductCard';

interface ProductDetailViewProps {
  product: Product;
  catalog: Product[];
  storeName: string;
  currency: CurrencyCode;
  freeShippingLabel: string;
  onBack: () => void;
  onSelectProduct: (product: Product) => void;
  onAddToBag: (product: Product, variant: string, quantity: number) => void;
  onBuyNow: (product: Product, variant: string, quantity: number) => void;
}

export function ProductDetailView({
  product,
  catalog,
  storeName,
  currency,
  freeShippingLabel,
  onBack,
  onSelectProduct,
  onAddToBag,
  onBuyNow,
}: ProductDetailViewProps) {
  const [selectedVariant, setSelectedVariant] = useState(product.variants[0] || 'Standard');
  const [quantity, setQuantity] = useState(1);
  const [activeImgIdx, setActiveImgIdx] = useState(0);
  const [imgFailed, setImgFailed] = useState(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const touchStartX = useRef<number | null>(null);

  useEffect(() => {
    setSelectedVariant(product.variants[0] || 'Standard');
    setQuantity(1);
    setActiveImgIdx(0);
    setImgFailed(false);
    setLightboxOpen(false);
  }, [product.id, product.variants]);

  const activeVariant = selectedVariant || product.variants[0] || 'Standard';
  const unitPrice = getUnitPrice(product, activeVariant);
  const gallery = getProductGallery(product);
  const safeIdx = activeImgIdx < gallery.length ? activeImgIdx : 0;
  const activeImage = gallery[safeIdx];
  const showGiftCardGraphic = Boolean(product.isDigital && (!activeImage || imgFailed));
  const discountPct = showGiftCardGraphic ? 0 : getDiscountPercent(product.mrpInr, unitPrice);

  useEffect(() => {
    setImgFailed(false);
  }, [activeImage]);

  const moreProducts = useMemo(() => {
    const others = catalog.filter((p) => p.id !== product.id);
    // Prioritize same-category products first, then show all remaining uploaded products
    const sameCat = others.filter((p) => p.category === product.category);
    const rest = others.filter((p) => p.category !== product.category);
    return [...sameCat, ...rest];
  }, [catalog, product.id, product.category]);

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
    <section className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-10 lg:px-8">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex cursor-pointer items-center gap-1.5 text-sm font-medium text-slate-600 transition-colors hover:text-[#1C2B33]"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        Back to Store
      </button>

      {/* Main Product Showcase Card */}
      <div className="mt-5 overflow-hidden rounded-2xl bg-white ring-1 ring-slate-200/90 md:grid md:grid-cols-12">
        {/* Left: Interactive Multi-Photo Gallery with Zoom */}
        <div className="flex flex-col bg-slate-50 md:col-span-6 lg:col-span-7">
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
                className="group relative flex aspect-square max-h-[480px] w-full cursor-zoom-in items-center justify-center bg-white sm:aspect-[4/3]"
              >
                <img
                  src={activeImage}
                  alt={`${product.name} photo ${safeIdx + 1}`}
                  referrerPolicy="no-referrer"
                  onError={() => setImgFailed(true)}
                  className="h-full w-full object-contain"
                />
                <span className="absolute bottom-3 right-3 inline-flex items-center gap-1.5 rounded-full bg-[#1C2B33]/80 px-3 py-1.5 text-[11px] font-semibold text-white shadow-sm backdrop-blur-sm transition-colors group-hover:bg-[#EA8C1E] group-hover:text-[#141E24]">
                  <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>
                    {gallery.length > 1 ? `${safeIdx + 1}/${gallery.length} · Tap to zoom` : 'Tap to zoom'}
                  </span>
                </span>
              </button>
            ) : showGiftCardGraphic ? (
              <div className="flex aspect-[4/3] w-full items-center justify-center bg-gradient-to-br from-[#F8F3EC] via-[#F2E9DB] to-[#E9DCC7] p-8 md:min-h-[420px]">
                <div className="flex aspect-[1.6/1] w-full max-w-[300px] flex-col justify-between rounded-2xl bg-[#1C2B33] p-6 text-white shadow-xl">
                  <div className="flex items-start justify-between">
                    <span className="font-display text-base font-semibold tracking-tight">{storeName}</span>
                    <span className="text-xs text-[#F5B041]">Gift Card</span>
                  </div>
                  <div className="space-y-1">
                    <p className="font-display text-3xl font-semibold tracking-tight tabular-nums">
                      {formatMoney(unitPrice, currency)}
                    </p>
                    <p className="text-xs text-slate-300">Redeemable storewide · No expiry</p>
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex aspect-[4/3] w-full flex-col items-center justify-center gap-2 text-slate-500 md:min-h-[420px]">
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
                  className="absolute left-3 top-1/2 flex h-10 w-10 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full bg-white/95 text-[#1C2B33] shadow-sm ring-1 ring-slate-200 hover:bg-white"
                >
                  <ChevronLeft className="h-5 w-5" />
                </button>
                <button
                  type="button"
                  onClick={nextPhoto}
                  aria-label="Next product photo"
                  className="absolute right-3 top-1/2 flex h-10 w-10 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full bg-white/95 text-[#1C2B33] shadow-sm ring-1 ring-slate-200 hover:bg-white"
                >
                  <ChevronRight className="h-5 w-5" />
                </button>
              </>
            )}
          </div>

          {gallery.length > 1 && (
            <div className="flex items-center gap-2.5 overflow-x-auto border-t border-slate-200/80 bg-white px-4 py-3">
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
                    className={`h-16 w-16 shrink-0 cursor-pointer overflow-hidden rounded-lg transition-all ${
                      active
                        ? 'ring-2 ring-[#EA8C1E] opacity-100'
                        : 'opacity-65 hover:opacity-100'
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

        {/* Right: Product Info & Purchase Actions */}
        <div className="flex flex-col p-6 sm:p-8 md:col-span-6 lg:col-span-5">
          <p className="text-xs font-medium text-slate-500">
            {product.category}
            <span className="mx-1.5" aria-hidden="true">·</span>
            {product.availability}
            {gallery.length > 1 && (
              <>
                <span className="mx-1.5" aria-hidden="true">·</span>
                {gallery.length} photos
              </>
            )}
          </p>

          <h1 className="mt-2 font-display text-2xl font-bold tracking-tight text-[#1C2B33] sm:text-3xl">
            {product.name}
          </h1>

          <div className="mt-3 flex flex-wrap items-baseline gap-2.5">
            <p className="font-mono text-2xl font-bold text-[#1C2B33] tabular-nums">
              {formatMoney(unitPrice, currency)}
            </p>
            {!showGiftCardGraphic && product.mrpInr && product.mrpInr > unitPrice && (
              <>
                <span className="font-mono text-sm text-slate-400 line-through tabular-nums">
                  MRP {formatMoney(product.mrpInr, currency)}
                </span>
                {discountPct > 0 && (
                  <span className="text-xs font-bold text-[#C26D0B] tabular-nums">
                    {discountPct}% off
                  </span>
                )}
              </>
            )}
          </div>

          <p className="mt-4 text-sm leading-relaxed text-slate-600">{product.description}</p>

          {/* Variants */}
          <div className="mt-6">
            <span className="text-xs font-semibold text-[#1C2B33]">
              {product.category === 'Gift' && product.isDigital ? 'Select value' : 'Select option'}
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
            <span className="text-xs font-semibold text-[#1C2B33]">Quantity</span>
            <div className="inline-flex h-10 items-center rounded-lg bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-md text-slate-700 hover:bg-white"
                aria-label="Decrease quantity"
              >
                <Minus className="h-4 w-4" />
              </button>
              <span className="w-8 text-center font-mono text-sm font-semibold text-[#1C2B33] tabular-nums">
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

          {/* Actions */}
          <div className="mt-6 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => onAddToBag(product, activeVariant, quantity)}
              className="inline-flex min-h-[46px] cursor-pointer items-center justify-center whitespace-nowrap rounded-lg bg-slate-100 px-4 py-2.5 text-sm font-semibold text-[#1C2B33] transition-colors hover:bg-slate-200"
            >
              Add to cart
            </button>
            <button
              type="button"
              onClick={() => onBuyNow(product, activeVariant, quantity)}
              className="inline-flex min-h-[46px] cursor-pointer items-center justify-center whitespace-nowrap rounded-lg bg-[#EA8C1E] px-4 py-2.5 text-sm font-bold text-[#141E24] transition-colors hover:bg-[#D97C12]"
            >
              Buy Now — {formatMoney(unitPrice * quantity, currency)}
            </button>
          </div>

          {product.specs.length > 0 && (
            <dl className="mt-6 space-y-2 border-t border-slate-200 pt-4 text-xs">
              {product.specs.map((spec) => (
                <div key={spec.label} className="flex items-start justify-between gap-4">
                  <dt className="text-slate-500">{spec.label}</dt>
                  <dd className="text-right font-medium text-[#1C2B33]">{spec.value}</dd>
                </div>
              ))}
            </dl>
          )}

          <div className="mt-6 space-y-2 border-t border-slate-200 pt-4 text-xs text-slate-600">
            <p className="flex items-center gap-2">
              <Truck className="h-4 w-4 shrink-0 text-[#EA8C1E]" aria-hidden="true" />
              <span>{freeShippingLabel}</span>
            </p>
            <p className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 shrink-0 text-[#EA8C1E]" aria-hidden="true" />
              <span>Prepaid online checkout via Razorpay only. Cash on Delivery unavailable.</span>
            </p>
          </div>
        </div>
      </div>

      {/* More Products Section directly below */}
      {moreProducts.length > 0 && (
        <div className="mt-12 border-t border-slate-200 pt-10">
          <div className="flex items-end justify-between gap-4">
            <div>
              <h2 className="font-display text-2xl font-bold tracking-tight text-[#1C2B33]">
                More Products
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                Explore {moreProducts.length} more {moreProducts.length === 1 ? 'item' : 'items'} in {storeName}
              </p>
            </div>
            <button
              type="button"
              onClick={onBack}
              className="cursor-pointer whitespace-nowrap text-xs font-semibold text-[#C26D0B] underline underline-offset-2 hover:text-[#1C2B33]"
            >
              View all
            </button>
          </div>

          <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-6 lg:grid-cols-3 lg:gap-7">
            {moreProducts.map((other) => (
              <ProductCard
                key={other.id}
                product={other}
                storeName={storeName}
                currency={currency}
                onSelect={onSelectProduct}
                onAddToCart={(p) => onAddToBag(p, p.variants[0] || 'Standard', 1)}
                onBuyNow={(p) => onBuyNow(p, p.variants[0] || 'Standard', 1)}
              />
            ))}
          </div>
        </div>
      )}

      {lightboxOpen && gallery.length > 0 && (
        <PhotoLightbox
          images={gallery}
          initialIndex={safeIdx}
          title={product.name}
          onClose={() => setLightboxOpen(false)}
        />
      )}
    </section>
  );
}
