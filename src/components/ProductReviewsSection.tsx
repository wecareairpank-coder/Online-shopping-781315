import { ChangeEvent, FormEvent, useEffect, useMemo, useState } from 'react';
import { Camera, CheckCircle2, Gift, Lock, Play, Star, Trash2, Truck, Video, X } from 'lucide-react';
import { formatMoney } from '../catalog/pricing';
import { auth, isVerifiedAdminEmail } from '../lib/firebase';
import {
  deleteCloudReview,
  hasClaimedReviewReward,
  submitCloudReview,
  subscribeCloudReviews,
} from '../lib/firestoreStore';
import type { CurrencyCode, ProductReview, ProductStats, WalletRecord } from '../types';
import { PhotoLightbox } from './PhotoLightbox';

const MIN_REVIEW_PHOTOS = 3;
const MAX_REVIEW_PHOTOS = 5;
const MIN_VIDEO_SECONDS = 5;
const MAX_VIDEO_SECONDS = 15;
const MAX_VIDEO_BYTES = 620 * 1024;

interface ProductReviewsSectionProps {
  productId: string;
  productStats?: ProductStats;
  localReviews: ProductReview[];
  currency?: CurrencyCode;
  reviewMediaRewardInr?: number;
  hasOrderedProduct?: boolean;
  hasDeliveredProduct?: boolean;
  onWalletUpdated?: (wallet: WalletRecord) => void;
  onSignIn?: () => void;
  onReviewsChange: (productId: string, reviews: ProductReview[], avgRating: number) => void;
}

/** Compress each photo under ~145 KB so up to 5 photos safely fit in a single Firestore document. */
function compressReviewImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const img = new Image();
      img.onload = () => {
        const maxWidth = 820;
        const scale = Math.min(1, maxWidth / Math.max(1, img.width));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(dataUrl.slice(0, 150_000));
          return;
        }
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        let quality = 0.7;
        let out = canvas.toDataURL('image/jpeg', quality);
        while (out.length > 135_000 && quality > 0.3) {
          quality -= 0.1;
          out = canvas.toDataURL('image/jpeg', quality);
        }
        if (out.length > 150_000) {
          const smallCanvas = document.createElement('canvas');
          const smallScale = 560 / Math.max(1, img.width);
          smallCanvas.width = Math.max(1, Math.round(img.width * smallScale));
          smallCanvas.height = Math.max(1, Math.round(img.height * smallScale));
          const sctx = smallCanvas.getContext('2d');
          if (sctx) {
            sctx.imageSmoothingEnabled = true;
            sctx.imageSmoothingQuality = 'high';
            sctx.drawImage(img, 0, 0, smallCanvas.width, smallCanvas.height);
            out = smallCanvas.toDataURL('image/jpeg', 0.6);
          }
        }
        resolve(out);
      };
      img.onerror = () => reject(new Error('Could not read image.'));
      img.src = dataUrl;
    };
    reader.onerror = () => reject(new Error('Could not read file.'));
    reader.readAsDataURL(file);
  });
}

function measureVideoDurationFromSource(src: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;
    const timeout = window.setTimeout(() => {
      video.src = '';
      reject(new Error('Could not read video duration. Please upload a standard MP4/WebM clip.'));
    }, 8000);

    video.onloadedmetadata = () => {
      window.clearTimeout(timeout);
      const duration = video.duration;
      video.src = '';
      if (!Number.isFinite(duration) || duration <= 0) {
        reject(new Error('Invalid video duration. Please try another clip.'));
        return;
      }
      resolve(duration);
    };
    video.onerror = () => {
      window.clearTimeout(timeout);
      video.src = '';
      reject(new Error('Could not read video file. Please upload a valid 5–15 second MP4/WebM video.'));
    };
    video.src = src;
  });
}

async function readAndValidateReviewVideo(file: File): Promise<{ dataUrl: string; durationSec: number }> {
  const objectUrl = URL.createObjectURL(file);
  let durationSec = 0;
  try {
    durationSec = await measureVideoDurationFromSource(objectUrl);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }

  if (durationSec < MIN_VIDEO_SECONDS - 0.3) {
    throw new Error(
      `Video is too short (${durationSec.toFixed(1)}s). Please upload a ${MIN_VIDEO_SECONDS}–${MAX_VIDEO_SECONDS} second video.`
    );
  }
  if (durationSec > MAX_VIDEO_SECONDS + 0.4) {
    throw new Error(
      `Video is too long (${durationSec.toFixed(1)}s). Please upload a ${MIN_VIDEO_SECONDS}–${MAX_VIDEO_SECONDS} second video.`
    );
  }
  if (file.size > MAX_VIDEO_BYTES) {
    throw new Error(
      `Video file is too large (${Math.round(file.size / 1024)} KB). Keep direct uploads under ${Math.round(
        MAX_VIDEO_BYTES / 1024
      )} KB, or upload ${MIN_REVIEW_PHOTOS}–${MAX_REVIEW_PHOTOS} product photos instead.`
    );
  }

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read video file.'));
    reader.readAsDataURL(file);
  });

  return { dataUrl, durationSec: Number(durationSec.toFixed(1)) };
}

