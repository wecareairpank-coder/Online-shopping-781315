import { Printer, X } from 'lucide-react';
import { formatInr } from '../catalog/pricing';
import type { OrderRecord, StoreSettings } from '../types';
import { formatFullAddress, isPaidOrder } from '../utils/orderHelpers';

interface InvoiceModalProps {
  order: OrderRecord | null;
  settings: StoreSettings;
  onClose: () => void;
}

export function InvoiceModal({ order, settings, onClose }: InvoiceModalProps) {
  if (!order) return null;

  const paid = isPaidOrder(order);
  const dateStr = new Date(order.createdAt).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 backdrop-blur-[2px] print:static print:bg-white print:p-0 dark:bg-black/80"
      role="dialog"
      aria-modal="true"
      aria-label={`Invoice for order ${order.orderNumber}`}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white text-[#111827] shadow-2xl ring-1 ring-slate-200 print:max-h-none print:rounded-none print:shadow-none print:ring-0"
      >
        {/* Top Action Bar (hidden when printing) */}
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-5 py-3 print:hidden">
          <span className="text-xs font-bold text-slate-700">
            Invoice / Bill · {order.orderNumber}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex min-h-[34px] cursor-pointer items-center gap-1.5 rounded-full bg-[#1B9E00] px-4 py-1.5 text-xs font-bold text-white hover:bg-[#158000]"
            >
              <Printer className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Print / Save PDF</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close invoice"
              className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-slate-600 hover:bg-slate-200"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Printable Invoice Content */}
        <div className="overflow-y-auto p-6 sm:p-8 print:overflow-visible">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-5">
            <div>
              <h2 className="font-display text-2xl font-extrabold tracking-tight text-[#111827]">
                {settings.storeName}
              </h2>
              <p className="mt-1 text-xs text-slate-600">
                {settings.supportEmail}
                {settings.supportPhone ? ` · ${settings.supportPhone}` : ''}
              </p>
            </div>
            <div className="text-left sm:text-right">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Order Invoice
              </p>
              <p className="mt-0.5 font-mono text-base font-bold text-[#111827]">
                {order.orderNumber}
              </p>
              <p className="text-xs text-slate-500">Date: {dateStr}</p>
            </div>
          </div>

          {/* Billing & Payment Metadata */}
          <div className="mt-5 grid grid-cols-1 gap-4 text-xs sm:grid-cols-2">
            <div>
              <p className="font-bold uppercase tracking-wider text-slate-500">Billed &amp; Ship To</p>
              <p className="mt-1 font-semibold text-[#111827]">{order.customer.fullName}</p>
              <p className="text-slate-600">{order.customer.phone}</p>
              <p className="text-slate-600">{order.customer.email}</p>
              <p className="mt-1 leading-relaxed text-slate-700">
                {formatFullAddress(order.customer)}
              </p>
            </div>
            <div className="sm:text-right">
              <p className="font-bold uppercase tracking-wider text-slate-500">Payment Summary</p>
              <p className="mt-1 text-slate-700">
                <strong>Method:</strong>{' '}
                {paid ? `Razorpay (${order.paymentMethod})` : 'Cash on Delivery'}
              </p>
              <p className="text-slate-700">
                <strong>Payment Status:</strong> {order.paymentStatus}
              </p>
              <p className="text-slate-700">
                <strong>Order Status:</strong> {order.fulfillmentStatus || 'Confirmed'}
              </p>
              {paid && order.razorpayPaymentId && (
                <p className="mt-0.5 font-mono text-[11px] text-slate-500">
                  Ref: {order.razorpayPaymentId}
                </p>
              )}
            </div>
          </div>

          {/* Items Table */}
          <div className="mt-6 overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-y border-slate-300 bg-slate-50 text-slate-600">
                  <th className="py-2.5 pl-2 font-semibold">Item</th>
                  <th className="py-2.5 font-semibold">Option / Size</th>
                  <th className="py-2.5 text-right font-semibold">Qty</th>
                  <th className="py-2.5 text-right font-semibold">Rate</th>
                  <th className="py-2.5 pr-2 text-right font-semibold">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {order.items.map((item) => (
                  <tr key={`${item.productId}-${item.variant}`}>
                    <td className="py-2.5 pl-2 font-medium text-[#111827]">{item.name}</td>
                    <td className="py-2.5 text-slate-600">{item.variant}</td>
                    <td className="py-2.5 text-right font-mono tabular-nums">{item.quantity}</td>
                    <td className="py-2.5 text-right font-mono tabular-nums">
                      {formatInr(item.unitPriceInr)}
                    </td>
                    <td className="py-2.5 pr-2 text-right font-mono font-semibold tabular-nums">
                      {formatInr(item.lineTotalInr)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Totals */}
          <div className="mt-5 flex justify-end">
            <dl className="w-full max-w-xs space-y-1.5 text-xs">
              <div className="flex justify-between text-slate-600">
                <dt>Subtotal</dt>
                <dd className="font-mono tabular-nums">{formatInr(order.subtotalInr)}</dd>
              </div>
              {order.discountInr && order.discountInr > 0 ? (
                <div className="flex justify-between text-emerald-700">
                  <dt>Promo Discount ({order.promoCode || 'OFFER'})</dt>
                  <dd className="font-mono tabular-nums">−{formatInr(order.discountInr)}</dd>
                </div>
              ) : null}
              <div className="flex justify-between text-slate-600">
                <dt>Shipping</dt>
                <dd className="font-mono tabular-nums">
                  {order.shippingInr === 0 ? 'Free' : formatInr(order.shippingInr)}
                </dd>
              </div>
              <div className="flex justify-between border-t border-slate-300 pt-2 text-sm font-bold text-[#111827]">
                <dt>{paid ? 'Total Paid' : 'Total Due on Delivery'}</dt>
                <dd className="font-mono tabular-nums">{formatInr(order.totalInr)}</dd>
              </div>
            </dl>
          </div>

          <p className="mt-8 border-t border-slate-200 pt-4 text-center text-[11px] text-slate-500">
            Thank you for shopping with {settings.storeName}! Cancel before packing or request a
            return within 6 days of delivery from your Orders page.
          </p>
        </div>
      </div>
    </div>
  );
}
