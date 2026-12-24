import { FormEvent, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Building2,
  Check,
  ChevronRight,
  Clock,
  Copy,
  FileText,
  Gift,
  Globe,
  Heart,
  HelpCircle,
  Landmark,
  LogOut,
  MessageCircle,
  Package,
  RefreshCw,
  ShieldCheck,
  Star,
  TrendingUp,
  User as UserIcon,
  Wallet,
  X,
} from 'lucide-react';
import { COUNTRIES, formatMoney, getCountryByCode } from '../catalog/pricing';
import type { User } from '../lib/firebase';
import {
  createWithdrawalRequest,
  fetchMyReferrals,
  fetchMyResellerOrders,
  fetchMyReviews,
  fetchMyUserProfile,
  fetchMyWithdrawals,
  fetchWallet,
  saveMyProfileBankDetails,
  verifyAndClaimBankPayout,
} from '../lib/firestoreStore';
import type {
  CurrencyCode,
  OrderRecord,
  Product,
  ProductReview,
  ReferralRecord,
  ResellerOrderRecord,
  StoreSettings,
  UserProfileRecord,
  WalletRecord,
  WithdrawalRequest,
} from '../types';
import { getBankFieldConfig, validateCountryBankDetails } from '../utils/bankValidation';

type HubTab = 'overview' | 'withdraw' | 'resell' | 'refer' | 'reviews' | 'more';

const SAVED_PAYOUT_KEY_PREFIX = 'brand_store_saved_payout_v2_';

interface SavedPayoutDraft {
  country: string;
  method: 'UPI' | 'Bank';
  bankAccountHolder: string;
  bankName: string;
  accountNumber: string;
  ifscCode: string;
  upiId: string;
}

interface ReferralModalProps {
  open: boolean;
  initialTab?: HubTab;
  currentUser: User | null;
  isAdmin?: boolean;
  settings: StoreSettings;
  country: string;
  currency: CurrencyCode;
  wallet: WalletRecord | null;
  userProfile?: UserProfileRecord | null;
  catalog?: Product[];
  orders?: OrderRecord[];
  wishlistCount?: number;
  reviewsMap?: Record<string, ProductReview[]>;
  onWalletUpdated: (next: WalletRecord | null) => void;
  onProfileUpdated?: (next: UserProfileRecord | null) => void;
  onOpenProduct?: (product: Product) => void;
  onOpenOrders?: () => void;
  onOpenWishlist?: () => void;
  onOpenPolicies?: () => void;
  onOpenSupport?: () => void;
  onOpenAdmin?: () => void;
  onSignIn: () => void;
  onSignOut?: () => void;
  onClose: () => void;
}

function buildReferralLink(uid: string): string {
  try {
    const url = new URL(window.location.href);
    url.search = '';
    url.hash = '';
    url.searchParams.set('ref', uid);
    return url.toString();
  } catch {
    return `${window.location.origin}/?ref=${encodeURIComponent(uid)}`;
  }
}

function readSavedPayout(uid: string | undefined, fallbackCountry: string): SavedPayoutDraft {
  const safeFallback = (fallbackCountry || 'IN').toUpperCase();
  if (uid) {
    try {
      const raw = localStorage.getItem(`${SAVED_PAYOUT_KEY_PREFIX}${uid}`);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<SavedPayoutDraft>;
        const resolvedCountry = (parsed.country || safeFallback).toUpperCase();
        return {
          country: resolvedCountry,
          method: resolvedCountry === 'IN' && parsed.method === 'UPI' ? 'UPI' : 'Bank',
          bankAccountHolder: parsed.bankAccountHolder || '',
          bankName: parsed.bankName || '',
          accountNumber: parsed.accountNumber || '',
          ifscCode: parsed.ifscCode || '',
          upiId: parsed.upiId || '',
        };
      }
    } catch {
      // ignore storage errors
    }
  }
  return {
    country: safeFallback,
    method: safeFallback === 'IN' ? 'UPI' : 'Bank',
    bankAccountHolder: '',
    bankName: '',
    accountNumber: '',
    ifscCode: '',
    upiId: '',
  };
}

