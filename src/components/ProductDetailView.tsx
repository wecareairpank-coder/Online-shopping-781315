import { TouchEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Maximize2,
  Minus,
  Package,
  Plus,
  ShieldCheck,
  ShoppingCart,
  Truck,
  Zap,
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
    <section className="mx-auto max-w-6xl px-3 py-5 sm:px-6 sm:py-10 lg:px-8">
      <div className="overflow-hidden rounded-2xl bg-[#121212] ring-1 ring-white/12 md:grid md:grid-cols-12">
        {/* Left: Interactive Multi-Photo Gallery with Zoom */}
        <div className="flex flex-col bg-[#0D0D0D] md:col-span-6 lg:col-span-7">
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
                className="group relative flex aspect-square max-h-[480px] w-full cursor-zoom-in items-center justify-center bg-[#0D0D0D] sm:aspect-[4/3]"
              >
                <img
                  src={activeImage}
                  alt={`${product.name} photo ${safeIdx + 1}`}
                  referrerPolicy="no-referrer"
                  onError={() => setImgFailed(true)}
                  className="h-full w-full object-contain"
                />
                <span className="absolute bottom-3 right-3 inline-flex items-center gap-1.5 rounded-full bg-black/80 px-3 py-1.5 text-[11px] font-semibold text-white ring-1 ring-white/20 backdrop-blur-sm transition-colors group-hover:bg-[#29B6F6] group-hover:text-black">
                  <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>
                    {gallery.length > 1 ? `${safeIdx + 1}/${gallery.length} · Tap to zoom` : 'Tap to zoom'}
                  </span>
                </span>
              </button>
            ) : showGiftCardGraphic ? (
              <div className="flex aspect-[4/3] w-full items-center justify-center bg-gradient-to-br from-[#0F172A] via-[#111827] to-black p-8 md:min-h-[420px]">
                <div className="flex aspect-[1.6/1] w-full max-w-[300px] flex-col justify-between rounded-2xl bg-[#18181B] p-6 text-white shadow-xl ring-1 ring-[#29B6F6]/40">
                  <div className="flex items-start justify-between">
                    <span className="font-display text-base font-semibold tracking-tight">{storeName}</span>
                    <span className="text-xs text-[#29B6F6]">Gift Card</span>
                  </div>
                  <div className="space-y-1">
                    <p className="font-display text-3xl font-semibold tracking-tight tabular-nums">
                      {formatMoney(unitPrice, currency)}
                    </p>
                    <p className="text-xs text-neutral-400">Redeemable storewide · No expiry</p>
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex aspect-[4/3] w-full flex-col items-center justify-center gap-2 text-neutral-400 md:min-h-[420px]">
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
                  className="absolute left-3 top-1/2 flex h-10 w-10 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full bg-black/80 text-white ring-1 ring-white/25 hover:bg-black"
                >
                  <ChevronLeft className="h-5 w-5" />
                </button>
                <button
                  type="button"
                  onClick={nextPhoto}
                  aria-label="Next product photo"
                  className="absolute right-3 top-1/2 flex h-10 w-10 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full bg-black/80 text-white ring-1 ring-white/25 hover:bg-black"
                >
                  <ChevronRight className="h-5 w-5" />
                </button>
              </>
            )}
          </div>

          {gallery.length > 1 && (
            <div className="flex items-center gap-2.5 overflow-x-auto border-t border-white/10 bg-[#121212] px-4 py-3">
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
                        ? 'ring-2 ring-[#29B6F6] opacity-100'
                        : 'opacity-60 hover:opacity-100'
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
        <div className="flex flex-col p-5 sm:p-8 md:col-span-6 lg:col-span-5">
          <p className="text-xs font-medium text-neutral-400">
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

          <h1 className="mt-2 font-display text-2xl font-bold tracking-tight text-white sm:text-3xl">
            {product.name}
          </h1>

          <p className="mt-1.5 text-sm font-medium text-[#29B6F6]">{product.subtitle}</p>

          <div className="mt-3.5 flex flex-wrap items-center gap-2.5">
            <p className="font-mono text-2xl font-bold text-white tabular-nums">
              {formatMoney(unitPrice, currency)}
            </p>
            {!showGiftCardGraphic && product.mrpInr && product.mrpInr > unitPrice && (
              <>
                <span className="font-mono text-sm text-neutral-500 line-through tabular-nums">
                  MRP {formatMoney(product.mrpInr, currency)}
                </span>
                {discountPct > 0 && (
                  <span className="rounded bg-[#168A00] px-2 py-0.5 text-xs font-bold text-white tabular-nums">
                    Save {discountPct}%
                  </span>
                )}
              </>
            )}
          </div>

          <p className="mt-4 text-sm leading-relaxed text-neutral-300">{product.description}</p>

          {/* Variants */}
          <div className="mt-6">
            <span className="text-xs font-semibold text-neutral-300">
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
                        ? 'bg-[#29B6F6] text-black'
                        : 'bg-[#1F1F1F] text-neutral-200 ring-1 ring-white/10 hover:bg-[#2A2A2A]'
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
            <span className="text-xs font-semibold text-neutral-300">Quantity</span>
            <div className="inline-flex h-10 items-center rounded-lg bg-[#1F1F1F] p-1 ring-1 ring-white/10">
              <button
                type="button"
                onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-md text-neutral-200 hover:bg-white/10"
                aria-label="Decrease quantity"
              >
                <Minus className="h-4 w-4" />
              </button>
              <span className="w-8 text-center font-mono text-sm font-semibold text-white tabular-nums">
                {quantity}
              </span>
              <button
                type="button"
                onClick={() => setQuantity((q) => Math.min(20, q + 1))}
                className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-md text-neutral-200 hover:bg-white/10"
                aria-label="Increase quantity"
              >
                <Plus className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Actions matching screenshot Red + Green */}
          <div className="mt-6 grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => onAddToBag(product, activeVariant, quantity)}
              className="inline-flex min-h-[46px] cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-full bg-[#E51926] px-4 py-2.5 text-sm font-bold text-white transition-colors hover:bg-[#C91420]"
            >
              <ShoppingCart className="h-4 w-4" aria-hidden="true" />
              <span>Add to Cart</span>
            </button>
            <button
              type="button"
              onClick={() => onBuyNow(product, activeVariant, quantity)}
              className="inline-flex min-h-[46px] cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-full bg-[#1B9E00] px-4 py-2.5 text-sm font-bold text-white transition-colors hover:bg-[#158000]"
            >
              <Zap className="h-4 w-4 fill-current" aria-hidden="true" />
              <span>Buy Now</span>
            </button>
          </div>

          {product.specs.length > 0 && (
            <dl className="mt-6 space-y-2 border-t border-white/10 pt-4 text-xs">
              {product.specs.map((spec) => (
                <div key={spec.label} className="flex items-start justify-between gap-4">
                  <dt className="text-neutral-400">{spec.label}</dt>
                  <dd className="text-right font-medium text-white">{spec.value}</dd>
                </div>
              ))}
            </dl>
          )}

          <div className="mt-6 space-y-2 border-t border-white/10 pt-4 text-xs text-neutral-400">
            <p className="flex items-center gap-2">
              <Truck className="h-4 w-4 shrink-0 text-[#29B6F6]" aria-hidden="true" />
              <span>{freeShippingLabel}</span>
            </p>
            <p className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 shrink-0 text-[#22C55E]" aria-hidden="true" />
              <span>Prepaid online checkout via Razorpay only. Cash on Delivery unavailable.</span>
            </p>
          </div>
        </div>
      </div>

      {/* More Products 2-column mobile grid directly below */}
      {moreProducts.length > 0 && (
        <div className="mt-10 border-t border-white/10 pt-8 sm:mt-12 sm:pt-10">
          <div className="flex items-end justify-between gap-4">
            <div>
              <h2 className="font-display text-xl font-bold tracking-tight text-white sm:text-2xl">
                More Products
              </h2>
              <p className="mt-0.5 text-xs text-neutral-400 sm:text-sm">
                Explore {moreProducts.length} more {moreProducts.length === 1 ? 'item' : 'items'} in {storeName}
              </p>
            </div>
            <button
              type="button"
              onClick={onBack}
              className="cursor-pointer whitespace-nowrap text-xs font-semibold text-[#29B6F6] underline underline-offset-2 hover:text-white"
            >
              View all
            </button>
          </div>

          <div className="mt-5 grid grid-cols-2 gap-2.5 sm:mt-6 sm:gap-5 lg:grid-cols-3 lg:gap-6">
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
