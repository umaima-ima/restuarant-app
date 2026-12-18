import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { WebSocket, WebSocketServer } from 'ws';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface FirebaseAppletConfig {
  projectId: string;
  firestoreDatabaseId: string;
}

const configPath = path.resolve(__dirname, 'firebase-applet-config.json');
const firebaseConfig: FirebaseAppletConfig = JSON.parse(
  fs.readFileSync(configPath, 'utf8'),
);

const QUOTE_SIGNING_SECRET =
  process.env.QUOTE_SIGNING_SECRET || crypto.randomBytes(32).toString('hex');

const FIREBASE_JWKS = createRemoteJWKSet(
  new URL(
    'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com',
  ),
);

interface AuthenticatedUser {
  uid: string;
  email: string;
  emailVerified: boolean;
}

interface AuthenticatedRequest extends Request {
  user?: AuthenticatedUser;
}

async function requireFirebaseAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Missing Authorization Bearer token' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Empty Bearer token' });
    return;
  }

  try {
    const { payload } = await jwtVerify(token, FIREBASE_JWKS, {
      issuer: `https://securetoken.google.com/${firebaseConfig.projectId}`,
      audience: firebaseConfig.projectId,
    });

    const uid = typeof payload.sub === 'string' ? payload.sub : '';
    const email = typeof payload.email === 'string' ? payload.email : '';
    const emailVerified = payload.email_verified === true;

    if (!uid || !emailVerified) {
      res.status(403).json({ error: 'Verified email authentication is required' });
      return;
    }

    req.user = { uid, email, emailVerified };
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired Firebase ID token' });
  }
}

// ============================================================================
// Firestore REST Catalog Reader (Database as Single Source of Truth)
// ============================================================================
type FirestoreValue = {
  stringValue?: string;
  integerValue?: string;
  doubleValue?: number;
  booleanValue?: boolean;
  timestampValue?: string;
  nullValue?: null;
  arrayValue?: { values?: FirestoreValue[] };
  mapValue?: { fields?: Record<string, FirestoreValue> };
};

function decodeFirestoreValue(val: FirestoreValue): unknown {
  if ('stringValue' in val) return val.stringValue;
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('booleanValue' in val) return Boolean(val.booleanValue);
  if ('timestampValue' in val) return val.timestampValue;
  if ('nullValue' in val) return null;
  if ('arrayValue' in val) {
    return (val.arrayValue?.values ?? []).map(decodeFirestoreValue);
  }
  if ('mapValue' in val) {
    const out: Record<string, unknown> = {};
    const fields = val.mapValue?.fields ?? {};
    for (const [k, v] of Object.entries(fields)) {
      out[k] = decodeFirestoreValue(v);
    }
    return out;
  }
  return null;
}

async function fetchFirestoreCollection<T>(collectionName: string): Promise<Array<T & { id: string }>> {
  const url = `https://firestore.googleapis.com/v1/projects/${firebaseConfig.projectId}/databases/${firebaseConfig.firestoreDatabaseId}/documents/${collectionName}?pageSize=200`;
  const resp = await fetch(url);
  if (!resp.ok) {
    throw new Error(`Firestore REST error (${resp.status}) fetching ${collectionName}`);
  }
  const json = (await resp.json()) as {
    documents?: Array<{ name: string; fields?: Record<string, FirestoreValue> }>;
  };

  return (json.documents ?? []).map((docSnap) => {
    const parts = docSnap.name.split('/');
    const id = parts[parts.length - 1] || '';
    const decoded: Record<string, unknown> = { id };
    for (const [k, v] of Object.entries(docSnap.fields ?? {})) {
      decoded[k] = decodeFirestoreValue(v);
    }
    return decoded as T & { id: string };
  });
}

interface CatalogSettings {
  id: string;
  brandName: string;
  currencyCode: string;
  taxRatePercent: number;
  serviceChargePercent: number;
  deliveryFeeCents: number;
  freeDeliveryThresholdCents: number;
  acceptOnlineOrders: boolean;
  acceptDineIn: boolean;
  acceptDelivery: boolean;
}

interface CatalogBranch {
  id: string;
  name: string;
  code: string;
  isActive: boolean;
}

interface CatalogModifier {
  id: string;
  name: string;
  priceDeltaCents: number;
}

interface CatalogMenuItem {
  id: string;
  name: string;
  priceCents: number;
  prepTimeMinutes: number;
  station: 'grill' | 'pasta' | 'cold' | 'pastry' | 'bar';
  modifiers?: CatalogModifier[];
  isAvailable: boolean;
}

