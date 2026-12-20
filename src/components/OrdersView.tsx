import { ArrowLeft, CheckCircle2, Mail, MessageCircle, Printer, ShoppingBag } from 'lucide-react';
import { formatInr, getCountryByCode } from '../catalog/pricing';
import { OrderRecord, StoreSettings } from '../types';

interface OrdersViewProps {
  orders: OrderRecord[];
  settings: StoreSettings;
  highlightedOrderNumber: string | null;
  onBackToStore: () => void;
}

export function OrdersView({
  orders,
  settings,
  highlightedOrderNumber,
  onBackToStore,
}: OrdersViewProps) {
  const whatsappDigits = (settings.supportWhatsapp || '').replace(/\D/g, '');
  return (
    <section className="mx-auto max-w-4xl px-4 py-10 sm:px-6 lg:px-8">
      <button
        type="button"
        onClick={onBackToStore}
        className="inline-flex cursor-pointer items-center gap-1.5 text-sm font-medium text-slate-600 transition-colors hover:text-slate-900 print:hidden"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        Back to Store
      </button>

      <div className="mt-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-bold tracking-tight text-slate-900">Orders &amp; Receipts</h1>
          <p className="mt-1 text-sm text-slate-600">
            Saved locally in your browser from prepaid Razorpay checkouts.
          </p>
        </div>
        {orders.length > 0 && (
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-lg bg-slate-100 px-4 py-2 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-200 print:hidden"
          >
            <Printer className="h-3.5 w-3.5" aria-hidden="true" />
            Print Receipt
          </button>
        )}
      </div>

      {orders.length === 0 ? (
        <div className="mt-10 flex flex-col items-center justify-center rounded-2xl bg-white px-6 py-16 text-center ring-1 ring-slate-200/80">
          <div className="flex h-14 w-14 items-center justify-center rounded-full bg-slate-100 text-slate-500">
            <ShoppingBag className="h-6 w-6" aria-hidden="true" />
          </div>
          <h2 className="mt-4 font-display text-xl font-semibold text-slate-900">No orders yet</h2>
          <p className="mt-1.5 max-w-sm text-sm text-slate-600">
            Completed prepaid Razorpay orders and receipts will appear here immediately after checkout.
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
                  <div className="mb-4 flex items-center gap-2 text-sm font-semibold text-[#C26D0B]">
                    <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>
                      {order.mode === 'live'
                        ? 'Payment verified — preparing your order.'
                        : 'Preview order recorded — no real payment was charged.'}
                    </span>
                  </div>
                )}

                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4">
                  <div>
                    <h2 className="font-mono text-base font-medium text-slate-900 tabular-nums">
                      {order.orderNumber}
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {dateLabel}
                      <span className="mx-1.5" aria-hidden="true">·</span>
                      Razorpay {order.paymentMethod}
                      <span className="mx-1.5" aria-hidden="true">·</span>
                      {order.paymentStatus}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="font-mono text-lg font-medium text-slate-900 tabular-nums">
                      {formatInr(order.totalInr)}
                    </p>
                    <p className="font-mono text-[11px] text-slate-500 tabular-nums">
                      {order.razorpayPaymentId}
                    </p>
                  </div>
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
                      <span className="font-mono text-slate-900 tabular-nums">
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
                    <p className="font-semibold text-slate-900">Customer</p>
                    <p className="mt-1">{order.customer.fullName}</p>
                    <p>{order.customer.email}</p>
                    <p className="font-mono tabular-nums">{order.customer.phone}</p>
                  </div>
                  {order.customer.address && (
                    <div>
                      <p className="font-semibold text-slate-900">Delivery Address</p>
                      <p className="mt-1">{order.customer.address}</p>
                      <p>
                        {order.customer.city}, {order.customer.state}{' '}
                        <span className="font-mono tabular-nums">{order.customer.pincode}</span>
                      </p>
                      <p className="font-medium text-slate-800">
                        {getCountryByCode(order.customer.country).name}
                        {order.shippingZone === 'international' ? ' (Worldwide)' : ''}
                      </p>
                    </div>
                  )}
                </div>

                {/* Order-specific WhatsApp & Email Support */}
                {(whatsappDigits || settings.supportEmail) && (
                  <div className="mt-4 flex flex-wrap items-center gap-2.5 border-t border-slate-100 pt-4 print:hidden">
                    {whatsappDigits && (
                      <a
                        href={`https://wa.me/${whatsappDigits}?text=${encodeURIComponent(`Hi ${settings.storeName}, I need help with order ${order.orderNumber}.`)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#16A34A] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#15803D]"
                      >
                        <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>WhatsApp Support</span>
                      </a>
                    )}
                    {settings.supportEmail && (
                      <a
                        href={`mailto:${settings.supportEmail}?subject=${encodeURIComponent(`Order Support: ${order.orderNumber}`)}`}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-slate-100 px-3.5 py-2 text-xs font-semibold text-slate-900 transition-colors hover:bg-slate-200"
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
