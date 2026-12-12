import type {
  BazarSettings,
  BazarUser,
  BirparaLocationHub,
  CartItem,
  OrderPaymentMethod,
  OrderRecord,
  OrderStatus,
  OwnerSettlementAccount,
  PromoCode,
  SeenAuthEntry,
  SettlementRecord,
} from '../types/bazar';

export const DEFAULT_OWNER_SETTLEMENT: OwnerSettlementAccount = {
  accountHolder: 'Kunal Paswan',
  bankName: 'UCO Bank',
  branchName: 'Ethalbari Branch',
  accountNumber: '36060110007211',
  ifscCode: 'UCBA0003606',
  upiId: 'kunalpaswan@uco',
};

export const DEFAULT_SAVED_ADDRESSES: string[] = [
  'Birpara Chowpathy, Main Road',
  'Station Road, Near Durga Mandir, Birpara',
  'Gairkata Bazar, Main Crossing',
  'Ethalbari Bazar, Near UCO Bank',
  'Telipara Checkpost, NH-31C',
];

export const BIRPARA_LOCATION_HUBS: BirparaLocationHub[] = [
  {
    id: 'birpara-chowpathy',
    name: 'Birpara Chowpathy',
    lat: 26.7167,
    lng: 89.1333,
    zone: 'inside',
    aliases: ['birpara chowpathy', 'chowpathy', 'birpara main', 'birpara bazar'],
  },
  {
    id: 'birpara-station',
    name: 'Birpara Railway Station',
    lat: 26.7078,
    lng: 89.1389,
    zone: 'inside',
    aliases: ['birpara railway station', 'railway station', 'station road', 'birpara station', 'durga mandir'],
  },
  {
    id: 'birpara-hospital',
    name: 'Birpara State General Hospital',
    lat: 26.713,
    lng: 89.124,
    zone: 'inside',
    aliases: ['birpara state general hospital', 'birpara hospital', 'hospital gate', 'state general hospital'],
  },
  {
    id: 'telipara-checkpost',
    name: 'Telipara Checkpost',
    lat: 26.7235,
    lng: 89.068,
    zone: 'outside',
    aliases: ['telipara checkpost', 'telipara', 'checkpost'],
  },
  {
    id: 'gairkata-bazar',
    name: 'Gairkata Bazar',
    lat: 26.701,
    lng: 89.035,
    zone: 'outside',
    aliases: ['gairkata bazar', 'gairkata', 'gairkata market'],
  },
  {
    id: 'dalgaon',
    name: 'Dalgaon',
    lat: 26.685,
    lng: 89.146,
    zone: 'outside',
    aliases: ['dalgaon', 'dalgaon market', 'dalgaon bazar', 'dalgaon station'],
  },
  {
    id: 'ethalbari',
    name: 'Ethalbari',
    lat: 26.678,
    lng: 89.092,
    zone: 'outside',
    aliases: ['ethalbari', 'ethalbari bazar', 'ethalbari branch', 'uco bank ethalbari'],
  },
];

export const RIDE_PRESET_LOCATIONS: string[] = [
  'Birpara Chowpathy',
  'Birpara Railway Station',
  'Telipara Checkpost',
  'Gairkata Bazar',
  'Dalgaon',
  'Ethalbari',
];

export function matchBirparaLocationHub(input: string): BirparaLocationHub | null {
  const norm = (input || '').trim().toLowerCase();
  if (!norm) return null;
  for (const hub of BIRPARA_LOCATION_HUBS) {
    if (hub.name.toLowerCase() === norm) return hub;
  }
  for (const hub of BIRPARA_LOCATION_HUBS) {
    if (hub.aliases.some((alias) => norm.includes(alias))) {
      return hub;
    }
  }
  if (norm === 'birpara' || norm.includes('birpara ward') || norm.includes('dimdima')) {
    return BIRPARA_LOCATION_HUBS[0];
  }
  return null;
}

export function haversineKm(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number }
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h =
    sinLat * sinLat +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

function stableTextHash(text: string): number {
  let hash = 0;
  for (let i = 0; i < text.length; i += 1) {
    hash = (hash * 31 + text.charCodeAt(i)) % 10007;
  }
  return Math.abs(hash);
}

const OUTSIDE_KEYWORDS = [
  'telipara',
  'gairkata',
  'dalgaon',
  'ethalbari',
  'lankapara',
  'madarihat',
  'falakata',
  'binnaguri',
  'hasimara',
  'alipurduar',
  'tea garden',
  'checkpost',
  'highway',
  'nh',
];

