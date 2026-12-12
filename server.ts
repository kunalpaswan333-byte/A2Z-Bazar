import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { GoogleGenAI, Type } from '@google/genai';
import {
  BIRPARA_LOCATION_HUBS,
  buildSettlementRecord,
  calculateCartTotals,
  calculateRideFare,
  classifyUnifiedAuthAttempt,
  cosineSimilarity,
  DEFAULT_OWNER_SETTLEMENT,
  DEFAULT_SAVED_ADDRESSES,
  estimateLocalRouteMetrics,
  evaluateSmartAuthEntry,
  isOwnerAdminIdentity,
  OWNER_ADMIN_IDENTITY,
  resolveSellerCategory,
  validateSixDigitPin,
  validateUpiId,
  validateUtrReference,
  type RideServiceType,
} from './src/lib/bazarRules.ts';
import { firebaseConfig } from './src/lib/firebaseConfig.ts';
import type {
  BazarSettings,
  BazarUser,
  BirparaRoutePreset,
  MapsGroundingPlace,
  OrderPaymentMethod,
  OrderRecord,
  OrderStatus,
  PendingFirebaseSignup,
  PendingPartnerRequest,
  Product,
  ProductCategory,
  PromoCode,
  SeenAuthEntry,
  SessionUser,
  SettlementRecord,
  SupportLog,
  UpiPaymentRecord,
  UserPermissions,
  UserRole,
} from './src/types/bazar.ts';

interface PersistedStore {
  adminCredentialHash: string | null;
  settings: BazarSettings;
  products: Product[];
  orders: OrderRecord[];
  settlementRecords: SettlementRecord[];
  users: BazarUser[];
  pendingRequests: PendingPartnerRequest[];
  pendingFirebaseSignups: PendingFirebaseSignup[];
  seenAuthEntries: SeenAuthEntry[];
  promos: PromoCode[];
  routePresets: BirparaRoutePreset[];
  supportLogs: SupportLog[];
  incomingRider: {
    name: string;
    phone: string;
    vehicle: string;
    eta: string;
    status: string;
  };
}

