import { useMemo, useState } from 'react';
import { Truck } from 'lucide-react';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { useRestaurant } from '../../context/RestaurantContext';
import { broadcastOperationalEvent } from '../../lib/api';
import { db, handleFirestoreError, OperationType } from '../../lib/firebase';
import {
  formatMoney,
  formatTimestamp,
  ORDER_STATUS_META,
  PAYMENT_STATUS_META,
} from '../../lib/format';
import type { Order, OrderStatus } from '../../types/domain';

export function OrdersDeliveryTab() {
  const { allOrders, branches, staffList, settings, pushToast } = useRestaurant();
  const [statusFilter, setStatusFilter] = useState<'all' | OrderStatus>('all');
  const [typeFilter, setTypeFilter] = useState<'all' | Order['orderType']>('all');

  const drivers = useMemo(
    () => staffList.filter((s) => s.isActive && (s.role === 'driver' || s.role === 'manager')),
    [staffList],
  );

  const filteredOrders = useMemo(
    () =>
      allOrders.filter((o) => {
        if (statusFilter !== 'all' && o.status !== statusFilter) return false;
        if (typeFilter !== 'all' && o.orderType !== typeFilter) return false;
        return true;
      }),
    [allOrders, statusFilter, typeFilter],
  );

  const branchName = (id: string) =>
    branches.find((b) => b.id === id)?.name || id;

  const updateOrderStatus = async (order: Order, nextStatus: OrderStatus) => {
    try {
      await updateDoc(doc(db, 'orders', order.id), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
      await broadcastOperationalEvent('order:updated', {
        orderId: order.id,
        orderNumber: order.orderNumber,
        status: nextStatus,
      });
      pushToast(`Order ${order.orderNumber}`, `Updated to ${nextStatus.replace('_', ' ')}.`, 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `orders/${order.id}`);
    }
  };

  const assignDriver = async (order: Order, driverUid: string) => {
    const driver = drivers.find((d) => d.uid === driverUid);
    try {
      await updateDoc(doc(db, 'orders', order.id), {
        assignedDriverId: driver?.uid || '',
        assignedDriverName: driver?.displayName || 'Courier Assigned',
        status: order.status === 'ready' ? 'out_for_delivery' : order.status,
        updatedAt: serverTimestamp(),
      });
      await broadcastOperationalEvent('order:updated', {
        orderId: order.id,
        orderNumber: order.orderNumber,
        status: order.status === 'ready' ? 'out_for_delivery' : order.status,
      });
      pushToast('Driver assigned', `${driver?.displayName ?? 'Driver'} assigned to ${order.orderNumber}.`, 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `orders/${order.id}`);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-stone-950 font-sans">
            Orders &amp; Delivery Dispatch
          </h2>
          <p className="text-xs text-stone-500">
            Manage dine-in, takeaway, and delivery queues across branches.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as 'all' | Order['orderType'])}
            className="px-3 py-1.5 text-xs bg-white border border-stone-200 rounded-lg"
          >
            <option value="all">All Channels</option>
            <option value="dine_in">Dine-In</option>
            <option value="takeaway">Takeaway</option>
            <option value="delivery">Delivery</option>
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | OrderStatus)}
            className="px-3 py-1.5 text-xs bg-white border border-stone-200 rounded-lg"
          >
            <option value="all">All Statuses</option>
            <option value="pending">Pending</option>
            <option value="confirmed">Confirmed</option>
            <option value="preparing">Preparing</option>
            <option value="ready">Ready</option>
            <option value="out_for_delivery">Out for Delivery</option>
            <option value="completed">Completed</option>
            <option value="cancelled">Cancelled</option>
          </select>
        </div>
      </div>

      <div className="bg-white border border-stone-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-stone-50 border-b border-stone-200 text-stone-500 text-left">
                <th className="py-3 px-4 font-medium">Order</th>
                <th className="py-3 px-4 font-medium">Guest &amp; Destination</th>
                <th className="py-3 px-4 font-medium">Items</th>
                <th className="py-3 px-4 font-medium">Status</th>
                <th className="py-3 px-4 font-medium">Dispatch / Action</th>
                <th className="py-3 px-4 font-medium text-right">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {filteredOrders.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-stone-500">
                    No orders match your selected filters.
                  </td>
                </tr>
              ) : (
                filteredOrders.map((order) => (
                  <tr key={order.id} className="hover:bg-stone-50/60 align-top">
                    <td className="py-3 px-4">
                      <p className="font-mono font-semibold text-stone-900">{order.orderNumber}</p>
                      <p className="text-stone-500 mt-0.5">
                        {branchName(order.branchId)} · {order.channel.toUpperCase()}
                      </p>
                      <p className="text-stone-400 mt-0.5">{formatTimestamp(order.createdAt)}</p>
                    </td>
                    <td className="py-3 px-4">
                      <p className="font-medium text-stone-900">{order.customerName}</p>
                      <p className="text-stone-500 capitalize">
                        {order.orderType.replace('_', ' ')}
                        {order.tableLabel ? ` · ${order.tableLabel}` : ''}
                      </p>
                      {order.deliveryAddress && (
                        <p className="text-stone-500 max-w-[220px] truncate mt-0.5">
                          {order.deliveryAddress}
                        </p>
                      )}
                    </td>
                    <td className="py-3 px-4 text-stone-700">
                      {order.items.map((it, i) => (
                        <div key={i}>
                          {it.quantity}× {it.name}
                        </div>
                      ))}
                    </td>
                    <td className="py-3 px-4">
                      <p className="font-medium text-stone-900">
                        {ORDER_STATUS_META[order.status].label}
                      </p>
                      <p className={`mt-0.5 ${PAYMENT_STATUS_META[order.paymentStatus].colorClass}`}>
                        {PAYMENT_STATUS_META[order.paymentStatus].label}
                      </p>
                    </td>
                    <td className="py-3 px-4 space-y-2">
                      <select
                        aria-label={`Status for ${order.orderNumber}`}
                        value={order.status}
                        disabled={order.status === 'completed' || order.status === 'cancelled' || order.status === 'refunded'}
                        onChange={(e) => void updateOrderStatus(order, e.target.value as OrderStatus)}
                        className="px-2.5 py-1 bg-stone-50 border border-stone-200 rounded text-xs disabled:opacity-50"
                      >
                        <option value="pending">Pending</option>
                        <option value="confirmed">Confirmed</option>
                        <option value="preparing">Preparing</option>
                        <option value="ready">Ready</option>
                        <option value="out_for_delivery">Out for Delivery</option>
                        <option value="completed">Completed</option>
                        <option value="cancelled">Cancelled</option>
                      </select>

                      {order.orderType === 'delivery' && order.status !== 'completed' && order.status !== 'cancelled' && (
                        <div className="flex items-center gap-1.5">
                          <Truck className="w-3.5 h-3.5 text-stone-400 shrink-0" />
                          <select
                            value={order.assignedDriverId || ''}
                            onChange={(e) => void assignDriver(order, e.target.value)}
                            className="px-2 py-1 bg-white border border-stone-200 rounded text-xs"
                          >
                            <option value="">Assign courier...</option>
                            {drivers.map((d) => (
                              <option key={d.uid} value={d.uid}>
                                {d.displayName} ({d.role})
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-semibold text-stone-900 tabular-nums">
                      {formatMoney(order.totalCents, settings.currencyCode)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
