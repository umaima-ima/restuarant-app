import { useEffect, useState } from 'react';
import { CheckCircle2, Minus, Plus, ShieldCheck, Trash2, X } from 'lucide-react';
import { doc, increment, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { useRestaurant } from '../context/RestaurantContext';
import {
  broadcastOperationalEvent,
  processServerPayment,
  requestOrderQuote,
} from '../lib/api';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { formatMoney } from '../lib/format';
import type { PaymentMethod, ServerQuoteResponse } from '../types/domain';

export function CartDrawer() {
  const {
    user,
    userPrivate,
    settings,
    branches,
    selectedBranchId,
    isCatalogSeeded,
    cart,
    orderType,
    setOrderType,
    updateCartQty,
    removeFromCart,
    clearCart,
    cartOpen,
    setCartOpen,
    loginWithGoogle,
    setWorkspace,
    pushToast,
  } = useRestaurant();

  const [promoCode, setPromoCode] = useState('');
  const [appliedPromoCode, setAppliedPromoCode] = useState('');
  const [tipPercent, setTipPercent] = useState<number>(10);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('card');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [kitchenNotes, setKitchenNotes] = useState('');

  const [quote, setQuote] = useState<ServerQuoteResponse | null>(null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (user?.displayName && !customerName) {
      setCustomerName(user.displayName);
    }
    if (userPrivate?.phone && !customerPhone) {
      setCustomerPhone(userPrivate.phone);
    }
    if (userPrivate?.deliveryAddress && !deliveryAddress) {
      setDeliveryAddress(userPrivate.deliveryAddress);
    }
  }, [user?.displayName, userPrivate?.phone, userPrivate?.deliveryAddress, customerName, customerPhone, deliveryAddress]);

  const localSubtotalCents = cart.reduce(
    (sum, c) =>
      sum +
      (c.menuItem.priceCents +
        c.selectedModifiers.reduce((ms, m) => ms + m.priceDeltaCents, 0)) *
        c.quantity,
    0,
  );
  const estimatedTipCents = Math.round((localSubtotalCents * tipPercent) / 100);

  // Fetch authoritative server quote whenever drawer is open, user is signed in, and cart changes
  useEffect(() => {
    if (!cartOpen || cart.length === 0 || !user || !isCatalogSeeded) {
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
          channel: 'web',
          items: cart.map((c) => ({
            menuItemId: c.menuItem.id,
            quantity: c.quantity,
            modifierIds: c.selectedModifiers.map((m) => m.id),
            notes: c.notes,
          })),
          promoCode: appliedPromoCode || undefined,
          tipCents: estimatedTipCents,
        });
        if (!cancelled) {
          setQuote(res);
          setQuoteError(null);
        }
      } catch (err) {
        if (!cancelled) {
          setQuote(null);
          setQuoteError(err instanceof Error ? err.message : 'Quote calculation failed');
        }
      } finally {
        if (!cancelled) setQuoteLoading(false);
      }
    }, 220);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    cartOpen,
    cart,
    user,
    isCatalogSeeded,
    selectedBranchId,
    orderType,
    appliedPromoCode,
    estimatedTipCents,
  ]);

  if (!cartOpen) return null;

  const handleApplyPromo = () => {
    setAppliedPromoCode(promoCode.trim().toUpperCase());
  };

  const handleCheckout = async () => {
    if (!user) {
      await loginWithGoogle();
      return;
    }
    if (!isCatalogSeeded) {
      pushToast(
        'Database setup required',
        'Admin must click "Initialize Live Catalog" before submitting live orders.',
        'error',
      );
      return;
    }
    if (!quote) {
      pushToast('Quote unavailable', quoteError || 'Waiting for server price verification.', 'error');
      return;
    }
    if (orderType === 'delivery' && deliveryAddress.trim().length < 5) {
      pushToast('Address required', 'Please enter a complete delivery street address.', 'error');
      return;
    }
    if (customerPhone.trim().length < 5) {
      pushToast('Phone required', 'Please provide a contact phone number for order updates.', 'error');
      return;
    }

    setSubmitting(true);
    const orderId = `ord-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const paymentId = `pay-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

    try {
      // 1. Update isolated private PII delivery profile if changed
      await setDoc(
        doc(db, 'users', user.uid, 'private', 'info'),
        {
          email: user.email || '',
          phone: customerPhone.trim().slice(0, 32),
          deliveryAddress: deliveryAddress.trim().slice(0, 240),
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      );

      // 2. Persist authoritative server-quoted order to Firestore
      const orderPayload: Record<string, unknown> = {
        orderNumber: quote.orderNumber,
        branchId: quote.branchId,
        orderType: quote.orderType,
        channel: 'web',
        customerId: user.uid,
        createdByUid: user.uid,
        customerName: (customerName.trim() || user.displayName || 'Guest').slice(0, 80),
        customerPhone: customerPhone.trim().slice(0, 32),
        items: quote.items,
        subtotalCents: quote.subtotalCents,
        discountCents: quote.discountCents,
        taxCents: quote.taxCents,
        serviceFeeCents: quote.serviceFeeCents,
        deliveryFeeCents: quote.deliveryFeeCents,
        tipCents: quote.tipCents,
        totalCents: quote.totalCents,
        serverQuoteSignature: quote.serverQuoteSignature,
        status: 'pending',
        paymentStatus: 'unpaid',
        paymentMethod,
        estimatedReadyMinutes: quote.estimatedReadyMinutes,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      if (quote.promoCode) orderPayload.promoCode = quote.promoCode;
      if (orderType === 'delivery' && deliveryAddress.trim()) {
        orderPayload.deliveryAddress = deliveryAddress.trim().slice(0, 240);
      }
      if (kitchenNotes.trim()) {
        orderPayload.kitchenNotes = kitchenNotes.trim().slice(0, 240);
      }

      try {
        await setDoc(doc(db, 'orders', orderId), orderPayload);
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `orders/${orderId}`);
      }

      // 3. Process payment on server & record payment in Firestore
      const paymentResult = await processServerPayment({
        orderId,
        orderNumber: quote.orderNumber,
        amountCents: quote.totalCents,
        tipCents: quote.tipCents,
        method: paymentMethod,
        serverQuoteSignature: quote.serverQuoteSignature,
      });

      try {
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
          transactionRef: paymentResult.transactionRef,
          processedByUid: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `payments/${paymentId}`);
      }

      // 4. Confirm order as paid so KDS receives it immediately
      try {
        await updateDoc(doc(db, 'orders', orderId), {
          paymentStatus: 'paid',
          paymentMethod,
          status: 'confirmed',
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `orders/${orderId}`);
      }

      // 5. Increment promo usage if applied
      if (quote.promoId) {
        try {
          await updateDoc(doc(db, 'promotions', quote.promoId), {
            usageCount: increment(1),
            updatedAt: serverTimestamp(),
          });
        } catch {
          // Best-effort promo usage counter
        }
      }

      // 6. Create operational notification & broadcast live WebSocket event
      try {
        await setDoc(doc(db, 'notifications', `notif-${Date.now()}`), {
          recipientUid: user.uid,
          recipientRole: 'kitchen',
          title: `New ${quote.orderType.replace('_', ' ')} order ${quote.orderNumber}`,
          message: `${quote.items.length} item(s) confirmed via online checkout.`,
          severity: 'info',
          orderId,
          isRead: false,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch {
        // Non-blocking notification log
      }

      await broadcastOperationalEvent(
        'order:created',
        {
          orderId,
          orderNumber: quote.orderNumber,
          status: 'confirmed',
          message: `New ${quote.orderType.replace('_', ' ')} ticket from ${orderPayload.customerName}`,
        },
        ['kds', 'pos', 'admin', `customer:${user.uid}`],
      );

      clearCart();
      setCartOpen(false);
      setWorkspace('orders');
      pushToast(
        `Order ${quote.orderNumber} Confirmed`,
        `Paid ${formatMoney(quote.totalCents, quote.currencyCode)} · Ref ${paymentResult.transactionRef}`,
        'success',
      );
    } catch (err) {
      pushToast(
        'Checkout failed',
        err instanceof Error ? err.message : 'Unable to submit order.',
        'error',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const branchName =
    branches.find((b) => b.id === selectedBranchId)?.name || 'Selected Branch';

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-stone-950/40 backdrop-blur-[2px]">
      <div className="w-full max-w-lg bg-white h-full flex flex-col border-l border-stone-200 shadow-2xl">
        {/* Drawer Header */}
        <div className="px-6 py-4 border-b border-stone-200 flex items-center justify-between">
          <div>
            <h2 className="text-lg font-semibold text-stone-900 font-sans">Your Order Bag</h2>
            <p className="text-xs text-stone-500">
              {branchName} · {orderType.replace('_', ' ')}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setCartOpen(false)}
            aria-label="Close bag"
            className="p-2 text-stone-500 hover:text-stone-900 rounded-lg"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Drawer Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {cart.length === 0 ? (
            <div className="py-16 text-center space-y-3">
              <p className="text-base font-medium text-stone-800">Your order bag is empty</p>
              <p className="text-sm text-stone-500 max-w-xs mx-auto">
                Add wood-fired dishes, pasta, or botanical drinks from the menu to calculate live pricing.
              </p>
            </div>
          ) : (
            <>
              {/* Fulfillment Switch */}
              <div className="grid grid-cols-3 gap-1 p-1 bg-stone-100 rounded-lg">
                {(['delivery', 'takeaway', 'dine_in'] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setOrderType(t)}
                    className={`py-1.5 text-xs font-medium rounded-md transition-colors ${
                      orderType === t
                        ? 'bg-white text-stone-950 shadow-sm'
                        : 'text-stone-600 hover:text-stone-900'
                    }`}
                  >
                    {t === 'dine_in' ? 'Dine-In' : t === 'takeaway' ? 'Takeaway' : 'Delivery'}
                  </button>
                ))}
              </div>

              {/* Line Items */}
              <div className="divide-y divide-stone-100">
                {cart.map((c) => {
                  const unitTotal =
                    c.menuItem.priceCents +
                    c.selectedModifiers.reduce((s, m) => s + m.priceDeltaCents, 0);
                  return (
                    <div key={c.cartKey} className="py-3.5 flex items-start justify-between gap-4">
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-stone-900">{c.menuItem.name}</p>
                        {c.selectedModifiers.length > 0 && (
                          <p className="text-xs text-stone-500 mt-0.5">
                            {c.selectedModifiers.map((m) => m.name).join(', ')}
                          </p>
                        )}
                        {c.notes && (
                          <p className="text-xs text-stone-500 italic mt-0.5">Note: {c.notes}</p>
                        )}
                        <div className="flex items-center gap-2 mt-2">
                          <button
                            type="button"
                            onClick={() => updateCartQty(c.cartKey, -1)}
                            className="w-7 h-7 inline-flex items-center justify-center border border-stone-200 rounded-md text-stone-700 hover:bg-stone-50"
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <span className="font-mono text-xs font-medium w-5 text-center tabular-nums">
                            {c.quantity}
                          </span>
                          <button
                            type="button"
                            onClick={() => updateCartQty(c.cartKey, 1)}
                            className="w-7 h-7 inline-flex items-center justify-center border border-stone-200 rounded-md text-stone-700 hover:bg-stone-50"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => removeFromCart(c.cartKey)}
                            aria-label="Remove item"
                            className="ml-2 text-stone-400 hover:text-rose-600"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                      <span className="font-mono text-sm font-medium text-stone-900 tabular-nums shrink-0">
                        {formatMoney(unitTotal * c.quantity, settings.currencyCode)}
                      </span>
                    </div>
                  );
                })}
              </div>

              {/* Promo Code */}
              <div className="pt-3 border-t border-stone-200">
                <label className="block text-xs font-medium text-stone-700 mb-1.5">
                  Promotional Code
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={promoCode}
                    onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
                    placeholder="e.g. ATELIER15 or WELCOME10"
                    className="flex-1 px-3 py-2 text-xs font-mono bg-stone-50 border border-stone-200 rounded-lg focus:outline-none focus:border-[#155E42]"
                  />
                  <button
                    type="button"
                    onClick={handleApplyPromo}
                    className="px-4 py-2 text-xs font-medium text-stone-800 bg-stone-100 hover:bg-stone-200 rounded-lg whitespace-nowrap shrink-0"
                  >
                    Apply
                  </button>
                </div>
              </div>

              {/* Customer Details & Fulfillment Info */}
              <div className="space-y-3 pt-3 border-t border-stone-200">
                <p className="text-xs font-medium text-stone-700">Guest &amp; Fulfillment Details</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    type="text"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="Full name"
                    className="px-3 py-2 text-xs bg-stone-50 border border-stone-200 rounded-lg focus:outline-none focus:border-[#155E42]"
                  />
                  <input
                    type="tel"
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    placeholder="Phone number"
                    className="px-3 py-2 text-xs bg-stone-50 border border-stone-200 rounded-lg focus:outline-none focus:border-[#155E42]"
                  />
                </div>
                {orderType === 'delivery' && (
                  <input
                    type="text"
                    value={deliveryAddress}
                    onChange={(e) => setDeliveryAddress(e.target.value)}
                    placeholder="Street address, suite, and gate instructions"
                    className="w-full px-3 py-2 text-xs bg-stone-50 border border-stone-200 rounded-lg focus:outline-none focus:border-[#155E42]"
                  />
                )}
                <input
                  type="text"
                  value={kitchenNotes}
                  onChange={(e) => setKitchenNotes(e.target.value)}
                  placeholder="Kitchen / dietary notes (optional)"
                  className="w-full px-3 py-2 text-xs bg-stone-50 border border-stone-200 rounded-lg focus:outline-none focus:border-[#155E42]"
                />
              </div>

              {/* Tip & Payment Method */}
              <div className="space-y-3 pt-3 border-t border-stone-200">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-stone-700">Culinary Team Tip</span>
                  <div className="flex gap-1.5">
                    {[0, 10, 15, 20].map((pct) => (
                      <button
                        key={pct}
                        type="button"
                        onClick={() => setTipPercent(pct)}
                        className={`px-2.5 py-1 text-xs font-mono rounded-md border ${
                          tipPercent === pct
                            ? 'bg-[#155E42] text-white border-[#155E42]'
                            : 'bg-white text-stone-700 border-stone-200'
                        }`}
                      >
                        {pct}%
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-stone-700">Payment Method</span>
                  <div className="flex gap-1.5">
                    {(['card', 'wallet', 'cash'] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setPaymentMethod(m)}
                        className={`px-3 py-1 text-xs font-medium capitalize rounded-md border ${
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
              </div>

              {/* Authoritative Server Quote Breakdown */}
              <div className="bg-[#FAF9F7] border border-stone-200 rounded-xl p-4 space-y-2">
                <div className="flex items-center justify-between text-xs text-stone-600 mb-1">
                  <span className="inline-flex items-center gap-1.5 font-medium text-stone-800">
                    <ShieldCheck className="w-3.5 h-3.5 text-[#155E42]" />
                    <span>Server-Verified Total</span>
                  </span>
                  {quoteLoading && <span className="text-stone-400">Calculating...</span>}
                </div>

                {!user ? (
                  <p className="text-xs text-stone-600">
                    Sign in with Google to lock in authoritative server-calculated totals, taxes, and promotions.
                  </p>
                ) : quoteError ? (
                  <p className="text-xs text-rose-700">{quoteError}</p>
                ) : quote ? (
                  <div className="space-y-1.5 text-xs">
                    <div className="flex justify-between text-stone-600">
                      <span>Subtotal</span>
                      <span className="font-mono tabular-nums">
                        {formatMoney(quote.subtotalCents, quote.currencyCode)}
                      </span>
                    </div>
                    {quote.discountCents > 0 && (
                      <div className="flex justify-between text-emerald-700">
                        <span>Promo ({quote.promoCode})</span>
                        <span className="font-mono tabular-nums">
                          -{formatMoney(quote.discountCents, quote.currencyCode)}
                        </span>
                      </div>
                    )}
                    <div className="flex justify-between text-stone-600">
                      <span>Tax ({settings.taxRatePercent}%)</span>
                      <span className="font-mono tabular-nums">
                        {formatMoney(quote.taxCents, quote.currencyCode)}
                      </span>
                    </div>
                    {quote.serviceFeeCents > 0 && (
                      <div className="flex justify-between text-stone-600">
                        <span>Service Charge</span>
                        <span className="font-mono tabular-nums">
                          {formatMoney(quote.serviceFeeCents, quote.currencyCode)}
                        </span>
                      </div>
                    )}
                    {quote.deliveryFeeCents > 0 && (
                      <div className="flex justify-between text-stone-600">
                        <span>Delivery Fee</span>
                        <span className="font-mono tabular-nums">
                          {formatMoney(quote.deliveryFeeCents, quote.currencyCode)}
                        </span>
                      </div>
                    )}
                    <div className="flex justify-between text-stone-600">
                      <span>Team Tip ({tipPercent}%)</span>
                      <span className="font-mono tabular-nums">
                        {formatMoney(quote.tipCents, quote.currencyCode)}
                      </span>
                    </div>
                    <div className="flex justify-between pt-2 border-t border-stone-200 text-sm font-semibold text-stone-950">
                      <span>Total Due</span>
                      <span className="font-mono tabular-nums">
                        {formatMoney(quote.totalCents, quote.currencyCode)}
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className="flex justify-between text-sm font-semibold text-stone-900">
                    <span>Estimated Subtotal</span>
                    <span className="font-mono tabular-nums">
                      {formatMoney(localSubtotalCents, settings.currencyCode)}
                    </span>
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        {/* Drawer Footer */}
        {cart.length > 0 && (
          <div className="p-6 border-t border-stone-200 bg-white">
            <button
              type="button"
              disabled={submitting || quoteLoading}
              onClick={() => void handleCheckout()}
              className="w-full inline-flex items-center justify-center gap-2 py-3 px-4 text-sm font-medium text-white bg-[#155E42] hover:bg-[#114B35] disabled:opacity-60 rounded-lg transition-colors"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>
                {!user
                  ? 'Sign In with Google to Checkout'
                  : submitting
                    ? 'Processing Order & Payment...'
                    : quote
                      ? `Place & Pay · ${formatMoney(quote.totalCents, quote.currencyCode)}`
                      : 'Place Order'}
              </span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