export function estimateLocalRouteMetrics(
  pickupInput: string,
  dropInput: string
): {
  distanceKm: number;
  durationMins: number;
  zone: 'inside' | 'outside';
  originHub: BirparaLocationHub | null;
  destinationHub: BirparaLocationHub | null;
} {
  const pickup = (pickupInput || '').trim();
  const drop = (dropInput || '').trim();
  const originHub = matchBirparaLocationHub(pickup);
  const destinationHub = matchBirparaLocationHub(drop);

  if (pickup && drop && pickup.toLowerCase() === drop.toLowerCase()) {
    return {
      distanceKm: 1,
      durationMins: 5,
      zone: originHub?.zone || 'inside',
      originHub,
      destinationHub,
    };
  }

  if (originHub && destinationHub) {
    if (originHub.id === destinationHub.id) {
      return {
        distanceKm: 2,
        durationMins: 7,
        zone: originHub.zone,
        originHub,
        destinationHub,
      };
    }
    const straightKm = haversineKm(originHub, destinationHub);
    const roadKm = Math.max(2, Math.round(straightKm * 1.32));
    const zone: 'inside' | 'outside' =
      originHub.zone === 'outside' || destinationHub.zone === 'outside'
        ? 'outside'
        : 'inside';
    return {
      distanceKm: roadKm,
      durationMins: Math.max(6, Math.round(roadKm * 2.8)),
      zone,
      originHub,
      destinationHub,
    };
  }

  const combined = `${pickup} ${drop}`.toLowerCase();
  const hasOutsideCue =
    originHub?.zone === 'outside' ||
    destinationHub?.zone === 'outside' ||
    OUTSIDE_KEYWORDS.some((kw) => combined.includes(kw));

  const hash = stableTextHash(`${pickup.toLowerCase()}->${drop.toLowerCase()}`);
  const distanceKm = hasOutsideCue ? 5 + (hash % 8) : 2 + (hash % 4);
  const zone: 'inside' | 'outside' = hasOutsideCue || distanceKm > 5 ? 'outside' : 'inside';

  return {
    distanceKm,
    durationMins: Math.max(6, Math.round(distanceKm * 2.8)),
    zone,
    originHub,
    destinationHub,
  };
}

export function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < len; i += 1) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom > 0 ? dot / denom : 0;
}

export interface CartTotals {
  count: number;
  subtotal: number;
  deliveryFee: number;
  platformFee: number;
  discountAmount: number;
  total: number;
  appliedPromo: string | null;
  promoError: string | null;
  meetsMinimum: boolean;
  amountNeededForMin: number;
  amountNeededForFreeDelivery: number;
}

export function calculateCartTotals(
  items: CartItem[],
  settings: Pick<BazarSettings, 'minOrderAmount' | 'smallOrderFee' | 'freeDeliveryAbove'> & {
    platformFee?: number;
  },
  promoCodeInput?: string,
  promos: PromoCode[] = []
): CartTotals {
  const count = items.reduce((sum, item) => sum + Math.max(0, item.qty), 0);
  const subtotal = items.reduce(
    (sum, item) => sum + Math.max(0, item.unitPrice) * Math.max(0, item.qty),
    0
  );

  let deliveryFee =
    subtotal > 0 && subtotal < settings.freeDeliveryAbove ? settings.smallOrderFee : 0;

  const platformFee =
    subtotal > 0 ? Math.max(0, Math.round(Number(settings.platformFee) || 0)) : 0;

  let discountAmount = 0;
  let appliedPromo: string | null = null;
  let promoError: string | null = null;

  const cleanCode = (promoCodeInput || '').trim().toUpperCase();
  if (cleanCode && subtotal > 0) {
    const found = promos.find((p) => p.code.toUpperCase() === cleanCode && p.active);
    if (!found) {
      promoError = `Promo code "${cleanCode}" is invalid or inactive.`;
    } else if (subtotal < found.minOrder) {
      promoError = `Minimum order ₹${found.minOrder} required for ${found.code}.`;
    } else {
      appliedPromo = found.code;
      if (found.type === 'free_delivery') {
        deliveryFee = 0;
      } else if (found.type === 'flat') {
        discountAmount = Math.min(subtotal, found.value);
      } else if (found.type === 'percent') {
        const raw = Math.round((subtotal * found.value) / 100);
        discountAmount = found.maxDiscount ? Math.min(raw, found.maxDiscount) : raw;
        discountAmount = Math.min(subtotal, discountAmount);
      }
    }
  }

  const total = Math.max(0, subtotal + deliveryFee + platformFee - discountAmount);
  const meetsMinimum = subtotal >= settings.minOrderAmount;
  const amountNeededForMin = Math.max(0, settings.minOrderAmount - subtotal);
  const amountNeededForFreeDelivery =
    subtotal > 0 && subtotal < settings.freeDeliveryAbove
      ? settings.freeDeliveryAbove - subtotal
      : 0;

  return {
    count,
    subtotal,
    deliveryFee,
    platformFee,
    discountAmount,
    total,
    appliedPromo,
    promoError,
    meetsMinimum,
    amountNeededForMin,
    amountNeededForFreeDelivery,
  };
}

