import { useEffect, useState } from 'react';
import { Loader2, RefreshCw, WifiOff } from 'lucide-react';

export function OfflineIndicator() {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  if (isOnline) return null;

  const handleRetry = () => {
    setChecking(true);
    window.setTimeout(() => {
      setIsOnline(typeof navigator !== 'undefined' ? navigator.onLine : true);
      setChecking(false);
    }, 600);
  };

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-live="assertive"
      className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-white px-6 text-center text-[#111827] dark:bg-black dark:text-white"
    >
      <div className="flex h-16 w-16 items-center justify-center rounded-full bg-red-50 text-red-600 ring-1 ring-red-200 dark:bg-[#260B0D] dark:text-red-400 dark:ring-red-500/35">
        <WifiOff className="h-8 w-8" aria-hidden="true" />
      </div>
      <h2 className="mt-5 font-display text-2xl font-bold">No Internet Connection</h2>
      <div className="mt-2.5 flex items-center gap-2 text-sm text-slate-600 dark:text-neutral-300">
        <Loader2 className="h-4 w-4 animate-spin text-[#0284C7] dark:text-[#29B6F6]" aria-hidden="true" />
        <span>Loading network... Please turn on your internet to continue.</span>
      </div>
      <button
        type="button"
        onClick={handleRetry}
        disabled={checking}
        className="mt-6 inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-full bg-[#1B9E00] px-6 py-2.5 text-sm font-bold text-white transition-colors hover:bg-[#158000] disabled:opacity-60"
      >
        <RefreshCw className={`h-4 w-4 ${checking ? 'animate-spin' : ''}`} aria-hidden="true" />
        <span>{checking ? 'Checking...' : 'Retry Network'}</span>
      </button>
    </div>
  );
}
