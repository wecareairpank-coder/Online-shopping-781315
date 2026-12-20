import { ShoppingBag, Menu, X } from 'lucide-react';
import { useState } from 'react';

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
    <header className="sticky top-0 z-40 border-b border-white/10 bg-[#1C2B33] text-white">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-8 px-4 sm:px-6 lg:px-8">
        {/* Zone 1: Single text element wordmark */}
        <button
          type="button"
          onClick={() => handleLink('store')}
          className="cursor-pointer whitespace-nowrap shrink-0 font-display text-lg font-bold tracking-tight text-white focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#EA8C1E]"
        >
          {storeName}
        </button>

        {/* Zone 2: 5 clean single-line navigation links */}
        <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-200" aria-label="Primary">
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
              activeView === 'orders' ? 'text-white underline' : ''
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
              activeView === 'admin' ? 'text-white underline' : ''
            }`}
          >
            Admin
          </button>
        </nav>

        {/* Zone 3: Single primary action */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenBag}
            className="inline-flex min-h-[40px] cursor-pointer items-center gap-2 whitespace-nowrap shrink-0 rounded-full bg-[#EA8C1E] px-4 py-2 text-xs font-bold text-[#141E24] transition-colors hover:bg-[#F59E0B] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#EA8C1E]"
          >
            <ShoppingBag className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="tabular-nums">Bag ({cartCount})</span>
          </button>
          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            className="inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-lg text-slate-100 transition-colors hover:bg-white/10 md:hidden"
            aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileOpen}
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {/* Mobile navigation drawer */}
      {mobileOpen && (
        <nav className="border-t border-white/10 bg-[#18252C] px-4 py-3 md:hidden" aria-label="Mobile">
          <div className="flex flex-col gap-1 text-sm font-medium text-slate-100">
            <button
              type="button"
              onClick={() => handleLink('store', 'collection')}
              className="flex min-h-[44px] w-full cursor-pointer items-center rounded-md px-3 text-left hover:bg-white/10"
            >
              Shop
            </button>
            <button
              type="button"
              onClick={() => handleLink('store', 'guarantees')}
              className="flex min-h-[44px] w-full cursor-pointer items-center rounded-md px-3 text-left hover:bg-white/10"
            >
              Policies
            </button>
            <button
              type="button"
              onClick={() => handleLink('orders')}
              className="flex min-h-[44px] w-full cursor-pointer items-center rounded-md px-3 text-left hover:bg-white/10"
            >
              Orders{orderCount > 0 ? ` (${orderCount})` : ''}
            </button>
            <button
              type="button"
              onClick={() => handleLink('store', 'support')}
              className="flex min-h-[44px] w-full cursor-pointer items-center rounded-md px-3 text-left hover:bg-white/10"
            >
              Support
            </button>
            <button
              type="button"
              onClick={() => handleLink('admin')}
              className="flex min-h-[44px] w-full cursor-pointer items-center rounded-md px-3 text-left hover:bg-white/10"
            >
              Admin
            </button>
          </div>
        </nav>
      )}
    </header>
  );
}
