import { formatInr, getCountryByCode } from '../catalog/pricing';
import type { OrderFulfillmentStatus, OrderRecord, StoreSettings } from '../types';

export const FULFILLMENT_STEPS: OrderFulfillmentStatus[] = [
  'Confirmed',
  'Packed',
  'Shipped',
  'Delivered',
];

export const FULFILLMENT_META: Record<
  OrderFulfillmentStatus,
  { label: string; customerSummary: string }
> = {
  Confirmed: {
    label: 'Confirmed',
    customerSummary: 'Order placed. You can still cancel before the order is packed.',
  },
  Packed: {
    label: 'Packed',
    customerSummary: 'Your items have been packed carefully. Cancellation is no longer available.',
  },
  Shipped: {
    label: 'Shipped',
    customerSummary: 'Your parcel is on the way with our courier partner.',
  },
  Delivered: {
    label: 'Delivered',
    customerSummary: 'Your order has been delivered. Returns are accepted within 6 days of delivery.',
  },
  Cancelled: {
    label: 'Cancelled',
    customerSummary: 'This order was cancelled before packing.',
  },
};

export const RETURN_WINDOW_DAYS = 6;
const RETURN_WINDOW_MS = RETURN_WINDOW_DAYS * 24 * 60 * 60 * 1000;

export function canCancelOrder(order: Pick<OrderRecord, 'fulfillmentStatus'>): boolean {
  const status = order.fulfillmentStatus || 'Confirmed';
  return status === 'Confirmed';
}

export function isPaidOrder(order: Pick<OrderRecord, 'paymentMethod' | 'paymentStatus'>): boolean {
  return order.paymentMethod !== 'COD' && order.paymentStatus !== 'COD Pending';
}

export function buildProductShareUrl(productId: string): string {
  if (typeof window === 'undefined') return `?p=${encodeURIComponent(productId)}`;
  const url = new URL(window.location.href);
  url.search = '';
  url.hash = '';
  url.searchParams.set('p', productId);
  return url.toString();
}

export function buildCompactResellUrl(
  productId: string,
  resellerId: string,
  marginInr: number
): string {
  if (typeof window === 'undefined') {
    return `?p=${encodeURIComponent(productId)}&r=${encodeURIComponent(resellerId)}&m=${Math.round(marginInr)}`;
  }
  const url = new URL(window.location.href);
  url.search = '';
  url.hash = '';
  url.searchParams.set('p', productId);
  url.searchParams.set('r', resellerId);
  url.searchParams.set('m', String(Math.round(marginInr)));
  return url.toString();
}

export function buildShortCodeUrl(code: string): string {
  if (typeof window === 'undefined') return `?s=${encodeURIComponent(code)}`;
  const url = new URL(window.location.href);
  url.search = '';
  url.hash = '';
  url.searchParams.set('s', code);
  return url.toString();
}

export interface ReturnEligibility {
  eligible: boolean;
  expired: boolean;
  alreadyRequested: boolean;
  daysLeft: number;
  hoursLeft: number;
  expiresAtIso?: string;
}

