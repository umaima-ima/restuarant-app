import { useMemo, useState } from 'react';
import { ArrowRight, Database, LogIn, LogOut, MapPin, Search } from 'lucide-react';
import { HERO_IMAGE_URL } from '../data/initialCatalog';
import { useRestaurant } from '../context/RestaurantContext';
import { formatMoney } from '../lib/format';
import { DishCard } from './DishCard';

export function StorefrontView() {
  const {
    user,
    effectiveRole,
    isAdmin,
    isCatalogSeeded,
    seedingCatalog,
    initializeLiveCatalog,
    settings,
    branches,
    selectedBranchId,
    setSelectedBranchId,
    categories,
    menuItems,
    promotions,
    orderType,
    setOrderType,
    addToCart,
    loginWithGoogle,
    logout,
    setWorkspace,
  } = useRestaurant();

  const [activeCategoryId, setActiveCategoryId] = useState<string>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [dietaryFilter, setDietaryFilter] = useState<string>('all');
  const [heroImgFailed, setHeroImgFailed] = useState(false);

  const activeBranches = useMemo(
    () => branches.filter((b) => b.isActive),
    [branches],
  );

  const currentBranch =
    activeBranches.find((b) => b.id === selectedBranchId) ?? activeBranches[0];

  const categoryNameMap = useMemo(
    () => new Map(categories.map((c) => [c.id, c.name])),
    [categories],
  );

  const filteredItems = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return menuItems.filter((item) => {
      if (activeCategoryId !== 'all' && item.categoryId !== activeCategoryId) {
        return false;
      }
      if (
        dietaryFilter !== 'all' &&
        !(item.dietaryTags ?? []).some(
          (t) => t.toLowerCase() === dietaryFilter.toLowerCase(),
        )
      ) {
        return false;
      }
      if (q) {
        const hay = `${item.name} ${item.description}`.toLowerCase();
        return hay.includes(q);
      }
      return true;
    });
  }, [menuItems, activeCategoryId, dietaryFilter, searchTerm]);

  const activePromo = promotions.find((p) => p.isActive);

  return (
    <div className="min-h-screen bg-[#FAF9F7]">
      {/* Secondary Workspace & Account Toolbar (below the fold/header contract) */}
      <div className="border-b border-stone-200/70 bg-white">
        <div className="max-w-[1360px] mx-auto px-4 sm:px-8 py-2.5 flex flex-wrap items-center justify-between gap-4 text-xs text-stone-600">
          <div className="flex flex-wrap items-center gap-3">
            <label htmlFor="branch-select" className="inline-flex items-center gap-1.5 text-stone-700 font-medium">
              <MapPin className="w-3.5 h-3.5 text-[#155E42]" />
              <span>Branch:</span>
            </label>
            <select
              id="branch-select"
              value={currentBranch?.id ?? ''}
              onChange={(e) => setSelectedBranchId(e.target.value)}
              className="bg-stone-50 border border-stone-200 rounded-md px-2.5 py-1 text-xs font-medium text-stone-800 focus:outline-none focus:border-[#155E42]"
            >
              {activeBranches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} ({b.code})
                </option>
              ))}
            </select>
            <span aria-hidden="true" className="text-stone-300">|</span>
            <span>{currentBranch?.hours || settings.openingHours}</span>
          </div>

          <div className="flex items-center gap-4">
            {user ? (
              <>
                <span className="text-stone-700">
                  Signed in as <strong className="font-semibold text-stone-900">{user.displayName || user.email}</strong>
                  <span className="text-stone-400 mx-1.5">·</span>
                  <span className="capitalize">{effectiveRole}</span>
                </span>
                <button
                  type="button"
                  onClick={() => setWorkspace('orders')}
                  className="text-[#155E42] font-medium hover:underline whitespace-nowrap shrink-0"
                >
                  Account &amp; Tracking
                </button>
                <button
                  type="button"
                  onClick={() => void logout()}
                  className="inline-flex items-center gap-1 text-stone-500 hover:text-stone-900 whitespace-nowrap shrink-0"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Sign Out</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => void loginWithGoogle()}
                className="inline-flex items-center gap-1.5 font-medium text-[#155E42] hover:text-[#114B35] whitespace-nowrap shrink-0"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>Sign In with Google</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Explicit Admin Database Initialization Banner (never auto-runs on mount) */}
      {!isCatalogSeeded && isAdmin && (
        <div className="max-w-[1360px] mx-auto px-4 sm:px-8 pt-6">
          <div className="bg-white border border-emerald-200 rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="text-sm font-semibold text-stone-900 font-sans">
                Initialize Live Restaurant Catalog
              </h2>
              <p className="text-xs text-stone-600 mt-0.5">
                Your Firestore database is ready. Click once to persist the default menu, branches, floor tables, promotions, suppliers, and inventory.
              </p>
            </div>
            <button
              type="button"
              disabled={seedingCatalog}
              onClick={() => void initializeLiveCatalog()}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#155E42] hover:bg-[#114B35] disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Database className="w-3.5 h-3.5" />
              <span>{seedingCatalog ? 'Initializing...' : 'Initialize Live Catalog'}</span>
            </button>
          </div>
        </div>
      )}

      {/* Section 1: Storefront Hero */}
      <section className="max-w-[1360px] mx-auto px-4 sm:px-8 pt-8 pb-10">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
          <div className="lg:col-span-5 bg-white border border-stone-200/90 rounded-xl p-7 sm:p-9 flex flex-col justify-between gap-8">
            <div className="space-y-4">
              <p className="text-xs font-medium text-stone-500 tracking-wide">
                Seasonal Hearth Kitchen · {currentBranch?.name}
              </p>
              <h1 className="font-display text-4xl sm:text-5xl font-semibold text-stone-950 leading-[1.08] tracking-tight">
                Wood-fired plates, prepared to order.
              </h1>
              <p className="text-base text-stone-600 leading-relaxed max-w-md">
                {settings.tagline}
              </p>
            </div>

            <div className="space-y-5">
              {/* Fulfillment Mode Selector */}
              <div>
                <p className="text-xs font-medium text-stone-500 mb-2">Select Service Mode</p>
                <div className="grid grid-cols-3 gap-1 p-1 bg-stone-100 rounded-lg">
                  {(
                    [
                      { id: 'delivery', label: 'Delivery' },
                      { id: 'takeaway', label: 'Takeaway' },
                      { id: 'dine_in', label: 'Dine-In' },
                    ] as const
                  ).map((mode) => (
                    <button
                      key={mode.id}
                      type="button"
                      onClick={() => setOrderType(mode.id)}
                      className={`py-2 px-3 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                        orderType === mode.id
                          ? 'bg-white text-stone-950 shadow-sm'
                          : 'text-stone-600 hover:text-stone-900'
                      }`}
                    >
                      {mode.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <a
                  href="#menu-catalog"
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-[#155E42] hover:bg-[#114B35] rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  <span>Browse Seasonal Menu</span>
                  <ArrowRight className="w-4 h-4" />
                </a>
                <button
                  type="button"
                  onClick={() => setWorkspace('orders')}
                  className="px-4 py-2.5 text-sm font-medium text-stone-800 bg-stone-100 hover:bg-stone-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  Track Order
                </button>
              </div>
            </div>
          </div>

          <div className="lg:col-span-7 rounded-xl overflow-hidden border border-stone-200/90 bg-stone-200 min-h-[320px] lg:min-h-[460px]">
            {!heroImgFailed ? (
              <img
                src={HERO_IMAGE_URL}
                alt="Atelier Brasserie dining room and wood-fired dishes"
                referrerPolicy="no-referrer"
                onError={() => setHeroImgFailed(true)}
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full flex items-end p-8 bg-gradient-to-br from-stone-800 to-stone-950 text-white">
                <div>
                  <p className="font-display text-3xl">{settings.brandName}</p>
                  <p className="text-sm text-stone-300 mt-1">{currentBranch?.address}</p>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Full-Width 4-Column Operations & Service Strip below Hero */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mt-6">
          <div className="bg-white border border-stone-200/90 rounded-xl p-5">
            <p className="text-xs text-stone-500">Current Kitchen Status</p>
            <p className="text-base font-semibold text-stone-900 mt-1">
              {settings.acceptOnlineOrders ? 'Accepting Online Orders' : 'Online Ordering Paused'}
            </p>
            <p className="text-xs text-stone-500 mt-1">{settings.openingHours}</p>
          </div>
          <div className="bg-white border border-stone-200/90 rounded-xl p-5">
            <p className="text-xs text-stone-500">Complimentary Delivery</p>
            <p className="text-base font-semibold text-stone-900 mt-1 font-mono tabular-nums">
              Orders {formatMoney(settings.freeDeliveryThresholdCents, settings.currencyCode)}+
            </p>
            <p className="text-xs text-stone-500 mt-1">
              Standard delivery {formatMoney(settings.deliveryFeeCents, settings.currencyCode)}
            </p>
          </div>
          <div className="bg-white border border-stone-200/90 rounded-xl p-5">
            <p className="text-xs text-stone-500">Seasonal Offer</p>
            <p className="text-base font-semibold text-stone-900 mt-1 font-mono">
              {activePromo ? activePromo.code : 'ATELIER15'}
            </p>
            <p className="text-xs text-stone-500 mt-1">
              {activePromo ? activePromo.title : 'Apply at checkout'}
            </p>
          </div>
          <div className="bg-white border border-stone-200/90 rounded-xl p-5">
            <p className="text-xs text-stone-500">Active Locations</p>
            <p className="text-base font-semibold text-stone-900 mt-1 tabular-nums">
              {activeBranches.length} Kitchens Open
            </p>
            <p className="text-xs text-stone-500 mt-1 truncate">
              {currentBranch?.address}
            </p>
          </div>
        </div>
      </section>

      {/* Section 2: Interactive Menu Catalog */}
      <section id="menu-catalog" className="max-w-[1360px] mx-auto px-4 sm:px-8 py-10 border-t border-stone-200/80">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 mb-8">
          <div>
            <p className="text-xs font-medium text-stone-500 mb-1">Authoritative Live Menu</p>
            <h2 className="font-display text-3xl font-semibold text-stone-950">
              Today&apos;s Kitchen Selection
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="relative">
              <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search dishes or ingredients..."
                className="pl-9 pr-3 py-2 text-sm bg-white border border-stone-200 rounded-lg w-64 focus:outline-none focus:border-[#155E42]"
              />
            </div>

            <select
              aria-label="Filter by dietary preference"
              value={dietaryFilter}
              onChange={(e) => setDietaryFilter(e.target.value)}
              className="px-3 py-2 text-sm bg-white border border-stone-200 rounded-lg text-stone-700 focus:outline-none focus:border-[#155E42]"
            >
              <option value="all">All Dietary</option>
              <option value="Vegetarian">Vegetarian</option>
              <option value="Gluten-Free">Gluten-Free</option>
              <option value="Vegan">Vegan</option>
              <option value="Pescatarian">Pescatarian</option>
            </select>
          </div>
        </div>

        {/* Category Filter Tabs */}
        <div className="flex items-center gap-1.5 p-1 bg-stone-200/60 rounded-lg overflow-x-auto mb-8">
          <button
            type="button"
            onClick={() => setActiveCategoryId('all')}
            className={`px-3.5 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              activeCategoryId === 'all'
                ? 'bg-white text-stone-950 shadow-sm'
                : 'text-stone-600 hover:text-stone-900'
            }`}
          >
            All Plates ({menuItems.length})
          </button>
          {categories
            .filter((c) => c.isActive)
            .map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setActiveCategoryId(cat.id)}
                className={`px-3.5 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  activeCategoryId === cat.id
                    ? 'bg-white text-stone-950 shadow-sm'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                {cat.name}
              </button>
            ))}
        </div>

        {filteredItems.length === 0 ? (
          <div className="bg-white border border-stone-200 rounded-xl p-12 text-center">
            <p className="text-base font-medium text-stone-800">No dishes match your current filter</p>
            <p className="text-sm text-stone-500 mt-1">
              Clear your search term or select another category to view all seasonal offerings.
            </p>
            <button
              type="button"
              onClick={() => {
                setActiveCategoryId('all');
                setDietaryFilter('all');
                setSearchTerm('');
              }}
              className="mt-4 px-4 py-2 text-xs font-medium text-white bg-[#155E42] rounded-lg"
            >
              Reset Filters
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {filteredItems.map((item) => (
              <DishCard
                key={item.id}
                item={item}
                categoryName={categoryNameMap.get(item.categoryId) || 'Kitchen'}
                currencyCode={settings.currencyCode}
                onAdd={addToCart}
              />
            ))}
          </div>
        )}
      </section>

      {/* Section 3: Branches & Craftsmanship */}
      <section className="max-w-[1360px] mx-auto px-4 sm:px-8 py-12 border-t border-stone-200/80">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          <div className="lg:col-span-5">
            <p className="text-xs font-medium text-stone-500 mb-1">Our Kitchens</p>
            <h2 className="font-display text-2xl sm:text-3xl font-semibold text-stone-950">
              Two Neighborhood Rooms, One Unified Kitchen Standard
            </h2>
            <p className="text-sm text-stone-600 mt-3 leading-relaxed">
              Every order is priced authoritatively from our kitchen catalog, routed straight to station displays, and fulfilled from daily cold-chain deliveries.
            </p>
          </div>
          <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-5">
            {activeBranches.map((branch) => (
              <div
                key={branch.id}
                className="bg-white border border-stone-200 rounded-xl p-6 flex flex-col justify-between gap-4"
              >
                <div>
                  <div className="flex items-center justify-between text-xs text-stone-500 mb-1.5">
                    <span>{branch.code}</span>
                    <span>{branch.seatingCapacity} Seats</span>
                  </div>
                  <h3 className="text-base font-semibold text-stone-900">{branch.name}</h3>
                  <p className="text-sm text-stone-600 mt-1">{branch.address}</p>
                </div>
                <div className="pt-3 border-t border-stone-100 flex items-center justify-between text-xs text-stone-600">
                  <span>{branch.hours || settings.openingHours}</span>
                  <button
                    type="button"
                    onClick={() => setSelectedBranchId(branch.id)}
                    className="font-medium text-[#155E42] hover:underline"
                  >
                    {selectedBranchId === branch.id ? 'Selected' : 'Order Here'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Quiet Editorial Footer */}
      <footer className="border-t border-stone-200 bg-white">
        <div className="max-w-[1360px] mx-auto px-4 sm:px-8 py-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-stone-500">
          <div>
            <span className="font-semibold text-stone-800">{settings.brandName}</span>
            <span className="mx-2">·</span>
            <span>{settings.supportPhone}</span>
            <span className="mx-2">·</span>
            <span>{settings.supportEmail}</span>
          </div>
          <div className="flex items-center gap-5">
            <button
              type="button"
              onClick={() => setWorkspace('orders')}
              className="hover:text-stone-900"
            >
              Order Tracking
            </button>
            <button
              type="button"
              onClick={() => (user ? setWorkspace('orders') : void loginWithGoogle())}
              className="hover:text-stone-900"
            >
              {user ? 'Customer Account' : 'Sign In'}
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
