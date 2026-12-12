export type UserRole = 'customer' | 'seller' | 'rider' | 'admin';

export type OrderPaymentMethod = 'COD' | 'UPI';

export type OrderStatus =
  | 'Placed'
  | 'Accepted'
  | 'Preparing'
  | 'Ready for Pickup'
  | 'Rider Assigned'
  | 'Arrived at Pickup'
  | 'Out for Delivery'
  | 'On Trip'
  | 'Delivered'
  | 'Cancelled'
  | 'Rejected';

export type BuiltInProductCategory =
  | 'Fast Food & Momos'
  | 'Grocery & Ration'
  | 'Fresh Veg & Fruits'
  | 'Sweets & Bakery'
  | 'Cosmetics & Care'
  | 'Clothing'
  | 'Electronics'
  | 'Home & Kitchen';

export type ProductCategory = BuiltInProductCategory | (string & {});

export interface ProductVariant {
  label: string;
  price: number;
}

export interface Product {
  id: string;
  name: string;
  shopName: string;
  category: ProductCategory;
  price: number;
  variantLabel?: string;
  variants?: ProductVariant[];
  isVeg?: boolean;
  inStock: boolean;
  rating: string;
  eta: string;
  emoji: string;
  imageUrl?: string;
}

export interface CartItem {
  productId: string;
  name: string;
  shopName: string;
  category: ProductCategory;
  variantLabel: string;
  unitPrice: number;
  qty: number;
  emoji: string;
}

export interface PromoCode {
  code: string;
  description: string;
  type: 'percent' | 'free_delivery' | 'flat';
  value: number;
  maxDiscount?: number;
  minOrder: number;
  active: boolean;
}

export interface OwnerSettlementAccount {
  accountHolder: string;
  bankName: string;
  branchName: string;
  accountNumber: string;
  ifscCode: string;
  upiId: string;
}

export interface SettlementRecord {
  id: string;
  orderId: string;
  kind: 'marketplace' | 'ride' | 'upi_verification';
  paymentMethod: OrderPaymentMethod;
  grossAmount: number;
  platformFee: number;
  directUpiAmount: number;
  deliveryOtp?: string;
  upiUtr?: string;
  upiApp?: string;
  receiverAccountHolder: string;
  receiverBank: string;
  receiverBranch: string;
  receiverAccountNumber: string;
  receiverIfsc: string;
  receiverUpiId: string;
  status: 'Settled via UPI' | 'COD (4-digit OTP)' | 'Verified';
  createdAt: string;
}

export interface BazarSettings {
  announcement: string;
  headline: string;
  minOrderAmount: number;
  smallOrderFee: number;
  freeDeliveryAbove: number;
  platformFee: number;
  foodCommissionPct: number;
  riderCommissionPct: number;
  cosmeticCommissionPct: number;
  rideBaseFare: number;
  ridePerKmInside: number;
  ridePerKmOutside: number;
  shopOpen: boolean;
  riderOnDuty: boolean;
  channelUrl: string;
  supportPhone: string;
  ownerSettlement: OwnerSettlementAccount;
}

export interface OrderRecord {
  id: string;
  kind: 'marketplace' | 'ride';
  type: string;
  customerName: string;
  customerPhone: string;
  summary: string;
  deliveryAddress: string;
  landmark?: string;
  receiverName?: string;
  receiverPhone?: string;
  paymentMethod: OrderPaymentMethod;
  upiUtr?: string;
  upiApp?: string;
  upiId?: string;
  subtotal: number;
  deliveryFee: number;
  platformFee?: number;
  discountAmount: number;
  promoCode?: string;
  grossAmount: number;
  settlementAccount?: OwnerSettlementAccount;
  status: OrderStatus;
  riderName: string;
  riderVehicle: string;
  deliveryOtp: string;
  otpVerified: boolean;
  rating?: number;
  ratingNote?: string;
  createdAt: string;
}

export interface UserPermissions {
  shopping: boolean;
  rides: boolean;
  seller: boolean;
  rider: boolean;
}

export interface UpiPaymentRecord {
  upiId: string;
  appName: string;
  amount: number;
  utr: string;
  verifiedAt: string;
}

export interface BazarUser {
  id: string;
  name: string;
  phone: string;
  email: string;
  role: UserRole;
  pinHash?: string;
  emailVerified?: boolean;
  pendingPartnerRole?: 'seller' | 'rider';
  savedAddresses?: string[];
  upiId?: string;
  upiVerified?: boolean;
  upiPayments?: UpiPaymentRecord[];
  permissions: UserPermissions;
}

export interface PendingPartnerRequest {
  id: string;
  name: string;
  phone: string;
  email: string;
  role: 'seller' | 'rider';
  shopName?: string;
  category?: string;
  customCategory?: string;
  shopPhoto?: string;
  ownerPhoto?: string;
  vehicleType?: 'Toto' | 'Bike';
  vehicleNumber?: string;
  depositRequired?: number;
  upiId: string;
  upiVerified: boolean;
  termsAcceptedAt?: string;
  note: string;
  submittedAt: string;
}

export interface SupportLog {
  id: string;
  sender: string;
  message: string;
  time: string;
}

export interface BirparaRoutePreset {
  id: string;
  pickup: string;
  drop: string;
  zone: 'inside' | 'outside';
  distanceKm: number;
}

export interface BirparaLocationHub {
  id: string;
  name: string;
  lat: number;
  lng: number;
  zone: 'inside' | 'outside';
  aliases: string[];
}

export interface RouteComputationResult {
  pickup: string;
  drop: string;
  zone: 'inside' | 'outside';
  distanceKm: number;
  durationMins: number;
  encodedPolyline?: string;
  originCoords?: { lat: number; lng: number };
  destinationCoords?: { lat: number; lng: number };
  source: 'google_routes' | 'local_hub_estimate';
}

export interface SmartSearchMatch {
  productId: string;
  score: number;
}

export interface StoreHighlightPick {
  id: string;
  productId?: string;
  title: string;
  subtitle: string;
  badge: string;
  score: number;
  confidence: number;
  category: string;
}

export interface MapsGroundingPlace {
  title: string;
  uri: string;
  placeId?: string;
}

export interface MapsGroundingResult {
  answer: string;
  places: MapsGroundingPlace[];
}

export interface BootstrapPayload {
  settings: BazarSettings;
  products: Product[];
  orders: OrderRecord[];
  promos: PromoCode[];
  routePresets: BirparaRoutePreset[];
  settlementRecords: SettlementRecord[];
  incomingRider: {
    name: string;
    phone: string;
    vehicle: string;
    eta: string;
    status: string;
  };
}

export interface PendingFirebaseSignup {
  uid: string;
  email: string;
  name: string;
  phone: string;
  role: 'customer' | 'seller' | 'rider';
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
  createdAt: string;
}

export interface SeenAuthEntry {
  nameNormalized: string;
  phoneNormalized: string;
  emailNormalized: string;
  name: string;
  phone: string;
  email: string;
  firstSeenAt: string;
}

export interface SessionUser extends BazarUser {
  isSuperAdmin?: boolean;
}
