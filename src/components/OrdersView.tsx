import { FormEvent, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  FileText,
  Mail,
  MessageCircle,
  Package,
  Printer,
  RefreshCw,
  RotateCcw,
  Search,
  ShoppingBag,
  Truck,
  XCircle,
} from 'lucide-react';
import { formatInr, getCountryByCode } from '../catalog/pricing';
import { saveCloudOrder } from '../lib/firestoreStore';
import { BankRefundDetails, OrderFulfillmentStatus, OrderRecord, ReturnRequest, StoreSettings } from '../types';
import { InvoiceModal } from './InvoiceModal';
import { getBankFieldConfig, validateCountryBankDetails } from '../utils/bankValidation';
import {
  buildOwnerWhatsAppUrl,
  canCancelOrder,
  formatFullAddress,
  FULFILLMENT_META,
  FULFILLMENT_STEPS,
  getReturnEligibility,
  isPaidOrder,
} from '../utils/orderHelpers';
import { getDeliveryEstimate } from '../utils/variantAndDelivery';

interface OrdersViewProps {
  orders: OrderRecord[];
  settings: StoreSettings;
  highlightedOrderNumber: string | null;
  onBackToStore: () => void;
  onRefreshOrders: () => Promise<void> | void;
  onOrderUpdated: (updated: OrderRecord) => void;
}

interface TrackLookupResult {
  orderNumber: string;
  fulfillmentStatus: OrderFulfillmentStatus;
  courierName?: string;
  trackingNumber?: string;
  statusNote?: string;
  deliveredAt?: string;
  cancelledAt?: string;
  cancelReason?: string;
  returnSummary?: {
    requestedAt: string;
    reason: string;
    status: string;
    adminNote?: string;
  } | null;
  updatedAt: string;
  createdAt: string;
  paymentMethod: string;
  paymentStatus: string;
  totalInr: number;
  items: Array<{ name: string; variant: string; quantity: number; lineTotalInr: number }>;
  destination: { city: string; state: string; country: string };
}

const RETURN_REASONS = [
  'Damaged or defective product',
  'Wrong item received',
  'Product looks different from photos',
  'Size or fit issue',
  'Quality not as expected',
  'Other reason',
];

