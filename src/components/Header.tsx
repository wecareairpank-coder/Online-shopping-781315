import { Bell, BellOff, Heart, LogOut, Menu, Moon, ShieldCheck, ShoppingCart, Sparkles, Sun, User as UserIcon, Wallet, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { formatMoney } from '../catalog/pricing';
import type { User } from '../lib/firebase';
import type { CurrencyCode, StoreNotification } from '../types';

export type AppView = 'store' | 'product' | 'checkout' | 'orders' | 'admin';

interface HeaderProps {
  storeName: string;
  activeView: AppView;
  cartCount: number;
  wishlistCount: number;
  orderCount: number;
  theme: 'light' | 'dark';
  currency?: CurrencyCode;
  currentUser: User | null;
  isAdmin: boolean;
  authLoading: boolean;
  alertsEnabled: boolean;
  notifications?: StoreNotification[];
  hasUnreadNotification?: boolean;
  referralRewardInr?: number;
  walletBalanceInr?: number;
  onToggleTheme: () => void;
  onToggleAlerts: () => void;
  onMarkNotificationsRead?: () => void;
  onViewNotificationProduct?: (productId: string) => void;
  onDismissNotification?: (id: string) => void;
  onOpenReferral: () => void;
  onNavigate: (view: AppView, sectionId?: string) => void;
  onOpenBag: () => void;
  onOpenWishlist: () => void;
  onSignIn: () => void;
  onSignOut: () => void;
}

function GoogleIcon({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96z"
      />
    </svg>
  );
}

export function Header({
  storeName,
  activeView,
  cartCount,
  wishlistCount,
  orderCount,
  theme,
  currency = 'INR',
  currentUser,
  isAdmin,
  authLoading,
  alertsEnabled,
  notifications = [],
  hasUnreadNotification = false,
  referralRewardInr = 50,
  walletBalanceInr = 0,
  onToggleTheme,
  onToggleAlerts,
  onMarkNotificationsRead,
  onViewNotificationProduct,
  onDismissNotification,
  onOpenReferral,
  onNavigate,
  onOpenBag,
  onOpenWishlist,
  onSignIn,
  onSignOut,
}: HeaderProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const accountRef = useRef<HTMLDivElement>(null);
  const notifRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setAvatarFailed(false);
  }, [currentUser?.photoURL]);

  useEffect(() => {
    if (!accountOpen && !notifOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (accountRef.current && !accountRef.current.contains(e.target as Node)) {
        setAccountOpen(false);
      }
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setAccountOpen(false);
        setNotifOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [accountOpen, notifOpen]);

  useEffect(() => {
    if (!mobileOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileOpen(false);
    };
    document.addEventListener('keydown', handleKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener('keydown', handleKey);
    };
  }, [mobileOpen]);

  const handleLink = (view: AppView, sectionId?: string) => {
    setMobileOpen(false);
    setAccountOpen(false);
    setNotifOpen(false);
    onNavigate(view, sectionId);
  };

  const isDark = theme === 'dark';
  const userInitial = (currentUser?.displayName || currentUser?.email || 'U').trim().charAt(0).toUpperCase();

  return (
    <>
      {mobileOpen && (
        <div
          aria-hidden="true"
          onClick={() => setMobileOpen(false)}
          className="fixed inset-0 z-40 bg-black/45 backdrop-blur-md transition-opacity md:hidden"
        />
      )}
      <header
        className={`sticky top-0 border-b border-slate-200 text-[#111827] transition-colors print:hidden dark:border-white/10 dark:text-white ${
          mobileOpen
            ? 'z-50 bg-white dark:bg-[#0D0D0D]'
            : 'z-40 bg-white/95 backdrop-blur-sm dark:bg-black/95'
        }`}
      >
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
            onClick={onOpenReferral}
            className="inline-flex shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap font-bold text-[#15803D] underline-offset-4 transition-colors hover:underline dark:text-emerald-400"
          >
            <Wallet className="h-4 w-4" aria-hidden="true" />
            <span>Profile + Earning</span>
          </button>
          {isAdmin && (
            <button
              type="button"
              onClick={() => handleLink('admin')}
              className={`inline-flex shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap underline-offset-4 transition-colors hover:text-[#111827] hover:underline dark:hover:text-white ${
                activeView === 'admin' ? 'font-semibold text-[#0284C7] underline dark:text-[#29B6F6]' : ''
              }`}
            >
              <ShieldCheck className="h-4 w-4 text-[#1B9E00]" aria-hidden="true" />
              <span>Admin</span>
            </button>
          )}
        </nav>

        {/* Zone 3: Google Account + Wishlist + Shopping Bag */}
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          {currentUser ? (
            <div ref={accountRef} className="relative">
              <button
                type="button"
                onClick={() => setAccountOpen((prev) => !prev)}
                aria-label="Open account menu"
                aria-expanded={accountOpen}
                title={currentUser.displayName || currentUser.email || 'Account'}
                className="inline-flex h-[38px] w-[38px] shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-full border border-slate-300 bg-slate-100 text-xs font-bold text-[#111827] transition-colors hover:border-[#0284C7] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0284C7] dark:border-white/25 dark:bg-white/10 dark:text-white"
              >
                {currentUser.photoURL && !avatarFailed ? (
                  <img
                    src={currentUser.photoURL}
                    alt={currentUser.displayName || 'Account avatar'}
                    referrerPolicy="no-referrer"
                    onError={() => setAvatarFailed(true)}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <span>{userInitial}</span>
                )}
              </button>

              {accountOpen && (
                <div className="absolute right-0 mt-2 w-64 rounded-2xl bg-white p-2 shadow-xl ring-1 ring-slate-200 dark:bg-[#141414] dark:ring-white/15">
                  <div className="border-b border-slate-100 px-3 py-2.5 dark:border-white/10">
                    <div className="flex items-center justify-between gap-2">
                      <p className="truncate text-sm font-bold text-[#111827] dark:text-white">
                        {currentUser.displayName || 'Customer'}
                      </p>
                      {isAdmin && (
                        <span className="shrink-0 rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-[#1B9E00] dark:bg-emerald-500/15 dark:text-emerald-300">
                          Admin
                        </span>
                      )}
                    </div>
                    <p className="truncate text-xs text-slate-500 dark:text-neutral-400">
                      {currentUser.email}
                    </p>
                  </div>
                  <div className="mt-1 flex flex-col gap-0.5 text-sm">
                    <button
                      type="button"
                      onClick={() => handleLink('orders')}
                      className="flex min-h-[40px] w-full cursor-pointer items-center rounded-lg px-3 text-left font-medium text-[#111827] hover:bg-slate-100 dark:text-white dark:hover:bg-white/10"
                    >
                      My Orders{orderCount > 0 ? ` (${orderCount})` : ''}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAccountOpen(false);
                        onOpenReferral();
                      }}
                      className="flex min-h-[40px] w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-3 text-left font-semibold text-[#15803D] hover:bg-emerald-50 dark:text-emerald-300 dark:hover:bg-emerald-500/10"
                    >
                      <span className="inline-flex items-center gap-2">
                        <UserIcon className="h-4 w-4" aria-hidden="true" />
                        <span>Profile + Earning</span>
                      </span>
                      <span className="font-mono text-xs font-bold">{formatMoney(walletBalanceInr, currency)}</span>
                    </button>
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => handleLink('admin')}
                        className="flex min-h-[40px] w-full cursor-pointer items-center gap-2 rounded-lg px-3 text-left font-semibold text-[#1B9E00] hover:bg-emerald-50 dark:text-emerald-400 dark:hover:bg-emerald-500/10"
                      >
                        <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                        <span>Admin Panel</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setAccountOpen(false);
                        onSignOut();
                      }}
                      className="flex min-h-[40px] w-full cursor-pointer items-center gap-2 rounded-lg px-3 text-left font-medium text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-500/10"
                    >
                      <LogOut className="h-4 w-4" aria-hidden="true" />
                      <span>Sign out</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <button
              type="button"
              onClick={onSignIn}
              disabled={authLoading}
              aria-label="Sign in with Google"
              title="Sign in with Google"
              className="inline-flex min-h-[38px] shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-[#111827] transition-colors hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0284C7] disabled:opacity-60 sm:px-3 dark:border-white/20 dark:bg-white/10 dark:text-white dark:hover:bg-white/15"
            >
              <GoogleIcon className="h-4 w-4 shrink-0" />
              <span className="hidden sm:inline">{authLoading ? 'Signing in...' : 'Sign in'}</span>
            </button>
          )}

          <div ref={notifRef} className="relative">
            <button
              type="button"
              onClick={() => {
                setAccountOpen(false);
                setMobileOpen(false);
                setNotifOpen((prev) => {
                  const next = !prev;
                  if (next) onMarkNotificationsRead?.();
                  return next;
                });
              }}
              aria-label="Open notifications"
              aria-expanded={notifOpen}
              title={
                hasUnreadNotification
                  ? 'New store update available!'
                  : alertsEnabled
                    ? 'Notifications (Alerts ON)'
                    : 'Notifications (Alerts OFF)'
              }
              className={`relative inline-flex min-h-[38px] w-[38px] shrink-0 cursor-pointer items-center justify-center rounded-full border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0284C7] ${
                alertsEnabled
                  ? 'border-emerald-300 bg-emerald-50 text-[#1B9E00] dark:border-emerald-500/40 dark:bg-emerald-500/15 dark:text-emerald-300'
                  : 'border-slate-200 bg-slate-100 text-slate-600 hover:text-[#111827] dark:border-white/20 dark:bg-white/10 dark:text-neutral-300 dark:hover:text-white'
              }`}
            >
              {alertsEnabled ? (
                <Bell className="h-4 w-4" aria-hidden="true" />
              ) : (
                <BellOff className="h-4 w-4" aria-hidden="true" />
              )}
              {hasUnreadNotification && (
                <span className="absolute -top-0.5 -right-0.5 flex h-2.5 w-2.5" aria-hidden="true">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#E51926] opacity-75" />
                  <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-[#E51926] ring-2 ring-white dark:ring-black" />
                </span>
              )}
            </button>

            {notifOpen && (
              <div
                role="dialog"
                aria-label="Store notifications"
                className="fixed top-[68px] right-3 left-3 z-50 overflow-hidden rounded-2xl bg-white shadow-2xl ring-1 ring-slate-200 sm:absolute sm:top-auto sm:right-0 sm:left-auto sm:mt-2 sm:w-80 dark:bg-[#141414] dark:ring-white/15"
              >
                <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-3.5 py-2.5 dark:border-white/10">
                  <div className="flex items-center gap-1.5">
                    <Bell className="h-4 w-4 text-[#1B9E00] dark:text-emerald-400" aria-hidden="true" />
                    <span className="text-xs font-extrabold uppercase tracking-wider text-[#111827] dark:text-white">
                      Updates
                    </span>
                    {notifications.length > 0 && (
                      <span className="rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-[#1B9E00] dark:bg-emerald-500/20 dark:text-emerald-300">
                        {notifications.length}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={onToggleAlerts}
                    className={`inline-flex cursor-pointer items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-bold transition-colors ${
                      alertsEnabled
                        ? 'bg-emerald-50 text-[#15803D] hover:bg-emerald-100 dark:bg-emerald-500/20 dark:text-emerald-300'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-white/10 dark:text-neutral-300'
                    }`}
                  >
                    {alertsEnabled ? (
                      <>
                        <Bell className="h-3 w-3" aria-hidden="true" />
                        <span>Sound ON</span>
                      </>
                    ) : (
                      <>
                        <BellOff className="h-3 w-3" aria-hidden="true" />
                        <span>Muted</span>
                      </>
                    )}
                  </button>
                </div>

                {notifications.length === 0 ? (
                  <div className="px-4 py-6 text-center text-xs text-slate-500 dark:text-neutral-400">
                    No new updates right now.
                  </div>
                ) : (
                  <ul className="max-h-80 divide-y divide-slate-100 overflow-y-auto dark:divide-white/10">
                    {notifications.map((notif) => (
                      <li key={notif.id} className="p-3 transition-colors hover:bg-slate-50 dark:hover:bg-white/5">
                        <div className="flex items-start gap-2.5">
                          {notif.imageUrl ? (
                            <img
                              src={notif.imageUrl}
                              alt={notif.title}
                              className="h-10 w-10 shrink-0 rounded-xl object-cover ring-1 ring-slate-200 dark:ring-white/10"
                            />
                          ) : (
                            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300">
                              <Sparkles className="h-4 w-4" aria-hidden="true" />
                            </div>
                          )}
                          <div className="min-w-0 flex-1">
                            <div className="flex items-start justify-between gap-2">
                              <p className="text-xs font-bold text-[#111827] dark:text-white">
                                {notif.title}
                              </p>
                              {onDismissNotification && (
                                <button
                                  type="button"
                                  onClick={() => onDismissNotification(notif.id)}
                                  aria-label="Dismiss notification"
                                  className="shrink-0 cursor-pointer rounded p-0.5 text-slate-400 hover:bg-slate-200 hover:text-[#111827] dark:hover:bg-white/15 dark:hover:text-white"
                                >
                                  <X className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                            <p className="mt-0.5 text-[11px] leading-snug text-slate-600 dark:text-neutral-300">
                              {notif.message}
                            </p>
                            {notif.targetProductId && onViewNotificationProduct && (
                              <button
                                type="button"
                                onClick={() => {
                                  setNotifOpen(false);
                                  onViewNotificationProduct(notif.targetProductId!);
                                }}
                                className="mt-2 inline-flex cursor-pointer items-center rounded-full bg-[#1B9E00] px-2.5 py-1 text-[10px] font-bold text-white hover:bg-[#158000]"
                              >
                                View Product
                              </button>
                            )}
                          </div>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>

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
            aria-label={`Open shopping cart (${cartCount} items)`}
            className="relative inline-flex min-h-[38px] shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full border border-slate-300 bg-slate-100 px-3 py-1.5 text-xs font-bold text-[#111827] transition-colors hover:bg-[#111827] hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0284C7] dark:border-white/20 dark:bg-white/10 dark:text-white dark:hover:bg-white dark:hover:text-black dark:focus-visible:outline-[#29B6F6]"
          >
            <ShoppingCart className="h-4 w-4" aria-hidden="true" />
            <span className="tabular-nums">{cartCount}</span>
          </button>
        </div>
      </div>

      {/* Mobile navigation drawer */}
      {mobileOpen && (
        <nav
          className="relative z-50 border-t border-slate-200 bg-white px-4 py-3 shadow-2xl md:hidden dark:border-white/10 dark:bg-[#0D0D0D]"
          aria-label="Mobile"
        >
          <div className="flex flex-col gap-1 text-sm font-medium text-slate-800 dark:text-neutral-100">
            <button
              type="button"
              onClick={() => {
                setMobileOpen(false);
                onOpenReferral();
              }}
              className="mb-1 flex min-h-[46px] w-full cursor-pointer items-center justify-between gap-2 rounded-xl bg-emerald-50 px-3 text-left font-bold text-[#15803D] ring-1 ring-emerald-200 transition-colors hover:bg-emerald-100 dark:bg-emerald-500/15 dark:text-emerald-300 dark:ring-emerald-500/30 dark:hover:bg-emerald-500/25"
            >
              <span className="inline-flex items-center gap-2">
                <UserIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Your Profile + Earning</span>
              </span>
              {currentUser && walletBalanceInr > 0 && (
                <span className="rounded bg-white px-2 py-0.5 font-mono text-[11px] font-bold text-[#15803D] dark:bg-black/40 dark:text-emerald-300">
                  {formatMoney(walletBalanceInr, currency)}
                </span>
              )}
            </button>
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
            {isAdmin && (
              <button
                type="button"
                onClick={() => handleLink('admin')}
                className="flex min-h-[44px] w-full cursor-pointer items-center gap-2 rounded-lg px-3 text-left font-semibold text-[#1B9E00] hover:bg-emerald-50 dark:text-emerald-400 dark:hover:bg-emerald-500/10"
              >
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                <span>Admin Panel</span>
              </button>
            )}

            <div className="mt-2 border-t border-slate-200 pt-2.5 dark:border-white/10">
              {currentUser ? (
                <div className="flex items-center justify-between gap-3 rounded-xl bg-slate-50 px-3 py-2.5 dark:bg-white/5">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-[#111827] dark:text-white">
                      {currentUser.displayName || 'Signed in'}
                    </p>
                    <p className="truncate text-xs text-slate-500 dark:text-neutral-400">
                      {currentUser.email}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileOpen(false);
                      onSignOut();
                    }}
                    className="inline-flex min-h-[38px] shrink-0 cursor-pointer items-center gap-1.5 rounded-lg px-3 text-xs font-semibold text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-500/10"
                  >
                    <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                    Sign out
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setMobileOpen(false);
                    onSignIn();
                  }}
                  disabled={authLoading}
                  className="flex min-h-[44px] w-full cursor-pointer items-center justify-center gap-2.5 rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-[#111827] transition-colors hover:bg-slate-50 disabled:opacity-60 dark:border-white/20 dark:bg-white/10 dark:text-white"
                >
                  <GoogleIcon className="h-4 w-4 shrink-0" />
                  <span>{authLoading ? 'Signing in...' : 'Sign in with Google'}</span>
                </button>
              )}
            </div>
          </div>
        </nav>
      )}
    </header>
    </>
  );
}
