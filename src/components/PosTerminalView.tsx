import { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  CreditCard,
  Minus,
  Plus,
  Receipt,
  Trash2,
  UtensilsCrossed,
} from 'lucide-react';
import { doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { useRestaurant } from '../context/RestaurantContext';
import {
  broadcastOperationalEvent,
  processServerPayment,
  requestOrderQuote,
} from '../lib/api';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  formatMoney,
  formatTimestamp,
  ORDER_STATUS_META,
  TABLE_STATUS_META,
} from '../lib/format';
import type {
  DiningTable,
  MenuItem,
  MenuModifier,
  Order,
  OrderType,
  PaymentMethod,
  ServerQuoteResponse,
} from '../types/domain';

interface PosLine {
  key: string;
  item: MenuItem;
  modifiers: MenuModifier[];
  quantity: number;
}

export function PosTerminalView() {
  const {
    user,
    isStaff,
    isCatalogSeeded,
    settings,
    branches,
    selectedBranchId,
    setSelectedBranchId,
    categories,
    menuItems,
    tables,
    allOrders,
    pushToast,
  } = useRestaurant();

  const [posTab, setPosTab] = useState<'register' | 'tables' | 'open_tabs'>('register');
  const [catFilter, setCatFilter] = useState('all');
  const [lines, setLines] = useState<PosLine[]>([]);
  const [orderType, setOrderType] = useState<OrderType>('dine_in');
  const [selectedTableId, setSelectedTableId] = useState('');
  const [guestName, setGuestName] = useState('Walk-In Guest');
  const [promoCode, setPromoCode] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('card');
  const [tipCents, setTipCents] = useState(0);
  const [kitchenNotes, setKitchenNotes] = useState('');

  const [quote, setQuote] = useState<ServerQuoteResponse | null>(null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const branchTables = useMemo(
    () => tables.filter((t) => t.branchId === selectedBranchId),
    [tables, selectedBranchId],
  );

  const openTabs = useMemo(
    () =>
      allOrders.filter(
        (o) =>
          o.branchId === selectedBranchId &&
          o.paymentStatus === 'unpaid' &&
          o.status !== 'cancelled' &&
          o.status !== 'refunded',
      ),
    [allOrders, selectedBranchId],
  );

  const filteredMenu = useMemo(
    () =>
      menuItems.filter(
        (m) => catFilter === 'all' || m.categoryId === catFilter,
      ),
    [menuItems, catFilter],
  );

  useEffect(() => {
    if (!user || !isCatalogSeeded || lines.length === 0) {
      setQuote(null);
      setQuoteError(null);
      return;
    }

    let cancelled = false;
    setQuoteLoading(true);
    setQuoteError(null);
    const timer = window.setTimeout(async () => {
      try {
        const res = await requestOrderQuote({
          branchId: selectedBranchId,
          orderType,
          channel: 'pos',
          items: lines.map((l) => ({
            menuItemId: l.item.id,
            quantity: l.quantity,
            modifierIds: l.modifiers.map((m) => m.id),
          })),
          promoCode: promoCode.trim().toUpperCase() || undefined,
          tipCents,
        });
        if (!cancelled) setQuote(res);
      } catch (err) {
        if (!cancelled) {
          setQuote(null);
          setQuoteError(err instanceof Error ? err.message : 'Quote failed');
        }
      } finally {
        if (!cancelled) setQuoteLoading(false);
      }
    }, 180);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [user, isCatalogSeeded, lines, selectedBranchId, orderType, promoCode, tipCents]);

  if (!isStaff) {
    return (
      <div className="max-w-lg mx-auto px-6 py-20 text-center">
        <div className="bg-white border border-stone-200 rounded-xl p-8">
          <h1 className="text-lg font-semibold text-stone-900 font-sans">POS Access Restricted</h1>
          <p className="text-sm text-stone-600 mt-2">
            Sign in with an authorized staff or administrator account to operate the Point of Sale register.
          </p>
        </div>
      </div>
    );
  }

  const addItemToPos = (item: MenuItem) => {
    if (!item.isAvailable) return;
    setLines((prev) => {
      const existing = prev.find((l) => l.key === item.id);
      if (existing) {
        return prev.map((l) =>
          l.key === item.id ? { ...l, quantity: l.quantity + 1 } : l,
        );
      }
      return [...prev, { key: item.id, item, modifiers: [], quantity: 1 }];
    });
  };

  const adjustLineQty = (key: string, delta: number) => {
    setLines((prev) =>
      prev
        .map((l) => (l.key === key ? { ...l, quantity: l.quantity + delta } : l))
        .filter((l) => l.quantity > 0),
    );
  };

  const handleSubmitPosOrder = async (collectPaymentNow: boolean) => {
    if (!user || !quote) return;
    if (!isCatalogSeeded) {
      pushToast('Catalog not initialized', 'Initialize the live catalog from the storefront or Admin settings first.', 'error');
      return;
    }
    if (orderType === 'dine_in' && !selectedTableId) {
      pushToast('Select a table', 'Choose a floor table for dine-in service.', 'error');
      return;
    }

    setSubmitting(true);
    const orderId = `ord-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const chosenTable = branchTables.find((t) => t.id === selectedTableId);

    try {
      const payload: Record<string, unknown> = {
        orderNumber: quote.orderNumber,
        branchId: quote.branchId,
        orderType: quote.orderType,
        channel: 'pos',
        customerId: user.uid,
        createdByUid: user.uid,
        customerName: guestName.trim().slice(0, 80) || 'Walk-In Guest',
        items: quote.items,
        subtotalCents: quote.subtotalCents,
        discountCents: quote.discountCents,
        taxCents: quote.taxCents,
        serviceFeeCents: quote.serviceFeeCents,
        deliveryFeeCents: quote.deliveryFeeCents,
        tipCents: quote.tipCents,
        totalCents: quote.totalCents,
        serverQuoteSignature: quote.serverQuoteSignature,
        status: 'confirmed',
        paymentStatus: 'unpaid',
        paymentMethod,
        estimatedReadyMinutes: quote.estimatedReadyMinutes,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      if (quote.promoCode) payload.promoCode = quote.promoCode;
      if (chosenTable) {
        payload.tableId = chosenTable.id;
        payload.tableLabel = chosenTable.tableNumber;
      }
      if (kitchenNotes.trim()) payload.kitchenNotes = kitchenNotes.trim().slice(0, 240);

      await setDoc(doc(db, 'orders', orderId), payload);

      if (chosenTable) {
        await updateDoc(doc(db, 'tables', chosenTable.id), {
          status: 'occupied',
          currentOrderId: orderId,
          updatedAt: serverTimestamp(),
        });
      }

      if (collectPaymentNow) {
        const payRes = await processServerPayment({
          orderId,
          orderNumber: quote.orderNumber,
          amountCents: quote.totalCents,
          tipCents: quote.tipCents,
          method: paymentMethod,
          serverQuoteSignature: quote.serverQuoteSignature,
        });

        const paymentId = `pay-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        await setDoc(doc(db, 'payments', paymentId), {
          orderId,
          orderNumber: quote.orderNumber,
          customerId: user.uid,
          branchId: quote.branchId,
          amountCents: quote.totalCents,
          refundedAmountCents: 0,
          tipCents: quote.tipCents,
          method: paymentMethod,
          status: 'succeeded',
          transactionRef: payRes.transactionRef,
          processedByUid: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        await updateDoc(doc(db, 'orders', orderId), {
          paymentStatus: 'paid',
          updatedAt: serverTimestamp(),
        });
      }

      await broadcastOperationalEvent(
        'order:created',
        {
          orderId,
          orderNumber: quote.orderNumber,
          status: 'confirmed',
          message: `POS ${orderType.replace('_', ' ')} ticket ${chosenTable ? `(${chosenTable.tableNumber})` : ''}`,
        },
        ['kds', 'pos', 'admin'],
      );

      setLines([]);
      setPromoCode('');
      setTipCents(0);
      setKitchenNotes('');
      pushToast(
        `Ticket ${quote.orderNumber} Fired`,
        collectPaymentNow ? 'Payment settled and sent to Kitchen Display.' : 'Opened unpaid table tab and sent to Kitchen Display.',
        'success',
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `orders/${orderId}`);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSettleOpenTab = async (order: Order, method: PaymentMethod) => {
    if (!user) return;
    try {
      const payRes = await processServerPayment({
        orderId: order.id,
        orderNumber: order.orderNumber,
        amountCents: order.totalCents,
        tipCents: order.tipCents,
        method,
        serverQuoteSignature: order.serverQuoteSignature,
      });

      const paymentId = `pay-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      await setDoc(doc(db, 'payments', paymentId), {
        orderId: order.id,
        orderNumber: order.orderNumber,
        customerId: order.customerId,
        branchId: order.branchId,
        amountCents: order.totalCents,
        refundedAmountCents: 0,
        tipCents: order.tipCents,
        method,
        status: 'succeeded',
        transactionRef: payRes.transactionRef,
        processedByUid: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await updateDoc(doc(db, 'orders', order.id), {
        paymentStatus: 'paid',
        paymentMethod: method,
        updatedAt: serverTimestamp(),
      });

      if (order.tableId) {
        await updateDoc(doc(db, 'tables', order.tableId), {
          status: 'cleaning',
          currentOrderId: '',
          updatedAt: serverTimestamp(),
        });
      }

      pushToast(`Settled ${order.orderNumber}`, `Ref ${payRes.transactionRef}`, 'success');
    } catch (err) {
      pushToast('Settlement failed', err instanceof Error ? err.message : 'Unable to settle tab', 'error');
    }
  };

  const handleTableStatusCycle = async (table: DiningTable, nextStatus: DiningTable['status']) => {
    try {
      await updateDoc(doc(db, 'tables', table.id), {
        status: nextStatus,
        ...(nextStatus === 'available' ? { currentOrderId: '', reservedFor: '' } : {}),
        updatedAt: serverTimestamp(),
      });
      pushToast(`Table ${table.tableNumber}`, `Marked ${nextStatus}.`, 'info');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `tables/${table.id}`);
    }
  };

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-6 space-y-6">
      {/* POS Workspace Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 bg-white border border-stone-200 rounded-xl px-5 py-3.5">
        <div className="flex items-center gap-4">
          <h1 className="text-lg font-semibold text-stone-900 font-sans">POS Terminal</h1>
          <select
            aria-label="POS Branch"
            value={selectedBranchId}
            onChange={(e) => setSelectedBranchId(e.target.value)}
            className="text-xs font-medium bg-stone-50 border border-stone-200 rounded-lg px-3 py-1.5 text-stone-800"
          >
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-1 p-1 bg-stone-100 rounded-lg">
          {(
            [
              { id: 'register', label: 'Order Register' },
              { id: 'tables', label: `Floor Plan (${branchTables.length})` },
              { id: 'open_tabs', label: `Open Tabs (${openTabs.length})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setPosTab(tab.id)}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                posTab === tab.id
                  ? 'bg-white text-stone-950 shadow-sm'
                  : 'text-stone-600 hover:text-stone-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {posTab === 'register' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left 7 Cols: Quick-Tap Menu */}
          <div className="lg:col-span-7 space-y-4">
            <div className="flex items-center gap-1.5 p-1 bg-stone-200/60 rounded-lg overflow-x-auto">
              <button
                type="button"
                onClick={() => setCatFilter('all')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
                  catFilter === 'all' ? 'bg-white text-stone-950 shadow-sm' : 'text-stone-600'
                }`}
              >
                All Items
              </button>
              {categories.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setCatFilter(cat.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
                    catFilter === cat.id ? 'bg-white text-stone-950 shadow-sm' : 'text-stone-600'
                  }`}
                >
                  {cat.name}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {filteredMenu.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  disabled={!item.isAvailable}
                  onClick={() => addItemToPos(item)}
                  className="text-left bg-white border border-stone-200 hover:border-[#155E42] disabled:opacity-50 rounded-xl p-4 flex flex-col justify-between gap-3 transition-colors min-h-[116px]"
                >
                  <div>
                    <p className="text-[11px] uppercase tracking-wide text-stone-400">
                      {item.station}
                    </p>
                    <p className="text-sm font-semibold text-stone-900 mt-0.5 leading-snug">
                      {item.name}
                    </p>
                  </div>
                  <div className="flex items-center justify-between pt-2 border-t border-stone-100">
                    <span className="font-mono text-xs font-semibold text-stone-900 tabular-nums">
                      {formatMoney(item.priceCents, settings.currencyCode)}
                    </span>
                    <span className="text-[11px] text-[#155E42] font-medium">
                      {item.isAvailable ? '+ Add' : '86’d'}
                    </span>
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* Right 5 Cols: Active POS Ticket */}
          <div className="lg:col-span-5 bg-white border border-stone-200 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-stone-100 pb-3">
              <h2 className="text-base font-semibold text-stone-900 font-sans">Current Ticket</h2>
              {lines.length > 0 && (
                <button
                  type="button"
                  onClick={() => setLines([])}
                  className="text-xs text-stone-500 hover:text-rose-600"
                >
                  Clear
                </button>
              )}
            </div>

            <div className="grid grid-cols-3 gap-1 p-1 bg-stone-100 rounded-lg">
              {(['dine_in', 'takeaway', 'delivery'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setOrderType(t)}
                  className={`py-1.5 text-xs font-medium rounded-md ${
                    orderType === t ? 'bg-white text-stone-950 shadow-sm' : 'text-stone-600'
                  }`}
                >
                  {t === 'dine_in' ? 'Dine-In' : t === 'takeaway' ? 'Takeaway' : 'Delivery'}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <input
                type="text"
                value={guestName}
                onChange={(e) => setGuestName(e.target.value)}
                placeholder="Guest name"
                className="px-3 py-2 text-xs bg-stone-50 border border-stone-200 rounded-lg"
              />
              {orderType === 'dine_in' ? (
                <select
                  value={selectedTableId}
                  onChange={(e) => setSelectedTableId(e.target.value)}
                  className="px-3 py-2 text-xs bg-stone-50 border border-stone-200 rounded-lg"
                >
                  <option value="">Select Table...</option>
                  {branchTables.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.tableNumber} ({t.zone} · {t.seats}p · {t.status})
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  value={promoCode}
                  onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
                  placeholder="Promo code"
                  className="px-3 py-2 text-xs font-mono bg-stone-50 border border-stone-200 rounded-lg"
                />
              )}
            </div>

            {/* Line Items */}
            <div className="max-h-56 overflow-y-auto divide-y divide-stone-100 border-y border-stone-100">
              {lines.length === 0 ? (
                <p className="py-8 text-center text-xs text-stone-400">
                  Tap dishes on the left to build a POS ticket.
                </p>
              ) : (
                lines.map((l) => (
                  <div key={l.key} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <p className="font-medium text-stone-900 truncate">{l.item.name}</p>
                      <p className="font-mono text-stone-500 tabular-nums">
                        {formatMoney(l.item.priceCents, settings.currencyCode)} ea
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => adjustLineQty(l.key, -1)}
                        className="w-6 h-6 border border-stone-200 rounded flex items-center justify-center"
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <span className="font-mono w-5 text-center tabular-nums">{l.quantity}</span>
                      <button
                        type="button"
                        onClick={() => adjustLineQty(l.key, 1)}
                        className="w-6 h-6 border border-stone-200 rounded flex items-center justify-center"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => adjustLineQty(l.key, -l.quantity)}
                        className="ml-1 text-stone-400 hover:text-rose-600"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>

            <input
              type="text"
              value={kitchenNotes}
              onChange={(e) => setKitchenNotes(e.target.value)}
              placeholder="Kitchen firing instructions / course timing"
              className="w-full px-3 py-2 text-xs bg-stone-50 border border-stone-200 rounded-lg"
            />

            <div className="flex items-center justify-between text-xs">
              <span className="text-stone-600">Tender Method</span>
              <div className="flex gap-1.5">
                {(['card', 'cash', 'wallet'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setPaymentMethod(m)}
                    className={`px-2.5 py-1 rounded border capitalize ${
                      paymentMethod === m
                        ? 'bg-stone-900 text-white border-stone-900'
                        : 'bg-white text-stone-700 border-stone-200'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>

            {quoteError && <p className="text-xs text-rose-700">{quoteError}</p>}

            {quote && (
              <div className="bg-[#FAF9F7] border border-stone-200 rounded-lg p-3.5 space-y-1 text-xs">
                <div className="flex justify-between text-stone-600">
                  <span>Subtotal</span>
                  <span className="font-mono tabular-nums">
                    {formatMoney(quote.subtotalCents, quote.currencyCode)}
                  </span>
                </div>
                <div className="flex justify-between text-stone-600">
                  <span>Tax &amp; Service</span>
                  <span className="font-mono tabular-nums">
                    {formatMoney(quote.taxCents + quote.serviceFeeCents, quote.currencyCode)}
                  </span>
                </div>
                <div className="flex justify-between font-semibold text-sm text-stone-950 pt-1.5 border-t border-stone-200">
                  <span>Total</span>
                  <span className="font-mono tabular-nums">
                    {formatMoney(quote.totalCents, quote.currencyCode)}
                  </span>
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={submitting || quoteLoading || !quote}
                onClick={() => void handleSubmitPosOrder(false)}
                className="py-2.5 px-3 text-xs font-medium text-stone-800 bg-stone-100 hover:bg-stone-200 disabled:opacity-50 rounded-lg"
              >
                Fire Open Tab
              </button>
              <button
                type="button"
                disabled={submitting || quoteLoading || !quote}
                onClick={() => void handleSubmitPosOrder(true)}
                className="inline-flex items-center justify-center gap-1.5 py-2.5 px-3 text-xs font-medium text-white bg-[#155E42] hover:bg-[#114B35] disabled:opacity-50 rounded-lg"
              >
                <CreditCard className="w-3.5 h-3.5" />
                <span>Pay &amp; Fire</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {posTab === 'tables' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {branchTables.map((table) => {
            const meta = TABLE_STATUS_META[table.status];
            return (
              <div
                key={table.id}
                className={`border rounded-xl p-5 flex flex-col justify-between gap-4 ${meta.surfaceClass}`}
              >
                <div>
                  <div className="flex items-center justify-between text-xs opacity-75">
                    <span>{table.zone}</span>
                    <span className="font-mono tabular-nums">{table.seats} seats</span>
                  </div>
                  <div className="flex items-center justify-between mt-2">
                    <h3 className="text-xl font-bold font-mono">{table.tableNumber}</h3>
                    <span className="text-xs font-semibold">{meta.label}</span>
                  </div>
                  {table.reservedFor && (
                    <p className="text-xs mt-1.5 opacity-80">{table.reservedFor}</p>
                  )}
                </div>

                <div className="flex flex-wrap gap-1.5 pt-3 border-t border-current/10">
                  {table.status === 'available' && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedTableId(table.id);
                        setOrderType('dine_in');
                        setPosTab('register');
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-[#155E42] text-white rounded-md"
                    >
                      <UtensilsCrossed className="w-3 h-3" />
                      <span>Seat &amp; Order</span>
                    </button>
                  )}
                  {table.status !== 'available' && (
                    <button
                      type="button"
                      onClick={() => void handleTableStatusCycle(table, 'available')}
                      className="px-2.5 py-1 text-xs font-medium bg-white border border-stone-300 text-stone-800 rounded-md"
                    >
                      Mark Available
                    </button>
                  )}
                  {table.status === 'available' && (
                    <button
                      type="button"
                      onClick={() => void handleTableStatusCycle(table, 'reserved')}
                      className="px-2.5 py-1 text-xs font-medium bg-white border border-stone-300 text-stone-800 rounded-md"
                    >
                      Reserve
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {posTab === 'open_tabs' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {openTabs.length === 0 ? (
            <div className="col-span-full bg-white border border-stone-200 rounded-xl p-12 text-center text-sm text-stone-500">
              All branch tabs are settled.
            </div>
          ) : (
            openTabs.map((order) => (
              <div
                key={order.id}
                className="bg-white border border-stone-200 rounded-xl p-5 space-y-3"
              >
                <div className="flex items-start justify-between">
                  <div>
                    <p className="font-mono text-sm font-semibold text-stone-900">
                      {order.orderNumber} {order.tableLabel ? `· ${order.tableLabel}` : ''}
                    </p>
                    <p className="text-xs text-stone-500">
                      {order.customerName} · {formatTimestamp(order.createdAt)}
                    </p>
                  </div>
                  <span className="text-xs font-medium text-amber-700">
                    {ORDER_STATUS_META[order.status].label}
                  </span>
                </div>

                <div className="text-xs text-stone-600 space-y-1 border-y border-stone-100 py-2.5">
                  {order.items.map((it, idx) => (
                    <div key={idx} className="flex justify-between">
                      <span>{it.quantity} × {it.name}</span>
                      <span className="font-mono tabular-nums">
                        {formatMoney(it.lineTotalCents, settings.currencyCode)}
                      </span>
                    </div>
                  ))}
                </div>

                <div className="flex items-center justify-between">
                  <span className="font-mono text-base font-semibold text-stone-950 tabular-nums">
                    {formatMoney(order.totalCents, settings.currencyCode)}
                  </span>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => void handleSettleOpenTab(order, 'cash')}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-stone-100 hover:bg-stone-200 text-stone-800 rounded-lg"
                    >
                      <Receipt className="w-3.5 h-3.5" />
                      <span>Cash</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleSettleOpenTab(order, 'card')}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-[#155E42] hover:bg-[#114B35] text-white rounded-lg"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Card</span>
                    </button>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