export type RideServiceType =
  | 'Shared Toto'
  | 'Private Toto'
  | 'Bike Taxi'
  | 'Quick Parcel Delivery';

export interface RideFareResult {
  fare: number;
  formulaNote: string;
  multiplier: number;
}

export function calculateRideFare(
  service: RideServiceType,
  zone: 'inside' | 'outside',
  kmInput: number,
  settings: Pick<BazarSettings, 'rideBaseFare' | 'ridePerKmInside' | 'ridePerKmOutside'>
): RideFareResult {
  const km = Math.max(1, Math.round(Number(kmInput) || 1));
  const multiplier = service === 'Private Toto' ? 1.5 : 1;

  if (zone === 'inside') {
    const extraKm = Math.max(0, km - 1);
    const raw = (settings.rideBaseFare + extraKm * settings.ridePerKmInside) * multiplier;
    const fare = Math.round(raw);
    const multNote = multiplier > 1 ? ` × ${multiplier} (Private)` : '';
    return {
      fare,
      multiplier,
      formulaNote: `₹${settings.rideBaseFare} base + ${extraKm} extra km × ₹${settings.ridePerKmInside}${multNote}`,
    };
  }

  const fare = Math.round(km * settings.ridePerKmOutside * multiplier);
  const multNote = multiplier > 1 ? ` × ${multiplier} (Private)` : '';
  return {
    fare,
    multiplier,
    formulaNote: `${km} km × ₹${settings.ridePerKmOutside}/km (Outside Birpara)${multNote}`,
  };
}

export interface RiderSettlementSummary {
  totalTasks: number;
  completedTasks: number;
  grossTotal: number;
  platformFeeTotal: number;
  netEarningTotal: number;
  codCashCollected: number;
  upiOrdersValue: number;
  cashToSettleWithAdmin: number;
}

export function calculateRiderSettlement(
  orders: OrderRecord[],
  riderCommissionPct: number
): RiderSettlementSummary {
  const pct = Math.max(0, Number(riderCommissionPct) || 0);
  const activeOrDone = orders.filter(
    (o) => o.status !== 'Cancelled' && o.status !== 'Rejected'
  );
  const completed = activeOrDone.filter((o) => o.otpVerified || o.status === 'Delivered');

  let grossTotal = 0;
  let platformFeeTotal = 0;
  let codCashCollected = 0;
  let upiOrdersValue = 0;

  for (const ord of completed) {
    grossTotal += ord.grossAmount;
    const fee = Math.round((ord.grossAmount * pct) / 100);
    platformFeeTotal += fee;
    if (ord.paymentMethod === 'COD') {
      codCashCollected += ord.grossAmount;
    } else {
      upiOrdersValue += ord.grossAmount;
    }
  }

  const netEarningTotal = Math.max(0, grossTotal - platformFeeTotal);
  const cashToSettleWithAdmin = Math.max(0, platformFeeTotal);

  return {
    totalTasks: activeOrDone.length,
    completedTasks: completed.length,
    grossTotal,
    platformFeeTotal,
    netEarningTotal,
    codCashCollected,
    upiOrdersValue,
    cashToSettleWithAdmin,
  };
}

export function canCustomerCancelOrder(status: OrderStatus): boolean {
  return status === 'Placed' || status === 'Accepted' || status === 'Rider Assigned';
}

