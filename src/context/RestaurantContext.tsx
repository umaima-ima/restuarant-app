import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import {
  auth,
  BOOTSTRAP_ADMIN_EMAIL,
  db,
  handleFirestoreError,
  OperationType,
  signInWithGoogle,
  signOutUser,
} from '../lib/firebase';
import {
  DEFAULT_BRANCHES,
  DEFAULT_CATEGORIES,
  DEFAULT_MENU_ITEMS,
  DEFAULT_PROMOTIONS,
  DEFAULT_SETTINGS,
  initializeCatalogInFirestore,
} from '../data/initialCatalog';
import type {
  AppNotification,
  Branch,
  CartItem,
  DiningTable,
  Expense,
  InventoryItem,
  MenuCategory,
  MenuItem,
  MenuModifier,
  Order,
  OrderType,
  PaymentRecord,
  Promotion,
  PurchaseOrder,
  RestaurantSettings,
  StaffMember,
  StaffRole,
  Supplier,
  UserPrivateInfo,
  UserProfile,
} from '../types/domain';

export type WorkspaceMode = 'storefront' | 'orders' | 'pos' | 'kds' | 'admin';

export interface ToastItem {
  id: string;
  title: string;
  message?: string;
  tone: 'success' | 'error' | 'info';
}

interface RestaurantContextValue {
  authReady: boolean;
  user: User | null;
  userProfile: UserProfile | null;
  userPrivate: UserPrivateInfo | null;
  staffMember: StaffMember | null;
  effectiveRole: StaffRole | 'customer';
  isAdmin: boolean;
  isManagerOrAdmin: boolean;
  isStaff: boolean;
  wsConnected: boolean;
  workspace: WorkspaceMode;
  setWorkspace: (mode: WorkspaceMode) => void;

  // Catalog (live Firestore or read-only preview before admin initialization)
  isCatalogSeeded: boolean;
  catalogLoading: boolean;
  seedingCatalog: boolean;
  initializeLiveCatalog: () => Promise<void>;
  settings: RestaurantSettings;
  branches: Branch[];
  selectedBranchId: string;
  setSelectedBranchId: (id: string) => void;
  categories: MenuCategory[];
  menuItems: MenuItem[];
  promotions: Promotion[];

  // Operational data
  myOrders: Order[];
  allOrders: Order[];
  tables: DiningTable[];
  payments: PaymentRecord[];
  inventory: InventoryItem[];
  suppliers: Supplier[];
  purchaseOrders: PurchaseOrder[];
  expenses: Expense[];
  staffList: StaffMember[];
  customers: UserProfile[];
  notifications: AppNotification[];

  // Cart & Order Type
  cart: CartItem[];
  orderType: OrderType;
  setOrderType: (t: OrderType) => void;
  addToCart: (item: MenuItem, modifiers: MenuModifier[], quantity?: number, notes?: string) => void;
  updateCartQty: (cartKey: string, delta: number) => void;
  removeFromCart: (cartKey: string) => void;
  clearCart: () => void;
  cartOpen: boolean;
  setCartOpen: (open: boolean) => void;

  // Auth & Feedback
  loginWithGoogle: () => Promise<void>;
  logout: () => Promise<void>;
  toasts: ToastItem[];
  pushToast: (title: string, message?: string, tone?: 'success' | 'error' | 'info') => void;
  dismissToast: (id: string) => void;
}

const RestaurantContext = createContext<RestaurantContextValue | null>(null);