interface OtpSignupPayload {
  name: string;
  phone: string;
  email: string;
  role: UserRole;
  shopName?: string;
  category?: string;
  customCategory?: string;
  shopPhoto?: string;
  ownerPhoto?: string;
  termsAcceptedAt?: string;
  vehicleType?: 'Toto' | 'Bike';
  vehicleNumber?: string;
  upiId?: string;
  upiVerified?: boolean;
  upiUtr?: string;
  upiApp?: string;
  upiAmount?: number;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_PATH = path.resolve(DATA_DIR, 'bazar-store.json');
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const OTP_STORE = new Map<string, { otp: string; expiresAt: number; payload: OtpSignupPayload }>();

function getFirebaseProjectId(): string {
  return String(firebaseConfig.projectId || '').trim();
}

let certCache: { certs: Record<string, string>; expiresAt: number } | null = null;
async function getFirebasePublicCerts(): Promise<Record<string, string>> {
  if (certCache && Date.now() < certCache.expiresAt) {
    return certCache.certs;
  }
  const res = await fetch(
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com'
  );
  if (!res.ok) {
    throw new Error('Unable to fetch Firebase public verification certificates.');
  }
  const certs = (await res.json()) as Record<string, string>;
  const cacheControl = res.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const ttlMs = maxAgeMatch ? Number(maxAgeMatch[1]) * 1000 : 1000 * 60 * 60;
  certCache = { certs, expiresAt: Date.now() + ttlMs };
  return certs;
}

async function verifyFirebaseIdToken(idToken: string): Promise<{
  uid: string;
  email: string;
  emailVerified: boolean;
  name: string;
}> {
  const projectId = getFirebaseProjectId();
  if (!projectId) {
    throw new Error('Firebase project configuration is missing.');
  }
  const parts = idToken.split('.');
  if (parts.length !== 3) {
    throw new Error('Invalid Firebase token format.');
  }
  const [encodedHeader, encodedPayload, encodedSig] = parts;
  const header = JSON.parse(Buffer.from(encodedHeader, 'base64url').toString('utf-8')) as {
    alg?: string;
    kid?: string;
  };
  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Invalid Firebase token header.');
  }
  const certs = await getFirebasePublicCerts();
  const certPem = certs[header.kid];
  if (!certPem) {
    throw new Error('Firebase signing certificate not found.');
  }
  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${encodedHeader}.${encodedPayload}`);
  const sigValid = verifier.verify(certPem, Buffer.from(encodedSig, 'base64url'));
  if (!sigValid) {
    throw new Error('Invalid Firebase token signature.');
  }
  const payload = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf-8')) as {
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    email?: string;
    email_verified?: boolean;
    name?: string;
  };
  const nowSec = Math.floor(Date.now() / 1000);
  if (payload.aud !== projectId) {
    throw new Error('Firebase token audience mismatch.');
  }
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) {
    throw new Error('Firebase token issuer mismatch.');
  }
  if (!payload.sub || typeof payload.sub !== 'string') {
    throw new Error('Firebase token subject missing.');
  }
  if (!payload.exp || payload.exp <= nowSec) {
    throw new Error('Firebase token has expired.');
  }
  if (!payload.iat || payload.iat > nowSec + 300) {
    throw new Error('Firebase token issued-at timestamp invalid.');
  }
  return {
    uid: payload.sub,
    email: String(payload.email || '').trim().toLowerCase(),
    emailVerified: Boolean(payload.email_verified),
    name: String(payload.name || '').trim(),
  };
}

function createDefaultStore(): PersistedStore {
  return {
    adminCredentialHash: null,
    settings: {
      announcement: 'A2Z Bazar Birpara — Min Order ₹50 • Free Delivery ₹100+ • Local Rides ₹12 Base',
      headline: 'Fast Food, Groceries, Fresh Veg, Sweets & Local Rides in Birpara',
      minOrderAmount: 50,
      smallOrderFee: 15,
      freeDeliveryAbove: 100,
      platformFee: 5,
      foodCommissionPct: 5,
      riderCommissionPct: 2,
      cosmeticCommissionPct: 0,
      rideBaseFare: 12,
      ridePerKmInside: 4,
      ridePerKmOutside: 8,
      shopOpen: true,
      riderOnDuty: true,
      channelUrl: 'https://whatsapp.com/channel/0029Vb9d2304o7qMf8I0Xs00',
      supportPhone: '',
      ownerSettlement: { ...DEFAULT_OWNER_SETTLEMENT },
    },
    incomingRider: {
      name: 'Deepak Roy',
      phone: '+91 9832011223',
      vehicle: 'WB-74-AR-4102 (Bike)',
      eta: '5 mins away',
      status: 'Heading to Pickup',
    },
    routePresets: [
      { id: 'r1', pickup: 'Birpara Chowpathy', drop: 'Birpara Railway Station', zone: 'inside', distanceKm: 2 },
      { id: 'r2', pickup: 'Birpara Chowpathy', drop: 'Telipara Checkpost', zone: 'outside', distanceKm: 8 },
      { id: 'r3', pickup: 'Birpara Chowpathy', drop: 'Gairkata Bazar', zone: 'outside', distanceKm: 12 },
      { id: 'r4', pickup: 'Birpara Chowpathy', drop: 'Dalgaon', zone: 'outside', distanceKm: 5 },
      { id: 'r5', pickup: 'Birpara Chowpathy', drop: 'Ethalbari', zone: 'outside', distanceKm: 7 },
      { id: 'r6', pickup: 'Telipara Checkpost', drop: 'Ethalbari', zone: 'outside', distanceKm: 6 },
    ],
    promos: [
      {
        code: 'BIRPARA10',
        description: '10% off up to ₹30 on orders ₹100+',
        type: 'percent',
        value: 10,
        maxDiscount: 30,
        minOrder: 100,
        active: true,
      },
      {
        code: 'FREEDEL',
        description: 'Free local delivery on ₹50+ orders',
        type: 'free_delivery',
        value: 0,
        minOrder: 50,
        active: true,
      },
    ],
    products: [
      {
        id: 'item-1',
        name: 'Steamed Chicken Momos',
        shopName: 'Birpara Momo & Roll Hub',
        category: 'Fast Food & Momos',
        price: 70,
        variantLabel: '8 pcs',
        variants: [
          { label: '6 pcs (Half)', price: 50 },
          { label: '8 pcs (Full)', price: 70 },
        ],
        isVeg: false,
        inStock: true,
        rating: '4.8',
        eta: '25 mins',
        emoji: '🥟',
      },
      {
        id: 'item-2',
        name: 'Special Rasgulla & Sandesh Box',
        shopName: 'Chowpathy Mistanna Bhandar',
        category: 'Sweets & Bakery',
        price: 120,
        variantLabel: '500g Box',
        variants: [
          { label: '250g Box', price: 65 },
          { label: '500g Box', price: 120 },
        ],
        isVeg: true,
        inStock: true,
        rating: '4.9',
        eta: '30 mins',
        emoji: '🍬',
      },
      {
        id: 'item-3',
        name: 'Miniket Rice Pack',
        shopName: 'Ramesh Ration & Grocery',
        category: 'Grocery & Ration',
        price: 290,
        variantLabel: '5 kg',
        variants: [
          { label: '1 kg', price: 62 },
          { label: '5 kg', price: 290 },
        ],
        isVeg: true,
        inStock: true,
        rating: '4.7',
        eta: '35 mins',
        emoji: '🌾',
      },
      {
        id: 'item-4',
        name: 'Fresh Seasonal Vegetables Basket',
        shopName: 'Birpara Haat Fresh',
        category: 'Fresh Veg & Fruits',
        price: 85,
        variantLabel: '2 kg Assorted',
        variants: [
          { label: '1 kg Small', price: 50 },
          { label: '2 kg Assorted', price: 85 },
        ],
        isVeg: true,
        inStock: true,
        rating: '4.6',
        eta: '30 mins',
        emoji: '🥬',
      },
      {
        id: 'item-5',
        name: 'Herbal Lip & Skin Care Kit',
        shopName: 'Glamour Corner Birpara',
        category: 'Cosmetics & Care',
        price: 180,
        variantLabel: 'Combo Pack',
        isVeg: true,
        inStock: true,
        rating: '4.7',
        eta: '40 mins',
        emoji: '💄',
      },
      {
        id: 'item-6',
        name: 'Veg Chowmein & Chilli Paneer',
        shopName: 'Birpara Momo & Roll Hub',
        category: 'Fast Food & Momos',
        price: 110,
        variantLabel: 'Full Combo',
        variants: [
          { label: 'Half Plate', price: 65 },
          { label: 'Full Combo', price: 110 },
        ],
        isVeg: true,
        inStock: true,
        rating: '4.8',
        eta: '25 mins',
        emoji: '🍜',
      },
      {
        id: 'item-7',
        name: 'Wireless Earbuds & Fast Cable',
        shopName: 'Station Road Digital',
        category: 'Electronics',
        price: 799,
        variantLabel: 'Type-C Case',
        inStock: true,
        rating: '4.5',
        eta: '45 mins',
        emoji: '🎧',
      },
      {
        id: 'item-8',
        name: 'Stainless Steel Tiffin Box',
        shopName: 'Sen Home & Kitchen',
        category: 'Home & Kitchen',
        price: 240,
        variantLabel: '3-Tier',
        inStock: true,
        rating: '4.6',
        eta: '40 mins',
        emoji: '🍱',
      },
      {
        id: 'item-9',
        name: 'Cotton Everyday Kurti & Dupatta',
        shopName: 'Dooars Vastra Clothing',
        category: 'Clothing',
        price: 499,
        variantLabel: 'M / L / XL',
        variants: [
          { label: 'Medium (M)', price: 499 },
          { label: 'Large (L)', price: 499 },
          { label: 'XL Size', price: 529 },
        ],
        isVeg: true,
        inStock: true,
        rating: '4.8',
        eta: '35 mins',
        emoji: '👕',
      },
    ],
    orders: [
      {
        id: 'A2Z-2041',
        kind: 'marketplace',
        type: 'Delivery',
        customerName: 'Ananya Sen',
        customerPhone: '9876501234',
        summary: 'Special Rasgulla & Sandesh Box (500g Box × 1), Steamed Chicken Momos (8 pcs × 1)',
        deliveryAddress: 'Station Road, Near Durga Mandir, Birpara',
        landmark: 'Near Durga Mandir',
        paymentMethod: 'COD',
        subtotal: 190,
        deliveryFee: 0,
        platformFee: 5,
        discountAmount: 0,
        grossAmount: 195,
        settlementAccount: { ...DEFAULT_OWNER_SETTLEMENT },
        status: 'Out for Delivery',
        riderName: 'Deepak Roy',
        riderVehicle: 'WB-74-AR-4102 (Bike)',
        deliveryOtp: '6418',
        otpVerified: false,
        createdAt: 'Today, 10:15 AM',
      },
    ],
    settlementRecords: [
      buildSettlementRecord({
        orderId: 'A2Z-2041',
        kind: 'marketplace',
        paymentMethod: 'COD',
        grossAmount: 195,
        platformFee: 5,
        deliveryOtp: '6418',
        ownerSettlement: DEFAULT_OWNER_SETTLEMENT,
        createdAt: 'Today, 10:15 AM',
      }),
    ],
    users: [
      {
        id: 'u-owner-admin',
        name: OWNER_ADMIN_IDENTITY.name,
        phone: OWNER_ADMIN_IDENTITY.phone,
        email: OWNER_ADMIN_IDENTITY.email,
        role: 'admin',
        emailVerified: true,
        upiId: DEFAULT_OWNER_SETTLEMENT.upiId,
        upiVerified: true,
        savedAddresses: [...DEFAULT_SAVED_ADDRESSES],
        permissions: { shopping: true, rides: true, seller: true, rider: true },
      },
      {
        id: 'u-1',
        name: 'Ananya Sen',
        phone: '9876501234',
        email: 'ananya@example.com',
        role: 'customer',
        upiId: 'ananya@ybl',
        upiVerified: true,
        permissions: { shopping: true, rides: true, seller: false, rider: false },
      },
      {
        id: 'u-2',
        name: 'Ramesh Kitchen',
        phone: '9832009988',
        email: 'ramesh@example.com',
        role: 'seller',
        upiId: 'ramesh.store@okaxis',
        upiVerified: true,
        permissions: { shopping: true, rides: true, seller: true, rider: false },
      },
      {
        id: 'u-3',
        name: 'Deepak Roy',
        phone: '9832011223',
        email: 'deepak@example.com',
        role: 'rider',
        upiId: 'deepak.rider@paytm',
        upiVerified: true,
        permissions: { shopping: true, rides: true, seller: false, rider: true },
      },
    ],
    pendingRequests: [
      {
        id: 'req-1',
        name: 'Suman Ghosh',
        phone: '9800112233',
        email: 'suman.food@example.com',
        role: 'seller',
        shopName: 'Birpara Momo & Roll Hub',
        category: 'Fast Food & Momos',
        upiId: 'suman.food@ybl',
        upiVerified: true,
        note: 'Owner & shop photos + UPI ID linked',
        submittedAt: 'Today',
      },
      {
        id: 'req-2',
        name: 'Bikash Oraon',
        phone: '9733112244',
        email: 'bikash.rider@example.com',
        role: 'rider',
        vehicleType: 'Toto',
        vehicleNumber: 'WB-74-E-8821',
        depositRequired: 500,
        upiId: 'bikash.toto@okaxis',
        upiVerified: true,
        note: 'Toto • ₹500 deposit • ID, RC & UPI ID linked',
        submittedAt: 'Today',
      },
    ],
    supportLogs: [
      {
        id: 'sup-init',
        sender: 'System',
        message: 'WhatsApp Support & Channel routing active.',
        time: 'Active',
      },
    ],
    pendingFirebaseSignups: [],
    seenAuthEntries: [],
  };
}

function loadStore(): PersistedStore {
  try {
    if (!fs.existsSync(STORE_PATH)) {
      const initial = createDefaultStore();
      saveStore(initial);
      return initial;
    }
    const raw = fs.readFileSync(STORE_PATH, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<PersistedStore>;
    const fallback = createDefaultStore();
    return {
      ...fallback,
      ...parsed,
      settings: {
        ...fallback.settings,
        ...(parsed.settings || {}),
        ownerSettlement: {
          ...fallback.settings.ownerSettlement,
          ...(parsed.settings?.ownerSettlement || {}),
        },
      },
      incomingRider: { ...fallback.incomingRider, ...(parsed.incomingRider || {}) },
      products: (() => {
        const list = Array.isArray(parsed.products) ? parsed.products : fallback.products;
        const hasClothing = list.some((p) => p.category === 'Clothing');
        return hasClothing ? list : [...list, fallback.products[fallback.products.length - 1]];
      })(),
      orders: Array.isArray(parsed.orders) ? parsed.orders : fallback.orders,
      settlementRecords: Array.isArray(parsed.settlementRecords)
        ? parsed.settlementRecords
        : fallback.settlementRecords,
      users: Array.isArray(parsed.users) ? parsed.users : fallback.users,
      pendingRequests: Array.isArray(parsed.pendingRequests)
        ? parsed.pendingRequests.filter((r) => r.role === 'seller' || r.role === 'rider')
        : fallback.pendingRequests,
      pendingFirebaseSignups: Array.isArray(parsed.pendingFirebaseSignups)
        ? parsed.pendingFirebaseSignups
        : fallback.pendingFirebaseSignups,
      seenAuthEntries: Array.isArray(parsed.seenAuthEntries)
        ? parsed.seenAuthEntries
        : fallback.seenAuthEntries,
      promos: Array.isArray(parsed.promos) ? parsed.promos : fallback.promos,
      routePresets: (() => {
        const list = Array.isArray(parsed.routePresets) ? parsed.routePresets : fallback.routePresets;
        const hasEthalbari = list.some((r) => r.drop === 'Ethalbari' || r.pickup === 'Ethalbari');
        return hasEthalbari ? list : fallback.routePresets;
      })(),
      supportLogs: Array.isArray(parsed.supportLogs) ? parsed.supportLogs : fallback.supportLogs,
    };
  } catch {
    return createDefaultStore();
  }
}

function saveStore(store: PersistedStore): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  fs.writeFileSync(STORE_PATH, JSON.stringify(store, null, 2), 'utf-8');
}

function hashPasscode(passcode: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(passcode, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPasscodeHash(passcode: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derivedBuf = crypto.scryptSync(passcode, salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

function toSessionUser(user: BazarUser, forceAdmin = false): SessionUser {
  const { pinHash: _omitPinHash, ...safeUser } = user;
  const isOwner =
    forceAdmin ||
    user.role === 'admin' ||
    isOwnerAdminIdentity({
      name: user.name,
      phone: user.phone,
      email: user.email,
    });
  return {
    ...safeUser,
    role: isOwner ? 'admin' : safeUser.role,
    permissions: isOwner
      ? { shopping: true, rides: true, seller: true, rider: true }
      : safeUser.permissions,
    isSuperAdmin: isOwner,
  };
}

function sanitizeUsersList(users: BazarUser[]): Omit<BazarUser, 'pinHash'>[] {
  return users.map(({ pinHash: _omit, ...rest }) => rest);
}

function signSessionToken(user: SessionUser): string {
  const payload = {
    user,
    exp: Date.now() + 1000 * 60 * 60 * 12,
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifySessionToken(token: string): SessionUser | null {
  try {
    const [encoded, sig] = token.split('.');
    if (!encoded || !sig) return null;
    const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
    if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expectedSig))) {
      return null;
    }
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf-8')) as {
      user: SessionUser;
      exp: number;
    };
    if (!parsed.exp || Date.now() > parsed.exp) return null;
    return parsed.user;
  } catch {
    return null;
  }
}

interface AuthedRequest extends Request {
  sessionUser?: SessionUser;
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  const user = token ? verifySessionToken(token) : null;
  if (!user) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }
  req.sessionUser = user;
  next();
}

function requireRole(allowed: Array<'admin' | 'seller' | 'rider'>) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    const user = req.sessionUser;
    if (!user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (user.isSuperAdmin || user.role === 'admin') {
      next();
      return;
    }
    const hasSeller = allowed.includes('seller') && (user.role === 'seller' || user.permissions.seller);
    const hasRider = allowed.includes('rider') && (user.role === 'rider' || user.permissions.rider);
    if (!hasSeller && !hasRider) {
      res.status(403).json({ error: 'You do not have permission for this action.' });
      return;
    }
    next();
  };
}

let store = loadStore();

const app = express();
app.use(express.json({ limit: '8mb' }));

// Public bootstrap endpoint
app.get('/api/bootstrap', (_req, res) => {
  res.json({
    settings: store.settings,
    products: store.products,
    orders: store.orders,
    promos: store.promos.filter((p) => p.active),
    routePresets: store.routePresets,
    settlementRecords: store.settlementRecords.slice(0, 50),
    incomingRider: store.incomingRider,
  });
});

// Demo quick-start session (used when ?autostart=1 or quick preview)
app.post('/api/auth/demo', (req, res) => {
  const requestedRole = (req.body?.role || 'customer') as UserRole;
  const matched =
    store.users.find((u) => u.role === requestedRole) || store.users[0];
  const sessionUser = toSessionUser(matched, requestedRole === 'admin');
  const token = signSessionToken(sessionUser);
  res.json({ token, user: sessionUser });
});

// Step 1: Request 4-digit OTP
app.post('/api/auth/request-otp', (req, res) => {
  const name = String(req.body?.name || '').trim();
  const phone = String(req.body?.phone || '').replace(/\D/g, '');
  const email = String(req.body?.email || '').trim().toLowerCase();
  const role = (req.body?.role || 'customer') as UserRole;
  const shopName = String(req.body?.shopName || '').trim();
  const category = String(req.body?.category || '').trim();
  const customCategory = String(req.body?.customCategory || '').trim();
  const shopPhoto = typeof req.body?.shopPhoto === 'string' && req.body.shopPhoto.startsWith('data:image/')
    ? req.body.shopPhoto
    : '';
  const ownerPhoto = typeof req.body?.ownerPhoto === 'string' && req.body.ownerPhoto.startsWith('data:image/')
    ? req.body.ownerPhoto
    : '';
  const termsAcceptedAt = String(req.body?.termsAcceptedAt || '').trim();
  const upiUtr = String(req.body?.upiUtr || '').trim().toUpperCase();
  const upiApp = String(req.body?.upiApp || '').trim();
  const upiAmount = Math.max(1, Math.round(Number(req.body?.upiAmount) || 1));

  if (!name || phone.length !== 10) {
    res.status(400).json({ error: 'Please enter a valid name and 10-digit mobile number.' });
    return;
  }

  const existingUser = store.users.find((u) => u.phone === phone);
  const existingPending = store.pendingRequests.find((r) => r.phone === phone);

  if (!existingUser && existingPending) {
    res.status(409).json({
      pending: true,
      message: `Hi ${existingPending.name}, your ${existingPending.role} registration is awaiting Admin confirmation.`,
    });
    return;
  }

  if (!existingUser && (role === 'seller' || role === 'rider')) {
    const upiCheck = validateUpiId(String(req.body?.upiId || ''));
    const upiVerified = Boolean(req.body?.upiVerified) || upiCheck.valid;
    const upiId = upiCheck.normalized;
    if (!upiVerified || !upiCheck.valid) {
      res.status(400).json({ error: upiCheck.error || 'Connect your UPI ID before submitting.' });
      return;
    }
    if (upiUtr && !validateUtrReference(upiUtr)) {
      res.status(400).json({ error: 'Enter a valid 8–22 character alphanumeric UTR / Reference ID.' });
      return;
    }
    if (!termsAcceptedAt) {
      res.status(400).json({ error: 'Please review and accept the Terms & Conditions before submitting.' });
      return;
    }
    if (role === 'seller') {
      if (!shopName) {
        res.status(400).json({ error: 'Shop or restaurant name is required.' });
        return;
      }
      if (category === 'Others' && !customCategory) {
        res.status(400).json({ error: 'Please enter your custom category name.' });
        return;
      }
      if (!shopPhoto || !ownerPhoto) {
        res.status(400).json({ error: 'Both Shop / Restaurant Photo and Owner Live / Profile Photo are required.' });
        return;
      }
    }
    if (role === 'rider' && !String(req.body?.vehicleNumber || '').trim()) {
      res.status(400).json({ error: 'Vehicle number is required.' });
      return;
    }
  }

  const otp = Math.floor(1000 + Math.random() * 9000).toString();
  OTP_STORE.set(phone, {
    otp,
    expiresAt: Date.now() + 1000 * 60 * 5,
    payload: {
      name,
      phone,
      email: email || `${phone}@a2zbazar.local`,
      role,
      shopName,
      category,
      customCategory: category === 'Others' ? customCategory : undefined,
      shopPhoto: shopPhoto || undefined,
      ownerPhoto: ownerPhoto || undefined,
      termsAcceptedAt: termsAcceptedAt || new Date().toISOString(),
      vehicleType: req.body?.vehicleType === 'Bike' ? 'Bike' : 'Toto',
      vehicleNumber: String(req.body?.vehicleNumber || '').trim().toUpperCase(),
      upiId: validateUpiId(String(req.body?.upiId || '')).normalized,
      upiVerified: Boolean(req.body?.upiVerified) || validateUpiId(String(req.body?.upiId || '')).valid,
      upiUtr: upiUtr || undefined,
      upiApp: upiApp || undefined,
      upiAmount,
    },
  });

  res.json({ sent: true, previewOtp: otp, phone });
});

// Step 2: Verify OTP and issue Bearer token (or enqueue partner approval)
app.post('/api/auth/verify-otp', (req, res) => {
  const phone = String(req.body?.phone || '').replace(/\D/g, '');
  const otp = String(req.body?.otp || '').trim();
  const record = OTP_STORE.get(phone);

  if (!record || record.expiresAt < Date.now() || record.otp !== otp) {
    res.status(400).json({ error: 'Invalid or expired 4-digit OTP.' });
    return;
  }
  OTP_STORE.delete(phone);

  const p = record.payload;
  const existingUser = store.users.find((u) => u.phone === phone);

  if (!existingUser && (p.role === 'seller' || p.role === 'rider')) {
    const resolvedCategory =
      p.category === 'Others' && p.customCategory ? p.customCategory : p.category || 'Fast Food & Momos';
    const upiNote = p.upiUtr
      ? `UPI (${p.upiApp || 'UPI'} · ₹${p.upiAmount || 1} · UTR ${p.upiUtr})`
      : 'UPI ID linked';
    const newReq: PendingPartnerRequest =
      p.role === 'seller'
        ? {
            id: `req-${Date.now()}`,
            name: p.name,
            phone: p.phone,
            email: p.email,
            role: 'seller',
            shopName: p.shopName,
            category: p.category || 'Fast Food & Momos',
            customCategory: p.customCategory,
            shopPhoto: p.shopPhoto,
            ownerPhoto: p.ownerPhoto,
            upiId: p.upiId || '',
            upiVerified: Boolean(p.upiVerified),
            termsAcceptedAt: p.termsAcceptedAt,
            note: `Shop: ${p.shopName} (${resolvedCategory}) • Photos, T&C & ${upiNote}`,
            submittedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          }
        : {
            id: `req-${Date.now()}`,
            name: p.name,
            phone: p.phone,
            email: p.email,
            role: 'rider',
            vehicleType: p.vehicleType || 'Toto',
            vehicleNumber: p.vehicleNumber || '',
            depositRequired: p.vehicleType === 'Bike' ? 1000 : 500,
            upiId: p.upiId || '',
            upiVerified: Boolean(p.upiVerified),
            termsAcceptedAt: p.termsAcceptedAt,
            note: `${p.vehicleType} (${p.vehicleNumber}) • ₹${p.vehicleType === 'Bike' ? 1000 : 500} deposit • T&C & ${upiNote}`,
            submittedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          };
    store.pendingRequests.unshift(newReq);
    saveStore(store);
    res.json({
      pendingApproval: true,
      message: `Thank you ${p.name}! Your ${p.role} application has been submitted for Admin confirmation.`,
    });
    return;
  }

  let activeUser = existingUser;
  if (!activeUser) {
    activeUser = {
      id: `u-${Date.now()}`,
      name: p.name,
      phone: p.phone,
      email: p.email,
      role: 'customer',
      permissions: { shopping: true, rides: true, seller: false, rider: false },
    };
    store.users.push(activeUser);
    saveStore(store);
  }

  const sessionUser: SessionUser = { ...activeUser, isSuperAdmin: false };
  const token = signSessionToken(sessionUser);
  res.json({ token, user: sessionUser });
});

app.get('/api/auth/session', requireAuth, (req: AuthedRequest, res) => {
  const session = req.sessionUser!;
  const matched = store.users.find(
    (u) =>
      u.id === session.id ||
      (session.email && u.email.toLowerCase() === session.email.toLowerCase())
  );
  if (!matched) {
    res.json({ user: session });
    return;
  }
  const freshUser = toSessionUser(matched);
  const token = signSessionToken(freshUser);
  res.json({ user: freshUser, token });
});

app.post('/api/auth/check-email', (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const known = Boolean(
    email && store.users.some((u) => u.email.toLowerCase() === email)
  );
  res.json({ known });
});

// Unified Auto-Detect Auth (New User auto-creates & enters dashboard; Old User auto-logs in; Owner auto-Admin)
app.post('/api/auth/unified', (req, res) => {
  const name = String(req.body?.name || '').trim();
  const phone = String(req.body?.phone || '').replace(/\D/g, '');
  const email = String(req.body?.email || '').trim().toLowerCase();
  const pin = String(req.body?.pin || '').trim();

  const classification = classifyUnifiedAuthAttempt(
    { name, phone, email, pin },
    store.users,
    verifyPasscodeHash
  );

  if (!classification.valid) {
    res.status(400).json({ error: classification.error || 'Please verify your details and try again.' });
    return;
  }

  // 1. Auto-Admin Login for Kunal Paswan (kunalpaswan333@gmail.com / 8016235566)
  if (classification.outcome === 'admin_login') {
    let ownerUser = store.users.find(
      (u) =>
        u.id === classification.matchedUserId ||
        u.email.toLowerCase() === OWNER_ADMIN_IDENTITY.email ||
        u.phone.replace(/\D/g, '') === OWNER_ADMIN_IDENTITY.phone
    );
    if (!ownerUser) {
      ownerUser = {
        id: `u-admin-${Date.now()}`,
        name: classification.normalized.name || OWNER_ADMIN_IDENTITY.name,
        phone: classification.normalized.phone || OWNER_ADMIN_IDENTITY.phone,
        email: OWNER_ADMIN_IDENTITY.email,
        role: 'admin',
        pinHash: classification.normalized.pin ? hashPasscode(classification.normalized.pin) : undefined,
        emailVerified: true,
        upiId: store.settings.ownerSettlement.upiId,
        upiVerified: true,
        savedAddresses: [...DEFAULT_SAVED_ADDRESSES],
        permissions: { shopping: true, rides: true, seller: true, rider: true },
      };
      store.users.unshift(ownerUser);
    } else {
      ownerUser.role = 'admin';
      ownerUser.email = OWNER_ADMIN_IDENTITY.email;
      ownerUser.name = ownerUser.name || OWNER_ADMIN_IDENTITY.name;
      ownerUser.phone = ownerUser.phone || OWNER_ADMIN_IDENTITY.phone;
      ownerUser.emailVerified = true;
      ownerUser.permissions = { shopping: true, rides: true, seller: true, rider: true };
      if (!ownerUser.savedAddresses || ownerUser.savedAddresses.length === 0) {
        ownerUser.savedAddresses = [...DEFAULT_SAVED_ADDRESSES];
      }
      if (classification.normalized.pin && !ownerUser.pinHash) {
        ownerUser.pinHash = hashPasscode(classification.normalized.pin);
      }
    }
    saveStore(store);
    const sessionUser = toSessionUser(ownerUser, true);
    const token = signSessionToken(sessionUser);
    res.json({
      status: 'admin_login',
      isNewUser: false,
      token,
      user: sessionUser,
    });
    return;
  }

  // 2. Old / Returning User Auto-Login into existing profile
  if (classification.outcome === 'old_user_login' && classification.matchedUserId) {
    const existingUser = store.users.find((u) => u.id === classification.matchedUserId)!;
    if (classification.normalized.pin && !existingUser.pinHash) {
      existingUser.pinHash = hashPasscode(classification.normalized.pin);
    }
    if (!existingUser.savedAddresses || existingUser.savedAddresses.length === 0) {
      existingUser.savedAddresses = [...DEFAULT_SAVED_ADDRESSES];
    }
    saveStore(store);
    const sessionUser = toSessionUser(existingUser);
    const token = signSessionToken(sessionUser);
    res.json({
      status: 'old_user_login',
      isNewUser: false,
      token,
      user: sessionUser,
    });
    return;
  }

  // 3. New User Auto-Creation (Customer or Partner Onboarding) & Instant Dashboard Entry
  const roleRaw = String(req.body?.role || 'customer');
  const requestedRole: 'customer' | 'seller' | 'rider' =
    roleRaw === 'seller' ? 'seller' : roleRaw === 'rider' ? 'rider' : 'customer';

  const shopName = String(req.body?.shopName || '').trim();
  const category = String(req.body?.category || '').trim();
  const customCategory = String(req.body?.customCategory || '').trim();
  const shopPhoto =
    typeof req.body?.shopPhoto === 'string' && req.body.shopPhoto.startsWith('data:image/')
      ? req.body.shopPhoto
      : '';
  const ownerPhoto =
    typeof req.body?.ownerPhoto === 'string' && req.body.ownerPhoto.startsWith('data:image/')
      ? req.body.ownerPhoto
      : '';
  const termsAcceptedAt = String(req.body?.termsAcceptedAt || '').trim();
  const upiUtr = String(req.body?.upiUtr || '').trim().toUpperCase();
  const upiApp = String(req.body?.upiApp || '').trim();
  const upiAmount = Math.max(1, Math.round(Number(req.body?.upiAmount) || 1));
  const upiCheck = validateUpiId(String(req.body?.upiId || ''));
  const upiId = upiCheck.normalized;
  const upiVerified = Boolean(req.body?.upiVerified) || upiCheck.valid;

  if (requestedRole === 'seller' || requestedRole === 'rider') {
    if (!upiVerified || !upiCheck.valid) {
      res.status(400).json({ error: upiCheck.error || 'Connect your UPI ID before submitting.' });
      return;
    }
    if (upiUtr && !validateUtrReference(upiUtr)) {
      res.status(400).json({ error: 'Enter a valid 8–22 character alphanumeric UTR / Reference ID.' });
      return;
    }
    if (!termsAcceptedAt) {
      res.status(400).json({ error: 'Please review and accept the Terms & Conditions.' });
      return;
    }
    if (requestedRole === 'seller') {
      if (!shopName) {
        res.status(400).json({ error: 'Shop or restaurant name is required.' });
        return;
      }
      if (category === 'Others' && !customCategory) {
        res.status(400).json({ error: 'Please enter your custom category name.' });
        return;
      }
      if (!shopPhoto || !ownerPhoto) {
        res.status(400).json({ error: 'Both Shop / Restaurant Photo and Owner Live / Profile Photo are required.' });
        return;
      }
    }
    if (requestedRole === 'rider' && !String(req.body?.vehicleNumber || '').trim()) {
      res.status(400).json({ error: 'Vehicle number is required.' });
      return;
    }

    const alreadyPending = store.pendingRequests.find(
      (r) => r.email.toLowerCase() === classification.normalized.emailNormalized || r.phone === classification.normalized.phone
    );
    if (!alreadyPending) {
      const resolvedCategory = resolveSellerCategory(category || 'Fast Food & Momos', customCategory);
      const upiNote = upiUtr
        ? `UPI (${upiApp || 'UPI'} · ₹${upiAmount} · UTR ${upiUtr})`
        : 'UPI verified';
      const vehicleType = req.body?.vehicleType === 'Bike' ? 'Bike' : 'Toto';
      const vehicleNumber = String(req.body?.vehicleNumber || '').trim().toUpperCase();

      const newReq: PendingPartnerRequest =
        requestedRole === 'seller'
          ? {
              id: `req-${Date.now()}`,
              name: classification.normalized.name,
              phone: classification.normalized.phone,
              email: classification.normalized.email,
              role: 'seller',
              shopName,
              category: category || 'Fast Food & Momos',
              customCategory: category === 'Others' ? customCategory : undefined,
              shopPhoto,
              ownerPhoto,
              upiId,
              upiVerified: true,
              termsAcceptedAt: termsAcceptedAt || new Date().toISOString(),
              note: `Shop: ${shopName} (${resolvedCategory}) • Photos, T&C & ${upiNote}`,
              submittedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            }
          : {
              id: `req-${Date.now()}`,
              name: classification.normalized.name,
              phone: classification.normalized.phone,
              email: classification.normalized.email,
              role: 'rider',
              vehicleType,
              vehicleNumber,
              depositRequired: vehicleType === 'Bike' ? 1000 : 500,
              upiId,
              upiVerified: true,
              termsAcceptedAt: termsAcceptedAt || new Date().toISOString(),
              note: `${vehicleType} (${vehicleNumber}) • ₹${vehicleType === 'Bike' ? 1000 : 500} deposit • T&C & ${upiNote}`,
              submittedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            };
      store.pendingRequests.unshift(newReq);
    }
  }

  const newUser: BazarUser = {
    id: `u-${Date.now()}`,
    name: classification.normalized.name,
    phone: classification.normalized.phone,
    email: classification.normalized.email,
    role: 'customer',
    pinHash: classification.normalized.pin ? hashPasscode(classification.normalized.pin) : undefined,
    emailVerified: false,
    pendingPartnerRole:
      requestedRole === 'seller' || requestedRole === 'rider' ? requestedRole : undefined,
    savedAddresses: [...DEFAULT_SAVED_ADDRESSES],
    upiId: upiId || undefined,
    upiVerified: upiVerified || undefined,
    permissions: { shopping: true, rides: true, seller: false, rider: false },
  };
  store.users.push(newUser);
  store.seenAuthEntries.push({
    name: classification.normalized.name,
    phone: classification.normalized.phone,
    email: classification.normalized.email,
    nameNormalized: classification.normalized.nameNormalized,
    phoneNormalized: classification.normalized.phoneNormalized,
    emailNormalized: classification.normalized.emailNormalized,
    firstSeenAt: new Date().toISOString(),
  });
  saveStore(store);

  const sessionUser = toSessionUser(newUser);
  const token = signSessionToken(sessionUser);
  res.status(201).json({
    status: 'new_user_created',
    isNewUser: true,
    token,
    user: sessionUser,
  });
});

// Smart First-Time Direct Login vs Repeat Entry -> Create Account Redirect (kept for compatibility)
app.post('/api/auth/smart-entry', (req, res) => {
  const evaluation = evaluateSmartAuthEntry(
    {
      name: String(req.body?.name || ''),
      phone: String(req.body?.phone || ''),
      email: String(req.body?.email || ''),
    },
    store.seenAuthEntries
  );

  if (!evaluation.valid) {
    res.status(400).json({ error: evaluation.error || 'Please enter valid name, 10-digit phone, and email.' });
    return;
  }

  if (evaluation.action === 'redirect_create_account') {
    res.json({
      action: 'redirect_create_account',
      firstTime: false,
      message: 'These details were already used once. Sending you to Create Account.',
      prefill: {
        name: evaluation.normalized.name,
        phone: evaluation.normalized.phone,
        email: evaluation.normalized.email,
      },
    });
    return;
  }

  store.seenAuthEntries.push({
    ...evaluation.normalized,
    firstSeenAt: new Date().toISOString(),
  });

  let userRecord = store.users.find(
    (u) =>
      u.email.toLowerCase() === evaluation.normalized.emailNormalized ||
      u.phone.replace(/\D/g, '') === evaluation.normalized.phoneNormalized
  );

  if (!userRecord) {
    userRecord = {
      id: `u-${Date.now()}`,
      name: evaluation.normalized.name,
      phone: evaluation.normalized.phone,
      email: evaluation.normalized.email,
      role: 'customer',
      emailVerified: false,
      savedAddresses: [...DEFAULT_SAVED_ADDRESSES],
      permissions: { shopping: true, rides: true, seller: false, rider: false },
    };
    store.users.push(userRecord);
  } else {
    userRecord.name = evaluation.normalized.name;
    userRecord.phone = evaluation.normalized.phone;
    userRecord.email = evaluation.normalized.email;
    if (!userRecord.savedAddresses || userRecord.savedAddresses.length === 0) {
      userRecord.savedAddresses = [...DEFAULT_SAVED_ADDRESSES];
    }
  }

  saveStore(store);

  const sessionUser: SessionUser = { ...userRecord, isSuperAdmin: false };
  const token = signSessionToken(sessionUser);
  res.json({
    action: 'direct_login',
    firstTime: true,
    token,
    user: sessionUser,
  });
});

// Firebase Auth Sign-Up (immediate dashboard entry; verification email sent in background)
app.post('/api/auth/firebase-signup', async (req, res) => {
  try {
    const idToken = String(req.body?.idToken || '').trim();
    if (!idToken) {
      res.status(400).json({ error: 'Firebase authentication token is required.' });
      return;
    }
    const verified = await verifyFirebaseIdToken(idToken);
    const email = (verified.email || String(req.body?.email || '').trim()).toLowerCase();
    const rawName = String(req.body?.name || verified.name || '').trim();
    const name = rawName || (email ? email.split('@')[0] : '');
    const phone = String(req.body?.phone || '').replace(/\D/g, '');
    const rawPin = String(req.body?.pin || '').trim();
    const pin = validateSixDigitPin(rawPin) ? rawPin : '';
    const roleRaw = String(req.body?.role || 'customer');
    const role: 'customer' | 'seller' | 'rider' =
      roleRaw === 'seller' ? 'seller' : roleRaw === 'rider' ? 'rider' : 'customer';

    if (!name || !email) {
      res.status(400).json({ error: 'Valid email address is required for Firebase login.' });
      return;
    }
    if ((role === 'seller' || role === 'rider') && phone.length !== 10) {
      res.status(400).json({ error: 'Full name, 10-digit mobile number, and email are required for partners.' });
      return;
    }

    const shopName = String(req.body?.shopName || '').trim();
    const category = String(req.body?.category || '').trim();
    const customCategory = String(req.body?.customCategory || '').trim();
    const shopPhoto =
      typeof req.body?.shopPhoto === 'string' && req.body.shopPhoto.startsWith('data:image/')
        ? req.body.shopPhoto
        : '';
    const ownerPhoto =
      typeof req.body?.ownerPhoto === 'string' && req.body.ownerPhoto.startsWith('data:image/')
        ? req.body.ownerPhoto
        : '';
    const termsAcceptedAt = String(req.body?.termsAcceptedAt || '').trim();
    const upiUtr = String(req.body?.upiUtr || '').trim().toUpperCase();
    const upiApp = String(req.body?.upiApp || '').trim();
    const upiAmount = Math.max(1, Math.round(Number(req.body?.upiAmount) || 1));
    const upiCheck = validateUpiId(String(req.body?.upiId || ''));
    const upiId = upiCheck.normalized;
    const upiVerified = Boolean(req.body?.upiVerified) || upiCheck.valid;

    if (role === 'seller' || role === 'rider') {
      if (!upiVerified || !upiCheck.valid) {
        res.status(400).json({ error: upiCheck.error || 'Connect your UPI ID before submitting.' });
        return;
      }
      if (upiUtr && !validateUtrReference(upiUtr)) {
        res.status(400).json({ error: 'Enter a valid 8–22 character alphanumeric UTR / Reference ID.' });
        return;
      }
      if (!termsAcceptedAt) {
        res.status(400).json({ error: 'Please review and accept the Terms & Conditions.' });
        return;
      }
      if (role === 'seller') {
        if (!shopName) {
          res.status(400).json({ error: 'Shop or restaurant name is required.' });
          return;
        }
        if (category === 'Others' && !customCategory) {
          res.status(400).json({ error: 'Please enter your custom category name.' });
          return;
        }
        if (!shopPhoto || !ownerPhoto) {
          res.status(400).json({ error: 'Both Shop / Restaurant Photo and Owner Live / Profile Photo are required.' });
          return;
        }
      }
      if (role === 'rider' && !String(req.body?.vehicleNumber || '').trim()) {
        res.status(400).json({ error: 'Vehicle number is required.' });
        return;
      }

      const alreadyPending = store.pendingRequests.find(
        (r) => r.email.toLowerCase() === email || r.phone === phone
      );
      if (!alreadyPending) {
        const resolvedCategory = resolveSellerCategory(category || 'Fast Food & Momos', customCategory);
        const upiNote = upiUtr
          ? `UPI (${upiApp || 'UPI'} · ₹${upiAmount} · UTR ${upiUtr})`
          : 'UPI verified';
        const vehicleType = req.body?.vehicleType === 'Bike' ? 'Bike' : 'Toto';
        const vehicleNumber = String(req.body?.vehicleNumber || '').trim().toUpperCase();

        const newReq: PendingPartnerRequest =
          role === 'seller'
            ? {
                id: `req-${Date.now()}`,
                name,
                phone,
                email,
                role: 'seller',
                shopName,
                category: category || 'Fast Food & Momos',
                customCategory: category === 'Others' ? customCategory : undefined,
                shopPhoto,
                ownerPhoto,
                upiId,
                upiVerified: true,
                termsAcceptedAt: termsAcceptedAt || new Date().toISOString(),
                note: `Shop: ${shopName} (${resolvedCategory}) • Photos, T&C & ${upiNote}`,
                submittedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
              }
            : {
                id: `req-${Date.now()}`,
                name,
                phone,
                email,
                role: 'rider',
                vehicleType,
                vehicleNumber,
                depositRequired: vehicleType === 'Bike' ? 1000 : 500,
                upiId,
                upiVerified: true,
                termsAcceptedAt: termsAcceptedAt || new Date().toISOString(),
                note: `${vehicleType} (${vehicleNumber}) • ₹${vehicleType === 'Bike' ? 1000 : 500} deposit • T&C & ${upiNote}`,
                submittedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
              };
        store.pendingRequests.unshift(newReq);
      }
    }

    const isOwner = isOwnerAdminIdentity({ name, phone, email });
    let userRecord = store.users.find((u) => u.email.toLowerCase() === email);
    if (!userRecord) {
      userRecord = {
        id: `u-${Date.now()}`,
        name: isOwner ? OWNER_ADMIN_IDENTITY.name : name,
        phone: isOwner ? OWNER_ADMIN_IDENTITY.phone : phone,
        email,
        role: isOwner ? 'admin' : 'customer',
        pinHash: pin ? hashPasscode(pin) : undefined,
        emailVerified: verified.emailVerified,
        pendingPartnerRole: !isOwner && (role === 'seller' || role === 'rider') ? role : undefined,
        savedAddresses: [...DEFAULT_SAVED_ADDRESSES],
        upiId: upiId || undefined,
        upiVerified: upiVerified || undefined,
        permissions: isOwner
          ? { shopping: true, rides: true, seller: true, rider: true }
          : { shopping: true, rides: true, seller: false, rider: false },
      };
      store.users.push(userRecord);
    } else {
      userRecord.name = rawName || userRecord.name || name;
      userRecord.phone = phone.length === 10 ? phone : userRecord.phone;
      userRecord.emailVerified = verified.emailVerified;
      if (pin) {
        userRecord.pinHash = hashPasscode(pin);
      }
      if (isOwner) {
        userRecord.role = 'admin';
        userRecord.permissions = { shopping: true, rides: true, seller: true, rider: true };
      } else if (role === 'seller' || role === 'rider') {
        userRecord.pendingPartnerRole = role;
      }
      if (!userRecord.savedAddresses || userRecord.savedAddresses.length === 0) {
        userRecord.savedAddresses = [...DEFAULT_SAVED_ADDRESSES];
      }
    }

    if (phone.length === 10) {
      const seenEval = evaluateSmartAuthEntry({ name, phone, email }, store.seenAuthEntries);
      if (seenEval.valid && seenEval.isFirstTime) {
        store.seenAuthEntries.push({
          ...seenEval.normalized,
          firstSeenAt: new Date().toISOString(),
        });
      }
    }

    saveStore(store);
    const sessionUser = toSessionUser(userRecord, isOwner);
    const token = signSessionToken(sessionUser);
    res.status(201).json({
      token,
      user: sessionUser,
      emailVerified: verified.emailVerified,
      pendingPartnerRole: userRecord.pendingPartnerRole,
    });
  } catch (err) {
    res.status(401).json({ error: err instanceof Error ? err.message : 'Unable to register Firebase user.' });
  }
});

// Firebase Auth Direct Login (immediate dashboard entry; emailVerified synced into Settings badge)
app.post('/api/auth/firebase-login', async (req, res) => {
  try {
    const idToken = String(req.body?.idToken || '').trim();
    if (!idToken) {
      res.status(400).json({ error: 'Firebase ID token is required.' });
      return;
    }

    const verified = await verifyFirebaseIdToken(idToken);
    const email = verified.email;
    const bodyName = String(req.body?.name || '').trim();
    const bodyPhone = String(req.body?.phone || '').replace(/\D/g, '');
    const rawPin = String(req.body?.pin || '').trim();
    const pin = validateSixDigitPin(rawPin) ? rawPin : '';
    const isOwner = isOwnerAdminIdentity({
      name: bodyName || verified.name,
      phone: bodyPhone,
      email,
    });
    const draftIdx = store.pendingFirebaseSignups.findIndex(
      (s) => s.uid === verified.uid || s.email === email
    );
    const draft = draftIdx >= 0 ? store.pendingFirebaseSignups.splice(draftIdx, 1)[0] : null;

    let userRecord = store.users.find((u) => u.email.toLowerCase() === email);

    if (!userRecord && draft && (draft.role === 'seller' || draft.role === 'rider')) {
      const alreadyPending = store.pendingRequests.find(
        (r) => r.email.toLowerCase() === email || r.phone === draft.phone
      );
      if (!alreadyPending) {
        const resolvedCategory = resolveSellerCategory(
          draft.category || 'Fast Food & Momos',
          draft.customCategory
        );
        const upiNote = draft.upiUtr
          ? `UPI (${draft.upiApp || 'UPI'} · ₹${draft.upiAmount || 1} · UTR ${draft.upiUtr})`
          : 'UPI verified';
        const vehicleType = draft.vehicleType === 'Bike' ? 'Bike' : 'Toto';
        const newReq: PendingPartnerRequest =
          draft.role === 'seller'
            ? {
                id: `req-${Date.now()}`,
                name: draft.name,
                phone: draft.phone,
                email,
                role: 'seller',
                shopName: draft.shopName,
                category: draft.category || 'Fast Food & Momos',
                customCategory: draft.customCategory,
                shopPhoto: draft.shopPhoto,
                ownerPhoto: draft.ownerPhoto,
                upiId: draft.upiId || '',
                upiVerified: Boolean(draft.upiVerified),
                termsAcceptedAt: draft.termsAcceptedAt,
                note: `Shop: ${draft.shopName} (${resolvedCategory}) • Photos, T&C & ${upiNote}`,
                submittedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
              }
            : {
                id: `req-${Date.now()}`,
                name: draft.name,
                phone: draft.phone,
                email,
                role: 'rider',
                vehicleType,
                vehicleNumber: draft.vehicleNumber || '',
                depositRequired: vehicleType === 'Bike' ? 1000 : 500,
                upiId: draft.upiId || '',
                upiVerified: Boolean(draft.upiVerified),
                termsAcceptedAt: draft.termsAcceptedAt,
                note: `${vehicleType} (${draft.vehicleNumber}) • ₹${vehicleType === 'Bike' ? 1000 : 500} deposit • T&C & ${upiNote}`,
                submittedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
              };
        store.pendingRequests.unshift(newReq);
      }
    }

    if (!userRecord) {
      userRecord = {
        id: `u-${Date.now()}`,
        name: isOwner
          ? OWNER_ADMIN_IDENTITY.name
          : bodyName || draft?.name || verified.name || email.split('@')[0],
        phone: isOwner
          ? OWNER_ADMIN_IDENTITY.phone
          : bodyPhone.length === 10
            ? bodyPhone
            : draft?.phone || '',
        email,
        role: isOwner ? 'admin' : 'customer',
        pinHash: pin ? hashPasscode(pin) : undefined,
        emailVerified: verified.emailVerified,
        pendingPartnerRole:
          !isOwner && draft && (draft.role === 'seller' || draft.role === 'rider')
            ? draft.role
            : undefined,
        savedAddresses: [...DEFAULT_SAVED_ADDRESSES],
        permissions: isOwner
          ? { shopping: true, rides: true, seller: true, rider: true }
          : { shopping: true, rides: true, seller: false, rider: false },
      };
      store.users.push(userRecord);
    } else {
      userRecord.emailVerified = verified.emailVerified;
      if (bodyName && !userRecord.name) userRecord.name = bodyName;
      if (bodyPhone.length === 10 && !userRecord.phone) userRecord.phone = bodyPhone;
      if (pin) userRecord.pinHash = hashPasscode(pin);
      if (isOwner) {
        userRecord.role = 'admin';
        userRecord.permissions = { shopping: true, rides: true, seller: true, rider: true };
      }
      if (!userRecord.savedAddresses || userRecord.savedAddresses.length === 0) {
        userRecord.savedAddresses = [...DEFAULT_SAVED_ADDRESSES];
      }
    }

    saveStore(store);

    const sessionUser = toSessionUser(userRecord, isOwner);
    const token = signSessionToken(sessionUser);
    res.json({ token, user: sessionUser });
  } catch (err) {
    res.status(401).json({ error: err instanceof Error ? err.message : 'Firebase login failed.' });
  }
});

// Sync Firebase Email Verification status from Settings panel
app.post('/api/auth/sync-verification', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const idToken = String(req.body?.idToken || '').trim();
    if (!idToken) {
      res.status(400).json({ error: 'Firebase token is required to sync verification status.' });
      return;
    }
    const verified = await verifyFirebaseIdToken(idToken);
    if (verified.email !== req.sessionUser!.email.toLowerCase()) {
      res.status(403).json({ error: 'Email mismatch with active session.' });
      return;
    }
    const user = store.users.find((u) => u.id === req.sessionUser!.id);
    if (user) {
      user.emailVerified = verified.emailVerified;
      saveStore(store);
    }
    const updatedUser: SessionUser = {
      ...(user || req.sessionUser!),
      emailVerified: verified.emailVerified,
      isSuperAdmin: req.sessionUser!.isSuperAdmin,
    };
    const token = signSessionToken(updatedUser);
    res.json({ emailVerified: verified.emailVerified, user: updatedUser, token });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to sync verification status.' });
  }
});

// Update signed-in user profile, personal UPI ID, and saved addresses
app.patch('/api/user/profile', requireAuth, (req: AuthedRequest, res) => {
  const session = req.sessionUser!;
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : undefined;
  const rawUpi = typeof req.body?.upiId === 'string' ? req.body.upiId.trim() : undefined;
  let normalizedUpi: string | undefined;
  if (rawUpi !== undefined && rawUpi !== '') {
    const upiCheck = validateUpiId(rawUpi);
    if (!upiCheck.valid) {
      res.status(400).json({ error: upiCheck.error || 'Enter a valid UPI ID such as yourname@bank.' });
      return;
    }
    normalizedUpi = upiCheck.normalized;
  } else if (rawUpi === '') {
    normalizedUpi = '';
  }

  const savedAddresses = Array.isArray(req.body?.savedAddresses)
    ? req.body.savedAddresses
        .map((a: unknown) => String(a || '').trim())
        .filter((a: string) => a.length > 0)
        .slice(0, 8)
    : undefined;

  const user = store.users.find((u) => u.id === session.id);
  if (user) {
    if (name) user.name = name;
    if (normalizedUpi !== undefined) {
      user.upiId = normalizedUpi || undefined;
      user.upiVerified = Boolean(normalizedUpi);
    }
    if (savedAddresses !== undefined) {
      user.savedAddresses = savedAddresses;
    }
    saveStore(store);
  }

  const updated: SessionUser = {
    ...(user || session),
    name: name || session.name,
    upiId: normalizedUpi !== undefined ? normalizedUpi || undefined : session.upiId,
    upiVerified: normalizedUpi !== undefined ? Boolean(normalizedUpi) : session.upiVerified,
    savedAddresses: savedAddresses !== undefined ? savedAddresses : session.savedAddresses,
    isSuperAdmin: session.isSuperAdmin,
  };
  const token = signSessionToken(updated);
  res.json({ user: updated, token });
});

// Admin Auth Status & First-Run Claim / Login (Server-verified only)
app.get('/api/admin/status', (_req, res) => {
  const envConfigured = Boolean((process.env.ADMIN_PASSCODE || '').trim());
  const claimed = envConfigured || Boolean(store.adminCredentialHash);
  res.json({ claimed, envConfigured });
});

app.post('/api/admin/claim', (req, res) => {
  const envPass = (process.env.ADMIN_PASSCODE || '').trim();
  if (envPass || store.adminCredentialHash) {
    res.status(409).json({ error: 'Admin passcode is already configured.' });
    return;
  }
  const passcode = String(req.body?.passcode || '').trim();
  const name = String(req.body?.name || 'Admin').trim();
  if (passcode.length < 6) {
    res.status(400).json({ error: 'Choose an Admin passcode of at least 6 characters.' });
    return;
  }
  store.adminCredentialHash = hashPasscode(passcode);
  saveStore(store);

  const adminUser: SessionUser = {
    id: 'super-admin',
    name,
    phone: 'Admin',
    email: 'admin@a2zbazar.local',
    role: 'admin',
    isSuperAdmin: true,
    permissions: { shopping: true, rides: true, seller: true, rider: true },
  };
  const token = signSessionToken(adminUser);
  res.json({ token, user: adminUser });
});

app.post('/api/admin/login', (req, res) => {
  const passcode = String(req.body?.passcode || '').trim();
  const name = String(req.body?.name || 'Super Admin').trim();
  const envPass = (process.env.ADMIN_PASSCODE || '').trim();

  let valid = false;
  if (envPass) {
    const a = Buffer.from(passcode);
    const b = Buffer.from(envPass);
    valid = a.length === b.length && crypto.timingSafeEqual(a, b);
  } else if (store.adminCredentialHash) {
    valid = verifyPasscodeHash(passcode, store.adminCredentialHash);
  }

  if (!valid) {
    res.status(401).json({ error: 'Incorrect Admin passcode.' });
    return;
  }

  const adminUser: SessionUser = {
    id: 'super-admin',
    name,
    phone: 'Admin',
    email: 'admin@a2zbazar.local',
    role: 'admin',
    isSuperAdmin: true,
    permissions: { shopping: true, rides: true, seller: true, rider: true },
  };
  const token = signSessionToken(adminUser);
  res.json({ token, user: adminUser });
});

// Place Shopping / Food Order
app.post('/api/orders', requireAuth, (req: AuthedRequest, res) => {
  const user = req.sessionUser!;
  if (!store.settings.shopOpen) {
    res.status(400).json({ error: 'Stores are currently closed for new orders.' });
    return;
  }

  const itemsInput = Array.isArray(req.body?.items) ? req.body.items : [];
  if (itemsInput.length === 0) {
    res.status(400).json({ error: 'Your cart is empty.' });
    return;
  }

  const deliveryAddress = String(req.body?.deliveryAddress || '').trim();
  const landmark = String(req.body?.landmark || '').trim();
  const paymentMethod: OrderPaymentMethod = req.body?.paymentMethod === 'UPI' ? 'UPI' : 'COD';
  const promoCode = String(req.body?.promoCode || '').trim().toUpperCase();
  const upiUtr = String(req.body?.upiUtr || '').trim().toUpperCase();
  const upiApp = String(req.body?.upiApp || '').trim();
  const upiId = String(req.body?.upiId || '').trim();

  if (!deliveryAddress) {
    res.status(400).json({ error: 'Delivery address in Birpara is required.' });
    return;
  }
  if (paymentMethod === 'UPI' && upiUtr && !validateUtrReference(upiUtr)) {
    res.status(400).json({ error: 'Enter a valid 8–22 character alphanumeric UPI UTR / Reference ID.' });
    return;
  }

  // Recompute pricing server-side from catalog prices
  const verifiedCart = [];
  for (const row of itemsInput) {
    const prod = store.products.find((p) => p.id === row.productId);
    const qty = Math.max(1, Math.min(50, Math.round(Number(row.qty) || 0)));
    if (!prod || !prod.inStock) {
      res.status(400).json({ error: 'One or more items in your cart are unavailable.' });
      return;
    }
    const matchedVariant = prod.variants?.find((v) => v.label === row.variantLabel);
    const unitPrice = matchedVariant ? matchedVariant.price : prod.price;
    verifiedCart.push({
      productId: prod.id,
      name: prod.name,
      shopName: prod.shopName,
      category: prod.category,
      variantLabel: matchedVariant ? matchedVariant.label : prod.variantLabel || 'Standard',
      unitPrice,
      qty,
      emoji: prod.emoji,
    });
  }

  const totals = calculateCartTotals(verifiedCart, store.settings, promoCode, store.promos);
  if (!totals.meetsMinimum) {
    res.status(400).json({
      error: `Minimum order is ₹${store.settings.minOrderAmount}. Add ₹${totals.amountNeededForMin} more.`,
    });
    return;
  }

  const otp = Math.floor(1000 + Math.random() * 9000).toString();
  const orderId = `A2Z-${Math.floor(1000 + Math.random() * 9000)}`;
  const createdAt = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const newOrder: OrderRecord = {
    id: orderId,
    kind: 'marketplace',
    type: 'Delivery',
    customerName: user.name,
    customerPhone: user.phone,
    summary: verifiedCart.map((i) => `${i.name} (${i.variantLabel} × ${i.qty})`).join(', '),
    deliveryAddress,
    landmark,
    paymentMethod,
    upiUtr: paymentMethod === 'UPI' && upiUtr ? upiUtr : undefined,
    upiApp: paymentMethod === 'UPI' && upiApp ? upiApp : undefined,
    upiId: paymentMethod === 'UPI' && upiId ? upiId : undefined,
    subtotal: totals.subtotal,
    deliveryFee: totals.deliveryFee,
    platformFee: totals.platformFee,
    discountAmount: totals.discountAmount,
    promoCode: totals.appliedPromo || undefined,
    grossAmount: totals.total,
    settlementAccount: { ...store.settings.ownerSettlement },
    status: 'Placed',
    riderName: store.incomingRider.name,
    riderVehicle: store.incomingRider.vehicle,
    deliveryOtp: otp,
    otpVerified: false,
    createdAt,
  };

  store.orders.unshift(newOrder);
  store.settlementRecords.unshift(
    buildSettlementRecord({
      orderId,
      kind: 'marketplace',
      paymentMethod,
      grossAmount: totals.total,
      platformFee: totals.platformFee,
      deliveryOtp: paymentMethod === 'COD' ? otp : undefined,
      upiUtr: paymentMethod === 'UPI' ? upiUtr : undefined,
      upiApp: paymentMethod === 'UPI' ? upiApp : undefined,
      ownerSettlement: store.settings.ownerSettlement,
      createdAt,
    })
  );
  saveStore(store);
  res.status(201).json({ order: newOrder });
});

// Book Ride or Quick Parcel Delivery
app.post('/api/rides', requireAuth, (req: AuthedRequest, res) => {
  const user = req.sessionUser!;
  const service = String(req.body?.service || 'Shared Toto') as RideServiceType;
  const zone = req.body?.zone === 'outside' ? 'outside' : 'inside';
  const km = Math.max(1, Math.min(200, Math.round(Number(req.body?.distanceKm) || 1)));
  const pickup = String(req.body?.pickup || '').trim();
  const drop = String(req.body?.drop || '').trim();
  const receiverName = String(req.body?.receiverName || '').trim();
  const receiverPhone = String(req.body?.receiverPhone || '').trim();
  const paymentMethod: OrderPaymentMethod = req.body?.paymentMethod === 'UPI' ? 'UPI' : 'COD';
  const upiUtr = String(req.body?.upiUtr || '').trim().toUpperCase();
  const upiApp = String(req.body?.upiApp || '').trim();
  const upiId = String(req.body?.upiId || '').trim();

  if (!pickup || !drop) {
    res.status(400).json({ error: 'Pickup and drop points are required.' });
    return;
  }
  if (service === 'Quick Parcel Delivery' && (!receiverName || receiverPhone.replace(/\D/g, '').length < 10)) {
    res.status(400).json({ error: 'Receiver name and 10-digit mobile number are required for Parcel Delivery.' });
    return;
  }
  if (paymentMethod === 'UPI' && upiUtr && !validateUtrReference(upiUtr)) {
    res.status(400).json({ error: 'Enter a valid 8–22 character alphanumeric UPI UTR / Reference ID.' });
    return;
  }

  const fareResult = calculateRideFare(service, zone, km, store.settings);
  const platformFee = Math.max(0, Math.round(Number(store.settings.platformFee) || 0));
  const totalAmount = fareResult.fare + platformFee;
  const otp = Math.floor(1000 + Math.random() * 9000).toString();
  const zoneLabel = zone === 'inside' ? 'Inside Birpara' : 'Outside Birpara';
  const rideId = `RIDE-${Math.floor(1000 + Math.random() * 9000)}`;
  const createdAt = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  const newRide: OrderRecord = {
    id: rideId,
    kind: 'ride',
    type: service,
    customerName: user.name,
    customerPhone: user.phone,
    summary: `${service} (${zoneLabel}, ${km} km): ${pickup} → ${drop}`,
    deliveryAddress: drop,
    landmark: `Pickup: ${pickup}`,
    receiverName: receiverName || undefined,
    receiverPhone: receiverPhone || undefined,
    paymentMethod,
    upiUtr: paymentMethod === 'UPI' && upiUtr ? upiUtr : undefined,
    upiApp: paymentMethod === 'UPI' && upiApp ? upiApp : undefined,
    upiId: paymentMethod === 'UPI' && upiId ? upiId : undefined,
    subtotal: fareResult.fare,
    deliveryFee: 0,
    platformFee,
    discountAmount: 0,
    grossAmount: totalAmount,
    settlementAccount: { ...store.settings.ownerSettlement },
    status: 'Rider Assigned',
    riderName: store.incomingRider.name,
    riderVehicle: store.incomingRider.vehicle,
    deliveryOtp: otp,
    otpVerified: false,
    createdAt,
  };

  store.orders.unshift(newRide);
  store.settlementRecords.unshift(
    buildSettlementRecord({
      orderId: rideId,
      kind: 'ride',
      paymentMethod,
      grossAmount: totalAmount,
      platformFee,
      deliveryOtp: paymentMethod === 'COD' ? otp : undefined,
      upiUtr: paymentMethod === 'UPI' ? upiUtr : undefined,
      upiApp: paymentMethod === 'UPI' ? upiApp : undefined,
      ownerSettlement: store.settings.ownerSettlement,
      createdAt,
    })
  );
  saveStore(store);
  res.status(201).json({ order: newRide });
});

// Customer cancel before dispatch
app.patch('/api/orders/:id/cancel', requireAuth, (req: AuthedRequest, res) => {
  const ord = store.orders.find((o) => o.id === req.params.id);
  if (!ord) {
    res.status(404).json({ error: 'Order not found.' });
    return;
  }
  if (ord.status !== 'Placed' && ord.status !== 'Accepted' && ord.status !== 'Rider Assigned') {
    res.status(400).json({ error: 'Order can no longer be cancelled after dispatch.' });
    return;
  }
  ord.status = 'Cancelled';
  saveStore(store);
  res.json({ order: ord });
});

// Customer post-delivery rating
app.post('/api/orders/:id/rate', requireAuth, (req: AuthedRequest, res) => {
  const ord = store.orders.find((o) => o.id === req.params.id);
  if (!ord) {
    res.status(404).json({ error: 'Order not found.' });
    return;
  }
  if (!ord.otpVerified && ord.status !== 'Delivered') {
    res.status(400).json({ error: 'You can rate an order after delivery is completed.' });
    return;
  }
  const rating = Math.max(1, Math.min(5, Math.round(Number(req.body?.rating) || 5)));
  const note = String(req.body?.note || '').trim().slice(0, 200);
  ord.rating = rating;
  ord.ratingNote = note;
  saveStore(store);
  res.json({ order: ord });
});

// Instant UPI ID Connection (Any UPI App, No Forced Test Payment)
app.post('/api/upi/connect', requireAuth, (req: AuthedRequest, res) => {
  const upiCheck = validateUpiId(String(req.body?.upiId || ''));
  if (!upiCheck.valid) {
    res.status(400).json({ error: upiCheck.error || 'Enter a valid UPI ID such as yourname@bank.' });
    return;
  }

  const appName = String(req.body?.appName || upiCheck.appLabel || 'Any UPI App')
    .trim()
    .slice(0, 40);

  const user = store.users.find((u) => u.id === req.sessionUser!.id);
  if (user) {
    user.upiId = upiCheck.normalized;
    user.upiVerified = true;
    saveStore(store);
  }

  const updatedSession: SessionUser = user
    ? toSessionUser(user)
    : {
        ...req.sessionUser!,
        upiId: upiCheck.normalized,
        upiVerified: true,
      };
  const token = signSessionToken(updatedSession);

  res.json({
    connected: true,
    upiId: upiCheck.normalized,
    handle: upiCheck.handle,
    appName,
    user: updatedSession,
    token,
  });
});

// Direct UPI Payment Recording & Optional UTR Confirmation
app.post('/api/upi/verify', requireAuth, (req: AuthedRequest, res) => {
  const upiCheck = validateUpiId(String(req.body?.upiId || ''));
  const appName = String(req.body?.appName || upiCheck.appLabel || 'Any UPI App')
    .trim()
    .slice(0, 40);
  const amount = Math.max(0, Math.min(100000, Math.round(Number(req.body?.amount) || 0)));
  const utr = String(req.body?.utr || '').trim().toUpperCase();

  if (!upiCheck.valid) {
    res.status(400).json({ error: upiCheck.error || 'Enter a valid UPI ID such as yourname@bank.' });
    return;
  }
  if (utr && !validateUtrReference(utr)) {
    res.status(400).json({ error: 'Enter a valid 8–22 character alphanumeric UTR / Reference ID.' });
    return;
  }

  const upiId = upiCheck.normalized;
  const user = store.users.find((u) => u.id === req.sessionUser!.id);
  const paymentRecord: UpiPaymentRecord | null = utr
    ? {
        upiId,
        appName,
        amount: Math.max(1, amount),
        utr,
        verifiedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      }
    : null;

  if (user) {
    user.upiId = upiId;
    user.upiVerified = true;
    if (paymentRecord) {
      user.upiPayments = [paymentRecord, ...(user.upiPayments || [])].slice(0, 10);
    }
  }

  if (paymentRecord) {
    store.settlementRecords.unshift(
      buildSettlementRecord({
        orderId: `UPI-${Date.now().toString().slice(-5)}`,
        kind: 'upi_verification',
        paymentMethod: 'UPI',
        grossAmount: paymentRecord.amount,
        platformFee: 0,
        upiUtr: utr,
        upiApp: appName,
        ownerSettlement: store.settings.ownerSettlement,
        createdAt: paymentRecord.verifiedAt,
      })
    );
  }

  saveStore(store);
  res.json({
    connected: true,
    upiId,
    payment: paymentRecord,
    payments: user?.upiPayments || (paymentRecord ? [paymentRecord] : []),
    verifiedAt: paymentRecord?.verifiedAt || new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
  });
});

// Support log & WhatsApp route
app.post('/api/support', (req, res) => {
  const sender = String(req.body?.sender || 'A2Z Bazar Visitor').trim().slice(0, 60);
  const message = String(req.body?.message || 'Hello A2Z Bazar Support!').trim().slice(0, 400);
  store.supportLogs.unshift({
    id: `sup-${Date.now()}`,
    sender,
    message,
    time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
  });
  saveStore(store);
  const route = store.settings.supportPhone.replace(/\D/g, '');
  const waUrl = route
    ? `https://wa.me/91${route}?text=${encodeURIComponent(message)}`
    : store.settings.channelUrl;
  res.json({ ok: true, waUrl, logs: store.supportLogs });
});