export function getOrderProgressionSteps(order: Pick<OrderRecord, 'kind' | 'status'>): {
  steps: OrderStatus[];
  currentIndex: number;
} {
  const steps: OrderStatus[] =
    order.kind === 'ride'
      ? ['Rider Assigned', 'Arrived at Pickup', 'On Trip', 'Delivered']
      : ['Placed', 'Accepted', 'Preparing', 'Ready for Pickup', 'Out for Delivery', 'Delivered'];

  const idx = steps.indexOf(order.status);
  return {
    steps,
    currentIndex: idx === -1 ? 0 : idx,
  };
}

export function resolveSellerCategory(category: string, customCategory?: string): string {
  const cleanCat = (category || '').trim();
  const cleanCustom = (customCategory || '').trim();
  if (cleanCat === 'Others') {
    return cleanCustom || 'Others';
  }
  return cleanCat || 'Fast Food & Momos';
}

const KNOWN_UPI_HANDLE_APPS: Array<{ suffixes: string[]; appLabel: string }> = [
  { suffixes: ['@ybl', '@ibl', '@axl'], appLabel: 'PhonePe' },
  { suffixes: ['@okaxis', '@okhdfcbank', '@okicici', '@oksbi'], appLabel: 'Google Pay' },
  { suffixes: ['@paytm', '@ptsbi', '@pthdfc', '@ptaxis', '@ptyes'], appLabel: 'Paytm' },
  { suffixes: ['@upi'], appLabel: 'BHIM UPI' },
  { suffixes: ['@apl', '@yapl', '@rapl'], appLabel: 'Amazon Pay' },
];

export function normalizeUpiId(raw: string): string {
  return String(raw || '')
    .trim()
    .replace(/\s+/g, '')
    .toLowerCase();
}

export function detectUpiAppFromHandle(upiId: string): { handle: string; appLabel: string } {
  const normalized = normalizeUpiId(upiId);
  const atIndex = normalized.indexOf('@');
  if (atIndex === -1) {
    return { handle: '', appLabel: 'Any UPI App' };
  }
  const handle = normalized.slice(atIndex);
  const matched = KNOWN_UPI_HANDLE_APPS.find((item) => item.suffixes.includes(handle));
  return {
    handle,
    appLabel: matched ? matched.appLabel : 'Any UPI App',
  };
}

export function validateUpiId(raw: string): {
  valid: boolean;
  normalized: string;
  handle: string;
  appLabel: string;
  error?: string;
} {
  const normalized = normalizeUpiId(raw);
  if (!normalized || !/^[a-z0-9._-]{2,64}@[a-z0-9.-]{2,32}$/i.test(normalized)) {
    return {
      valid: false,
      normalized,
      handle: '',
      appLabel: 'Any UPI App',
      error: 'Enter a valid UPI ID such as yourname@bank or mobile@ybl.',
    };
  }
  const detected = detectUpiAppFromHandle(normalized);
  return {
    valid: true,
    normalized,
    handle: detected.handle,
    appLabel: detected.appLabel,
  };
}

export function validatePartnerSubmission(
  role: 'seller' | 'rider',
  fields: {
    ownerName?: string;
    shopName?: string;
    category?: string;
    customCategory?: string;
    shopPhoto?: string;
    ownerPhoto?: string;
    vehicleNumber?: string;
    upiVerified: boolean;
    upiId: string;
  }
): { valid: boolean; error?: string } {
  const upiCheck = validateUpiId(fields.upiId);
  if (!fields.upiVerified || !upiCheck.valid) {
    return {
      valid: false,
      error: 'Connect your UPI ID (e.g., yourname@bank) from any UPI app to continue.',
    };
  }
  if (role === 'seller') {
    if (!(fields.ownerName || '').trim()) {
      return { valid: false, error: 'Owner full name is required.' };
    }
    if (!(fields.shopName || '').trim()) {
      return { valid: false, error: 'Shop or restaurant name is required.' };
    }
    if (fields.category === 'Others' && !(fields.customCategory || '').trim()) {
      return { valid: false, error: 'Please enter your custom category name.' };
    }
    if (!(fields.shopPhoto || '').trim()) {
      return { valid: false, error: 'Shop / Restaurant Photo is required.' };
    }
    if (!(fields.ownerPhoto || '').trim()) {
      return { valid: false, error: 'Owner Live / Profile Photo is required.' };
    }
  }
  if (role === 'rider' && !(fields.vehicleNumber || '').trim()) {
    return { valid: false, error: 'Vehicle registration number is required.' };
  }
  return { valid: true };
}

