import { useState } from 'react';
import { Download, MoreVertical, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'header' | 'banner';
  storeName?: string;
}

export function PWAInstallButton({
  variant = 'header',
  storeName = 'Saidul Store',
}: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      await install();
      return;
    }
    setShowGuide(true);
  };

  return (
    <>
      {variant === 'header' ? (
        <button
          type="button"
          onClick={handleClick}
          title="Install app on your phone home screen"
          className="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 whitespace-nowrap shrink-0 rounded-full border border-[#29B6F6]/45 bg-[#29B6F6]/15 px-3 py-1.5 text-[11px] font-bold text-[#7DD3FC] transition-colors hover:bg-[#29B6F6] hover:text-black focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#29B6F6]"
        >
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="hidden sm:inline">Install App</span>
          <span className="sm:hidden">App</span>
        </button>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#121212] px-4 py-3 ring-1 ring-white/15">
          <div className="flex min-w-0 items-center gap-3">
            <img
              src="./pwa-192x192.png"
              alt={`${storeName} app icon`}
              className="h-10 w-10 shrink-0 rounded-lg object-cover ring-1 ring-white/15"
            />
            <div className="min-w-0">
              <p className="truncate text-xs font-bold text-white sm:text-sm">
                Get the {storeName} App
              </p>
              <p className="text-[11px] text-[#29B6F6]">
                Add to home screen for fast app experience
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClick}
            className="inline-flex min-h-[38px] shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full bg-[#1B9E00] px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-[#158000]"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{isInstallable ? 'Install Now' : 'Add to Home'}</span>
          </button>
        </div>
      )}

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label={`Install ${storeName} app`}
          onClick={() => setShowGuide(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl bg-[#141414] p-6 text-white shadow-2xl ring-1 ring-white/15"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <img
                  src="./pwa-192x192.png"
                  alt={`${storeName} icon`}
                  className="h-12 w-12 rounded-xl ring-1 ring-white/15"
                />
                <div>
                  <h3 className="font-display text-base font-bold text-white">
                    Install {storeName}
                  </h3>
                  <p className="text-xs text-[#29B6F6]">Fast home screen app</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="cursor-pointer rounded-lg p-1.5 text-neutral-400 hover:bg-white/10 hover:text-white"
                aria-label="Close install instructions"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {isIOS ? (
              <ol className="mt-4 space-y-2.5 text-xs leading-relaxed text-neutral-200">
                <li className="flex items-start gap-2.5">
                  <Share className="mt-0.5 h-4 w-4 shrink-0 text-[#29B6F6]" aria-hidden="true" />
                  <span>
                    1. Tap the <strong>Share</strong> button in Safari at the bottom of your screen.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <Smartphone className="mt-0.5 h-4 w-4 shrink-0 text-[#29B6F6]" aria-hidden="true" />
                  <span>
                    2. Scroll down and tap <strong>Add to Home Screen</strong>, then tap <strong>Add</strong>.
                  </span>
                </li>
              </ol>
            ) : (
              <ol className="mt-4 space-y-2.5 text-xs leading-relaxed text-neutral-200">
                <li className="flex items-start gap-2.5">
                  <MoreVertical className="mt-0.5 h-4 w-4 shrink-0 text-[#29B6F6]" aria-hidden="true" />
                  <span>
                    1. In Chrome, tap the <strong>3-dot menu (⋮)</strong> at the top-right corner.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <Smartphone className="mt-0.5 h-4 w-4 shrink-0 text-[#29B6F6]" aria-hidden="true" />
                  <span>
                    2. Tap <strong>Add to Home screen</strong> or <strong>Install app</strong>.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <Download className="mt-0.5 h-4 w-4 shrink-0 text-[#22C55E]" aria-hidden="true" />
                  <span>
                    3. Tap <strong>Install</strong> — the {storeName} app icon will appear on your phone home screen like an app.
                  </span>
                </li>
              </ol>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="mt-5 min-h-[42px] w-full cursor-pointer rounded-full bg-[#1B9E00] px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-[#158000]"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
}