// Seller endpoints
app.post('/api/seller/products', requireAuth, requireRole(['seller', 'admin']), (req, res) => {
  const name = String(req.body?.name || '').trim();
  const shopName = String(req.body?.shopName || 'Partner Store Birpara').trim();
  const rawCategory = String(req.body?.category || 'Fast Food & Momos').trim();
  const customCategory = String(req.body?.customCategory || '').trim();
  const category = resolveSellerCategory(rawCategory, customCategory) as ProductCategory;
  const price = Math.max(1, Math.round(Number(req.body?.price) || 0));
  const variantLabel = String(req.body?.variantLabel || 'Standard').trim();
  const isVeg = req.body?.isVeg !== false;
  const emoji = String(req.body?.emoji || '🛍️').slice(0, 4);
  const imageUrl = typeof req.body?.imageUrl === 'string' && req.body.imageUrl.startsWith('data:image/')
    ? req.body.imageUrl
    : undefined;

  if (!name || price < 1) {
    res.status(400).json({ error: 'Product name and valid price are required.' });
    return;
  }
  if (rawCategory === 'Others' && !customCategory) {
    res.status(400).json({ error: 'Please enter a custom category name.' });
    return;
  }

  const item: Product = {
    id: `item-${Date.now()}`,
    name,
    shopName,
    category,
    price,
    variantLabel,
    isVeg,
    inStock: true,
    rating: '4.8',
    eta: '30 mins',
    emoji,
    imageUrl,
  };
  store.products.unshift(item);
  saveStore(store);
  res.status(201).json({ product: item });
});