export function RestaurantProvider({ children }: { children: ReactNode }) {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [userPrivate, setUserPrivate] = useState<UserPrivateInfo | null>(null);
  const [staffMember, setStaffMember] = useState<StaffMember | null>(null);
  const [hasAdminGrantDoc, setHasAdminGrantDoc] = useState(false);
  const [workspace, setWorkspace] = useState<WorkspaceMode>('storefront');
  const [wsConnected, setWsConnected] = useState(false);

  // Public catalog states
  const [liveSettings, setLiveSettings] = useState<RestaurantSettings | null>(null);
  const [liveBranches, setLiveBranches] = useState<Branch[]>([]);
  const [liveCategories, setLiveCategories] = useState<MenuCategory[]>([]);
  const [liveMenuItems, setLiveMenuItems] = useState<MenuItem[]>([]);
  const [livePromotions, setLivePromotions] = useState<Promotion[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [seedingCatalog, setSeedingCatalog] = useState(false);
  const [selectedBranchId, setSelectedBranchId] = useState('branch-downtown');

  // Operational states
  const [myOrders, setMyOrders] = useState<Order[]>([]);
  const [allOrders, setAllOrders] = useState<Order[]>([]);
  const [tables, setTables] = useState<DiningTable[]>([]);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [inventory, setInventory] = useState<InventoryItem[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [purchaseOrders, setPurchaseOrders] = useState<PurchaseOrder[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [staffList, setStaffList] = useState<StaffMember[]>([]);
  const [customers, setCustomers] = useState<UserProfile[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);

  // Cart & Toasts
  const [cart, setCart] = useState<CartItem[]>([]);
  const [orderType, setOrderType] = useState<OrderType>('delivery');
  const [cartOpen, setCartOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const wsRef = useRef<WebSocket | null>(null);

  const pushToast = useCallback(
    (title: string, message?: string, tone: 'success' | 'error' | 'info' = 'info') => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev.slice(-3), { id, title, message, tone }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4200);
    },
    [],
  );

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  // =========================================================================
  // 1. Auth State & Profile Hydration
  // =========================================================================
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);

      if (!nextUser) {
        setUserProfile(null);
        setUserPrivate(null);
        setStaffMember(null);
        setHasAdminGrantDoc(false);
        return;
      }

      if (!nextUser.emailVerified) return;

      try {
        // Hydrate or initialize customer public-safe profile
        const profileRef = doc(db, 'users', nextUser.uid);
        const profileSnap = await getDoc(profileRef);
        if (!profileSnap.exists()) {
          await setDoc(profileRef, {
            uid: nextUser.uid,
            displayName: nextUser.displayName || 'Guest Diner',
            loyaltyPoints: 0,
            defaultBranchId: 'branch-downtown',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        // Hydrate or initialize isolated private PII info
        const privateRef = doc(db, 'users', nextUser.uid, 'private', 'info');
        const privateSnap = await getDoc(privateRef);
        if (!privateSnap.exists()) {
          await setDoc(privateRef, {
            email: nextUser.email || '',
            updatedAt: serverTimestamp(),
          });
        }
      } catch (err) {
        console.warn('Profile hydration warning:', err);
      }
    });

    return unsub;
  }, []);

  // Listen to signed-in user's profile, private PII, staff grant, admin grant
  useEffect(() => {
    if (!authReady || !user?.uid) return;
    const uid = user.uid;

    const unsubProfile = onSnapshot(
      doc(db, 'users', uid),
      (snap) => {
        if (snap.exists()) setUserProfile(snap.data() as UserProfile);
      },
      (err) => handleFirestoreError(err, OperationType.GET, `users/${uid}`),
    );

    const unsubPrivate = onSnapshot(
      doc(db, 'users', uid, 'private', 'info'),
      (snap) => {
        if (snap.exists()) setUserPrivate(snap.data() as UserPrivateInfo);
      },
      (err) => handleFirestoreError(err, OperationType.GET, `users/${uid}/private/info`),
    );

    const unsubStaff = onSnapshot(
      doc(db, 'staff', uid),
      (snap) => {
        if (snap.exists()) {
          setStaffMember({ id: snap.id, ...(snap.data() as Omit<StaffMember, 'id'>) });
        } else {
          setStaffMember(null);
        }
      },
      () => {
        setStaffMember(null);
      },
    );

    const unsubAdmin = onSnapshot(
      doc(db, 'admins', uid),
      (snap) => setHasAdminGrantDoc(snap.exists()),
      () => setHasAdminGrantDoc(false),
    );

    return () => {
      unsubProfile();
      unsubPrivate();
      unsubStaff();
      unsubAdmin();
    };
  }, [authReady, user?.uid]);

  const isBootstrapAdmin =
    Boolean(user?.emailVerified) && user?.email === BOOTSTRAP_ADMIN_EMAIL;

  const isAdmin =
    isBootstrapAdmin ||
    hasAdminGrantDoc ||
    (Boolean(staffMember?.isActive) && staffMember?.role === 'admin');

  const isManagerOrAdmin =
    isAdmin || (Boolean(staffMember?.isActive) && staffMember?.role === 'manager');

  const isStaff = isAdmin || Boolean(staffMember?.isActive);

  const effectiveRole: StaffRole | 'customer' = isAdmin
    ? 'admin'
    : staffMember?.isActive
      ? staffMember.role
      : 'customer';

  // =========================================================================
  // 2. Public Storefront Catalog Listeners (Bounded Queries)
  // =========================================================================
  useEffect(() => {
    const unsubSettings = onSnapshot(
      query(collection(db, 'restaurantSettings'), limit(5)),
      (snap) => {
        if (!snap.empty) {
          const d = snap.docs[0];
          setLiveSettings({ id: d.id, ...(d.data() as RestaurantSettings) });
        } else {
          setLiveSettings(null);
        }
        setCatalogLoading(false);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'restaurantSettings'),
    );

    const unsubBranches = onSnapshot(
      query(collection(db, 'branches'), limit(20)),
      (snap) => {
        setLiveBranches(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Branch, 'id'>) })),
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'branches'),
    );

    const unsubCategories = onSnapshot(
      query(collection(db, 'menuCategories'), orderBy('sortOrder', 'asc'), limit(40)),
      (snap) => {
        setLiveCategories(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<MenuCategory, 'id'>) })),
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'menuCategories'),
    );

    const unsubItems = onSnapshot(
      query(collection(db, 'menuItems'), limit(120)),
      (snap) => {
        setLiveMenuItems(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<MenuItem, 'id'>) })),
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'menuItems'),
    );

    const unsubPromos = onSnapshot(
      query(collection(db, 'promotions'), limit(40)),
      (snap) => {
        setLivePromotions(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Promotion, 'id'>) })),
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'promotions'),
    );

    return () => {
      unsubSettings();
      unsubBranches();
      unsubCategories();
      unsubItems();
      unsubPromos();
    };
  }, []);

  const isCatalogSeeded = Boolean(liveSettings) && liveMenuItems.length > 0;
  const settings = liveSettings ?? DEFAULT_SETTINGS;
  const branches = liveBranches.length > 0 ? liveBranches : DEFAULT_BRANCHES;
  const categories = liveCategories.length > 0 ? liveCategories : DEFAULT_CATEGORIES;
  const menuItems = liveMenuItems.length > 0 ? liveMenuItems : DEFAULT_MENU_ITEMS;
  const promotions = livePromotions.length > 0 ? livePromotions : DEFAULT_PROMOTIONS;

  const initializeLiveCatalog = useCallback(async () => {
    setSeedingCatalog(true);
    try {
      await initializeCatalogInFirestore();
      pushToast('Database initialized', 'Live menu, branches, tables, and inventory saved to Firestore.', 'success');
    } catch (err) {
      pushToast(
        'Initialization failed',
        err instanceof Error ? err.message : 'Unable to write catalog',
        'error',
      );
    } finally {
      setSeedingCatalog(false);
    }
  }, [pushToast]);

  // =========================================================================
  // 3. Customer Orders Listener (Strictly scoped by customerId)
  // =========================================================================
  useEffect(() => {
    if (!authReady || !user?.uid) {
      setMyOrders([]);
      return;
    }
    const q = query(
      collection(db, 'orders'),
      where('customerId', '==', user.uid),
      orderBy('createdAt', 'desc'),
      limit(40),
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        setMyOrders(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Order, 'id'>) })));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'orders'),
    );
    return unsub;
  }, [authReady, user?.uid]);

  // =========================================================================
  // 4. Staff / Operations Listeners (Strictly gated on isStaff)
  // =========================================================================
  useEffect(() => {
    if (!authReady || !user?.uid || !isStaff) {
      setAllOrders([]);
      setTables([]);
      setPayments([]);
      setInventory([]);
      setSuppliers([]);
      setPurchaseOrders([]);
      setExpenses([]);
      setStaffList([]);
      setCustomers([]);
      setNotifications([]);
      return;
    }

    const unsubs: Array<() => void> = [];

    unsubs.push(
      onSnapshot(
        query(collection(db, 'orders'), orderBy('createdAt', 'desc'), limit(80)),
        (snap) => setAllOrders(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Order, 'id'>) }))),
        (err) => handleFirestoreError(err, OperationType.LIST, 'orders'),
      ),
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'tables'), limit(60)),
        (snap) => setTables(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<DiningTable, 'id'>) }))),
        (err) => handleFirestoreError(err, OperationType.LIST, 'tables'),
      ),
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'payments'), orderBy('createdAt', 'desc'), limit(80)),
        (snap) => setPayments(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PaymentRecord, 'id'>) }))),
        (err) => handleFirestoreError(err, OperationType.LIST, 'payments'),
      ),
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'inventoryItems'), limit(100)),
        (snap) => setInventory(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<InventoryItem, 'id'>) }))),
        (err) => handleFirestoreError(err, OperationType.LIST, 'inventoryItems'),
      ),
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'suppliers'), limit(50)),
        (snap) => setSuppliers(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Supplier, 'id'>) }))),
        (err) => handleFirestoreError(err, OperationType.LIST, 'suppliers'),
      ),
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'purchaseOrders'), orderBy('createdAt', 'desc'), limit(50)),
        (snap) => setPurchaseOrders(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PurchaseOrder, 'id'>) }))),
        (err) => handleFirestoreError(err, OperationType.LIST, 'purchaseOrders'),
      ),
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'users'), limit(100)),
        (snap) => setCustomers(snap.docs.map((d) => d.data() as UserProfile)),
        (err) => handleFirestoreError(err, OperationType.LIST, 'users'),
      ),
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'notifications'), orderBy('createdAt', 'desc'), limit(40)),
        (snap) => setNotifications(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AppNotification, 'id'>) }))),
        (err) => handleFirestoreError(err, OperationType.LIST, 'notifications'),
      ),
    );

    if (isManagerOrAdmin) {
      unsubs.push(
        onSnapshot(
          query(collection(db, 'expenses'), orderBy('createdAt', 'desc'), limit(80)),
          (snap) => setExpenses(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Expense, 'id'>) }))),
          (err) => handleFirestoreError(err, OperationType.LIST, 'expenses'),
        ),
      );

      unsubs.push(
        onSnapshot(
          query(collection(db, 'staff'), limit(60)),
          (snap) => setStaffList(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<StaffMember, 'id'>) }))),
          (err) => handleFirestoreError(err, OperationType.LIST, 'staff'),
        ),
      );
    }

    return () => {
      unsubs.forEach((fn) => fn());
    };
  }, [authReady, user?.uid, isStaff, isManagerOrAdmin]);

  // =========================================================================
  // 5. Real-Time WebSocket Client (KDS / POS / Customer Live Sync)
  // =========================================================================
  useEffect(() => {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}/ws`;
    let reconnectTimer: number | undefined;
    let disposed = false;

    const connect = () => {
      if (disposed) return;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        setWsConnected(true);
        const rooms = ['global'];
        if (user?.uid) rooms.push(`customer:${user.uid}`);
        if (isStaff) rooms.push('kds', 'pos', 'admin');
        ws.send(JSON.stringify({ type: 'subscribe', rooms }));
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data) as {
            type?: string;
            payload?: { orderNumber?: string; status?: string; message?: string };
          };
          if (msg.type === 'order:created' && isStaff && msg.payload?.orderNumber) {
            pushToast(
              `New Ticket ${msg.payload.orderNumber}`,
              msg.payload.message || 'Dispatched to Kitchen Display.',
              'info',
            );
          } else if (msg.type === 'order:updated' && msg.payload?.orderNumber) {
            pushToast(
              `Order ${msg.payload.orderNumber}`,
              `Status updated to ${msg.payload.status ?? 'updated'}.`,
              'info',
            );
          }
        } catch {
          // Ignore invalid WS messages
        }
      };

      ws.onclose = () => {
        setWsConnected(false);
        if (!disposed) {
          reconnectTimer = window.setTimeout(connect, 4000);
        }
      };
    };

    connect();
    return () => {
      disposed = true;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      wsRef.current?.close();
    };
  }, [user?.uid, isStaff, pushToast]);

  // =========================================================================
  // 6. Cart Actions
  // =========================================================================
  const addToCart = useCallback(
    (item: MenuItem, selectedModifiers: MenuModifier[], quantity = 1, notes = '') => {
      const modKey = selectedModifiers
        .map((m) => m.id)
        .sort()
        .join(',');
      const cartKey = `${item.id}::${modKey}::${notes.trim()}`;

      setCart((prev) => {
        const existing = prev.find((c) => c.cartKey === cartKey);
        if (existing) {
          return prev.map((c) =>
            c.cartKey === cartKey ? { ...c, quantity: c.quantity + quantity } : c,
          );
        }
        return [
          ...prev,
          { cartKey, menuItem: item, quantity, selectedModifiers, notes: notes.trim() },
        ];
      });
      pushToast('Added to bag', `${quantity} × ${item.name}`, 'success');
    },
    [pushToast],
  );

  const updateCartQty = useCallback((cartKey: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((c) => (c.cartKey === cartKey ? { ...c, quantity: c.quantity + delta } : c))
        .filter((c) => c.quantity > 0),
    );
  }, []);

  const removeFromCart = useCallback((cartKey: string) => {
    setCart((prev) => prev.filter((c) => c.cartKey !== cartKey));
  }, []);

  const clearCart = useCallback(() => {
    setCart([]);
  }, []);

  const loginWithGoogle = useCallback(async () => {
    try {
      await signInWithGoogle();
      pushToast('Signed in', 'Welcome to Atelier Brasserie.', 'success');
    } catch (err) {
      pushToast(
        'Sign-in cancelled',
        err instanceof Error ? err.message : 'Unable to complete sign-in.',
        'error',
      );
    }
  }, [pushToast]);

  const logout = useCallback(async () => {
    await signOutUser();
    setWorkspace('storefront');
    pushToast('Signed out', 'Your session has been closed.', 'info');
  }, [pushToast]);

  const value = useMemo<RestaurantContextValue>(
    () => ({
      authReady,
      user,
      userProfile,
      userPrivate,
      staffMember,
      effectiveRole,
      isAdmin,
      isManagerOrAdmin,
      isStaff,
      wsConnected,
      workspace,
      setWorkspace,
      isCatalogSeeded,
      catalogLoading,
      seedingCatalog,
      initializeLiveCatalog,
      settings,
      branches,
      selectedBranchId,
      setSelectedBranchId,
      categories,
      menuItems,
      promotions,
      myOrders,
      allOrders,
      tables,
      payments,
      inventory,
      suppliers,
      purchaseOrders,
      expenses,
      staffList,
      customers,
      notifications,
      cart,
      orderType,
      setOrderType,
      addToCart,
      updateCartQty,
      removeFromCart,
      clearCart,
      cartOpen,
      setCartOpen,
      loginWithGoogle,
      logout,
      toasts,
      pushToast,
      dismissToast,
    }),
    [
      authReady,
      user,
      userProfile,
      userPrivate,
      staffMember,
      effectiveRole,
      isAdmin,
      isManagerOrAdmin,
      isStaff,
      wsConnected,
      workspace,
      isCatalogSeeded,
      catalogLoading,
      seedingCatalog,
      initializeLiveCatalog,
      settings,
      branches,
      selectedBranchId,
      categories,
      menuItems,
      promotions,
      myOrders,
      allOrders,
      tables,
      payments,
      inventory,
      suppliers,
      purchaseOrders,
      expenses,
      staffList,
      customers,
      notifications,
      cart,
      orderType,
      addToCart,
      updateCartQty,
      removeFromCart,
      clearCart,
      cartOpen,
      loginWithGoogle,
      logout,
      toasts,
      pushToast,
      dismissToast,
    ],
  );

  return (
    <RestaurantContext.Provider value={value}>
      {children}
    </RestaurantContext.Provider>
  );
}

export function useRestaurant(): RestaurantContextValue {
  const ctx = useContext(RestaurantContext);
  if (!ctx) throw new Error('useRestaurant must be used inside RestaurantProvider');
  return ctx;
}
