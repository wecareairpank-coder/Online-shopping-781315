import { Heart, Menu, Moon, ShoppingBag, Sun, X } from 'lucide-react';
import { useState } from 'react';

export type AppView = 'store' | 'product' | 'checkout' | 'orders' | 'admin';

interface HeaderProps {
  storeName: string;
  activeView: AppView;
  cartCount: number;
  wishlistCount: number;
  orderCount: number;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onNavigate: (view: AppView, sectionId?: string) => void;
  onOpenBag: () => void;
  onOpenWishlist: () => void;
}

export function Header({
  storeName,
  activeView,
  cartCount,
  wishlistCount,
  orderCount,
  theme,
  onToggleTheme,
  onNavigate,
  onOpenBag,
  onOpenWishlist,
}: HeaderProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

  const handleLink = (view: AppView, sectionId?: string) => {
    setMobileOpen(false);
    onNavigate(view, sectionId);
  };

  const isDark = theme === 'dark';

  return (
    <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/95 text-[#111827] backdrop-blur-sm transition-colors print:hidden dark:border-white/10 dark:bg-black/95 dark:text-white">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-2 px-3 sm:gap-6 sm:px-6 lg:px-8">
        {/* Zone 1: Menu (mobile) + Store Name + Light/Dark Mode Toggle right next to store name */}
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            className="inline-flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-lg text-[#111827] transition-colors hover:bg-slate-100 md:hidden dark:text-white dark:hover:bg-white/10"
            aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileOpen}
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
          <button
            type="button"
            onClick={() => handleLink('store')}
            className="cursor-pointer truncate whitespace-nowrap font-display text-lg font-extrabold tracking-tight text-[#111827] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#0284C7] sm:text-xl dark:text-white dark:focus-visible:outline-[#29B6F6]"
          >
            {storeName}
          </button>
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            title={isDark ? 'Light Mode' : 'Dark Mode'}
            className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full border border-slate-200 bg-slate-100 text-slate-700 transition-colors hover:bg-slate-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0284C7] dark:border-white/20 dark:bg-white/10 dark:text-amber-300 dark:hover:bg-white/20 dark:focus-visible:outline-[#29B6F6]"
          >
            {isDark ? (
              <Sun className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Moon className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>

        {/* Zone 2: Clean single-line navigation links */}
        <nav
          className="hidden items-center gap-7 text-sm font-medium text-slate-600 md:flex dark:text-neutral-300"
          aria-label="Primary"
        >
          <button
            type="button"
            onClick={() => handleLink('store', 'collection')}
            className={`shrink-0 cursor-pointer whitespace-nowrap underline-offset-4 transition-colors hover:text-[#111827] hover:underline dark:hover:text-white ${
              activeView === 'store' ? 'font-semibold text-[#111827] dark:text-white' : ''
            }`}
          >
            Shop
          </button>
          <button
            type="button"
            onClick={() => handleLink('store', 'guarantees')}
            className="shrink-0 cursor-pointer whitespace-nowrap underline-offset-4 transition-colors hover:text-[#111827] hover:underline dark:hover:text-white"
          >
            Policies
          </button>
          <button
            type="button"
            onClick={() => handleLink('orders')}
            className={`shrink-0 cursor-pointer whitespace-nowrap underline-offset-4 transition-colors hover:text-[#111827] hover:underline dark:hover:text-white ${
              activeView === 'orders' ? 'font-semibold text-[#0284C7] underline dark:text-[#29B6F6]' : ''
            }`}
          >
            Orders{orderCount > 0 ? ` (${orderCount})` : ''}
          </button>
          <button
            type="button"
            onClick={() => handleLink('store', 'support')}
            className="shrink-0 cursor-pointer whitespace-nowrap underline-offset-4 transition-colors hover:text-[#111827] hover:underline dark:hover:text-white"
          >
            Support
          </button>
          <button
            type="button"
            onClick={() => handleLink('admin')}
            className={`shrink-0 cursor-pointer whitespace-nowrap underline-offset-4 transition-colors hover:text-[#111827] hover:underline dark:hover:text-white ${
              activeView === 'admin' ? 'font-semibold text-[#0284C7] underline dark:text-[#29B6F6]' : ''
            }`}
          >
            Admin
          </button>
        </nav>

        {/* Zone 3: Wishlist + Shopping Bag */}
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={onOpenWishlist}
            aria-label={`Open wishlist (${wishlistCount} items)`}
            title="Wishlist"
            className="relative inline-flex min-h-[38px] shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-full border border-slate-200 bg-slate-100 px-2.5 py-1.5 text-xs font-bold text-[#111827] transition-colors hover:border-[#E51926]/40 hover:text-[#E51926] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E51926] dark:border-white/20 dark:bg-white/10 dark:text-white dark:hover:text-[#FF5A65]"
          >
            <Heart
              className={`h-4 w-4 ${wishlistCount > 0 ? 'fill-[#E51926] text-[#E51926]' : ''}`}
              aria-hidden="true"
            />
            {wishlistCount > 0 && <span className="tabular-nums">{wishlistCount}</span>}
          </button>
          <button
            type="button"
            onClick={onOpenBag}
            aria-label={`Open shopping bag (${cartCount} items)`}
            className="relative inline-flex min-h-[38px] shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full border border-slate-300 bg-slate-100 px-3 py-1.5 text-xs font-bold text-[#111827] transition-colors hover:bg-[#111827] hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0284C7] dark:border-white/20 dark:bg-white/10 dark:text-white dark:hover:bg-white dark:hover:text-black dark:focus-visible:outline-[#29B6F6]"
          >
            <ShoppingBag className="h-4 w-4" aria-hidden="true" />
            <span className="tabular-nums">{cartCount}</span>
          </button>
        </div>
      </div>

      {/* Mobile navigation drawer */}
      {mobileOpen && (
        <nav
          className="border-t border-slate-200 bg-white px-4 py-3 md:hidden dark:border-white/10 dark:bg-[#0D0D0D]"
          aria-label="Mobile"
        >
          <div className="flex flex-col gap-1 text-sm font-medium text-slate-800 dark:text-neutral-100">
            <button
              type="button"
              onClick={() => handleLink('store', 'collection')}
              className="flex min-h-[44px] w-full cursor-pointer items-center rounded-lg px-3 text-left hover:bg-slate-100 dark:hover:bg-white/10"
            >
              Shop
            </button>
            <button
              type="button"
              onClick={() => handleLink('store', 'guarantees')}
              className="flex min-h-[44px] w-full cursor-pointer items-center rounded-lg px-3 text-left hover:bg-slate-100 dark:hover:bg-white/10"
            >
              Policies
            </button>
            <button
              type="button"
              onClick={() => handleLink('orders')}
              className="flex min-h-[44px] w-full cursor-pointer items-center rounded-lg px-3 text-left hover:bg-slate-100 dark:hover:bg-white/10"
            >
              Orders{orderCount > 0 ? ` (${orderCount})` : ''}
            </button>
            <button
              type="button"
              onClick={() => handleLink('store', 'support')}
              className="flex min-h-[44px] w-full cursor-pointer items-center rounded-lg px-3 text-left hover:bg-slate-100 dark:hover:bg-white/10"
            >
              Support
            </button>
            <button
              type="button"
              onClick={() => handleLink('admin')}
              className="flex min-h-[44px] w-full cursor-pointer items-center rounded-lg px-3 text-left hover:bg-slate-100 dark:hover:bg-white/10"
            >
              Admin
            </button>
          </div>
        </nav>
      )}
    </header>
  );
}
