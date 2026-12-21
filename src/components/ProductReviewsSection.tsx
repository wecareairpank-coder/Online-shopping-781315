import { FormEvent, useEffect, useState } from 'react';
import { Star, Trash2 } from 'lucide-react';
import { auth, isVerifiedAdminEmail } from '../lib/firebase';
import { deleteCloudReview, fetchCloudReviews, submitCloudReview } from '../lib/firestoreStore';
import type { ProductReview, ProductStats } from '../types';

interface ProductReviewsSectionProps {
  productId: string;
  productStats?: ProductStats;
  localReviews: ProductReview[];
  onReviewsChange: (productId: string, reviews: ProductReview[], avgRating: number) => void;
}

export function ProductReviewsSection({
  productId,
  productStats,
  localReviews,
  onReviewsChange,
}: ProductReviewsSectionProps) {
  const [reviews, setReviews] = useState<ProductReview[]>(localReviews);
  const [rating, setRating] = useState(5);
  const [authorName, setAuthorName] = useState(auth.currentUser?.displayName || '');
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    setReviews(localReviews);
  }, [productId, localReviews]);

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

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleanName = authorName.trim();
    const cleanComment = comment.trim();
    if (!cleanName || !cleanComment) {
      setFeedback('Please enter your name and review comment.');
      return;
    }
    setSubmitting(true);
    setFeedback(null);
    const nowIso = new Date().toISOString();
    const newReview: ProductReview = {
      id: `rev-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      productId,
      authorName: cleanName.slice(0, 80),
      rating: Math.min(5, Math.max(1, rating)),
      comment: cleanComment.slice(0, 1000),
      userId: auth.currentUser?.uid,
      createdAt: nowIso,
    };
    const nextList = [newReview, ...reviews];
    const nextAvg = nextList.reduce((acc, r) => acc + r.rating, 0) / nextList.length;
    setReviews(nextList);
    onReviewsChange(productId, nextList, Number(nextAvg.toFixed(2)));
    setComment('');
    setRating(5);

    const synced = await submitCloudReview(
      newReview,
      nextList.length,
      nextAvg,
      productStats?.likeCount || 0
    );
    setFeedback(
      synced
        ? 'Review posted and saved online!'
        : 'Review posted! Sign in with Google anytime to sync reviews across devices.'
    );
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
            <p className="text-sm font-bold text-[#111827] dark:text-white">Write a review</p>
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
            </div>

            {feedback && (
              <p className="mt-2 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                {feedback}
              </p>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="mt-3 inline-flex min-h-[38px] w-full cursor-pointer items-center justify-center rounded-full bg-[#1B9E00] px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-[#158000] disabled:opacity-60"
            >
              {submitting ? 'Posting...' : 'Submit Review'}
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
                        <p className="text-sm font-bold text-[#111827] dark:text-white">
                          {rev.authorName}
                        </p>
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