function formatDateShort(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function maskAccount(acc: string): string {
  const clean = (acc || '').trim();
  if (clean.length <= 4) return clean;
  return `${'•'.repeat(Math.min(6, clean.length - 4))}${clean.slice(-4)}`;
}

export function ReferralModal({
  open,
  initialTab = 'overview',
  currentUser,
  isAdmin = false,
  settings,
  country,
  currency,
  wallet,
  userProfile = null,
  catalog = [],
  orders = [],
  wishlistCount = 0,
  reviewsMap = {},
  onWalletUpdated,
  onProfileUpdated,
  onOpenProduct,
  onOpenOrders,
  onOpenWishlist,
  onOpenPolicies,
  onOpenSupport,
  onOpenAdmin,
  onSignIn,
  onSignOut,
  onClose,
}: ReferralModalProps) {
  const [activeTab, setActiveTab] = useState<HubTab>(initialTab);
  const [referrals, setReferrals] = useState<ReferralRecord[]>([]);
  const [resellerOrders, setResellerOrders] = useState<ResellerOrderRecord[]>([]);
  const [withdrawals, setWithdrawals] = useState<WithdrawalRequest[]>([]);
  const [myReviews, setMyReviews] = useState<ProductReview[]>([]);
  const [reviewsLoaded, setReviewsLoaded] = useState(false);
  const [reviewsLoading, setReviewsLoading] = useState(false);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);

  const rewardInr = Math.max(0, Number(settings.referralRewardInr ?? 50));
  const minWithdrawInr = Math.max(1, Number(settings.minWithdrawalInr ?? 50));
  const reviewRewardInr = Math.max(0, Number(settings.reviewMediaRewardInr ?? 10));

  const [wdAmount, setWdAmount] = useState('');
  const [payoutCountry, setPayoutCountry] = useState<string>((country || 'IN').toUpperCase());
  const [wdMethod, setWdMethod] = useState<'UPI' | 'Bank'>((country || 'IN').toUpperCase() === 'IN' ? 'UPI' : 'Bank');
  const [bankHolder, setBankHolder] = useState('');
  const [bankName, setBankName] = useState('');
  const [bankAccNo, setBankAccNo] = useState('');
  const [bankAccConfirm, setBankAccConfirm] = useState('');
  const [bankCode, setBankCode] = useState('');
  const [upiId, setUpiId] = useState('');
  const [saveDetails, setSaveDetails] = useState(true);
  const [savingBank, setSavingBank] = useState(false);
  const [wdSubmitting, setWdSubmitting] = useState(false);
  const [wdMsg, setWdMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [loadedProfile, setLoadedProfile] = useState<UserProfileRecord | null>(userProfile);

  useEffect(() => {
    setLoadedProfile(userProfile);
  }, [userProfile]);

  const activeProfile = loadedProfile || userProfile;

  const bankConfig = useMemo(() => getBankFieldConfig(payoutCountry), [payoutCountry]);
  const effectiveMethod: 'UPI' | 'Bank' = bankConfig.supportsUpi ? wdMethod : 'Bank';

  useEffect(() => {
    setAvatarFailed(false);
  }, [currentUser?.photoURL]);

  const applyProfileOrLocalBank = (prof: UserProfileRecord | null, fallbackCountry: string) => {
    if (prof?.savedBankDetails || prof?.savedUpiId) {
      const resolvedCountry = (prof.payoutCountry || prof.savedBankDetails?.country || fallbackCountry || 'IN').toUpperCase();
      setPayoutCountry(resolvedCountry);
      setWdMethod(resolvedCountry === 'IN' && prof.payoutMethod === 'UPI' ? 'UPI' : 'Bank');
      setBankHolder(prof.savedBankDetails?.bankAccountHolder || '');
      setBankName(prof.savedBankDetails?.bankName || '');
      setBankAccNo(prof.savedBankDetails?.accountNumber || '');
      setBankAccConfirm(prof.savedBankDetails?.accountNumber || '');
      setBankCode(prof.savedBankDetails?.ifscCode || '');
      setUpiId(prof.savedUpiId || prof.savedBankDetails?.upiId || '');
      return;
    }
    const saved = readSavedPayout(currentUser?.uid, fallbackCountry);
    setPayoutCountry(saved.country);
    setWdMethod(saved.method);
    setBankHolder(saved.bankAccountHolder);
    setBankName(saved.bankName);
    setBankAccNo(saved.accountNumber);
    setBankAccConfirm(saved.accountNumber);
    setBankCode(saved.ifscCode);
    setUpiId(saved.upiId);
  };

  useEffect(() => {
    if (!open) return;
    setActiveTab(initialTab);
    setWdMsg(null);
    applyProfileOrLocalBank(activeProfile, country);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialTab, currentUser?.uid, country]);

  const loadData = async () => {
    if (!currentUser) return;
    setLoading(true);
    try {
      const [w, refs, resellers, wds, prof] = await Promise.all([
        fetchWallet(currentUser.uid),
        fetchMyReferrals(),
        fetchMyResellerOrders(),
        fetchMyWithdrawals(),
        fetchMyUserProfile(),
      ]);
      onWalletUpdated(w);
      setReferrals(refs);
      setResellerOrders(resellers);
      setWithdrawals(wds);
      if (prof) {
        setLoadedProfile(prof);
        onProfileUpdated?.(prof);
        if (prof.savedBankDetails || prof.savedUpiId) {
          applyProfileOrLocalBank(prof, country);
        }
      }
    } finally {
      setLoading(false);
    }
  };

  const loadMyReviews = async () => {
    if (!currentUser) return;
    setReviewsLoading(true);
    try {
      const cloudReviews = await fetchMyReviews(catalog.map((p) => p.id));
      const merged = new Map<string, ProductReview>();
      for (const r of cloudReviews) {
        merged.set(`${r.productId}:${r.id}`, r);
      }
      for (const list of Object.values(reviewsMap)) {
        for (const r of list || []) {
          if (r.userId === currentUser.uid) {
            const key = `${r.productId}:${r.id}`;
            if (!merged.has(key)) merged.set(key, r);
          }
        }
      }
      setMyReviews(
        Array.from(merged.values()).sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))
      );
      setReviewsLoaded(true);
    } finally {
      setReviewsLoading(false);
    }
  };

  useEffect(() => {
    if (!open || !currentUser) return;
    setReviewsLoaded(false);
    void loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, currentUser?.uid]);

  useEffect(() => {
    if (!open || !currentUser || activeTab !== 'reviews' || reviewsLoaded) return;
    void loadMyReviews();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, activeTab, currentUser?.uid, reviewsLoaded]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const productById = useMemo(() => {
    const map = new Map<string, Product>();
    for (const p of catalog) map.set(p.id, p);
    return map;
  }, [catalog]);

  const resellerStats = useMemo(() => {
    let credited = 0;
    let pending = 0;
    let activeCount = 0;
    for (const r of resellerOrders) {
      if (r.status === 'Credited') credited += r.totalMarginInr;
      else if (r.status === 'Pending' || r.status === 'Processing') {
        pending += r.totalMarginInr;
        activeCount += 1;
      }
    }
    return { credited, pending, activeCount };
  }, [resellerOrders]);

  const referralStats = useMemo(() => {
    let credited = 0;
    let pending = 0;
    for (const r of referrals) {
      if (r.status === 'Completed') credited += r.rewardAmountInr;
      else pending += r.rewardAmountInr;
    }
    return { credited, pending };
  }, [referrals]);

  const reviewEarnedInr = useMemo(
    () =>
      myReviews.reduce(
        (sum, r) => sum + (r.rewardCredited ? Number(r.rewardAmountInr || reviewRewardInr) : 0),
        0
      ),
    [myReviews, reviewRewardInr]
  );

  const pendingWithdrawalsInr = useMemo(
    () => withdrawals.filter((w) => w.status === 'Pending').reduce((sum, w) => sum + w.amountInr, 0),
    [withdrawals]
  );

  if (!open) return null;

  const referralLink = currentUser ? buildReferralLink(currentUser.uid) : '';
  const balance = wallet?.balanceInr || 0;
  const userCountryMeta = getCountryByCode(country);
  const userInitial = (currentUser?.displayName || currentUser?.email || 'U').trim().charAt(0).toUpperCase();

  const handleCopy = async () => {
    if (!referralLink) return;
    try {
      await navigator.clipboard.writeText(referralLink);
    } catch {
      // ignore clipboard errors
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };

  const whatsappShareUrl = referralLink
    ? `https://wa.me/?text=${encodeURIComponent(
        `Shop at ${settings.storeName} using my referral link and sign in! I earn ${formatMoney(rewardInr, currency)} after your first delivered order: ${referralLink}`
      )}`
    : '';

  const validateAndBuildBankPayload = ():
    | {
        ok: true;
        formattedDetails: string;
        structuredBank?: {
          country: string;
          bankAccountHolder: string;
          bankName: string;
          accountNumber: string;
          ifscCode: string;
          upiId?: string;
        };
        cleanUpi?: string;
      }
    | { ok: false; error: string } => {
    if (effectiveMethod === 'UPI') {
      const cleanUpi = upiId.trim();
      if (!/^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z]{2,64}$/.test(cleanUpi)) {
        return { ok: false, error: 'Enter a valid UPI ID (example: name@okicici).' };
      }
      return {
        ok: true,
        formattedDetails: `India | UPI: ${cleanUpi}`,
        cleanUpi,
      };
    }

    const validation = validateCountryBankDetails({
      country: payoutCountry,
      bankAccountHolder: bankHolder,
      bankName,
      accountNumber: bankAccNo,
      confirmAccountNumber: bankAccConfirm,
      ifscCode: bankCode,
      upiId: bankConfig.supportsUpi ? upiId : undefined,
    });
    if (!validation.valid || !validation.sanitized) {
      return { ok: false, error: validation.error || 'Please check your bank account details.' };
    }
    const s = validation.sanitized;
    const parts = [
      bankConfig.countryName,
      s.bankAccountHolder,
      s.bankName,
      `A/C: ${s.accountNumber}`,
      `${bankConfig.codeLabel.split('(')[0].trim()}: ${s.ifscCode}`,
    ];
    if (s.upiId) parts.push(`UPI: ${s.upiId}`);
    return {
      ok: true,
      formattedDetails: parts.join(' | ').slice(0, 400),
      structuredBank: s,
      cleanUpi: s.upiId,
    };
  };

  const persistLocalPayoutDraft = () => {
    if (!currentUser?.uid) return;
    try {
      const draft: SavedPayoutDraft = {
        country: payoutCountry,
        method: effectiveMethod,
        bankAccountHolder: bankHolder.trim(),
        bankName: bankName.trim(),
        accountNumber: bankAccNo.replace(/[\s-]+/g, '').toUpperCase(),
        ifscCode: bankCode.replace(/\s+/g, '').toUpperCase(),
        upiId: upiId.trim(),
      };
      localStorage.setItem(`${SAVED_PAYOUT_KEY_PREFIX}${currentUser.uid}`, JSON.stringify(draft));
    } catch {
      // ignore storage errors
    }
  };

  const handleSaveBankToProfile = async () => {
    setWdMsg(null);
    const built = validateAndBuildBankPayload();
    if (!built.ok) {
      setWdMsg({ type: 'err', text: built.error });
      return;
    }
    setSavingBank(true);
    const res = await saveMyProfileBankDetails({
      country: payoutCountry,
      method: effectiveMethod,
      bankDetails: built.structuredBank,
      upiId: built.cleanUpi,
    });
    setSavingBank(false);
    if (!res.ok) {
      setWdMsg({ type: 'err', text: res.error || 'Could not save bank details.' });
      return;
    }
    persistLocalPayoutDraft();
    if (res.profile) {
      setLoadedProfile(res.profile);
      onProfileUpdated?.(res.profile);
    }
    setWdMsg({
      type: 'ok',
      text: `Saved ${bankConfig.countryName} ${effectiveMethod} details to your profile. This bank/UPI is now locked exclusively to your account.`,
    });
  };

  const handleWithdraw = async (e: FormEvent) => {
    e.preventDefault();
    setWdMsg(null);
    const amt = Math.round(Number(wdAmount) || 0);
    if (amt < minWithdrawInr) {
      setWdMsg({
        type: 'err',
        text: `Minimum withdrawal is ${formatMoney(minWithdrawInr, currency)} (₹${minWithdrawInr}).`,
      });
      return;
    }
    if (amt > balance) {
      setWdMsg({
        type: 'err',
        text: `You only have ${formatMoney(balance, currency)} (₹${balance}) available in your wallet.`,
      });
      return;
    }

    const built = validateAndBuildBankPayload();
    if (!built.ok) {
      setWdMsg({ type: 'err', text: built.error });
      return;
    }

    setWdSubmitting(true);
    // Always enforce global uniqueness across website accounts before submitting withdrawal
    const claimRes = await verifyAndClaimBankPayout({
      country: payoutCountry,
      method: effectiveMethod,
      bankDetails: built.structuredBank,
      upiId: built.cleanUpi,
    });
    if (!claimRes.ok) {
      setWdSubmitting(false);
      setWdMsg({ type: 'err', text: claimRes.error || 'Bank account or UPI ID is already linked to another account.' });
      return;
    }

    if (saveDetails) {
      persistLocalPayoutDraft();
      const savedRes = await saveMyProfileBankDetails({
        country: payoutCountry,
        method: effectiveMethod,
        bankDetails: built.structuredBank,
        upiId: built.cleanUpi,
      });
      if (savedRes.ok && savedRes.profile) {
        setLoadedProfile(savedRes.profile);
        onProfileUpdated?.(savedRes.profile);
      }
    }

    const res = await createWithdrawalRequest({
      amountInr: amt,
      payoutMethod: effectiveMethod,
      payoutDetails: built.formattedDetails,
      country: payoutCountry,
      bankDetails: built.structuredBank,
    });
    setWdSubmitting(false);
    if (!res.ok) {
      setWdMsg({ type: 'err', text: res.error || 'Could not submit withdrawal request.' });
      return;
    }
    if (res.wallet) onWalletUpdated(res.wallet);
    if (res.request) setWithdrawals((prev) => [res.request!, ...prev]);
    setWdAmount('');
    setWdMsg({
      type: 'ok',
      text: `Withdrawal of ${formatMoney(amt, currency)} (₹${amt}) requested to ${bankConfig.countryName} ${effectiveMethod}! Admin will pay within 24 hours.`,
    });
  };

  const tabs: Array<{ id: HubTab; label: string; badge?: number }> = [
    { id: 'overview', label: 'Earning' },
    { id: 'withdraw', label: 'Withdraw', badge: withdrawals.filter((w) => w.status === 'Pending').length || undefined },
    { id: 'resell', label: 'Resell', badge: resellerOrders.length || undefined },
    { id: 'refer', label: 'Refer', badge: referrals.length || undefined },
    { id: 'reviews', label: 'Reviews', badge: reviewsLoaded ? myReviews.length || undefined : undefined },
    { id: 'more', label: 'More' },
  ];

  const closeAndRun = (fn?: () => void) => {
    onClose();
    fn?.();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Your Profile and Earning"
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/65 p-2 pt-[max(0.75rem,env(safe-area-inset-top))] backdrop-blur-[2px] sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl ring-1 ring-slate-200 dark:bg-[#111111] dark:ring-white/15"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Profile Header */}
        <div className="border-b border-slate-200 bg-gradient-to-br from-emerald-50/90 via-white to-white px-5 pt-5 pb-3 dark:border-white/10 dark:from-emerald-950/40 dark:via-[#111111] dark:to-[#111111]">
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              {currentUser?.photoURL && !avatarFailed ? (
                <img
                  src={currentUser.photoURL}
                  alt={currentUser.displayName || 'Customer avatar'}
                  referrerPolicy="no-referrer"
                  onError={() => setAvatarFailed(true)}
                  className="h-12 w-12 shrink-0 rounded-full object-cover ring-2 ring-emerald-500/40"
                />
              ) : (
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#1B9E00] text-lg font-extrabold text-white ring-2 ring-emerald-500/30">
                  {currentUser ? userInitial : <UserIcon className="h-6 w-6" aria-hidden="true" />}
                </div>
              )}
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="truncate font-display text-lg font-extrabold text-[#111827] dark:text-white">
                    {currentUser ? currentUser.displayName || 'Customer Profile' : 'Your Profile + Earning'}
                  </h2>
                  {isAdmin && (
                    <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[#15803D] dark:bg-emerald-500/20 dark:text-emerald-300">
                      Admin
                    </span>
                  )}
                </div>
                <p className="truncate text-xs text-slate-600 dark:text-neutral-400">
                  {currentUser
                    ? currentUser.email
                    : 'Track earnings, reselling profits, referrals, reviews & withdrawals'}
                </p>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] font-medium text-slate-600 dark:text-neutral-300">
                  <span className="inline-flex items-center gap-1">
                    <Globe className="h-3 w-3 text-[#0284C7]" aria-hidden="true" />
                    {userCountryMeta.name} ({userCountryMeta.currency})
                  </span>
                  {currentUser && (
                    <>
                      <span>·</span>
                      <span className="font-mono font-bold text-[#15803D] dark:text-emerald-400">
                        Wallet: {formatMoney(balance, currency)}
                      </span>
                    </>
                  )}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Your Profile and Earning"
              className="shrink-0 cursor-pointer rounded-full p-2 text-slate-500 hover:bg-slate-100 hover:text-[#111827] dark:text-neutral-400 dark:hover:bg-white/10 dark:hover:text-white"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {/* Section Tabs */}
          {currentUser && (
            <div
              role="tablist"
              aria-label="Profile and Earning sections"
              className="-mx-1 mt-4 flex gap-1 overflow-x-auto px-1 pb-1"
            >
              {tabs.map((tab) => {
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setActiveTab(tab.id)}
                    className={`inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold transition-colors ${
                      active
                        ? 'bg-[#111827] text-white dark:bg-white dark:text-[#111827]'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-white/8 dark:text-neutral-300 dark:hover:bg-white/15'
                    }`}
                  >
                    <span>{tab.label}</span>
                    {typeof tab.badge === 'number' && tab.badge > 0 && (
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] leading-none font-bold ${
                          active
                            ? 'bg-emerald-500 text-white'
                            : 'bg-slate-200 text-slate-700 dark:bg-white/15 dark:text-white'
                        }`}
                      >
                        {tab.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-5 py-5">
          {!currentUser ? (
            <div className="rounded-2xl bg-slate-50 p-6 text-center ring-1 ring-slate-200 dark:bg-white/5 dark:ring-white/10">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-100 text-[#1B9E00] dark:bg-emerald-500/20 dark:text-emerald-300">
                <Wallet className="h-7 w-7" aria-hidden="true" />
              </div>
              <h3 className="mt-4 font-display text-base font-bold text-[#111827] dark:text-white">
                Sign in with Google to open Your Profile + Earning
              </h3>
              <p className="mx-auto mt-1.5 max-w-sm text-xs leading-relaxed text-slate-600 dark:text-neutral-400">
                See your wallet balance, reselling margin profits, referral rewards, review history, orders, and withdraw earnings directly to your country&apos;s bank account.
              </p>
              <div className="mt-4 grid grid-cols-3 gap-2 text-center text-[11px]">
                <div className="rounded-xl bg-white p-2.5 ring-1 ring-slate-200 dark:bg-white/5 dark:ring-white/10">
                  <p className="font-bold text-[#15803D] dark:text-emerald-400">Resell</p>
                  <p className="mt-0.5 text-slate-500 dark:text-neutral-400">Add margin &amp; earn</p>
                </div>
                <div className="rounded-xl bg-white p-2.5 ring-1 ring-slate-200 dark:bg-white/5 dark:ring-white/10">
                  <p className="font-bold text-amber-700 dark:text-amber-300">+{formatMoney(rewardInr, currency)}</p>
                  <p className="mt-0.5 text-slate-500 dark:text-neutral-400">Per referral</p>
                </div>
                <div className="rounded-xl bg-white p-2.5 ring-1 ring-slate-200 dark:bg-white/5 dark:ring-white/10">
                  <p className="font-bold text-[#0284C7] dark:text-[#29B6F6]">+{formatMoney(reviewRewardInr, currency)}</p>
                  <p className="mt-0.5 text-slate-500 dark:text-neutral-400">Photo/video review</p>
                </div>
              </div>
              <button
                type="button"
                onClick={onSignIn}
                className="mt-5 inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-full bg-[#1B9E00] px-7 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-[#158000]"
              >
                Sign in with Google
              </button>
            </div>
          ) : (
            <>
              {/* ========== TAB 1: OVERVIEW / EARNING ========== */}
              {activeTab === 'overview' && (
                <div className="space-y-4">
                  {/* Wallet Balance Banner */}
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-gradient-to-r from-[#15803D] to-[#1B9E00] p-4 text-white shadow-sm">
                    <div>
                      <p className="flex items-center gap-1.5 text-xs font-semibold text-white/90">
                        <Wallet className="h-4 w-4" aria-hidden="true" />
                        <span>Available Wallet Balance</span>
                      </p>
                      <p className="mt-1 font-mono text-3xl font-extrabold tabular-nums">
                        {formatMoney(balance, currency)}
                      </p>
                      <p className="mt-0.5 text-[11px] text-white/85">
                        {currency !== 'INR' ? `₹${balance} INR · ` : ''}
                        Earned {formatMoney(wallet?.totalEarnedInr || 0, currency)} · Withdrawn{' '}
                        {formatMoney(wallet?.totalWithdrawnInr || 0, currency)}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setActiveTab('withdraw')}
                        className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-full bg-white px-4 py-1.5 text-xs font-extrabold text-[#15803D] hover:bg-emerald-50"
                      >
                        <Landmark className="h-3.5 w-3.5" aria-hidden="true" />
                        Withdraw
                      </button>
                      <button
                        type="button"
                        onClick={() => void loadData()}
                        aria-label="Refresh earning balance"
                        className="inline-flex h-[38px] w-[38px] cursor-pointer items-center justify-center rounded-full bg-white/20 text-white hover:bg-white/30"
                      >
                        <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
                      </button>
                    </div>
                  </div>

                  {/* Earning Breakdown Grid */}
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                    <button
                      type="button"
                      onClick={() => setActiveTab('resell')}
                      className="cursor-pointer rounded-xl bg-slate-50 p-3 text-left ring-1 ring-slate-200 transition-colors hover:bg-emerald-50/70 dark:bg-white/5 dark:ring-white/10 dark:hover:bg-emerald-500/10"
                    >
                      <p className="text-[11px] font-semibold text-slate-500 dark:text-neutral-400">
                        Resell Earned
                      </p>
                      <p className="mt-1 font-mono text-base font-extrabold text-[#15803D] tabular-nums dark:text-emerald-400">
                        {formatMoney(resellerStats.credited, currency)}
                      </p>
                      <p className="mt-0.5 text-[10px] text-slate-500 dark:text-neutral-400">
                        {resellerStats.pending > 0
                          ? `Hold: ${formatMoney(resellerStats.pending, currency)}`
                          : `${resellerOrders.length} order(s)`}
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => setActiveTab('refer')}
                      className="cursor-pointer rounded-xl bg-slate-50 p-3 text-left ring-1 ring-slate-200 transition-colors hover:bg-amber-50/70 dark:bg-white/5 dark:ring-white/10 dark:hover:bg-amber-500/10"
                    >
                      <p className="text-[11px] font-semibold text-slate-500 dark:text-neutral-400">
                        Refer Bonus
                      </p>
                      <p className="mt-1 font-mono text-base font-extrabold text-amber-700 tabular-nums dark:text-amber-300">
                        {formatMoney(referralStats.credited, currency)}
                      </p>
                      <p className="mt-0.5 text-[10px] text-slate-500 dark:text-neutral-400">
                        {referralStats.pending > 0
                          ? `Pending: ${formatMoney(referralStats.pending, currency)}`
                          : `${referrals.length} friend(s)`}
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => setActiveTab('withdraw')}
                      className="cursor-pointer rounded-xl bg-slate-50 p-3 text-left ring-1 ring-slate-200 transition-colors hover:bg-sky-50/70 dark:bg-white/5 dark:ring-white/10 dark:hover:bg-sky-500/10"
                    >
                      <p className="text-[11px] font-semibold text-slate-500 dark:text-neutral-400">
                        Pending Payout
                      </p>
                      <p className="mt-1 font-mono text-base font-extrabold text-[#0284C7] tabular-nums dark:text-[#29B6F6]">
                        {formatMoney(pendingWithdrawalsInr, currency)}
                      </p>
                      <p className="mt-0.5 text-[10px] text-slate-500 dark:text-neutral-400">
                        Paid in 24 hrs
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => setActiveTab('reviews')}
                      className="cursor-pointer rounded-xl bg-slate-50 p-3 text-left ring-1 ring-slate-200 transition-colors hover:bg-slate-100 dark:bg-white/5 dark:ring-white/10 dark:hover:bg-white/10"
                    >
                      <p className="text-[11px] font-semibold text-slate-500 dark:text-neutral-400">
                        My Reviews
                      </p>
                      <p className="mt-1 font-mono text-base font-extrabold text-[#111827] tabular-nums dark:text-white">
                        {reviewsLoaded ? myReviews.length : 'View'}
                      </p>
                      <p className="mt-0.5 text-[10px] text-slate-500 dark:text-neutral-400">
                        +{formatMoney(reviewRewardInr, currency)}/media
                      </p>
                    </button>
                  </div>

                  {/* Quick Referral Share Card */}
                  <div className="rounded-xl bg-slate-50 p-4 ring-1 ring-slate-200 dark:bg-white/5 dark:ring-white/10">
                    <div className="flex items-center justify-between gap-2">
                      <p className="flex items-center gap-1.5 text-xs font-bold text-[#111827] dark:text-white">
                        <Gift className="h-4 w-4 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                        <span>Share &amp; Earn {formatMoney(rewardInr, currency)} per friend</span>
                      </p>
                      <button
                        type="button"
                        onClick={() => setActiveTab('refer')}
                        className="cursor-pointer text-[11px] font-bold text-[#0284C7] hover:underline dark:text-[#29B6F6]"
                      >
                        History
                      </button>
                    </div>
                    <div className="mt-2.5 flex items-center gap-2">
                      <input
                        type="text"
                        readOnly
                        value={referralLink}
                        aria-label="Your referral link"
                        className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-[11px] text-[#111827] dark:border-white/20 dark:bg-[#1A1A1A] dark:text-white"
                      />
                      <button
                        type="button"
                        onClick={handleCopy}
                        className="inline-flex min-h-[36px] shrink-0 cursor-pointer items-center gap-1 rounded-lg bg-[#111827] px-3 py-1.5 text-xs font-semibold text-white hover:bg-black dark:bg-white dark:text-black"
                      >
                        {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                        {copied ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                    <a
                      href={whatsappShareUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-2.5 flex min-h-[40px] w-full items-center justify-center gap-2 rounded-full bg-[#1B9E00] px-4 py-2 text-xs font-bold text-white hover:bg-[#158000]"
                    >
                      <MessageCircle className="h-4 w-4" aria-hidden="true" />
                      <span>Share on WhatsApp</span>
                    </a>
                  </div>

                  {/* Quick Navigation Links */}
                  <div className="divide-y divide-slate-200 overflow-hidden rounded-xl ring-1 ring-slate-200 dark:divide-white/10 dark:ring-white/10">
                    <button
                      type="button"
                      onClick={() => setActiveTab('withdraw')}
                      className="flex w-full cursor-pointer items-center justify-between gap-3 bg-white px-4 py-3 text-left text-xs font-semibold text-[#111827] hover:bg-slate-50 dark:bg-[#161616] dark:text-white dark:hover:bg-white/5"
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <Landmark className="h-4 w-4 shrink-0 text-[#1B9E00]" aria-hidden="true" />
                        <span className="truncate">
                          {activeProfile?.savedBankDetails
                            ? `Saved Bank: ${activeProfile.savedBankDetails.bankName} (${maskAccount(activeProfile.savedBankDetails.accountNumber)})`
                            : activeProfile?.savedUpiId
                              ? `Saved UPI: ${activeProfile.savedUpiId}`
                              : `Save & Withdraw (${userCountryMeta.name} Bank)`}
                        </span>
                      </span>
                      <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTab('resell')}
                      className="flex w-full cursor-pointer items-center justify-between gap-3 bg-white px-4 py-3 text-left text-xs font-semibold text-[#111827] hover:bg-slate-50 dark:bg-[#161616] dark:text-white dark:hover:bg-white/5"
                    >
                      <span className="flex items-center gap-2.5">
                        <TrendingUp className="h-4 w-4 text-[#0284C7]" aria-hidden="true" />
                        <span>Resell Margin History ({resellerOrders.length})</span>
                      </span>
                      <ChevronRight className="h-4 w-4 text-slate-400" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTab('reviews')}
                      className="flex w-full cursor-pointer items-center justify-between gap-3 bg-white px-4 py-3 text-left text-xs font-semibold text-[#111827] hover:bg-slate-50 dark:bg-[#161616] dark:text-white dark:hover:bg-white/5"
                    >
                      <span className="flex items-center gap-2.5">
                        <Star className="h-4 w-4 text-amber-500" aria-hidden="true" />
                        <span>Review History &amp; Rewards</span>
                      </span>
                      <ChevronRight className="h-4 w-4 text-slate-400" />
                    </button>
                    <button
                      type="button"
                      onClick={() => closeAndRun(onOpenOrders)}
                      className="flex w-full cursor-pointer items-center justify-between gap-3 bg-white px-4 py-3 text-left text-xs font-semibold text-[#111827] hover:bg-slate-50 dark:bg-[#161616] dark:text-white dark:hover:bg-white/5"
                    >
                      <span className="flex items-center gap-2.5">
                        <Package className="h-4 w-4 text-slate-600 dark:text-neutral-300" aria-hidden="true" />
                        <span>My Orders ({orders.length})</span>
                      </span>
                      <ChevronRight className="h-4 w-4 text-slate-400" />
                    </button>
                  </div>
                </div>
              )}

              {/* ========== TAB 2: WITHDRAW (COUNTRY-SPECIFIC BANK) ========== */}
              {activeTab === 'withdraw' && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-emerald-50 px-4 py-3 ring-1 ring-emerald-200 dark:bg-emerald-500/10 dark:ring-emerald-500/25">
                    <div>
                      <p className="text-[11px] font-semibold text-emerald-800 dark:text-emerald-300">
                        Withdrawable Wallet Balance
                      </p>
                      <p className="font-mono text-xl font-extrabold text-[#15803D] tabular-nums dark:text-emerald-300">
                        {formatMoney(balance, currency)}
                        {currency !== 'INR' && (
                          <span className="ml-2 text-xs font-semibold text-emerald-700/80 dark:text-emerald-300/80">
                            (₹{balance} INR)
                          </span>
                        )}
                      </p>
                    </div>
                    <span className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 text-[11px] font-bold text-[#15803D] ring-1 ring-emerald-200 dark:bg-black/30 dark:text-emerald-300 dark:ring-emerald-500/30">
                      <Clock className="h-3 w-3" aria-hidden="true" />
                      Paid in 24 hrs
                    </span>
                  </div>

                  <form
                    onSubmit={handleWithdraw}
                    className="space-y-3 rounded-xl bg-white p-4 ring-1 ring-slate-200 dark:bg-[#171717] dark:ring-white/12"
                  >
                    <div className="flex items-center gap-2">
                      <Building2 className="h-4 w-4 text-[#0284C7]" aria-hidden="true" />
                      <h3 className="text-sm font-bold text-[#111827] dark:text-white">
                        Country Bank Payout Details
                      </h3>
                    </div>

                    {/* Country selector */}
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label
                          htmlFor="wd-country"
                          className="mb-1 block text-[11px] font-bold text-slate-600 dark:text-neutral-300"
                        >
                          Bank Country
                        </label>
                        <select
                          id="wd-country"
                          value={payoutCountry}
                          onChange={(e) => {
                            const next = e.target.value;
                            setPayoutCountry(next);
                            setWdMsg(null);
                            if (next !== 'IN') setWdMethod('Bank');
                          }}
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-[#111827] focus:border-[#0284C7] focus:outline-none dark:border-white/20 dark:bg-[#111111] dark:text-white"
                        >
                          {COUNTRIES.map((c) => (
                            <option key={c.code} value={c.code}>
                              {c.name} ({c.currency})
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label
                          htmlFor="wd-amount"
                          className="mb-1 block text-[11px] font-bold text-slate-600 dark:text-neutral-300"
                        >
                          Amount in INR (min ₹{minWithdrawInr})
                        </label>
                        <input
                          id="wd-amount"
                          type="number"
                          min={minWithdrawInr}
                          max={Math.max(minWithdrawInr, balance)}
                          value={wdAmount}
                          onChange={(e) => setWdAmount(e.target.value)}
                          placeholder={`e.g. ${Math.max(minWithdrawInr, Math.min(balance, 500))}`}
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-[#111827] tabular-nums focus:border-[#0284C7] focus:outline-none dark:border-white/20 dark:bg-[#111111] dark:text-white"
                        />
                      </div>
                    </div>

                    {/* Quick amount buttons */}
                    {balance >= minWithdrawInr && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        {[
                          { label: '25%', val: Math.max(minWithdrawInr, Math.floor(balance * 0.25)) },
                          { label: '50%', val: Math.max(minWithdrawInr, Math.floor(balance * 0.5)) },
                          { label: `MAX (₹${balance})`, val: balance },
                        ].map((preset) => (
                          <button
                            key={preset.label}
                            type="button"
                            onClick={() => setWdAmount(String(preset.val))}
                            className="cursor-pointer rounded-md bg-slate-100 px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-200 dark:bg-white/10 dark:text-neutral-200 dark:hover:bg-white/15"
                          >
                            {preset.label}
                          </button>
                        ))}
                        {Number(wdAmount) > 0 && currency !== 'INR' && (
                          <span className="ml-auto text-[11px] font-semibold text-[#15803D] dark:text-emerald-400">
                            ≈ {formatMoney(Number(wdAmount), currency)}
                          </span>
                        )}
                      </div>
                    )}

                    {/* India supports UPI + Bank toggle */}
                    {bankConfig.supportsUpi && (
                      <div className="grid grid-cols-2 gap-1.5 pt-1">
                        {(['Bank', 'UPI'] as const).map((m) => (
                          <button
                            key={m}
                            type="button"
                            onClick={() => {
                              setWdMethod(m);
                              setWdMsg(null);
                            }}
                            className={`min-h-[38px] cursor-pointer rounded-lg text-xs font-bold transition-colors ${
                              effectiveMethod === m
                                ? 'bg-[#0284C7] text-white'
                                : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-white/10 dark:text-neutral-200'
                            }`}
                          >
                            {m === 'Bank' ? 'Bank Account (IFSC)' : 'Instant UPI ID'}
                          </button>
                        ))}
                      </div>
                    )}

                    {effectiveMethod === 'UPI' ? (
                      <div>
                        <label
                          htmlFor="wd-upi"
                          className="mb-1 block text-[11px] font-bold text-slate-600 dark:text-neutral-300"
                        >
                          UPI ID (India)
                        </label>
                        <input
                          id="wd-upi"
                          type="text"
                          value={upiId}
                          onChange={(e) => setUpiId(e.target.value)}
                          placeholder="e.g. yourname@okicici or 9876543210@ybl"
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-[#111827] focus:border-[#0284C7] focus:outline-none dark:border-white/20 dark:bg-[#111111] dark:text-white"
                        />
                        <p className="mt-1 text-[10px] text-slate-500 dark:text-neutral-400">
                          Supports Google Pay, PhonePe, Paytm, BHIM &amp; all Indian UPI apps.
                        </p>
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                        <div>
                          <label
                            htmlFor="wd-holder"
                            className="mb-1 block text-[11px] font-bold text-slate-600 dark:text-neutral-300"
                          >
                            Account Holder Name
                          </label>
                          <input
                            id="wd-holder"
                            type="text"
                            value={bankHolder}
                            onChange={(e) => setBankHolder(e.target.value)}
                            placeholder="Full name as on bank account"
                            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-[#111827] focus:border-[#0284C7] focus:outline-none dark:border-white/20 dark:bg-[#111111] dark:text-white"
                          />
                        </div>
                        <div>
                          <label
                            htmlFor="wd-bank-name"
                            className="mb-1 block text-[11px] font-bold text-slate-600 dark:text-neutral-300"
                          >
                            Bank Name
                          </label>
                          <input
                            id="wd-bank-name"
                            type="text"
                            value={bankName}
                            onChange={(e) => setBankName(e.target.value)}
                            placeholder={
                              payoutCountry === 'IN'
                                ? 'e.g. SBI, HDFC Bank'
                                : payoutCountry === 'BD'
                                  ? 'e.g. Dutch-Bangla, BRAC Bank'
                                  : 'e.g. Chase, Barclays, Emirates NBD'
                            }
                            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-[#111827] focus:border-[#0284C7] focus:outline-none dark:border-white/20 dark:bg-[#111111] dark:text-white"
                          />
                        </div>
                        <div>
                          <label
                            htmlFor="wd-acc-no"
                            className="mb-1 block text-[11px] font-bold text-slate-600 dark:text-neutral-300"
                          >
                            {bankConfig.accountLabel}
                          </label>
                          <input
                            id="wd-acc-no"
                            type="text"
                            value={bankAccNo}
                            onChange={(e) => setBankAccNo(e.target.value)}
                            placeholder={bankConfig.accountPlaceholder}
                            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-[#111827] focus:border-[#0284C7] focus:outline-none dark:border-white/20 dark:bg-[#111111] dark:text-white"
                          />
                          <p className="mt-0.5 text-[10px] text-slate-500 dark:text-neutral-400">
                            {bankConfig.accountHint}
                          </p>
                        </div>
                        <div>
                          <label
                            htmlFor="wd-acc-confirm"
                            className="mb-1 block text-[11px] font-bold text-slate-600 dark:text-neutral-300"
                          >
                            Confirm Account / IBAN
                          </label>
                          <input
                            id="wd-acc-confirm"
                            type="text"
                            value={bankAccConfirm}
                            onChange={(e) => setBankAccConfirm(e.target.value)}
                            placeholder="Re-enter account number"
                            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-[#111827] focus:border-[#0284C7] focus:outline-none dark:border-white/20 dark:bg-[#111111] dark:text-white"
                          />
                        </div>
                        <div className={bankConfig.supportsUpi ? '' : 'sm:col-span-2'}>
                          <label
                            htmlFor="wd-code"
                            className="mb-1 block text-[11px] font-bold text-slate-600 dark:text-neutral-300"
                          >
                            {bankConfig.codeLabel}
                          </label>
                          <input
                            id="wd-code"
                            type="text"
                            value={bankCode}
                            onChange={(e) => setBankCode(e.target.value.toUpperCase())}
                            placeholder={bankConfig.codePlaceholder}
                            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs uppercase text-[#111827] focus:border-[#0284C7] focus:outline-none dark:border-white/20 dark:bg-[#111111] dark:text-white"
                          />
                          <p className="mt-0.5 text-[10px] text-slate-500 dark:text-neutral-400">
                            {bankConfig.codeHint}
                          </p>
                        </div>
                        {bankConfig.supportsUpi && (
                          <div>
                            <label
                              htmlFor="wd-upi-opt"
                              className="mb-1 block text-[11px] font-bold text-slate-600 dark:text-neutral-300"
                            >
                              Optional UPI ID (faster backup)
                            </label>
                            <input
                              id="wd-upi-opt"
                              type="text"
                              value={upiId}
                              onChange={(e) => setUpiId(e.target.value)}
                              placeholder="name@okicici (optional)"
                              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-[#111827] focus:border-[#0284C7] focus:outline-none dark:border-white/20 dark:bg-[#111111] dark:text-white"
                            />
                          </div>
                        )}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 text-[11px] text-slate-600 ring-1 ring-slate-200 dark:bg-white/5 dark:text-neutral-300 dark:ring-white/10">
                      <span className="flex items-center gap-1.5">
                        <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#1B9E00]" aria-hidden="true" />
                        <span>
                          One bank account / UPI ID can only be linked to <strong>one</strong> account on this website.
                        </span>
                      </span>
                    </div>

                    <label className="flex cursor-pointer items-center gap-2 pt-0.5 text-[11px] text-slate-600 dark:text-neutral-300">
                      <input
                        type="checkbox"
                        checked={saveDetails}
                        onChange={(e) => setSaveDetails(e.target.checked)}
                        className="h-3.5 w-3.5 rounded accent-[#1B9E00]"
                      />
                      <span>Save these bank details to my profile for future withdrawals</span>
                    </label>

                    {wdMsg && (
                      <p
                        className={`rounded-lg px-3 py-2 text-xs font-medium ${
                          wdMsg.type === 'ok'
                            ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300'
                            : 'bg-red-50 text-red-700 dark:bg-red-500/15 dark:text-red-300'
                        }`}
                      >
                        {wdMsg.text}
                      </p>
                    )}

                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <button
                        type="button"
                        onClick={() => void handleSaveBankToProfile()}
                        disabled={savingBank || wdSubmitting}
                        className="flex min-h-[42px] w-full cursor-pointer items-center justify-center gap-2 rounded-full border border-[#0284C7] bg-sky-50 px-4 py-2 text-xs font-bold text-[#0284C7] transition-colors hover:bg-sky-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-[#29B6F6]/60 dark:bg-sky-500/15 dark:text-[#29B6F6] dark:hover:bg-sky-500/25"
                      >
                        <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                        <span>
                          {savingBank ? 'Saving to Profile...' : 'Save Bank Details'}
                        </span>
                      </button>

                      <button
                        type="submit"
                        disabled={wdSubmitting || savingBank || balance < minWithdrawInr}
                        className="flex min-h-[42px] w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-[#1B9E00] px-5 py-2 text-xs font-bold text-white hover:bg-[#158000] disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <Landmark className="h-4 w-4" aria-hidden="true" />
                        <span>
                          {wdSubmitting
                            ? 'Submitting...'
                            : `Withdraw (${bankConfig.countryName})`}
                        </span>
                      </button>
                    </div>
                  </form>

                  {/* Withdrawal History */}
                  <div>
                    <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-neutral-400">
                      Withdrawal History ({withdrawals.length})
                    </h3>
                    {withdrawals.length === 0 ? (
                      <p className="mt-2 rounded-xl border border-dashed border-slate-300 p-4 text-center text-xs text-slate-500 dark:border-white/15 dark:text-neutral-400">
                        No withdrawal requests yet.
                      </p>
                    ) : (
                      <ul className="mt-2 space-y-2">
                        {withdrawals.map((w) => (
                          <li
                            key={w.id}
                            className="rounded-xl bg-slate-50 px-3.5 py-3 text-xs ring-1 ring-slate-200 dark:bg-white/5 dark:ring-white/10"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <p className="font-mono font-bold text-[#111827] dark:text-white">
                                  {formatMoney(w.amountInr, currency)} · {w.payoutMethod}
                                  {w.country ? ` (${w.country})` : ''}
                                </p>
                                <p className="mt-0.5 break-words text-[11px] text-slate-600 dark:text-neutral-300">
                                  {w.bankDetails
                                    ? `${w.bankDetails.bankAccountHolder} · ${w.bankDetails.bankName} · ${maskAccount(w.bankDetails.accountNumber)} (${w.bankDetails.ifscCode})`
                                    : w.payoutDetails}
                                </p>
                                <p className="mt-0.5 text-[10px] text-slate-500 dark:text-neutral-400">
                                  {formatDateShort(w.createdAt)}
                                  {w.adminNote ? ` · Note: ${w.adminNote}` : ''}
                                </p>
                              </div>
                              <span
                                className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-bold ${
                                  w.status === 'Paid'
                                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300'
                                    : w.status === 'Rejected'
                                      ? 'bg-red-100 text-red-700 dark:bg-red-500/20 dark:text-red-300'
                                      : 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300'
                                }`}
                              >
                                {w.status}
                              </span>
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              )}

              {/* ========== TAB 3: RESELL HISTORY ========== */}
              {activeTab === 'resell' && (
                <div className="space-y-4">
                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div className="rounded-xl bg-emerald-50 p-3 ring-1 ring-emerald-200 dark:bg-emerald-500/10 dark:ring-emerald-500/25">
                      <p className="text-[10px] font-semibold text-emerald-800 dark:text-emerald-300">
                        Credited Profit
                      </p>
                      <p className="mt-0.5 font-mono text-sm font-extrabold text-[#15803D] dark:text-emerald-300">
                        {formatMoney(resellerStats.credited, currency)}
                      </p>
                    </div>
                    <div className="rounded-xl bg-sky-50 p-3 ring-1 ring-sky-200 dark:bg-sky-500/10 dark:ring-sky-500/25">
                      <p className="text-[10px] font-semibold text-[#0284C7] dark:text-[#29B6F6]">
                        7-Day Hold
                      </p>
                      <p className="mt-0.5 font-mono text-sm font-extrabold text-[#0284C7] dark:text-[#29B6F6]">
                        {formatMoney(resellerStats.pending, currency)}
                      </p>
                    </div>
                    <div className="rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200 dark:bg-white/5 dark:ring-white/10">
                      <p className="text-[10px] font-semibold text-slate-600 dark:text-neutral-300">
                        Total Orders
                      </p>
                      <p className="mt-0.5 font-mono text-sm font-extrabold text-[#111827] dark:text-white">
                        {resellerOrders.length}
                      </p>
                    </div>
                  </div>

                  {resellerOrders.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-slate-300 p-6 text-center dark:border-white/15">
                      <TrendingUp className="mx-auto h-7 w-7 text-emerald-600" aria-hidden="true" />
                      <p className="mt-2 text-xs font-bold text-[#111827] dark:text-white">
                        No resell orders yet
                      </p>
                      <p className="mx-auto mt-1 max-w-xs text-[11px] text-slate-500 dark:text-neutral-400">
                        Open any product, add your own margin, and share the resell link with customers. Your profit is added to your wallet 7 days after delivery!
                      </p>
                    </div>
                  ) : (
                    <ul className="space-y-2.5">
                      {resellerOrders.map((rs) => {
                        const eligibleDateStr = formatDateShort(rs.eligibleAt);
                        const eligibleMs = rs.eligibleAt ? Date.parse(rs.eligibleAt) : 0;
                        const daysLeft =
                          eligibleMs > 0
                            ? Math.max(0, Math.ceil((eligibleMs - Date.now()) / 86400_000))
                            : null;
                        const statusLabel =
                          rs.status === 'Credited'
                            ? 'Credited to Wallet'
                            : rs.status === 'Cancelled'
                              ? 'Cancelled'
                              : rs.status === 'Processing'
                                ? daysLeft === 0
                                  ? 'Ready to Credit'
                                  : `7-Day Hold (${daysLeft}d left · ${eligibleDateStr})`
                                : 'Pending Delivery';
                        return (
                          <li
                            key={rs.id}
                            className="rounded-xl bg-slate-50 p-3.5 text-xs ring-1 ring-slate-200 dark:bg-white/5 dark:ring-white/10"
                          >
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0">
                                <p className="truncate font-bold text-[#111827] dark:text-white">
                                  {rs.productName}
                                </p>
                                <p className="mt-0.5 text-[11px] text-slate-600 dark:text-neutral-300">
                                  Order {rs.orderNumber} · Qty {rs.quantity}
                                  {rs.variant ? ` · ${rs.variant}` : ''}
                                </p>
                                <p className="mt-0.5 text-[10px] text-slate-500 dark:text-neutral-400">
                                  {rs.buyerName ? `Buyer: ${rs.buyerName} · ` : ''}
                                  Margin: {formatMoney(rs.marginPerUnitInr, currency)}/unit · {statusLabel}
                                </p>
                              </div>
                              <span
                                className={`shrink-0 rounded-full px-2.5 py-1 font-mono text-[11px] font-bold ${
                                  rs.status === 'Credited'
                                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300'
                                    : rs.status === 'Processing'
                                      ? 'bg-sky-100 text-[#0284C7] dark:bg-sky-500/20 dark:text-[#29B6F6]'
                                      : rs.status === 'Cancelled'
                                        ? 'bg-red-100 text-red-700 dark:bg-red-500/20 dark:text-red-300'
                                        : 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300'
                                }`}
                              >
                                +{formatMoney(rs.totalMarginInr, currency)}
                              </span>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              )}

              {/* ========== TAB 4: REFER HISTORY ========== */}
              {activeTab === 'refer' && (
                <div className="space-y-4">
                  {/* How It Works */}
                  <div className="grid grid-cols-3 gap-2 text-center text-[11px]">
                    <div className="rounded-xl bg-amber-50 p-2.5 ring-1 ring-amber-200 dark:bg-amber-500/10 dark:ring-amber-500/30">
                      <p className="font-bold text-amber-800 dark:text-amber-300">1. Pending</p>
                      <p className="mt-0.5 text-slate-600 dark:text-neutral-300">Friend signs in</p>
                    </div>
                    <div className="rounded-xl bg-sky-50 p-2.5 ring-1 ring-sky-200 dark:bg-sky-500/10 dark:ring-sky-500/30">
                      <p className="font-bold text-[#0284C7] dark:text-[#29B6F6]">2. Processing</p>
                      <p className="mt-0.5 text-slate-600 dark:text-neutral-300">1st order placed</p>
                    </div>
                    <div className="rounded-xl bg-emerald-50 p-2.5 ring-1 ring-emerald-200 dark:bg-emerald-500/10 dark:ring-emerald-500/30">
                      <p className="font-bold text-[#15803D] dark:text-emerald-300">
                        3. +{formatMoney(rewardInr, currency)}
                      </p>
                      <p className="mt-0.5 text-slate-600 dark:text-neutral-300">7d after delivery</p>
                    </div>
                  </div>

                  {/* Share box */}
                  <div className="rounded-xl bg-slate-50 p-4 ring-1 ring-slate-200 dark:bg-white/5 dark:ring-white/10">
                    <p className="text-xs font-bold text-[#111827] dark:text-white">
                      Your Referral Share Link
                    </p>
                    <div className="mt-2 flex items-center gap-2">
                      <input
                        type="text"
                        readOnly
                        value={referralLink}
                        aria-label="Your referral link"
                        className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-[11px] text-[#111827] dark:border-white/20 dark:bg-[#1A1A1A] dark:text-white"
                      />
                      <button
                        type="button"
                        onClick={handleCopy}
                        className="inline-flex min-h-[38px] shrink-0 cursor-pointer items-center gap-1 rounded-lg bg-[#111827] px-3 py-2 text-xs font-semibold text-white hover:bg-black dark:bg-white dark:text-black"
                      >
                        {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                        {copied ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                    <a
                      href={whatsappShareUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-2.5 flex min-h-[42px] w-full items-center justify-center gap-2 rounded-full bg-[#1B9E00] px-4 py-2 text-xs font-bold text-white hover:bg-[#158000]"
                    >
                      <MessageCircle className="h-4 w-4" aria-hidden="true" />
                      <span>Share on WhatsApp &amp; Earn {formatMoney(rewardInr, currency)}</span>
                    </a>
                  </div>

                  {/* Referral History List */}
                  <div>
                    <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-neutral-400">
                      Referral History ({referrals.length})
                    </h3>
                    {referrals.length === 0 ? (
                      <p className="mt-2 rounded-xl border border-dashed border-slate-300 p-4 text-center text-xs text-slate-500 dark:border-white/15 dark:text-neutral-400">
                        No referrals yet. Share your link to start earning {formatMoney(rewardInr, currency)} per friend!
                      </p>
                    ) : (
                      <ul className="mt-2 space-y-2">
                        {referrals.map((r) => {
                          const deliveredMs = r.orderDeliveredAt ? new Date(r.orderDeliveredAt).getTime() : 0;
                          const daysLeft =
                            deliveredMs > 0
                              ? Math.max(0, Math.ceil((deliveredMs + 7 * 86400_000 - Date.now()) / 86400_000))
                              : null;
                          return (
                            <li
                              key={r.id}
                              className="flex items-center justify-between gap-3 rounded-xl bg-slate-50 px-3.5 py-2.5 text-xs ring-1 ring-slate-200 dark:bg-white/5 dark:ring-white/10"
                            >
                              <div className="min-w-0">
                                <p className="truncate font-semibold text-[#111827] dark:text-white">
                                  {r.referredName || 'Referred Friend'}
                                </p>
                                <p className="text-[11px] text-slate-500 dark:text-neutral-400">
                                  {r.status === 'Pending'
                                    ? 'Signed in — waiting for 1st order'
                                    : r.status === 'Processing'
                                      ? r.orderDeliveredAt
                                        ? daysLeft === 0
                                          ? '7 days complete — ready to credit!'
                                          : `Delivered — ${daysLeft}d left to unlock`
                                        : `Order ${r.orderNumber || ''} in progress`
                                      : `Credited to wallet · ${formatDateShort(r.creditedAt || r.updatedAt)}`}
                                </p>
                              </div>
                              <span
                                className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-bold ${
                                  r.status === 'Completed'
                                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300'
                                    : r.status === 'Processing'
                                      ? 'bg-sky-100 text-[#0284C7] dark:bg-sky-500/20 dark:text-[#29B6F6]'
                                      : 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300'
                                }`}
                              >
                                {r.status} · {formatMoney(r.rewardAmountInr, currency)}
                              </span>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                </div>
              )}

              {/* ========== TAB 5: MY REVIEW HISTORY ========== */}
              {activeTab === 'reviews' && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between gap-2 rounded-xl bg-amber-50 px-4 py-3 ring-1 ring-amber-200 dark:bg-amber-500/10 dark:ring-amber-500/25">
                    <div>
                      <p className="text-xs font-bold text-amber-900 dark:text-amber-200">
                        Your Review History ({myReviews.length})
                      </p>
                      <p className="text-[11px] text-amber-800/80 dark:text-amber-300/80">
                        Earned from reviews: {formatMoney(reviewEarnedInr, currency)} · Upload 3–5 photos or 5–15s video to earn +{formatMoney(reviewRewardInr, currency)}!
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void loadMyReviews()}
                      className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full bg-white text-amber-700 ring-1 ring-amber-200 hover:bg-amber-100 dark:bg-black/30 dark:text-amber-300"
                      aria-label="Refresh review history"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${reviewsLoading ? 'animate-spin' : ''}`} />
                    </button>
                  </div>

                  {reviewsLoading && !reviewsLoaded ? (
                    <p className="py-8 text-center text-xs text-slate-500 dark:text-neutral-400">
                      Loading your review history...
                    </p>
                  ) : myReviews.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-slate-300 p-6 text-center dark:border-white/15">
                      <Star className="mx-auto h-7 w-7 text-amber-500" aria-hidden="true" />
                      <p className="mt-2 text-xs font-bold text-[#111827] dark:text-white">
                        No reviews submitted yet
                      </p>
                      <p className="mx-auto mt-1 max-w-xs text-[11px] text-slate-500 dark:text-neutral-400">
                        Review any product with 3–5 photos or a short video (5–15 sec) to earn wallet rewards!
                      </p>
                    </div>
                  ) : (
                    <ul className="space-y-2.5">
                      {myReviews.map((rev) => {
                        const prod = productById.get(rev.productId);
                        const thumb = prod?.images?.[0] || prod?.imageUrl;
                        return (
                          <li
                            key={`${rev.productId}-${rev.id}`}
                            className="rounded-xl bg-slate-50 p-3.5 text-xs ring-1 ring-slate-200 dark:bg-white/5 dark:ring-white/10"
                          >
                            <div className="flex items-start gap-3">
                              {thumb ? (
                                <img
                                  src={thumb}
                                  alt={prod?.name || 'Product'}
                                  className="h-12 w-12 shrink-0 rounded-lg object-cover ring-1 ring-slate-200 dark:ring-white/10"
                                />
                              ) : (
                                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-slate-200 text-slate-500 dark:bg-white/10">
                                  <Package className="h-5 w-5" aria-hidden="true" />
                                </div>
                              )}
                              <div className="min-w-0 flex-1">
                                <div className="flex items-start justify-between gap-2">
                                  <p className="truncate font-bold text-[#111827] dark:text-white">
                                    {prod?.name || `Product ${rev.productId}`}
                                  </p>
                                  {rev.rewardCredited && (
                                    <span className="shrink-0 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300">
                                      +{formatMoney(rev.rewardAmountInr || reviewRewardInr, currency)}
                                    </span>
                                  )}
                                </div>
                                <div className="mt-1 flex items-center gap-1">
                                  {[1, 2, 3, 4, 5].map((n) => (
                                    <Star
                                      key={n}
                                      className={`h-3.5 w-3.5 ${
                                        n <= rev.rating
                                          ? 'fill-amber-400 text-amber-400'
                                          : 'text-slate-300 dark:text-neutral-600'
                                      }`}
                                      aria-hidden="true"
                                    />
                                  ))}
                                  <span className="ml-1 text-[10px] text-slate-500 dark:text-neutral-400">
                                    {formatDateShort(rev.createdAt)}
                                    {rev.mediaType === 'video'
                                      ? ' · Video'
                                      : rev.mediaUrls?.length
                                        ? ` · ${rev.mediaUrls.length} photos`
                                        : ''}
                                  </span>
                                </div>
                                <p className="mt-1.5 text-[11px] leading-relaxed text-slate-700 dark:text-neutral-300">
                                  {rev.comment}
                                </p>
                                {prod && onOpenProduct && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      onClose();
                                      onOpenProduct(prod);
                                    }}
                                    className="mt-2 inline-flex cursor-pointer items-center gap-1 text-[11px] font-bold text-[#0284C7] hover:underline dark:text-[#29B6F6]"
                                  >
                                    <span>View Product</span>
                                    <ArrowRight className="h-3 w-3" aria-hidden="true" />
                                  </button>
                                )}
                              </div>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              )}

              {/* ========== TAB 6: MORE (ORDERS, WISHLIST, SUPPORT, ACCOUNT) ========== */}
              {activeTab === 'more' && (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => closeAndRun(onOpenOrders)}
                      className="flex cursor-pointer items-center gap-3 rounded-xl bg-slate-50 p-3.5 text-left ring-1 ring-slate-200 hover:bg-slate-100 dark:bg-white/5 dark:ring-white/10 dark:hover:bg-white/10"
                    >
                      <Package className="h-5 w-5 shrink-0 text-[#0284C7]" aria-hidden="true" />
                      <div>
                        <p className="text-xs font-bold text-[#111827] dark:text-white">My Orders</p>
                        <p className="text-[11px] text-slate-500 dark:text-neutral-400">
                          {orders.length} order(s)
                        </p>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => closeAndRun(onOpenWishlist)}
                      className="flex cursor-pointer items-center gap-3 rounded-xl bg-slate-50 p-3.5 text-left ring-1 ring-slate-200 hover:bg-slate-100 dark:bg-white/5 dark:ring-white/10 dark:hover:bg-white/10"
                    >
                      <Heart className="h-5 w-5 shrink-0 text-[#E51926]" aria-hidden="true" />
                      <div>
                        <p className="text-xs font-bold text-[#111827] dark:text-white">Wishlist</p>
                        <p className="text-[11px] text-slate-500 dark:text-neutral-400">
                          {wishlistCount} saved
                        </p>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => closeAndRun(onOpenPolicies)}
                      className="flex cursor-pointer items-center gap-3 rounded-xl bg-slate-50 p-3.5 text-left ring-1 ring-slate-200 hover:bg-slate-100 dark:bg-white/5 dark:ring-white/10 dark:hover:bg-white/10"
                    >
                      <FileText className="h-5 w-5 shrink-0 text-slate-600 dark:text-neutral-300" aria-hidden="true" />
                      <div>
                        <p className="text-xs font-bold text-[#111827] dark:text-white">Policies</p>
                        <p className="text-[11px] text-slate-500 dark:text-neutral-400">
                          Shipping &amp; refunds
                        </p>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => closeAndRun(onOpenSupport)}
                      className="flex cursor-pointer items-center gap-3 rounded-xl bg-slate-50 p-3.5 text-left ring-1 ring-slate-200 hover:bg-slate-100 dark:bg-white/5 dark:ring-white/10 dark:hover:bg-white/10"
                    >
                      <HelpCircle className="h-5 w-5 shrink-0 text-emerald-600" aria-hidden="true" />
                      <div>
                        <p className="text-xs font-bold text-[#111827] dark:text-white">Support</p>
                        <p className="text-[11px] text-slate-500 dark:text-neutral-400">
                          WhatsApp &amp; email
                        </p>
                      </div>
                    </button>
                  </div>

                  {/* Recent Orders preview */}
                  {orders.length > 0 && (
                    <div>
                      <div className="flex items-center justify-between">
                        <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-neutral-400">
                          Recent Orders
                        </h3>
                        <button
                          type="button"
                          onClick={() => closeAndRun(onOpenOrders)}
                          className="cursor-pointer text-[11px] font-bold text-[#0284C7] hover:underline dark:text-[#29B6F6]"
                        >
                          See All
                        </button>
                      </div>
                      <ul className="mt-2 space-y-2">
                        {orders.slice(0, 5).map((ord) => (
                          <li
                            key={ord.orderNumber}
                            className="flex items-center justify-between gap-3 rounded-xl bg-slate-50 px-3.5 py-2.5 text-xs ring-1 ring-slate-200 dark:bg-white/5 dark:ring-white/10"
                          >
                            <div className="min-w-0">
                              <p className="truncate font-mono font-bold text-[#111827] dark:text-white">
                                {ord.orderNumber}
                              </p>
                              <p className="text-[11px] text-slate-500 dark:text-neutral-400">
                                {formatDateShort(ord.createdAt)} · {ord.fulfillmentStatus || 'Confirmed'}
                              </p>
                            </div>
                            <span className="shrink-0 font-mono font-bold text-[#15803D] dark:text-emerald-400">
                              {formatMoney(ord.totalInr, currency)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {isAdmin && onOpenAdmin && (
                    <button
                      type="button"
                      onClick={() => closeAndRun(onOpenAdmin)}
                      className="flex min-h-[42px] w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-emerald-50 px-4 py-2 text-xs font-bold text-[#15803D] ring-1 ring-emerald-200 hover:bg-emerald-100 dark:bg-emerald-500/15 dark:text-emerald-300 dark:ring-emerald-500/30"
                    >
                      <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                      <span>Open Admin Panel</span>
                    </button>
                  )}

                  {onSignOut && (
                    <button
                      type="button"
                      onClick={() => closeAndRun(onSignOut)}
                      className="flex min-h-[42px] w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-red-200 bg-red-50/70 px-4 py-2 text-xs font-bold text-red-600 hover:bg-red-100 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-400 dark:hover:bg-red-500/20"
                    >
                      <LogOut className="h-4 w-4" aria-hidden="true" />
                      <span>Sign Out ({currentUser.email})</span>
                    </button>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
