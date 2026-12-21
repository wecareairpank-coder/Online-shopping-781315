import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Package, Share2, ShoppingCart, Zap } from 'lucide-react';
import { formatMoney } from '../catalog/pricing';
import { getDiscountPercent, getProductGallery } from '../catalog/products';
import { CurrencyCode, Product } from '../types';
import { getProductSizes } from '../utils/sizeHelpers';

interface ProductCardProps {
  product: Product;
  storeName: string;
  currency: CurrencyCode;
  onSelect: (product: Product) => void;
  onAddToCart: (product: Product) => void;
  onBuyNow: (product: Product) => void;
  onShare?: (product: Product) => void;
}

export function ProductCard({
  product,
  storeName,
  currency,
  onSelect,
  onAddToCart,
  onBuyNow,
  onShare,
}: ProductCardProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const [activeIdx, setActiveIdx] = useState(0);
  const gallery = getProductGallery(product);
  const safeIdx = activeIdx < gallery.length ? activeIdx : 0;
  const primaryImage = gallery[safeIdx] || product.imageUrl;
  const showGiftCardGraphic = Boolean(product.isDigital && (!primaryImage || imgFailed));
  const hasTieredPrices = Boolean(
    product.variantPrices && Object.keys(product.variantPrices).length > 1
  );
  const discountPct = showGiftCardGraphic ? 0 : getDiscountPercent(product.mrpInr, product.priceInr);
  const availableSizes = getProductSizes(product);

  useEffect(() => {
    setImgFailed(false);
  }, [primaryImage]);

  useEffect(() => {
    setActiveIdx(0);
  }, [product.id]);

  return (
    <article className="group flex h-full flex-col overflow-hidden rounded-xl bg-white shadow-sm ring-1 ring-slate-200 transition-[transform,border-color,box-shadow] duration-200 ease-out hover:-translate-y-0.5 hover:shadow-md hover:ring-slate-300 dark:bg-[#121212] dark:shadow-none dark:ring-white/12 dark:hover:ring-white/25">
      {/* Full-bleed photo stage with share button + quick multi-photo switcher */}
      <div className="relative aspect-[4/3] w-full overflow-hidden bg-slate-100 dark:bg-[#1A1A1A]">
        <button
          type="button"
          onClick={() => onSelect(product)}
          className="block h-full w-full cursor-pointer text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0284C7] dark:focus-visible:outline-[#29B6F6]"
          aria-label={`View details and photos for ${product.name}`}
        >
          {primaryImage && !imgFailed ? (
            <img
              src={primaryImage}
              alt={`${product.imageAlt}${gallery.length > 1 ? ` (${safeIdx + 1}/${gallery.length})` : ''}`}
              referrerPolicy="no-referrer"
              decoding="async"
              onError={() => setImgFailed(true)}
              className="h-full w-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.04]"
            />
          ) : showGiftCardGraphic ? (
            <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#0F172A] via-[#111827] to-[#000000] p-3 sm:p-5">
              <div className="flex aspect-[1.6/1] w-full max-w-[240px] flex-col justify-between rounded-xl bg-[#18181B] p-3 text-white shadow-lg ring-1 ring-[#29B6F6]/40 sm:p-5">
                <div className="flex items-start justify-between">
                  <span className="font-display text-xs font-bold tracking-tight sm:text-sm">
                    {storeName}
                  </span>
                  <span className="text-[10px] font-semibold text-[#29B6F6] sm:text-[11px]">
                    Digital
                  </span>
                </div>
                <div className="space-y-0.5">
                  <p className="font-display text-sm font-bold tracking-tight tabular-nums sm:text-xl">
                    {formatMoney(product.priceInr, currency)} – {formatMoney(5000, currency)}
                  </p>
                  <p className="hidden text-[11px] text-neutral-400 sm:block">
                    Instant email voucher · No expiry
                  </p>
                </div>
              </div>
            </div>
          ) : (
            <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-slate-100 text-slate-400 dark:bg-[#1A1A1A] dark:text-neutral-400">
              <Package className="h-7 w-7 sm:h-8 sm:w-8" aria-hidden="true" />
              <span className="line-clamp-2 px-3 text-center text-[11px] font-medium">
                {product.name}
              </span>
            </div>
          )}
        </button>

        {onShare && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onShare(product);
            }}
            aria-label={`Share link for ${product.name}`}
            title="Share product link"
            className="absolute right-1.5 top-1.5 flex h-7 w-7 cursor-pointer items-center justify-center rounded-full bg-white/90 text-slate-800 shadow-sm ring-1 ring-slate-200 backdrop-blur-sm transition-colors hover:bg-white hover:text-[#0284C7] sm:right-2 sm:top-2 sm:h-8 sm:w-8 dark:bg-black/75 dark:text-white dark:ring-white/20 dark:hover:bg-black dark:hover:text-[#29B6F6]"
          >
            <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        )}

        {!showGiftCardGraphic && gallery.length > 1 && (
          <>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setImgFailed(false);
                setActiveIdx((i) => (i - 1 + gallery.length) % gallery.length);
              }}
              aria-label={`Previous photo of ${product.name}`}
              className="absolute left-1.5 top-1/2 flex h-7 w-7 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full bg-black/75 text-white ring-1 ring-white/25 transition-colors hover:bg-black sm:left-2 sm:h-8 sm:w-8"
            >
              <ChevronLeft className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setImgFailed(false);
                setActiveIdx((i) => (i + 1) % gallery.length);
              }}
              aria-label={`Next photo of ${product.name}`}
              className="absolute right-1.5 top-1/2 flex h-7 w-7 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full bg-black/75 text-white ring-1 ring-white/25 transition-colors hover:bg-black sm:right-2 sm:h-8 sm:w-8"
            >
              <ChevronRight className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
            </button>
            <span className="pointer-events-none absolute bottom-1.5 right-1.5 rounded-full bg-black/80 px-2 py-0.5 text-[10px] font-semibold text-white ring-1 ring-white/15 tabular-nums sm:bottom-2 sm:right-2">
              {safeIdx + 1}/{gallery.length}
            </span>
          </>
        )}
      </div>

      {/* Card content */}
      <div className="flex flex-1 flex-col p-2.5 sm:p-4">
        <button
          type="button"
          onClick={() => onSelect(product)}
          className="line-clamp-2 cursor-pointer text-left font-display text-[13px] font-bold leading-snug text-[#111827] transition-colors hover:text-[#0284C7] sm:text-[17px] dark:text-white dark:hover:text-[#29B6F6]"
        >
          {product.name}
        </button>

        <p className="mt-1 line-clamp-2 text-[11px] font-medium leading-snug text-[#0284C7] sm:text-[13px] dark:text-[#29B6F6]">
          {product.subtitle}
        </p>

        <p className="mt-1.5 truncate text-[10px] text-slate-500 sm:text-[11px] dark:text-neutral-400">
          {product.category}
          <span className="mx-1" aria-hidden="true">·</span>
          {product.availability}
          {availableSizes.length > 0 && (
            <>
              <span className="mx-1" aria-hidden="true">·</span>
              <span className="font-semibold text-[#0284C7] dark:text-[#29B6F6]">
                Sizes: {availableSizes.slice(0, 4).join(', ')}
                {availableSizes.length > 4 ? '…' : ''}
              </span>
            </>
          )}
        </p>

        {/* Price + crossed-out MRP + green Save % badge */}
        <div className="mt-auto pt-2.5 sm:pt-3.5">
          <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
            <span className="font-mono text-[13px] font-bold text-[#111827] tabular-nums sm:text-base dark:text-white">
              {hasTieredPrices
                ? `From ${formatMoney(product.priceInr, currency)}`
                : formatMoney(product.priceInr, currency)}
            </span>
            {!showGiftCardGraphic && product.mrpInr && product.mrpInr > product.priceInr && (
              <>
                <span className="font-mono text-[10px] text-slate-400 line-through tabular-nums sm:text-xs dark:text-neutral-500">
                  {formatMoney(product.mrpInr, currency)}
                </span>
                {discountPct > 0 && (
                  <span className="rounded bg-[#168A00] px-1.5 py-0.5 text-[10px] font-bold text-white tabular-nums sm:text-[11px]">
                    Save {discountPct}%
                  </span>
                )}
              </>
            )}
          </div>

          {/* Signature vibrant Red Add to Cart & Green Buy pill buttons */}
          <div className="mt-2.5 grid grid-cols-2 gap-1.5 sm:mt-3 sm:gap-2.5">
            <button
              type="button"
              onClick={() => onAddToCart(product)}
              className="inline-flex min-h-[36px] cursor-pointer items-center justify-center gap-1 whitespace-nowrap rounded-full bg-[#E51926] px-2 py-1.5 text-[11px] font-bold text-white transition-colors hover:bg-[#C91420] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E51926] sm:min-h-[42px] sm:gap-1.5 sm:px-3 sm:text-xs"
            >
              <ShoppingCart className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">Add to Cart</span>
              <span className="sm:hidden">Add</span>
            </button>
            <button
              type="button"
              onClick={() => onBuyNow(product)}
              className="inline-flex min-h-[36px] cursor-pointer items-center justify-center gap-1 whitespace-nowrap rounded-full bg-[#1B9E00] px-2 py-1.5 text-[11px] font-bold text-white transition-colors hover:bg-[#158000] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1B9E00] sm:min-h-[42px] sm:gap-1.5 sm:px-3 sm:text-xs"
            >
              <Zap className="h-3.5 w-3.5 shrink-0 fill-current" aria-hidden="true" />
              <span>Buy</span>
            </button>
          </div>
        </div>
      </div>
    </article>
  );
}