export function buildUpiIntentUrl(params: {
  payeeVpa: string;
  payeeName?: string;
  amount: number;
  note?: string;
}): string {
  const pa = encodeURIComponent(normalizeUpiId(params.payeeVpa));
  const pn = encodeURIComponent((params.payeeName || 'Kunal Paswan').trim());
  const am = Math.max(1, Number(params.amount) || 1).toFixed(2);
  const tn = encodeURIComponent((params.note || 'A2Z Bazar Payment').trim());
  return `upi://pay?pa=${pa}&pn=${pn}&am=${am}&cu=INR&tn=${tn}`;
}

export function validateUtrReference(utr: string): boolean {
  const cleaned = (utr || '').trim().toUpperCase();
  return /^[A-Z0-9]{8,22}$/.test(cleaned);
}

export interface EmailVerificationGateResult {
  allowed: boolean;
  action: 'proceed';
  emailVerified: boolean;
  statusBadge: 'Email Verified' | 'Verify Email Later';
  message: string;
}

export function evaluateFirebaseAuthGate(params: {
  stage: 'signup' | 'login';
  emailVerified: boolean;
}): EmailVerificationGateResult {
  const verified = Boolean(params.emailVerified);
  return {
    allowed: true,
    action: 'proceed',
    emailVerified: verified,
    statusBadge: verified ? 'Email Verified' : 'Verify Email Later',
    message: verified ? 'Email verified' : 'Verify Email Later',
  };
}

