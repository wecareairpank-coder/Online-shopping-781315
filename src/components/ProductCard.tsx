import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Package } from 'lucide-react';
import { formatMoney } from '../catalog/pricing';
import { getDiscountPercent, getProductGallery } from '../catalog/products';
import { CurrencyCode, Product } from '../types';

interface ProductCardProps {
  product: Product;
  storeName: string;
  currency: CurrencyCode;
  onSelect: (product: Product) => void;
  onAddToCart: (product: Product) => void;
  onBuyNow: (product: Product) => void;
}

export function ProductCard({
  product,
  storeName,
  currency,
  onSelect,
  onAddToCart,
  onBuyNow,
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

  useEffect(() => {
    setImgFailed(false);
  }, [primaryImage]);

  useEffect(() => {
    setActiveIdx(0);
  }, [product.id]);

  return (
    <article className="group flex h-full flex-col overflow-hidden rounded-xl bg-white ring-1 ring-slate-200/90 transition-[transform,box-shadow] duration-200 ease-out hover:-translate-y-0.5 hover:shadow-md">
      {/* Uniform 4:3 visual surface with quick multi-photo switcher */}
      <div className="relative aspect-[4/3] w-full overflow-hidden bg-[#F1F3F5]">
        <button
          type="button"
          onClick={() => onSelect(product)}
          className="block h-full w-full cursor-pointer text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#EA8C1E]"
          aria-label={`View details and photos for ${product.name}`}
        >
          {primaryImage && !imgFailed ? (
            <img
              src={primaryImage}
              alt={`${product.imageAlt}${gallery.length > 1 ? ` (${safeIdx + 1}/${gallery.length})` : ''}`}
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="h-full w-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.03]"
            />
          ) : showGiftCardGraphic ? (
            <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#F8F3EC] via-[#F2E9DB] to-[#E9DCC7] p-5">
              <div className="flex aspect-[1.6/1] w-full max-w-[250px] flex-col justify-between rounded-xl bg-[#1C2B33] p-5 text-white shadow-lg transition-transform duration-200 ease-out group-hover:scale-[1.02]">
                <div className="flex items-start justify-between">
                  <span className="font-display text-sm font-semibold tracking-tight">{storeName}</span>
                  <span className="text-[11px] font-medium text-[#F5B041]">Digital</span>
                </div>
                <div className="space-y-1">
                  <p className="font-display text-xl font-semibold tracking-tight tabular-nums">
                    {formatMoney(product.priceInr, currency)} – {formatMoney(5000, currency)}
                  </p>
                  <p className="text-[11px] text-slate-300">Instant email voucher · No expiry</p>
                </div>
              </div>
            </div>
          ) : (
            <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-slate-100 text-slate-500">
              <Package className="h-8 w-8" aria-hidden="true" />
              <span className="px-4 text-center text-xs font-medium">{product.name}</span>
            </div>
          )}
        </button>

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
              className="absolute left-2 top-1/2 flex h-8 w-8 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full bg-white/90 text-[#1C2B33] shadow-sm ring-1 ring-slate-200 transition-colors hover:bg-white"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setImgFailed(false);
                setActiveIdx((i) => (i + 1) % gallery.length);
              }}
              aria-label={`Next photo of ${product.name}`}
              className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full bg-white/90 text-[#1C2B33] shadow-sm ring-1 ring-slate-200 transition-colors hover:bg-white"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
            <span className="pointer-events-none absolute bottom-2 right-2 rounded-full bg-[#1C2B33]/80 px-2 py-0.5 text-[10px] font-semibold text-white tabular-nums">
              {safeIdx + 1}/{gallery.length}
            </span>
          </>
        )}
      </div>

      {/* Clean unboxed metadata strip matching warm D2C storefront */}
      <div className="flex flex-1 flex-col p-4">
        <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-slate-500">
          <span>
            {product.category}
            <span className="mx-1.5" aria-hidden="true">·</span>
            {product.availability}
            {gallery.length > 1 && (
              <>
                <span className="mx-1.5" aria-hidden="true">·</span>
                {gallery.length} photos
              </>
            )}
          </span>
        </div>

        <button
          type="button"
          onClick={() => onSelect(product)}
          className="mt-1.5 cursor-pointer text-left font-display text-[16px] font-bold leading-snug text-[#1C2B33] transition-colors hover:text-[#EA8C1E] sm:text-[17px]"
        >
          {product.name}
        </button>

        <p className="mt-1 text-xs text-slate-600 sm:text-sm">{product.subtitle}</p>

        {/* Selling Price + Crossed-out MRP + Discount */}
        <div className="mt-auto pt-4">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <span className="font-mono text-base font-semibold text-[#1C2B33] tabular-nums">
              {hasTieredPrices
                ? `From ${formatMoney(product.priceInr, currency)}`
                : formatMoney(product.priceInr, currency)}
            </span>
            {!showGiftCardGraphic && product.mrpInr && product.mrpInr > product.priceInr && (
              <>
                <span className="font-mono text-xs text-slate-400 line-through tabular-nums">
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

          {/* Two clear action buttons: Add to cart & Buy */}
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => onAddToCart(product)}
              className="inline-flex min-h-[40px] cursor-pointer items-center justify-center whitespace-nowrap rounded-lg bg-slate-100 px-3 py-2 text-xs font-semibold text-[#1C2B33] transition-colors hover:bg-slate-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1C2B33]"
            >
              Add to cart
            </button>
            <button
              type="button"
              onClick={() => onBuyNow(product)}
              className="inline-flex min-h-[40px] cursor-pointer items-center justify-center whitespace-nowrap rounded-lg bg-[#1C2B33] px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#EA8C1E] hover:text-[#141E24] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#EA8C1E]"
            >
              Buy
            </button>
          </div>
        </div>
      </div>
    </article>
  );
}
