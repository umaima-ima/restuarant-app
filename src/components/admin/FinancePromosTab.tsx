import { useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { doc, serverTimestamp, setDoc, updateDoc, writeBatch } from 'firebase/firestore';
import { useRestaurant } from '../../context/RestaurantContext';
import { invalidateServerCatalog, processServerRefund } from '../../lib/api';
import { db, handleFirestoreError, OperationType } from '../../lib/firebase';
import { formatMoney, formatTimestamp, sanitizeId } from '../../lib/format';
import type { ExpenseCategory, PaymentRecord, Promotion } from '../../types/domain';

export function FinancePromosTab() {
  const {
    user,
    payments,
    expenses,
    promotions,
    branches,
    selectedBranchId,
    settings,
    pushToast,
  } = useRestaurant();

  const [subTab, setSubTab] = useState<'payments' | 'expenses' | 'promos'>('payments');

  // Expense form
  const [expTitle, setExpTitle] = useState('');
  const [expCat, setExpCat] = useState<ExpenseCategory>('ingredients');
  const [expDollars, setExpDollars] = useState('180.00');
  const [expVendor, setExpVendor] = useState('');

  // Promo form
  const [promoCode, setPromoCode] = useState('');
  const [promoTitle, setPromoTitle] = useState('');
  const [promoType, setPromoType] = useState<'percent' | 'fixed'>('percent');
  const [promoVal, setPromoVal] = useState('10');
  const [promoMinDollars, setPromoMinDollars] = useState('30');

  const handleRefundPayment = async (pay: PaymentRecord) => {
    const remaining = pay.amountCents - pay.refundedAmountCents;
    if (remaining <= 0) return;

    try {
      const res = await processServerRefund({
        paymentId: pay.id,
        amountCents: pay.amountCents,
        alreadyRefundedCents: pay.refundedAmountCents,
        refundAmountCents: remaining,
        reason: 'Manager refund issued from Billing Console',
      });

      const batch = writeBatch(db);
      const ts = serverTimestamp();

      batch.update(doc(db, 'payments', pay.id), {
        refundedAmountCents: res.nextRefundedTotal,
        status: res.nextStatus,
        refundReason: res.reason,
        updatedAt: ts,
      });

      batch.update(doc(db, 'orders', pay.orderId), {
        status: 'refunded',
        paymentStatus: res.nextStatus,
        updatedAt: ts,
      });

      await batch.commit();
      pushToast('Refund issued', `${pay.orderNumber} refunded (${res.refundRef}).`, 'success');
    } catch (err) {
      pushToast(
        'Refund failed',
        err instanceof Error ? err.message : 'Unable to process refund',
        'error',
      );
    }
  };

  const handleAddExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !expTitle.trim()) return;
    const amountCents = Math.max(1, Math.round(Number(expDollars) * 100));
    const id = `exp-${Date.now()}`;
    try {
      await setDoc(doc(db, 'expenses', id), {
        title: expTitle.trim().slice(0, 120),
        category: expCat,
        branchId: selectedBranchId || branches[0]?.id || 'branch-downtown',
        amountCents,
        incurredDate: new Date().toISOString().slice(0, 10),
        ...(expVendor.trim() ? { vendor: expVendor.trim().slice(0, 100) } : {}),
        recordedByUid: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setExpTitle('');
      setExpVendor('');
      pushToast('Expense recorded', `${expTitle} logged to financial ledger.`, 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `expenses/${id}`);
    }
  };

  const handleAddPromo = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCode = promoCode.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    if (cleanCode.length < 3 || !promoTitle.trim()) {
      pushToast('Invalid promo', 'Code must be 3-24 uppercase letters/numbers.', 'error');
      return;
    }
    const id = `promo-${sanitizeId(cleanCode)}`;
    const discountValue =
      promoType === 'percent'
        ? Math.max(1, Math.min(90, Math.round(Number(promoVal) || 10)))
        : Math.max(100, Math.round(Number(promoVal) * 100));

    try {
      await setDoc(doc(db, 'promotions', id), {
        code: cleanCode.slice(0, 24),
        title: promoTitle.trim().slice(0, 100),
        discountType: promoType,
        discountValue,
        minOrderCents: Math.max(0, Math.round(Number(promoMinDollars) * 100)),
        maxDiscountCents: 5000,
        isActive: true,
        usageCount: 0,
        updatedAt: serverTimestamp(),
      });
      await invalidateServerCatalog();
      setPromoCode('');
      setPromoTitle('');
      pushToast('Promotion created', `${cleanCode} is now active at checkout.`, 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `promotions/${id}`);
    }
  };

  const togglePromo = async (p: Promotion) => {
    try {
      await updateDoc(doc(db, 'promotions', p.id), {
        isActive: !p.isActive,
        updatedAt: serverTimestamp(),
      });
      await invalidateServerCatalog();
      pushToast(p.code, !p.isActive ? 'Activated' : 'Paused', 'info');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `promotions/${p.id}`);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-stone-950 font-sans">
            Billing, Refunds, Expenses &amp; Promotions
          </h2>
          <p className="text-xs text-stone-500">
            Process authoritative refunds, record operating expenses, and govern discount campaigns.
          </p>
        </div>

        <div className="flex gap-1 p-1 bg-stone-200/70 rounded-lg">
          {(
            [
              { id: 'payments', label: `Payments (${payments.length})` },
              { id: 'expenses', label: `Expenses (${expenses.length})` },
              { id: 'promos', label: `Promotions (${promotions.length})` },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md ${
                subTab === t.id ? 'bg-white text-stone-950 shadow-sm' : 'text-stone-600'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {subTab === 'payments' && (
        <div className="bg-white border border-stone-200 rounded-xl overflow-hidden">
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-stone-50 border-b border-stone-200 text-stone-500 text-left">
                <th className="py-3 px-4 font-medium">Transaction Ref</th>
                <th className="py-3 px-4 font-medium">Order</th>
                <th className="py-3 px-4 font-medium">Method</th>
                <th className="py-3 px-4 font-medium">Status</th>
                <th className="py-3 px-4 font-medium text-right">Amount</th>
                <th className="py-3 px-4 font-medium text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {payments.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-stone-500">
                    No payment transactions recorded yet.
                  </td>
                </tr>
              ) : (
                payments.map((p) => (
                  <tr key={p.id} className="hover:bg-stone-50/60">
                    <td className="py-3 px-4">
                      <p className="font-mono font-medium text-stone-900">{p.transactionRef}</p>
                      <p className="text-stone-400">{formatTimestamp(p.createdAt)}</p>
                    </td>
                    <td className="py-3 px-4 font-mono text-stone-700">{p.orderNumber}</td>
                    <td className="py-3 px-4 capitalize text-stone-700">{p.method}</td>
                    <td className="py-3 px-4 capitalize font-medium text-stone-900">
                      {p.status.replace('_', ' ')}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-stone-900">
                      {formatMoney(p.amountCents, settings.currencyCode)}
                    </td>
                    <td className="py-3 px-4 text-right">
                      {p.status === 'succeeded' ? (
                        <button
                          type="button"
                          onClick={() => void handleRefundPayment(p)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-rose-700 border border-rose-200 hover:bg-rose-50 rounded"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>Issue Refund</span>
                        </button>
                      ) : (
                        <span className="text-stone-400">
                          Refunded {formatMoney(p.refundedAmountCents, settings.currencyCode)}
                        </span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {subTab === 'expenses' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={(e) => void handleAddExpense(e)}
            className="lg:col-span-4 bg-white border border-stone-200 rounded-xl p-5 space-y-3"
          >
            <h3 className="text-sm font-semibold text-stone-900 font-sans">Log Operating Expense</h3>
            <input
              type="text"
              required
              value={expTitle}
              onChange={(e) => setExpTitle(e.target.value)}
              placeholder="Expense description"
              className="w-full px-3 py-2 text-xs bg-stone-50 border border-stone-200 rounded-lg"
            />
            <select
              value={expCat}
              onChange={(e) => setExpCat(e.target.value as ExpenseCategory)}
              className="w-full px-3 py-2 text-xs bg-stone-50 border border-stone-200 rounded-lg"
            >
              <option value="ingredients">Ingredients</option>
              <option value="payroll">Payroll</option>
              <option value="utilities">Utilities</option>
              <option value="rent">Rent &amp; Lease</option>
              <option value="equipment">Equipment</option>
              <option value="marketing">Marketing</option>
              <option value="other">Other</option>
            </select>
            <input
              type="number"
              step="0.01"
              required
              value={expDollars}
              onChange={(e) => setExpDollars(e.target.value)}
              placeholder="Amount"
              className="w-full px-3 py-2 text-xs font-mono bg-stone-50 border border-stone-200 rounded-lg"
            />
            <input
              type="text"
              value={expVendor}
              onChange={(e) => setExpVendor(e.target.value)}
              placeholder="Vendor (optional)"
              className="w-full px-3 py-2 text-xs bg-stone-50 border border-stone-200 rounded-lg"
            />
            <button type="submit" className="w-full py-2.5 text-xs font-medium text-white bg-[#155E42] rounded-lg">
              Record Expense
            </button>
          </form>

          <div className="lg:col-span-8 bg-white border border-stone-200 rounded-xl overflow-hidden">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-stone-50 border-b border-stone-200 text-stone-500 text-left">
                  <th className="py-3 px-4 font-medium">Description</th>
                  <th className="py-3 px-4 font-medium">Category</th>
                  <th className="py-3 px-4 font-medium">Date</th>
                  <th className="py-3 px-4 font-medium text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {expenses.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-10 text-center text-stone-500">
                      No operating expenses logged yet.
                    </td>
                  </tr>
                ) : (
                  expenses.map((ex) => (
                    <tr key={ex.id}>
                      <td className="py-3 px-4">
                        <p className="font-medium text-stone-900">{ex.title}</p>
                        {ex.vendor && <p className="text-stone-400">{ex.vendor}</p>}
                      </td>
                      <td className="py-3 px-4 capitalize text-stone-700">{ex.category}</td>
                      <td className="py-3 px-4 font-mono text-stone-500">{ex.incurredDate}</td>
                      <td className="py-3 px-4 text-right font-mono font-semibold text-stone-900 tabular-nums">
                        {formatMoney(ex.amountCents, settings.currencyCode)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {subTab === 'promos' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={(e) => void handleAddPromo(e)}
            className="lg:col-span-4 bg-white border border-stone-200 rounded-xl p-5 space-y-3"
          >
            <h3 className="text-sm font-semibold text-stone-900 font-sans">Create Promotion</h3>
            <input
              type="text"
              required
              value={promoCode}
              onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
              placeholder="Code (e.g. WEEKEND20)"
              className="w-full px-3 py-2 text-xs font-mono bg-stone-50 border border-stone-200 rounded-lg"
            />
            <input
              type="text"
              required
              value={promoTitle}
              onChange={(e) => setPromoTitle(e.target.value)}
              placeholder="Campaign description"
              className="w-full px-3 py-2 text-xs bg-stone-50 border border-stone-200 rounded-lg"
            />
            <div className="grid grid-cols-2 gap-2.5">
              <select
                value={promoType}
                onChange={(e) => setPromoType(e.target.value as 'percent' | 'fixed')}
                className="px-3 py-2 text-xs bg-stone-50 border border-stone-200 rounded-lg"
              >
                <option value="percent">Percent (%)</option>
                <option value="fixed">Fixed ($)</option>
              </select>
              <input
                type="number"
                value={promoVal}
                onChange={(e) => setPromoVal(e.target.value)}
                placeholder="Value"
                className="px-3 py-2 text-xs font-mono bg-stone-50 border border-stone-200 rounded-lg"
              />
            </div>
            <input
              type="number"
              value={promoMinDollars}
              onChange={(e) => setPromoMinDollars(e.target.value)}
              placeholder="Min order ($)"
              className="w-full px-3 py-2 text-xs font-mono bg-stone-50 border border-stone-200 rounded-lg"
            />
            <button type="submit" className="w-full py-2.5 text-xs font-medium text-white bg-[#155E42] rounded-lg">
              Publish Promo Code
            </button>
          </form>

          <div className="lg:col-span-8 grid grid-cols-1 sm:grid-cols-2 gap-4">
            {promotions.map((p) => (
              <div key={p.id} className="bg-white border border-stone-200 rounded-xl p-5 flex flex-col justify-between gap-3">
                <div>
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-sm font-bold text-stone-900">{p.code}</span>
                    <span className="text-xs text-stone-500 tabular-nums">{p.usageCount} uses</span>
                  </div>
                  <p className="text-xs text-stone-600 mt-1">{p.title}</p>
                  <p className="text-[11px] text-stone-400 mt-1">
                    Min order {formatMoney(p.minOrderCents, settings.currencyCode)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void togglePromo(p)}
                  className={`self-start px-3 py-1 text-xs font-medium rounded border ${
                    p.isActive
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : 'bg-stone-100 border-stone-200 text-stone-500'
                  }`}
                >
                  {p.isActive ? 'Active' : 'Paused'}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