function TrackingStepper({ status }: { status: OrderFulfillmentStatus }) {
  if (status === 'Cancelled') {
    return (
      <div className="mt-4 flex items-center gap-2 rounded-lg bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-700 ring-1 ring-red-200 dark:bg-[#260B0D] dark:text-red-300 dark:ring-red-500/35">
        <XCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span>{FULFILLMENT_META.Cancelled.customerSummary}</span>
      </div>
    );
  }

  const activeIdx = Math.max(0, FULFILLMENT_STEPS.indexOf(status));
  return (
    <div className="mt-4">
      <div className="grid grid-cols-4 gap-2">
        {FULFILLMENT_STEPS.map((step, idx) => {
          const done = idx <= activeIdx;
          const current = idx === activeIdx;
          return (
            <div key={step} className="flex flex-col items-center text-center">
              <div className="flex w-full items-center">
                <div
                  className={`h-1 flex-1 rounded-full ${
                    idx === 0
                      ? 'bg-transparent'
                      : idx <= activeIdx
                        ? 'bg-[#0284C7] dark:bg-[#29B6F6]'
                        : 'bg-slate-200 dark:bg-[#262626]'
                  }`}
                />
                <div
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold transition-colors ${
                    current
                      ? 'bg-[#0284C7] text-white ring-4 ring-[#0284C7]/20 dark:bg-[#29B6F6] dark:text-black dark:ring-[#29B6F6]/25'
                      : done
                        ? 'bg-[#1B9E00] text-white'
                        : 'bg-slate-200 text-slate-500 dark:bg-[#262626] dark:text-neutral-400'
                  }`}
                >
                  {done ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : idx + 1}
                </div>
                <div
                  className={`h-1 flex-1 rounded-full ${
                    idx === FULFILLMENT_STEPS.length - 1
                      ? 'bg-transparent'
                      : idx < activeIdx
                        ? 'bg-[#0284C7] dark:bg-[#29B6F6]'
                        : 'bg-slate-200 dark:bg-[#262626]'
                  }`}
                />
              </div>
              <span
                className={`mt-1.5 text-[11px] font-semibold ${
                  current
                    ? 'text-[#0284C7] dark:text-[#29B6F6]'
                    : done
                      ? 'text-[#111827] dark:text-white'
                      : 'text-slate-400 dark:text-neutral-500'
                }`}
              >
                {step}
              </span>
            </div>
          );
        })}
      </div>
      <p className="mt-2.5 text-center text-xs text-slate-500 dark:text-neutral-400">
        {FULFILLMENT_META[status]?.customerSummary}
      </p>
    </div>
  );
}

interface BankFormFieldsProps {
  country: string;
  bankAccountHolder: string;
  bankName: string;
  accountNumber: string;
  confirmAccountNumber: string;
  ifscCode: string;
  upiId: string;
  onChange: (patch: Partial<{
    bankAccountHolder: string;
    bankName: string;
    accountNumber: string;
    confirmAccountNumber: string;
    ifscCode: string;
    upiId: string;
  }>) => void;
}

function BankDetailsFields({
  country,
  bankAccountHolder,
  bankName,
  accountNumber,
  confirmAccountNumber,
  ifscCode,
  upiId,
  onChange,
}: BankFormFieldsProps) {
  const cfg = getBankFieldConfig(country);
  return (
    <>
      <div className="sm:col-span-2 rounded-lg bg-sky-50 px-3 py-2 text-[11px] text-sky-900 ring-1 ring-sky-200 dark:bg-[#0A161D] dark:text-[#7DD3FC] dark:ring-[#29B6F6]/30">
        <strong>Refund Country Format:</strong> {cfg.countryName} ({cfg.countryCode}) — details are strictly verified so your refund can be sent to the right bank account.
      </div>
      <div>
        <label className="block text-[11px] font-semibold text-slate-700 dark:text-neutral-200">
          Account Holder Name *
        </label>
        <input
          type="text"
          required
          value={bankAccountHolder}
          onChange={(e) => onChange({ bankAccountHolder: e.target.value })}
          placeholder="Full name as on bank account"
          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-[#111827] placeholder:text-slate-400 focus:border-[#0284C7] focus:outline-none dark:border-white/20 dark:bg-[#121212] dark:text-white dark:placeholder:text-neutral-500 dark:focus:border-[#29B6F6]"
        />
      </div>
      <div>
        <label className="block text-[11px] font-semibold text-slate-700 dark:text-neutral-200">
          Bank Name *
        </label>
        <input
          type="text"
          required
          value={bankName}
          onChange={(e) => onChange({ bankName: e.target.value })}
          placeholder={cfg.countryCode === 'IN' ? 'e.g. SBI / HDFC / Axis' : 'Enter bank name'}
          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-[#111827] placeholder:text-slate-400 focus:border-[#0284C7] focus:outline-none dark:border-white/20 dark:bg-[#121212] dark:text-white dark:placeholder:text-neutral-500 dark:focus:border-[#29B6F6]"
        />
      </div>
      <div>
        <label className="block text-[11px] font-semibold text-slate-700 dark:text-neutral-200">
          {cfg.accountLabel} *
        </label>
        <input
          type="text"
          required
          value={accountNumber}
          onChange={(e) => onChange({ accountNumber: e.target.value })}
          placeholder={cfg.accountPlaceholder}
          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-[#111827] placeholder:font-sans placeholder:text-slate-400 focus:border-[#0284C7] focus:outline-none dark:border-white/20 dark:bg-[#121212] dark:text-white dark:placeholder:text-neutral-500 dark:focus:border-[#29B6F6]"
        />
        <p className="mt-1 text-[10px] text-slate-500 dark:text-neutral-400">{cfg.accountHint}</p>
      </div>
      <div>
        <label className="block text-[11px] font-semibold text-slate-700 dark:text-neutral-200">
          Confirm Account Number *
        </label>
        <input
          type="text"
          required
          value={confirmAccountNumber}
          onChange={(e) => onChange({ confirmAccountNumber: e.target.value })}
          placeholder="Re-enter account number"
          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-[#111827] placeholder:font-sans placeholder:text-slate-400 focus:border-[#0284C7] focus:outline-none dark:border-white/20 dark:bg-[#121212] dark:text-white dark:placeholder:text-neutral-500 dark:focus:border-[#29B6F6]"
        />
      </div>
      <div className={cfg.supportsUpi ? '' : 'sm:col-span-2'}>
        <label className="block text-[11px] font-semibold text-slate-700 dark:text-neutral-200">
          {cfg.codeLabel} *
        </label>
        <input
          type="text"
          required
          value={ifscCode}
          onChange={(e) => onChange({ ifscCode: e.target.value.toUpperCase() })}
          placeholder={cfg.codePlaceholder}
          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs uppercase text-[#111827] placeholder:font-sans placeholder:normal-case placeholder:text-slate-400 focus:border-[#0284C7] focus:outline-none dark:border-white/20 dark:bg-[#121212] dark:text-white dark:placeholder:text-neutral-500 dark:focus:border-[#29B6F6]"
        />
        <p className="mt-1 text-[10px] text-slate-500 dark:text-neutral-400">{cfg.codeHint}</p>
      </div>
      {cfg.supportsUpi && (
        <div>
          <label className="block text-[11px] font-semibold text-slate-700 dark:text-neutral-200">
            UPI ID (optional, for faster refund)
          </label>
          <input
            type="text"
            value={upiId}
            onChange={(e) => onChange({ upiId: e.target.value })}
            placeholder="name@okaxis"
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-[#111827] placeholder:text-slate-400 focus:border-[#0284C7] focus:outline-none dark:border-white/20 dark:bg-[#121212] dark:text-white dark:placeholder:text-neutral-500 dark:focus:border-[#29B6F6]"
          />
        </div>
      )}
    </>
  );
}

export function OrdersView({
  orders,
  settings,
  highlightedOrderNumber,
  onBackToStore,
  onRefreshOrders,
  onOrderUpdated,
}: OrdersViewProps) {
  const [trackInput, setTrackInput] = useState('');
  const [trackLoading, setTrackLoading] = useState(false);
  const [trackError, setTrackError] = useState<string | null>(null);
  const [trackResult, setTrackResult] = useState<TrackLookupResult | null>(null);
  const [copiedTracking, setCopiedTracking] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [actionMsg, setActionMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [invoiceOrder, setInvoiceOrder] = useState<OrderRecord | null>(null);

  // Cancel order inline state
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [cancelSubmitting, setCancelSubmitting] = useState(false);

  // Return request inline state
  const [returnOpenId, setReturnOpenId] = useState<string | null>(null);
  const [returnReason, setReturnReason] = useState(RETURN_REASONS[0]);
  const [returnError, setReturnError] = useState<string | null>(null);
  const [returnSubmitting, setReturnSubmitting] = useState(false);

  // Shared refund bank form fields (used by paid cancel OR 6-day return)
  const [bankAccountHolder, setBankAccountHolder] = useState('');
  const [bankName, setBankName] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [confirmAccountNumber, setConfirmAccountNumber] = useState('');
  const [ifscCode, setIfscCode] = useState('');
  const [upiId, setUpiId] = useState('');

  const resetBankFields = () => {
    setBankAccountHolder('');
    setBankName('');
    setAccountNumber('');
    setConfirmAccountNumber('');
    setIfscCode('');
    setUpiId('');
  };

  const patchBankFields = (
    patch: Partial<{
      bankAccountHolder: string;
      bankName: string;
      accountNumber: string;
      confirmAccountNumber: string;
      ifscCode: string;
      upiId: string;
    }>
  ) => {
    if (patch.bankAccountHolder !== undefined) setBankAccountHolder(patch.bankAccountHolder);
    if (patch.bankName !== undefined) setBankName(patch.bankName);
    if (patch.accountNumber !== undefined) setAccountNumber(patch.accountNumber);
    if (patch.confirmAccountNumber !== undefined) setConfirmAccountNumber(patch.confirmAccountNumber);
    if (patch.ifscCode !== undefined) setIfscCode(patch.ifscCode);
    if (patch.upiId !== undefined) setUpiId(patch.upiId);
  };

  const handleTrackSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const id = trackInput.trim().toUpperCase();
    setTrackError(null);
    setTrackResult(null);
    if (id.length < 4) {
      setTrackError('Enter your Order ID (example: BRAND-123456).');
      return;
    }

    setTrackLoading(true);
    try {
      const res = await fetch(`./api/orders/track/${encodeURIComponent(id)}`, {
        headers: { Accept: 'application/json' },
      });
      const ct = res.headers.get('content-type') || '';
      if (res.ok && ct.includes('application/json')) {
        const data = (await res.json()) as TrackLookupResult;
        setTrackResult(data);
        setTrackLoading(false);
        return;
      }
      const localMatch = orders.find((o) => o.orderNumber.toUpperCase() === id);
      if (localMatch) {
        setTrackResult({
          orderNumber: localMatch.orderNumber,
          fulfillmentStatus: localMatch.fulfillmentStatus || 'Confirmed',
          courierName: localMatch.courierName,
          trackingNumber: localMatch.trackingNumber,
          statusNote: localMatch.statusNote,
          deliveredAt: localMatch.deliveredAt,
          cancelledAt: localMatch.cancelledAt,
          cancelReason: localMatch.cancelReason,
          returnSummary: localMatch.returnRequest
            ? {
                requestedAt: localMatch.returnRequest.requestedAt,
                reason: localMatch.returnRequest.reason,
                status: localMatch.returnRequest.status,
                adminNote: localMatch.returnRequest.adminNote,
              }
            : null,
          updatedAt: localMatch.updatedAt || localMatch.createdAt,
          createdAt: localMatch.createdAt,
          paymentMethod: localMatch.paymentMethod,
          paymentStatus: localMatch.paymentStatus,
          totalInr: localMatch.totalInr,
          items: localMatch.items.map((i) => ({
            name: i.name,
            variant: i.variant,
            quantity: i.quantity,
            lineTotalInr: i.lineTotalInr,
          })),
          destination: {
            city: localMatch.customer.city,
            state: localMatch.customer.state,
            country: localMatch.customer.country,
          },
        });
      } else {
        setTrackError('No order found with that Order ID. Check your receipt or message WhatsApp Support.');
      }
    } catch {
      const localMatch = orders.find((o) => o.orderNumber.toUpperCase() === id);
      if (localMatch) {
        setTrackResult({
          orderNumber: localMatch.orderNumber,
          fulfillmentStatus: localMatch.fulfillmentStatus || 'Confirmed',
          courierName: localMatch.courierName,
          trackingNumber: localMatch.trackingNumber,
          statusNote: localMatch.statusNote,
          updatedAt: localMatch.updatedAt || localMatch.createdAt,
          createdAt: localMatch.createdAt,
          paymentMethod: localMatch.paymentMethod,
          paymentStatus: localMatch.paymentStatus,
          totalInr: localMatch.totalInr,
          items: localMatch.items.map((i) => ({
            name: i.name,
            variant: i.variant,
            quantity: i.quantity,
            lineTotalInr: i.lineTotalInr,
          })),
          destination: {
            city: localMatch.customer.city,
            state: localMatch.customer.state,
            country: localMatch.customer.country,
          },
        });
      } else {
        setTrackError('No order found with that Order ID.');
      }
    } finally {
      setTrackLoading(false);
    }
  };

  const handleConfirmCancel = async (e: FormEvent, order: OrderRecord) => {
    e.preventDefault();
    setCancelError(null);
    setActionMsg(null);

    if (!canCancelOrder(order)) {
      setActionMsg({ type: 'err', text: 'This order is already packed and cannot be cancelled.' });
      setCancellingId(null);
      return;
    }

    const paid = isPaidOrder(order);
    let sanitizedBank: BankRefundDetails | undefined;

    if (paid) {
      const check = validateCountryBankDetails({
        country: order.customer.country,
        bankAccountHolder,
        bankName,
        accountNumber,
        confirmAccountNumber,
        ifscCode,
        upiId,
      });
      if (!check.valid || !check.sanitized) {
        setCancelError(check.error || 'Enter valid refund bank account details.');
        return;
      }
      sanitizedBank = check.sanitized;
    }

    setCancelSubmitting(true);
    const nowIso = new Date().toISOString();
    const cleanReason = cancelReason.trim() || 'Cancelled by customer before packing';

    try {
      const res = await fetch(`./api/orders/${encodeURIComponent(order.orderNumber)}/cancel`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: order.customer.email,
          reason: cleanReason,
          ...(sanitizedBank
            ? {
                bankAccountHolder: sanitizedBank.bankAccountHolder,
                bankName: sanitizedBank.bankName,
                accountNumber: sanitizedBank.accountNumber,
                confirmAccountNumber,
                ifscCode: sanitizedBank.ifscCode,
                upiId: sanitizedBank.upiId,
              }
            : {}),
        }),
      });
      const ct = res.headers.get('content-type') || '';
      if (ct.includes('application/json') && !res.ok) {
        const errData = (await res.json()) as { error?: string };
        setCancelError(errData.error || 'Could not cancel order.');
        setCancelSubmitting(false);
        return;
      }
    } catch {
      // Static GitHub Pages fallback continues below
    }

    const updated: OrderRecord = {
      ...order,
      fulfillmentStatus: 'Cancelled',
      cancelledAt: nowIso,
      cancelReason: cleanReason,
      ...(sanitizedBank ? { cancelBankDetails: sanitizedBank } : {}),
      updatedAt: nowIso,
    };
    onOrderUpdated(updated);
    void saveCloudOrder(updated);
    setCancellingId(null);
    setCancelReason('');
    setCancelError(null);
    resetBankFields();
    setCancelSubmitting(false);
    setActionMsg({
      type: 'ok',
      text: paid
        ? `Order ${order.orderNumber} cancelled & refund bank details submitted.`
        : `Order ${order.orderNumber} cancelled before packing.`,
    });
  };

  const handleSubmitReturn = async (e: FormEvent, order: OrderRecord) => {
    e.preventDefault();
    setReturnError(null);
    setActionMsg(null);

    const eligibility = getReturnEligibility(order);
    if (!eligibility.eligible) {
      setActionMsg({
        type: 'err',
        text: eligibility.expired
          ? 'The 6-day return window has expired.'
          : 'Returns are not available for this order.',
      });
      setReturnOpenId(null);
      return;
    }

    const check = validateCountryBankDetails({
      country: order.customer.country,
      bankAccountHolder,
      bankName,
      accountNumber,
      confirmAccountNumber,
      ifscCode,
      upiId,
    });
    if (!check.valid || !check.sanitized) {
      setReturnError(check.error || 'Enter valid refund bank account details.');
      return;
    }

    setReturnSubmitting(true);
    try {
      const res = await fetch(`./api/orders/${encodeURIComponent(order.orderNumber)}/return`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: order.customer.email,
          reason: returnReason,
          bankAccountHolder: check.sanitized.bankAccountHolder,
          bankName: check.sanitized.bankName,
          accountNumber: check.sanitized.accountNumber,
          confirmAccountNumber,
          ifscCode: check.sanitized.ifscCode,
          upiId: check.sanitized.upiId,
        }),
      });
      const ct = res.headers.get('content-type') || '';
      if (ct.includes('application/json') && !res.ok) {
        const errData = (await res.json()) as { error?: string };
        setReturnError(errData.error || 'Could not submit return request.');
        setReturnSubmitting(false);
        return;
      }
    } catch {
      // Static GitHub Pages fallback continues below
    }

    const nowIso = new Date().toISOString();
    const returnRequest: ReturnRequest = {
      requestedAt: nowIso,
      reason: returnReason,
      ...check.sanitized,
      status: 'Requested',
    };
    const updated: OrderRecord = {
      ...order,
      returnRequest,
      updatedAt: nowIso,
    };
    onOrderUpdated(updated);
    void saveCloudOrder(updated);
    setReturnOpenId(null);
    setReturnError(null);
    resetBankFields();
    setReturnSubmitting(false);
    setActionMsg({
      type: 'ok',
      text: `Return request & verified bank details submitted for ${order.orderNumber}.`,
    });
  };

  const handleCopyTracking = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
    } catch {
      // ignore clipboard errors
    }
    setCopiedTracking(code);
    window.setTimeout(() => setCopiedTracking(null), 2000);
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await onRefreshOrders();
    } finally {
      window.setTimeout(() => setRefreshing(false), 300);
    }
  };

  const recentConfirmedOrder = highlightedOrderNumber
    ? orders.find(
        (o) => o.orderNumber === highlightedOrderNumber && (o.fulfillmentStatus || 'Confirmed') !== 'Cancelled'
      ) ?? null
    : null;
  const recentOwnerWaUrl = recentConfirmedOrder ? buildOwnerWhatsAppUrl(recentConfirmedOrder, settings) : null;

  return (
    <section className="mx-auto max-w-4xl px-4 py-8 sm:px-6 sm:py-10 lg:px-8">
      {recentConfirmedOrder && (
        <div
          role="status"
          className="mb-7 rounded-2xl bg-white px-6 py-8 text-center shadow-sm ring-2 ring-emerald-500/70 print:hidden sm:px-8 sm:py-10 dark:bg-[#0D1A12] dark:ring-emerald-500/50"
        >
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-emerald-100 text-emerald-600 dark:bg-emerald-500/20 dark:text-emerald-400">
            <CheckCircle2 className="h-9 w-9" aria-hidden="true" />
          </div>
          <h2 className="mt-4 font-display text-2xl font-bold tracking-tight text-[#111827] sm:text-3xl dark:text-white">
            Successful your order
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm font-medium text-slate-600 sm:text-base dark:text-neutral-200">
            You will be notified of updates on your email and number. Thank you!
          </p>
          <p className="mt-3 inline-flex items-center rounded-full bg-slate-100 px-3.5 py-1 font-mono text-xs font-semibold text-slate-700 tabular-nums dark:bg-white/10 dark:text-neutral-200">
            Order ID: {recentConfirmedOrder.orderNumber}
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={onBackToStore}
              className="inline-flex min-h-[46px] cursor-pointer items-center justify-center gap-2 rounded-full bg-[#1B9E00] px-7 py-2.5 text-sm font-bold text-white shadow-sm transition-colors hover:bg-[#158000]"
            >
              <ShoppingBag className="h-4 w-4" aria-hidden="true" />
              <span>Continue Shopping</span>
            </button>
            {recentOwnerWaUrl && (
              <a
                href={recentOwnerWaUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-full bg-white px-5 py-2.5 text-sm font-semibold text-[#111827] ring-1 ring-slate-200 transition-colors hover:bg-slate-50 dark:bg-[#1E1E1E] dark:text-white dark:ring-white/15 dark:hover:bg-[#262626]"
              >
                <MessageCircle className="h-4 w-4 text-[#1B9E00]" aria-hidden="true" />
                <span>Send on WhatsApp</span>
              </a>
            )}
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-bold tracking-tight text-[#111827] dark:text-white">
            Orders &amp; Tracking
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-neutral-400">
            Track delivery status, cancel before packing, or request a return within 6 days of delivery.
          </p>
        </div>
        <div className="flex items-center gap-2 print:hidden">
          {orders.length > 0 && (
            <>
              <button
                type="button"
                onClick={handleRefresh}
                className="inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-lg bg-white px-3.5 py-2 text-xs font-semibold text-[#111827] ring-1 ring-slate-200 transition-colors hover:bg-slate-100 dark:bg-[#1E1E1E] dark:text-white dark:ring-white/10 dark:hover:bg-[#262626]"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
                Refresh Status
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-lg bg-white px-3.5 py-2 text-xs font-semibold text-[#111827] ring-1 ring-slate-200 transition-colors hover:bg-slate-100 dark:bg-[#1E1E1E] dark:text-white dark:ring-white/10 dark:hover:bg-[#262626]"
              >
                <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                Print
              </button>
            </>
          )}
        </div>
      </div>

      {actionMsg && (
        <div
          role="status"
          className={`mt-5 rounded-xl px-4 py-3 text-xs font-semibold ${
            actionMsg.type === 'ok'
              ? 'bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200 dark:bg-[#072111] dark:text-emerald-200 dark:ring-emerald-500/35'
              : 'bg-red-50 text-red-700 ring-1 ring-red-200 dark:bg-[#260B0D] dark:text-red-300 dark:ring-red-500/35'
          }`}
        >
          {actionMsg.text}
        </div>
      )}

      {/* Order Tracking Lookup Box */}
      <div className="mt-6 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200 print:hidden dark:bg-[#121212] dark:shadow-none dark:ring-white/12">
        <div className="flex items-center gap-2 text-sm font-semibold text-[#111827] dark:text-white">
          <Truck className="h-4 w-4 text-[#0284C7] dark:text-[#29B6F6]" aria-hidden="true" />
          <span>Track Your Order by Order ID</span>
        </div>
        <form onSubmit={handleTrackSubmit} className="mt-3 flex flex-col gap-2.5 sm:flex-row">
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-neutral-500"
              aria-hidden="true"
            />
            <input
              type="text"
              value={trackInput}
              onChange={(e) => setTrackInput(e.target.value)}
              placeholder="Enter Order ID (e.g., BRAND-123456)"
              aria-label="Order ID for tracking"
              className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white pl-10 pr-4 font-mono text-xs uppercase text-[#111827] placeholder:font-sans placeholder:normal-case placeholder:text-slate-400 focus:border-[#0284C7] focus:outline-none focus:ring-2 focus:ring-[#0284C7]/25 dark:border-white/20 dark:bg-[#121212] dark:text-white dark:placeholder:text-neutral-500 dark:focus:border-[#29B6F6] dark:focus:ring-[#29B6F6]/25"
            />
          </div>
          <button
            type="submit"
            disabled={trackLoading}
            className="inline-flex min-h-[42px] cursor-pointer items-center justify-center rounded-lg bg-[#1B9E00] px-5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#158000] disabled:opacity-60"
          >
            {trackLoading ? 'Checking...' : 'Track Order'}
          </button>
        </form>

        {trackError && (
          <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3.5 py-2 text-xs font-medium text-red-700 dark:bg-[#260B0D] dark:text-red-300">
            {trackError}
          </p>
        )}

        {trackResult && (
          <div className="mt-4 rounded-xl bg-slate-50 p-4 ring-1 ring-slate-200 dark:bg-[#181818] dark:ring-white/12">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="font-mono text-sm font-semibold text-[#111827] dark:text-white">{trackResult.orderNumber}</p>
                <p className="text-xs text-slate-500 dark:text-neutral-400">
                  Destination:{' '}
                  {[
                    trackResult.destination.city,
                    trackResult.destination.state,
                    getCountryByCode(trackResult.destination.country).name,
                  ]
                    .filter(Boolean)
                    .join(', ')}
                </p>
              </div>
              <span
                className={`rounded-full px-3 py-1 text-xs font-bold ${
                  trackResult.fulfillmentStatus === 'Cancelled'
                    ? 'bg-red-100 text-red-700 dark:bg-[#3A1115] dark:text-red-300'
                    : 'bg-sky-100 text-[#0284C7] dark:bg-[#29B6F6]/15 dark:text-[#29B6F6]'
                }`}
              >
                {trackResult.fulfillmentStatus}
              </span>
            </div>
            <TrackingStepper status={trackResult.fulfillmentStatus} />
            {(trackResult.courierName || trackResult.trackingNumber || trackResult.statusNote) && (
              <div className="mt-3 space-y-1 border-t border-slate-200 pt-3 text-xs text-slate-700 dark:border-white/12 dark:text-neutral-200">
                {trackResult.courierName && (
                  <p>
                    <strong>Courier:</strong> {trackResult.courierName}
                  </p>
                )}
                {trackResult.trackingNumber && (
                  <p className="flex flex-wrap items-center gap-2">
                    <span>
                      <strong>Tracking ID:</strong>{' '}
                      <span className="font-mono">{trackResult.trackingNumber}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => handleCopyTracking(trackResult.trackingNumber!)}
                      className="inline-flex cursor-pointer items-center gap-1 rounded bg-white px-2 py-0.5 text-[11px] font-semibold text-[#111827] ring-1 ring-slate-200 hover:bg-slate-100 dark:bg-[#121212] dark:text-white dark:ring-white/12 dark:hover:bg-[#262626]"
                    >
                      <Copy className="h-3 w-3" />
                      {copiedTracking === trackResult.trackingNumber ? 'Copied' : 'Copy'}
                    </button>
                  </p>
                )}
                {trackResult.statusNote && (
                  <p>
                    <strong>Update Note:</strong> {trackResult.statusNote}
                  </p>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {orders.length === 0 ? (
        <div className="mt-8 flex flex-col items-center justify-center rounded-2xl bg-white px-6 py-16 text-center shadow-sm ring-1 ring-slate-200 dark:bg-[#121212] dark:shadow-none dark:ring-white/12">
          <div className="flex h-14 w-14 items-center justify-center rounded-full bg-slate-100 text-slate-500 dark:bg-[#1E1E1E] dark:text-neutral-400">
            <ShoppingBag className="h-6 w-6" aria-hidden="true" />
          </div>
          <h2 className="mt-4 font-display text-xl font-semibold text-[#111827] dark:text-white">No orders yet</h2>
          <p className="mt-1.5 max-w-sm text-sm text-slate-500 dark:text-neutral-400">
            Completed Razorpay online and Cash on Delivery orders will appear here immediately with live tracking.
          </p>
          <button
            type="button"
            onClick={onBackToStore}
            className="mt-6 inline-flex min-h-[44px] cursor-pointer items-center rounded-lg bg-[#1B9E00] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#158000]"
          >
            Explore Collection
          </button>
        </div>
      ) : (
        <div className="mt-8 space-y-6">
          {orders.map((order) => {
            const isRecent = order.orderNumber === highlightedOrderNumber;
            const status: OrderFulfillmentStatus = order.fulfillmentStatus || 'Confirmed';
            const ownerWaUrl = buildOwnerWhatsAppUrl(order, settings);
            const allowCancel = canCancelOrder(order);
            const paid = isPaidOrder(order);
            const returnEligibility = getReturnEligibility(order);
            const dateLabel = new Date(order.createdAt).toLocaleString('en-IN', {
              day: 'numeric',
              month: 'short',
              year: 'numeric',
              hour: '2-digit',
              minute: '2-digit',
            });

            return (
              <article
                key={order.orderNumber}
                className={`rounded-xl bg-white p-6 shadow-sm sm:p-7 dark:bg-[#121212] dark:shadow-none ${
                  isRecent
                    ? 'ring-2 ring-emerald-500/70 dark:ring-emerald-400/60'
                    : 'ring-1 ring-slate-200 dark:ring-white/12'
                }`}
              >

                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4 dark:border-white/12">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-mono text-base font-semibold text-[#111827] tabular-nums dark:text-white">
                        {order.orderNumber}
                      </h2>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                          status === 'Cancelled'
                            ? 'bg-red-100 text-red-700 dark:bg-[#3A1115] dark:text-red-300'
                            : 'bg-sky-100 text-[#0284C7] dark:bg-[#29B6F6]/15 dark:text-white'
                        }`}
                      >
                        {status}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-neutral-400">
                      {dateLabel}
                      <span className="mx-1.5" aria-hidden="true">·</span>
                      {paid ? `Razorpay ${order.paymentMethod}` : 'Cash on Delivery (Pay on delivery)'}
                      <span className="mx-1.5" aria-hidden="true">·</span>
                      {order.paymentStatus}
                    </p>
                    {status !== 'Cancelled' && status !== 'Delivered' && order.shippingZone !== 'digital' && (() => {
                      const est = getDeliveryEstimate(
                        {
                          targetMarket:
                            order.shippingZone === 'international' ? 'international' : 'india',
                          isDigital: false,
                        },
                        order.customer?.country,
                        order.createdAt
                      );
                      return (
                        <p className="mt-1 inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-300 dark:ring-emerald-500/25">
                          <Truck className="h-3 w-3 shrink-0" aria-hidden="true" />
                          <span>
                            {est.label} · Est. by {est.estimatedDateLabel}
                          </span>
                        </p>
                      );
                    })()}
                  </div>
                  <div className="text-right">
                    <p className="font-mono text-lg font-semibold text-[#111827] tabular-nums dark:text-white">
                      {formatInr(order.totalInr)}
                    </p>
                    <p className="font-mono text-[11px] text-slate-500 tabular-nums dark:text-neutral-400">
                      {paid ? order.razorpayPaymentId : 'Pay on delivery'}
                    </p>
                  </div>
                </div>

                {/* Live tracking stepper */}
                <div className="border-b border-slate-200 pb-4 dark:border-white/10">
                  <TrackingStepper status={status} />
                  {status === 'Cancelled' && order.cancelReason && (
                    <p className="mt-2 text-xs text-slate-600 dark:text-neutral-400">
                      <strong>Reason:</strong> {order.cancelReason}
                    </p>
                  )}
                  {status === 'Cancelled' && order.cancelBankDetails && (
                    <p className="mt-1.5 rounded-lg bg-amber-50 px-3 py-2 text-[11px] text-amber-900 ring-1 ring-amber-200 dark:bg-[#1F1707] dark:text-amber-200 dark:ring-amber-500/35">
                      Refund bank details submitted securely ({order.cancelBankDetails.bankName} · ****
                      {order.cancelBankDetails.accountNumber.slice(-4)} ·{' '}
                      {getCountryByCode(order.cancelBankDetails.country).name}).
                    </p>
                  )}
                  {(order.courierName || order.trackingNumber || order.statusNote) && (
                    <div className="mt-3 rounded-lg bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700 ring-1 ring-slate-200 dark:bg-[#181818] dark:text-neutral-200 dark:ring-white/10">
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                        {order.courierName && (
                          <span className="inline-flex items-center gap-1">
                            <Package className="h-3.5 w-3.5 text-[#0284C7] dark:text-[#29B6F6]" />
                            <strong>Courier:</strong> {order.courierName}
                          </span>
                        )}
                        {order.trackingNumber && (
                          <span className="inline-flex items-center gap-1.5">
                            <strong>Tracking ID:</strong>{' '}
                            <span className="font-mono font-semibold">{order.trackingNumber}</span>
                            <button
                              type="button"
                              onClick={() => handleCopyTracking(order.trackingNumber!)}
                              className="cursor-pointer text-[11px] font-semibold text-[#0284C7] underline dark:text-[#29B6F6]"
                            >
                              {copiedTracking === order.trackingNumber ? 'Copied' : 'Copy'}
                            </button>
                          </span>
                        )}
                      </div>
                      {order.statusNote && <p className="mt-1 text-slate-500 dark:text-neutral-400">{order.statusNote}</p>}
                    </div>
                  )}
                </div>

                <ul className="divide-y divide-slate-200 py-2 dark:divide-white/10">
                  {order.items.map((item) => (
                    <li
                      key={`${order.orderNumber}-${item.productId}-${item.variant}`}
                      className="flex items-center justify-between gap-4 py-2.5 text-sm"
                    >
                      <span className="text-slate-800 dark:text-neutral-200">
                        {item.name}
                        <span className="text-slate-500 dark:text-neutral-400">
                          {' '}· {item.variant} · ×{item.quantity}
                        </span>
                      </span>
                      <span className="font-mono text-[#111827] tabular-nums dark:text-white">
                        {formatInr(item.lineTotalInr)}
                      </span>
                    </li>
                  ))}
                </ul>

                {order.discountInr && order.discountInr > 0 ? (
                  <div className="flex items-center justify-between border-t border-slate-200 py-2 text-xs text-[#15803D] dark:border-white/10 dark:text-[#4ADE80]">
                    <span>Promo discount ({order.promoCode || 'OFFER'})</span>
                    <span className="font-mono font-semibold tabular-nums">
                      −{formatInr(order.discountInr)}
                    </span>
                  </div>
                ) : null}

                <div className="mt-2 grid grid-cols-1 gap-4 border-t border-slate-200 pt-4 text-xs text-slate-500 sm:grid-cols-2 dark:border-white/12 dark:text-neutral-400">
                  <div>
                    <p className="font-semibold text-[#111827] dark:text-white">Customer</p>
                    <p className="mt-1">{order.customer.fullName}</p>
                    <p>{order.customer.email}</p>
                    <p className="font-mono tabular-nums">{order.customer.phone}</p>
                  </div>
                  <div>
                    <p className="font-semibold text-[#111827] dark:text-white">Full Delivery Address</p>
                    <p className="mt-1 leading-relaxed text-slate-700 dark:text-neutral-200">
                      {formatFullAddress(order.customer)}
                    </p>
                  </div>
                </div>

                {/* Existing Return Request Status Banner */}
                {order.returnRequest && (
                  <div className="mt-4 rounded-xl bg-amber-50 p-4 text-xs text-amber-900 ring-1 ring-amber-200 dark:bg-[#1F1707] dark:text-amber-100 dark:ring-amber-500/35">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 font-bold">
                        <RotateCcw className="h-3.5 w-3.5 text-[#0284C7] dark:text-[#29B6F6]" />
                        Return Request — {order.returnRequest.status}
                      </span>
                      <span className="text-[11px] text-amber-700 dark:text-amber-300">
                        {new Date(order.returnRequest.requestedAt).toLocaleDateString('en-IN')}
                      </span>
                    </div>
                    <p className="mt-1">
                      <strong>Reason:</strong> {order.returnRequest.reason}
                    </p>
                    <p className="mt-0.5 text-amber-800 dark:text-amber-200">
                      Refund bank details submitted securely ({order.returnRequest.bankName} · ****
                      {order.returnRequest.accountNumber.slice(-4)}).
                    </p>
                    {order.returnRequest.adminNote && (
                      <p className="mt-1 font-medium">
                        <strong>Store Note:</strong> {order.returnRequest.adminNote}
                      </p>
                    )}
                  </div>
                )}

                {/* Inline Cancel Order Form (ONLY before Packed; paid orders REQUIRE country-specific bank refund details) */}
                {allowCancel && cancellingId === order.orderNumber && (
                  <form
                    onSubmit={(e) => handleConfirmCancel(e, order)}
                    className="mt-4 rounded-xl bg-red-50/70 p-4 ring-1 ring-red-200 print:hidden dark:bg-[#260B0D] dark:ring-red-500/35"
                  >
                    <p className="text-xs font-bold text-red-800 dark:text-red-200">
                      Cancel Order {order.orderNumber}
                    </p>
                    <p className="mt-0.5 text-[11px] text-red-700 dark:text-red-300">
                      {paid
                        ? 'Because this order was paid online, enter your verified bank account details so we can send your refund.'
                        : 'This Cash on Delivery order has not been packed yet, so you can cancel it without any bank details.'}
                    </p>

                    <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div className="sm:col-span-2">
                        <label className="block text-[11px] font-semibold text-slate-700 dark:text-neutral-200">
                          Cancellation Reason (optional)
                        </label>
                        <input
                          type="text"
                          value={cancelReason}
                          onChange={(e) => setCancelReason(e.target.value)}
                          placeholder="e.g., ordered by mistake / changed mind"
                          className="mt-1 w-full rounded-lg border border-red-200 bg-white px-3 py-2 text-xs text-[#111827] focus:border-red-500 focus:outline-none dark:border-red-500/40 dark:bg-[#121212] dark:text-white"
                        />
                      </div>
                      {paid && (
                        <BankDetailsFields
                          country={order.customer.country}
                          bankAccountHolder={bankAccountHolder}
                          bankName={bankName}
                          accountNumber={accountNumber}
                          confirmAccountNumber={confirmAccountNumber}
                          ifscCode={ifscCode}
                          upiId={upiId}
                          onChange={patchBankFields}
                        />
                      )}
                    </div>

                    {cancelError && (
                      <p role="alert" className="mt-3 rounded-lg bg-red-100 px-3 py-2 text-xs font-medium text-red-800 dark:bg-black/40 dark:text-red-200">
                        {cancelError}
                      </p>
                    )}

                    <div className="mt-3 flex flex-wrap gap-2">
                      <button
                        type="submit"
                        disabled={cancelSubmitting}
                        className="min-h-[36px] cursor-pointer rounded-lg bg-red-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60"
                      >
                        {cancelSubmitting
                          ? 'Cancelling...'
                          : paid
                            ? 'Confirm Cancel & Submit Refund Bank'
                            : 'Confirm Cancel'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setCancellingId(null);
                          setCancelReason('');
                          setCancelError(null);
                          resetBankFields();
                        }}
                        className="min-h-[36px] cursor-pointer rounded-lg bg-white px-4 py-1.5 text-xs font-semibold text-slate-800 ring-1 ring-slate-300 hover:bg-slate-100 dark:bg-[#121212] dark:text-neutral-200 dark:ring-white/12 dark:hover:bg-[#1A1A1A]"
                      >
                        Keep Order
                      </button>
                    </div>
                  </form>
                )}

                {/* Inline 6-Day Return + Verified Country Bank Account Details Form (auto-hidden after 6 days) */}
                {returnEligibility.eligible && returnOpenId === order.orderNumber && (
                  <form
                    onSubmit={(e) => handleSubmitReturn(e, order)}
                    className="mt-4 rounded-xl bg-slate-50 p-4 ring-1 ring-slate-200 print:hidden dark:bg-[#181818] dark:ring-white/12"
                  >
                    <p className="text-xs font-bold text-[#111827] dark:text-white">
                      Request Return &amp; Refund Bank Details
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-500 dark:text-neutral-400">
                      Time remaining in 6-day return window:{' '}
                      <strong>
                        {returnEligibility.daysLeft > 0
                          ? `${returnEligibility.daysLeft}d ${returnEligibility.hoursLeft}h left`
                          : `${returnEligibility.hoursLeft}h left`}
                      </strong>
                    </p>
                    <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div className="sm:col-span-2">
                        <label className="block text-[11px] font-semibold text-slate-700 dark:text-neutral-200">
                          Reason for Return *
                        </label>
                        <select
                          value={returnReason}
                          onChange={(e) => setReturnReason(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-[#111827] focus:border-[#0284C7] focus:outline-none dark:border-white/20 dark:bg-[#121212] dark:text-white dark:focus:border-[#29B6F6]"
                        >
                          {RETURN_REASONS.map((r) => (
                            <option key={r} value={r}>
                              {r}
                            </option>
                          ))}
                        </select>
                      </div>
                      <BankDetailsFields
                        country={order.customer.country}
                        bankAccountHolder={bankAccountHolder}
                        bankName={bankName}
                        accountNumber={accountNumber}
                        confirmAccountNumber={confirmAccountNumber}
                        ifscCode={ifscCode}
                        upiId={upiId}
                        onChange={patchBankFields}
                      />
                    </div>

                    {returnError && (
                      <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-xs font-medium text-red-700 ring-1 ring-red-200 dark:bg-[#260B0D] dark:text-red-300 dark:ring-red-500/35">
                        {returnError}
                      </p>
                    )}

                    <div className="mt-3 flex flex-wrap gap-2">
                      <button
                        type="submit"
                        disabled={returnSubmitting}
                        className="min-h-[38px] cursor-pointer rounded-lg bg-[#1B9E00] px-4 py-2 text-xs font-semibold text-white hover:bg-[#158000] disabled:opacity-60"
                      >
                        {returnSubmitting ? 'Submitting...' : 'Submit Return Request'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setReturnOpenId(null);
                          setReturnError(null);
                          resetBankFields();
                        }}
                        className="min-h-[38px] cursor-pointer rounded-lg bg-white px-4 py-2 text-xs font-semibold text-slate-800 ring-1 ring-slate-300 hover:bg-slate-100 dark:bg-[#121212] dark:text-neutral-200 dark:ring-white/12 dark:hover:bg-[#262626]"
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                )}

                {/* Action buttons row */}
                <div className="mt-4 flex flex-wrap items-center gap-2.5 border-t border-slate-200 pt-4 print:hidden dark:border-white/10">
                  {ownerWaUrl && status !== 'Cancelled' && (
                    <a
                      href={ownerWaUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#1B9E00] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#158000]"
                    >
                      <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Send Order on WhatsApp</span>
                    </a>
                  )}
                  {settings.supportEmail && (
                    <a
                      href={`mailto:${settings.supportEmail}?subject=${encodeURIComponent(`Order Support: ${order.orderNumber}`)}`}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-slate-100 px-3.5 py-2 text-xs font-semibold text-[#111827] transition-colors hover:bg-slate-200 dark:bg-[#1E1E1E] dark:text-white dark:hover:bg-[#262626]"
                    >
                      <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Email Support</span>
                    </a>
                  )}
                  {allowCancel && cancellingId !== order.orderNumber && (
                    <button
                      type="button"
                      onClick={() => {
                        resetBankFields();
                        setCancelError(null);
                        setReturnError(null);
                        setCancellingId(order.orderNumber);
                        setReturnOpenId(null);
                      }}
                      className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-lg bg-red-50 px-3.5 py-2 text-xs font-semibold text-red-700 ring-1 ring-red-200 transition-colors hover:bg-red-100 dark:bg-[#260B0D] dark:text-red-300 dark:ring-red-500/35 dark:hover:bg-[#3A1115]"
                    >
                      <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Cancel Order</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setInvoiceOrder(order)}
                    className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-lg bg-slate-100 px-3.5 py-2 text-xs font-semibold text-[#111827] ring-1 ring-slate-200 transition-colors hover:bg-slate-200 dark:bg-[#1E1E1E] dark:text-white dark:ring-white/10 dark:hover:bg-[#262626]"
                  >
                    <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>View / Print Bill</span>
                  </button>
                  {returnEligibility.eligible && returnOpenId !== order.orderNumber && (
                    <button
                      type="button"
                      onClick={() => {
                        resetBankFields();
                        setReturnError(null);
                        setCancelError(null);
                        setReturnOpenId(order.orderNumber);
                        setCancellingId(null);
                      }}
                      className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-lg bg-sky-50 px-3.5 py-2 text-xs font-semibold text-[#0284C7] ring-1 ring-sky-200 transition-colors hover:bg-sky-100 dark:bg-[#0A161D] dark:text-[#29B6F6] dark:ring-[#29B6F6]/50 dark:hover:bg-[#158000]/20"
                    >
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>
                        Return Product (
                        {returnEligibility.daysLeft > 0
                          ? `${returnEligibility.daysLeft}d left`
                          : `${returnEligibility.hoursLeft}h left`}
                        )
                      </span>
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      <InvoiceModal
        order={invoiceOrder}
        settings={settings}
        onClose={() => setInvoiceOrder(null)}
      />
    </section>
  );
}
