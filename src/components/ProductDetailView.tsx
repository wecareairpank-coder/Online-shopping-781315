import { TouchEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  FileText,
  Heart,
  Maximize2,
  MessageCircle,
  Minus,
  Package,
  Play,
  Plus,
  Share2,
  ShieldCheck,
  ShoppingCart,
  ThumbsUp,
  TrendingUp,
  Truck,
  Zap,
} from 'lucide-react';
import { formatMoney } from '../catalog/pricing';
import { getDiscountPercent, getProductGallery, getUnitPrice } from '../catalog/products';
import { createShortLink } from '../lib/firestoreStore';
import { CurrencyCode, Product, ProductReview, ProductStats, WalletRecord } from '../types';
import { buildCompactResellUrl, buildShortCodeUrl } from '../utils/orderHelpers';
import { formatVariantWithSize, getProductSizes } from '../utils/sizeHelpers';
import { getMaxSelectableQuantity, isLowStock, isOutOfStock } from '../utils/stockHelpers';
import {
  getColorHex,
  getDeliveryEstimate,
  getVariantImageIndices,
  isLightSwatchHex,
} from '../utils/variantAndDelivery';
import {
  getGoogleDriveVideoEmbedUrl,
  getVideoSourceType,
  getYouTubeEmbedUrl,
  normalizeDirectVideoUrl,
} from '../utils/videoHelpers';
import { PhotoLightbox } from './PhotoLightbox';
import { ProductCard } from './ProductCard';
import { ProductReviewsSection } from './ProductReviewsSection';

export interface ResellerContext {
  resellerId: string;
  marginInr: number;
  resellerName?: string;
}

interface ProductDetailViewProps {
  product: Product;
  catalog: Product[];
  storeName: string;
  currency: CurrencyCode;
  countryCode?: string;
  freeShippingLabel: string;
  codEnabled?: boolean;
  wishlistIds: string[];
  likedIds: string[];
  productStatsMap: Record<string, ProductStats>;
  productReviews: ProductReview[];
  reviewMediaRewardInr?: number;
  hasOrderedProduct?: boolean;
  hasDeliveredProduct?: boolean;
  currentUserId?: string;
  currentUserName?: string;
  currentUserEmail?: string;
  incomingReseller?: ResellerContext | null;
  isResellerBlocked?: boolean;
  onWalletUpdated?: (wallet: WalletRecord) => void;
  onSignIn?: () => void;
  onBack: () => void;
  onSelectProduct: (product: Product) => void;
  onAddToBag: (
    product: Product,
    variant: string,
    quantity: number,
    resellerMeta?: { resellerId: string; resellerName?: string; resellerEmail?: string; resellerMarginInr: number }
  ) => void;
  onBuyNow: (
    product: Product,
    variant: string,
    quantity: number,
    resellerMeta?: { resellerId: string; resellerName?: string; resellerEmail?: string; resellerMarginInr: number }
  ) => void;
  onShare?: (product: Product) => void;
  onToggleWishlist: (product: Product) => void;
  onToggleLike: (product: Product) => void;
  onReviewsChange: (productId: string, reviews: ProductReview[], avgRating: number) => void;
}

