import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSettlementRecord,
  buildUpiIntentUrl,
  calculateCartTotals,
  calculateOwnerSettlementTotals,
  calculateRideFare,
  calculateRiderSettlement,
  canCustomerCancelOrder,
  classifyUnifiedAuthAttempt,
  cosineSimilarity,
  DEFAULT_OWNER_SETTLEMENT,
  detectUpiAppFromHandle,
  estimateLocalRouteMetrics,
  evaluateFirebaseAuthGate,
  evaluateSmartAuthEntry,
  getOrderProgressionSteps,
  isOwnerAdminIdentity,
  normalizeUpiId,
  OWNER_ADMIN_IDENTITY,
  resolveSellerCategory,
  validatePartnerSubmission,
  validateSixDigitPin,
  validateUpiId,
  validateUtrReference,
} from './bazarRules';
import type { BazarUser, OrderRecord, PromoCode, SeenAuthEntry } from '../types/bazar';

const defaultSettings = {
  minOrderAmount: 50,
  smallOrderFee: 15,
  freeDeliveryAbove: 100,
  platformFee: 5,
  rideBaseFare: 12,
  ridePerKmInside: 4,
  ridePerKmOutside: 8,
};

const samplePromos: PromoCode[] = [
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
    description: 'Free delivery on ₹50+ orders',
    type: 'free_delivery',
    value: 0,
    minOrder: 50,
    active: true,
  },
];

test('cart totals enforce minimum order, small order fee, platform fee, and free delivery threshold', () => {
  const belowMin = calculateCartTotals(
    [
      {
        productId: 'p1',
        name: 'Samosa',
        shopName: 'Sweets Hub',
        category: 'Sweets & Bakery',
        variantLabel: '2 pcs',
        unitPrice: 30,
        qty: 1,
        emoji: '🥟',
      },
    ],
    defaultSettings
  );
  assert.equal(belowMin.subtotal, 30);
  assert.equal(belowMin.deliveryFee, 15);
  assert.equal(belowMin.platformFee, 5);
  assert.equal(belowMin.meetsMinimum, false);
  assert.equal(belowMin.amountNeededForMin, 20);
  assert.equal(belowMin.total, 50);

  const freeEligible = calculateCartTotals(
    [
      {
        productId: 'p2',
        name: 'Rasgulla Box',
        shopName: 'Sweets Hub',
        category: 'Sweets & Bakery',
        variantLabel: '500g',
        unitPrice: 120,
        qty: 1,
        emoji: '🍬',
      },
    ],
    defaultSettings,
    'BIRPARA10',
    samplePromos
  );
  assert.equal(freeEligible.subtotal, 120);
  assert.equal(freeEligible.deliveryFee, 0);
  assert.equal(freeEligible.platformFee, 5);
  assert.equal(freeEligible.discountAmount, 12);
  assert.equal(freeEligible.appliedPromo, 'BIRPARA10');
  assert.equal(freeEligible.total, 113);
});

test('promo code FREEDEL waives delivery fee on ₹60 order while keeping platform fee', () => {
  const res = calculateCartTotals(
    [
      {
        productId: 'p3',
        name: 'Chowmein',
        shopName: 'Momo Hub',
        category: 'Fast Food & Momos',
        variantLabel: 'Full',
        unitPrice: 60,
        qty: 1,
        emoji: '🍜',
      },
    ],
    defaultSettings,
    'freedel',
    samplePromos
  );
  assert.equal(res.deliveryFee, 0);
  assert.equal(res.platformFee, 5);
  assert.equal(res.appliedPromo, 'FREEDEL');
  assert.equal(res.total, 65);
});

test('ride fare computes inside Birpara, Private Toto multiplier, and outside Birpara rates', () => {
  const sharedInside = calculateRideFare('Shared Toto', 'inside', 3, defaultSettings);
  assert.equal(sharedInside.fare, 20);

  const privateInside = calculateRideFare('Private Toto', 'inside', 3, defaultSettings);
  assert.equal(privateInside.fare, 30);

  const outsideBike = calculateRideFare('Bike Taxi', 'outside', 10, defaultSettings);
  assert.equal(outsideBike.fare, 80);
});

