import { Menu, ShoppingBag, X } from 'lucide-react';
import { useState } from 'react';
import { PWAInstallButton } from './PWAInstallButton';

export type AppView = 'store' | 'product' | 'checkout' | 'orders' | 'admin';

interface HeaderProps {
  storeName: string;
  activeView: AppView;
  cartCount: number;
  orderCount: number;
  onNavigate: (view: AppView, sectionId?: string) => void;
  onOpenBag: () => void;
}

export function Header({
  storeName,
  activeView,
  cartCount,
  orderCount,
  onNavigate,
  onOpenBag,
}: HeaderProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

  const handleLink = (view: AppView, sectionId?: string) => {
    setMobileOpen(false);
    onNavigate(view, sectionId);
  };

  return (
    <header className="sticky top-0 z-40 border-b border-white/10 bg-black/95 text-white backdrop-blur-sm">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-3 sm:gap-8 sm:px-6 lg:px-8">
        {/* Zone 1: Menu (mobile) + Single text brand wordmark */}
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            className="inline-flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-lg text-white transition-colors hover:bg-white/10 md:hidden"
            aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileOpen}
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
          <button
            type="button"
            onClick={() => handleLink('store')}
            className="cursor-pointer truncate whitespace-nowrap font-display text-lg font-extrabold tracking-tight text-white focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#29B6F6] sm:text-xl"
          >
            {storeName}
          </button>
        </div>

        {/* Zone 2: Clean single-line navigation links */}
        <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-neutral-300" aria-label="Primary">
          <button
            type="button"
            onClick={() => handleLink('store', 'collection')}
            className={`cursor-pointer whitespace-nowrap shrink-0 transition-colors hover:text-white hover:underline underline-offset-4 ${
              activeView === 'store' ? 'text-white' : ''
            }`}
          >
            Shop
          </button>
          <button
            type="button"
            onClick={() => handleLink('store', 'guarantees')}
            className="cursor-pointer whitespace-nowrap shrink-0 transition-colors hover:text-white hover:underline underline-offset-4"
          >
            Policies
          </button>
          <button
            type="button"
            onClick={() => handleLink('orders')}
            className={`cursor-pointer whitespace-nowrap shrink-0 transition-colors hover:text-white hover:underline underline-offset-4 ${
              activeView === 'orders' ? 'text-[#29B6F6] underline' : ''
            }`}
          >
            Orders{orderCount > 0 ? ` (${orderCount})` : ''}
          </button>
          <button
            type="button"
            onClick={() => handleLink('store', 'support')}
            className="cursor-pointer whitespace-nowrap shrink-0 transition-colors hover:text-white hover:underline underline-offset-4"
          >
            Support
          </button>
          <button
            type="button"
            onClick={() => handleLink('admin')}
            className={`cursor-pointer whitespace-nowrap shrink-0 transition-colors hover:text-white hover:underline underline-offset-4 ${
              activeView === 'admin' ? 'text-[#29B6F6] underline' : ''
            }`}
          >
            Admin
          </button>
        </nav>

        {/* Zone 3: Install App button + Shopping Bag */}
        <div className="flex shrink-0 items-center gap-2">
          <PWAInstallButton variant="header" storeName={storeName} />
          <button
            type="button"
            onClick={onOpenBag}
            aria-label={`Open shopping bag (${cartCount} items)`}
            className="relative inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 whitespace-nowrap shrink-0 rounded-full border border-white/20 bg-white/10 px-3 py-1.5 text-xs font-bold text-white transition-colors hover:bg-white hover:text-black focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#29B6F6]"
          >
            <ShoppingBag className="h-4 w-4" aria-hidden="true" />
            <span className="tabular-nums">{cartCount}</span>
          </button>
        </div>
      </div>

      {/* Mobile navigation drawer */}
      {mobileOpen && (
        <nav className="border-t border-white/10 bg-[#0D0D0D] px-4 py-3 md:hidden" aria-label="Mobile">
          <div className="flex flex-col gap-1 text-sm font-medium text-neutral-100">
            <button
              type="button"
              onClick={() => handleLink('store', 'collection')}
              className="flex min-h-[44px] w-full cursor-pointer items-center rounded-lg px-3 text-left hover:bg-white/10"
            >
              Shop
            </button>
            <button
              type="button"
              onClick={() => handleLink('store', 'guarantees')}
              className="flex min-h-[44px] w-full cursor-pointer items-center rounded-lg px-3 text-left hover:bg-white/10"
            >
              Policies
            </button>
            <button
              type="button"
              onClick={() => handleLink('orders')}
              className="flex min-h-[44px] w-full cursor-pointer items-center rounded-lg px-3 text-left hover:bg-white/10"
            >
              Orders{orderCount > 0 ? ` (${orderCount})` : ''}
            </button>
            <button
              type="button"
              onClick={() => handleLink('store', 'support')}
              className="flex min-h-[44px] w-full cursor-pointer items-center rounded-lg px-3 text-left hover:bg-white/10"
            >
              Support
            </button>
            <button
              type="button"
              onClick={() => handleLink('admin')}
              className="flex min-h-[44px] w-full cursor-pointer items-center rounded-lg px-3 text-left hover:bg-white/10"
            >
              Admin
            </button>
          </div>
        </nav>
      )}
    </header>
  );
}