app.patch('/api/seller/products/:id', requireAuth, requireRole(['seller', 'admin']), (req, res) => {
  const prod = store.products.find((p) => p.id === req.params.id);
  if (!prod) {
    res.status(404).json({ error: 'Product not found.' });
    return;
  }
  if (typeof req.body?.price === 'number' && req.body.price > 0) {
    prod.price = Math.round(req.body.price);
  }
  if (typeof req.body?.inStock === 'boolean') {
    prod.inStock = req.body.inStock;
  }
  if (typeof req.body?.name === 'string' && req.body.name.trim()) {
    prod.name = req.body.name.trim();
  }
  saveStore(store);
  res.json({ product: prod });
});

app.delete('/api/seller/products/:id', requireAuth, requireRole(['seller', 'admin']), (req, res) => {
  const idx = store.products.findIndex((p) => p.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Product not found.' });
    return;
  }
  store.products.splice(idx, 1);
  saveStore(store);
  res.json({ deleted: true });
});

app.patch('/api/seller/shop-status', requireAuth, requireRole(['seller', 'admin']), (req, res) => {
  store.settings.shopOpen = Boolean(req.body?.shopOpen);
  saveStore(store);
  res.json({ shopOpen: store.settings.shopOpen });
});

app.patch('/api/seller/orders/:id/status', requireAuth, requireRole(['seller', 'admin']), (req, res) => {
  const ord = store.orders.find((o) => o.id === req.params.id);
  if (!ord) {
    res.status(404).json({ error: 'Order not found.' });
    return;
  }
  const allowedStatuses: OrderStatus[] = ['Accepted', 'Preparing', 'Ready for Pickup', 'Rejected'];
  const nextStatus = req.body?.status as OrderStatus;
  if (!allowedStatuses.includes(nextStatus)) {
    res.status(400).json({ error: 'Invalid seller order status.' });
    return;
  }
  ord.status = nextStatus;
  if (nextStatus === 'Ready for Pickup') {
    store.incomingRider.status = 'Ready at Counter (Direct Handover)';
  }
  saveStore(store);
  res.json({ order: ord, incomingRider: store.incomingRider });
});

