import { useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Heart,
  Package,
  Play,
  Share2,
  ShoppingCart,
  Star,
  ThumbsUp,
  Truck,
  Zap,
} from 'lucide-react';
import { formatMoney } from '../catalog/pricing';
import { getDiscountPercent, getProductGallery } from '../catalog/products';
import { CurrencyCode, Product, ProductStats } from '../types';
import { getProductSizes } from '../utils/sizeHelpers';
import { isLowStock, isOutOfStock } from '../utils/stockHelpers';
import {
  getColorHex,
  getDeliveryEstimate,
  getVariantImageIndex,
  isLightSwatchHex,
} from '../utils/variantAndDelivery';
import { isSafeVideoUrl } from '../utils/videoHelpers';

interface ProductCardProps {
  product: Product;
  storeName: string;
  currency: CurrencyCode;
  countryCode?: string;
  isWishlisted?: boolean;
  isLiked?: boolean;
  stats?: ProductStats;
  onSelect: (product: Product) => void;
  onAddToCart: (product: Product, variant?: string) => void;
  onBuyNow: (product: Product, variant?: string) => void;
  onShare?: (product: Product) => void;
  onToggleWishlist?: (product: Product) => void;
  onToggleLike?: (product: Product) => void;
}

export function ProductCard({
  product,
  storeName,
  currency,
  countryCode = 'IN',
  isWishlisted = false,
  isLiked = false,
  stats,
  onSelect,
  onAddToCart,
  onBuyNow,
  onShare,
  onToggleWishlist,
  onToggleLike,
}: ProductCardProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const [activeIdx, setActiveIdx] = useState(0);
  const [selectedColor, setSelectedColor] = useState(product.variants[0] || '');
  const gallery = getProductGallery(product);
  const safeIdx = activeIdx < gallery.length ? activeIdx : 0;
  const primaryImage = gallery[safeIdx] || product.imageUrl;
  const showGiftCardGraphic = Boolean(product.isDigital && (!primaryImage || imgFailed));
  const hasTieredPrices = Boolean(
    product.variantPrices && Object.keys(product.variantPrices).length > 1
  );
  const discountPct = showGiftCardGraphic ? 0 : getDiscountPercent(product.mrpInr, product.priceInr);
  const availableSizes = getProductSizes(product);
  const soldOut = isOutOfStock(product);
  const lowStock = isLowStock(product);
  const likeCount = stats?.likeCount || 0;
  const reviewCount = stats?.reviewCount || 0;
  const avgRating = stats?.avgRating || 0;
  const delivery = getDeliveryEstimate(product, countryCode);
  const colorVariants =
    !product.isDigital && product.variants.length > 1 ? product.variants : [];

  useEffect(() => {
    setImgFailed(false);
  }, [primaryImage]);

  useEffect(() => {
    setActiveIdx(0);
    setSelectedColor(product.variants[0] || '');
  }, [product.id]);

  return (
    <article className="group flex h-full flex-col overflow-hidden rounded-xl bg-white shadow-sm ring-1 ring-slate-200 transition-[transform,border-color,box-shadow] duration-200 ease-out hover:-translate-y-0.5 hover:shadow-md hover:ring-slate-300 dark:bg-[#121212] dark:shadow-none dark:ring-white/12 dark:hover:ring-white/25">
      {/* Full-bleed photo stage with wishlist/share buttons + stock badge */}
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
              className={`h-full w-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.04] ${
                soldOut ? 'opacity-65 grayscale-[30%]' : ''
              }`}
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

        {/* Top-left Stock Badge */}
        {soldOut ? (
          <span className="pointer-events-none absolute left-1.5 top-1.5 rounded-md bg-red-600 px-2 py-0.5 text-[10px] font-bold text-white shadow-sm sm:left-2 sm:top-2">
            Out of Stock
          </span>
        ) : lowStock ? (
          <span className="pointer-events-none absolute left-1.5 top-1.5 rounded-md bg-amber-500 px-2 py-0.5 text-[10px] font-bold text-white shadow-sm sm:left-2 sm:top-2">
            Only {product.stockQuantity} left
          </span>
        ) : null}

        {/* Subtle Video badge when product includes a video */}
        {isSafeVideoUrl(product.videoUrl) && (
          <span className="pointer-events-none absolute right-1.5 bottom-1.5 inline-flex items-center gap-1 rounded-full bg-black/80 px-2 py-0.5 text-[10px] font-bold text-white ring-1 ring-white/20 backdrop-blur-sm sm:right-2 sm:bottom-2">
            <Play className="h-2.5 w-2.5 fill-current" aria-hidden="true" />
            <span>Video</span>
          </span>
        )}

        {/* Top-right Wishlist + Share */}
        <div className="absolute right-1.5 top-1.5 flex items-center gap-1 sm:right-2 sm:top-2 sm:gap-1.5">
          {onToggleWishlist && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleWishlist(product);
              }}
              aria-label={isWishlisted ? `Remove ${product.name} from wishlist` : `Save ${product.name} to wishlist`}
              title={isWishlisted ? 'Saved in Wishlist' : 'Save to Wishlist'}
              className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full bg-white/90 text-slate-700 shadow-sm ring-1 ring-slate-200 backdrop-blur-sm transition-colors hover:bg-white sm:h-8 sm:w-8 dark:bg-black/75 dark:text-white dark:ring-white/20 dark:hover:bg-black"
            >
              <Heart
                className={`h-3.5 w-3.5 ${isWishlisted ? 'fill-[#E51926] text-[#E51926]' : ''}`}
                aria-hidden="true"
              />
            </button>
          )}
          {onShare && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onShare(product);
              }}
              aria-label={`Share link for ${product.name}`}
              title="Share product link"
              className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full bg-white/90 text-slate-800 shadow-sm ring-1 ring-slate-200 backdrop-blur-sm transition-colors hover:bg-white hover:text-[#0284C7] sm:h-8 sm:w-8 dark:bg-black/75 dark:text-white dark:ring-white/20 dark:hover:bg-black dark:hover:text-[#29B6F6]"
            >
              <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        {/* Bottom-left Like Button with count */}
        {onToggleLike && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleLike(product);
            }}
            aria-label={isLiked ? `Unlike ${product.name}` : `Like ${product.name}`}
            aria-pressed={isLiked}
            className={`absolute bottom-1.5 left-1.5 inline-flex h-6 cursor-pointer items-center gap-1 rounded-full px-2 text-[10px] font-bold shadow-sm backdrop-blur-sm transition-colors sm:bottom-2 sm:left-2 sm:h-7 sm:px-2.5 sm:text-[11px] ${
              isLiked
                ? 'bg-[#0284C7] text-white dark:bg-[#29B6F6] dark:text-black'
                : 'bg-white/90 text-slate-800 ring-1 ring-slate-200 hover:bg-white dark:bg-black/75 dark:text-white dark:ring-white/20'
            }`}
          >
            <ThumbsUp className={`h-3 w-3 ${isLiked ? 'fill-current' : ''}`} aria-hidden="true" />
            <span className="tabular-nums">{likeCount > 0 ? likeCount : 'Like'}</span>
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

        <div className="mt-1.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[10px] text-slate-500 sm:text-[11px] dark:text-neutral-400">
          <span className="truncate">
            {product.category}
            <span className="mx-1" aria-hidden="true">·</span>
            {soldOut ? 'Out of Stock' : product.availability}
          </span>
          {reviewCount > 0 && (
            <span className="inline-flex items-center gap-0.5 font-semibold text-amber-600 dark:text-amber-400">
              <Star className="h-3 w-3 fill-amber-400 text-amber-400" aria-hidden="true" />
              {avgRating.toFixed(1)} ({reviewCount})
            </span>
          )}
          {availableSizes.length > 0 && (
            <span className="font-semibold text-[#0284C7] dark:text-[#29B6F6]">
              · Sizes: {availableSizes.slice(0, 4).join(', ')}
              {availableSizes.length > 4 ? '…' : ''}
            </span>
          )}
        </div>

        {/* Interactive Color Swatches */}
        {colorVariants.length > 0 && (
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            {colorVariants.slice(0, 5).map((variant) => {
              const hex = getColorHex(variant);
              const mappedIdx = getVariantImageIndex(product, variant);
              const active = selectedColor === variant;
              return (
                <button
                  key={variant}
                  type="button"
                  title={variant}
                  aria-label={`Preview color ${variant}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    setSelectedColor(variant);
                    if (mappedIdx !== null) {
                      setImgFailed(false);
                      setActiveIdx(mappedIdx);
                    }
                  }}
                  className={`inline-flex cursor-pointer items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-medium transition-all ${
                    active
                      ? 'bg-sky-50 text-[#0284C7] ring-1 ring-[#0284C7] dark:bg-sky-500/15 dark:text-[#29B6F6] dark:ring-[#29B6F6]'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-[#1E1E1E] dark:text-neutral-300 dark:hover:bg-[#2A2A2A]'
                  }`}
                >
                  {hex && (
                    <span
                      className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                        isLightSwatchHex(hex) ? 'ring-1 ring-slate-300 dark:ring-white/40' : ''
                      }`}
                      style={{ backgroundColor: hex }}
                      aria-hidden="true"
                    />
                  )}
                  <span className="max-w-[54px] truncate">{variant}</span>
                </button>
              );
            })}
            {colorVariants.length > 5 && (
              <span className="text-[10px] font-medium text-slate-500 dark:text-neutral-400">
                +{colorVariants.length - 5}
              </span>
            )}
          </div>
        )}

        {/* Delivery Estimate Line */}
        <p className="mt-1.5 inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700 sm:text-[11px] dark:text-emerald-400">
          <Truck className="h-3 w-3 shrink-0" aria-hidden="true" />
          <span>{delivery.label}</span>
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
              disabled={soldOut}
              onClick={() => onAddToCart(product, selectedColor || product.variants[0])}
              className="inline-flex min-h-[36px] cursor-pointer items-center justify-center gap-1 whitespace-nowrap rounded-full bg-[#E51926] px-2 py-1.5 text-[11px] font-bold text-white transition-colors hover:bg-[#C91420] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E51926] disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-600 sm:min-h-[42px] sm:gap-1.5 sm:px-3 sm:text-xs dark:disabled:bg-[#2A2A2A] dark:disabled:text-neutral-500"
            >
              <ShoppingCart className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">{soldOut ? 'Sold Out' : 'Add to Cart'}</span>
              <span className="sm:hidden">{soldOut ? 'Out' : 'Add'}</span>
            </button>
            <button
              type="button"
              disabled={soldOut}
              onClick={() => onBuyNow(product, selectedColor || product.variants[0])}
              className="inline-flex min-h-[36px] cursor-pointer items-center justify-center gap-1 whitespace-nowrap rounded-full bg-[#1B9E00] px-2 py-1.5 text-[11px] font-bold text-white transition-colors hover:bg-[#158000] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1B9E00] disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-600 sm:min-h-[42px] sm:gap-1.5 sm:px-3 sm:text-xs dark:disabled:bg-[#2A2A2A] dark:disabled:text-neutral-500"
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
