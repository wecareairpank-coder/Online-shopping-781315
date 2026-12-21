import { TouchEvent, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

interface PhotoLightboxProps {
  images: string[];
  initialIndex?: number;
  title: string;
  onClose: () => void;
}

export function PhotoLightbox({
  images,
  initialIndex = 0,
  title,
  onClose,
}: PhotoLightboxProps) {
  const [index, setIndex] = useState(
    initialIndex >= 0 && initialIndex < images.length ? initialIndex : 0
  );
  const touchStartX = useRef<number | null>(null);
  const closedByPopRef = useRef(false);
  const pushedHistoryRef = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    setIndex(initialIndex >= 0 && initialIndex < images.length ? initialIndex : 0);
  }, [initialIndex, images.length]);

  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    // Push a history entry so the mobile hardware/browser Back button closes the photo viewer
    if (!pushedHistoryRef.current) {
      window.history.pushState({ ...(window.history.state || {}), lightbox: true }, '');
      pushedHistoryRef.current = true;
    }

    const handlePopState = () => {
      closedByPopRef.current = true;
      onCloseRef.current();
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onCloseRef.current();
      } else if (e.key === 'ArrowLeft' && images.length > 1) {
        setIndex((i) => (i - 1 + images.length) % images.length);
      } else if (e.key === 'ArrowRight' && images.length > 1) {
        setIndex((i) => (i + 1) % images.length);
      }
    };

    window.addEventListener('popstate', handlePopState);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('popstate', handlePopState);
      window.removeEventListener('keydown', onKeyDown, true);
      if (pushedHistoryRef.current && !closedByPopRef.current && window.history.state?.lightbox) {
        window.history.back();
      }
    };
  }, [images.length]);

  if (images.length === 0) return null;

  const safeIdx = index < images.length ? index : 0;
  const activeSrc = images[safeIdx];

  const goPrev = () => setIndex((i) => (i - 1 + images.length) % images.length);
  const goNext = () => setIndex((i) => (i + 1) % images.length);

  const handleTouchStart = (e: TouchEvent<HTMLDivElement>) => {
    touchStartX.current = e.touches[0]?.clientX ?? null;
  };

  const handleTouchEnd = (e: TouchEvent<HTMLDivElement>) => {
    if (touchStartX.current === null || images.length <= 1) return;
    const endX = e.changedTouches[0]?.clientX ?? touchStartX.current;
    const delta = endX - touchStartX.current;
    touchStartX.current = null;
    if (delta > 45) goPrev();
    else if (delta < -45) goNext();
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex flex-col bg-black/95 text-white backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={`${title} photo viewer`}
      onClick={onClose}
    >
      {/* Clean top info bar (closed via mobile Back button or tapping dark backdrop) */}
      <div
        className="flex items-center justify-between gap-4 px-4 py-3.5 sm:px-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-white">{title}</p>
          <p className="text-xs text-slate-300 tabular-nums">
            Photo {safeIdx + 1} of {images.length}
          </p>
        </div>
      </div>

      {/* Main full-screen photo with swipe support */}
      <div
        className="relative flex flex-1 items-center justify-center overflow-hidden px-4 py-2 sm:px-14"
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        onClick={onClose}
      >
        <img
          src={activeSrc}
          alt={`${title} full photo ${safeIdx + 1}`}
          referrerPolicy="no-referrer"
          decoding="async"
          fetchPriority="high"
          onClick={(e) => e.stopPropagation()}
          className="max-h-full max-w-full select-none object-contain"
        />

        {images.length > 1 && (
          <>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                goPrev();
              }}
              aria-label="Previous photo"
              className="absolute left-3 top-1/2 flex h-11 w-11 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full bg-white/15 text-white backdrop-blur transition-colors hover:bg-white/30"
            >
              <ChevronLeft className="h-6 w-6" />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                goNext();
              }}
              aria-label="Next photo"
              className="absolute right-3 top-1/2 flex h-11 w-11 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full bg-white/15 text-white backdrop-blur transition-colors hover:bg-white/30"
            >
              <ChevronRight className="h-6 w-6" />
            </button>
          </>
        )}
      </div>

      {/* Bottom thumbnail strip */}
      {images.length > 1 && (
        <div
          className="flex items-center justify-center gap-2 overflow-x-auto px-4 py-4"
          onClick={(e) => e.stopPropagation()}
        >
          {images.map((src, idx) => {
            const active = idx === safeIdx;
            return (
              <button
                key={`${src}-${idx}`}
                type="button"
                onClick={() => setIndex(idx)}
                aria-label={`View photo ${idx + 1}`}
                className={`h-14 w-16 shrink-0 cursor-pointer overflow-hidden rounded-lg transition-all ${
                  active
                    ? 'scale-105 ring-2 ring-[#EA8C1E] opacity-100'
                    : 'opacity-55 hover:opacity-90'
                }`}
              >
                <img
                  src={src}
                  alt={`${title} thumbnail ${idx + 1}`}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                />
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