// Gemini AI Menu & Group Photo Scanner (Server-Side Only)
app.post('/api/seller/scan-photo', requireAuth, requireRole(['seller', 'admin']), async (req, res) => {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    res.status(503).json({
      error: 'Gemini API key is not configured in Settings > Secrets. Please add GEMINI_API_KEY to use AI Photo Scan.',
    });
    return;
  }

  const dataUrl = String(req.body?.imageBase64 || '');
  const match = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (!match) {
    res.status(400).json({ error: 'Please upload a valid image file (PNG, JPG, or WebP).' });
    return;
  }

  const mimeType = match[1];
  const base64Data = match[2];

  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: {
        parts: [
          {
            inlineData: {
              mimeType,
              data: base64Data,
            },
          },
          {
            text: 'Inspect this shop shelf, food menu, or product group photo for a local Indian marketplace in Birpara. Extract up to 6 distinct sellable items with realistic INR prices (or the prices visible in the image), choose the closest category from: Fast Food & Momos, Grocery & Ration, Fresh Veg & Fruits, Sweets & Bakery, Cosmetics & Care, Clothing, Electronics, Home & Kitchen.',
          },
        ],
      },
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              name: { type: Type.STRING, description: 'Clear product or dish name' },
              category: { type: Type.STRING, description: 'One of the allowed marketplace categories' },
              price: { type: Type.NUMBER, description: 'Price in Indian Rupees (INR)' },
              variantLabel: { type: Type.STRING, description: 'Pack size or plate portion, e.g. 500g or Full Plate' },
              isVeg: { type: Type.BOOLEAN, description: 'True if vegetarian or non-food retail item' },
            },
          },
        },
      },
    });

    const parsed = JSON.parse((response.text ?? '[]').trim());
    res.json({ items: Array.isArray(parsed) ? parsed : [] });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to analyze image with Gemini AI.';
    res.status(502).json({ error: message });
  }
});

