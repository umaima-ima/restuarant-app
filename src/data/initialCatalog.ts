import { doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { invalidateServerCatalog } from '../lib/api';
import type {
  Branch,
  DiningTable,
  InventoryItem,
  MenuCategory,
  MenuItem,
  Promotion,
  RestaurantSettings,
  Supplier,
} from '../types/domain';

export const HERO_IMAGE_URL = '/src/assets/images/hero_dining_table_1797609009552.jpg';

export const DEFAULT_SETTINGS: RestaurantSettings = {
  id: 'default',
  brandName: 'Atelier Brasserie',
  tagline: 'Wood-fired seasonal fare, handmade pasta, and natural cellar pours.',
  currencyCode: 'USD',
  taxRatePercent: 8.5,
  serviceChargePercent: 5,
  deliveryFeeCents: 650,
  freeDeliveryThresholdCents: 7500,
  openingHours: 'Daily · 11:30 AM – 10:30 PM',
  supportPhone: '+1 (415) 890-4420',
  supportEmail: 'concierge@atelierbrasserie.com',
  acceptOnlineOrders: true,
  acceptDineIn: true,
  acceptDelivery: true,
  receiptFooter: 'Thank you for dining with Atelier Brasserie. Gratuity is shared across our culinary team.',
};

export const DEFAULT_BRANCHES: Branch[] = [
  {
    id: 'branch-downtown',
    name: 'Downtown Flagship',
    code: 'DTN-01',
    address: '418 Market Promenade, Financial District',
    phone: '+1 (415) 890-4420',
    hours: '11:30 AM – 10:30 PM',
    seatingCapacity: 76,
    isActive: true,
  },
  {
    id: 'branch-waterfront',
    name: 'Waterfront Pavilion',
    code: 'WFP-02',
    address: '82 Embarcadero Pier South, Bayfront',
    phone: '+1 (415) 890-4488',
    hours: '12:00 PM – 11:00 PM',
    seatingCapacity: 54,
    isActive: true,
  },
];

export const DEFAULT_CATEGORIES: MenuCategory[] = [
  { id: 'cat-starters', name: 'Starters & Raw Bar', description: 'Seasonal small plates and wood-oven sourdough.', sortOrder: 1, isActive: true },
  { id: 'cat-grill', name: 'Wood-Fired Grill', description: 'Dry-aged cuts and hearth-roasted fish.', sortOrder: 2, isActive: true },
  { id: 'cat-pasta', name: 'Handmade Pasta', description: 'Rolled daily with heritage semolina and mountain butter.', sortOrder: 3, isActive: true },
  { id: 'cat-pastry', name: 'Pastry & Desserts', description: 'Warm tarts, custards, and espresso pairings.', sortOrder: 4, isActive: true },
  { id: 'cat-bar', name: 'Cellar & Botanicals', description: 'Zero-proof botanical infusions and single-origin espresso.', sortOrder: 5, isActive: true },
];

export const DEFAULT_MENU_ITEMS: MenuItem[] = [
  {
    id: 'item-ribeye',
    name: 'Dry-Aged Prime Ribeye',
    categoryId: 'cat-grill',
    description: '45-day dry-aged 14oz ribeye seared over white oak with herb marrow butter and charred broccolini.',
    priceCents: 5800,
    costCents: 2150,
    imageUrl: '/src/assets/images/dish_woodfired_ribeye_1797609009147.jpg',
    prepTimeMinutes: 22,
    station: 'grill',
    dietaryTags: ['Gluten-Free'],
    modifiers: [
      { id: 'mod-med-rare', name: 'Medium Rare', priceDeltaCents: 0 },
      { id: 'mod-med', name: 'Medium', priceDeltaCents: 0 },
      { id: 'mod-truffle-jus', name: 'Black Truffle Jus', priceDeltaCents: 600 },
    ],
    isAvailable: true,
    isFeatured: true,
  },
  {
    id: 'item-tagliatelle',
    name: 'Black Truffle Tagliatelle',
    categoryId: 'cat-pasta',
    description: 'Hand-cut egg yolk ribbons tossed in cultured Alpine butter, aged Parmigiano-Reggiano, and shaved Périgord truffle.',
    priceCents: 3400,
    costCents: 1080,
    imageUrl: '/src/assets/images/dish_truffle_tagliatelle_1797609010093.jpg',
    prepTimeMinutes: 14,
    station: 'pasta',
    dietaryTags: ['Vegetarian'],
    modifiers: [
      { id: 'mod-extra-truffle', name: 'Extra Shaved Truffle (4g)', priceDeltaCents: 1200 },
      { id: 'mod-gf-pasta', name: 'Gluten-Free Corn Pasta', priceDeltaCents: 300 },
    ],
    isAvailable: true,
    isFeatured: true,
  },
  {
    id: 'item-salmon',
    name: 'Crispy-Skin King Salmon',
    categoryId: 'cat-grill',
    description: 'Wild Pacific king salmon over saffron-fennel velouté with hearth-charred asparagus and Meyer lemon oil.',
    priceCents: 3800,
    costCents: 1320,
    imageUrl: '/src/assets/images/dish_roasted_salmon_1797609009561.jpg',
    prepTimeMinutes: 16,
    station: 'grill',
    dietaryTags: ['Gluten-Free', 'Pescatarian'],
    modifiers: [
      { id: 'mod-side-potatoes', name: 'Confit Fingerling Potatoes', priceDeltaCents: 700 },
    ],
    isAvailable: true,
    isFeatured: true,
  },
  {
    id: 'item-burrata',
    name: 'Roasted Artichoke & Burrata',
    categoryId: 'cat-starters',
    description: 'Creamy Pugliese burrata with wood-roasted baby artichokes, basil herb oil, and blistered country sourdough.',
    priceCents: 2200,
    costCents: 640,
    imageUrl: '/src/assets/images/dish_artichoke_burrata_1797609009961.jpg',
    prepTimeMinutes: 9,
    station: 'cold',
    dietaryTags: ['Vegetarian'],
    modifiers: [
      { id: 'mod-prosciutto', name: 'Add 24-Month Prosciutto', priceDeltaCents: 750 },
    ],
    isAvailable: true,
    isFeatured: true,
  },
  {
    id: 'item-sourdough',
    name: 'Hearth Sourdough & Cultured Butter',
    categoryId: 'cat-starters',
    description: '36-hour fermented country loaf served warm with sea salt flakes and whipped smoked sea-salt butter.',
    priceCents: 1100,
    costCents: 210,
    prepTimeMinutes: 6,
    station: 'cold',
    dietaryTags: ['Vegetarian'],
    modifiers: [
      { id: 'mod-anchovy', name: 'Cantabrian Anchovy Butter', priceDeltaCents: 450 },
    ],
    isAvailable: true,
    isFeatured: false,
  },
  {
    id: 'item-tart',
    name: 'Valrhona Dark Chocolate Tart',
    categoryId: 'cat-pastry',
    description: '70% Guanaja dark ganache, buckwheat sablé crust, espresso crème fraîche, and Maldon sea salt.',
    priceCents: 1500,
    costCents: 380,
    prepTimeMinutes: 7,
    station: 'pastry',
    dietaryTags: ['Vegetarian'],
    modifiers: [
      { id: 'mod-vanilla-gelato', name: 'Tahitian Vanilla Gelato Scoop', priceDeltaCents: 400 },
    ],
    isAvailable: true,
    isFeatured: false,
  },
  {
    id: 'item-yuzu-spritz',
    name: 'Yuzu & Rosemary Botanical Spritz',
    categoryId: 'cat-bar',
    description: 'Cold-pressed Japanese yuzu juice, charred rosemary syrup, gentian tonic, and crushed ice.',
    priceCents: 1200,
    costCents: 220,
    prepTimeMinutes: 4,
    station: 'bar',
    dietaryTags: ['Vegan', 'Zero-Proof'],
    modifiers: [],
    isAvailable: true,
    isFeatured: false,
  },
  {
    id: 'item-espresso-tonic',
    name: 'Single-Origin Espresso & Bergamot',
    categoryId: 'cat-bar',
    description: 'Double ristretto pulled over chilled bergamot botanical water with expressed orange peel.',
    priceCents: 900,
    costCents: 160,
    prepTimeMinutes: 4,
    station: 'bar',
    dietaryTags: ['Vegan', 'Zero-Proof'],
    modifiers: [
      { id: 'mod-oat-milk', name: 'Steamed Oat Cortado Style', priceDeltaCents: 100 },
    ],
    isAvailable: true,
    isFeatured: false,
  },
];

export const DEFAULT_PROMOTIONS: Promotion[] = [
  {
    id: 'promo-atelier15',
    code: 'ATELIER15',
    title: '15% Off Seasonal Table Orders',
    discountType: 'percent',
    discountValue: 15,
    minOrderCents: 4000,
    maxDiscountCents: 2500,
    isActive: true,
    usageCount: 0,
  },
  {
    id: 'promo-welcome10',
    code: 'WELCOME10',
    title: '$10 Off First Online Order',
    discountType: 'fixed',
    discountValue: 1000,
    minOrderCents: 3500,
    maxDiscountCents: 1000,
    isActive: true,
    usageCount: 0,
  },
];

export const DEFAULT_TABLES: DiningTable[] = [
  { id: 'tbl-dtn-1', branchId: 'branch-downtown', tableNumber: 'T1', zone: 'Main Dining', seats: 2, status: 'available' },
  { id: 'tbl-dtn-2', branchId: 'branch-downtown', tableNumber: 'T2', zone: 'Main Dining', seats: 4, status: 'available' },
  { id: 'tbl-dtn-3', branchId: 'branch-downtown', tableNumber: 'T3', zone: 'Main Dining', seats: 4, status: 'reserved', reservedFor: '7:30 PM · Mercer Party' },
  { id: 'tbl-dtn-4', branchId: 'branch-downtown', tableNumber: 'T4', zone: 'Chef Counter', seats: 2, status: 'available' },
  { id: 'tbl-dtn-5', branchId: 'branch-downtown', tableNumber: 'P1', zone: 'Patio', seats: 4, status: 'available' },
  { id: 'tbl-dtn-6', branchId: 'branch-downtown', tableNumber: 'PR1', zone: 'Private Room', seats: 10, status: 'available' },
  { id: 'tbl-wfp-1', branchId: 'branch-waterfront', tableNumber: 'W1', zone: 'Main Dining', seats: 4, status: 'available' },
  { id: 'tbl-wfp-2', branchId: 'branch-waterfront', tableNumber: 'W2', zone: 'Patio', seats: 6, status: 'available' },
];

export const DEFAULT_SUPPLIERS: Supplier[] = [
  {
    id: 'sup-heritage-meats',
    name: 'Sonoma Heritage Ranch',
    contactName: 'Claire Vance',
    email: 'orders@sonomaheritage.example',
    phone: '+1 (707) 555-0142',
    category: 'Dry-Aged Beef & Poultry',
    leadTimeDays: 2,
    paymentTerms: 'Net 15',
    isActive: true,
  },
  {
    id: 'sup-pacific-catch',
    name: 'Half Moon Bay Provisions',
    contactName: 'Marco Bellini',
    email: 'dock@hmbprovisions.example',
    phone: '+1 (650) 555-0188',
    category: 'Wild Seafood & Shellfish',
    leadTimeDays: 1,
    paymentTerms: 'Net 7',
    isActive: true,
  },
  {
    id: 'sup-marin-dairy',
    name: 'Point Reyes Creamery & Flour',
    contactName: 'Elena Ortiz',
    email: 'supply@ptreyesmill.example',
    phone: '+1 (415) 555-0194',
    category: 'Artisan Dairy & Grains',
    leadTimeDays: 2,
    paymentTerms: 'Net 30',
    isActive: true,
  },
];

export const DEFAULT_INVENTORY: InventoryItem[] = [
  { id: 'inv-ribeye', sku: 'BEEF-RIB-45', name: '45-Day Dry-Aged Ribeye', category: 'Proteins', unit: 'portions', currentStock: 28, reorderPoint: 12, parLevel: 45, unitCostCents: 1950, supplierId: 'sup-heritage-meats', branchId: 'branch-downtown' },
  { id: 'inv-salmon', sku: 'FISH-KNG-01', name: 'Wild King Salmon Fillet', category: 'Seafood', unit: 'portions', currentStock: 22, reorderPoint: 10, parLevel: 35, unitCostCents: 1180, supplierId: 'sup-pacific-catch', branchId: 'branch-downtown' },
  { id: 'inv-truffle', sku: 'PROD-TRF-02', name: 'Fresh Black Périgord Truffle', category: 'Specialty', unit: 'grams', currentStock: 180, reorderPoint: 80, parLevel: 300, unitCostCents: 240, supplierId: 'sup-marin-dairy', branchId: 'branch-downtown' },
  { id: 'inv-burrata', sku: 'DARY-BUR-04', name: 'Pugliese Burrata Balls', category: 'Dairy', unit: 'units', currentStock: 14, reorderPoint: 15, parLevel: 40, unitCostCents: 480, supplierId: 'sup-marin-dairy', branchId: 'branch-downtown' },
  { id: 'inv-semolina', sku: 'DRY-SEM-09', name: 'Organic Semolina Flour', category: 'Dry Goods', unit: 'kg', currentStock: 32, reorderPoint: 10, parLevel: 50, unitCostCents: 390, supplierId: 'sup-marin-dairy', branchId: 'branch-downtown' },
  { id: 'inv-chocolate', sku: 'PAST-VAL-70', name: 'Valrhona 70% Guanaja Feves', category: 'Pastry', unit: 'kg', currentStock: 9, reorderPoint: 5, parLevel: 18, unitCostCents: 2900, supplierId: 'sup-marin-dairy', branchId: 'branch-downtown' },
];

export async function initializeCatalogInFirestore(): Promise<void> {
  try {
    const batch = writeBatch(db);
    const ts = serverTimestamp();

    const { id: _settingsId, ...settingsBody } = DEFAULT_SETTINGS;
    batch.set(doc(db, 'restaurantSettings', 'default'), {
      ...settingsBody,
      updatedAt: ts,
    });

    for (const branch of DEFAULT_BRANCHES) {
      const { id, ...body } = branch;
      batch.set(doc(db, 'branches', id), { ...body, updatedAt: ts });
    }

    for (const cat of DEFAULT_CATEGORIES) {
      const { id, ...body } = cat;
      batch.set(doc(db, 'menuCategories', id), { ...body, updatedAt: ts });
    }

    for (const item of DEFAULT_MENU_ITEMS) {
      const { id, ...body } = item;
      batch.set(doc(db, 'menuItems', id), { ...body, updatedAt: ts });
    }

    for (const promo of DEFAULT_PROMOTIONS) {
      const { id, ...body } = promo;
      batch.set(doc(db, 'promotions', id), { ...body, updatedAt: ts });
    }

    for (const table of DEFAULT_TABLES) {
      const { id, ...body } = table;
      batch.set(doc(db, 'tables', id), { ...body, updatedAt: ts });
    }

    for (const supplier of DEFAULT_SUPPLIERS) {
      const { id, ...body } = supplier;
      batch.set(doc(db, 'suppliers', id), { ...body, updatedAt: ts });
    }

    for (const inv of DEFAULT_INVENTORY) {
      const { id, ...body } = inv;
      batch.set(doc(db, 'inventoryItems', id), { ...body, updatedAt: ts });
    }

    await batch.commit();
    await invalidateServerCatalog();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'restaurantSettings/default');
  }
}
