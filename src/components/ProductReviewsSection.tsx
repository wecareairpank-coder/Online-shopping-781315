import { ChangeEvent, FormEvent, useEffect, useState } from 'react';
import { Camera, Gift, Star, Trash2, Video, X } from 'lucide-react';
import { formatMoney } from '../catalog/pricing';
import { auth, isVerifiedAdminEmail } from '../lib/firebase';
import {
  creditWallet,
  deleteCloudReview,
  fetchCloudReviews,
  submitCloudReview,
} from '../lib/firestoreStore';
import type { CurrencyCode, ProductReview, ProductStats, WalletRecord } from '../types';

interface ProductReviewsSectionProps {
  productId: string;
  productStats?: ProductStats;
  localReviews: ProductReview[];
  currency?: CurrencyCode;
  reviewMediaRewardInr?: number;
  hasOrderedProduct?: boolean;
  onWalletUpdated?: (wallet: WalletRecord) => void;
  onReviewsChange: (productId: string, reviews: ProductReview[], avgRating: number) => void;
}

function compressReviewImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const img = new Image();
      img.onload = () => {
        const maxWidth = 960;
        const scale = Math.min(1, maxWidth / Math.max(1, img.width));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(dataUrl.slice(0, 380_000));
          return;
        }
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        let out = canvas.toDataURL('image/jpeg', 0.78);
        if (out.length > 360_000) {
          out = canvas.toDataURL('image/jpeg', 0.6);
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

function readSmallVideoAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (file.size > 450 * 1024) {
      reject(new Error('Video must be under 450 KB for direct upload, or paste a short https:// video link.'));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read video file.'));
    reader.readAsDataURL(file);
  });
}

