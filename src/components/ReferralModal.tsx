import { FormEvent, useEffect, useState } from 'react';
import {
  Check,
  Clock,
  Copy,
  Gift,
  MessageCircle,
  RefreshCw,
  TrendingUp,
  Wallet,
  X,
} from 'lucide-react';
import { formatMoney } from '../catalog/pricing';
import type { User } from '../lib/firebase';
import {
  createWithdrawalRequest,
  fetchMyReferrals,
  fetchMyResellerOrders,
  fetchMyWithdrawals,
  fetchWallet,
} from '../lib/firestoreStore';
import type {
  CurrencyCode,
  ReferralRecord,
  ResellerOrderRecord,
  StoreSettings,
  WalletRecord,
  WithdrawalRequest,
} from '../types';

interface ReferralModalProps {
  open: boolean;
  currentUser: User | null;
  settings: StoreSettings;
  currency: CurrencyCode;
  wallet: WalletRecord | null;
  onWalletUpdated: (next: WalletRecord | null) => void;
  onSignIn: () => void;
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

export function ReferralModal({
  open,
  currentUser,
  settings,
  currency,
  wallet,
  onWalletUpdated,
  onSignIn,
  onClose,
}: ReferralModalProps) {
  const [referrals, setReferrals] = useState<ReferralRecord[]>([]);
  const [resellerOrders, setResellerOrders] = useState<ResellerOrderRecord[]>([]);
  const [withdrawals, setWithdrawals] = useState<WithdrawalRequest[]>([]);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);

  const rewardInr = Math.max(0, Number(settings.referralRewardInr ?? 50));
  const minWithdrawInr = Math.max(1, Number(settings.minWithdrawalInr ?? 50));
  const reviewRewardInr = Math.max(0, Number(settings.reviewMediaRewardInr ?? 10));

  const [wdAmount, setWdAmount] = useState('');
  const [wdMethod, setWdMethod] = useState<'UPI' | 'Bank'>('UPI');
  const [wdDetails, setWdDetails] = useState('');
  const [wdSubmitting, setWdSubmitting] = useState(false);
  const [wdMsg, setWdMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const loadData = async () => {
    if (!currentUser) return;
    setLoading(true);
    try {
      const [w, refs, resellers, wds] = await Promise.all([
        fetchWallet(currentUser.uid),
        fetchMyReferrals(),
        fetchMyResellerOrders(),
        fetchMyWithdrawals(),
      ]);
      onWalletUpdated(w);
      setReferrals(refs);
      setResellerOrders(resellers);
      setWithdrawals(wds);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!open || !currentUser) return;
    void loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, currentUser?.uid]);

  if (!open) return null;

  const referralLink = currentUser ? buildReferralLink(currentUser.uid) : '';
  const balance = wallet?.balanceInr || 0;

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