// Google Maps Routes API Server Proxy (avoids browser CORS and supports local Birpara fallback)
app.post('/api/maps/route', async (req, res) => {
  const pickup = String(req.body?.pickup || '').trim();
  const drop = String(req.body?.drop || '').trim();
  const service = String(req.body?.service || 'Shared Toto');

  if (!pickup || !drop) {
    res.status(400).json({ error: 'Pickup and drop points are required.' });
    return;
  }

  const localMetrics = estimateLocalRouteMetrics(pickup, drop);
  const mapsApiKey = (process.env.VITE_GOOGLE_MAPS_API_KEY || process.env.GOOGLE_MAPS_API_KEY || '').trim();

  if (!mapsApiKey) {
    res.json({
      pickup,
      drop,
      zone: localMetrics.zone,
      distanceKm: localMetrics.distanceKm,
      durationMins: localMetrics.durationMins,
      originCoords: localMetrics.originHub
        ? { lat: localMetrics.originHub.lat, lng: localMetrics.originHub.lng }
        : { lat: 26.7167, lng: 89.1333 },
      destinationCoords: localMetrics.destinationHub
        ? { lat: localMetrics.destinationHub.lat, lng: localMetrics.destinationHub.lng }
        : { lat: 26.7078, lng: 89.1389 },
      source: 'local_hub_estimate',
    });
    return;
  }

  const originWaypoint = localMetrics.originHub
    ? { location: { latLng: { latitude: localMetrics.originHub.lat, longitude: localMetrics.originHub.lng } } }
    : { address: `${pickup}, Birpara, Alipurduar, West Bengal, India` };
  const destWaypoint = localMetrics.destinationHub
    ? { location: { latLng: { latitude: localMetrics.destinationHub.lat, longitude: localMetrics.destinationHub.lng } } }
    : { address: `${drop}, Birpara, Alipurduar, West Bengal, India` };

  try {
    const routeRes = await fetch('https://routes.googleapis.com/directions/v2:computeRoutes', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': mapsApiKey,
        'X-Goog-FieldMask': 'routes.distanceMeters,routes.duration,routes.polyline.encodedPolyline',
      },
      body: JSON.stringify({
        origin: originWaypoint,
        destination: destWaypoint,
        travelMode: service === 'Bike Taxi' ? 'TWO_WHEELER' : 'DRIVE',
        regionCode: 'IN',
        languageCode: 'en',
      }),
    });

    if (routeRes.status === 429) {
      res.json({
        pickup,
        drop,
        zone: localMetrics.zone,
        distanceKm: localMetrics.distanceKm,
        durationMins: localMetrics.durationMins,
        originCoords: localMetrics.originHub
          ? { lat: localMetrics.originHub.lat, lng: localMetrics.originHub.lng }
          : undefined,
        destinationCoords: localMetrics.destinationHub
          ? { lat: localMetrics.destinationHub.lat, lng: localMetrics.destinationHub.lng }
          : undefined,
        source: 'local_hub_estimate',
        quotaExceeded: true,
      });
      return;
    }

    const routeJson = (await routeRes.json()) as {
      error?: { status?: string; message?: string };
      routes?: Array<{
        distanceMeters?: number;
        duration?: string;
        polyline?: { encodedPolyline?: string };
      }>;
    };

    const errStatus = String(routeJson?.error?.status || '');
    if (errStatus === 'RESOURCE_EXHAUSTED' || errStatus === 'OVER_QUERY_LIMIT') {
      res.json({
        pickup,
        drop,
        zone: localMetrics.zone,
        distanceKm: localMetrics.distanceKm,
        durationMins: localMetrics.durationMins,
        originCoords: localMetrics.originHub
          ? { lat: localMetrics.originHub.lat, lng: localMetrics.originHub.lng }
          : { lat: 26.7167, lng: 89.1333 },
        destinationCoords: localMetrics.destinationHub
          ? { lat: localMetrics.destinationHub.lat, lng: localMetrics.destinationHub.lng }
          : { lat: 26.7078, lng: 89.1389 },
        source: 'local_hub_estimate',
        quotaExceeded: true,
      });
      return;
    }

    const topRoute = routeJson.routes?.[0];
    if (routeRes.ok && topRoute && typeof topRoute.distanceMeters === 'number') {
      const distanceKm = Math.max(1, Math.round(topRoute.distanceMeters / 1000));
      const secMatch = String(topRoute.duration || '').match(/^(\d+)s$/);
      const durationMins = secMatch
        ? Math.max(4, Math.round(Number(secMatch[1]) / 60))
        : localMetrics.durationMins;
      const computedZone: 'inside' | 'outside' =
        localMetrics.zone === 'outside' || distanceKm > 5 ? 'outside' : 'inside';

      res.json({
        pickup,
        drop,
        zone: computedZone,
        distanceKm,
        durationMins,
        encodedPolyline: topRoute.polyline?.encodedPolyline,
        originCoords: localMetrics.originHub
          ? { lat: localMetrics.originHub.lat, lng: localMetrics.originHub.lng }
          : { lat: 26.7167, lng: 89.1333 },
        destinationCoords: localMetrics.destinationHub
          ? { lat: localMetrics.destinationHub.lat, lng: localMetrics.destinationHub.lng }
          : { lat: 26.7078, lng: 89.1389 },
        source: 'google_routes',
      });
      return;
    }
  } catch {
    // Fall back silently to deterministic local estimate below
  }

  res.json({
    pickup,
    drop,
    zone: localMetrics.zone,
    distanceKm: localMetrics.distanceKm,
    durationMins: localMetrics.durationMins,
    originCoords: localMetrics.originHub
      ? { lat: localMetrics.originHub.lat, lng: localMetrics.originHub.lng }
      : { lat: 26.7167, lng: 89.1333 },
    destinationCoords: localMetrics.destinationHub
      ? { lat: localMetrics.destinationHub.lat, lng: localMetrics.destinationHub.lng }
      : { lat: 26.7078, lng: 89.1389 },
    source: 'local_hub_estimate',
  });
});