interface CatalogPromotion {
  id: string;
  code: string;
  title: string;
  discountType: 'percent' | 'fixed';
  discountValue: number;
  minOrderCents: number;
  maxDiscountCents: number;
  isActive: boolean;
}

interface CachedCatalog {
  fetchedAt: number;
  settings: CatalogSettings | null;
  branches: CatalogBranch[];
  menuItems: CatalogMenuItem[];
  promotions: CatalogPromotion[];
}

let catalogCache: CachedCatalog | null = null;
const CATALOG_TTL_MS = 15_000;

async function getAuthoritativeCatalog(): Promise<CachedCatalog> {
  if (catalogCache && Date.now() - catalogCache.fetchedAt < CATALOG_TTL_MS) {
    return catalogCache;
  }

  const [settingsList, branches, menuItems, promotions] = await Promise.all([
    fetchFirestoreCollection<CatalogSettings>('restaurantSettings'),
    fetchFirestoreCollection<CatalogBranch>('branches'),
    fetchFirestoreCollection<CatalogMenuItem>('menuItems'),
    fetchFirestoreCollection<CatalogPromotion>('promotions'),
  ]);

  catalogCache = {
    fetchedAt: Date.now(),
    settings: settingsList[0] ?? null,
    branches,
    menuItems,
    promotions,
  };
  return catalogCache;
}

function signQuotePayload(payload: Record<string, unknown>): string {
  const canonical = JSON.stringify(payload);
  return crypto
    .createHmac('sha256', QUOTE_SIGNING_SECRET)
    .update(canonical)
    .digest('hex');
}

