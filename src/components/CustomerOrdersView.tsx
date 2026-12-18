import { useEffect, useState } from 'react';
import { Award, CheckCircle2, Clock, LogIn, MapPin, XCircle } from 'lucide-react';
import { doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { useRestaurant } from '../context/RestaurantContext';
import { broadcastOperationalEvent } from '../lib/api';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { formatMoney, formatTimestamp, ORDER_STATUS_META } from '../lib/format';
import type { Order } from '../types/domain';

const TRACKING_STEPS = ['pending', 'confirmed', 'preparing', 'ready', 'completed'] as const;

export function CustomerOrdersView() {
  const {
    user,
    userProfile,
    userPrivate,
    myOrders,
    settings,
    branches,
    loginWithGoogle,
    setWorkspace,
    pushToast,
  } = useRestaurant();

  const [displayName, setDisplayName] = useState('');
  const [phone, setPhone] = useState('');
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);

  useEffect(() => {
    setDisplayName(userProfile?.displayName || user?.displayName || '');
    setPhone(userPrivate?.phone || '');
    setDeliveryAddress(userPrivate?.deliveryAddress || '');
  }, [userProfile?.displayName, user?.displayName, userPrivate?.phone, userPrivate?.deliveryAddress]);

  if (!user) {
    return (
      <div className="max-w-xl mx-auto px-6 py-20 text-center">
        <div className="bg-white border border-stone-200 rounded-xl p-10 space-y-4">
          <h1 className="font-display text-3xl font-semibold text-stone-950">
            Customer Account &amp; Live Order Tracking
          </h1>
          <p className="text-sm text-stone-600 leading-relaxed">
            Sign in with Google to view your active kitchen tickets, delivery progress, saved delivery addresses, and loyalty rewards.
          </p>
          <button
            type="button"
            onClick={() => void loginWithGoogle()}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-[#155E42] hover:bg-[#114B35] rounded-lg transition-colors"
          >
            <LogIn className="w-4 h-4" />
            <span>Sign In with Google</span>
          </button>
        </div>
      </div>
    );
  }

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      await setDoc(
        doc(db, 'users', user.uid),
        {
          uid: user.uid,
          displayName: displayName.trim().slice(0, 80) || 'Guest Diner',
          loyaltyPoints: userProfile?.loyaltyPoints ?? 0,
          createdAt: userProfile?.createdAt ?? serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      );

      await setDoc(
        doc(db, 'users', user.uid, 'private', 'info'),
        {
          email: user.email || '',
          phone: phone.trim().slice(0, 32),
          deliveryAddress: deliveryAddress.trim().slice(0, 240),
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      );

      pushToast('Profile saved', 'Your delivery details and name have been updated.', 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `users/${user.uid}`);
    } finally {
      setSavingProfile(false);
    }
  };

  const handleCancelOrder = async (order: Order) => {
    if (order.status !== 'pending') return;
    try {
      await updateDoc(doc(db, 'orders', order.id), {
        status: 'cancelled',
        updatedAt: serverTimestamp(),
      });
      await broadcastOperationalEvent('order:updated', {
        orderId: order.id,
        orderNumber: order.orderNumber,
        status: 'cancelled',
      });
      pushToast('Order cancelled', `Order ${order.orderNumber} was cancelled.`, 'info');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `orders/${order.id}`);
    }
  };

  const branchName = (branchId: string) =>
    branches.find((b) => b.id === branchId)?.name || branchId;

  return (
    <div className="max-w-[1360px] mx-auto px-4 sm:px-8 py-10 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-stone-500">Customer Portal</p>
          <h1 className="font-display text-3xl font-semibold text-stone-950">
            Orders &amp; Delivery Profile
          </h1>
        </div>
        <div className="flex items-center gap-4 bg-white border border-stone-200 rounded-xl px-5 py-3">
          <Award className="w-5 h-5 text-[#155E42]" />
          <div>
            <p className="text-xs text-stone-500">Loyalty Balance</p>
            <p className="font-mono text-base font-semibold text-stone-900 tabular-nums">
              {userProfile?.loyaltyPoints ?? 0} pts
            </p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Saved Profile & Private Delivery Address */}
        <form
          onSubmit={(e) => void handleSaveProfile(e)}
          className="lg:col-span-4 bg-white border border-stone-200 rounded-xl p-6 space-y-4"
        >
          <h2 className="text-base font-semibold text-stone-900 font-sans">
            Account &amp; Delivery Address
          </h2>
          <p className="text-xs text-stone-500">
            Contact phone and address details are stored in an isolated private profile accessible only to you.
          </p>

          <div>
            <label className="block text-xs font-medium text-stone-700 mb-1">Display Name</label>
            <input
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-stone-50 border border-stone-200 rounded-lg focus:outline-none focus:border-[#155E42]"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-stone-700 mb-1">Email</label>
            <input
              type="email"
              value={user.email || ''}
              disabled
              className="w-full px-3 py-2 text-sm bg-stone-100 border border-stone-200 rounded-lg text-stone-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-stone-700 mb-1">Phone Number</label>
            <input
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+1 (415) 555-0100"
              className="w-full px-3 py-2 text-sm bg-stone-50 border border-stone-200 rounded-lg focus:outline-none focus:border-[#155E42]"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-stone-700 mb-1">Default Delivery Address</label>
            <textarea
              rows={3}
              value={deliveryAddress}
              onChange={(e) => setDeliveryAddress(e.target.value)}
              placeholder="Street, apartment, and delivery notes"
              className="w-full px-3 py-2 text-sm bg-stone-50 border border-stone-200 rounded-lg focus:outline-none focus:border-[#155E42]"
            />
          </div>

          <button
            type="submit"
            disabled={savingProfile}
            className="w-full py-2.5 px-4 text-xs font-medium text-white bg-[#155E42] hover:bg-[#114B35] rounded-lg transition-colors"
          >
            {savingProfile ? 'Saving...' : 'Save Delivery Profile'}
          </button>
        </form>

        {/* Order Tracking List */}
        <div className="lg:col-span-8 space-y-4">
          {myOrders.length === 0 ? (
            <div className="bg-white border border-stone-200 rounded-xl p-12 text-center space-y-3">
              <Clock className="w-8 h-8 text-stone-400 mx-auto" />
              <p className="text-base font-medium text-stone-900">No orders placed yet</p>
              <p className="text-sm text-stone-500">
                Browse the seasonal menu to place your first dine-in, takeaway, or delivery order.
              </p>
              <button
                type="button"
                onClick={() => setWorkspace('storefront')}
                className="px-4 py-2 text-xs font-medium text-white bg-[#155E42] rounded-lg"
              >
                Explore Menu
              </button>
            </div>
          ) : (
            myOrders.map((order) => {
              const meta = ORDER_STATUS_META[order.status];
              const stepIdx = TRACKING_STEPS.indexOf(
                order.status === 'out_for_delivery' ? 'ready' : (order.status as (typeof TRACKING_STEPS)[number]),
              );
              return (
                <div
                  key={order.id}
                  className="bg-white border border-stone-200 rounded-xl p-6 space-y-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div>
                      <div className="flex items-center gap-2 text-xs text-stone-500">
                        <span className="font-mono font-semibold text-stone-900">{order.orderNumber}</span>
                        <span aria-hidden="true">·</span>
                        <span>{branchName(order.branchId)}</span>
                        <span aria-hidden="true">·</span>
                        <span className="capitalize">{order.orderType.replace('_', ' ')}</span>
                        <span aria-hidden="true">·</span>
                        <span>{formatTimestamp(order.createdAt)}</span>
                      </div>
                      <p className="text-sm font-medium text-stone-900 mt-1">
                        {meta.label} · Est. {order.estimatedReadyMinutes} min
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="font-mono text-base font-semibold text-stone-950 tabular-nums">
                        {formatMoney(order.totalCents, settings.currencyCode)}
                      </p>
                      <p className="text-xs text-stone-500 capitalize">
                        {order.paymentStatus.replace('_', ' ')} ({order.paymentMethod})
                      </p>
                    </div>
                  </div>

                  {/* Step Progression Bar (for active orders) */}
                  {order.status !== 'cancelled' && order.status !== 'refunded' && (
                    <div className="grid grid-cols-5 gap-2 pt-1">
                      {TRACKING_STEPS.map((step, i) => {
                        const reached = stepIdx >= i;
                        return (
                          <div key={step} className="space-y-1.5">
                            <div
                              className={`h-1.5 rounded-full ${
                                reached ? 'bg-[#155E42]' : 'bg-stone-200'
                              }`}
                            />
                            <p
                              className={`text-[11px] capitalize ${
                                reached ? 'text-stone-900 font-medium' : 'text-stone-400'
                              }`}
                            >
                              {step}
                            </p>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {order.deliveryAddress && (
                    <p className="text-xs text-stone-600 flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-stone-400" />
                      <span>{order.deliveryAddress}</span>
                    </p>
                  )}

                  {/* Line Items */}
                  <div className="border-t border-stone-100 pt-3 space-y-1.5">
                    {order.items.map((item, idx) => (
                      <div key={idx} className="flex justify-between text-xs text-stone-700">
                        <span>
                          {item.quantity} × {item.name}
                          {item.modifierNames?.length ? ` (${item.modifierNames.join(', ')})` : ''}
                        </span>
                        <span className="font-mono tabular-nums">
                          {formatMoney(item.lineTotalCents, settings.currencyCode)}
                        </span>
                      </div>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-stone-100 text-xs">
                    <span className="font-mono text-stone-400">
                      Quote Sig: {order.serverQuoteSignature.slice(0, 14)}...
                    </span>
                    <div className="flex items-center gap-3">
                      {order.status === 'pending' && (
                        <button
                          type="button"
                          onClick={() => void handleCancelOrder(order)}
                          className="inline-flex items-center gap-1 text-rose-700 hover:underline font-medium"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>Cancel Order</span>
                        </button>
                      )}
                      {order.status === 'completed' && (
                        <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Fulfilled</span>
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