function buildLocalLandmarkFallback(query: string): { answer: string; places: MapsGroundingPlace[] } {
  const qLower = query.toLowerCase();
  const matchedHubs = BIRPARA_LOCATION_HUBS.filter(
    (h) =>
      h.name.toLowerCase().includes(qLower) ||
      h.aliases.some((a) => qLower.includes(a) || a.includes(qLower))
  );
  const picks = matchedHubs.length > 0 ? matchedHubs : BIRPARA_LOCATION_HUBS.slice(0, 3);
  return {
    answer: `Showing Birpara & Dooars local hub references for "${query}". You can tap any map hub or type custom Pickup and Drop points directly.`,
    places: picks.map((h) => ({
      title: `${h.name} (${h.zone === 'inside' ? 'Inside Birpara' : 'Outside Birpara'})`,
      uri: `https://www.google.com/maps/search/?api=1&query=${h.lat},${h.lng}`,
    })),
  };
}

// Google Maps Grounding via Gemini 4 Hydrogen (with graceful local Birpara fallback)
app.post('/api/ai/maps-grounding', async (req, res) => {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  const query = String(req.body?.query || '').trim();
  if (!query) {
    res.status(400).json({ error: 'Please enter a local place or landmark query.' });
    return;
  }
  if (!apiKey) {
    res.json(buildLocalLandmarkFallback(query));
    return;
  }

  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `For Birpara, Ethalbari, Gairkata, Telipara, and Dalgaon in Alipurduar (West Bengal, India), answer concisely in 2-3 sentences: ${query}`,
      config: {
        tools: [{ googleMaps: {} }],
        toolConfig: {
          retrievalConfig: {
            latLng: { latitude: 26.7167, longitude: 89.1333 },
          },
        },
      },
    });

    const candidate = response.candidates?.[0] as
      | {
          groundingMetadata?: {
            groundingChunks?: Array<{
              maps?: { title?: string; uri?: string; placeId?: string };
            }>;
          };
        }
      | undefined;

    const chunks = candidate?.groundingMetadata?.groundingChunks || [];
    const places: MapsGroundingPlace[] = chunks
      .filter((c) => c.maps?.uri)
      .map((c) => ({
        title: c.maps?.title || 'View on Google Maps',
        uri: c.maps!.uri!,
        placeId: c.maps?.placeId,
      }));

    res.json({
      answer: (response.text || '').trim() || buildLocalLandmarkFallback(query).answer,
      places: places.length > 0 ? places : buildLocalLandmarkFallback(query).places,
    });
  } catch {
    res.json(buildLocalLandmarkFallback(query));
  }
});

// Smart Search & Match using gemini-embedding-2 (with zero-error fallback)
const catalogEmbeddingCache = new Map<string, number[]>();

app.post('/api/ai/smart-search', async (req, res) => {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  const query = String(req.body?.query || '').trim();
  if (query.length < 2 || !apiKey) {
    res.json({ matches: [], source: 'local_keyword_fallback' });
    return;
  }

  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });

    const activeProducts = store.products.slice(0, 40);
    const missingProducts = activeProducts.filter((p) => {
      const cacheKey = `${p.id}:${p.name}:${p.shopName}:${p.category}`;
      return !catalogEmbeddingCache.has(cacheKey);
    });

    if (missingProducts.length > 0) {
      const prodTexts = missingProducts.map(
        (p) => `${p.name} | ${p.shopName} | ${p.category} | ${p.variantLabel || ''} | ₹${p.price}`
      );
      const batchEmbed = await ai.models.embedContent({
        model: 'gemini-embedding-2',
        contents: prodTexts,
      });
      const embeddings = batchEmbed.embeddings || [];
      missingProducts.forEach((p, idx) => {
        const vec = embeddings[idx]?.values;
        if (Array.isArray(vec) && vec.length > 0) {
          const cacheKey = `${p.id}:${p.name}:${p.shopName}:${p.category}`;
          catalogEmbeddingCache.set(cacheKey, vec);
        }
      });
    }

    const queryEmbed = await ai.models.embedContent({
      model: 'gemini-embedding-2',
      contents: `Local Birpara marketplace search (Hindi/English): ${query}`,
    });
    const queryVec = queryEmbed.embeddings?.[0]?.values || [];
    if (queryVec.length === 0) {
      res.json({ matches: [], source: 'local_keyword_fallback' });
      return;
    }

    const scored = activeProducts
      .map((p) => {
        const cacheKey = `${p.id}:${p.name}:${p.shopName}:${p.category}`;
        const prodVec = catalogEmbeddingCache.get(cacheKey);
        const score = prodVec ? cosineSimilarity(queryVec, prodVec) : 0;
        return { productId: p.id, score };
      })
      .filter((item) => item.score >= 0.42)
      .sort((a, b) => b.score - a.score)
      .slice(0, 12);

    res.json({ matches: scored, source: 'gemini_embedding_2' });
  } catch {
    res.json({ matches: [], source: 'local_keyword_fallback' });
  }
});

