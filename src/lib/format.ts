import type { OrderStatus, PaymentStatus, TableStatus } from '../types/domain';

export function formatMoney(cents: number, currencyCode = 'USD'): string {
  const amount = (Number.isFinite(cents) ? cents : 0) / 100;
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: currencyCode || 'USD',
      minimumFractionDigits: 2,
    }).format(amount);
  } catch {
    return `$${amount.toFixed(2)}`;
  }
}

export function formatTimestamp(ts: unknown): string {
  if (!ts) return 'Just now';
  try {
    if (typeof ts === 'object' && ts !== null && 'toDate' in ts && typeof (ts as { toDate: () => Date }).toDate === 'function') {
      return (ts as { toDate: () => Date }).toDate().toLocaleString('en-US', {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    }
    if (typeof ts === 'string' || typeof ts === 'number') {
      return new Date(ts).toLocaleString('en-US', {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    }
  } catch {
    return 'Recent';
  }
  return 'Recent';
}

export function getMinutesElapsed(ts: unknown): number {
  if (!ts) return 0;
  try {
    let date: Date | null = null;
    if (typeof ts === 'object' && ts !== null && 'toDate' in ts && typeof (ts as { toDate: () => Date }).toDate === 'function') {
      date = (ts as { toDate: () => Date }).toDate();
    } else if (typeof ts === 'string' || typeof ts === 'number') {
      date = new Date(ts);
    }
    if (!date) return 0;
    return Math.max(0, Math.floor((Date.now() - date.getTime()) / 60000));
  } catch {
    return 0;
  }
}

export const ORDER_STATUS_META: Record<
  OrderStatus,
  { label: string; colorClass: string }
> = {
  pending: { label: 'Pending Confirmation', colorClass: 'text-amber-700 bg-amber-50 border-amber-200' },
  confirmed: { label: 'Confirmed', colorClass: 'text-sky-700 bg-sky-50 border-sky-200' },
  preparing: { label: 'In Kitchen', colorClass: 'text-orange-700 bg-orange-50 border-orange-200' },
  ready: { label: 'Ready for Service', colorClass: 'text-emerald-700 bg-emerald-50 border-emerald-200' },
  out_for_delivery: { label: 'Out for Delivery', colorClass: 'text-indigo-700 bg-indigo-50 border-indigo-200' },
  completed: { label: 'Completed', colorClass: 'text-stone-700 bg-stone-100 border-stone-200' },
  cancelled: { label: 'Cancelled', colorClass: 'text-red-700 bg-red-50 border-red-200' },
  refunded: { label: 'Refunded', colorClass: 'text-rose-700 bg-rose-50 border-rose-200' },
};

export const PAYMENT_STATUS_META: Record<
  PaymentStatus,
  { label: string; colorClass: string }
> = {
  unpaid: { label: 'Unpaid', colorClass: 'text-amber-700' },
  paid: { label: 'Paid', colorClass: 'text-emerald-700' },
  partially_refunded: { label: 'Partial Refund', colorClass: 'text-orange-700' },
  refunded: { label: 'Refunded', colorClass: 'text-rose-700' },
};

export const TABLE_STATUS_META: Record<
  TableStatus,
  { label: string; surfaceClass: string }
> = {
  available: { label: 'Available', surfaceClass: 'bg-white border-stone-200 text-stone-900' },
  occupied: { label: 'Occupied', surfaceClass: 'bg-emerald-50 border-emerald-300 text-emerald-950' },
  reserved: { label: 'Reserved', surfaceClass: 'bg-amber-50 border-amber-300 text-amber-950' },
  cleaning: { label: 'Clearing', surfaceClass: 'bg-stone-100 border-stone-300 text-stone-700' },
};

export function sanitizeId(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64) || `id-${Date.now()}`;
}
