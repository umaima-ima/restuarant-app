import { AdminConsoleView } from './components/AdminConsoleView';
import { CartDrawer } from './components/CartDrawer';
import { CustomerOrdersView } from './components/CustomerOrdersView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { KitchenDisplayView } from './components/KitchenDisplayView';
import { PosTerminalView } from './components/PosTerminalView';
import { StorefrontView } from './components/StorefrontView';
import { ToastContainer } from './components/ToastContainer';
import { TopNav } from './components/TopNav';
import { RestaurantProvider, useRestaurant } from './context/RestaurantContext';

function WorkspaceRouter() {
  const { workspace } = useRestaurant();

  return (
    <div className="min-h-screen bg-[#FAF9F7] text-stone-900">
      <TopNav />
      {workspace === 'storefront' && <StorefrontView />}
      {workspace === 'orders' && <CustomerOrdersView />}
      {workspace === 'pos' && <PosTerminalView />}
      {workspace === 'kds' && <KitchenDisplayView />}
      {workspace === 'admin' && <AdminConsoleView />}
      <CartDrawer />
      <ToastContainer />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <RestaurantProvider>
        <WorkspaceRouter />
      </RestaurantProvider>
    </ErrorBoundary>
  );
}
