import { FormEvent, useState } from 'react';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Copy,
  Mail,
  MessageCircle,
  Package,
  Printer,
  RefreshCw,
  Search,
  ShoppingBag,
  Truck,
} from 'lucide-react';
import { formatInr, getCountryByCode } from '../catalog/pricing';
import { OrderFulfillmentStatus, OrderRecord, StoreSettings } from '../types';
import {
  buildOwnerWhatsAppUrl,
  formatFullAddress,
  FULFILLMENT_META,
  FULFILLMENT_STEPS,
} from '../utils/orderHelpers';

interface OrdersViewProps {
  orders: OrderRecord[];
  settings: StoreSettings;
  highlightedOrderNumber: string | null;
  onBackToStore: () => void;
  onRefreshOrders: () => Promise<void> | void;
}

interface TrackLookupResult {
  orderNumber: string;
  fulfillmentStatus: OrderFulfillmentStatus;
  courierName?: string;
  trackingNumber?: string;
  statusNote?: string;
  updatedAt: string;
  createdAt: string;
  paymentMethod: string;
  paymentStatus: string;
  totalInr: number;
  items: Array<{ name: string; variant: string; quantity: number; lineTotalInr: number }>;
  destination: { city: string; state: string; country: string };
}

function TrackingStepper({ status }: { status: OrderFulfillmentStatus }) {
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
                    idx === 0 ? 'bg-transparent' : idx <= activeIdx ? 'bg-[#EA8C1E]' : 'bg-slate-200'
                  }`}
                />
                <div
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold transition-colors ${
                    current
                      ? 'bg-[#EA8C1E] text-[#141E24] ring-4 ring-[#EA8C1E]/20'
                      : done
                        ? 'bg-[#1C2B33] text-white'
                        : 'bg-slate-200 text-slate-500'
                  }`}
                >
                  {done ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : idx + 1}
                </div>
                <div
                  className={`h-1 flex-1 rounded-full ${
                    idx === FULFILLMENT_STEPS.length - 1
                      ? 'bg-transparent'
                      : idx < activeIdx
                        ? 'bg-[#EA8C1E]'
                        : 'bg-slate-200'
                  }`}
                />
              </div>
              <span
                className={`mt-1.5 text-[11px] font-semibold ${
                  current ? 'text-[#C26D0B]' : done ? 'text-[#1C2B33]' : 'text-slate-400'
                }`}
              >
                {step}
              </span>
            </div>
          );
        })}
      </div>
      <p className="mt-2.5 text-center text-xs text-slate-600">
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
}: OrdersViewProps) {
  const [trackInput, setTrackInput] = useState('');
  const [trackLoading, setTrackLoading] = useState(false);
  const [trackError, setTrackError] = useState<string | null>(null);
  const [trackResult, setTrackResult] = useState<TrackLookupResult | null>(null);
  const [copiedTracking, setCopiedTracking] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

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
      // If server returned 404 or isn't running (GitHub Pages), check local orders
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
    <section className="mx-auto max-w-4xl px-4 py-10 sm:px-6 lg:px-8">
      <button
        type="button"
        onClick={onBackToStore}
        className="inline-flex cursor-pointer items-center gap-1.5 text-sm font-medium text-slate-600 transition-colors hover:text-[#1C2B33] print:hidden"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        Back to Store
      </button>

      <div className="mt-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-bold tracking-tight text-[#1C2B33]">
            Orders &amp; Tracking
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Track live delivery status, send your full order to WhatsApp, or print receipts.
          </p>
        </div>
        <div className="flex items-center gap-2 print:hidden">
          {orders.length > 0 && (
            <>
              <button
                type="button"
                onClick={handleRefresh}
                className="inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-lg bg-slate-100 px-3.5 py-2 text-xs font-semibold text-[#1C2B33] transition-colors hover:bg-slate-200"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
                Refresh Status
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-lg bg-slate-100 px-3.5 py-2 text-xs font-semibold text-[#1C2B33] transition-colors hover:bg-slate-200"
              >
                <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                Print
              </button>
            </>
          )}
        </div>
      </div>

      {/* Order Tracking Lookup Box */}
      <div className="mt-6 rounded-2xl bg-white p-5 ring-1 ring-slate-200/90 print:hidden">
        <div className="flex items-center gap-2 text-sm font-semibold text-[#1C2B33]">
          <Truck className="h-4 w-4 text-[#EA8C1E]" aria-hidden="true" />
          <span>Track Your Order by Order ID</span>
        </div>
        <form onSubmit={handleTrackSubmit} className="mt-3 flex flex-col gap-2.5 sm:flex-row">
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="text"
              value={trackInput}
              onChange={(e) => setTrackInput(e.target.value)}
              placeholder="Enter Order ID (e.g., SAIDUL-123456)"
              aria-label="Order ID for tracking"
              className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white pl-10 pr-4 font-mono text-xs uppercase text-[#1C2B33] placeholder:font-sans placeholder:normal-case placeholder:text-slate-400 focus:border-[#EA8C1E] focus:outline-none focus:ring-2 focus:ring-[#EA8C1E]/25"
            />
          </div>
          <button
            type="submit"
            disabled={trackLoading}
            className="inline-flex min-h-[42px] cursor-pointer items-center justify-center rounded-lg bg-[#1C2B33] px-5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#EA8C1E] hover:text-[#141E24] disabled:opacity-60"
          >
            {trackLoading ? 'Checking...' : 'Track Order'}
          </button>
        </form>

        {trackError && (
          <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3.5 py-2 text-xs font-medium text-red-700">
            {trackError}
          </p>
        )}

        {trackResult && (
          <div className="mt-4 rounded-xl bg-slate-50 p-4 ring-1 ring-slate-200/80">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="font-mono text-sm font-semibold text-[#1C2B33]">{trackResult.orderNumber}</p>
                <p className="text-xs text-slate-500">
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
              <span className="rounded-full bg-[#EA8C1E]/15 px-3 py-1 text-xs font-bold text-[#C26D0B]">
                {trackResult.fulfillmentStatus}
              </span>
            </div>
            <TrackingStepper status={trackResult.fulfillmentStatus} />
            {(trackResult.courierName || trackResult.trackingNumber || trackResult.statusNote) && (
              <div className="mt-3 space-y-1 border-t border-slate-200 pt-3 text-xs text-slate-700">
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
                      className="inline-flex cursor-pointer items-center gap-1 rounded bg-white px-2 py-0.5 text-[11px] font-semibold text-[#1C2B33] ring-1 ring-slate-200 hover:bg-slate-100"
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
        <div className="mt-8 flex flex-col items-center justify-center rounded-2xl bg-white px-6 py-16 text-center ring-1 ring-slate-200/80">
          <div className="flex h-14 w-14 items-center justify-center rounded-full bg-slate-100 text-slate-500">
            <ShoppingBag className="h-6 w-6" aria-hidden="true" />
          </div>
          <h2 className="mt-4 font-display text-xl font-semibold text-[#1C2B33]">No orders yet</h2>
          <p className="mt-1.5 max-w-sm text-sm text-slate-600">
            Completed prepaid Razorpay orders, tracking status, and WhatsApp order confirmation will appear here immediately.
          </p>
          <button
            type="button"
            onClick={onBackToStore}
            className="mt-6 inline-flex min-h-[44px] cursor-pointer items-center rounded-lg bg-[#1C2B33] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#EA8C1E] hover:text-[#141E24]"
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
                className={`rounded-xl bg-white p-6 sm:p-7 ${
                  isRecent ? 'ring-2 ring-[#EA8C1E]' : 'ring-1 ring-slate-200/80'
                }`}
              >
                {isRecent && (
                  <div className="mb-5 rounded-xl bg-[#FFF8EE] p-4 ring-1 ring-[#EA8C1E]/40 print:hidden">
                    <div className="flex items-start gap-2.5">
                      <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[#C26D0B]" aria-hidden="true" />
                      <div className="flex-1">
                        <p className="text-sm font-bold text-[#1C2B33]">
                          {order.mode === 'live'
                            ? 'Order Confirmed — Thank you!'
                            : 'Preview Order Recorded!'}
                        </p>
                        <p className="mt-0.5 text-xs text-slate-700">
                          Send your full order details &amp; delivery address directly to our WhatsApp for fast dispatch confirmation.
                        </p>
                        {ownerWaUrl && (
                          <a
                            href={ownerWaUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="mt-3 inline-flex min-h-[42px] items-center gap-2 rounded-full bg-[#16A34A] px-5 py-2 text-xs font-bold text-white shadow-sm transition-colors hover:bg-[#15803D]"
                          >
                            <MessageCircle className="h-4 w-4" aria-hidden="true" />
                            <span>Send Order &amp; Full Address on WhatsApp</span>
                          </a>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-mono text-base font-semibold text-[#1C2B33] tabular-nums">
                        {order.orderNumber}
                      </h2>
                      <span className="rounded-full bg-[#1C2B33]/8 px-2.5 py-0.5 text-[11px] font-bold text-[#1C2B33]">
                        {status}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {dateLabel}
                      <span className="mx-1.5" aria-hidden="true">·</span>
                      Razorpay {order.paymentMethod}
                      <span className="mx-1.5" aria-hidden="true">·</span>
                      {order.paymentStatus}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="font-mono text-lg font-semibold text-[#1C2B33] tabular-nums">
                      {formatInr(order.totalInr)}
                    </p>
                    <p className="font-mono text-[11px] text-slate-500 tabular-nums">
                      {order.razorpayPaymentId}
                    </p>
                  </div>
                </div>

                {/* Live 4-step tracking progress */}
                <div className="border-b border-slate-100 pb-4">
                  <TrackingStepper status={status} />
                  {(order.courierName || order.trackingNumber || order.statusNote) && (
                    <div className="mt-3 rounded-lg bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700 ring-1 ring-slate-200/70">
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                        {order.courierName && (
                          <span className="inline-flex items-center gap-1">
                            <Package className="h-3.5 w-3.5 text-[#EA8C1E]" />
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
                              className="cursor-pointer text-[11px] font-semibold text-[#C26D0B] underline"
                            >
                              {copiedTracking === order.trackingNumber ? 'Copied' : 'Copy'}
                            </button>
                          </span>
                        )}
                      </div>
                      {order.statusNote && <p className="mt-1 text-slate-600">{order.statusNote}</p>}
                    </div>
                  )}
                </div>

                <ul className="divide-y divide-slate-100 py-2">
                  {order.items.map((item) => (
                    <li
                      key={`${order.orderNumber}-${item.productId}-${item.variant}`}
                      className="flex items-center justify-between gap-4 py-2.5 text-sm"
                    >
                      <span className="text-slate-700">
                        {item.name}
                        <span className="text-slate-500">
                          {' '}· {item.variant} · ×{item.quantity}
                        </span>
                      </span>
                      <span className="font-mono text-[#1C2B33] tabular-nums">
                        {formatInr(item.lineTotalInr)}
                      </span>
                    </li>
                  ))}
                </ul>

                {order.discountInr && order.discountInr > 0 ? (
                  <div className="flex items-center justify-between border-t border-slate-100 py-2 text-xs text-emerald-700">
                    <span>Promo discount ({order.promoCode || 'OFFER'})</span>
                    <span className="font-mono font-semibold tabular-nums">
                      −{formatInr(order.discountInr)}
                    </span>
                  </div>
                ) : null}

                <div className="mt-2 grid grid-cols-1 gap-4 border-t border-slate-200 pt-4 text-xs text-slate-600 sm:grid-cols-2">
                  <div>
                    <p className="font-semibold text-[#1C2B33]">Customer</p>
                    <p className="mt-1">{order.customer.fullName}</p>
                    <p>{order.customer.email}</p>
                    <p className="font-mono tabular-nums">{order.customer.phone}</p>
                  </div>
                  <div>
                    <p className="font-semibold text-[#1C2B33]">Full Delivery Address</p>
                    <p className="mt-1 leading-relaxed text-slate-700">
                      {formatFullAddress(order.customer)}
                    </p>
                  </div>
                </div>

                {/* WhatsApp & Email actions */}
                {(ownerWaUrl || settings.supportEmail) && (
                  <div className="mt-4 flex flex-wrap items-center gap-2.5 border-t border-slate-100 pt-4 print:hidden">
                    {ownerWaUrl && (
                      <a
                        href={ownerWaUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#16A34A] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#15803D]"
                      >
                        <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Send Order on WhatsApp</span>
                      </a>
                    )}
                    {settings.supportEmail && (
                      <a
                        href={`mailto:${settings.supportEmail}?subject=${encodeURIComponent(`Order Support: ${order.orderNumber}`)}`}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-slate-100 px-3.5 py-2 text-xs font-semibold text-[#1C2B33] transition-colors hover:bg-slate-200"
                      >
                        <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Email Support</span>
                      </a>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
