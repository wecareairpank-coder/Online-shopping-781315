import { useEffect, useState } from 'react';
import { Bell, ChevronDown, Sparkles, X } from 'lucide-react';
import type { StoreNotification } from '../types';

interface UpdateMiniBannerProps {
  notification: StoreNotification | null;
  pageKey: string;
  onViewProduct?: (productId: string) => void;
  onDismiss: () => void;
}

/**
 * Floating update banner that opens briefly when each page loads or when an admin
 * sends an update, then automatically minimizes into a compact corner pill so browsing stays clear.
 */
export function UpdateMiniBanner({
  notification,
  pageKey,
  onViewProduct,
  onDismiss,
}: UpdateMiniBannerProps) {
  const [minimized, setMinimized] = useState(false);

  useEffect(() => {
    if (!notification) return;
    setMinimized(false);
    const timer = window.setTimeout(() => {
      setMinimized(true);
    }, 4200);
    return () => window.clearTimeout(timer);
  }, [notification?.id, pageKey]);

  if (!notification) return null;

  if (minimized) {
    return (
      <button
        type="button"
        onClick={() => setMinimized(false)}
        aria-label="Open latest store update"
        className="fixed bottom-4 left-4 z-40 inline-flex cursor-pointer items-center gap-2 rounded-full bg-[#111827] px-3.5 py-2 text-xs font-bold text-white shadow-xl ring-1 ring-white/20 transition-transform hover:scale-105 print:hidden dark:bg-[#1B9E00]"
      >
        <span className="relative flex h-2.5 w-2.5">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-yellow-300 opacity-75" />
          <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-yellow-300" />
        </span>
        <Bell className="h-3.5 w-3.5" aria-hidden="true" />
        <span>New Update</span>
      </button>
    );
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed right-4 bottom-4 left-4 z-40 mx-auto max-w-sm rounded-2xl bg-white p-3.5 shadow-2xl ring-2 ring-[#1B9E00]/60 transition-all print:hidden sm:right-auto sm:left-4 dark:bg-[#121A14] dark:ring-emerald-500/50"
    >
      <div className="flex items-start gap-3">
        {notification.imageUrl ? (
          <img
            src={notification.imageUrl}
            alt={notification.title}
            className="h-11 w-11 shrink-0 rounded-xl object-cover ring-1 ring-slate-200 dark:ring-white/10"
          />
        ) : (
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300">
            <Sparkles className="h-5 w-5" aria-hidden="true" />
          </div>
        )}
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#1B9E00] dark:text-emerald-400">
              Latest Update
            </span>
            <div className="flex items-center gap-0.5">
              <button
                type="button"
                onClick={() => setMinimized(true)}
                aria-label="Minimize update"
                title="Minimize"
                className="cursor-pointer rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-[#111827] dark:hover:bg-white/10 dark:hover:text-white"
              >
                <ChevronDown className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={onDismiss}
                aria-label="Close update"
                title="Dismiss"
                className="cursor-pointer rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-[#111827] dark:hover:bg-white/10 dark:hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
          <p className="mt-0.5 truncate text-xs font-bold text-[#111827] dark:text-white">
            {notification.title}
          </p>
          <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-slate-600 dark:text-neutral-300">
            {notification.message}
          </p>
          {notification.targetProductId && onViewProduct && (
            <button
              type="button"
              onClick={() => {
                onViewProduct(notification.targetProductId!);
                setMinimized(true);
              }}
              className="mt-2 inline-flex cursor-pointer items-center rounded-full bg-[#1B9E00] px-3 py-1 text-[11px] font-bold text-white hover:bg-[#158000]"
            >
              View Product
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
