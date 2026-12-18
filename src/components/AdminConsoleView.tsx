import { useState } from 'react';
import {
  BarChart3,
  Boxes,
  CreditCard,
  Database,
  Settings,
  ShoppingBag,
  Users,
  Utensils,
} from 'lucide-react';
import { useRestaurant } from '../context/RestaurantContext';
import { FinancePromosTab } from './admin/FinancePromosTab';
import { InventoryPurchasingTab } from './admin/InventoryPurchasingTab';
import { MenuTablesTab } from './admin/MenuTablesTab';
import { OrdersDeliveryTab } from './admin/OrdersDeliveryTab';
import { OverviewAnalyticsTab } from './admin/OverviewAnalyticsTab';
import { StaffCustomersSettingsTab } from './admin/StaffCustomersSettingsTab';

type AdminTab =
  | 'overview'
  | 'orders'
  | 'menu_tables'
  | 'inventory'
  | 'finance'
  | 'staff'
  | 'customers'
  | 'settings';

export function AdminConsoleView() {
  const {
    isStaff,
    isManagerOrAdmin,
    isAdmin,
    isCatalogSeeded,
    seedingCatalog,
    initializeLiveCatalog,
    effectiveRole,
    settings,
  } = useRestaurant();

  const [activeTab, setActiveTab] = useState<AdminTab>('overview');

  if (!isStaff) {
    return (
      <div className="max-w-lg mx-auto px-6 py-20 text-center">
        <div className="bg-white border border-stone-200 rounded-xl p-8">
          <h1 className="text-lg font-semibold text-stone-900 font-sans">Admin Console Restricted</h1>
          <p className="text-sm text-stone-600 mt-2">
            Sign in with an authorized manager or administrator account to access operations and analytics.
          </p>
        </div>
      </div>
    );
  }

  const navItems: Array<{ id: AdminTab; label: string; icon: typeof BarChart3; managerOnly?: boolean }> = [
    { id: 'overview', label: 'Analytics & P&L', icon: BarChart3 },
    { id: 'orders', label: 'Orders & Delivery', icon: ShoppingBag },
    { id: 'menu_tables', label: 'Menu & Tables', icon: Utensils },
    { id: 'inventory', label: 'Inventory & POs', icon: Boxes },
    { id: 'finance', label: 'Billing & Promos', icon: CreditCard, managerOnly: true },
    { id: 'staff', label: 'Staff & RBAC', icon: Users, managerOnly: true },
    { id: 'customers', label: 'Customers', icon: Users },
    { id: 'settings', label: 'Settings & Alerts', icon: Settings, managerOnly: true },
  ];

  const visibleNav = navItems.filter((n) => !n.managerOnly || isManagerOrAdmin);
  const currentLabel = visibleNav.find((n) => n.id === activeTab)?.label || 'Overview';

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Sidebar (240px desktop feel) */}
        <aside className="lg:col-span-3 xl:col-span-2 bg-white border border-stone-200 rounded-xl p-3 space-y-1">
          <div className="px-3 py-2 border-b border-stone-100 mb-2">
            <p className="text-xs font-semibold text-stone-900">{settings.brandName}</p>
            <p className="text-[11px] text-stone-500 capitalize">Role: {effectiveRole}</p>
          </div>
          {visibleNav.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium rounded-lg transition-colors text-left ${
                  active
                    ? 'bg-[#155E42] text-white'
                    : 'text-stone-700 hover:bg-stone-100'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </aside>

        {/* Main Operations Viewport */}
        <main className="lg:col-span-9 xl:col-span-10 space-y-6">
          {/* Contextual Breadcrumb Header */}
          <div className="bg-white border border-stone-200 rounded-xl px-5 py-3 flex flex-wrap items-center justify-between gap-4">
            <div className="text-xs text-stone-500">
              <span>Operations</span>
              <span className="mx-2">/</span>
              <span className="font-semibold text-stone-900">{currentLabel}</span>
            </div>

            {!isCatalogSeeded && isAdmin && (
              <button
                type="button"
                disabled={seedingCatalog}
                onClick={() => void initializeLiveCatalog()}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-[#155E42] rounded-lg"
              >
                <Database className="w-3.5 h-3.5" />
                <span>{seedingCatalog ? 'Initializing...' : 'Initialize Live Catalog'}</span>
              </button>
            )}
          </div>

          {activeTab === 'overview' && <OverviewAnalyticsTab />}
          {activeTab === 'orders' && <OrdersDeliveryTab />}
          {activeTab === 'menu_tables' && <MenuTablesTab />}
          {activeTab === 'inventory' && <InventoryPurchasingTab />}
          {activeTab === 'finance' && <FinancePromosTab />}
          {activeTab === 'staff' && <StaffCustomersSettingsTab section="staff" />}
          {activeTab === 'customers' && <StaffCustomersSettingsTab section="customers" />}
          {activeTab === 'settings' && <StaffCustomersSettingsTab section="settings" />}
        </main>
      </div>
    </div>
  );
}