export function getReturnEligibility(
  order: Pick<OrderRecord, 'fulfillmentStatus' | 'deliveredAt' | 'returnRequest'>,
  nowMs: number = Date.now()
): ReturnEligibility {
  if (order.returnRequest) {
    return { eligible: false, expired: false, alreadyRequested: true, daysLeft: 0, hoursLeft: 0 };
  }
  if (order.fulfillmentStatus !== 'Delivered' || !order.deliveredAt) {
    return { eligible: false, expired: false, alreadyRequested: false, daysLeft: 0, hoursLeft: 0 };
  }
  const deliveredMs = new Date(order.deliveredAt).getTime();
  if (!Number.isFinite(deliveredMs)) {
    return { eligible: false, expired: false, alreadyRequested: false, daysLeft: 0, hoursLeft: 0 };
  }
  const expiresMs = deliveredMs + RETURN_WINDOW_MS;
  const remainingMs = expiresMs - nowMs;
  if (remainingMs <= 0) {
    return {
      eligible: false,
      expired: true,
      alreadyRequested: false,
      daysLeft: 0,
      hoursLeft: 0,
      expiresAtIso: new Date(expiresMs).toISOString(),
    };
  }
  const daysLeft = Math.floor(remainingMs / (24 * 60 * 60 * 1000));
  const hoursLeft = Math.max(1, Math.ceil((remainingMs % (24 * 60 * 60 * 1000)) / (60 * 60 * 1000)));
  return {
    eligible: true,
    expired: false,
    alreadyRequested: false,
    daysLeft,
    hoursLeft,
    expiresAtIso: new Date(expiresMs).toISOString(),
  };
}

export function formatFullAddress(customer: OrderRecord['customer']): string {
  if (!customer.address) return 'Digital delivery (no physical address)';
  const parts = [
    customer.address.trim(),
    customer.landmark?.trim() ? `Landmark: ${customer.landmark.trim()}` : '',
    [customer.city?.trim(), customer.state?.trim()].filter(Boolean).join(', '),
    customer.pincode?.trim() ? `PIN/ZIP: ${customer.pincode.trim()}` : '',
    getCountryByCode(customer.country).name,
  ].filter(Boolean);
  return parts.join(', ');
}

export function buildWhatsAppOrderMessage(order: OrderRecord, settings: StoreSettings): string {
  const itemLines = order.items
    .map(
      (item, idx) =>
        `${idx + 1}. ${item.name} (${item.variant}) x${item.quantity} — ${formatInr(item.lineTotalInr)}`
    )
    .join('\n');

  const isCod = order.paymentMethod === 'COD' || order.paymentStatus === 'COD Pending';
  const lines = [
    `🛍️ *New Order — ${settings.storeName}*`,
    `Order ID: ${order.orderNumber}`,
    `Status: ${order.fulfillmentStatus || 'Confirmed'} (${order.paymentStatus})`,
    `Payment: ${isCod ? 'Cash on Delivery (Collect on delivery)' : `Razorpay ${order.paymentMethod}`}`,
    ...(isCod ? [] : [`Payment ID: ${order.razorpayPaymentId}`]),
    '',
    '*Ordered Items:*',
    itemLines,
    '',
    `Subtotal: ${formatInr(order.subtotalInr)}`,
  ];

  if (order.discountInr && order.discountInr > 0) {
    lines.push(`Promo Discount (${order.promoCode || 'OFFER'}): -${formatInr(order.discountInr)}`);
  }

  lines.push(
    `Shipping (${order.shippingZone === 'international' ? 'Worldwide' : order.shippingZone === 'digital' ? 'Digital' : 'India'}): ${order.shippingInr === 0 ? 'Free' : formatInr(order.shippingInr)}`,
    `*${isCod ? 'Total Due on Delivery' : 'Total Paid'}: ${formatInr(order.totalInr)}*`,
    '',
    '*Customer Details:*',
    `Name: ${order.customer.fullName}`,
    `Phone: ${order.customer.phone}`,
    `Email: ${order.customer.email}`,
    '',
    '*Full Delivery Address:*',
    formatFullAddress(order.customer)
  );

  return lines.join('\n');
}