test('estimateLocalRouteMetrics computes distance & zone for preset hubs and custom typed places', () => {
  const inside = estimateLocalRouteMetrics('Birpara Chowpathy', 'Birpara Railway Station');
  assert.equal(inside.zone, 'inside');
  assert.ok(inside.distanceKm >= 1 && inside.distanceKm <= 4);

  const gairkata = estimateLocalRouteMetrics('Birpara Chowpathy', 'Gairkata Bazar');
  assert.equal(gairkata.zone, 'outside');
  assert.ok(gairkata.distanceKm >= 8);

  const ethalbari = estimateLocalRouteMetrics('Telipara Checkpost', 'Ethalbari');
  assert.equal(ethalbari.zone, 'outside');
  assert.ok(ethalbari.distanceKm >= 4);

  const customInside = estimateLocalRouteMetrics('My Tea Shop Lane', 'Hospital Gate Ward 4');
  assert.ok(customInside.distanceKm >= 2);
  assert.ok(customInside.durationMins >= 6);

  const customOutside = estimateLocalRouteMetrics('Birpara Chowpathy', 'Dalgaon Tea Garden Gate');
  assert.equal(customOutside.zone, 'outside');
  assert.ok(customOutside.distanceKm >= 5);
});

test('cosineSimilarity ranks matching embeddings accurately', () => {
  assert.equal(Math.round(cosineSimilarity([1, 0], [1, 0]) * 100), 100);
  assert.equal(Math.round(cosineSimilarity([1, 0], [0, 1]) * 100), 0);
});

test('rider settlement separates COD cash collected vs UPI orders and computes net earnings', () => {
  const orders: OrderRecord[] = [
    {
      id: 'A2Z-1',
      kind: 'marketplace',
      type: 'Delivery',
      customerName: 'Ananya',
      customerPhone: '9876501234',
      summary: 'Momos',
      deliveryAddress: 'Chowpathy',
      paymentMethod: 'COD',
      subtotal: 100,
      deliveryFee: 0,
      discountAmount: 0,
      grossAmount: 100,
      status: 'Delivered',
      riderName: 'Deepak',
      riderVehicle: 'WB-74',
      deliveryOtp: '1234',
      otpVerified: true,
      createdAt: '2026-12-02',
    },
    {
      id: 'A2Z-2',
      kind: 'ride',
      type: 'Bike Taxi',
      customerName: 'Ananya',
      customerPhone: '9876501234',
      summary: 'Ride',
      deliveryAddress: 'Dalgaon',
      paymentMethod: 'UPI',
      subtotal: 50,
      deliveryFee: 0,
      discountAmount: 0,
      grossAmount: 50,
      status: 'Delivered',
      riderName: 'Deepak',
      riderVehicle: 'WB-74',
      deliveryOtp: '5678',
      otpVerified: true,
      createdAt: '2026-12-02',
    },
  ];

  const settlement = calculateRiderSettlement(orders, 2);
  assert.equal(settlement.completedTasks, 2);
  assert.equal(settlement.grossTotal, 150);
  assert.equal(settlement.codCashCollected, 100);
  assert.equal(settlement.upiOrdersValue, 50);
  assert.equal(settlement.platformFeeTotal, 3);
  assert.equal(settlement.netEarningTotal, 147);
});

test('order cancellation and progression steps enforce lifecycle rules', () => {
  assert.equal(canCustomerCancelOrder('Placed'), true);
  assert.equal(canCustomerCancelOrder('Out for Delivery'), false);
  const rideSteps = getOrderProgressionSteps({ kind: 'ride', status: 'On Trip' });
  assert.equal(rideSteps.currentIndex, 2);
});

test('partner submission validation and category resolution support Clothing and Others custom category', () => {
  assert.equal(resolveSellerCategory('Clothing', ''), 'Clothing');
  assert.equal(resolveSellerCategory('Others', 'Tailoring & Boutique'), 'Tailoring & Boutique');

  const missingUpi = validatePartnerSubmission('seller', {
    ownerName: 'Suman Ghosh',
    shopName: 'Birpara Tea',
    upiVerified: false,
    upiId: 'tea@ybl',
  });
  assert.equal(missingUpi.valid, false);

  const validClothingSeller = validatePartnerSubmission('seller', {
    ownerName: 'Suman Ghosh',
    shopName: 'Birpara Garments',
    category: 'Clothing',
    shopPhoto: 'data:image/png;base64,abc',
    ownerPhoto: 'data:image/png;base64,def',
    upiVerified: true,
    upiId: 'garments@ybl',
  });
  assert.equal(validClothingSeller.valid, true);

  const validCustomSeller = validatePartnerSubmission('seller', {
    ownerName: 'Suman Ghosh',
    shopName: 'Birpara Hardware',
    category: 'Others',
    customCategory: 'Hardware & Paints',
    shopPhoto: 'data:image/png;base64,abc',
    ownerPhoto: 'data:image/png;base64,def',
    upiVerified: true,
    upiId: 'tea@ybl',
  });
  assert.equal(validCustomSeller.valid, true);
});