export function ProductDetailView({
  product,
  catalog,
  storeName,
  currency,
  countryCode = 'IN',
  freeShippingLabel,
  codEnabled = true,
  wishlistIds,
  likedIds,
  productStatsMap,
  productReviews,
  reviewMediaRewardInr = 10,
  hasOrderedProduct = false,
  hasDeliveredProduct = false,
  currentUserId,
  currentUserName,
  currentUserEmail,
  incomingReseller,
  isResellerBlocked = false,
  onWalletUpdated,
  onSignIn,
  onBack,
  onSelectProduct,
  onAddToBag,
  onBuyNow,
  onShare,
  onToggleWishlist,
  onToggleLike,
  onReviewsChange,
}: ProductDetailViewProps) {
  const availableSizes = useMemo(() => getProductSizes(product), [product]);
  const [selectedVariant, setSelectedVariant] = useState(product.variants[0] || 'Standard');
  const [selectedSize, setSelectedSize] = useState(availableSizes[0] || '');
  const [quantity, setQuantity] = useState(1);
  const [activeImgIdx, setActiveImgIdx] = useState(0);
  const [showAllPhotos, setShowAllPhotos] = useState(
    () => !product.variants.some((v) => getVariantImageIndices(product, v).length >= 2)
  );
  const [imgFailed, setImgFailed] = useState(false);
  const [showingVideo, setShowingVideo] = useState(false);
  const [videoError, setVideoError] = useState(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [resellOpen, setResellOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [colorSwitching, setColorSwitching] = useState(false);
  const [marginDraft, setMarginDraft] = useState('');
  const [resellCopied, setResellCopied] = useState(false);
  const [shortResellUrl, setShortResellUrl] = useState('');
  const [creatingShortResell, setCreatingShortResell] = useState(false);
  const shortResellCacheRef = useRef<Map<string, string>>(new Map());
  const touchStartX = useRef<number | null>(null);
  const colorSwitchTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (colorSwitchTimerRef.current !== null) {
        window.clearTimeout(colorSwitchTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    setSelectedVariant(product.variants[0] || 'Standard');
    setSelectedSize(availableSizes[0] || '');
    setQuantity(1);
    setActiveImgIdx(0);
    setShowAllPhotos(!product.variants.some((v) => getVariantImageIndices(product, v).length >= 2));
    setImgFailed(false);
    setShowingVideo(false);
    setVideoError(false);
    setLightboxOpen(false);
    setResellOpen(false);
    setDetailsOpen(false);
    setMarginDraft('');
    // Reset only when switching to a different product, not on silent background refreshes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [product.id]);

  useEffect(() => {
    setVideoError(false);
  }, [product.videoUrl]);

  const activeVariant = selectedVariant || product.variants[0] || 'Standard';
  const activeSize =
    availableSizes.length > 0
      ? availableSizes.includes(selectedSize)
        ? selectedSize
        : availableSizes[0]
      : undefined;
  const combinedVariant = formatVariantWithSize(activeVariant, activeSize);
  const showVariantPicker =
    availableSizes.length === 0 ||
    product.variants.length > 1 ||
    (product.variants[0] || 'Standard').toLowerCase() !== 'standard';
  const baseUnitPrice = getUnitPrice(product, activeVariant);
  const activeIncomingReseller =
    incomingReseller && incomingReseller.marginInr > 0 && incomingReseller.resellerId
      ? incomingReseller
      : null;
  const parsedDraftMargin = Math.min(50000, Math.max(0, Math.round(Number(marginDraft) || 0)));
  const unitPrice = activeIncomingReseller ? baseUnitPrice + activeIncomingReseller.marginInr : baseUnitPrice;
  const resellerMetaForCart = activeIncomingReseller
    ? {
        resellerId: activeIncomingReseller.resellerId,
        resellerName: activeIncomingReseller.resellerName,
        resellerMarginInr: activeIncomingReseller.marginInr,
      }
    : resellOpen && parsedDraftMargin > 0 && currentUserId
      ? {
          resellerId: currentUserId,
          resellerName: currentUserName || 'Reseller',
          resellerEmail: currentUserEmail || '',
          resellerMarginInr: parsedDraftMargin,
        }
      : undefined;

  const fullGallery = getProductGallery(product);
  const hasMultiPhotoColor = useMemo(
    () => product.variants.some((v) => getVariantImageIndices(product, v).length >= 2),
    [product]
  );
  const colorPhotoIndices = useMemo(
    () => getVariantImageIndices(product, activeVariant),
    [product, activeVariant]
  );
  const isFilteredByColor = !showAllPhotos && colorPhotoIndices.length > 0;
  const gallery = useMemo(() => {
    if (!isFilteredByColor) return fullGallery;
    const filtered = colorPhotoIndices.map((idx) => fullGallery[idx]).filter(Boolean);
    return filtered.length > 0 ? filtered : fullGallery;
  }, [isFilteredByColor, colorPhotoIndices, fullGallery]);

  const rawVideoUrl = normalizeDirectVideoUrl(product.videoUrl);
  const videoType = getVideoSourceType(rawVideoUrl);
  const youtubeEmbed = videoType === 'youtube' ? getYouTubeEmbedUrl(rawVideoUrl) : null;
  const driveEmbed = videoType === 'drive' ? getGoogleDriveVideoEmbedUrl(rawVideoUrl) : null;
  const hasVideo = Boolean(videoType && rawVideoUrl);
  const safeIdx = activeImgIdx < gallery.length ? activeImgIdx : 0;
  const activeImage = gallery[safeIdx];
  const showGiftCardGraphic = Boolean(product.isDigital && (!activeImage || imgFailed));
  const discountPct = showGiftCardGraphic || activeIncomingReseller ? 0 : getDiscountPercent(product.mrpInr, unitPrice);
  const soldOut = isOutOfStock(product);
  const lowStock = isLowStock(product);
  const maxQty = getMaxSelectableQuantity(product);
  const isWishlisted = wishlistIds.includes(product.id);
  const isLiked = likedIds.includes(product.id);
  const stats = productStatsMap[product.id];
  const likeCount = stats?.likeCount || 0;
  const delivery = getDeliveryEstimate(product, countryCode);

  useEffect(() => {
    setImgFailed(false);
  }, [activeImage]);

  const handleSelectColor = (variant: string) => {
    const nextIndices = getVariantImageIndices(product, variant);
    const shouldFilterColor = hasMultiPhotoColor || nextIndices.length >= 2;
    const nextShowAll = shouldFilterColor ? false : showAllPhotos;
    const targetAllIdx = nextIndices.length > 0 && fullGallery[nextIndices[0]] ? nextIndices[0] : 0;
    if (
      variant === activeVariant &&
      !showingVideo &&
      showAllPhotos === nextShowAll &&
      (!nextShowAll || safeIdx === targetAllIdx)
    ) {
      return;
    }
    if (colorSwitchTimerRef.current !== null) {
      window.clearTimeout(colorSwitchTimerRef.current);
    }
    setColorSwitching(true);
    setSelectedVariant(variant);
    setShowAllPhotos(nextShowAll);
    setShowingVideo(false);
    setImgFailed(false);
    setActiveImgIdx(nextShowAll ? targetAllIdx : 0);
    colorSwitchTimerRef.current = window.setTimeout(() => {
      setColorSwitching(false);
      colorSwitchTimerRef.current = null;
    }, 150);
  };

  const compactResellLink = useMemo(() => {
    if (!currentUserId || parsedDraftMargin <= 0) return '';
    try {
      return buildCompactResellUrl(product.id, currentUserId, parsedDraftMargin);
    } catch {
      return '';
    }
  }, [currentUserId, parsedDraftMargin, product.id]);

  const resellCacheKey =
    currentUserId && parsedDraftMargin > 0
      ? `${product.id}_${currentUserId}_${parsedDraftMargin}`
      : '';

  useEffect(() => {
    if (!resellCacheKey) {
      setShortResellUrl('');
      return;
    }
    setShortResellUrl(shortResellCacheRef.current.get(resellCacheKey) || '');
  }, [resellCacheKey]);

  const ensureShortResellLink = async (): Promise<string> => {
    if (!compactResellLink || !currentUserId || parsedDraftMargin <= 0) return '';
    const cached = shortResellCacheRef.current.get(resellCacheKey);
    if (cached) return cached;
    setCreatingShortResell(true);
    try {
      const code = await createShortLink({
        productId: product.id,
        resellerId: currentUserId,
        marginInr: parsedDraftMargin,
        resellerName: currentUserName,
      });
      if (code) {
        const url = buildShortCodeUrl(code);
        shortResellCacheRef.current.set(resellCacheKey, url);
        setShortResellUrl(url);
        return url;
      }
    } finally {
      setCreatingShortResell(false);
    }
    return compactResellLink;
  };

  const displayResellLink = shortResellUrl || compactResellLink;

  const handleCopyResellLink = async () => {
    if (!compactResellLink) return;
    const finalUrl = await ensureShortResellLink();
    try {
      await navigator.clipboard.writeText(finalUrl);
    } catch {
      // ignore clipboard errors
    }
    setResellCopied(true);
    window.setTimeout(() => setResellCopied(false), 2000);
  };

  const handleWhatsAppResellShare = async () => {
    if (!compactResellLink) return;
    const finalUrl = await ensureShortResellLink();
    const message = `Check out ${product.name} (${activeVariant}) for ${formatMoney(baseUnitPrice + parsedDraftMargin, currency)}: ${finalUrl}`;
    const waUrl = `https://wa.me/?text=${encodeURIComponent(message)}`;
    const link = document.createElement('a');
    link.href = waUrl;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.click();
  };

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
      <div className="overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-200 md:grid md:grid-cols-12 dark:bg-[#121212] dark:shadow-none dark:ring-white/12">
        {/* Left: Interactive Multi-Photo Gallery with Zoom */}
        <div className="flex flex-col bg-slate-100 md:col-span-6 lg:col-span-7 dark:bg-[#0D0D0D]">
          <div
            className="relative flex-1"
            onTouchStart={handleTouchStart}
            onTouchEnd={handleTouchEnd}
          >
            {showingVideo && hasVideo && rawVideoUrl ? (
              <div className="relative flex aspect-square max-h-[480px] w-full items-center justify-center bg-black sm:aspect-[4/3]">
                {youtubeEmbed ? (
                  <iframe
                    src={youtubeEmbed}
                    title={`${product.name} video`}
                    className="h-full w-full"
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                    allowFullScreen
                  />
                ) : driveEmbed ? (
                  <iframe
                    src={driveEmbed}
                    title={`${product.name} video`}
                    className="h-full w-full"
                    allow="autoplay; fullscreen"
                    allowFullScreen
                  />
                ) : videoError ? (
                  <div className="flex flex-col items-center justify-center gap-3 px-6 text-center text-white">
                    <AlertCircle className="h-10 w-10 text-amber-400" aria-hidden="true" />
                    <p className="text-sm font-bold">This video format could not play here</p>
                    <p className="max-w-xs text-xs text-neutral-300">
                      Try uploading an MP4 (H.264) clip or pasting a YouTube / Google Drive link.
                    </p>
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      {rawVideoUrl.startsWith('https://') && (
                        <a
                          href={rawVideoUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 rounded-full bg-[#29B6F6] px-4 py-2 text-xs font-bold text-black hover:bg-[#7DD3FC]"
                        >
                          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Open Video</span>
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => setShowingVideo(false)}
                        className="cursor-pointer rounded-full bg-white/15 px-4 py-2 text-xs font-semibold text-white hover:bg-white/25"
                      >
                        Back to Photos
                      </button>
                    </div>
                  </div>
                ) : (
                  <video
                    key={rawVideoUrl}
                    src={rawVideoUrl}
                    poster={activeImage || fullGallery[0]}
                    controls
                    playsInline
                    preload="auto"
                    onError={() => setVideoError(true)}
                    className="h-full w-full object-contain"
                  />
                )}
              </div>
            ) : activeImage && !imgFailed ? (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setLightboxOpen(true)}
                  aria-label="Open full-screen photo viewer"
                  className="group relative flex aspect-square max-h-[480px] w-full cursor-zoom-in items-center justify-center bg-slate-100 sm:aspect-[4/3] dark:bg-[#0D0D0D]"
                >
                  <img
                    src={activeImage}
                    alt={`${product.name} - ${activeVariant} photo ${safeIdx + 1}`}
                    referrerPolicy="no-referrer"
                    decoding="async"
                    fetchPriority="high"
                    onError={() => setImgFailed(true)}
                    className={`h-full w-full object-contain transition-opacity duration-150 ${
                      colorSwitching ? 'opacity-40' : 'opacity-100'
                    }`}
                  />
                  {colorSwitching && (
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-x-0 top-0 h-[2px] animate-pulse bg-[#0284C7] dark:bg-[#29B6F6]"
                    />
                  )}
                  <span className="absolute bottom-3 right-3 inline-flex items-center gap-1.5 rounded-full bg-black/80 px-3 py-1.5 text-[11px] font-semibold text-white ring-1 ring-white/20 backdrop-blur-sm transition-colors group-hover:bg-[#29B6F6] group-hover:text-black">
                    <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>
                      {gallery.length > 1 ? `${safeIdx + 1}/${gallery.length} · Tap to zoom` : 'Tap to zoom'}
                    </span>
                  </span>
                </button>
                {hasVideo && (
                  <button
                    type="button"
                    onClick={() => setShowingVideo(true)}
                    className="absolute bottom-3 left-3 inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[#E51926] px-3.5 py-1.5 text-[11px] font-bold text-white shadow-lg ring-1 ring-white/25 transition-colors hover:bg-[#C91420]"
                  >
                    <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                    <span>Watch Video</span>
                  </button>
                )}
              </div>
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
              <div className="flex aspect-[4/3] w-full flex-col items-center justify-center gap-2 text-slate-400 md:min-h-[420px] dark:text-neutral-400">
                <Package className="h-10 w-10" aria-hidden="true" />
                <span className="text-sm font-medium">{product.name}</span>
              </div>
            )}

            {gallery.length > 1 && !showingVideo && (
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

          {/* Meesho-style centered pagination dots for active color photos */}
          {gallery.length > 1 && !showingVideo && (
            <div
              className="flex items-center justify-center gap-1.5 border-t border-slate-200/70 bg-white px-4 py-2.5 dark:border-white/10 dark:bg-[#121212]"
              aria-label="Product photo pagination"
            >
              {gallery.map((_, idx) => {
                const active = idx === safeIdx;
                return (
                  <button
                    key={`dot-${activeVariant}-${idx}`}
                    type="button"
                    onClick={() => {
                      setShowingVideo(false);
                      setImgFailed(false);
                      setActiveImgIdx(idx);
                    }}
                    aria-label={`View photo ${idx + 1} of ${gallery.length}`}
                    aria-current={active ? 'true' : undefined}
                    className={`h-2 cursor-pointer rounded-full transition-all duration-150 ${
                      active
                        ? 'w-5 bg-[#0284C7] dark:bg-[#29B6F6]'
                        : 'w-2 bg-slate-300 hover:bg-slate-400 dark:bg-white/25 dark:hover:bg-white/45'
                    }`}
                  />
                );
              })}
            </div>
          )}

          {/* Small photo thumbnail strip (desktop & video quick access) */}
          {(gallery.length > 1 || hasVideo) && (
            <div className="flex items-center gap-2 overflow-x-auto border-t border-slate-200/70 bg-white px-4 py-2.5 dark:border-white/10 dark:bg-[#121212]">
              {gallery.map((src, idx) => {
                const active = !showingVideo && idx === safeIdx;
                return (
                  <button
                    key={`${src}-${idx}`}
                    type="button"
                    onClick={() => {
                      setShowingVideo(false);
                      setImgFailed(false);
                      setActiveImgIdx(idx);
                    }}
                    aria-label={`Show photo ${idx + 1}`}
                    className={`h-14 w-14 shrink-0 cursor-pointer overflow-hidden rounded-lg transition-all ${
                      active
                        ? 'opacity-100 ring-2 ring-[#0284C7] dark:ring-[#29B6F6]'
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
              {hasVideo && (
                <button
                  type="button"
                  onClick={() => {
                    setVideoError(false);
                    setShowingVideo(true);
                  }}
                  aria-label="Play product video"
                  className={`flex h-14 w-18 shrink-0 cursor-pointer flex-col items-center justify-center gap-1 rounded-lg bg-slate-900 text-white transition-all ${
                    showingVideo
                      ? 'opacity-100 ring-2 ring-[#E51926]'
                      : 'opacity-85 hover:opacity-100'
                  }`}
                >
                  <Play className="h-4 w-4 fill-current text-[#E51926]" aria-hidden="true" />
                  <span className="text-[10px] font-bold uppercase tracking-wide">Video</span>
                </button>
              )}
            </div>
          )}

          {/* Meesho-style Color Variant Selector directly below product photos */}
          {showVariantPicker && (
            <div className="border-t border-slate-200 bg-white px-4 py-3.5 dark:border-white/10 dark:bg-[#121212]">
              <div className="mb-2.5 flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-[#111827] dark:text-white">
                  {product.category === 'Gift' && product.isDigital
                    ? `${product.variants.length} Values`
                    : `${product.variants.length} ${product.variants.length === 1 ? 'Colour' : 'Colours'}`}
                  <span className="ml-1.5 font-semibold text-[#0284C7] dark:text-[#29B6F6]">
                    · {activeVariant}
                    {isFilteredByColor ? ` (${gallery.length} ${gallery.length === 1 ? 'photo' : 'photos'})` : ''}
                  </span>
                </span>
                {colorPhotoIndices.length > 0 && fullGallery.length > colorPhotoIndices.length && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowAllPhotos((prev) => !prev);
                      setActiveImgIdx(0);
                      setShowingVideo(false);
                    }}
                    className="cursor-pointer text-[11px] font-semibold text-[#0284C7] underline underline-offset-2 dark:text-[#29B6F6]"
                  >
                    {showAllPhotos ? `Only ${activeVariant}` : `All ${fullGallery.length} photos`}
                  </button>
                )}
              </div>
              <div className="flex items-start gap-2.5 overflow-x-auto pb-1">
                {product.variants.map((variant) => {
                  const active = variant === activeVariant;
                  const swatchHex = getColorHex(variant);
                  const indices = getVariantImageIndices(product, variant);
                  const thumb = indices.length > 0 ? fullGallery[indices[0]] : undefined;
                  return (
                    <button
                      key={`under-${variant}`}
                      type="button"
                      onClick={() => handleSelectColor(variant)}
                      aria-pressed={active}
                      aria-label={`Select colour ${variant}`}
                      className={`group flex shrink-0 cursor-pointer flex-col items-center gap-1.5 rounded-xl p-1 transition-all ${
                        active
                          ? 'bg-sky-50/70 dark:bg-sky-500/10'
                          : 'hover:bg-slate-50 dark:hover:bg-white/5'
                      }`}
                    >
                      <div
                        className={`relative h-[76px] w-[64px] overflow-hidden rounded-lg bg-slate-100 transition-all dark:bg-[#1A1A1A] ${
                          active
                            ? 'ring-2 ring-[#0284C7] ring-offset-1 ring-offset-white dark:ring-[#29B6F6] dark:ring-offset-[#121212]'
                            : 'ring-1 ring-slate-200 group-hover:ring-slate-400 dark:ring-white/15 dark:group-hover:ring-white/35'
                        }`}
                      >
                        {thumb ? (
                          <img
                            src={thumb}
                            alt={variant}
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-cover"
                          />
                        ) : swatchHex ? (
                          <span
                            className={`block h-full w-full ${
                              isLightSwatchHex(swatchHex) ? 'ring-1 ring-inset ring-slate-200' : ''
                            }`}
                            style={{ backgroundColor: swatchHex }}
                          />
                        ) : (
                          <span className="flex h-full w-full items-center justify-center text-xs font-bold text-slate-500">
                            {variant.slice(0, 2).toUpperCase()}
                          </span>
                        )}
                        {indices.length > 1 && (
                          <span className="absolute right-1 bottom-1 rounded bg-black/75 px-1 py-0.5 text-[9px] font-bold leading-none text-white tabular-nums">
                            {indices.length}
                          </span>
                        )}
                      </div>
                      <span
                        className={`flex max-w-[68px] items-center gap-1 truncate text-[11px] leading-tight ${
                          active
                            ? 'font-bold text-[#0284C7] dark:text-[#29B6F6]'
                            : 'font-medium text-slate-700 dark:text-neutral-300'
                        }`}
                      >
                        {swatchHex && thumb && (
                          <span
                            className={`h-2 w-2 shrink-0 rounded-full ${
                              isLightSwatchHex(swatchHex) ? 'ring-1 ring-slate-300' : ''
                            }`}
                            style={{ backgroundColor: swatchHex }}
                            aria-hidden="true"
                          />
                        )}
                        <span className="truncate">{variant}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Right: Product Info & Purchase Actions */}
        <div className="flex flex-col p-5 sm:p-8 md:col-span-6 lg:col-span-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-medium text-slate-500 dark:text-neutral-400">
              {product.category}
              <span className="mx-1.5" aria-hidden="true">·</span>
              {soldOut ? (
                <span className="font-bold text-red-600 dark:text-red-400">Out of Stock</span>
              ) : lowStock ? (
                <span className="font-bold text-amber-600 dark:text-amber-400">
                  Only {product.stockQuantity} left!
                </span>
              ) : (
                product.availability
              )}
              {gallery.length > 1 && (
                <>
                  <span className="mx-1.5" aria-hidden="true">·</span>
                  {gallery.length} photos
                </>
              )}
            </p>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => onToggleLike(product)}
                aria-pressed={isLiked}
                aria-label={isLiked ? `Unlike ${product.name}` : `Like ${product.name}`}
                className={`inline-flex min-h-[34px] shrink-0 cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${
                  isLiked
                    ? 'border-[#0284C7] bg-[#0284C7] text-white dark:border-[#29B6F6] dark:bg-[#29B6F6] dark:text-black'
                    : 'border-slate-200 bg-slate-100 text-slate-800 hover:bg-slate-200 dark:border-white/15 dark:bg-[#1E1E1E] dark:text-neutral-200 dark:hover:bg-[#2A2A2A]'
                }`}
              >
                <ThumbsUp className={`h-3.5 w-3.5 ${isLiked ? 'fill-current' : ''}`} aria-hidden="true" />
                <span className="tabular-nums">{likeCount > 0 ? likeCount : 'Like'}</span>
              </button>
              <button
                type="button"
                onClick={() => onToggleWishlist(product)}
                aria-label={isWishlisted ? `Remove ${product.name} from wishlist` : `Save ${product.name} to wishlist`}
                title={isWishlisted ? 'Saved in Wishlist' : 'Save to Wishlist'}
                className="inline-flex h-[34px] w-[34px] shrink-0 cursor-pointer items-center justify-center rounded-full border border-slate-200 bg-slate-100 text-slate-800 transition-colors hover:bg-slate-200 dark:border-white/15 dark:bg-[#1E1E1E] dark:text-neutral-200 dark:hover:bg-[#2A2A2A]"
              >
                <Heart
                  className={`h-3.5 w-3.5 ${isWishlisted ? 'fill-[#E51926] text-[#E51926]' : ''}`}
                  aria-hidden="true"
                />
              </button>
              {onShare && (
                <button
                  type="button"
                  onClick={() => onShare(product)}
                  className="inline-flex min-h-[34px] shrink-0 cursor-pointer items-center gap-1.5 rounded-full border border-slate-200 bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-200 hover:text-[#0284C7] dark:border-white/15 dark:bg-[#1E1E1E] dark:text-neutral-200 dark:hover:bg-[#2A2A2A] dark:hover:text-[#29B6F6]"
                  aria-label={`Share link for ${product.name}`}
                >
                  <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Share</span>
                </button>
              )}
            </div>
          </div>

          <h1 className="mt-2 font-display text-2xl font-bold tracking-tight text-[#111827] sm:text-3xl dark:text-white">
            {product.name}
          </h1>

          {showVariantPicker && (
            <p className="mt-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-neutral-300">
              <span>{product.category === 'Gift' && product.isDigital ? 'Value:' : 'Colour:'}</span>
              {getColorHex(activeVariant) && (
                <span
                  className={`inline-block h-3 w-3 shrink-0 rounded-full ${
                    isLightSwatchHex(getColorHex(activeVariant)!) ? 'ring-1 ring-slate-300 dark:ring-white/40' : ''
                  }`}
                  style={{ backgroundColor: getColorHex(activeVariant)! }}
                  aria-hidden="true"
                />
              )}
              <span className="font-bold text-[#0284C7] dark:text-[#29B6F6]">{activeVariant}</span>
            </p>
          )}

          <p className="mt-1.5 text-sm font-medium text-[#0284C7] dark:text-[#29B6F6]">{product.subtitle}</p>

          <div className="mt-3.5 flex flex-wrap items-center gap-2.5">
            <p className="font-mono text-2xl font-bold text-[#111827] tabular-nums dark:text-white">
              {formatMoney(unitPrice, currency)}
            </p>
            {!showGiftCardGraphic && product.mrpInr && product.mrpInr > unitPrice && (
              <>
                <span className="font-mono text-sm text-slate-400 line-through tabular-nums dark:text-neutral-500">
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

          {product.description && (
            <div className="mt-4">
              <button
                type="button"
                onClick={() => setDetailsOpen((prev) => !prev)}
                aria-expanded={detailsOpen}
                className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-left text-sm font-bold text-[#111827] transition-colors hover:bg-slate-100 dark:border-white/15 dark:bg-[#1A1A1A] dark:text-white dark:hover:bg-[#242424]"
              >
                <span className="inline-flex items-center gap-2">
                  <FileText className="h-4 w-4 text-[#0284C7] dark:text-[#29B6F6]" aria-hidden="true" />
                  <span>Details</span>
                </span>
                <ChevronDown
                  className={`h-4 w-4 text-slate-500 transition-transform duration-200 dark:text-neutral-400 ${
                    detailsOpen ? 'rotate-180' : ''
                  }`}
                  aria-hidden="true"
                />
              </button>
              {detailsOpen && (
                <div className="mt-2 rounded-xl border border-slate-200 bg-white px-3.5 py-3 text-sm leading-relaxed whitespace-pre-line text-slate-600 dark:border-white/12 dark:bg-[#151515] dark:text-neutral-300">
                  {product.description}
                </div>
              )}
            </div>
          )}

          {/* Size Selector (Shoes / Chappal & Fashion & Dress only — never Electronics) */}
          {availableSizes.length > 0 && (
            <div className="mt-6">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-700 dark:text-neutral-300">
                  {product.category === 'Shoes' ? 'Select shoe size' : 'Select size'}
                </span>
                {activeSize && (
                  <span className="text-xs font-bold text-[#0284C7] dark:text-[#29B6F6]">
                    Selected: {activeSize}
                  </span>
                )}
              </div>
              <div className="mt-2 flex flex-wrap gap-2">
                {availableSizes.map((size) => {
                  const active = size === activeSize;
                  return (
                    <button
                      key={size}
                      type="button"
                      onClick={() => setSelectedSize(size)}
                      className={`min-h-[40px] min-w-[48px] cursor-pointer whitespace-nowrap rounded-lg px-3.5 py-1.5 text-xs font-bold transition-colors ${
                        active
                          ? 'bg-[#0284C7] text-white ring-2 ring-[#0284C7] dark:bg-[#29B6F6] dark:text-black dark:ring-[#29B6F6]'
                          : 'bg-slate-100 text-slate-800 ring-1 ring-slate-200 hover:bg-slate-200 dark:bg-[#1F1F1F] dark:text-neutral-200 dark:ring-white/10 dark:hover:bg-[#2A2A2A]'
                      }`}
                    >
                      {size}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Compact selected colour confirmation (avoids duplicate swatch strip on mobile) */}
          {showVariantPicker && (
            <div className="mt-4 flex items-center justify-between gap-2 rounded-xl bg-slate-50 px-3.5 py-2.5 text-xs ring-1 ring-slate-200/80 dark:bg-[#191919] dark:ring-white/10">
              <span className="font-semibold text-slate-600 dark:text-neutral-300">
                {product.category === 'Gift' && product.isDigital ? 'Selected value' : 'Selected colour'}
              </span>
              <span className="inline-flex items-center gap-1.5 font-bold text-[#111827] dark:text-white">
                {getColorHex(activeVariant) && (
                  <span
                    className={`h-3.5 w-3.5 shrink-0 rounded-full ${
                      isLightSwatchHex(getColorHex(activeVariant)!) ? 'ring-1 ring-slate-300 dark:ring-white/40' : ''
                    }`}
                    style={{ backgroundColor: getColorHex(activeVariant)! }}
                    aria-hidden="true"
                  />
                )}
                <span>{activeVariant}</span>
              </span>
            </div>
          )}

          {/* Quantity */}
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <span className="text-xs font-semibold text-slate-700 dark:text-neutral-300">Quantity</span>
            <div className="inline-flex h-10 items-center rounded-lg bg-slate-100 p-1 ring-1 ring-slate-200 dark:bg-[#1F1F1F] dark:ring-white/10">
              <button
                type="button"
                disabled={soldOut}
                onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-md text-slate-700 hover:bg-white disabled:opacity-40 dark:text-neutral-200 dark:hover:bg-white/10"
                aria-label="Decrease quantity"
              >
                <Minus className="h-4 w-4" />
              </button>
              <span className="w-8 text-center font-mono text-sm font-semibold text-[#111827] tabular-nums dark:text-white">
                {soldOut ? 0 : Math.min(quantity, maxQty)}
              </span>
              <button
                type="button"
                disabled={soldOut || quantity >= maxQty}
                onClick={() => setQuantity((q) => Math.min(maxQty, q + 1))}
                className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-md text-slate-700 hover:bg-white disabled:opacity-40 dark:text-neutral-200 dark:hover:bg-white/10"
                aria-label="Increase quantity"
              >
                <Plus className="h-4 w-4" />
              </button>
            </div>
            {typeof product.stockQuantity === 'number' && !soldOut && (
              <span className="text-[11px] font-medium text-slate-500 dark:text-neutral-400">
                {product.stockQuantity} in stock
              </span>
            )}
          </div>

          {/* Actions matching signature Red + Green */}
          <div className="mt-6 grid grid-cols-2 gap-2.5">
            <button
              type="button"
              disabled={soldOut}
              onClick={() => onAddToBag(product, combinedVariant, Math.min(quantity, maxQty), resellerMetaForCart)}
              className="inline-flex min-h-[46px] cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-full bg-[#E51926] px-4 py-2.5 text-sm font-bold text-white transition-colors hover:bg-[#C91420] disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-600 dark:disabled:bg-[#2A2A2A] dark:disabled:text-neutral-500"
            >
              <ShoppingCart className="h-4 w-4" aria-hidden="true" />
              <span>{soldOut ? 'Out of Stock' : 'Add to Cart'}</span>
            </button>
            <button
              type="button"
              disabled={soldOut}
              onClick={() => onBuyNow(product, combinedVariant, Math.min(quantity, maxQty), resellerMetaForCart)}
              className="inline-flex min-h-[46px] cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-full bg-[#1B9E00] px-4 py-2.5 text-sm font-bold text-white transition-colors hover:bg-[#158000] disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-600 dark:disabled:bg-[#2A2A2A] dark:disabled:text-neutral-500"
            >
              <Zap className="h-4 w-4 fill-current" aria-hidden="true" />
              <span>{soldOut ? 'Unavailable' : 'Buy Now'}</span>
            </button>
          </div>

          {/* Resell & Earn Margin (hidden when viewing someone else's resell link) */}
          {!activeIncomingReseller && !product.isDigital && (
            <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50/60 p-3.5 dark:border-emerald-500/30 dark:bg-emerald-500/10">
              {isResellerBlocked && (
                <div className="mb-3 flex items-start gap-2 rounded-lg border border-amber-300/80 bg-amber-50 px-3 py-2 text-[11px] text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/15 dark:text-amber-200">
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                  <p>
                    <strong>Cash on Delivery (COD) is OFF</strong> for your reseller account. You can still resell normally — orders just need prepaid online payment via Razorpay.
                  </p>
                </div>
              )}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <TrendingUp className="h-4 w-4 shrink-0 text-[#15803D] dark:text-emerald-400" aria-hidden="true" />
                  <div>
                    <p className="text-xs font-bold text-emerald-950 dark:text-emerald-200">
                      Resell &amp; Earn Margin
                    </p>
                    <p className="text-[11px] text-emerald-800/80 dark:text-emerald-300/80">
                      Add your margin — credited to your wallet 7 days after delivery!
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (!currentUserId && onSignIn) {
                      onSignIn();
                      return;
                    }
                    setResellOpen((v) => !v);
                  }}
                  className="cursor-pointer rounded-full bg-[#15803D] px-3 py-1.5 text-[11px] font-bold text-white hover:bg-[#166534]"
                >
                  {resellOpen ? 'Close' : currentUserId ? 'Add Margin' : 'Sign in to Resell'}
                </button>
              </div>

                  {resellOpen && currentUserId && (
                    <div className="mt-3 space-y-2.5 border-t border-emerald-200 pt-3 dark:border-emerald-500/25">
                  <div className="flex items-center gap-2">
                    <label htmlFor="resell-margin" className="text-[11px] font-bold text-emerald-950 dark:text-emerald-100">
                      Your Margin (INR / item)
                    </label>
                    <input
                      id="resell-margin"
                      type="number"
                      min={1}
                      max={50000}
                      value={marginDraft}
                      onChange={(e) => setMarginDraft(e.target.value)}
                      placeholder="e.g. 150"
                      className="w-28 rounded-lg border border-emerald-300 bg-white px-2.5 py-1.5 font-mono text-xs font-bold text-[#111827] focus:border-[#15803D] focus:outline-none dark:border-emerald-500/40 dark:bg-[#121212] dark:text-white"
                    />
                  </div>
                  {parsedDraftMargin > 0 && (
                    <>
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white px-3 py-2 text-xs ring-1 ring-emerald-200 dark:bg-[#121212] dark:ring-emerald-500/30">
                        <span className="text-slate-600 dark:text-neutral-300">
                          Base: <strong className="font-mono text-[#111827] dark:text-white">{formatMoney(baseUnitPrice, currency)}</strong>
                        </span>
                        <span className="text-[#15803D] dark:text-emerald-400">
                          Profit: <strong className="font-mono">+{formatMoney(parsedDraftMargin, currency)}</strong>
                        </span>
                        <span className="font-bold text-[#111827] dark:text-white">
                          Customer pays: <span className="font-mono">{formatMoney(baseUnitPrice + parsedDraftMargin, currency)}</span>
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={creatingShortResell}
                          onClick={handleCopyResellLink}
                          className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 text-[11px] font-bold text-[#111827] ring-1 ring-emerald-300 hover:bg-emerald-50 disabled:opacity-60 dark:bg-[#121212] dark:text-white dark:ring-emerald-500/40"
                        >
                          {resellCopied ? <Check className="h-3.5 w-3.5 text-[#15803D]" /> : <Copy className="h-3.5 w-3.5" />}
                          <span>
                            {resellCopied
                              ? 'Short Link Copied!'
                              : creatingShortResell
                                ? 'Creating...'
                                : 'Copy Short Link'}
                          </span>
                        </button>
                        <button
                          type="button"
                          disabled={creatingShortResell}
                          onClick={handleWhatsAppResellShare}
                          className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[#25D366] px-3 py-1.5 text-[11px] font-bold text-white hover:bg-[#1FAD54] disabled:opacity-60"
                        >
                          <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Share on WhatsApp</span>
                        </button>
                      </div>
                      {displayResellLink && (
                        <p className="truncate font-mono text-[10px] text-emerald-900/75 dark:text-emerald-200/75">
                          {displayResellLink}
                        </p>
                      )}
                      <p className="text-[10px] text-emerald-800/80 dark:text-emerald-300/80">
                        Tip: Share the link so your customer sees only {formatMoney(baseUnitPrice + parsedDraftMargin, currency)}, or tap <strong>Buy Now</strong> above to order directly for their address!
                      </p>
                    </>
                  )}
                    </div>
                  )}
            </div>
          )}

          {product.specs.length > 0 && (
            <dl className="mt-6 space-y-2 border-t border-slate-200 pt-4 text-xs dark:border-white/10">
              {product.specs.map((spec) => (
                <div key={spec.label} className="flex items-start justify-between gap-4">
                  <dt className="text-slate-500 dark:text-neutral-400">{spec.label}</dt>
                  <dd className="text-right font-medium text-[#111827] dark:text-white">{spec.value}</dd>
                </div>
              ))}
            </dl>
          )}

          <div className="mt-6 space-y-2.5 border-t border-slate-200 pt-4 text-xs text-slate-600 dark:border-white/10 dark:text-neutral-400">
            <div className="flex items-start gap-2.5 rounded-xl bg-emerald-50 px-3.5 py-2.5 text-emerald-900 ring-1 ring-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-200 dark:ring-emerald-500/25">
              <Truck className="mt-0.5 h-4 w-4 shrink-0 text-[#15803D] dark:text-emerald-400" aria-hidden="true" />
              <div>
                <p className="font-bold">
                  {delivery.label}
                  {!delivery.isDigital && (
                    <span className="font-medium opacity-85"> · Est. by {delivery.estimatedDateLabel}</span>
                  )}
                </p>
                <p className="mt-0.5 text-[11px] opacity-85">{freeShippingLabel}</p>
              </div>
            </div>
            <p className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 shrink-0 text-[#16A34A] dark:text-[#22C55E]" aria-hidden="true" />
              <span>
                {codEnabled && !product.isDigital
                  ? 'Razorpay online payment (promo eligible) or Cash on Delivery in India (no promo code on COD).'
                  : 'Secure prepaid online checkout via Razorpay (Cash on Delivery unavailable).'}
              </span>
            </p>
          </div>
        </div>
      </div>

      {/* Customer Reviews & Star Ratings */}
      <ProductReviewsSection
        productId={product.id}
        productStats={stats}
        localReviews={productReviews}
        currency={currency}
        reviewMediaRewardInr={reviewMediaRewardInr}
        hasOrderedProduct={hasOrderedProduct}
        hasDeliveredProduct={hasDeliveredProduct}
        onWalletUpdated={onWalletUpdated}
        onSignIn={onSignIn}
        onReviewsChange={onReviewsChange}
      />

      {/* More Products 2-column mobile grid directly below */}
      {moreProducts.length > 0 && (
        <div className="mt-10 border-t border-slate-200 pt-8 sm:mt-12 sm:pt-10 dark:border-white/10">
          <div className="flex items-end justify-between gap-4">
            <div>
              <h2 className="font-display text-xl font-bold tracking-tight text-[#111827] sm:text-2xl dark:text-white">
                More Products
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 sm:text-sm dark:text-neutral-400">
                Explore {moreProducts.length} more {moreProducts.length === 1 ? 'item' : 'items'} in {storeName}
              </p>
            </div>
            <button
              type="button"
              onClick={onBack}
              className="cursor-pointer whitespace-nowrap text-xs font-semibold text-[#0284C7] underline underline-offset-2 hover:text-[#111827] dark:text-[#29B6F6] dark:hover:text-white"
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
                countryCode={countryCode}
                isWishlisted={wishlistIds.includes(other.id)}
                isLiked={likedIds.includes(other.id)}
                stats={productStatsMap[other.id]}
                onSelect={onSelectProduct}
                onAddToCart={(p, variant) =>
                  getProductSizes(p).length > 0
                    ? onSelectProduct(p)
                    : onAddToBag(p, variant || p.variants[0] || 'Standard', 1)
                }
                onBuyNow={(p, variant) =>
                  getProductSizes(p).length > 0
                    ? onSelectProduct(p)
                    : onBuyNow(p, variant || p.variants[0] || 'Standard', 1)
                }
                onShare={onShare}
                onToggleWishlist={onToggleWishlist}
                onToggleLike={onToggleLike}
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
