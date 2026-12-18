export type StaffRole = 'admin' | 'manager' | 'cashier' | 'kitchen' | 'driver' | 'server';
export type KitchenStation = 'grill' | 'pasta' | 'cold' | 'pastry' | 'bar';
export type OrderType = 'dine_in' | 'takeaway' | 'delivery';
export type OrderChannel = 'web' | 'pos';
export type OrderStatus =
  | 'pending'
  | 'confirmed'
  | 'preparing'
  | 'ready'
  | 'out_for_delivery'
  | 'completed'
  | 'cancelled'
  | 'refunded';
export type PaymentStatus = 'unpaid' | 'paid' | 'partially_refunded' | 'refunded';
export type PaymentMethod = 'card' | 'cash' | 'wallet';
export type TableStatus = 'available' | 'occupied' | 'reserved' | 'cleaning';
export type TableZone = 'Main Dining' | 'Patio' | 'Chef Counter' | 'Private Room';
export type ExpenseCategory = 'ingredients' | 'payroll' | 'utilities' | 'rent' | 'equipment' | 'marketing' | 'other';

export interface RestaurantSettings {
  id?: string;
  brandName: string;
  tagline?: string;
  currencyCode: string;
  taxRatePercent: number;
  serviceChargePercent: number;
  deliveryFeeCents: number;
  freeDeliveryThresholdCents: number;
  openingHours: string;
  supportPhone?: string;
  supportEmail?: string;
  acceptOnlineOrders: boolean;
  acceptDineIn: boolean;
  acceptDelivery: boolean;
  receiptFooter?: string;
  updatedAt?: unknown;
}

export interface Branch {
  id: string;
  name: string;
  code: string;
  address: string;
  phone?: string;
  hours?: string;
  seatingCapacity: number;
  isActive: boolean;
  updatedAt?: unknown;
}

export interface MenuCategory {
  id: string;
  name: string;
  description?: string;
  sortOrder: number;
  isActive: boolean;
  updatedAt?: unknown;
}

export interface MenuModifier {
  id: string;
  name: string;
  priceDeltaCents: number;
}

export interface MenuItem {
  id: string;
  name: string;
  categoryId: string;
  description: string;
  priceCents: number;
  costCents: number;
  imageUrl?: string;
  prepTimeMinutes: number;
  station: KitchenStation;
  dietaryTags?: string[];
  modifiers?: MenuModifier[];
  isAvailable: boolean;
  isFeatured: boolean;
  updatedAt?: unknown;
}

export interface Promotion {
  id: string;
  code: string;
  title: string;
  discountType: 'percent' | 'fixed';
  discountValue: number;
  minOrderCents: number;
  maxDiscountCents: number;
  isActive: boolean;
  usageCount: number;
  updatedAt?: unknown;
}

export interface DiningTable {
  id: string;
  branchId: string;
  tableNumber: string;
  zone: TableZone;
  seats: number;
  status: TableStatus;
  currentOrderId?: string;
  reservedFor?: string;
  updatedAt?: unknown;
}

export interface UserProfile {
  uid: string;
  displayName: string;
  loyaltyPoints: number;
  defaultBranchId?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface UserPrivateInfo {
  email: string;
  phone?: string;
  deliveryAddress?: string;
  deliveryNotes?: string;
  updatedAt?: unknown;
}

export interface StaffMember {
  id: string;
  uid: string;
  email: string;
  displayName: string;
  role: StaffRole;
  branchId: string;
  hourlyRateCents: number;
  isActive: boolean;
  permissions: string[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface OrderLineItem {
  menuItemId: string;
  name: string;
  station: KitchenStation;
  quantity: number;
  unitPriceCents: number;
  modifierNames: string[];
  modifierTotalCents: number;
  lineTotalCents: number;
  notes?: string;
}

export interface Order {
  id: string;
  orderNumber: string;
  branchId: string;
  orderType: OrderType;
  channel: OrderChannel;
  customerId: string;
  createdByUid: string;
  customerName: string;
  customerPhone?: string;
  deliveryAddress?: string;
  tableId?: string;
  tableLabel?: string;
  items: OrderLineItem[];
  subtotalCents: number;
  discountCents: number;
  promoCode?: string;
  taxCents: number;
  serviceFeeCents: number;
  deliveryFeeCents: number;
  tipCents: number;
  totalCents: number;
  serverQuoteSignature: string;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  paymentMethod: PaymentMethod;
  kitchenNotes?: string;
  assignedDriverId?: string;
  assignedDriverName?: string;
  estimatedReadyMinutes: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PaymentRecord {
  id: string;
  orderId: string;
  orderNumber: string;
  customerId: string;
  branchId: string;
  amountCents: number;
  refundedAmountCents: number;
  tipCents: number;
  method: PaymentMethod;
  status: 'succeeded' | 'partially_refunded' | 'refunded';
  transactionRef: string;
  processedByUid: string;
  refundReason?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface InventoryItem {
  id: string;
  sku: string;
  name: string;
  category: string;
  unit: string;
  currentStock: number;
  reorderPoint: number;
  parLevel: number;
  unitCostCents: number;
  supplierId?: string;
  branchId: string;
  updatedAt?: unknown;
}

export interface Supplier {
  id: string;
  name: string;
  contactName: string;
  email: string;
  phone?: string;
  category: string;
  leadTimeDays: number;
  paymentTerms?: string;
  isActive: boolean;
  updatedAt?: unknown;
}

export interface PurchaseOrderLine {
  inventoryItemId: string;
  sku: string;
  name: string;
  quantity: number;
  unitCostCents: number;
}

export interface PurchaseOrder {
  id: string;
  poNumber: string;
  supplierId: string;
  supplierName: string;
  branchId: string;
  items: PurchaseOrderLine[];
  totalCostCents: number;
  status: 'draft' | 'ordered' | 'received' | 'cancelled';
  expectedDate?: string;
  createdByUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Expense {
  id: string;
  title: string;
  category: ExpenseCategory;
  branchId: string;
  amountCents: number;
  incurredDate: string;
  vendor?: string;
  notes?: string;
  recordedByUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AppNotification {
  id: string;
  recipientUid: string;
  recipientRole: 'all_staff' | 'kitchen' | 'cashier' | 'driver' | 'manager' | 'customer';
  title: string;
  message: string;
  severity: 'info' | 'warning' | 'urgent';
  orderId?: string;
  isRead: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CartItem {
  cartKey: string;
  menuItem: MenuItem;
  quantity: number;
  selectedModifiers: MenuModifier[];
  notes: string;
}

export interface ServerQuoteResponse {
  orderNumber: string;
  branchId: string;
  orderType: OrderType;
  items: OrderLineItem[];
  subtotalCents: number;
  discountCents: number;
  promoCode?: string;
  promoId?: string;
  promoTitle?: string;
  taxCents: number;
  serviceFeeCents: number;
  deliveryFeeCents: number;
  tipCents: number;
  totalCents: number;
  estimatedReadyMinutes: number;
  serverQuoteSignature: string;
  currencyCode: string;
}