test('buildUpiIntentUrl generates valid upi://pay intent and validateUtrReference checks 8-22 alphanumeric UTRs', () => {
  const uri = buildUpiIntentUrl({
    payeeVpa: 'kunalpaswan@uco',
    payeeName: 'Kunal Paswan',
    amount: 150,
    note: 'Order Payment',
  });
  assert.ok(uri.startsWith('upi://pay?pa=kunalpaswan%40uco'));
  assert.ok(uri.includes('am=150.00'));
  assert.ok(uri.includes('cu=INR'));

  assert.equal(validateUtrReference('432198765432'), true);
  assert.equal(validateUtrReference('UTR987654321'), true);
  assert.equal(validateUtrReference('123'), false);
});

test('evaluateFirebaseAuthGate grants instant dashboard entry on signup and login with Verify Email Later status', () => {
  const afterSignup = evaluateFirebaseAuthGate({ stage: 'signup', emailVerified: false });
  assert.equal(afterSignup.allowed, true);
  assert.equal(afterSignup.action, 'proceed');
  assert.equal(afterSignup.emailVerified, false);
  assert.equal(afterSignup.statusBadge, 'Verify Email Later');

  const unverifiedLogin = evaluateFirebaseAuthGate({ stage: 'login', emailVerified: false });
  assert.equal(unverifiedLogin.allowed, true);
  assert.equal(unverifiedLogin.action, 'proceed');
  assert.equal(unverifiedLogin.statusBadge, 'Verify Email Later');

  const verifiedLogin = evaluateFirebaseAuthGate({ stage: 'login', emailVerified: true });
  assert.equal(verifiedLogin.allowed, true);
  assert.equal(verifiedLogin.action, 'proceed');
  assert.equal(verifiedLogin.emailVerified, true);
  assert.equal(verifiedLogin.statusBadge, 'Email Verified');
});

test('owner settlement record routes platform fees and UPI totals to Kunal Paswan UCO Bank Ethalbari', () => {
  const upiOrderRec = buildSettlementRecord({
    orderId: 'A2Z-9001',
    kind: 'marketplace',
    paymentMethod: 'UPI',
    grossAmount: 205,
    platformFee: 5,
    upiUtr: 'UTR99887766',
    upiApp: 'PhonePe',
    ownerSettlement: DEFAULT_OWNER_SETTLEMENT,
  });
  assert.equal(upiOrderRec.receiverAccountHolder, 'Kunal Paswan');
  assert.equal(upiOrderRec.receiverBank, 'UCO Bank');
  assert.equal(upiOrderRec.receiverBranch, 'Ethalbari Branch');
  assert.equal(upiOrderRec.receiverAccountNumber, '36060110007211');
  assert.equal(upiOrderRec.receiverIfsc, 'UCBA0003606');
  assert.equal(upiOrderRec.directUpiAmount, 205);
  assert.equal(upiOrderRec.status, 'Settled via UPI');

  const codOrderRec = buildSettlementRecord({
    orderId: 'A2Z-9002',
    kind: 'marketplace',
    paymentMethod: 'COD',
    grossAmount: 102,
    platformFee: 2,
    deliveryOtp: '4821',
    ownerSettlement: DEFAULT_OWNER_SETTLEMENT,
  });
  assert.equal(codOrderRec.directUpiAmount, 0);
  assert.equal(codOrderRec.status, 'COD (4-digit OTP)');

  const totals = calculateOwnerSettlementTotals([upiOrderRec, codOrderRec]);
  assert.equal(totals.totalRecords, 2);
  assert.equal(totals.totalPlatformFees, 7);
  assert.equal(totals.totalDirectUpiSettled, 205);
  assert.equal(totals.codOtpCount, 1);
});