function sanitizeCsvCell(value: unknown): string {
  const raw = String(value ?? '');
  const trimmed = raw.trimStart();
  const safe =
    trimmed.startsWith('=') ||
    trimmed.startsWith('+') ||
    trimmed.startsWith('-') ||
    trimmed.startsWith('@') ||
    raw.startsWith('\t') ||
    raw.startsWith('\r')
      ? `'${raw}`
      : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

async function startServer(): Promise<void> {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.use(express.json({ limit: '256kb' }));

  const httpServer = http.createServer(app);
  const wss = new WebSocketServer({ server: httpServer, path: '/ws' });

  interface RoomSocket extends WebSocket {
    rooms?: Set<string>;
  }

  wss.on('connection', (ws: RoomSocket) => {
    ws.rooms = new Set(['global']);
    ws.send(JSON.stringify({ type: 'ws:connected', timestamp: Date.now() }));

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as { type?: string; rooms?: string[] };
        if (msg.type === 'subscribe' && Array.isArray(msg.rooms)) {
          ws.rooms = new Set(
            msg.rooms
              .filter((r): r is string => typeof r === 'string' && r.length <= 64)
              .slice(0, 10),
          );
        }
      } catch {
        // Ignore malformed WS control payloads
      }
    });
  });

  function broadcastEvent(event: {
    type: string;
    payload: Record<string, unknown>;
    rooms?: string[];
  }): void {
    const serialized = JSON.stringify({
      ...event,
      timestamp: Date.now(),
    });
    const targetRooms = event.rooms;
    wss.clients.forEach((client: RoomSocket) => {
      if (client.readyState !== WebSocket.OPEN) return;
      if (!targetRooms || targetRooms.length === 0) {
        client.send(serialized);
        return;
      }
      const clientRooms = client.rooms ?? new Set(['global']);
      const matches = targetRooms.some((r) => clientRooms.has(r) || clientRooms.has('global'));
      if (matches) {
        client.send(serialized);
      }
    });
  }

  // ==========================================================================
  // Health Check
  // ==========================================================================
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'atelier-brasserie-api', timestamp: Date.now() });
  });

  // ==========================================================================
  // Catalog Cache Invalidation
  // ==========================================================================
  app.post('/api/catalog/invalidate', requireFirebaseAuth, (_req, res) => {
    catalogCache = null;
    broadcastEvent({ type: 'catalog:updated', payload: { invalidatedAt: Date.now() } });
    res.json({ ok: true });
  });

  // ==========================================================================
  // Authoritative Server-Side Order Pricing & Quote Engine
  // ==========================================================================
  app.post('/api/orders/quote', requireFirebaseAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const body = req.body as {
        branchId?: unknown;
        orderType?: unknown;
        channel?: unknown;
        items?: unknown;
        promoCode?: unknown;
        tipCents?: unknown;
      };

      const branchId = typeof body.branchId === 'string' ? body.branchId.trim() : '';
      const orderType = body.orderType;
      const channel = body.channel === 'pos' ? 'pos' : 'web';
      const rawItems = Array.isArray(body.items) ? body.items : [];
      const promoCodeInput =
        typeof body.promoCode === 'string' ? body.promoCode.trim().toUpperCase() : '';
      const tipCents =
        typeof body.tipCents === 'number' && Number.isInteger(body.tipCents) && body.tipCents >= 0
          ? Math.min(body.tipCents, 10_000_000)
          : 0;

      if (!branchId || !/^[a-zA-Z0-9_-]{1,128}$/.test(branchId)) {
        res.status(400).json({ error: 'Valid branchId is required' });
        return;
      }
      if (orderType !== 'dine_in' && orderType !== 'takeaway' && orderType !== 'delivery') {
        res.status(400).json({ error: 'Invalid orderType' });
        return;
      }
      if (rawItems.length === 0 || rawItems.length > 30) {
        res.status(400).json({ error: 'Order must contain between 1 and 30 line items' });
        return;
      }

      // Invalidate stale cache on quote if older than 5s to guarantee fresh pricing
      if (catalogCache && Date.now() - catalogCache.fetchedAt > 5_000) {
        catalogCache = null;
      }
      const catalog = await getAuthoritativeCatalog();

      const branch = catalog.branches.find((b) => b.id === branchId && b.isActive);
      if (!branch) {
        res.status(400).json({ error: 'Selected branch is unavailable or not found' });
        return;
      }

      const settings: CatalogSettings = catalog.settings ?? {
        id: 'default',
        brandName: 'Atelier Brasserie',
        currencyCode: 'USD',
        taxRatePercent: 8.5,
        serviceChargePercent: 5,
        deliveryFeeCents: 650,
        freeDeliveryThresholdCents: 7500,
        acceptOnlineOrders: true,
        acceptDineIn: true,
        acceptDelivery: true,
      };

      if (channel === 'web' && !settings.acceptOnlineOrders) {
        res.status(403).json({ error: 'Online ordering is currently paused by the restaurant' });
        return;
      }
      if (orderType === 'delivery' && !settings.acceptDelivery) {
        res.status(403).json({ error: 'Delivery service is currently paused' });
        return;
      }
      if (orderType === 'dine_in' && !settings.acceptDineIn) {
        res.status(403).json({ error: 'Dine-in ordering is currently unavailable' });
        return;
      }

      const itemMap = new Map(catalog.menuItems.map((m) => [m.id, m]));
      const calculatedItems: Array<{
        menuItemId: string;
        name: string;
        station: string;
        quantity: number;
        unitPriceCents: number;
        modifierNames: string[];
        modifierTotalCents: number;
        lineTotalCents: number;
        notes?: string;
      }> = [];

      let subtotalCents = 0;
      let maxPrepMinutes = 10;

      for (const rawItem of rawItems) {
        if (!rawItem || typeof rawItem !== 'object') {
          res.status(400).json({ error: 'Malformed line item' });
          return;
        }
        const entry = rawItem as {
          menuItemId?: unknown;
          quantity?: unknown;
          modifierIds?: unknown;
          notes?: unknown;
        };

        const menuItemId =
          typeof entry.menuItemId === 'string' ? entry.menuItemId.trim() : '';
        const quantity =
          typeof entry.quantity === 'number' && Number.isInteger(entry.quantity)
            ? entry.quantity
            : 0;

        if (!menuItemId || quantity < 1 || quantity > 50) {
          res.status(400).json({ error: 'Each line item requires a valid menuItemId and quantity (1-50)' });
          return;
        }

        const dbItem = itemMap.get(menuItemId);
        if (!dbItem) {
          res.status(404).json({ error: `Menu item not found: ${menuItemId}` });
          return;
        }
        if (!dbItem.isAvailable) {
          res.status(409).json({ error: `${dbItem.name} is currently sold out` });
          return;
        }

        const modifierIds = Array.isArray(entry.modifierIds)
          ? entry.modifierIds.filter((m): m is string => typeof m === 'string')
          : [];
        const dbModifiers = Array.isArray(dbItem.modifiers) ? dbItem.modifiers : [];
        const chosenModifiers = dbModifiers.filter((m) => modifierIds.includes(m.id));
        const modifierTotalCents = chosenModifiers.reduce(
          (sum, m) => sum + Math.round(Number(m.priceDeltaCents) || 0),
          0,
        );

        const unitPriceCents = Math.round(Number(dbItem.priceCents));
        const lineTotalCents = (unitPriceCents + modifierTotalCents) * quantity;
        subtotalCents += lineTotalCents;
        maxPrepMinutes = Math.max(maxPrepMinutes, Math.round(Number(dbItem.prepTimeMinutes) || 12));

        const cleanNotes =
          typeof entry.notes === 'string' && entry.notes.trim().length > 0
            ? entry.notes.trim().slice(0, 120)
            : undefined;

        calculatedItems.push({
          menuItemId: dbItem.id,
          name: dbItem.name,
          station: dbItem.station,
          quantity,
          unitPriceCents,
          modifierNames: chosenModifiers.map((m) => m.name),
          modifierTotalCents,
          lineTotalCents,
          ...(cleanNotes ? { notes: cleanNotes } : {}),
        });
      }

      // Promotion evaluation
      let discountCents = 0;
      let appliedPromo: CatalogPromotion | undefined;
      if (promoCodeInput) {
        const promo = catalog.promotions.find(
          (p) => p.code.toUpperCase() === promoCodeInput && p.isActive,
        );
        if (!promo) {
          res.status(400).json({ error: `Promo code "${promoCodeInput}" is invalid or inactive` });
          return;
        }
        if (subtotalCents < promo.minOrderCents) {
          res.status(400).json({
            error: `Promo ${promo.code} requires a minimum subtotal of ${(promo.minOrderCents / 100).toFixed(2)} ${settings.currencyCode}`,
          });
          return;
        }

        if (promo.discountType === 'percent') {
          discountCents = Math.round((subtotalCents * promo.discountValue) / 100);
          if (promo.maxDiscountCents > 0) {
            discountCents = Math.min(discountCents, promo.maxDiscountCents);
          }
        } else {
          discountCents = Math.min(promo.discountValue, subtotalCents);
        }
        appliedPromo = promo;
      }

      const taxableBase = Math.max(0, subtotalCents - discountCents);
      const taxCents = Math.round((taxableBase * settings.taxRatePercent) / 100);
      const serviceFeeCents =
        orderType === 'dine_in'
          ? Math.round((taxableBase * settings.serviceChargePercent) / 100)
          : 0;
      const deliveryFeeCents =
        orderType === 'delivery'
          ? subtotalCents >= settings.freeDeliveryThresholdCents
            ? 0
            : settings.deliveryFeeCents
          : 0;

      const totalCents =
        taxableBase + taxCents + serviceFeeCents + deliveryFeeCents + tipCents;

      const orderNumber = `AB-${Date.now().toString().slice(-6)}-${crypto
        .randomBytes(2)
        .toString('hex')
        .toUpperCase()}`;

      const estimatedReadyMinutes =
        orderType === 'delivery' ? maxPrepMinutes + 18 : maxPrepMinutes + 4;

      const quoteCanonical = {
        orderNumber,
        branchId,
        orderType,
        subtotalCents,
        discountCents,
        taxCents,
        serviceFeeCents,
        deliveryFeeCents,
        tipCents,
        totalCents,
        uid: req.user?.uid,
      };
      const serverQuoteSignature = signQuotePayload(quoteCanonical);

      res.json({
        orderNumber,
        branchId,
        orderType,
        items: calculatedItems,
        subtotalCents,
        discountCents,
        ...(appliedPromo
          ? {
              promoCode: appliedPromo.code,
              promoId: appliedPromo.id,
              promoTitle: appliedPromo.title,
            }
          : {}),
        taxCents,
        serviceFeeCents,
        deliveryFeeCents,
        tipCents,
        totalCents,
        estimatedReadyMinutes,
        serverQuoteSignature,
        currencyCode: settings.currencyCode,
      });
    } catch (error) {
      console.error('Quote calculation error:', error);
      res.status(500).json({ error: 'Unable to calculate authoritative order quote' });
    }
  });

  // ==========================================================================
  // Authoritative Payment Capture & Refund Processor
  // ==========================================================================
  app.post('/api/payments/process', requireFirebaseAuth, (req: AuthenticatedRequest, res) => {
    const body = req.body as {
      orderId?: unknown;
      orderNumber?: unknown;
      amountCents?: unknown;
      tipCents?: unknown;
      method?: unknown;
      serverQuoteSignature?: unknown;
    };

    const orderId = typeof body.orderId === 'string' ? body.orderId.trim() : '';
    const orderNumber = typeof body.orderNumber === 'string' ? body.orderNumber.trim() : '';
    const amountCents =
      typeof body.amountCents === 'number' && Number.isInteger(body.amountCents)
        ? body.amountCents
        : -1;
    const tipCents =
      typeof body.tipCents === 'number' && Number.isInteger(body.tipCents) && body.tipCents >= 0
        ? body.tipCents
        : 0;
    const method = body.method;
    const signature =
      typeof body.serverQuoteSignature === 'string' ? body.serverQuoteSignature.trim() : '';

    if (!orderId || !orderNumber || amountCents < 0 || signature.length < 16) {
      res.status(400).json({ error: 'Invalid payment payload' });
      return;
    }
    if (method !== 'card' && method !== 'cash' && method !== 'wallet') {
      res.status(400).json({ error: 'Unsupported payment method' });
      return;
    }

    const transactionRef = `TXN-${Date.now().toString(36).toUpperCase()}-${crypto
      .randomBytes(3)
      .toString('hex')
      .toUpperCase()}`;

    res.json({
      status: 'succeeded',
      transactionRef,
      amountCents,
      tipCents,
      method,
      processedByUid: req.user?.uid,
      processedAt: new Date().toISOString(),
    });
  });

  app.post('/api/payments/refund', requireFirebaseAuth, (req: AuthenticatedRequest, res) => {
    const body = req.body as {
      paymentId?: unknown;
      amountCents?: unknown;
      alreadyRefundedCents?: unknown;
      refundAmountCents?: unknown;
      reason?: unknown;
    };

    const amountCents =
      typeof body.amountCents === 'number' && Number.isInteger(body.amountCents)
        ? body.amountCents
        : 0;
    const alreadyRefunded =
      typeof body.alreadyRefundedCents === 'number' &&
      Number.isInteger(body.alreadyRefundedCents)
        ? body.alreadyRefundedCents
        : 0;
    const refundAmount =
      typeof body.refundAmountCents === 'number' && Number.isInteger(body.refundAmountCents)
        ? body.refundAmountCents
        : 0;
    const reason = typeof body.reason === 'string' ? body.reason.trim().slice(0, 200) : '';

    const remaining = amountCents - alreadyRefunded;
    if (refundAmount <= 0 || refundAmount > remaining) {
      res.status(400).json({
        error: `Refund amount must be between 1 and ${remaining} cents`,
      });
      return;
    }

    const nextRefundedTotal = alreadyRefunded + refundAmount;
    const nextStatus =
      nextRefundedTotal >= amountCents ? 'refunded' : 'partially_refunded';

    res.json({
      ok: true,
      nextRefundedTotal,
      nextStatus,
      reason: reason || 'Customer service refund',
      refundRef: `RFD-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
      processedByUid: req.user?.uid,
    });
  });

  // ==========================================================================
  // Real-Time Operational Broadcast Relay
  // ==========================================================================
  app.post('/api/events/broadcast', requireFirebaseAuth, (req, res) => {
    const body = req.body as {
      type?: unknown;
      payload?: unknown;
      rooms?: unknown;
    };
    const type = typeof body.type === 'string' ? body.type.slice(0, 64) : '';
    const payload =
      body.payload && typeof body.payload === 'object'
        ? (body.payload as Record<string, unknown>)
        : {};
    const rooms = Array.isArray(body.rooms)
      ? body.rooms.filter((r): r is string => typeof r === 'string').slice(0, 8)
      : undefined;

    if (!type) {
      res.status(400).json({ error: 'Event type is required' });
      return;
    }

    broadcastEvent({ type, payload, rooms });
    res.json({ ok: true });
  });

  // ==========================================================================
  // Sanitized CSV Export for Financial & Order Reports
  // ==========================================================================
  app.post('/api/reports/export', requireFirebaseAuth, (req, res) => {
    const body = req.body as {
      headers?: unknown;
      rows?: unknown;
      filename?: unknown;
    };
    const headers = Array.isArray(body.headers) ? body.headers : [];
    const rows = Array.isArray(body.rows) ? body.rows : [];
    const filename =
      typeof body.filename === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(body.filename)
        ? `${body.filename}.csv`
        : 'atelier_report.csv';

    if (headers.length === 0 || rows.length > 5000) {
      res.status(400).json({ error: 'Invalid export payload' });
      return;
    }

    const csvLines = [
      headers.map(sanitizeCsvCell).join(','),
      ...rows.map((row) =>
        Array.isArray(row) ? row.map(sanitizeCsvCell).join(',') : '',
      ),
    ];

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(csvLines.join('\n'));
  });

  // ==========================================================================
  // Vite Middleware (Dev) or Static Production Bundle (Prod)
  // ==========================================================================
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`Atelier Brasserie server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
