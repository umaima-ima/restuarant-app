import { useState } from 'react';
import { PackageCheck, Plus } from 'lucide-react';
import { doc, increment, serverTimestamp, setDoc, updateDoc, writeBatch } from 'firebase/firestore';
import { useRestaurant } from '../../context/RestaurantContext';
import { db, handleFirestoreError, OperationType } from '../../lib/firebase';
import { formatMoney, sanitizeId } from '../../lib/format';
import type { InventoryItem, PurchaseOrder } from '../../types/domain';

export function InventoryPurchasingTab() {
  const {
    user,
    inventory,
    suppliers,
    purchaseOrders,
    branches,
    selectedBranchId,
    settings,
    pushToast,
  } = useRestaurant();

  const [subTab, setSubTab] = useState<'stock' | 'suppliers' | 'pos'>('stock');

  // New Inventory SKU
  const [sku, setSku] = useState('');
  const [invName, setInvName] = useState('');
  const [invCategory, setInvCategory] = useState('Proteins');
  const [invUnit, setInvUnit] = useState('kg');
  const [currentStock, setCurrentStock] = useState('20');
  const [reorderPoint, setReorderPoint] = useState('8');
  const [unitCostDollars, setUnitCostDollars] = useState('14.00');

  // New Supplier
  const [supName, setSupName] = useState('');
  const [supContact, setSupContact] = useState('');
  const [supEmail, setSupEmail] = useState('');
  const [supCategory, setSupCategory] = useState('Produce & Dry Goods');
  const [supLeadDays, setSupLeadDays] = useState('2');

  // New Purchase Order
  const [poSupplierId, setPoSupplierId] = useState(suppliers[0]?.id || '');
  const [poItemId, setPoItemId] = useState(inventory[0]?.id || '');
  const [poQty, setPoQty] = useState('15');

  const handleAdjustStock = async (item: InventoryItem, delta: number) => {
    const nextStock = Math.max(0, Number((item.currentStock + delta).toFixed(2)));
    try {
      await updateDoc(doc(db, 'inventoryItems', item.id), {
        currentStock: nextStock,
        updatedAt: serverTimestamp(),
      });
      pushToast('Stock updated', `${item.name}: ${nextStock} ${item.unit}`, 'info');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `inventoryItems/${item.id}`);
    }
  };

  const handleAddSku = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanSku = sku.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    if (cleanSku.length < 2 || !invName.trim()) {
      pushToast('Invalid SKU', 'Provide an uppercase alphanumeric SKU (min 2 chars) and item name.', 'error');
      return;
    }
    const id = `inv-${sanitizeId(cleanSku)}-${Date.now().toString().slice(-3)}`;
    try {
      await setDoc(doc(db, 'inventoryItems', id), {
        sku: cleanSku.slice(0, 32),
        name: invName.trim().slice(0, 100),
        category: invCategory.trim().slice(0, 50) || 'General',
        unit: invUnit.trim().slice(0, 20) || 'units',
        currentStock: Math.max(0, Number(currentStock) || 0),
        reorderPoint: Math.max(0, Number(reorderPoint) || 5),
        parLevel: Math.max(1, (Number(reorderPoint) || 5) * 3),
        unitCostCents: Math.max(0, Math.round(Number(unitCostDollars) * 100)),
        branchId: selectedBranchId || branches[0]?.id || 'branch-downtown',
        updatedAt: serverTimestamp(),
      });
      setSku('');
      setInvName('');
      pushToast('SKU added', `${cleanSku} saved to inventory.`, 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `inventoryItems/${id}`);
    }
  };

  const handleAddSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supName.trim() || !supEmail.trim()) return;
    const id = `sup-${sanitizeId(supName)}-${Date.now().toString().slice(-3)}`;
    try {
      await setDoc(doc(db, 'suppliers', id), {
        name: supName.trim().slice(0, 100),
        contactName: supContact.trim().slice(0, 80) || 'Account Rep',
        email: supEmail.trim().slice(0, 120),
        category: supCategory.trim().slice(0, 60),
        leadTimeDays: Math.max(0, Math.round(Number(supLeadDays) || 2)),
        paymentTerms: 'Net 15',
        isActive: true,
        updatedAt: serverTimestamp(),
      });
      setSupName('');
      setSupContact('');
      setSupEmail('');
      pushToast('Supplier added', `${supName} registered.`, 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `suppliers/${id}`);
    }
  };

  const handleCreatePo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    const supplier = suppliers.find((s) => s.id === (poSupplierId || suppliers[0]?.id));
    const invItem = inventory.find((i) => i.id === (poItemId || inventory[0]?.id));
    const qty = Math.max(1, Math.round(Number(poQty) || 1));
    if (!supplier || !invItem) {
      pushToast('Missing selection', 'Ensure at least one supplier and inventory SKU exist.', 'error');
      return;
    }

    const poId = `po-${Date.now()}`;
    const poNumber = `PO-${Date.now().toString().slice(-6)}`;
    const totalCostCents = invItem.unitCostCents * qty;

    try {
      await setDoc(doc(db, 'purchaseOrders', poId), {
        poNumber,
        supplierId: supplier.id,
        supplierName: supplier.name,
        branchId: invItem.branchId,
        items: [
          {
            inventoryItemId: invItem.id,
            sku: invItem.sku,
            name: invItem.name,
            quantity: qty,
            unitCostCents: invItem.unitCostCents,
          },
        ],
        totalCostCents,
        status: 'ordered',
        expectedDate: new Date(Date.now() + supplier.leadTimeDays * 86400000)
          .toISOString()
          .slice(0, 10),
        createdByUid: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      pushToast('Purchase Order issued', `${poNumber} sent to ${supplier.name}.`, 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `purchaseOrders/${poId}`);
    }
  };

  const handleReceivePo = async (po: PurchaseOrder) => {
    if (!user || po.status === 'received' || po.status === 'cancelled') return;
    try {
      const batch = writeBatch(db);
      const ts = serverTimestamp();

      batch.update(doc(db, 'purchaseOrders', po.id), {
        status: 'received',
        updatedAt: ts,
      });

      for (const line of po.items) {
        batch.update(doc(db, 'inventoryItems', line.inventoryItemId), {
          currentStock: increment(line.quantity),
          updatedAt: ts,
        });
      }

      if (po.totalCostCents > 0) {
        batch.set(doc(db, 'expenses', `exp-po-${Date.now()}`), {
          title: `Inventory Restock (${po.poNumber})`,
          category: 'ingredients',
          branchId: po.branchId,
          amountCents: po.totalCostCents,
          incurredDate: new Date().toISOString().slice(0, 10),
          vendor: po.supplierName,
          notes: `Auto-logged from Purchase Order ${po.poNumber}`,
          recordedByUid: user.uid,
          createdAt: ts,
          updatedAt: ts,
        });
      }

      await batch.commit();
      pushToast('Stock received', `${po.poNumber} received; stock levels and expense ledger updated.`, 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `purchaseOrders/${po.id}`);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-stone-950 font-sans">
            Inventory, Suppliers &amp; Purchasing
          </h2>
          <p className="text-xs text-stone-500">
            Track par levels, issue purchase orders, and auto-post received restocks to expenses.
          </p>
        </div>
        <div className="flex gap-1 p-1 bg-stone-200/70 rounded-lg">
          {(
            [
              { id: 'stock', label: `Stock (${inventory.length})` },
              { id: 'suppliers', label: `Suppliers (${suppliers.length})` },
              { id: 'pos', label: `Purchase Orders (${purchaseOrders.length})` },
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

      {subTab === 'stock' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={(e) => void handleAddSku(e)}
            className="lg:col-span-4 bg-white border border-stone-200 rounded-xl p-5 space-y-3"
          >
            <h3 className="text-sm font-semibold text-stone-900 font-sans">Add Inventory SKU</h3>
            <input
              type="text"
              required
              value={sku}
              onChange={(e) => setSku(e.target.value.toUpperCase())}
              placeholder="SKU (e.g. OLIV-OIL-01)"
              className="w-full px-3 py-2 text-xs font-mono bg-stone-50 border border-stone-200 rounded-lg"
            />
            <input
              type="text"
              required
              value={invName}
              onChange={(e) => setInvName(e.target.value)}
              placeholder="Ingredient name"
              className="w-full px-3 py-2 text-xs bg-stone-50 border border-stone-200 rounded-lg"
            />
            <div className="grid grid-cols-2 gap-2.5">
              <input
                type="text"
                value={invCategory}
                onChange={(e) => setInvCategory(e.target.value)}
                placeholder="Category"
                className="px-3 py-2 text-xs bg-stone-50 border border-stone-200 rounded-lg"
              />
              <input
                type="text"
                value={invUnit}
                onChange={(e) => setInvUnit(e.target.value)}
                placeholder="Unit (kg, L, units)"
                className="px-3 py-2 text-xs bg-stone-50 border border-stone-200 rounded-lg"
              />
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block text-[11px] text-stone-500 mb-1">Stock</label>
                <input
                  type="number"
                  value={currentStock}
                  onChange={(e) => setCurrentStock(e.target.value)}
                  className="w-full px-2.5 py-2 text-xs font-mono bg-stone-50 border border-stone-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-[11px] text-stone-500 mb-1">Reorder</label>
                <input
                  type="number"
                  value={reorderPoint}
                  onChange={(e) => setReorderPoint(e.target.value)}
                  className="w-full px-2.5 py-2 text-xs font-mono bg-stone-50 border border-stone-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-[11px] text-stone-500 mb-1">Unit Cost</label>
                <input
                  type="number"
                  step="0.01"
                  value={unitCostDollars}
                  onChange={(e) => setUnitCostDollars(e.target.value)}
                  className="w-full px-2.5 py-2 text-xs font-mono bg-stone-50 border border-stone-200 rounded-lg"
                />
              </div>
            </div>
            <button
              type="submit"
              className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 text-xs font-medium text-white bg-[#155E42] rounded-lg"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Inventory SKU</span>
            </button>
          </form>

          <div className="lg:col-span-8 bg-white border border-stone-200 rounded-xl overflow-hidden">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-stone-50 border-b border-stone-200 text-stone-500 text-left">
                  <th className="py-3 px-4 font-medium">SKU / Ingredient</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-4 font-medium text-right">On Hand</th>
                  <th className="py-3 px-4 font-medium text-right">Unit Cost</th>
                  <th className="py-3 px-4 font-medium text-right">Quick Adjust</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {inventory.map((item) => {
                  const low = item.currentStock <= item.reorderPoint;
                  return (
                    <tr key={item.id} className="hover:bg-stone-50/60">
                      <td className="py-3 px-4">
                        <p className="font-medium text-stone-900">{item.name}</p>
                        <p className="font-mono text-stone-400">{item.sku} · {item.category}</p>
                      </td>
                      <td className="py-3 px-4">
                        <span className={low ? 'text-rose-700 font-semibold' : 'text-emerald-700 font-medium'}>
                          {low ? `Low (Reorder <= ${item.reorderPoint})` : 'In Stock'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-stone-900">
                        {item.currentStock} {item.unit}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-stone-700">
                        {formatMoney(item.unitCostCents, settings.currencyCode)}
                      </td>
                      <td className="py-3 px-4 text-right space-x-1.5">
                        <button
                          type="button"
                          onClick={() => void handleAdjustStock(item, -1)}
                          className="px-2 py-1 border border-stone-200 rounded hover:bg-stone-100 font-mono"
                        >
                          -1
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleAdjustStock(item, 5)}
                          className="px-2 py-1 border border-stone-200 rounded hover:bg-stone-100 font-mono"
                        >
                          +5
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {subTab === 'suppliers' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={(e) => void handleAddSupplier(e)}
            className="lg:col-span-4 bg-white border border-stone-200 rounded-xl p-5 space-y-3"
          >
            <h3 className="text-sm font-semibold text-stone-900 font-sans">Register Supplier</h3>
            <input
              type="text"
              required
              value={supName}
              onChange={(e) => setSupName(e.target.value)}
              placeholder="Supplier company name"
              className="w-full px-3 py-2 text-xs bg-stone-50 border border-stone-200 rounded-lg"
            />
            <input
              type="text"
              value={supContact}
              onChange={(e) => setSupContact(e.target.value)}
              placeholder="Primary contact name"
              className="w-full px-3 py-2 text-xs bg-stone-50 border border-stone-200 rounded-lg"
            />
            <input
              type="email"
              required
              value={supEmail}
              onChange={(e) => setSupEmail(e.target.value)}
              placeholder="Ordering email"
              className="w-full px-3 py-2 text-xs bg-stone-50 border border-stone-200 rounded-lg"
            />
            <div className="grid grid-cols-2 gap-2.5">
              <input
                type="text"
                value={supCategory}
                onChange={(e) => setSupCategory(e.target.value)}
                placeholder="Category"
                className="px-3 py-2 text-xs bg-stone-50 border border-stone-200 rounded-lg"
              />
              <input
                type="number"
                value={supLeadDays}
                onChange={(e) => setSupLeadDays(e.target.value)}
                placeholder="Lead days"
                className="px-3 py-2 text-xs font-mono bg-stone-50 border border-stone-200 rounded-lg"
              />
            </div>
            <button type="submit" className="w-full py-2.5 text-xs font-medium text-white bg-[#155E42] rounded-lg">
              Save Supplier
            </button>
          </form>

          <div className="lg:col-span-8 grid grid-cols-1 sm:grid-cols-2 gap-4">
            {suppliers.map((sup) => (
              <div key={sup.id} className="bg-white border border-stone-200 rounded-xl p-5 space-y-2">
                <div className="flex items-start justify-between">
                  <h4 className="text-sm font-semibold text-stone-900">{sup.name}</h4>
                  <span className="text-xs text-emerald-700 font-medium">
                    {sup.leadTimeDays}d lead
                  </span>
                </div>
                <p className="text-xs text-stone-500">{sup.category}</p>
                <p className="text-xs text-stone-700 pt-2 border-t border-stone-100">
                  {sup.contactName} · {sup.email}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}

      {subTab === 'pos' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={(e) => void handleCreatePo(e)}
            className="lg:col-span-4 bg-white border border-stone-200 rounded-xl p-5 space-y-3"
          >
            <h3 className="text-sm font-semibold text-stone-900 font-sans">Issue Purchase Order</h3>
            <select
              value={poSupplierId || suppliers[0]?.id || ''}
              onChange={(e) => setPoSupplierId(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-stone-50 border border-stone-200 rounded-lg"
            >
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            <select
              value={poItemId || inventory[0]?.id || ''}
              onChange={(e) => setPoItemId(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-stone-50 border border-stone-200 rounded-lg"
            >
              {inventory.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.name} ({i.sku})
                </option>
              ))}
            </select>
            <input
              type="number"
              min={1}
              value={poQty}
              onChange={(e) => setPoQty(e.target.value)}
              placeholder="Order quantity"
              className="w-full px-3 py-2 text-xs font-mono bg-stone-50 border border-stone-200 rounded-lg"
            />
            <button type="submit" className="w-full py-2.5 text-xs font-medium text-white bg-[#155E42] rounded-lg">
              Create Purchase Order
            </button>
          </form>

          <div className="lg:col-span-8 space-y-3">
            {purchaseOrders.length === 0 ? (
              <div className="bg-white border border-stone-200 rounded-xl p-10 text-center text-xs text-stone-500">
                No purchase orders issued yet.
              </div>
            ) : (
              purchaseOrders.map((po) => (
                <div
                  key={po.id}
                  className="bg-white border border-stone-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4"
                >
                  <div>
                    <p className="font-mono text-sm font-semibold text-stone-900">
                      {po.poNumber} · {po.supplierName}
                    </p>
                    <p className="text-xs text-stone-500 mt-0.5">
                      {po.items.map((it) => `${it.quantity} × ${it.name}`).join(', ')}
                    </p>
                    <p className="text-xs text-stone-400 mt-0.5 capitalize">
                      Status: {po.status} {po.expectedDate ? `· ETA ${po.expectedDate}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-4">
                    <span className="font-mono text-sm font-semibold text-stone-900 tabular-nums">
                      {formatMoney(po.totalCostCents, settings.currencyCode)}
                    </span>
                    {po.status === 'ordered' && (
                      <button
                        type="button"
                        onClick={() => void handleReceivePo(po)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#155E42] rounded-lg"
                      >
                        <PackageCheck className="w-3.5 h-3.5" />
                        <span>Mark Received</span>
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
