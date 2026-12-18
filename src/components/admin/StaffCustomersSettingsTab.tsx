import { useEffect, useState } from 'react';
import { Bell, Check, Save, UserPlus } from 'lucide-react';
import { doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { useRestaurant } from '../../context/RestaurantContext';
import { invalidateServerCatalog } from '../../lib/api';
import { db, handleFirestoreError, OperationType } from '../../lib/firebase';
import { formatTimestamp, sanitizeId } from '../../lib/format';
import type { StaffMember, StaffRole } from '../../types/domain';

export function StaffCustomersSettingsTab({
  section,
}: {
  section: 'staff' | 'customers' | 'settings';
}) {
  const {
    staffList,
    customers,
    branches,
    settings,
    notifications,
    pushToast,
  } = useRestaurant();

  // Staff Form
  const [staffUid, setStaffUid] = useState('');
  const [staffEmail, setStaffEmail] = useState('');
  const [staffName, setStaffName] = useState('');
  const [staffRole, setStaffRole] = useState<StaffRole>('cashier');
  const [staffBranchId, setStaffBranchId] = useState(branches[0]?.id || 'branch-downtown');
  const [hourlyDollars, setHourlyDollars] = useState('22.00');

  // Settings Form
  const [brandName, setBrandName] = useState(settings.brandName);
  const [tagline, setTagline] = useState(settings.tagline || '');
  const [currencyCode, setCurrencyCode] = useState(settings.currencyCode);
  const [taxRate, setTaxRate] = useState(String(settings.taxRatePercent));
  const [serviceRate, setServiceRate] = useState(String(settings.serviceChargePercent));
  const [deliveryFeeDollars, setDeliveryFeeDollars] = useState(
    (settings.deliveryFeeCents / 100).toFixed(2),
  );
  const [freeThresholdDollars, setFreeThresholdDollars] = useState(
    (settings.freeDeliveryThresholdCents / 100).toFixed(2),
  );
  const [openingHours, setOpeningHours] = useState(settings.openingHours);
  const [acceptOnlineOrders, setAcceptOnlineOrders] = useState(settings.acceptOnlineOrders);
  const [acceptDelivery, setAcceptDelivery] = useState(settings.acceptDelivery);
  const [acceptDineIn, setAcceptDineIn] = useState(settings.acceptDineIn);

  // Branch Form
  const [branchName, setBranchName] = useState('');
  const [branchCode, setBranchCode] = useState('');
  const [branchAddress, setBranchAddress] = useState('');

  useEffect(() => {
    setBrandName(settings.brandName);
    setTagline(settings.tagline || '');
    setCurrencyCode(settings.currencyCode);
    setTaxRate(String(settings.taxRatePercent));
    setServiceRate(String(settings.serviceChargePercent));
    setDeliveryFeeDollars((settings.deliveryFeeCents / 100).toFixed(2));
    setFreeThresholdDollars((settings.freeDeliveryThresholdCents / 100).toFixed(2));
    setOpeningHours(settings.openingHours);
    setAcceptOnlineOrders(settings.acceptOnlineOrders);
    setAcceptDelivery(settings.acceptDelivery);
    setAcceptDineIn(settings.acceptDineIn);
  }, [settings]);

  const roleDefaultPermissions: Record<StaffRole, string[]> = {
    admin: ['all'],
    manager: ['pos', 'kds', 'menu', 'inventory', 'refunds', 'expenses', 'staff'],
    cashier: ['pos', 'payments', 'tables'],
    kitchen: ['kds', 'inventory_adjust'],
    driver: ['delivery_dispatch'],
    server: ['pos', 'tables'],
  };

  const handleAssignStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    const uid = staffUid.trim();
    if (!uid || !/^[a-zA-Z0-9_-]{4,128}$/.test(uid) || !staffEmail.trim()) {
      pushToast('Valid UID required', 'Copy the user’s Firebase UID from Customers list.', 'error');
      return;
    }
    try {
      await setDoc(doc(db, 'staff', uid), {
        uid,
        email: staffEmail.trim().slice(0, 120),
        displayName: staffName.trim().slice(0, 80) || 'Team Member',
        role: staffRole,
        branchId: staffBranchId || branches[0]?.id || 'branch-downtown',
        hourlyRateCents: Math.max(0, Math.round(Number(hourlyDollars) * 100)),
        isActive: true,
        permissions: roleDefaultPermissions[staffRole],
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setStaffUid('');
      setStaffEmail('');
      setStaffName('');
      pushToast('Staff assigned', `${staffName || staffEmail} assigned role ${staffRole}.`, 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `staff/${uid}`);
    }
  };

  const toggleStaffActive = async (member: StaffMember) => {
    try {
      await updateDoc(doc(db, 'staff', member.id), {
        isActive: !member.isActive,
        updatedAt: serverTimestamp(),
      });
      pushToast(
        member.displayName,
        !member.isActive ? 'Access activated' : 'Access suspended',
        'info',
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `staff/${member.id}`);
    }
  };

  const handleAdjustLoyalty = async (uid: string, currentPoints: number, delta: number) => {
    try {
      await updateDoc(doc(db, 'users', uid), {
        loyaltyPoints: Math.max(0, currentPoints + delta),
        updatedAt: serverTimestamp(),
      });
      pushToast('Loyalty updated', `Adjusted by ${delta > 0 ? `+${delta}` : delta} pts.`, 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await setDoc(
        doc(db, 'restaurantSettings', 'default'),
        {
          brandName: brandName.trim().slice(0, 80) || 'Atelier Brasserie',
          tagline: tagline.trim().slice(0, 160),
          currencyCode: currencyCode.trim().toUpperCase().slice(0, 3) || 'USD',
          taxRatePercent: Math.max(0, Math.min(35, Number(taxRate) || 0)),
          serviceChargePercent: Math.max(0, Math.min(30, Number(serviceRate) || 0)),
          deliveryFeeCents: Math.max(0, Math.round(Number(deliveryFeeDollars) * 100)),
          freeDeliveryThresholdCents: Math.max(0, Math.round(Number(freeThresholdDollars) * 100)),
          openingHours: openingHours.trim().slice(0, 120),
          acceptOnlineOrders,
          acceptDineIn,
          acceptDelivery,
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      );
      await invalidateServerCatalog();
      pushToast('Settings saved', 'Tax, service rates, and storefront rules updated.', 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'restaurantSettings/default');
    }
  };

  const handleAddBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCode = branchCode.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    if (!branchName.trim() || cleanCode.length < 2 || branchAddress.trim().length < 4) return;
    const id = `branch-${sanitizeId(branchName)}-${Date.now().toString().slice(-3)}`;
    try {
      await setDoc(doc(db, 'branches', id), {
        name: branchName.trim().slice(0, 80),
        code: cleanCode.slice(0, 16),
        address: branchAddress.trim().slice(0, 200),
        hours: openingHours,
        seatingCapacity: 40,
        isActive: true,
        updatedAt: serverTimestamp(),
      });
      await invalidateServerCatalog();
      setBranchName('');
      setBranchCode('');
      setBranchAddress('');
      pushToast('Branch added', `${branchName} is now live.`, 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `branches/${id}`);
    }
  };

  const markNotifRead = async (id: string) => {
    try {
      await updateDoc(doc(db, 'notifications', id), {
        isRead: true,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `notifications/${id}`);
    }
  };

  if (section === 'staff') {
    return (
      <div className="space-y-6">
        <div>
          <h2 className="text-lg font-semibold text-stone-950 font-sans">
            Staff, Roles &amp; Permissions
          </h2>
          <p className="text-xs text-stone-500">
            Grant POS, Kitchen Display, Driver, or Manager roles using verified Firebase user UIDs.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={(e) => void handleAssignStaff(e)}
            className="lg:col-span-4 bg-white border border-stone-200 rounded-xl p-5 space-y-3"
          >
            <h3 className="text-sm font-semibold text-stone-900 font-sans">Assign Staff Role</h3>
            <input
              type="text"
              required
              value={staffUid}
              onChange={(e) => setStaffUid(e.target.value)}
              placeholder="Firebase User UID"
              className="w-full px-3 py-2 text-xs font-mono bg-stone-50 border border-stone-200 rounded-lg"
            />
            <input
              type="email"
              required
              value={staffEmail}
              onChange={(e) => setStaffEmail(e.target.value)}
              placeholder="Staff Google Email"
              className="w-full px-3 py-2 text-xs bg-stone-50 border border-stone-200 rounded-lg"
            />
            <input
              type="text"
              required
              value={staffName}
              onChange={(e) => setStaffName(e.target.value)}
              placeholder="Full name"
              className="w-full px-3 py-2 text-xs bg-stone-50 border border-stone-200 rounded-lg"
            />
            <div className="grid grid-cols-2 gap-2.5">
              <select
                value={staffRole}
                onChange={(e) => setStaffRole(e.target.value as StaffRole)}
                className="px-3 py-2 text-xs bg-stone-50 border border-stone-200 rounded-lg"
              >
                <option value="manager">Manager</option>
                <option value="cashier">Cashier</option>
                <option value="kitchen">Kitchen</option>
                <option value="server">Server</option>
                <option value="driver">Driver</option>
                <option value="admin">Admin</option>
              </select>
              <input
                type="number"
                step="0.50"
                value={hourlyDollars}
                onChange={(e) => setHourlyDollars(e.target.value)}
                placeholder="Hourly rate"
                className="px-3 py-2 text-xs font-mono bg-stone-50 border border-stone-200 rounded-lg"
              />
            </div>
            <select
              value={staffBranchId}
              onChange={(e) => setStaffBranchId(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-stone-50 border border-stone-200 rounded-lg"
            >
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
            <button
              type="submit"
              className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 text-xs font-medium text-white bg-[#155E42] rounded-lg"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>Save Staff Assignment</span>
            </button>
          </form>

          <div className="lg:col-span-8 bg-white border border-stone-200 rounded-xl overflow-hidden">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-stone-50 border-b border-stone-200 text-stone-500 text-left">
                  <th className="py-3 px-4 font-medium">Team Member</th>
                  <th className="py-3 px-4 font-medium">Role &amp; Permissions</th>
                  <th className="py-3 px-4 font-medium">Branch</th>
                  <th className="py-3 px-4 font-medium text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {staffList.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-10 text-center text-stone-500">
                      No additional staff records added yet. Bootstrapped Admin is active.
                    </td>
                  </tr>
                ) : (
                  staffList.map((s) => (
                    <tr key={s.id}>
                      <td className="py-3 px-4">
                        <p className="font-medium text-stone-900">{s.displayName}</p>
                        <p className="text-stone-500">{s.email}</p>
                      </td>
                      <td className="py-3 px-4">
                        <p className="capitalize font-medium text-stone-900">{s.role}</p>
                        <p className="text-stone-400">{s.permissions.join(', ')}</p>
                      </td>
                      <td className="py-3 px-4 text-stone-600">
                        {branches.find((b) => b.id === s.branchId)?.name || s.branchId}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => void toggleStaffActive(s)}
                          className={`px-2.5 py-1 rounded border text-xs font-medium ${
                            s.isActive
                              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                              : 'bg-stone-100 border-stone-200 text-stone-500'
                          }`}
                        >
                          {s.isActive ? 'Active' : 'Suspended'}
                        </button>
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

  if (section === 'customers') {
    return (
      <div className="space-y-6">
        <div>
          <h2 className="text-lg font-semibold text-stone-950 font-sans">
            Customers &amp; Loyalty Directory
          </h2>
          <p className="text-xs text-stone-500">
            PII (emails and delivery addresses) remain isolated in private user subcollections.
          </p>
        </div>

        <div className="bg-white border border-stone-200 rounded-xl overflow-hidden">
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-stone-50 border-b border-stone-200 text-stone-500 text-left">
                <th className="py-3 px-4 font-medium">Customer Name</th>
                <th className="py-3 px-4 font-medium">User UID (for Staff Role Assignment)</th>
                <th className="py-3 px-4 font-medium text-right">Loyalty Points</th>
                <th className="py-3 px-4 font-medium text-right">Adjust Points</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {customers.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-10 text-center text-stone-500">
                    Registered customers will appear here once signed in.
                  </td>
                </tr>
              ) : (
                customers.map((c) => (
                  <tr key={c.uid}>
                    <td className="py-3 px-4 font-medium text-stone-900">{c.displayName}</td>
                    <td className="py-3 px-4 font-mono text-stone-500 select-all">{c.uid}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-stone-900">
                      {c.loyaltyPoints} pts
                    </td>
                    <td className="py-3 px-4 text-right space-x-1.5">
                      <button
                        type="button"
                        onClick={() => void handleAdjustLoyalty(c.uid, c.loyaltyPoints, 50)}
                        className="px-2.5 py-1 border border-stone-200 rounded hover:bg-stone-100 font-mono"
                      >
                        +50 pts
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold text-stone-950 font-sans">
          Restaurant Settings, Branches &amp; Notifications
        </h2>
        <p className="text-xs text-stone-500">
          Authoritative tax rates, service charges, delivery thresholds, and live alert feed.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <form
          onSubmit={(e) => void handleSaveSettings(e)}
          className="lg:col-span-6 bg-white border border-stone-200 rounded-xl p-6 space-y-4"
        >
          <h3 className="text-sm font-semibold text-stone-900 font-sans">Global Configuration</h3>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-stone-600 mb-1">Brand Name</label>
              <input
                type="text"
                value={brandName}
                onChange={(e) => setBrandName(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-stone-50 border border-stone-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs text-stone-600 mb-1">Currency</label>
              <input
                type="text"
                maxLength={3}
                value={currencyCode}
                onChange={(e) => setCurrencyCode(e.target.value.toUpperCase())}
                className="w-full px-3 py-2 text-xs font-mono bg-stone-50 border border-stone-200 rounded-lg"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs text-stone-600 mb-1">Storefront Tagline</label>
            <input
              type="text"
              value={tagline}
              onChange={(e) => setTagline(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-stone-50 border border-stone-200 rounded-lg"
            />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs text-stone-600 mb-1">Tax %</label>
              <input
                type="number"
                step="0.1"
                value={taxRate}
                onChange={(e) => setTaxRate(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono bg-stone-50 border border-stone-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs text-stone-600 mb-1">Service %</label>
              <input
                type="number"
                step="0.1"
                value={serviceRate}
                onChange={(e) => setServiceRate(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono bg-stone-50 border border-stone-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs text-stone-600 mb-1">Delivery Fee</label>
              <input
                type="number"
                step="0.50"
                value={deliveryFeeDollars}
                onChange={(e) => setDeliveryFeeDollars(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono bg-stone-50 border border-stone-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs text-stone-600 mb-1">Free Threshold</label>
              <input
                type="number"
                step="1"
                value={freeThresholdDollars}
                onChange={(e) => setFreeThresholdDollars(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono bg-stone-50 border border-stone-200 rounded-lg"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs text-stone-600 mb-1">Opening Hours</label>
            <input
              type="text"
              value={openingHours}
              onChange={(e) => setOpeningHours(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-stone-50 border border-stone-200 rounded-lg"
            />
          </div>

          <div className="flex flex-wrap gap-5 pt-1 text-xs text-stone-700">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={acceptOnlineOrders}
                onChange={(e) => setAcceptOnlineOrders(e.target.checked)}
              />
              <span>Online Orders</span>
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={acceptDineIn}
                onChange={(e) => setAcceptDineIn(e.target.checked)}
              />
              <span>Dine-In</span>
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={acceptDelivery}
                onChange={(e) => setAcceptDelivery(e.target.checked)}
              />
              <span>Delivery</span>
            </label>
          </div>

          <button
            type="submit"
            className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium text-white bg-[#155E42] rounded-lg"
          >
            <Save className="w-3.5 h-3.5" />
            <span>Save Restaurant Settings</span>
          </button>
        </form>

        <div className="lg:col-span-6 space-y-6">
          <form
            onSubmit={(e) => void handleAddBranch(e)}
            className="bg-white border border-stone-200 rounded-xl p-5 space-y-3"
          >
            <h3 className="text-sm font-semibold text-stone-900 font-sans">Add Branch Location</h3>
            <div className="grid grid-cols-2 gap-2.5">
              <input
                type="text"
                required
                value={branchName}
                onChange={(e) => setBranchName(e.target.value)}
                placeholder="Branch name"
                className="px-3 py-2 text-xs bg-stone-50 border border-stone-200 rounded-lg"
              />
              <input
                type="text"
                required
                value={branchCode}
                onChange={(e) => setBranchCode(e.target.value.toUpperCase())}
                placeholder="Code (e.g. MID-03)"
                className="px-3 py-2 text-xs font-mono bg-stone-50 border border-stone-200 rounded-lg"
              />
            </div>
            <input
              type="text"
              required
              value={branchAddress}
              onChange={(e) => setBranchAddress(e.target.value)}
              placeholder="Full street address"
              className="w-full px-3 py-2 text-xs bg-stone-50 border border-stone-200 rounded-lg"
            />
            <button type="submit" className="px-4 py-2 text-xs font-medium text-white bg-stone-900 rounded-lg">
              Create Branch
            </button>
          </form>

          <div className="bg-white border border-stone-200 rounded-xl p-5 space-y-3">
            <div className="flex items-center gap-2">
              <Bell className="w-4 h-4 text-stone-600" />
              <h3 className="text-sm font-semibold text-stone-900 font-sans">
                Operational Notifications ({notifications.filter((n) => !n.isRead).length} unread)
              </h3>
            </div>
            <div className="divide-y divide-stone-100 max-h-64 overflow-y-auto">
              {notifications.length === 0 ? (
                <p className="text-xs text-stone-500 py-4">No notifications recorded.</p>
              ) : (
                notifications.map((n) => (
                  <div key={n.id} className="py-2.5 flex items-start justify-between gap-3 text-xs">
                    <div>
                      <p className={`font-medium ${n.isRead ? 'text-stone-500' : 'text-stone-900'}`}>
                        {n.title}
                      </p>
                      <p className="text-stone-500">{n.message}</p>
                      <p className="text-stone-400 text-[11px]">{formatTimestamp(n.createdAt)}</p>
                    </div>
                    {!n.isRead && (
                      <button
                        type="button"
                        onClick={() => void markNotifRead(n.id)}
                        className="p-1 text-emerald-700 hover:bg-emerald-50 rounded"
                        aria-label="Mark notification read"
                      >
                        <Check className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
