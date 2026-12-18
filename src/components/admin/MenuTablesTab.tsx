import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { deleteDoc, doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { useRestaurant } from '../../context/RestaurantContext';
import { invalidateServerCatalog } from '../../lib/api';
import { db, handleFirestoreError, OperationType } from '../../lib/firebase';
import { formatMoney, sanitizeId } from '../../lib/format';
import type { KitchenStation, MenuItem, TableZone } from '../../types/domain';

export function MenuTablesTab() {
  const {
    categories,
    menuItems,
    tables,
    branches,
    settings,
    pushToast,
  } = useRestaurant();

  const [subTab, setSubTab] = useState<'menu' | 'tables'>('menu');

  // New Menu Item State
  const [name, setName] = useState('');
  const [categoryId, setCategoryId] = useState(categories[0]?.id || 'cat-grill');
  const [description, setDescription] = useState('');
  const [priceDollars, setPriceDollars] = useState('24.00');
  const [costDollars, setCostDollars] = useState('7.50');
  const [prepMinutes, setPrepMinutes] = useState('15');
  const [station, setStation] = useState<KitchenStation>('grill');

  // New Table State
  const [tableBranchId, setTableBranchId] = useState(branches[0]?.id || 'branch-downtown');
  const [tableNumber, setTableNumber] = useState('');
  const [tableZone, setTableZone] = useState<TableZone>('Main Dining');
  const [tableSeats, setTableSeats] = useState('4');

  const handleAddDish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const itemId = `item-${sanitizeId(name)}-${Date.now().toString().slice(-4)}`;
    try {
      await setDoc(doc(db, 'menuItems', itemId), {
        name: name.trim().slice(0, 100),
        categoryId: categoryId || categories[0]?.id || 'cat-grill',
        description: description.trim().slice(0, 320) || 'Chef seasonal preparation.',
        priceCents: Math.max(0, Math.round(Number(priceDollars) * 100)),
        costCents: Math.max(0, Math.round(Number(costDollars) * 100)),
        prepTimeMinutes: Math.max(1, Math.round(Number(prepMinutes) || 12)),
        station,
        dietaryTags: [],
        modifiers: [],
        isAvailable: true,
        isFeatured: false,
        updatedAt: serverTimestamp(),
      });
      await invalidateServerCatalog();
      setName('');
      setDescription('');
      pushToast('Dish added', `${name} saved to live menu catalog.`, 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `menuItems/${itemId}`);
    }
  };

  const toggleAvailability = async (item: MenuItem) => {
    try {
      await updateDoc(doc(db, 'menuItems', item.id), {
        isAvailable: !item.isAvailable,
        updatedAt: serverTimestamp(),
      });
      await invalidateServerCatalog();
      pushToast(
        item.name,
        !item.isAvailable ? 'Marked available' : 'Marked 86’d (sold out)',
        'info',
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `menuItems/${item.id}`);
    }
  };

  const handleDeleteDish = async (item: MenuItem) => {
    try {
      await deleteDoc(doc(db, 'menuItems', item.id));
      await invalidateServerCatalog();
      pushToast('Dish removed', `${item.name} deleted.`, 'info');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `menuItems/${item.id}`);
    }
  };

  const handleAddTable = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tableNumber.trim()) return;
    const id = `tbl-${sanitizeId(tableBranchId)}-${sanitizeId(tableNumber)}-${Date.now().toString().slice(-3)}`;
    try {
      await setDoc(doc(db, 'tables', id), {
        branchId: tableBranchId,
        tableNumber: tableNumber.trim().slice(0, 20),
        zone: tableZone,
        seats: Math.max(1, Math.min(30, Math.round(Number(tableSeats) || 4))),
        status: 'available',
        updatedAt: serverTimestamp(),
      });
      setTableNumber('');
      pushToast('Table added', `Table ${tableNumber} added to floor plan.`, 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `tables/${id}`);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-stone-950 font-sans">
            Menu Engineering &amp; Floor Plan
          </h2>
          <p className="text-xs text-stone-500">
            Changes sync immediately to the Storefront, POS, and Server Pricing Engine.
          </p>
        </div>
        <div className="flex gap-1 p-1 bg-stone-200/70 rounded-lg">
          <button
            type="button"
            onClick={() => setSubTab('menu')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md ${
              subTab === 'menu' ? 'bg-white text-stone-950 shadow-sm' : 'text-stone-600'
            }`}
          >
            Menu Items ({menuItems.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('tables')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md ${
              subTab === 'tables' ? 'bg-white text-stone-950 shadow-sm' : 'text-stone-600'
            }`}
          >
            Floor Tables ({tables.length})
          </button>
        </div>
      </div>

      {subTab === 'menu' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={(e) => void handleAddDish(e)}
            className="lg:col-span-4 bg-white border border-stone-200 rounded-xl p-5 space-y-3"
          >
            <h3 className="text-sm font-semibold text-stone-900 font-sans">Add Menu Dish</h3>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Dish name"
              className="w-full px-3 py-2 text-xs bg-stone-50 border border-stone-200 rounded-lg"
            />
            <select
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-stone-50 border border-stone-200 rounded-lg"
            >
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Ingredients & tasting notes"
              className="w-full px-3 py-2 text-xs bg-stone-50 border border-stone-200 rounded-lg"
            />
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] text-stone-500 mb-1">Menu Price</label>
                <input
                  type="number"
                  step="0.01"
                  value={priceDollars}
                  onChange={(e) => setPriceDollars(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono bg-stone-50 border border-stone-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-[11px] text-stone-500 mb-1">Food Cost</label>
                <input
                  type="number"
                  step="0.01"
                  value={costDollars}
                  onChange={(e) => setCostDollars(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono bg-stone-50 border border-stone-200 rounded-lg"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] text-stone-500 mb-1">Prep (min)</label>
                <input
                  type="number"
                  value={prepMinutes}
                  onChange={(e) => setPrepMinutes(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono bg-stone-50 border border-stone-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-[11px] text-stone-500 mb-1">Station</label>
                <select
                  value={station}
                  onChange={(e) => setStation(e.target.value as KitchenStation)}
                  className="w-full px-3 py-2 text-xs bg-stone-50 border border-stone-200 rounded-lg"
                >
                  <option value="grill">Grill</option>
                  <option value="pasta">Pasta</option>
                  <option value="cold">Cold</option>
                  <option value="pastry">Pastry</option>
                  <option value="bar">Bar</option>
                </select>
              </div>
            </div>
            <button
              type="submit"
              className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 text-xs font-medium text-white bg-[#155E42] hover:bg-[#114B35] rounded-lg"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Save Dish</span>
            </button>
          </form>

          <div className="lg:col-span-8 bg-white border border-stone-200 rounded-xl overflow-hidden">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-stone-50 border-b border-stone-200 text-stone-500 text-left">
                  <th className="py-3 px-4 font-medium">Dish</th>
                  <th className="py-3 px-4 font-medium">Station</th>
                  <th className="py-3 px-4 font-medium text-right">Price</th>
                  <th className="py-3 px-4 font-medium text-right">Margin</th>
                  <th className="py-3 px-4 font-medium text-right">Availability</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {menuItems.map((item) => {
                  const marginPct =
                    item.priceCents > 0
                      ? Math.round(((item.priceCents - item.costCents) / item.priceCents) * 100)
                      : 0;
                  return (
                    <tr key={item.id} className="hover:bg-stone-50/60">
                      <td className="py-3 px-4">
                        <p className="font-medium text-stone-900">{item.name}</p>
                        <p className="text-stone-500">{item.prepTimeMinutes} min prep</p>
                      </td>
                      <td className="py-3 px-4 capitalize text-stone-700">{item.station}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-stone-900">
                        {formatMoney(item.priceCents, settings.currencyCode)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-emerald-700">
                        {marginPct}%
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => void toggleAvailability(item)}
                            className={`px-2.5 py-1 rounded text-xs font-medium border ${
                              item.isAvailable
                                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                                : 'bg-stone-100 border-stone-200 text-stone-500'
                            }`}
                          >
                            {item.isAvailable ? 'Available' : 'Sold Out'}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteDish(item)}
                            aria-label={`Delete ${item.name}`}
                            className="p-1 text-stone-400 hover:text-rose-600"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={(e) => void handleAddTable(e)}
            className="lg:col-span-4 bg-white border border-stone-200 rounded-xl p-5 space-y-3"
          >
            <h3 className="text-sm font-semibold text-stone-900 font-sans">Add Floor Table</h3>
            <select
              value={tableBranchId}
              onChange={(e) => setTableBranchId(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-stone-50 border border-stone-200 rounded-lg"
            >
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
            <input
              type="text"
              required
              value={tableNumber}
              onChange={(e) => setTableNumber(e.target.value)}
              placeholder="Table number (e.g. T12)"
              className="w-full px-3 py-2 text-xs bg-stone-50 border border-stone-200 rounded-lg"
            />
            <select
              value={tableZone}
              onChange={(e) => setTableZone(e.target.value as TableZone)}
              className="w-full px-3 py-2 text-xs bg-stone-50 border border-stone-200 rounded-lg"
            >
              <option value="Main Dining">Main Dining</option>
              <option value="Patio">Patio</option>
              <option value="Chef Counter">Chef Counter</option>
              <option value="Private Room">Private Room</option>
            </select>
            <input
              type="number"
              min={1}
              max={30}
              value={tableSeats}
              onChange={(e) => setTableSeats(e.target.value)}
              placeholder="Seats"
              className="w-full px-3 py-2 text-xs font-mono bg-stone-50 border border-stone-200 rounded-lg"
            />
            <button
              type="submit"
              className="w-full py-2.5 text-xs font-medium text-white bg-[#155E42] rounded-lg"
            >
              Add Table
            </button>
          </form>

          <div className="lg:col-span-8 grid grid-cols-2 sm:grid-cols-3 gap-4">
            {tables.map((t) => (
              <div key={t.id} className="bg-white border border-stone-200 rounded-xl p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-base font-bold text-stone-900">{t.tableNumber}</span>
                  <span className="text-xs text-stone-500 capitalize">{t.status}</span>
                </div>
                <p className="text-xs text-stone-600">{t.zone} · {t.seats} seats</p>
                <p className="text-[11px] text-stone-400">
                  {branches.find((b) => b.id === t.branchId)?.name || t.branchId}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
