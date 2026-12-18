import { auth } from './firebase';
import type { OrderType, PaymentMethod, ServerQuoteResponse } from '../types/domain';

async function getAuthHeaders(): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Please sign in with Google to complete this operation.');
  }
  const token = await user.getIdToken();
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };
}

export async function requestOrderQuote(params: {
  branchId: string;
  orderType: OrderType;
  channel: 'web' | 'pos';
  items: Array<{
    menuItemId: string;
    quantity: number;
    modifierIds: string[];
    notes?: string;
  }>;
  promoCode?: string;
  tipCents?: number;
}): Promise<ServerQuoteResponse> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/orders/quote', {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
  });
  const data = (await res.json()) as ServerQuoteResponse & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || 'Failed to compute server order quote');
  }
  return data;
}

export async function processServerPayment(params: {
  orderId: string;
  orderNumber: string;
  amountCents: number;
  tipCents: number;
  method: PaymentMethod;
  serverQuoteSignature: string;
}): Promise<{
  status: 'succeeded';
  transactionRef: string;
  amountCents: number;
  tipCents: number;
  method: PaymentMethod;
  processedByUid: string;
}> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/payments/process', {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Payment capture failed');
  }
  return data;
}

export async function processServerRefund(params: {
  paymentId: string;
  amountCents: number;
  alreadyRefundedCents: number;
  refundAmountCents: number;
  reason: string;
}): Promise<{
  ok: boolean;
  nextRefundedTotal: number;
  nextStatus: 'partially_refunded' | 'refunded';
  reason: string;
  refundRef: string;
}> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/payments/refund', {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Refund validation failed');
  }
  return data;
}

export async function invalidateServerCatalog(): Promise<void> {
  if (!auth.currentUser) return;
  const headers = await getAuthHeaders();
  await fetch('/api/catalog/invalidate', { method: 'POST', headers });
}

export async function broadcastOperationalEvent(
  type: string,
  payload: Record<string, unknown>,
  rooms?: string[],
): Promise<void> {
  if (!auth.currentUser) return;
  try {
    const headers = await getAuthHeaders();
    await fetch('/api/events/broadcast', {
      method: 'POST',
      headers,
      body: JSON.stringify({ type, payload, rooms }),
    });
  } catch {
    // WebSocket broadcast is best-effort alongside Firestore persistence
  }
}

export async function exportSanitizedCsv(params: {
  headers: string[];
  rows: Array<Array<string | number>>;
  filename: string;
}): Promise<string> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/reports/export', {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
  });
  if (!res.ok) {
    throw new Error('Failed to generate CSV report');
  }
  return res.text();
}