export function buildOwnerWhatsAppUrl(order: OrderRecord, settings: StoreSettings): string | null {
  const digits = (settings.supportWhatsapp || '').replace(/\D/g, '');
  if (!digits) return null;
  const text = buildWhatsAppOrderMessage(order, settings);
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

export function buildCustomerWhatsAppUrl(order: OrderRecord, settings: StoreSettings): string | null {
  const digits = (order.customer.phone || '').replace(/\D/g, '');
  if (digits.length < 7) return null;
  const status = order.fulfillmentStatus || 'Confirmed';
  const lines = [
    `Hi ${order.customer.fullName},`,
    `Update on your ${settings.storeName} order *${order.orderNumber}*:`,
    `Current Status: *${status}*`,
  ];
  if (order.courierName) lines.push(`Courier: ${order.courierName}`);
  if (order.trackingNumber) lines.push(`Tracking ID: ${order.trackingNumber}`);
  if (order.statusNote) lines.push(`Note: ${order.statusNote}`);
  lines.push('', 'Thank you for shopping with us!');
  return `https://wa.me/${digits}?text=${encodeURIComponent(lines.join('\n'))}`;
}

export function buildOrderUpdateEmailContent(
  order: OrderRecord,
  settings: StoreSettings,
  statusOverride?: OrderFulfillmentStatus
): { subject: string; body: string } {
  const status = statusOverride || order.fulfillmentStatus || 'Confirmed';
  const isCod = order.paymentMethod === 'COD' || order.paymentStatus === 'COD Pending';
  const itemLines = order.items
    .map(
      (item, idx) =>
        `${idx + 1}. ${item.name} (${item.variant}) x${item.quantity} - ${formatInr(item.lineTotalInr)}`
    )
    .join('\n');

  let headline = `Your order ${order.orderNumber} status has been updated to: ${status}.`;
  if (status === 'Confirmed') {
    headline = `Thank you for ordering from ${settings.storeName}! Your order ${order.orderNumber} is confirmed.`;
  } else if (status === 'Packed') {
    headline = `Good news! Your order ${order.orderNumber} has been packed and is getting ready for dispatch.`;
  } else if (status === 'Shipped') {
    headline = `Your order ${order.orderNumber} has been shipped and is on the way!`;
  } else if (status === 'Delivered') {
    headline = `Your order ${order.orderNumber} has been delivered. If you need any help, returns are accepted within 6 days of delivery.`;
  } else if (status === 'Cancelled') {
    headline = isCod
      ? `Your Cash on Delivery order ${order.orderNumber} has been cancelled.`
      : `Your prepaid order ${order.orderNumber} has been cancelled. Our team will process your refund to the submitted bank account.`;
  }

  const lines = [
    `Hi ${order.customer.fullName},`,
    '',
    headline,
    '',
    `Order ID: ${order.orderNumber}`,
    `Status: ${status}`,
    `Payment: ${isCod ? 'Cash on Delivery (Pay on delivery)' : `Razorpay ${order.paymentMethod} (${order.paymentStatus})`}`,
    `Total: ${formatInr(order.totalInr)}`,
  ];

  if (order.courierName) lines.push(`Courier: ${order.courierName}`);
  if (order.trackingNumber) lines.push(`Tracking ID: ${order.trackingNumber}`);
  if (order.statusNote) lines.push(`Note: ${order.statusNote}`);

  lines.push('', 'Ordered Items:', itemLines);

  if (order.returnRequest) {
    lines.push(
      '',
      `Return Status: ${order.returnRequest.status}`,
      ...(order.returnRequest.adminNote ? [`Return Note: ${order.returnRequest.adminNote}`] : [])
    );
  }

  lines.push(
    '',
    'For any questions, simply reply to this email' +
      (settings.supportPhone ? ` or call us at ${settings.supportPhone}` : '') +
      '.',
    '',
    `Regards,`,
    settings.storeName
  );

  return {
    subject: `${settings.storeName} Order ${order.orderNumber} — ${status}`,
    body: lines.join('\n'),
  };
}

export function buildCustomerMailtoUrl(
  order: OrderRecord,
  subject: string,
  body: string
): string | null {
  const email = (order.customer.email || '').trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  return `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

export function buildCustomerGmailComposeUrl(
  order: OrderRecord,
  subject: string,
  body: string
): string | null {
  const email = (order.customer.email || '').trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  return `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(email)}&su=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}


