import { ShoppingBag } from 'lucide-react';
import { useRestaurant, type WorkspaceMode } from '../context/RestaurantContext';

export function TopNav() {
  const {
    settings,
    workspace,
    setWorkspace,
    isStaff,
    cart,
    setCartOpen,
  } = useRestaurant();

  const totalItems = cart.reduce((sum, item) => sum + item.quantity, 0);

  const navItems: Array<{ id: WorkspaceMode; label: string }> = isStaff
    ? [
        { id: 'storefront', label: 'Menu' },
        { id: 'orders', label: 'My Orders' },
        { id: 'pos', label: 'POS' },
        { id: 'kds', label: 'Kitchen' },
        { id: 'admin', label: 'Admin' },
      ]
    : [
        { id: 'storefront', label: 'Menu' },
        { id: 'orders', label: 'My Orders' },
      ];

  return (
    <header className="sticky top-0 z-30 bg-[#FAF9F7]/95 backdrop-blur-sm border-b border-stone-200/80">
      <div className="max-w-[1360px] mx-auto px-4 sm:px-8 h-16 flex items-center justify-between gap-8">
        {/* Zone 1: Single-line brand wordmark */}
        <button
          type="button"
          onClick={() => setWorkspace('storefront')}
          className="font-display text-xl font-semibold tracking-tight text-stone-900 whitespace-nowrap shrink-0 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#155E42] rounded"
        >
          {settings.brandName}
        </button>

        {/* Zone 2: Clean single-line navigation links */}
        <nav
          aria-label="Primary navigation"
          className="hidden md:flex items-center gap-7 text-sm font-medium text-stone-600"
        >
          {navItems.map((item) => {
            const active = workspace === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setWorkspace(item.id)}
                className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#155E42] ${
                  active
                    ? 'text-stone-950 border-[#155E42]'
                    : 'text-stone-600 border-transparent hover:text-stone-950 hover:border-stone-300'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Single primary action */}
        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={() => setCartOpen(true)}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#155E42] hover:bg-[#114B35] rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#155E42]"
          >
            <ShoppingBag className="w-3.5 h-3.5" />
            <span>Bag</span>
            <span className="font-mono tabular-nums">({totalItems})</span>
          </button>
        </div>
      </div>

      {/* Mobile compact navigation strip */}
      <div className="md:hidden border-t border-stone-200/70 px-4 py-2 flex items-center gap-5 overflow-x-auto text-xs font-medium text-stone-600">
        {navItems.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setWorkspace(item.id)}
            className={`whitespace-nowrap shrink-0 py-1 ${
              workspace === item.id ? 'text-[#155E42] font-semibold' : 'text-stone-600'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>
    </header>
  );
}