export function ProductReviewsSection({
  productId,
  productStats,
  localReviews,
  currency = 'INR',
  reviewMediaRewardInr = 10,
  hasOrderedProduct = false,
  hasDeliveredProduct = false,
  onWalletUpdated,
  onSignIn,
  onReviewsChange,
}: ProductReviewsSectionProps) {
  const [reviews, setReviews] = useState<ProductReview[]>(localReviews);
  const [rating, setRating] = useState(5);
  const [authorName, setAuthorName] = useState(auth.currentUser?.displayName || '');
  const [comment, setComment] = useState('');
  const [mediaMode, setMediaMode] = useState<'photos' | 'video'>('photos');
  const [photoUrls, setPhotoUrls] = useState<string[]>([]);
  const [videoUrl, setVideoUrl] = useState('');
  const [videoDurationSec, setVideoDurationSec] = useState<number | undefined>(undefined);
  const [videoUrlDraft, setVideoUrlDraft] = useState('');
  const [checkingMedia, setCheckingMedia] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [lightboxState, setLightboxState] = useState<{
    images: string[];
    index: number;
    title: string;
  } | null>(null);
  const [activeVideoModal, setActiveVideoModal] = useState<{
    url: string;
    authorName: string;
    durationSec?: number;
  } | null>(null);

  useEffect(() => {
    setReviews(localReviews);
  }, [productId, localReviews]);

  useEffect(() => {
    if (!authorName && auth.currentUser?.displayName) {
      setAuthorName(auth.currentUser.displayName);
    }
  }, [authorName]);

  // Live real-time subscription so every public visitor sees new customer photos & videos immediately
  useEffect(() => {
    const unsub = subscribeCloudReviews(productId, (cloud) => {
      const next = [...cloud].sort((a, b) =>
        (b.createdAt || '').localeCompare(a.createdAt || '')
      );
      setReviews(next);
      const avg =
        next.length > 0
          ? next.reduce((acc, r) => acc + r.rating, 0) / next.length
          : 0;
      onReviewsChange(productId, next, Number(avg.toFixed(2)));
    });
    return () => unsub();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [productId]);

  const publicGallery = useMemo(() => {
    const items: Array<
      | { kind: 'photo'; url: string; authorName: string; reviewId: string }
      | { kind: 'video'; url: string; authorName: string; durationSec?: number; reviewId: string }
    > = [];
    for (const rev of reviews) {
      if (rev.mediaType === 'video' && rev.mediaUrl) {
        items.push({
          kind: 'video',
          url: rev.mediaUrl,
          authorName: rev.authorName,
          durationSec: rev.videoDurationSec,
          reviewId: rev.id,
        });
      } else {
        const photos =
          Array.isArray(rev.mediaUrls) && rev.mediaUrls.length > 0
            ? rev.mediaUrls
            : rev.mediaUrl
              ? [rev.mediaUrl]
              : [];
        for (const pUrl of photos) {
          items.push({
            kind: 'photo',
            url: pUrl,
            authorName: rev.authorName,
            reviewId: rev.id,
          });
        }
      }
    }
    return items;
  }, [reviews]);

  const allPublicPhotos = useMemo(
    () => publicGallery.filter((i): i is { kind: 'photo'; url: string; authorName: string; reviewId: string } => i.kind === 'photo').map((i) => i.url),
    [publicGallery]
  );

  const count = reviews.length;
  const avgRating =
    count > 0
      ? Number((reviews.reduce((sum, r) => sum + r.rating, 0) / count).toFixed(1))
      : productStats?.avgRating || 0;

  const rewardInr = Math.max(0, Math.round(Number(reviewMediaRewardInr) || 0));

  const hasValidPhotos = photoUrls.length >= MIN_REVIEW_PHOTOS && photoUrls.length <= MAX_REVIEW_PHOTOS;
  const hasValidVideo = Boolean(
    videoUrl &&
      typeof videoDurationSec === 'number' &&
      videoDurationSec >= MIN_VIDEO_SECONDS - 0.3 &&
      videoDurationSec <= MAX_VIDEO_SECONDS + 0.4
  );
  const hasRequiredMedia =
    mediaMode === 'photos' ? hasValidPhotos : hasValidVideo;

  const handlePhotoUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const selected = Array.from(e.target.files || []);
    e.target.value = '';
    if (selected.length === 0) return;

    const remaining = MAX_REVIEW_PHOTOS - photoUrls.length;
    if (remaining <= 0) {
      setFeedback({
        type: 'err',
        text: `You can upload a maximum of ${MAX_REVIEW_PHOTOS} photos per review.`,
      });
      return;
    }

    const validFiles = selected.filter((f) => f.type.startsWith('image/'));
    if (validFiles.length === 0) {
      setFeedback({ type: 'err', text: 'Please select JPG, PNG, or WebP product photos.' });
      return;
    }

    const toProcess = validFiles.slice(0, remaining);
    setCheckingMedia(true);
    setFeedback(null);
    try {
      const compressed = await Promise.all(toProcess.map((file) => compressReviewImage(file)));
      const next = [...photoUrls, ...compressed].slice(0, MAX_REVIEW_PHOTOS);
      setMediaMode('photos');
      setPhotoUrls(next);
      setVideoUrl('');
      setVideoDurationSec(undefined);
      if (selected.length > remaining) {
        setFeedback({
          type: 'ok',
          text: `Added ${compressed.length} photo(s). Maximum ${MAX_REVIEW_PHOTOS} photos reached.`,
        });
      }
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Photo upload failed.' });
    } finally {
      setCheckingMedia(false);
    }
  };

  const handleVideoUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('video/')) {
      setFeedback({ type: 'err', text: 'Please select a valid MP4, WebM, or MOV video file.' });
      return;
    }
    setCheckingMedia(true);
    setFeedback(null);
    try {
      const result = await readAndValidateReviewVideo(file);
      setMediaMode('video');
      setVideoUrl(result.dataUrl);
      setVideoDurationSec(result.durationSec);
      setPhotoUrls([]);
      setFeedback({
        type: 'ok',
        text: `Video ready (${result.durationSec.toFixed(1)}s — verified 5–15 seconds).`,
      });
    } catch (err) {
      setVideoUrl('');
      setVideoDurationSec(undefined);
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Video upload failed.' });
    } finally {
      setCheckingMedia(false);
    }
  };

  const handleAttachVideoUrl = async () => {
    const trimmed = videoUrlDraft.trim();
    if (!trimmed) return;
    if (!/^https:\/\/.+/i.test(trimmed)) {
      setFeedback({ type: 'err', text: 'Video link must start with https:// (direct MP4/WebM video).' });
      return;
    }
    setCheckingMedia(true);
    setFeedback(null);
    try {
      const duration = await measureVideoDurationFromSource(trimmed);
      if (duration < MIN_VIDEO_SECONDS - 0.3 || duration > MAX_VIDEO_SECONDS + 0.4) {
        setFeedback({
          type: 'err',
          text: `Video link duration is ${duration.toFixed(1)}s. Please provide a ${MIN_VIDEO_SECONDS}–${MAX_VIDEO_SECONDS} second video.`,
        });
        return;
      }
      setMediaMode('video');
      setVideoUrl(trimmed);
      setVideoDurationSec(Number(duration.toFixed(1)));
      setPhotoUrls([]);
      setVideoUrlDraft('');
      setFeedback({
        type: 'ok',
        text: `Video link ready (${duration.toFixed(1)}s — verified 5–15 seconds).`,
      });
    } catch {
      setFeedback({
        type: 'err',
        text: 'Could not verify video duration from this link. Please upload a direct 5–15s MP4/WebM video file or 3–5 photos.',
      });
    } finally {
      setCheckingMedia(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleanName = authorName.trim();
    const cleanComment = comment.trim();
    if (!cleanName || !cleanComment) {
      setFeedback({ type: 'err', text: 'Please enter your name and review comment.' });
      return;
    }
    if (!hasValidPhotos && !hasValidVideo) {
      setFeedback({
        type: 'err',
        text: `Upload ${MIN_REVIEW_PHOTOS}–${MAX_REVIEW_PHOTOS} product photos OR a ${MIN_VIDEO_SECONDS}–${MAX_VIDEO_SECONDS} second product video to submit your rating & review.`,
      });
      return;
    }

    if (!auth.currentUser || !auth.currentUser.emailVerified) {
      setFeedback({
        type: 'err',
        text: 'Please sign in with Google first so your photos/video publish publicly for all customers!',
      });
      if (onSignIn) onSignIn();
      return;
    }

    if (!hasDeliveredProduct) {
      setFeedback({
        type: 'err',
        text: hasOrderedProduct
          ? 'You can upload photos/video and review this product only after your order is delivered.'
          : 'Only customers who ordered and received this product can upload photos/videos and review it.',
      });
      return;
    }

    setSubmitting(true);
    setFeedback(null);

    const currentUser = auth.currentUser;
    const alreadyEarnedLocal = Boolean(
      currentUser && reviews.some((r) => r.userId === currentUser.uid && r.rewardCredited)
    );
    const alreadyClaimedCloud =
      currentUser && hasOrderedProduct && rewardInr > 0 && !alreadyEarnedLocal
        ? await hasClaimedReviewReward(productId)
        : false;
    const eligibleForReward = Boolean(
      currentUser &&
        currentUser.emailVerified &&
        hasOrderedProduct &&
        rewardInr > 0 &&
        !alreadyEarnedLocal &&
        !alreadyClaimedCloud
    );

    const usingVideo = mediaMode === 'video' && hasValidVideo;
    const nowIso = new Date().toISOString();
    const newReview: ProductReview = {
      id: `rev-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      productId,
      authorName: cleanName.slice(0, 80),
      rating: Math.min(5, Math.max(1, rating)),
      comment: cleanComment.slice(0, 1000),
      userId: currentUser.uid,
      mediaUrl: usingVideo ? videoUrl : undefined,
      mediaUrls: usingVideo ? undefined : photoUrls,
      mediaType: usingVideo ? 'video' : 'image',
      videoDurationSec: usingVideo ? videoDurationSec : undefined,
      rewardCredited: eligibleForReward,
      rewardAmountInr: eligibleForReward ? rewardInr : undefined,
      createdAt: nowIso,
    };

    const nextList = [newReview, ...reviews];
    const nextAvg = nextList.reduce((acc, r) => acc + r.rating, 0) / nextList.length;

    const result = await submitCloudReview(
      newReview,
      nextList.length,
      nextAvg,
      productStats?.likeCount || 0,
      eligibleForReward
        ? {
            amountInr: rewardInr,
            email: currentUser.email || '',
            displayName: currentUser.displayName || cleanName,
          }
        : undefined
    );

    if (!result.ok) {
      setFeedback({
        type: 'err',
        text: 'Could not publish review media online. Please try slightly smaller photos or a shorter/smaller clip.',
      });
      setSubmitting(false);
      return;
    }

    const savedReview: ProductReview = {
      ...newReview,
      rewardCredited: Boolean(result.rewardApplied),
      rewardAmountInr: result.rewardApplied ? rewardInr : undefined,
    };
    const finalList = [savedReview, ...reviews];
    setReviews(finalList);
    onReviewsChange(productId, finalList, Number(nextAvg.toFixed(2)));
    setComment('');
    setRating(5);
    setPhotoUrls([]);
    setVideoUrl('');
    setVideoDurationSec(undefined);

    if (result.rewardApplied) {
      if (result.wallet && onWalletUpdated) {
        onWalletUpdated(result.wallet);
      }
      setFeedback({
        type: 'ok',
        text: `Published publicly! ${formatMoney(rewardInr, currency)} reward added to your wallet!`,
      });
    } else {
      setFeedback({
        type: 'ok',
        text: !hasOrderedProduct && rewardInr > 0
          ? `Review photos/video published publicly for everyone! (Earn ${formatMoney(rewardInr, currency)} on ordered products.)`
          : 'Review photos/video published publicly for everyone!',
      });
    }
    setSubmitting(false);
  };

  const handleDelete = async (rev: ProductReview) => {
    const nextList = reviews.filter((r) => r.id !== rev.id);
    const nextAvg =
      nextList.length > 0
        ? nextList.reduce((acc, r) => acc + r.rating, 0) / nextList.length
        : 0;
    setReviews(nextList);
    onReviewsChange(productId, nextList, Number(nextAvg.toFixed(2)));
    await deleteCloudReview(
      productId,
      rev.id,
      nextList.length,
      nextAvg,
      productStats?.likeCount || 0
    );
  };

  const currentUid = auth.currentUser?.uid;
  const admin = isVerifiedAdminEmail(auth.currentUser);
  const photosNeeded = Math.max(0, MIN_REVIEW_PHOTOS - photoUrls.length);

  return (
    <div className="mt-10 border-t border-slate-200 pt-8 sm:mt-12 sm:pt-10 dark:border-white/10">
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
        {/* Summary + Write review form */}
        <div className="lg:col-span-5">
          <h2 className="font-display text-xl font-bold tracking-tight text-[#111827] sm:text-2xl dark:text-white">
            Customer Reviews
          </h2>
          <div className="mt-3 flex items-center gap-3">
            <span className="font-display text-3xl font-extrabold text-[#111827] tabular-nums dark:text-white">
              {count > 0 ? avgRating.toFixed(1) : 'New'}
            </span>
            <div>
              <div className="flex items-center gap-0.5">
                {[1, 2, 3, 4, 5].map((star) => (
                  <Star
                    key={star}
                    className={`h-4 w-4 ${
                      star <= Math.round(avgRating)
                        ? 'fill-amber-400 text-amber-400'
                        : 'text-slate-300 dark:text-neutral-700'
                    }`}
                    aria-hidden="true"
                  />
                ))}
              </div>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-neutral-400">
                {count} {count === 1 ? 'review' : 'reviews'}
              </p>
            </div>
          </div>

          {count > 0 && (
            <div className="mt-4 space-y-1.5">
              {[5, 4, 3, 2, 1].map((star) => {
                const match = reviews.filter((r) => Math.round(r.rating) === star).length;
                const pct = count > 0 ? Math.round((match / count) * 100) : 0;
                return (
                  <div key={star} className="flex items-center gap-2 text-xs">
                    <span className="w-7 font-medium text-slate-600 dark:text-neutral-400">
                      {star}★
                    </span>
                    <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-200 dark:bg-[#222222]">
                      <div
                        className="h-full rounded-full bg-amber-400"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <span className="w-8 text-right font-mono text-[11px] text-slate-500 tabular-nums dark:text-neutral-400">
                      {match}
                    </span>
                  </div>
                );
              })}
            </div>
          )}

          {publicGallery.length > 0 && (
            <div className="mt-5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-neutral-200">
                  Customer Photos &amp; Videos ({publicGallery.length})
                </p>
                <span className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-400">
                  Public
                </span>
              </div>
              <div className="mt-2 flex gap-2 overflow-x-auto pb-1.5">
                {publicGallery.slice(0, 18).map((item, idx) =>
                  item.kind === 'video' ? (
                    <button
                      key={`gal-vid-${item.reviewId}-${idx}`}
                      type="button"
                      onClick={() =>
                        setActiveVideoModal({
                          url: item.url,
                          authorName: item.authorName,
                          durationSec: item.durationSec,
                        })
                      }
                      aria-label={`Watch review video by ${item.authorName}`}
                      className="relative h-16 w-16 shrink-0 cursor-pointer overflow-hidden rounded-xl bg-black ring-1 ring-slate-200 transition-transform hover:scale-105 dark:ring-white/15"
                    >
                      <video
                        src={item.url}
                        muted
                        playsInline
                        preload="metadata"
                        className="h-full w-full object-cover opacity-80"
                      />
                      <span className="absolute inset-0 flex items-center justify-center bg-black/25">
                        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-white/90 text-[#111827] shadow">
                          <Play className="ml-0.5 h-3 w-3 fill-current" />
                        </span>
                      </span>
                      {typeof item.durationSec === 'number' && (
                        <span className="absolute right-1 bottom-1 rounded bg-black/75 px-1 text-[9px] font-bold text-white">
                          {Math.round(item.durationSec)}s
                        </span>
                      )}
                    </button>
                  ) : (
                    <button
                      key={`gal-img-${item.reviewId}-${idx}`}
                      type="button"
                      onClick={() => {
                        const photoIdx = Math.max(0, allPublicPhotos.indexOf(item.url));
                        setLightboxState({
                          images: allPublicPhotos,
                          index: photoIdx,
                          title: `Customer Photos`,
                        });
                      }}
                      aria-label={`View review photo by ${item.authorName}`}
                      className="h-16 w-16 shrink-0 cursor-pointer overflow-hidden rounded-xl ring-1 ring-slate-200 transition-transform hover:scale-105 dark:ring-white/15"
                    >
                      <img
                        src={item.url}
                        alt={`Customer photo by ${item.authorName}`}
                        className="h-full w-full object-cover"
                      />
                    </button>
                  )
                )}
              </div>
            </div>
          )}

          {/* Review Form — unlocked ONLY after customer orders this product and it is delivered */}
          {!hasDeliveredProduct ? (
            <div className="mt-6 rounded-xl bg-white p-5 shadow-sm ring-1 ring-slate-200 dark:bg-[#121212] dark:shadow-none dark:ring-white/12">
              <div className="flex items-start gap-3">
                <div
                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                    hasOrderedProduct
                      ? 'bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300'
                      : 'bg-slate-100 text-slate-600 dark:bg-white/10 dark:text-neutral-300'
                  }`}
                >
                  {hasOrderedProduct ? (
                    <Truck className="h-5 w-5" aria-hidden="true" />
                  ) : (
                    <Lock className="h-5 w-5" aria-hidden="true" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold text-[#111827] dark:text-white">
                    {!auth.currentUser
                      ? 'Verified Buyers Only'
                      : hasOrderedProduct
                        ? 'Waiting for Delivery'
                        : 'Order & Receive to Review'}
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-neutral-300">
                    {!auth.currentUser
                      ? 'Only customers who order this product and receive delivery can upload 3–5 photos or a 5–15s video and submit a review.'
                      : hasOrderedProduct
                        ? 'Your order is placed! Once your order status is marked Delivered, you can upload 3–5 product photos or a 5–15s video and claim your review reward.'
                        : 'You can upload 3–5 product photos or a 5–15s video and post a rating & review only after ordering this product and receiving delivery.'}
                  </p>
                  {rewardInr > 0 && (
                    <p className="mt-2 inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-500/20 dark:text-amber-300">
                      <Gift className="h-3 w-3" aria-hidden="true" />
                      Earn +{formatMoney(rewardInr, currency)} after delivery review
                    </p>
                  )}
                  {!auth.currentUser && onSignIn && (
                    <button
                      type="button"
                      onClick={onSignIn}
                      className="mt-3 inline-flex min-h-[38px] cursor-pointer items-center justify-center rounded-full bg-[#1B9E00] px-4 py-1.5 text-xs font-bold text-white hover:bg-[#158000]"
                    >
                      Sign in with Google
                    </button>
                  )}
                </div>
              </div>
            </div>
          ) : (
          <form
            onSubmit={handleSubmit}
            className="mt-6 rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-200 dark:bg-[#121212] dark:shadow-none dark:ring-white/12"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-bold text-[#111827] dark:text-white">Write a review</p>
              {rewardInr > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-500/20 dark:text-amber-300">
                  <Gift className="h-3 w-3" aria-hidden="true" />
                  +{formatMoney(rewardInr, currency)}
                </span>
              )}
            </div>
            <p className="mt-1.5 rounded-lg bg-sky-50 px-2.5 py-1.5 text-[11px] font-semibold text-[#0369A1] ring-1 ring-sky-200 dark:bg-[#0A161D] dark:text-sky-300 dark:ring-sky-500/30">
              Required: Upload <strong>3–5 product photos</strong> OR a <strong>5–15 second video</strong> to post a rating &amp; review.
            </p>

            <div className="mt-3 flex items-center gap-1">
              {[1, 2, 3, 4, 5].map((star) => (
                <button
                  key={star}
                  type="button"
                  onClick={() => setRating(star)}
                  aria-label={`Rate ${star} stars`}
                  className="cursor-pointer p-0.5 transition-transform hover:scale-110"
                >
                  <Star
                    className={`h-6 w-6 ${
                      star <= rating
                        ? 'fill-amber-400 text-amber-400'
                        : 'text-slate-300 dark:text-neutral-600'
                    }`}
                  />
                </button>
              ))}
              <span className="ml-2 text-xs font-semibold text-slate-600 dark:text-neutral-300">
                {rating}/5
              </span>
            </div>

            <div className="mt-3 space-y-2.5">
              <input
                type="text"
                required
                value={authorName}
                onChange={(e) => setAuthorName(e.target.value)}
                placeholder="Your name"
                maxLength={80}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-[#111827] placeholder:text-slate-400 focus:border-[#0284C7] focus:outline-none dark:border-white/15 dark:bg-[#1A1A1A] dark:text-white dark:placeholder:text-neutral-500"
              />
              <textarea
                required
                rows={3}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder="Share your experience with this product..."
                maxLength={1000}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-[#111827] placeholder:text-slate-400 focus:border-[#0284C7] focus:outline-none dark:border-white/15 dark:bg-[#1A1A1A] dark:text-white dark:placeholder:text-neutral-500"
              />

              {/* Mandatory Photo (3–5) OR Video (5–15s) Selector */}
              <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-3 dark:border-white/15 dark:bg-white/5">
                <div className="grid grid-cols-2 gap-1.5 rounded-lg bg-slate-200/80 p-1 dark:bg-black/40">
                  <button
                    type="button"
                    onClick={() => {
                      setMediaMode('photos');
                      setFeedback(null);
                    }}
                    className={`inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-[11px] font-bold transition-colors ${
                      mediaMode === 'photos'
                        ? 'bg-white text-[#111827] shadow-sm dark:bg-[#1E1E1E] dark:text-white'
                        : 'text-slate-600 hover:text-[#111827] dark:text-neutral-400'
                    }`}
                  >
                    <Camera className="h-3.5 w-3.5 text-[#0284C7]" aria-hidden="true" />
                    <span>3–5 Photos</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMediaMode('video');
                      setFeedback(null);
                    }}
                    className={`inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-[11px] font-bold transition-colors ${
                      mediaMode === 'video'
                        ? 'bg-white text-[#111827] shadow-sm dark:bg-[#1E1E1E] dark:text-white'
                        : 'text-slate-600 hover:text-[#111827] dark:text-neutral-400'
                    }`}
                  >
                    <Video className="h-3.5 w-3.5 text-[#1B9E00]" aria-hidden="true" />
                    <span>5–15s Video</span>
                  </button>
                </div>

                {mediaMode === 'photos' ? (
                  <div className="mt-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="inline-flex min-h-[34px] cursor-pointer items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 text-[11px] font-semibold text-[#111827] ring-1 ring-slate-200 hover:bg-slate-100 dark:bg-[#1E1E1E] dark:text-white dark:ring-white/15">
                        <Camera className="h-3.5 w-3.5 text-[#0284C7]" aria-hidden="true" />
                        <span>{photoUrls.length > 0 ? 'Add More Photos' : 'Select 3–5 Photos'}</span>
                        <input
                          type="file"
                          multiple
                          accept="image/jpeg,image/png,image/webp"
                          onChange={handlePhotoUpload}
                          disabled={checkingMedia || photoUrls.length >= MAX_REVIEW_PHOTOS}
                          className="sr-only"
                        />
                      </label>
                      <span
                        className={`inline-flex items-center gap-1 text-[11px] font-bold ${
                          hasValidPhotos
                            ? 'text-[#15803D] dark:text-emerald-400'
                            : 'text-amber-700 dark:text-amber-300'
                        }`}
                      >
                        {hasValidPhotos && <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />}
                        {photoUrls.length}/{MAX_REVIEW_PHOTOS} photos
                      </span>
                    </div>

                    {photoUrls.length > 0 && (
                      <div className="mt-2.5 grid grid-cols-5 gap-1.5">
                        {photoUrls.map((url, idx) => (
                          <div key={idx} className="relative aspect-square">
                            <img
                              src={url}
                              alt={`Review photo ${idx + 1}`}
                              className="h-full w-full rounded-lg object-cover ring-1 ring-slate-200 dark:ring-white/15"
                            />
                            <button
                              type="button"
                              onClick={() => setPhotoUrls((prev) => prev.filter((_, i) => i !== idx))}
                              aria-label={`Remove photo ${idx + 1}`}
                              className="absolute -top-1.5 -right-1.5 flex h-5 w-5 cursor-pointer items-center justify-center rounded-full bg-red-600 text-white shadow"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}

                    {!hasValidPhotos && (
                      <p className="mt-2 text-[10px] font-medium text-slate-500 dark:text-neutral-400">
                        Add {photosNeeded} more {photosNeeded === 1 ? 'photo' : 'photos'} (minimum {MIN_REVIEW_PHOTOS}, max {MAX_REVIEW_PHOTOS}).
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="mt-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="inline-flex min-h-[34px] cursor-pointer items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 text-[11px] font-semibold text-[#111827] ring-1 ring-slate-200 hover:bg-slate-100 dark:bg-[#1E1E1E] dark:text-white dark:ring-white/15">
                        <Video className="h-3.5 w-3.5 text-[#1B9E00]" aria-hidden="true" />
                        <span>{checkingMedia ? 'Checking duration...' : videoUrl ? 'Replace Video' : 'Upload 5–15s Video'}</span>
                        <input
                          type="file"
                          accept="video/mp4,video/webm,video/quicktime"
                          onChange={handleVideoUpload}
                          disabled={checkingMedia}
                          className="sr-only"
                        />
                      </label>
                      {hasValidVideo && videoDurationSec !== undefined && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#15803D] dark:text-emerald-400">
                          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                          {videoDurationSec.toFixed(1)}s verified
                        </span>
                      )}
                    </div>

                    {!videoUrl && (
                      <div className="mt-2 flex items-center gap-1.5">
                        <input
                          type="url"
                          value={videoUrlDraft}
                          onChange={(e) => setVideoUrlDraft(e.target.value)}
                          placeholder="Or direct https:// 5–15s MP4 link"
                          className="min-w-0 flex-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] text-[#111827] placeholder:text-slate-400 dark:border-white/15 dark:bg-[#121212] dark:text-white"
                        />
                        <button
                          type="button"
                          disabled={checkingMedia}
                          onClick={() => void handleAttachVideoUrl()}
                          className="shrink-0 cursor-pointer rounded-md bg-slate-200 px-2.5 py-1.5 text-[11px] font-semibold text-[#111827] hover:bg-slate-300 disabled:opacity-60 dark:bg-white/15 dark:text-white"
                        >
                          Add
                        </button>
                      </div>
                    )}

                    {videoUrl && (
                      <div className="relative mt-2.5 inline-block">
                        <video
                          src={videoUrl}
                          controls
                          className="max-h-36 rounded-lg ring-1 ring-slate-200 dark:ring-white/15"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            setVideoUrl('');
                            setVideoDurationSec(undefined);
                          }}
                          aria-label="Remove uploaded video"
                          className="absolute -top-2 -right-2 flex h-6 w-6 cursor-pointer items-center justify-center rounded-full bg-red-600 text-white shadow"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}

                    {!hasValidVideo && (
                      <p className="mt-2 text-[10px] font-medium text-slate-500 dark:text-neutral-400">
                        Video must be strictly {MIN_VIDEO_SECONDS}–{MAX_VIDEO_SECONDS} seconds (direct upload under {Math.round(MAX_VIDEO_BYTES / 1024)} KB).
                      </p>
                    )}
                  </div>
                )}
              </div>
            </div>

            {feedback && (
              <p
                role={feedback.type === 'err' ? 'alert' : 'status'}
                className={`mt-2 text-[11px] font-semibold ${
                  feedback.type === 'err'
                    ? 'text-red-600 dark:text-red-400'
                    : 'text-emerald-700 dark:text-emerald-300'
                }`}
              >
                {feedback.text}
              </p>
            )}

            <button
              type="submit"
              disabled={submitting || checkingMedia || !hasRequiredMedia}
              className="mt-3 inline-flex min-h-[40px] w-full cursor-pointer items-center justify-center rounded-full bg-[#1B9E00] px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-[#158000] disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-600 dark:disabled:bg-white/15 dark:disabled:text-neutral-400"
            >
              {submitting
                ? 'Posting...'
                : checkingMedia
                  ? 'Checking media...'
                  : !hasRequiredMedia
                    ? mediaMode === 'photos'
                      ? `Upload ${photosNeeded} More Photo${photosNeeded === 1 ? '' : 's'} (3–5 Required)`
                      : 'Upload a 5–15s Video to Submit'
                    : rewardInr > 0 && hasOrderedProduct
                      ? `Submit & Claim ${formatMoney(rewardInr, currency)}`
                      : 'Submit Review'}
            </button>
          </form>
          )}
        </div>

        {/* Review list */}
        <div className="lg:col-span-7">
          {reviews.length === 0 ? (
            <div className="flex h-full min-h-[180px] flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 p-8 text-center dark:border-white/15">
              <Star className="h-8 w-8 text-slate-300 dark:text-neutral-700" aria-hidden="true" />
              <p className="mt-2 text-sm font-semibold text-[#111827] dark:text-white">
                No reviews yet
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-neutral-400">
                Be the first customer to rate with 3–5 photos or a 5–15s video!
              </p>
            </div>
          ) : (
            <ul className="space-y-3">
              {reviews.map((rev) => {
                const canDelete = admin || !rev.userId || rev.userId === currentUid;
                const displayPhotos =
                  Array.isArray(rev.mediaUrls) && rev.mediaUrls.length > 0
                    ? rev.mediaUrls
                    : rev.mediaType !== 'video' && rev.mediaUrl
                      ? [rev.mediaUrl]
                      : [];
                return (
                  <li
                    key={rev.id}
                    className="rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-200 dark:bg-[#121212] dark:shadow-none dark:ring-white/12"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-sm font-bold text-[#111827] dark:text-white">
                            {rev.authorName}
                          </p>
                          {rev.rewardCredited && (
                            <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300">
                              Verified Media Review
                            </span>
                          )}
                          {rev.mediaType === 'video' && typeof rev.videoDurationSec === 'number' && (
                            <span className="rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-bold text-sky-800 dark:bg-sky-500/20 dark:text-sky-300">
                              Video · {rev.videoDurationSec.toFixed(1)}s
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 flex items-center gap-1.5">
                          <div className="flex items-center gap-0.5">
                            {[1, 2, 3, 4, 5].map((star) => (
                              <Star
                                key={star}
                                className={`h-3.5 w-3.5 ${
                                  star <= rev.rating
                                    ? 'fill-amber-400 text-amber-400'
                                    : 'text-slate-300 dark:text-neutral-700'
                                }`}
                                aria-hidden="true"
                              />
                            ))}
                          </div>
                          <span className="text-[11px] text-slate-400 dark:text-neutral-500">
                            {new Date(rev.createdAt).toLocaleDateString('en-IN', {
                              day: 'numeric',
                              month: 'short',
                              year: 'numeric',
                            })}
                          </span>
                        </div>
                      </div>
                      {canDelete && (
                        <button
                          type="button"
                          onClick={() => handleDelete(rev)}
                          aria-label="Delete review"
                          className="cursor-pointer rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 dark:text-neutral-500 dark:hover:bg-[#3A1115] dark:hover:text-red-300"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                    <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-slate-700 dark:text-neutral-300">
                      {rev.comment}
                    </p>
                    {rev.mediaType === 'video' && rev.mediaUrl ? (
                      <div className="mt-3">
                        <video
                          src={rev.mediaUrl}
                          controls
                          playsInline
                          preload="metadata"
                          className="max-h-56 w-full max-w-sm rounded-xl bg-black ring-1 ring-slate-200 dark:ring-white/15"
                        />
                      </div>
                    ) : displayPhotos.length > 0 ? (
                      <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-5">
                        {displayPhotos.map((url, idx) => (
                          <button
                            key={idx}
                            type="button"
                            onClick={() =>
                              setLightboxState({
                                images: displayPhotos,
                                index: idx,
                                title: `${rev.authorName}'s review photos`,
                              })
                            }
                            aria-label={`Open review photo ${idx + 1} full screen`}
                            className="aspect-square w-full cursor-pointer overflow-hidden rounded-xl ring-1 ring-slate-200 transition-transform hover:scale-[1.03] dark:ring-white/15"
                          >
                            <img
                              src={url}
                              alt={`Customer photo ${idx + 1} by ${rev.authorName}`}
                              className="h-full w-full object-cover"
                            />
                          </button>
                        ))}
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>

      {lightboxState && (
        <PhotoLightbox
          images={lightboxState.images}
          initialIndex={lightboxState.index}
          title={lightboxState.title}
          onClose={() => setLightboxState(null)}
        />
      )}

      {activeVideoModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Customer review video by ${activeVideoModal.authorName}`}
          className="fixed inset-0 z-[70] flex flex-col items-center justify-center bg-black/95 p-4 text-white backdrop-blur-sm"
          onClick={() => setActiveVideoModal(null)}
        >
          <div
            className="w-full max-w-lg overflow-hidden rounded-2xl bg-[#111111] shadow-2xl ring-1 ring-white/15"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-bold text-white">
                  {activeVideoModal.authorName}
                </p>
                <p className="text-[11px] text-neutral-400">
                  Public Customer Video
                  {typeof activeVideoModal.durationSec === 'number'
                    ? ` · ${activeVideoModal.durationSec.toFixed(1)}s`
                    : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveVideoModal(null)}
                aria-label="Close video player"
                className="cursor-pointer rounded-full p-1.5 text-neutral-300 hover:bg-white/10 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <video
              src={activeVideoModal.url}
              controls
              autoPlay
              playsInline
              className="max-h-[70vh] w-full bg-black"
            />
          </div>
        </div>
      )}
    </div>
  );
}