export function ProductReviewsSection({
  productId,
  productStats,
  localReviews,
  currency = 'INR',
  reviewMediaRewardInr = 10,
  hasOrderedProduct = false,
  onWalletUpdated,
  onReviewsChange,
}: ProductReviewsSectionProps) {
  const [reviews, setReviews] = useState<ProductReview[]>(localReviews);
  const [rating, setRating] = useState(5);
  const [authorName, setAuthorName] = useState(auth.currentUser?.displayName || '');
  const [comment, setComment] = useState('');
  const [mediaUrl, setMediaUrl] = useState('');
  const [mediaType, setMediaType] = useState<'image' | 'video' | undefined>(undefined);
  const [mediaUrlDraft, setMediaUrlDraft] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    setReviews(localReviews);
  }, [productId, localReviews]);

  useEffect(() => {
    if (!authorName && auth.currentUser?.displayName) {
      setAuthorName(auth.currentUser.displayName);
    }
  }, [authorName]);

  useEffect(() => {
    let active = true;
    fetchCloudReviews(productId).then((cloud) => {
      if (!active || cloud.length === 0) return;
      const merged = new Map<string, ProductReview>();
      for (const r of cloud) merged.set(r.id, r);
      for (const r of localReviews) {
        if (!merged.has(r.id)) merged.set(r.id, r);
      }
      const next = Array.from(merged.values()).sort((a, b) =>
        (b.createdAt || '').localeCompare(a.createdAt || '')
      );
      setReviews(next);
      const avg = next.reduce((acc, r) => acc + r.rating, 0) / Math.max(1, next.length);
      onReviewsChange(productId, next, Number(avg.toFixed(2)));
    });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [productId]);

  const count = reviews.length;
  const avgRating =
    count > 0
      ? Number((reviews.reduce((sum, r) => sum + r.rating, 0) / count).toFixed(1))
      : productStats?.avgRating || 0;

  const rewardInr = Math.max(0, Math.round(Number(reviewMediaRewardInr) || 0));

  const handlePhotoUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setFeedback({ type: 'err', text: 'Please select a JPG, PNG, or WebP photo.' });
      return;
    }
    try {
      const compressed = await compressReviewImage(file);
      setMediaUrl(compressed);
      setMediaType('image');
      setFeedback(null);
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Photo upload failed.' });
    }
  };

  const handleVideoUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('video/')) {
      setFeedback({ type: 'err', text: 'Please select a valid video file.' });
      return;
    }
    try {
      const dataUrl = await readSmallVideoAsDataUrl(file);
      setMediaUrl(dataUrl);
      setMediaType('video');
      setFeedback(null);
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Video upload failed.' });
    }
  };

  const handleAttachVideoUrl = () => {
    const trimmed = mediaUrlDraft.trim();
    if (!trimmed) return;
    if (!/^https:\/\/.+/i.test(trimmed)) {
      setFeedback({ type: 'err', text: 'Video link must start with https://.' });
      return;
    }
    setMediaUrl(trimmed);
    setMediaType('video');
    setMediaUrlDraft('');
    setFeedback(null);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleanName = authorName.trim();
    const cleanComment = comment.trim();
    if (!cleanName || !cleanComment) {
      setFeedback({ type: 'err', text: 'Please enter your name and review comment.' });
      return;
    }
    setSubmitting(true);
    setFeedback(null);

    const currentUser = auth.currentUser;
    const alreadyEarnedForProduct = Boolean(
      currentUser && reviews.some((r) => r.userId === currentUser.uid && r.rewardCredited)
    );
    const eligibleForReward = Boolean(
      currentUser &&
        currentUser.emailVerified &&
        hasOrderedProduct &&
        mediaUrl &&
        rewardInr > 0 &&
        !alreadyEarnedForProduct
    );

    const nowIso = new Date().toISOString();
    const newReview: ProductReview = {
      id: `rev-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      productId,
      authorName: cleanName.slice(0, 80),
      rating: Math.min(5, Math.max(1, rating)),
      comment: cleanComment.slice(0, 1000),
      userId: currentUser?.uid,
      mediaUrl: mediaUrl || undefined,
      mediaType: mediaUrl ? mediaType : undefined,
      rewardCredited: eligibleForReward,
      rewardAmountInr: eligibleForReward ? rewardInr : undefined,
      createdAt: nowIso,
    };

    const nextList = [newReview, ...reviews];
    const nextAvg = nextList.reduce((acc, r) => acc + r.rating, 0) / nextList.length;
    setReviews(nextList);
    onReviewsChange(productId, nextList, Number(nextAvg.toFixed(2)));
    setComment('');
    setRating(5);
    setMediaUrl('');
    setMediaType(undefined);

    const synced = await submitCloudReview(
      newReview,
      nextList.length,
      nextAvg,
      productStats?.likeCount || 0
    );

    if (eligibleForReward && currentUser && synced) {
      const updatedWallet = await creditWallet(currentUser.uid, rewardInr, {
        email: currentUser.email || '',
        displayName: currentUser.displayName || cleanName,
      });
      if (updatedWallet && onWalletUpdated) {
        onWalletUpdated(updatedWallet);
      }
      setFeedback({
        type: 'ok',
        text: `Review posted! ${formatMoney(rewardInr, currency)} reward added to your wallet!`,
      });
    } else if (synced) {
      setFeedback({
        type: 'ok',
        text:
          mediaUrl && !hasOrderedProduct
            ? `Review with media posted! (Earn ${formatMoney(rewardInr, currency)} on products you ordered.)`
            : !mediaUrl && hasOrderedProduct && rewardInr > 0 && !alreadyEarnedForProduct
              ? `Review posted! Attach a photo/video next time to earn ${formatMoney(rewardInr, currency)}.`
              : 'Review posted and saved online!',
      });
    } else {
      setFeedback({
        type: 'ok',
        text: 'Review posted! Sign in with Google to sync & earn rewards.',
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

          {/* Review Form */}
          <form
            onSubmit={handleSubmit}
            className="mt-6 rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-200 dark:bg-[#121212] dark:shadow-none dark:ring-white/12"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-bold text-[#111827] dark:text-white">Write a review</p>
              {rewardInr > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-500/20 dark:text-amber-300">
                  <Gift className="h-3 w-3" aria-hidden="true" />
                  Photo/Video = +{formatMoney(rewardInr, currency)}
                </span>
              )}
            </div>
            {rewardInr > 0 && (
              <p className="mt-1 text-[11px] text-slate-500 dark:text-neutral-400">
                Order this product, rate it &amp; upload a photo or video to earn {formatMoney(rewardInr, currency)} in your wallet!
              </p>
            )}

            <div className="mt-2.5 flex items-center gap-1">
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

              {/* Photo / Video Upload for Earn Reward */}
              <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-2.5 dark:border-white/15 dark:bg-white/5">
                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex min-h-[34px] cursor-pointer items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 text-[11px] font-semibold text-[#111827] ring-1 ring-slate-200 hover:bg-slate-100 dark:bg-[#1E1E1E] dark:text-white dark:ring-white/15">
                    <Camera className="h-3.5 w-3.5 text-[#0284C7]" aria-hidden="true" />
                    <span>Upload Photo</span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={handlePhotoUpload}
                      className="sr-only"
                    />
                  </label>
                  <label className="inline-flex min-h-[34px] cursor-pointer items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 text-[11px] font-semibold text-[#111827] ring-1 ring-slate-200 hover:bg-slate-100 dark:bg-[#1E1E1E] dark:text-white dark:ring-white/15">
                    <Video className="h-3.5 w-3.5 text-[#1B9E00]" aria-hidden="true" />
                    <span>Upload Video</span>
                    <input
                      type="file"
                      accept="video/mp4,video/webm,video/quicktime"
                      onChange={handleVideoUpload}
                      className="sr-only"
                    />
                  </label>
                </div>

                {!mediaUrl && (
                  <div className="mt-2 flex items-center gap-1.5">
                    <input
                      type="url"
                      value={mediaUrlDraft}
                      onChange={(e) => setMediaUrlDraft(e.target.value)}
                      placeholder="Or paste https:// video link"
                      className="min-w-0 flex-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] text-[#111827] placeholder:text-slate-400 dark:border-white/15 dark:bg-[#121212] dark:text-white"
                    />
                    <button
                      type="button"
                      onClick={handleAttachVideoUrl}
                      className="shrink-0 cursor-pointer rounded-md bg-slate-200 px-2.5 py-1.5 text-[11px] font-semibold text-[#111827] hover:bg-slate-300 dark:bg-white/15 dark:text-white"
                    >
                      Add
                    </button>
                  </div>
                )}

                {mediaUrl && (
                  <div className="relative mt-2 inline-block">
                    {mediaType === 'video' ? (
                      <video
                        src={mediaUrl}
                        controls
                        className="max-h-32 rounded-lg ring-1 ring-slate-200 dark:ring-white/15"
                      />
                    ) : (
                      <img
                        src={mediaUrl}
                        alt="Review upload preview"
                        className="max-h-28 rounded-lg object-cover ring-1 ring-slate-200 dark:ring-white/15"
                      />
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setMediaUrl('');
                        setMediaType(undefined);
                      }}
                      aria-label="Remove uploaded media"
                      className="absolute -top-2 -right-2 flex h-6 w-6 cursor-pointer items-center justify-center rounded-full bg-red-600 text-white shadow"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}
              </div>
            </div>

            {feedback && (
              <p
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
              disabled={submitting}
              className="mt-3 inline-flex min-h-[38px] w-full cursor-pointer items-center justify-center rounded-full bg-[#1B9E00] px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-[#158000] disabled:opacity-60"
            >
              {submitting ? 'Posting...' : mediaUrl && rewardInr > 0 && hasOrderedProduct ? `Submit & Claim ${formatMoney(rewardInr, currency)}` : 'Submit Review'}
            </button>
          </form>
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
                Be the first customer to rate and review this product!
              </p>
            </div>
          ) : (
            <ul className="space-y-3">
              {reviews.map((rev) => {
                const canDelete = admin || !rev.userId || rev.userId === currentUid;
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
                    {rev.mediaUrl && (
                      <div className="mt-3">
                        {rev.mediaType === 'video' ? (
                          <video
                            src={rev.mediaUrl}
                            controls
                            className="max-h-56 rounded-xl ring-1 ring-slate-200 dark:ring-white/15"
                          />
                        ) : (
                          <img
                            src={rev.mediaUrl}
                            alt={`Customer photo by ${rev.authorName}`}
                            className="max-h-56 rounded-xl object-cover ring-1 ring-slate-200 dark:ring-white/15"
                          />
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
