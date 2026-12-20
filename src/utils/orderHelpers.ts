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
    customerSummary: 'Payment received. Your order is confirmed and queued for packing.',
  },
  Packed: {
    label: 'Packed',
    customerSummary: 'Your items have been packed carefully and are ready for pickup.',
  },
  Shipped: {
    label: 'Shipped',
    customerSummary: 'Your parcel is on the way with our courier partner.',
  },
  Delivered: {
    label: 'Delivered',
    customerSummary: 'Your order has been delivered. Thank you for shopping with us!',
  },
};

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

  const lines = [
    `🛍️ *New Order — ${settings.storeName}*`,
    `Order ID: ${order.orderNumber}`,
    `Status: ${order.fulfillmentStatus || 'Confirmed'} (${order.paymentStatus})`,
    `Payment: Razorpay ${order.paymentMethod}`,
    `Payment ID: ${order.razorpayPaymentId}`,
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
    `*Total Paid: ${formatInr(order.totalInr)}*`,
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