function buildCatalogHighlightFallback() {
  const candidates = store.products.filter((p) => p.inStock);
  return candidates
    .slice()
    .sort((a, b) => Number(b.rating || 0) - Number(a.rating || 0))
    .slice(0, 3)
    .map((p, idx) => ({
      id: `pick-${p.id}`,
      productId: p.id,
      title: p.name,
      subtitle: `${p.shopName} · ₹${p.price} · ★ ${p.rating}`,
      badge:
        p.category === 'Fast Food & Momos'
          ? 'Popular Fast Food'
          : idx === 0
            ? 'Top Birpara Store'
            : 'Best Value Deal',
      score: Number(p.rating || 4.8),
      confidence: 1,
      category: p.category,
    }));
}

// Sort, Score & Decide using gemini-decision-1 (with zero-error real catalog fallback)
app.post('/api/ai/store-highlights', async (_req, res) => {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  const candidates = store.products.filter((p) => p.inStock).slice(0, 8);
  if (candidates.length === 0) {
    res.json({ picks: [] });
    return;
  }
  if (!apiKey) {
    res.json({ picks: buildCatalogHighlightFallback(), source: 'catalog_fallback' });
    return;
  }

  try {
    const decisionsAi = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });

    const catalogSnapshot = candidates.map((p, idx) => ({
      index: idx,
      name: p.name,
      shopName: p.shopName,
      category: p.category,
      priceInr: p.price,
      rating: p.rating,
      eta: p.eta,
    }));

    const questions: Record<
      string,
      | { type: 'score'; instructions: string; criteria: string[] }
      | { type: 'choice'; instructions: string; criteria: Record<string, string> }
    > = {};

    candidates.forEach((p, idx) => {
      questions[`score_${idx}`] = {
        type: 'score',
        instructions: `Rate item "${p.name}" from "${p.shopName}" (${p.category}, ₹${p.price}, rating ${p.rating}, ${p.eta}) for Birpara shoppers.`,
        criteria: [
          'Standard everyday catalog listing',
          'Good local value or strong customer rating',
          'Standout top-rated Birpara store item, popular fast food, or best-value deal',
        ],
      };
      questions[`badge_${idx}`] = {
        type: 'choice',
        instructions: `Pick the best highlight badge for "${p.name}" from "${p.shopName}" (${p.category}, ₹${p.price}).`,
        criteria: {
          best_value: 'Affordable everyday value or combo price',
          popular_food: 'Popular Birpara fast food, momos, or sweets pick',
          top_store: 'Top-rated local shop or essential retail item',
        },
      };
    });

    const decisionRes = await decisionsAi.decisions.create({
      model: 'gemini-decision-1',
      input: [
        {
          type: 'text',
          text: `Birpara marketplace in-stock catalog:\n${JSON.stringify(catalogSnapshot)}`,
        },
      ],
      questions,
    });

    if (!decisionRes.answers) {
      res.json({ picks: buildCatalogHighlightFallback(), source: 'catalog_fallback' });
      return;
    }

    const badgeLabels: Record<string, string> = {
      top_store: 'Top Birpara Store',
      popular_food: 'Popular Fast Food',
      best_value: 'Best Value Deal',
    };

    const picks = candidates
      .map((p, idx) => {
        const sAns = decisionRes.answers?.[`score_${idx}`];
        const bAns = decisionRes.answers?.[`badge_${idx}`];
        const rawScore = sAns?.type === 'score' ? sAns.score : 0;
        const confidence = sAns?.type === 'score' ? sAns.confidence : 0;
        const badgeKey = bAns?.type === 'choice' ? bAns.choice : 'top_store';
        return {
          id: `pick-${p.id}`,
          productId: p.id,
          title: p.name,
          subtitle: `${p.shopName} · ₹${p.price} · ★ ${p.rating}`,
          badge: badgeLabels[badgeKey] || 'Top Birpara Pick',
          score: rawScore,
          confidence,
          category: p.category,
        };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, 3);

    res.json({ picks, source: 'gemini_decision_1' });
  } catch {
    res.json({ picks: buildCatalogHighlightFallback(), source: 'catalog_fallback' });
  }
});

// Rider endpoints
app.patch('/api/rider/duty', requireAuth, requireRole(['rider', 'admin']), (req, res) => {
  store.settings.riderOnDuty = Boolean(req.body?.riderOnDuty);
  saveStore(store);
  res.json({ riderOnDuty: store.settings.riderOnDuty });
});

app.patch('/api/rider/orders/:id/status', requireAuth, requireRole(['rider', 'admin']), (req, res) => {
  const ord = store.orders.find((o) => o.id === req.params.id);
  if (!ord) {
    res.status(404).json({ error: 'Task not found.' });
    return;
  }
  const allowed: OrderStatus[] = ['Arrived at Pickup', 'Out for Delivery', 'On Trip'];
  const nextStatus = req.body?.status as OrderStatus;
  if (!allowed.includes(nextStatus)) {
    res.status(400).json({ error: 'Invalid rider status.' });
    return;
  }
  ord.status = nextStatus;
  saveStore(store);
  res.json({ order: ord });
});

app.post('/api/rider/orders/:id/verify-otp', requireAuth, requireRole(['rider', 'admin']), (req, res) => {
  const ord = store.orders.find((o) => o.id === req.params.id);
  if (!ord) {
    res.status(404).json({ error: 'Order not found.' });
    return;
  }
  const otp = String(req.body?.otp || '').trim();
  if (otp !== ord.deliveryOtp) {
    res.status(400).json({ error: 'OTP mismatch. Ask the customer for their 4-digit Delivery OTP.' });
    return;
  }
  ord.otpVerified = true;
  ord.status = 'Delivered';
  saveStore(store);
  res.json({ order: ord });
});

// Admin endpoints (Strict Super Admin only; partner approvals strictly for Sellers & Riders)
app.get('/api/admin/dashboard', requireAuth, requireRole(['admin']), (_req, res) => {
  const partnerPendingRequests = store.pendingRequests.filter(
    (r) => r.role === 'seller' || r.role === 'rider'
  );
  res.json({
    users: sanitizeUsersList(store.users),
    pendingRequests: partnerPendingRequests,
    supportLogs: store.supportLogs,
    promos: store.promos,
    settings: store.settings,
    orders: store.orders,
    products: store.products,
    settlementRecords: store.settlementRecords,
  });
});

app.post('/api/admin/approvals/:id', requireAuth, requireRole(['admin']), (req, res) => {
  const idx = store.pendingRequests.findIndex((r) => r.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Pending request not found.' });
    return;
  }
  const decision = req.body?.decision === 'reject' ? 'reject' : 'approve';
  const reqItem = store.pendingRequests.splice(idx, 1)[0];

  if (decision === 'approve' && (reqItem.role === 'seller' || reqItem.role === 'rider')) {
    const existing = store.users.find(
      (u) =>
        (reqItem.email && u.email.toLowerCase() === reqItem.email.toLowerCase()) ||
        (reqItem.phone && u.phone === reqItem.phone)
    );
    if (existing) {
      existing.role = reqItem.role;
      existing.pendingPartnerRole = undefined;
      existing.permissions = {
        ...existing.permissions,
        seller: reqItem.role === 'seller' ? true : existing.permissions.seller,
        rider: reqItem.role === 'rider' ? true : existing.permissions.rider,
      };
    } else {
      store.users.unshift({
        id: `u-${Date.now()}`,
        name: reqItem.name,
        phone: reqItem.phone,
        email: reqItem.email,
        role: reqItem.role,
        upiId: reqItem.upiId,
        upiVerified: reqItem.upiVerified,
        savedAddresses: [...DEFAULT_SAVED_ADDRESSES],
        permissions: {
          shopping: true,
          rides: true,
          seller: reqItem.role === 'seller',
          rider: reqItem.role === 'rider',
        },
      });
    }
  }
  saveStore(store);
  res.json({
    users: sanitizeUsersList(store.users),
    pendingRequests: store.pendingRequests.filter((r) => r.role === 'seller' || r.role === 'rider'),
  });
});

app.patch('/api/admin/users/:id/permissions', requireAuth, requireRole(['admin']), (req, res) => {
  const user = store.users.find((u) => u.id === req.params.id);
  if (!user) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  const perm = String(req.body?.permission || '') as keyof UserPermissions;
  if (!(perm in user.permissions)) {
    res.status(400).json({ error: 'Invalid permission key.' });
    return;
  }
  user.permissions[perm] = !user.permissions[perm];
  if (user.role !== 'admin') {
    if (perm === 'seller' && user.permissions.seller) {
      user.role = 'seller';
      user.pendingPartnerRole = undefined;
    } else if (perm === 'rider' && user.permissions.rider) {
      user.role = 'rider';
      user.pendingPartnerRole = undefined;
    } else if (!user.permissions.seller && !user.permissions.rider) {
      user.role = 'customer';
    } else if (user.role === 'seller' && !user.permissions.seller && user.permissions.rider) {
      user.role = 'rider';
    } else if (user.role === 'rider' && !user.permissions.rider && user.permissions.seller) {
      user.role = 'seller';
    }
  }
  saveStore(store);
  res.json({ users: sanitizeUsersList(store.users) });
});

app.delete('/api/admin/users/:id', requireAuth, requireRole(['admin']), (req, res) => {
  const idx = store.users.findIndex((u) => u.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  store.users.splice(idx, 1);
  saveStore(store);
  res.json({ users: sanitizeUsersList(store.users) });
});

app.patch('/api/admin/settings', requireAuth, requireRole(['admin']), (req, res) => {
  const b = req.body || {};
  const nextOwnerUpi =
    typeof b.ownerSettlement?.upiId === 'string' && b.ownerSettlement.upiId.trim().includes('@')
      ? b.ownerSettlement.upiId.trim()
      : typeof b.ownerUpiId === 'string' && b.ownerUpiId.trim().includes('@')
        ? b.ownerUpiId.trim()
        : store.settings.ownerSettlement.upiId;

  store.settings = {
    ...store.settings,
    minOrderAmount: Math.max(0, Number(b.minOrderAmount ?? store.settings.minOrderAmount)),
    smallOrderFee: Math.max(0, Number(b.smallOrderFee ?? store.settings.smallOrderFee)),
    freeDeliveryAbove: Math.max(0, Number(b.freeDeliveryAbove ?? store.settings.freeDeliveryAbove)),
    platformFee: Math.max(0, Math.min(50, Number(b.platformFee ?? store.settings.platformFee))),
    riderCommissionPct: Math.max(0, Math.min(50, Number(b.riderCommissionPct ?? store.settings.riderCommissionPct))),
    foodCommissionPct: Math.max(0, Math.min(50, Number(b.foodCommissionPct ?? store.settings.foodCommissionPct))),
    cosmeticCommissionPct: Math.max(0, Math.min(50, Number(b.cosmeticCommissionPct ?? store.settings.cosmeticCommissionPct))),
    rideBaseFare: Math.max(0, Number(b.rideBaseFare ?? store.settings.rideBaseFare)),
    ridePerKmInside: Math.max(0, Number(b.ridePerKmInside ?? store.settings.ridePerKmInside)),
    ridePerKmOutside: Math.max(0, Number(b.ridePerKmOutside ?? store.settings.ridePerKmOutside)),
    channelUrl: typeof b.channelUrl === 'string' && b.channelUrl.startsWith('https://') ? b.channelUrl : store.settings.channelUrl,
    supportPhone: typeof b.supportPhone === 'string' ? b.supportPhone.replace(/\D/g, '') : store.settings.supportPhone,
    ownerSettlement: {
      ...store.settings.ownerSettlement,
      upiId: nextOwnerUpi,
    },
  };
  saveStore(store);
  res.json({ settings: store.settings });
});

app.post('/api/admin/promos', requireAuth, requireRole(['admin']), (req, res) => {
  const code = String(req.body?.code || '').trim().toUpperCase();
  const type = req.body?.type === 'free_delivery' ? 'free_delivery' : req.body?.type === 'flat' ? 'flat' : 'percent';
  const value = Math.max(0, Number(req.body?.value || 0));
  const minOrder = Math.max(0, Number(req.body?.minOrder || 50));
  if (!code || code.length < 3) {
    res.status(400).json({ error: 'Enter a promo code of at least 3 characters.' });
    return;
  }
  const existingIdx = store.promos.findIndex((p) => p.code === code);
  const newPromo: PromoCode = {
    code,
    description:
      type === 'free_delivery'
        ? `Free delivery on ₹${minOrder}+`
        : type === 'flat'
          ? `₹${value} off on ₹${minOrder}+`
          : `${value}% off on ₹${minOrder}+`,
    type,
    value,
    maxDiscount: type === 'percent' ? 50 : undefined,
    minOrder,
    active: true,
  };
  if (existingIdx >= 0) {
    store.promos[existingIdx] = newPromo;
  } else {
    store.promos.unshift(newPromo);
  }
  saveStore(store);
  res.json({ promos: store.promos });
});

async function startServer() {
  const PORT = 3000;

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`A2Z Bazar server listening on http://localhost:${PORT}`);
  });
}

startServer();
