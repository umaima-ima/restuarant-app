import { useMemo, useState } from 'react';
import { Check, ChefHat, Clock, Flame, Radio } from 'lucide-react';
import { doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { useRestaurant } from '../context/RestaurantContext';
import { broadcastOperationalEvent } from '../lib/api';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { getMinutesElapsed } from '../lib/format';
import type { KitchenStation, Order, OrderStatus } from '../types/domain';

export function KitchenDisplayView() {
  const {
    isStaff,
    wsConnected,
    branches,
    selectedBranchId,
    setSelectedBranchId,
    allOrders,
    pushToast,
  } = useRestaurant();

  const [stationFilter, setStationFilter] = useState<'all' | KitchenStation>('all');
  const [showReadyColumn, setShowReadyColumn] = useState(true);

  const activeTickets = useMemo(() => {
    const queueStatuses: OrderStatus[] = showReadyColumn
      ? ['pending', 'confirmed', 'preparing', 'ready']
      : ['pending', 'confirmed', 'preparing'];

    return allOrders
      .filter((o) => o.branchId === selectedBranchId && queueStatuses.includes(o.status))
      .filter((o) =>
        stationFilter === 'all'
          ? true
          : o.items.some((it) => it.station === stationFilter),
      )
      .reverse();
  }, [allOrders, selectedBranchId, stationFilter, showReadyColumn]);

  if (!isStaff) {
    return (
      <div className="max-w-lg mx-auto px-6 py-20 text-center">
        <div className="bg-white border border-stone-200 rounded-xl p-8">
          <h1 className="text-lg font-semibold text-stone-900 font-sans">Kitchen Display Restricted</h1>
          <p className="text-sm text-stone-600 mt-2">
            Sign in with a kitchen, manager, or admin staff account to view live firing tickets.
          </p>
        </div>
      </div>
    );
  }

  const advanceTicket = async (order: Order, nextStatus: OrderStatus) => {
    try {
      await updateDoc(doc(db, 'orders', order.id), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });

      await setDoc(doc(db, 'notifications', `notif-${Date.now()}`), {
        recipientUid: order.customerId,
        recipientRole: 'customer',
        title: `Order ${order.orderNumber} is ${nextStatus.replace('_', ' ')}`,
        message: `Your kitchen ticket moved to ${nextStatus.replace('_', ' ')}.`,
        severity: nextStatus === 'ready' ? 'warning' : 'info',
        orderId: order.id,
        isRead: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await broadcastOperationalEvent(
        'order:updated',
        {
          orderId: order.id,
          orderNumber: order.orderNumber,
          status: nextStatus,
        },
        ['kds', 'pos', 'admin', `customer:${order.customerId}`],
      );

      pushToast(`Ticket ${order.orderNumber}`, `Updated to ${nextStatus.replace('_', ' ')}.`, 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `orders/${order.id}`);
    }
  };

  return (
    <div className="min-h-[calc(100vh-4rem)] bg-[#0F1419] text-stone-100 px-4 sm:px-6 py-6 space-y-6">
      {/* KDS Top Control Strip */}
      <div className="max-w-[1440px] mx-auto flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4">
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-2.5">
            <ChefHat className="w-5 h-5 text-emerald-400" />
            <h1 className="text-lg font-semibold text-white font-sans tracking-tight">
              Kitchen Display System
            </h1>
          </div>

          <select
            aria-label="KDS Branch"
            value={selectedBranchId}
            onChange={(e) => setSelectedBranchId(e.target.value)}
            className="bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-100"
          >
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>

          <span className="inline-flex items-center gap-1.5 text-xs text-slate-300">
            <Radio className={`w-3.5 h-3.5 ${wsConnected ? 'text-emerald-400' : 'text-amber-400'}`} />
            <span>{wsConnected ? 'Live WebSocket Sync' : 'Reconnecting'}</span>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 p-1 bg-slate-900 border border-slate-800 rounded-lg overflow-x-auto">
            {(['all', 'grill', 'pasta', 'cold', 'pastry', 'bar'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStationFilter(st)}
                className={`px-3 py-1 text-xs font-medium capitalize rounded-md whitespace-nowrap ${
                  stationFilter === st
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                {st}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setShowReadyColumn((prev) => !prev)}
            className="px-3 py-1.5 text-xs font-medium bg-slate-900 border border-slate-700 rounded-lg text-slate-200 hover:bg-slate-800"
          >
            {showReadyColumn ? 'Hide Ready Tickets' : 'Show Ready Tickets'}
          </button>
        </div>
      </div>

      {/* KDS Ticket Grid */}
      <div className="max-w-[1440px] mx-auto">
        {activeTickets.length === 0 ? (
          <div className="bg-slate-900/70 border border-slate-800 rounded-xl p-16 text-center">
            <p className="text-base font-medium text-slate-200">Kitchen rail is clear</p>
            <p className="text-xs text-slate-400 mt-1">
              Incoming web and POS orders will appear here automatically as they are confirmed.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {activeTickets.map((order) => {
              const elapsed = getMinutesElapsed(order.createdAt);
              const urgency =
                elapsed >= 20
                  ? { label: 'Urgent', cls: 'text-rose-400 border-rose-500/60' }
                  : elapsed >= 12
                    ? { label: 'Aging', cls: 'text-amber-400 border-amber-500/60' }
                    : { label: 'On Pace', cls: 'text-emerald-400 border-slate-700' };

              const visibleItems =
                stationFilter === 'all'
                  ? order.items
                  : order.items.filter((it) => it.station === stationFilter);

              return (
                <article
                  key={order.id}
                  className={`bg-slate-900 border rounded-xl p-4 flex flex-col justify-between gap-4 ${urgency.cls}`}
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2 pb-3 border-b border-slate-800">
                      <div>
                        <p className="font-mono text-base font-bold text-white">
                          {order.orderNumber}
                        </p>
                        <p className="text-xs text-slate-400 mt-0.5 capitalize">
                          {order.orderType.replace('_', ' ')}
                          {order.tableLabel ? ` · ${order.tableLabel}` : ''} · {order.customerName}
                        </p>
                      </div>
                      <div className="text-right">
                        <span className="inline-flex items-center gap-1 font-mono text-xs font-semibold tabular-nums">
                          <Clock className="w-3.5 h-3.5" />
                          <span>{elapsed}m</span>
                        </span>
                        <p className="text-[11px] font-medium mt-0.5">{urgency.label}</p>
                      </div>
                    </div>

                    <div className="space-y-2.5">
                      {visibleItems.map((it, idx) => (
                        <div key={idx} className="text-sm">
                          <div className="flex items-baseline justify-between gap-2">
                            <span className="font-semibold text-white">
                              <span className="font-mono text-emerald-400 mr-1.5">{it.quantity}×</span>
                              {it.name}
                            </span>
                            <span className="text-[11px] uppercase text-slate-400 shrink-0">
                              {it.station}
                            </span>
                          </div>
                          {it.modifierNames?.length > 0 && (
                            <p className="text-xs text-amber-300/90 pl-5 mt-0.5">
                              + {it.modifierNames.join(', ')}
                            </p>
                          )}
                          {it.notes && (
                            <p className="text-xs text-rose-300 pl-5 mt-0.5">
                              Note: {it.notes}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>

                    {order.kitchenNotes && (
                      <div className="bg-slate-950 border border-slate-800 rounded-lg p-2.5 text-xs text-amber-200">
                        Ticket Note: {order.kitchenNotes}
                      </div>
                    )}
                  </div>

                  <div className="pt-3 border-t border-slate-800 flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-slate-300 capitalize">
                      State: {order.status}
                    </span>

                    <div className="flex gap-2">
                      {order.status === 'pending' && (
                        <button
                          type="button"
                          onClick={() => void advanceTicket(order, 'confirmed')}
                          className="px-3 py-1.5 text-xs font-medium bg-sky-600 hover:bg-sky-500 text-white rounded-lg"
                        >
                          Confirm
                        </button>
                      )}
                      {(order.status === 'pending' || order.status === 'confirmed') && (
                        <button
                          type="button"
                          onClick={() => void advanceTicket(order, 'preparing')}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-amber-600 hover:bg-amber-500 text-white rounded-lg"
                        >
                          <Flame className="w-3.5 h-3.5" />
                          <span>Start Firing</span>
                        </button>
                      )}
                      {order.status === 'preparing' && (
                        <button
                          type="button"
                          onClick={() => void advanceTicket(order, 'ready')}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>Mark Ready</span>
                        </button>
                      )}
                      {order.status === 'ready' && (
                        <button
                          type="button"
                          onClick={() =>
                            void advanceTicket(
                              order,
                              order.orderType === 'delivery' ? 'out_for_delivery' : 'completed',
                            )
                          }
                          className="px-3 py-1.5 text-xs font-medium bg-slate-700 hover:bg-slate-600 text-white rounded-lg"
                        >
                          {order.orderType === 'delivery' ? 'Dispatch Driver' : 'Bump / Complete'}
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