export function buildSettlementRecord(params: {
  orderId: string;
  kind: 'marketplace' | 'ride' | 'upi_verification';
  paymentMethod: OrderPaymentMethod;
  grossAmount: number;
  platformFee: number;
  deliveryOtp?: string;
  upiUtr?: string;
  upiApp?: string;
  ownerSettlement: OwnerSettlementAccount;
  createdAt?: string;
}): SettlementRecord {
  const fee = Math.max(0, Math.round(Number(params.platformFee) || 0));
  const gross = Math.max(0, Math.round(Number(params.grossAmount) || 0));
  const isUpi = params.paymentMethod === 'UPI';

  return {
    id: `SET-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
    orderId: params.orderId,
    kind: params.kind,
    paymentMethod: params.paymentMethod,
    grossAmount: gross,
    platformFee: fee,
    directUpiAmount: isUpi ? gross : 0,
    deliveryOtp: params.deliveryOtp,
    upiUtr: isUpi ? params.upiUtr : undefined,
    upiApp: isUpi ? params.upiApp : undefined,
    receiverAccountHolder: params.ownerSettlement.accountHolder,
    receiverBank: params.ownerSettlement.bankName,
    receiverBranch: params.ownerSettlement.branchName,
    receiverAccountNumber: params.ownerSettlement.accountNumber,
    receiverIfsc: params.ownerSettlement.ifscCode,
    receiverUpiId: params.ownerSettlement.upiId,
    status:
      params.kind === 'upi_verification'
        ? 'Verified'
        : isUpi
          ? 'Settled via UPI'
          : 'COD (4-digit OTP)',
    createdAt: params.createdAt || new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
  };
}

export function calculateOwnerSettlementTotals(records: SettlementRecord[]): {
  totalRecords: number;
  totalPlatformFees: number;
  totalDirectUpiSettled: number;
  codOtpCount: number;
} {
  let totalPlatformFees = 0;
  let totalDirectUpiSettled = 0;
  let codOtpCount = 0;

  for (const r of records) {
    totalPlatformFees += Math.max(0, r.platformFee || 0);
    totalDirectUpiSettled += Math.max(0, r.directUpiAmount || 0);
    if (r.paymentMethod === 'COD') {
      codOtpCount += 1;
    }
  }

  return {
    totalRecords: records.length,
    totalPlatformFees,
    totalDirectUpiSettled,
    codOtpCount,
  };
}

export interface SmartAuthEntryEvaluation {
  valid: boolean;
  error?: string;
  action: 'direct_login' | 'redirect_create_account';
  isFirstTime: boolean;
  normalized: {
    name: string;
    phone: string;
    email: string;
    nameNormalized: string;
    phoneNormalized: string;
    emailNormalized: string;
  };
}

export function normalizeAuthPhone(rawPhone: string): string {
  const digits = String(rawPhone || '').replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) {
    return digits.slice(2);
  }
  return digits.slice(0, 10);
}

export function evaluateSmartAuthEntry(
  input: { name: string; phone: string; email: string },
  existingEntries: SeenAuthEntry[]
): SmartAuthEntryEvaluation {
  const cleanName = String(input.name || '').trim().replace(/\s+/g, ' ');
  const nameNormalized = cleanName.toLowerCase();
  const rawDigits = String(input.phone || '').replace(/\D/g, '');
  const phoneNormalized =
    rawDigits.length === 12 && rawDigits.startsWith('91') ? rawDigits.slice(2) : rawDigits;
  const emailNormalized = String(input.email || '').trim().toLowerCase();

  const normalized = {
    name: cleanName,
    phone: phoneNormalized,
    email: emailNormalized,
    nameNormalized,
    phoneNormalized,
    emailNormalized,
  };

  if (!cleanName) {
    return {
      valid: false,
      error: 'Please enter your full name.',
      action: 'direct_login',
      isFirstTime: true,
      normalized,
    };
  }

  if (phoneNormalized.length !== 10) {
    return {
      valid: false,
      error: 'Please enter a valid 10-digit phone number.',
      action: 'direct_login',
      isFirstTime: true,
      normalized,
    };
  }

  if (!emailNormalized || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailNormalized)) {
    return {
      valid: false,
      error: 'Please enter a valid email address.',
      action: 'direct_login',
      isFirstTime: true,
      normalized,
    };
  }

  const alreadyEntered = (existingEntries || []).some(
    (entry) =>
      entry.emailNormalized === emailNormalized ||
      entry.phoneNormalized === phoneNormalized ||
      (entry.nameNormalized === nameNormalized &&
        entry.phoneNormalized === phoneNormalized &&
        entry.emailNormalized === emailNormalized)
  );

  if (alreadyEntered) {
    return {
      valid: true,
      action: 'redirect_create_account',
      isFirstTime: false,
      normalized,
    };
  }

  return {
    valid: true,
    action: 'direct_login',
    isFirstTime: true,
    normalized,
  };
}

export const OWNER_ADMIN_IDENTITY = {
  name: 'Kunal Paswan',
  phone: '8016235566',
  email: 'kunalpaswan333@gmail.com',
} as const;

export function validateSixDigitPin(pin: string): boolean {
  return /^\d{6}$/.test(String(pin || '').trim());
}

export function isOwnerAdminIdentity(input: {
  name?: string;
  phone?: string;
  email?: string;
}): boolean {
  const emailNorm = String(input.email || '').trim().toLowerCase();
  if (emailNorm && emailNorm === OWNER_ADMIN_IDENTITY.email) {
    return true;
  }
  const phoneNorm = normalizeAuthPhone(String(input.phone || ''));
  const nameNorm = String(input.name || '').trim().replace(/\s+/g, ' ').toLowerCase();
  if (
    phoneNorm === OWNER_ADMIN_IDENTITY.phone &&
    (!nameNorm || nameNorm === OWNER_ADMIN_IDENTITY.name.toLowerCase())
  ) {
    return true;
  }
  return false;
}

export interface UnifiedAuthClassification {
  valid: boolean;
  error?: string;
  outcome: 'admin_login' | 'old_user_login' | 'new_user_create';
  matchedUserId?: string;
  normalized: {
    name: string;
    phone: string;
    email: string;
    pin: string;
    nameNormalized: string;
    phoneNormalized: string;
    emailNormalized: string;
  };
}

export function classifyUnifiedAuthAttempt(
  input: { name?: string; phone?: string; email?: string; pin?: string },
  existingUsers: BazarUser[],
  verifyPinFn?: (pin: string, pinHash: string) => boolean
): UnifiedAuthClassification {
  const cleanName = String(input.name || '').trim().replace(/\s+/g, ' ');
  const nameNormalized = cleanName.toLowerCase();
  const phoneDigits = String(input.phone || '').replace(/\D/g, '');
  const phoneNormalized =
    phoneDigits.length === 12 && phoneDigits.startsWith('91') ? phoneDigits.slice(2) : phoneDigits;
  const emailNormalized = String(input.email || '').trim().toLowerCase();
  const cleanPin = String(input.pin || '').replace(/\D/g, '').slice(0, 6);
  const rawPinInput = String(input.pin || '').trim();

  const normalized = {
    name: cleanName,
    phone: phoneNormalized,
    email: emailNormalized,
    pin: cleanPin,
    nameNormalized,
    phoneNormalized,
    emailNormalized,
  };

  if (rawPinInput && !validateSixDigitPin(rawPinInput)) {
    return {
      valid: false,
      error: 'PIN must be exactly 6 numeric digits (e.g. 123456).',
      outcome: 'new_user_create',
      normalized,
    };
  }

  // 1. Auto-elevate Owner Admin (Kunal Paswan) whenever recognized by email or phone
  if (isOwnerAdminIdentity({ name: cleanName, phone: phoneNormalized, email: emailNormalized })) {
    const ownerUser = (existingUsers || []).find(
      (u) =>
        u.email.toLowerCase() === OWNER_ADMIN_IDENTITY.email ||
        u.phone.replace(/\D/g, '') === OWNER_ADMIN_IDENTITY.phone
    );
    if (ownerUser?.pinHash && cleanPin && verifyPinFn && !verifyPinFn(cleanPin, ownerUser.pinHash)) {
      return {
        valid: false,
        error: 'Incorrect 6-digit PIN for Admin account.',
        outcome: 'admin_login',
        matchedUserId: ownerUser.id,
        normalized,
      };
    }
    return {
      valid: true,
      outcome: 'admin_login',
      matchedUserId: ownerUser?.id,
      normalized: {
        ...normalized,
        name: cleanName || OWNER_ADMIN_IDENTITY.name,
        phone: phoneNormalized.length === 10 ? phoneNormalized : OWNER_ADMIN_IDENTITY.phone,
        email: emailNormalized || OWNER_ADMIN_IDENTITY.email,
        emailNormalized: emailNormalized || OWNER_ADMIN_IDENTITY.email,
        phoneNormalized:
          phoneNormalized.length === 10 ? phoneNormalized : OWNER_ADMIN_IDENTITY.phone,
        nameNormalized: (cleanName || OWNER_ADMIN_IDENTITY.name).toLowerCase(),
      },
    };
  }

  // 2. Try matching an Old User by Email, Phone, or Name + 6-digit PIN
  let matchedUser: BazarUser | undefined;
  if (emailNormalized) {
    matchedUser = (existingUsers || []).find((u) => u.email.toLowerCase() === emailNormalized);
  }
  if (!matchedUser && phoneNormalized.length === 10) {
    matchedUser = (existingUsers || []).find(
      (u) => u.phone.replace(/\D/g, '') === phoneNormalized
    );
  }
  if (!matchedUser && nameNormalized && cleanPin.length === 6 && verifyPinFn) {
    matchedUser = (existingUsers || []).find(
      (u) =>
        u.name.trim().replace(/\s+/g, ' ').toLowerCase() === nameNormalized &&
        Boolean(u.pinHash) &&
        verifyPinFn(cleanPin, u.pinHash!)
    );
  }

  if (matchedUser) {
    if (matchedUser.pinHash && cleanPin && verifyPinFn && !verifyPinFn(cleanPin, matchedUser.pinHash)) {
      return {
        valid: false,
        error: 'Incorrect 6-digit PIN for this account. Please verify your PIN.',
        outcome: 'old_user_login',
        matchedUserId: matchedUser.id,
        normalized,
      };
    }
    const isMatchedOwner = isOwnerAdminIdentity({
      name: matchedUser.name,
      phone: matchedUser.phone,
      email: matchedUser.email,
    });
    return {
      valid: true,
      outcome: isMatchedOwner ? 'admin_login' : 'old_user_login',
      matchedUserId: matchedUser.id,
      normalized,
    };
  }

  // 3. New User creation requires Name + 10-digit Phone + valid Email
  if (!cleanName) {
    return {
      valid: false,
      error: 'Please enter your Full Name.',
      outcome: 'new_user_create',
      normalized,
    };
  }
  if (phoneNormalized.length !== 10 || !emailNormalized || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailNormalized)) {
    return {
      valid: false,
      error:
        cleanPin.length === 6
          ? 'No saved account matched that Name & PIN. Enter your 10-digit Phone Number and Email ID to create a fresh account.'
          : 'Enter your 10-digit Phone Number and valid Email ID to get started.',
      outcome: 'new_user_create',
      normalized,
    };
  }

  return {
    valid: true,
    outcome: 'new_user_create',
    normalized,
  };
}
