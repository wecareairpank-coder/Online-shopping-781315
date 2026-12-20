import { FormEvent, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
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
import { OrderFulfillmentStatus, OrderRecord, ReturnRequest, StoreSettings } from '../types';
import {
  buildOwnerWhatsAppUrl,
  canCancelOrder,
  formatFullAddress,
  FULFILLMENT_META,
  FULFILLMENT_STEPS,
  getReturnEligibility,
} from '../utils/orderHelpers';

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
      <div className="mt-4 flex items-center gap-2 rounded-lg bg-[#260B0D] px-3.5 py-2.5 text-xs font-semibold text-red-300 ring-1 ring-red-500/35">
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
                    idx === 0 ? 'bg-transparent' : idx <= activeIdx ? 'bg-[#29B6F6]' : 'bg-[#262626]'
                  }`}
                />
                <div
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold transition-colors ${
                    current
                      ? 'bg-[#29B6F6] text-black ring-4 ring-[#29B6F6]/25'
                      : done
                        ? 'bg-[#1B9E00] text-white'
                        : 'bg-[#262626] text-neutral-400'
                  }`}
                >
                  {done ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : idx + 1}
                </div>
                <div
                  className={`h-1 flex-1 rounded-full ${
                    idx === FULFILLMENT_STEPS.length - 1
                      ? 'bg-transparent'
                      : idx < activeIdx
                        ? 'bg-[#29B6F6]'
                        : 'bg-[#262626]'
                  }`}
                />
              </div>
              <span
                className={`mt-1.5 text-[11px] font-semibold ${
                  current ? 'text-[#29B6F6]' : done ? 'text-white' : 'text-neutral-500'
                }`}
              >
                {step}
              </span>
            </div>
          );
        })}
      </div>
      <p className="mt-2.5 text-center text-xs text-neutral-400">
        {FULFILLMENT_META[status]?.customerSummary}
      </p>
    </div>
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

  // Cancel order inline state
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelSubmitting, setCancelSubmitting] = useState(false);

  // Return request inline state
  const [returnOpenId, setReturnOpenId] = useState<string | null>(null);
  const [returnReason, setReturnReason] = useState(RETURN_REASONS[0]);
  const [bankAccountHolder, setBankAccountHolder] = useState('');
  const [bankName, setBankName] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [ifscCode, setIfscCode] = useState('');
  const [upiId, setUpiId] = useState('');
  const [returnSubmitting, setReturnSubmitting] = useState(false);

  const handleTrackSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const id = trackInput.trim().toUpperCase();
    setTrackError(null);
    setTrackResult(null);
    if (id.length < 4) {
      setTrackError('Enter your Order ID (example: SAIDUL-123456).');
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

  const handleConfirmCancel = async (order: OrderRecord) => {
    if (!canCancelOrder(order)) {
      setActionMsg({ type: 'err', text: 'This order is already packed and cannot be cancelled.' });
      setCancellingId(null);
      return;
    }
    setCancelSubmitting(true);
    setActionMsg(null);
    const nowIso = new Date().toISOString();
    const cleanReason = cancelReason.trim() || 'Cancelled by customer before packing';

    try {
      const res = await fetch(`./api/orders/${encodeURIComponent(order.orderNumber)}/cancel`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: cleanReason }),
      });
      const ct = res.headers.get('content-type') || '';
      if (ct.includes('application/json') && !res.ok) {
        const errData = (await res.json()) as { error?: string };
        setActionMsg({ type: 'err', text: errData.error || 'Could not cancel order.' });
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
      updatedAt: nowIso,
    };
    onOrderUpdated(updated);
    setCancellingId(null);
    setCancelReason('');
    setCancelSubmitting(false);
    setActionMsg({ type: 'ok', text: `Order ${order.orderNumber} cancelled before packing.` });
  };

  const handleSubmitReturn = async (e: FormEvent, order: OrderRecord) => {
    e.preventDefault();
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

    const holder = bankAccountHolder.trim();
    const bank = bankName.trim();
    const acc = accountNumber.replace(/\s+/g, '');
    const ifsc = ifscCode.trim().toUpperCase();
    const upi = upiId.trim();

    if (holder.length < 2 || bank.length < 2) {
      setActionMsg({ type: 'err', text: 'Enter account holder name and bank name.' });
      return;
    }
    if (!/^[A-Za-z0-9]{6,30}$/.test(acc)) {
      setActionMsg({ type: 'err', text: 'Enter a valid bank account number.' });
      return;
    }
    if (ifsc.length < 4) {
      setActionMsg({ type: 'err', text: 'Enter a valid IFSC / SWIFT / Routing code.' });
      return;
    }

    setReturnSubmitting(true);
    try {
      const res = await fetch(`./api/orders/${encodeURIComponent(order.orderNumber)}/return`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reason: returnReason,
          bankAccountHolder: holder,
          bankName: bank,
          accountNumber: acc,
          ifscCode: ifsc,
          upiId: upi || undefined,
        }),
      });
      const ct = res.headers.get('content-type') || '';
      if (ct.includes('application/json') && !res.ok) {
        const errData = (await res.json()) as { error?: string };
        setActionMsg({ type: 'err', text: errData.error || 'Could not submit return request.' });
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
      bankAccountHolder: holder,
      bankName: bank,
      accountNumber: acc,
      ifscCode: ifsc,
      upiId: upi || undefined,
      status: 'Requested',
    };
    const updated: OrderRecord = {
      ...order,
      returnRequest,
      updatedAt: nowIso,
    };
    onOrderUpdated(updated);
    setReturnOpenId(null);
    setBankAccountHolder('');
    setBankName('');
    setAccountNumber('');
    setIfscCode('');
    setUpiId('');
    setReturnSubmitting(false);
    setActionMsg({
      type: 'ok',
      text: `Return request & bank details submitted for ${order.orderNumber}.`,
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

  return (
    <section className="mx-auto max-w-4xl px-4 py-8 sm:px-6 sm:py-10 lg:px-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-bold tracking-tight text-white">
            Orders &amp; Tracking
          </h1>
          <p className="mt-1 text-sm text-neutral-400">
            Track delivery status, cancel before packing, or request a return within 6 days of delivery.
          </p>
        </div>
        <div className="flex items-center gap-2 print:hidden">
          {orders.length > 0 && (
            <>
              <button
                type="button"
                onClick={handleRefresh}
                className="inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-lg bg-[#1E1E1E] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#262626]"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
                Refresh Status
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-lg bg-[#1E1E1E] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#262626]"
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
              ? 'bg-[#072111] text-emerald-200 ring-1 ring-emerald-500/35'
              : 'bg-[#260B0D] text-red-300 ring-1 ring-red-500/35'
          }`}
        >
          {actionMsg.text}
        </div>
      )}

      {/* Order Tracking Lookup Box */}
      <div className="mt-6 rounded-2xl bg-[#121212] p-5 ring-1 ring-white/12 print:hidden">
        <div className="flex items-center gap-2 text-sm font-semibold text-white">
          <Truck className="h-4 w-4 text-[#29B6F6]" aria-hidden="true" />
          <span>Track Your Order by Order ID</span>
        </div>
        <form onSubmit={handleTrackSubmit} className="mt-3 flex flex-col gap-2.5 sm:flex-row">
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-500"
              aria-hidden="true"
            />
            <input
              type="text"
              value={trackInput}
              onChange={(e) => setTrackInput(e.target.value)}
              placeholder="Enter Order ID (e.g., SAIDUL-123456)"
              aria-label="Order ID for tracking"
              className="min-h-[42px] w-full rounded-lg border border-white/20 bg-[#121212] pl-10 pr-4 font-mono text-xs uppercase text-white placeholder:font-sans placeholder:normal-case placeholder:text-neutral-500 focus:border-[#29B6F6] focus:outline-none focus:ring-2 focus:ring-[#29B6F6]/25"
            />
          </div>
          <button
            type="submit"
            disabled={trackLoading}
            className="inline-flex min-h-[42px] cursor-pointer items-center justify-center rounded-lg bg-[#1B9E00] px-5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#158000] hover:text-white disabled:opacity-60"
          >
            {trackLoading ? 'Checking...' : 'Track Order'}
          </button>
        </form>

        {trackError && (
          <p role="alert" className="mt-3 rounded-lg bg-[#260B0D] px-3.5 py-2 text-xs font-medium text-red-300">
            {trackError}
          </p>
        )}

        {trackResult && (
          <div className="mt-4 rounded-xl bg-[#181818] p-4 ring-1 ring-white/12">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="font-mono text-sm font-semibold text-white">{trackResult.orderNumber}</p>
                <p className="text-xs text-neutral-400">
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
                    ? 'bg-[#3A1115] text-red-300'
                    : 'bg-[#29B6F6]/15 text-[#29B6F6]'
                }`}
              >
                {trackResult.fulfillmentStatus}
              </span>
            </div>
            <TrackingStepper status={trackResult.fulfillmentStatus} />
            {(trackResult.courierName || trackResult.trackingNumber || trackResult.statusNote) && (
              <div className="mt-3 space-y-1 border-t border-white/12 pt-3 text-xs text-neutral-200">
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
                      className="inline-flex cursor-pointer items-center gap-1 rounded bg-[#121212] px-2 py-0.5 text-[11px] font-semibold text-white ring-1 ring-white/12 hover:bg-[#262626]"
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
        <div className="mt-8 flex flex-col items-center justify-center rounded-2xl bg-[#121212] px-6 py-16 text-center ring-1 ring-white/12">
          <div className="flex h-14 w-14 items-center justify-center rounded-full bg-[#1E1E1E] text-neutral-400">
            <ShoppingBag className="h-6 w-6" aria-hidden="true" />
          </div>
          <h2 className="mt-4 font-display text-xl font-semibold text-white">No orders yet</h2>
          <p className="mt-1.5 max-w-sm text-sm text-neutral-400">
            Completed prepaid Razorpay orders, tracking status, and WhatsApp order confirmation will appear here immediately.
          </p>
          <button
            type="button"
            onClick={onBackToStore}
            className="mt-6 inline-flex min-h-[44px] cursor-pointer items-center rounded-lg bg-[#1B9E00] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#158000] hover:text-white"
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
                className={`rounded-xl bg-[#121212] p-6 sm:p-7 ${
                  isRecent ? 'ring-2 ring-[#29B6F6]' : 'ring-1 ring-white/12'
                }`}
              >
                {isRecent && status !== 'Cancelled' && (
                  <div className="mb-5 rounded-xl bg-[#0A161D] p-4 ring-1 ring-[#29B6F6]/40 print:hidden">
                    <div className="flex items-start gap-2.5">
                      <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[#29B6F6]" aria-hidden="true" />
                      <div className="flex-1">
                        <p className="text-sm font-bold text-white">
                          {order.mode === 'live'
                            ? 'Order Confirmed — Thank you!'
                            : 'Preview Order Recorded!'}
                        </p>
                        <p className="mt-0.5 text-xs text-neutral-200">
                          Send your full order details &amp; delivery address directly to our WhatsApp for fast dispatch confirmation.
                        </p>
                        {ownerWaUrl && (
                          <a
                            href={ownerWaUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="mt-3 inline-flex min-h-[42px] items-center gap-2 rounded-full bg-[#1B9E00] px-5 py-2 text-xs font-bold text-white shadow-sm transition-colors hover:bg-[#158000]"
                          >
                            <MessageCircle className="h-4 w-4" aria-hidden="true" />
                            <span>Send Order &amp; Full Address on WhatsApp</span>
                          </a>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-white/12 pb-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-mono text-base font-semibold text-white tabular-nums">
                        {order.orderNumber}
                      </h2>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                          status === 'Cancelled'
                            ? 'bg-[#3A1115] text-red-300'
                            : 'bg-[#29B6F6]/15 text-white'
                        }`}
                      >
                        {status}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-neutral-400">
                      {dateLabel}
                      <span className="mx-1.5" aria-hidden="true">·</span>
                      Razorpay {order.paymentMethod}
                      <span className="mx-1.5" aria-hidden="true">·</span>
                      {order.paymentStatus}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="font-mono text-lg font-semibold text-white tabular-nums">
                      {formatInr(order.totalInr)}
                    </p>
                    <p className="font-mono text-[11px] text-neutral-400 tabular-nums">
                      {order.razorpayPaymentId}
                    </p>
                  </div>
                </div>

                {/* Live tracking stepper */}
                <div className="border-b border-white/10 pb-4">
                  <TrackingStepper status={status} />
                  {status === 'Cancelled' && order.cancelReason && (
                    <p className="mt-2 text-xs text-neutral-400">
                      <strong>Reason:</strong> {order.cancelReason}
                    </p>
                  )}
                  {(order.courierName || order.trackingNumber || order.statusNote) && (
                    <div className="mt-3 rounded-lg bg-[#181818] px-3.5 py-2.5 text-xs text-neutral-200 ring-1 ring-white/10">
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                        {order.courierName && (
                          <span className="inline-flex items-center gap-1">
                            <Package className="h-3.5 w-3.5 text-[#29B6F6]" />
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
                              className="cursor-pointer text-[11px] font-semibold text-[#29B6F6] underline"
                            >
                              {copiedTracking === order.trackingNumber ? 'Copied' : 'Copy'}
                            </button>
                          </span>
                        )}
                      </div>
                      {order.statusNote && <p className="mt-1 text-neutral-400">{order.statusNote}</p>}
                    </div>
                  )}
                </div>

                <ul className="divide-y divide-white/10 py-2">
                  {order.items.map((item) => (
                    <li
                      key={`${order.orderNumber}-${item.productId}-${item.variant}`}
                      className="flex items-center justify-between gap-4 py-2.5 text-sm"
                    >
                      <span className="text-neutral-200">
                        {item.name}
                        <span className="text-neutral-400">
                          {' '}· {item.variant} · ×{item.quantity}
                        </span>
                      </span>
                      <span className="font-mono text-white tabular-nums">
                        {formatInr(item.lineTotalInr)}
                      </span>
                    </li>
                  ))}
                </ul>

                {order.discountInr && order.discountInr > 0 ? (
                  <div className="flex items-center justify-between border-t border-white/10 py-2 text-xs text-[#4ADE80]">
                    <span>Promo discount ({order.promoCode || 'OFFER'})</span>
                    <span className="font-mono font-semibold tabular-nums">
                      −{formatInr(order.discountInr)}
                    </span>
                  </div>
                ) : null}

                <div className="mt-2 grid grid-cols-1 gap-4 border-t border-white/12 pt-4 text-xs text-neutral-400 sm:grid-cols-2">
                  <div>
                    <p className="font-semibold text-white">Customer</p>
                    <p className="mt-1">{order.customer.fullName}</p>
                    <p>{order.customer.email}</p>
                    <p className="font-mono tabular-nums">{order.customer.phone}</p>
                  </div>
                  <div>
                    <p className="font-semibold text-white">Full Delivery Address</p>
                    <p className="mt-1 leading-relaxed text-neutral-200">
                      {formatFullAddress(order.customer)}
                    </p>
                  </div>
                </div>

                {/* Existing Return Request Status Banner */}
                {order.returnRequest && (
                  <div className="mt-4 rounded-xl bg-[#1F1707] p-4 text-xs text-amber-100 ring-1 ring-amber-500/35">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 font-bold">
                        <RotateCcw className="h-3.5 w-3.5 text-[#29B6F6]" />
                        Return Request — {order.returnRequest.status}
                      </span>
                      <span className="text-[11px] text-amber-300">
                        {new Date(order.returnRequest.requestedAt).toLocaleDateString('en-IN')}
                      </span>
                    </div>
                    <p className="mt-1">
                      <strong>Reason:</strong> {order.returnRequest.reason}
                    </p>
                    <p className="mt-0.5 text-amber-200">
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

                {/* Inline Cancel Order confirmation box (ONLY before Packed) */}
                {allowCancel && cancellingId === order.orderNumber && (
                  <div className="mt-4 rounded-xl bg-[#260B0D] p-4 ring-1 ring-red-500/35 print:hidden">
                    <p className="text-xs font-bold text-red-200">Cancel Order {order.orderNumber}?</p>
                    <p className="mt-0.5 text-[11px] text-red-300">
                      This order has not been packed yet, so you can cancel it now.
                    </p>
                    <input
                      type="text"
                      value={cancelReason}
                      onChange={(e) => setCancelReason(e.target.value)}
                      placeholder="Optional reason (e.g., ordered by mistake)"
                      className="mt-2.5 w-full rounded-lg border border-red-500/40 bg-[#121212] px-3 py-2 text-xs text-white focus:border-red-500 focus:outline-none"
                    />
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={cancelSubmitting}
                        onClick={() => handleConfirmCancel(order)}
                        className="min-h-[36px] cursor-pointer rounded-lg bg-red-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60"
                      >
                        {cancelSubmitting ? 'Cancelling...' : 'Confirm Cancel'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setCancellingId(null);
                          setCancelReason('');
                        }}
                        className="min-h-[36px] cursor-pointer rounded-lg bg-[#121212] px-4 py-1.5 text-xs font-semibold text-neutral-200 ring-1 ring-white/12 hover:bg-[#1A1A1A]"
                      >
                        Keep Order
                      </button>
                    </div>
                  </div>
                )}

                {/* Inline 6-Day Return + Bank Account Details Form (auto-hidden after 6 days) */}
                {returnEligibility.eligible && returnOpenId === order.orderNumber && (
                  <form
                    onSubmit={(e) => handleSubmitReturn(e, order)}
                    className="mt-4 rounded-xl bg-[#181818] p-4 ring-1 ring-white/12 print:hidden"
                  >
                    <p className="text-xs font-bold text-white">
                      Request Return &amp; Refund Bank Details
                    </p>
                    <p className="mt-0.5 text-[11px] text-neutral-400">
                      Time remaining in 6-day return window:{' '}
                      <strong>
                        {returnEligibility.daysLeft > 0
                          ? `${returnEligibility.daysLeft}d ${returnEligibility.hoursLeft}h left`
                          : `${returnEligibility.hoursLeft}h left`}
                      </strong>
                    </p>
                    <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div className="sm:col-span-2">
                        <label className="block text-[11px] font-semibold text-neutral-200">
                          Reason for Return *
                        </label>
                        <select
                          value={returnReason}
                          onChange={(e) => setReturnReason(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-white/20 bg-[#121212] px-3 py-2 text-xs text-white focus:border-[#29B6F6] focus:outline-none"
                        >
                          {RETURN_REASONS.map((r) => (
                            <option key={r} value={r}>
                              {r}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-neutral-200">
                          Account Holder Name *
                        </label>
                        <input
                          type="text"
                          required
                          value={bankAccountHolder}
                          onChange={(e) => setBankAccountHolder(e.target.value)}
                          placeholder="Full name as on bank passbook"
                          className="mt-1 w-full rounded-lg border border-white/20 bg-[#121212] px-3 py-2 text-xs text-white focus:border-[#29B6F6] focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-neutral-200">
                          Bank Name *
                        </label>
                        <input
                          type="text"
                          required
                          value={bankName}
                          onChange={(e) => setBankName(e.target.value)}
                          placeholder="e.g. SBI / HDFC / Axis"
                          className="mt-1 w-full rounded-lg border border-white/20 bg-[#121212] px-3 py-2 text-xs text-white focus:border-[#29B6F6] focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-neutral-200">
                          Bank Account Number *
                        </label>
                        <input
                          type="text"
                          required
                          value={accountNumber}
                          onChange={(e) => setAccountNumber(e.target.value)}
                          placeholder="Account number"
                          className="mt-1 w-full rounded-lg border border-white/20 bg-[#121212] px-3 py-2 font-mono text-xs text-white focus:border-[#29B6F6] focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-neutral-200">
                          IFSC / SWIFT / Routing Code *
                        </label>
                        <input
                          type="text"
                          required
                          value={ifscCode}
                          onChange={(e) => setIfscCode(e.target.value.toUpperCase())}
                          placeholder="e.g. SBIN0001234"
                          className="mt-1 w-full rounded-lg border border-white/20 bg-[#121212] px-3 py-2 font-mono text-xs uppercase text-white focus:border-[#29B6F6] focus:outline-none"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-[11px] font-semibold text-neutral-200">
                          UPI ID (optional, for faster refund in India)
                        </label>
                        <input
                          type="text"
                          value={upiId}
                          onChange={(e) => setUpiId(e.target.value)}
                          placeholder="name@okaxis"
                          className="mt-1 w-full rounded-lg border border-white/20 bg-[#121212] px-3 py-2 text-xs text-white focus:border-[#29B6F6] focus:outline-none"
                        />
                      </div>
                    </div>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button
                        type="submit"
                        disabled={returnSubmitting}
                        className="min-h-[38px] cursor-pointer rounded-lg bg-[#1B9E00] px-4 py-2 text-xs font-semibold text-white hover:bg-[#158000] hover:text-white disabled:opacity-60"
                      >
                        {returnSubmitting ? 'Submitting...' : 'Submit Return Request'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setReturnOpenId(null)}
                        className="min-h-[38px] cursor-pointer rounded-lg bg-[#121212] px-4 py-2 text-xs font-semibold text-neutral-200 ring-1 ring-white/12 hover:bg-[#262626]"
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                )}

                {/* Action buttons row */}
                <div className="mt-4 flex flex-wrap items-center gap-2.5 border-t border-white/10 pt-4 print:hidden">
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
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#1E1E1E] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#262626]"
                    >
                      <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Email Support</span>
                    </a>
                  )}
                  {allowCancel && cancellingId !== order.orderNumber && (
                    <button
                      type="button"
                      onClick={() => {
                        setCancellingId(order.orderNumber);
                        setReturnOpenId(null);
                      }}
                      className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-lg bg-[#260B0D] px-3.5 py-2 text-xs font-semibold text-red-300 ring-1 ring-red-500/35 transition-colors hover:bg-[#3A1115]"
                    >
                      <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Cancel Order</span>
                    </button>
                  )}
                  {returnEligibility.eligible && returnOpenId !== order.orderNumber && (
                    <button
                      type="button"
                      onClick={() => {
                        setReturnOpenId(order.orderNumber);
                        setCancellingId(null);
                      }}
                      className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-lg bg-[#0A161D] px-3.5 py-2 text-xs font-semibold text-[#29B6F6] ring-1 ring-[#29B6F6]/50 transition-colors hover:bg-[#158000]/20"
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
    </section>
  );
}