  const handleWithdraw = async (e: FormEvent) => {
    e.preventDefault();
    setWdMsg(null);
    const amt = Math.round(Number(wdAmount) || 0);
    if (amt < minWithdrawInr) {
      setWdMsg({ type: 'err', text: `Minimum withdrawal is ${formatMoney(minWithdrawInr, currency)} (₹${minWithdrawInr}).` });
      return;
    }
    if (amt > balance) {
      setWdMsg({ type: 'err', text: `You only have ${formatMoney(balance, currency)} (₹${balance}) available in your wallet.` });
      return;
    }
    if (wdDetails.trim().length < 5) {
      setWdMsg({
        type: 'err',
        text: wdMethod === 'UPI' ? 'Enter a valid UPI ID (e.g. name@upi).' : 'Enter bank name, A/C number & IFSC.',
      });
      return;
    }
    setWdSubmitting(true);
    const res = await createWithdrawalRequest({
      amountInr: amt,
      payoutMethod: wdMethod,
      payoutDetails: wdDetails,
    });
    setWdSubmitting(false);
    if (!res.ok) {
      setWdMsg({ type: 'err', text: res.error || 'Could not submit withdrawal request.' });
      return;
    }
    if (res.wallet) onWalletUpdated(res.wallet);
    if (res.request) setWithdrawals((prev) => [res.request!, ...prev]);
    setWdAmount('');
    setWdDetails('');
    setWdMsg({
      type: 'ok',
      text: `Withdrawal of ₹${amt} requested! Admin will pay within 24 hours.`,
    });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Refer and Earn"
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/65 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl ring-1 ring-slate-200 sm:rounded-2xl sm:p-6 dark:bg-[#121212] dark:ring-white/15"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-4 dark:border-white/10">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300">
              <Gift className="h-6 w-6" aria-hidden="true" />
            </div>
            <div>
              <h2 className="font-display text-xl font-bold text-[#111827] dark:text-white">
                Refer &amp; Earn {formatMoney(rewardInr, currency)}
              </h2>
              <p className="text-xs text-slate-600 dark:text-neutral-400">
                Earn {formatMoney(rewardInr, currency)} per referral + {formatMoney(reviewRewardInr, currency)} per photo/video review!
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Refer and Earn"
            className="cursor-pointer rounded-full p-2 text-slate-500 hover:bg-slate-100 hover:text-[#111827] dark:text-neutral-400 dark:hover:bg-white/10 dark:hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* How It Works */}
        <div className="mt-4 grid grid-cols-3 gap-2 text-center text-[11px] sm:text-xs">
          <div className="rounded-xl bg-amber-50 p-2.5 ring-1 ring-amber-200 dark:bg-amber-500/10 dark:ring-amber-500/30">
            <p className="font-bold text-amber-800 dark:text-amber-300">1. Pending</p>
            <p className="mt-0.5 text-slate-600 dark:text-neutral-300">Friend signs in via link</p>
          </div>
          <div className="rounded-xl bg-sky-50 p-2.5 ring-1 ring-sky-200 dark:bg-sky-500/10 dark:ring-sky-500/30">
            <p className="font-bold text-[#0284C7] dark:text-[#29B6F6]">2. Processing</p>
            <p className="mt-0.5 text-slate-600 dark:text-neutral-300">Places 1st order</p>
          </div>
          <div className="rounded-xl bg-emerald-50 p-2.5 ring-1 ring-emerald-200 dark:bg-emerald-500/10 dark:ring-emerald-500/30">
            <p className="font-bold text-[#15803D] dark:text-emerald-300">3. +{formatMoney(rewardInr, currency)}</p>
            <p className="mt-0.5 text-slate-600 dark:text-neutral-300">7 days after delivery</p>
          </div>
        </div>

        {!currentUser ? (
          <div className="mt-6 rounded-2xl bg-slate-50 p-6 text-center ring-1 ring-slate-200 dark:bg-white/5 dark:ring-white/10">
            <p className="text-sm font-semibold text-[#111827] dark:text-white">
              Sign in with Google to get your personal referral link &amp; wallet
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-neutral-400">
              Use earned rupees to buy products or withdraw directly to UPI/Bank within 24 hours.
            </p>
            <button
              type="button"
              onClick={onSignIn}
              className="mt-4 inline-flex min-h-[44px] cursor-pointer items-center justify-center rounded-full bg-[#1B9E00] px-6 py-2.5 text-sm font-bold text-white hover:bg-[#158000]"
            >
              Sign in with Google
            </button>
          </div>
        ) : (
          <div className="mt-5 space-y-5">
            {/* Wallet Balance Card */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-gradient-to-r from-[#15803D] to-[#1B9E00] p-4 text-white shadow-sm">
              <div>
                <p className="flex items-center gap-1.5 text-xs font-semibold text-white/90">
                  <Wallet className="h-4 w-4" aria-hidden="true" />
                  <span>Wallet Balance</span>
                </p>
                <p className="mt-1 font-mono text-2xl font-extrabold tabular-nums">
                  {formatMoney(balance, currency)}
                </p>
                <p className="mt-0.5 text-[11px] text-white/85">
                  Earned: {formatMoney(wallet?.totalEarnedInr || 0, currency)} · Withdrawn: {formatMoney(wallet?.totalWithdrawnInr || 0, currency)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void loadData()}
                className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-full bg-white/20 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-white/30"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
                Refresh
              </button>
            </div>

            {/* Share Referral Link */}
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

            {/* Withdraw Form */}
            <form
              onSubmit={handleWithdraw}
              className="rounded-xl bg-white p-4 ring-1 ring-slate-200 dark:bg-[#181818] dark:ring-white/12"
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-bold text-[#111827] dark:text-white">
                  Withdraw Wallet Balance
                </p>
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                  <Clock className="h-3 w-3" />
                  Paid within 24 hrs
                </span>
              </div>
              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-neutral-400">
                Minimum withdrawal: {formatMoney(minWithdrawInr, currency)}{currency !== 'INR' ? ` (₹${minWithdrawInr} INR)` : ''}. You can also spend wallet balance directly at Checkout.
              </p>

              <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <input
                  type="number"
                  min={minWithdrawInr}
                  max={Math.max(minWithdrawInr, balance)}
                  value={wdAmount}
                  onChange={(e) => setWdAmount(e.target.value)}
                  placeholder={`Amount in INR (min ₹${minWithdrawInr})`}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-[#111827] tabular-nums dark:border-white/15 dark:bg-[#121212] dark:text-white"
                />
                <div className="grid grid-cols-2 gap-1.5">
                  {(['UPI', 'Bank'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setWdMethod(m)}
                      className={`min-h-[36px] cursor-pointer rounded-lg text-xs font-bold transition-colors ${
                        wdMethod === m
                          ? 'bg-[#0284C7] text-white'
                          : 'bg-slate-100 text-slate-700 dark:bg-white/10 dark:text-neutral-200'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
                <input
                  type="text"
                  value={wdDetails}
                  onChange={(e) => setWdDetails(e.target.value)}
                  placeholder={
                    wdMethod === 'UPI'
                      ? 'Enter UPI ID (e.g. yourname@okicici)'
                      : 'Name, Bank Name, Account No., IFSC'
                  }
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-[#111827] sm:col-span-2 dark:border-white/15 dark:bg-[#121212] dark:text-white"
                />
              </div>

              {wdMsg && (
                <p
                  className={`mt-2 text-xs font-medium ${
                    wdMsg.type === 'ok'
                      ? 'text-emerald-700 dark:text-emerald-300'
                      : 'text-red-600 dark:text-red-400'
                  }`}
                >
                  {wdMsg.text}
                </p>
              )}

              <button
                type="submit"
                disabled={wdSubmitting || balance < minWithdrawInr}
                className="mt-3 flex min-h-[40px] w-full cursor-pointer items-center justify-center rounded-full bg-[#111827] px-4 py-2 text-xs font-bold text-white hover:bg-black disabled:cursor-not-allowed disabled:opacity-50 dark:bg-white dark:text-black"
              >
                {wdSubmitting ? 'Submitting...' : `Request Withdraw (Min ${formatMoney(minWithdrawInr, currency)})`}
              </button>
            </form>

            {/* Referral History */}
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-neutral-400">
                My Referrals ({referrals.length})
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
                                : 'Credited to wallet!'}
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

            {/* Reseller Margin Orders (7-Day Post-Delivery Wallet Credit) */}
            <div>
              <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-neutral-400">
                <TrendingUp className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                <span>Reseller Margin Orders ({resellerOrders.length})</span>
              </h3>
              {resellerOrders.length === 0 ? (
                <p className="mt-2 rounded-xl border border-dashed border-slate-300 p-4 text-center text-xs text-slate-500 dark:border-white/15 dark:text-neutral-400">
                  No reseller orders yet. Open any product, add your margin, and share the link or order for a customer — profit unlocks in your wallet 7 days after delivery!
                </p>
              ) : (
                <ul className="mt-2 space-y-2">
                  {resellerOrders.map((rs) => {
                    const eligibleDateStr = rs.eligibleAt
                      ? new Date(rs.eligibleAt).toLocaleDateString('en-IN', {
                          day: 'numeric',
                          month: 'short',
                        })
                      : '';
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
                              : `7-Day Hold · ${eligibleDateStr}`
                            : 'Pending Delivery';
                    return (
                      <li
                        key={rs.id}
                        className="flex items-center justify-between gap-3 rounded-xl bg-slate-50 px-3.5 py-2.5 text-xs ring-1 ring-slate-200 dark:bg-white/5 dark:ring-white/10"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-[#111827] dark:text-white">
                            {rs.productName}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-neutral-400">
                            Qty {rs.quantity} · Order {rs.orderNumber} · {statusLabel}
                          </p>
                        </div>
                        <span
                          className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-bold ${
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
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            {/* Withdrawal History */}
            {withdrawals.length > 0 && (
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-neutral-400">
                  Withdrawal History ({withdrawals.length})
                </h3>
                <ul className="mt-2 space-y-2">
                  {withdrawals.map((w) => (
                    <li
                      key={w.id}
                      className="flex items-center justify-between gap-3 rounded-xl bg-slate-50 px-3.5 py-2.5 text-xs ring-1 ring-slate-200 dark:bg-white/5 dark:ring-white/10"
                    >
                      <div className="min-w-0">
                        <p className="font-mono font-bold text-[#111827] dark:text-white">
                          {formatMoney(w.amountInr, currency)} · {w.payoutMethod}
                        </p>
                        <p className="truncate text-[11px] text-slate-500 dark:text-neutral-400">
                          {w.payoutDetails}
                          {w.adminNote ? ` — ${w.adminNote}` : ''}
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
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