test('evaluateSmartAuthEntry grants direct login on first submission and redirects to Create Account on repeat', () => {
  const existing: SeenAuthEntry[] = [];

  const firstAttempt = evaluateSmartAuthEntry(
    { name: '  Rahul   Das ', phone: '9876543210', email: 'Rahul.Das@Example.com' },
    existing
  );
  assert.equal(firstAttempt.valid, true);
  assert.equal(firstAttempt.isFirstTime, true);
  assert.equal(firstAttempt.action, 'direct_login');
  assert.equal(firstAttempt.normalized.name, 'Rahul Das');
  assert.equal(firstAttempt.normalized.emailNormalized, 'rahul.das@example.com');

  existing.push({
    ...firstAttempt.normalized,
    firstSeenAt: '2026-12-03T00:00:00.000Z',
  });

  const secondAttemptExact = evaluateSmartAuthEntry(
    { name: 'rahul das', phone: '+91 9876543210', email: 'rahul.das@example.com' },
    existing
  );
  assert.equal(secondAttemptExact.valid, true);
  assert.equal(secondAttemptExact.isFirstTime, false);
  assert.equal(secondAttemptExact.action, 'redirect_create_account');

  const secondAttemptDifferentPerson = evaluateSmartAuthEntry(
    { name: 'Priya Roy', phone: '9832112233', email: 'priya.roy@example.com' },
    existing
  );
  assert.equal(secondAttemptDifferentPerson.valid, true);
  assert.equal(secondAttemptDifferentPerson.isFirstTime, true);
  assert.equal(secondAttemptDifferentPerson.action, 'direct_login');

  const invalidPhone = evaluateSmartAuthEntry(
    { name: 'Rahul', phone: '12345', email: 'rahul@example.com' },
    existing
  );
  assert.equal(invalidPhone.valid, false);
});

test('classifyUnifiedAuthAttempt auto-detects New User, Old User via Name+PIN or email, and Owner Admin (Kunal Paswan)', () => {
  const verifyPinMock = (pin: string, hash: string) => `hash:${pin}` === hash;
  const users: BazarUser[] = [
    {
      id: 'u-old',
      name: 'Suman Ghosh',
      phone: '9800112233',
      email: 'suman@example.com',
      role: 'seller',
      pinHash: 'hash:654321',
      permissions: { shopping: true, rides: true, seller: true, rider: false },
    },
  ];

  assert.equal(validateSixDigitPin('123456'), true);
  assert.equal(validateSixDigitPin('12345'), false);
  assert.equal(isOwnerAdminIdentity({ email: 'kunalpaswan333@gmail.com' }), true);
  assert.equal(isOwnerAdminIdentity({ name: 'Kunal Paswan', phone: '8016235566' }), true);

  // Kunal Paswan email automatically opens as Admin
  const adminRes = classifyUnifiedAuthAttempt(
    { name: 'Kunal Paswan', phone: '8016235566', email: OWNER_ADMIN_IDENTITY.email, pin: '112233' },
    users,
    verifyPinMock
  );
  assert.equal(adminRes.valid, true);
  assert.equal(adminRes.outcome, 'admin_login');

  // Old user entering ONLY Name + 6-digit PIN logs straight into existing profile
  const oldByPin = classifyUnifiedAuthAttempt(
    { name: 'suman ghosh', pin: '654321' },
    users,
    verifyPinMock
  );
  assert.equal(oldByPin.valid, true);
  assert.equal(oldByPin.outcome, 'old_user_login');
  assert.equal(oldByPin.matchedUserId, 'u-old');

  // Old user with wrong PIN is blocked cleanly
  const wrongPin = classifyUnifiedAuthAttempt(
    { name: 'Suman Ghosh', email: 'suman@example.com', pin: '000000' },
    users,
    verifyPinMock
  );
  assert.equal(wrongPin.valid, false);

  // Fresh user automatically creates account
  const freshUser = classifyUnifiedAuthAttempt(
    { name: 'Priya Roy', phone: '9832001122', email: 'priya.new@example.com', pin: '246810' },
    users,
    verifyPinMock
  );
  assert.equal(freshUser.valid, true);
  assert.equal(freshUser.outcome, 'new_user_create');
});

test('UPI helpers normalize spaces/casing, auto-detect handles from any UPI app, and validate flexibly', () => {
  assert.equal(normalizeUpiId('  Kunal.Paswan @UCO '), 'kunal.paswan@uco');
  assert.deepEqual(detectUpiAppFromHandle('rahul@ybl'), { handle: '@ybl', appLabel: 'PhonePe' });
  assert.deepEqual(detectUpiAppFromHandle('priya@okicici'), { handle: '@okicici', appLabel: 'Google Pay' });
  assert.deepEqual(detectUpiAppFromHandle('shop@uco'), { handle: '@uco', appLabel: 'Any UPI App' });

  const validOther = validateUpiId('  Suman.Store @SBI ');
  assert.equal(validOther.valid, true);
  assert.equal(validOther.normalized, 'suman.store@sbi');
  assert.equal(validOther.handle, '@sbi');
  assert.equal(validOther.appLabel, 'Any UPI App');

  const invalid = validateUpiId('not-a-upi-id');
  assert.equal(invalid.valid, false);
});

