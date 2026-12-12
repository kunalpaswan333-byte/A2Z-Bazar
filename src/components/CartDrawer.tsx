import { useState } from 'react';
import { LocateFixed, Minus, Plus, X } from 'lucide-react';
import { UpiPaymentWidget, type UpiVerifiedInfo } from './UpiPaymentWidget';
import { calculateCartTotals, validateUpiId } from '../lib/bazarRules';
import type {
  BazarSettings,
  CartItem,
  OrderPaymentMethod,
  PromoCode,
} from '../types/bazar';

interface CartDrawerProps {
  open: boolean;
  onClose: () => void;
  items: CartItem[];
  settings: BazarSettings;
  promos: PromoCode[];
  initialUpiId?: string;
  onSaveUpiId?: (upiId: string, appName: string) => Promise<void>;
  onUpdateQty: (productId: string, variantLabel: string, delta: number) => void;
  onPlaceOrder: (payload: {
    deliveryAddress: string;
    landmark: string;
    paymentMethod: OrderPaymentMethod;
    promoCode: string;
    upiUtr?: string;
    upiApp?: string;
    upiId?: string;
  }) => Promise<void>;
  onNotify: (title: string, message: string, tone?: 'success' | 'warning' | 'error' | 'info') => void;
}

const BIRPARA_LANDMARKS = [
  'Birpara Chowpathy',
  'Station Road, Durga Mandir',
  'Birpara State Hospital Gate',
  'Dimdima Tea Garden Gate',
];

export function CartDrawer({
  open,
  onClose,
  items,
  settings,
  promos,
  initialUpiId = '',
  onSaveUpiId,
  onUpdateQty,
  onPlaceOrder,
  onNotify,
}: CartDrawerProps) {
  const [deliveryAddress, setDeliveryAddress] = useState('Station Road, Birpara');
  const [landmark, setLandmark] = useState('Birpara Chowpathy');
  const [promoInput, setPromoInput] = useState('');
  const [appliedPromoCode, setAppliedPromoCode] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<OrderPaymentMethod>('COD');
  const initialUpiCheck = validateUpiId(initialUpiId);
  const [upiVerifiedInfo, setUpiVerifiedInfo] = useState<UpiVerifiedInfo | null>(
    initialUpiCheck.valid
      ? {
          upiId: initialUpiCheck.normalized,
          appName: initialUpiCheck.appLabel,
          amount: 0,
          utr: '',
        }
      : null
  );
  const [submitting, setSubmitting] = useState(false);

  const totals = calculateCartTotals(items, settings, appliedPromoCode, promos);

  if (!open) return null;

  const handleUseLocation = () => {
    if (!navigator.geolocation) {
      setDeliveryAddress('Birpara Chowpathy (GPS Unavailable)');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = pos.coords.latitude.toFixed(4);
        const lng = pos.coords.longitude.toFixed(4);
        setDeliveryAddress(`Birpara Pin (${lat}, ${lng})`);
        onNotify('Location Added', 'Current GPS coordinates added to delivery address.', 'success');
      },
      () => {
        onNotify('Location Notice', 'Could not read GPS. Pick a Birpara landmark below.', 'info');
      },
      { timeout: 4000 }
    );
  };

  const handleApplyPromo = () => {
    const clean = promoInput.trim().toUpperCase();
    setAppliedPromoCode(clean);
    const preview = calculateCartTotals(items, settings, clean, promos);
    if (preview.promoError) {
      onNotify('Promo Notice', preview.promoError, 'warning');
    } else if (preview.appliedPromo) {
      onNotify('Promo Applied', `${preview.appliedPromo} applied to your order.`, 'success');
    }
  };

  const handleCheckout = async () => {
    if (totals.count === 0) {
      onNotify('Empty Cart', 'Add items before placing an order.', 'warning');
      return;
    }
    if (!totals.meetsMinimum) {
      onNotify(
        `Minimum Order ₹${settings.minOrderAmount}`,
        `Add ₹${totals.amountNeededForMin} more to place your order.`,
        'warning'
      );
      return;
    }
    if (!deliveryAddress.trim()) {
      onNotify('Address Required', 'Enter your Birpara delivery address.', 'warning');
      return;
    }
    if (paymentMethod === 'UPI' && !upiVerifiedInfo) {
      onNotify(
        'Connect Your UPI ID',
        'Enter and save your UPI ID above (from any UPI app), or select Cash on Delivery.',
        'warning'
      );
      return;
    }

    setSubmitting(true);
    try {
      await onPlaceOrder({
        deliveryAddress: deliveryAddress.trim(),
        landmark: landmark.trim(),
        paymentMethod,
        promoCode: totals.appliedPromo || '',
        upiUtr: paymentMethod === 'UPI' ? upiVerifiedInfo?.utr : undefined,
        upiApp: paymentMethod === 'UPI' ? upiVerifiedInfo?.appName : undefined,
        upiId: paymentMethod === 'UPI' ? upiVerifiedInfo?.upiId : undefined,
      });
      setUpiVerifiedInfo(null);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/50">
      <div className="w-full sm:max-w-md bg-white dark:bg-[#161618] text-[#111111] dark:text-neutral-100 h-full flex flex-col shadow-2xl">
        <div className="p-4 sm:p-5 bg-[#FCEE00] text-[#111111] flex items-center justify-between">
          <div>
            <h2 className="text-base font-extrabold">Your Cart &amp; Checkout</h2>
            <p className="text-xs font-semibold opacity-80 tabular-nums">
              {totals.count} item{totals.count === 1 ? '' : 's'}
            </p>
          </div>
          <button
            type="button"
            aria-label="Close cart drawer"
            onClick={onClose}
            className="min-w-[40px] min-h-[40px] rounded-xl hover:bg-black/10 flex items-center justify-center"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-5">
          {items.length === 0 ? (
            <div className="py-12 text-center text-xs font-semibold text-neutral-500">
              Your cart is empty. Add groceries, momos, or sweets to begin.
            </div>
          ) : (
            <>
              <div className="space-y-2.5">
                {items.map((item) => (
                  <div
                    key={`${item.productId}-${item.variantLabel}`}
                    className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-neutral-50 border border-neutral-200"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-[#111111] truncate">{item.name}</div>
                      <div className="text-[11px] text-neutral-500">
                        {item.variantLabel} · <span className="tabular-nums">₹{item.unitPrice} × {item.qty}</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        aria-label={`Decrease ${item.name}`}
                        onClick={() => onUpdateQty(item.productId, item.variantLabel, -1)}
                        className="w-7 h-7 rounded-lg bg-white border border-neutral-300 flex items-center justify-center"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <span className="text-xs font-extrabold w-5 text-center tabular-nums">
                        {item.qty}
                      </span>
                      <button
                        type="button"
                        aria-label={`Increase ${item.name}`}
                        onClick={() => onUpdateQty(item.productId, item.variantLabel, 1)}
                        className="w-7 h-7 rounded-lg bg-[#111111] text-[#FCEE00] flex items-center justify-center"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              {/* Delivery Address & Landmark */}
              <div className="space-y-2.5 pt-2 border-t border-neutral-100">
                <div className="flex items-center justify-between">
                  <label htmlFor="checkout-address" className="text-xs font-bold text-[#111111]">
                    Birpara Delivery Address
                  </label>
                  <button
                    type="button"
                    onClick={handleUseLocation}
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-[#111111] underline"
                  >
                    <LocateFixed className="w-3.5 h-3.5" />
                    <span>Use GPS</span>
                  </button>
                </div>
                <input
                  id="checkout-address"
                  type="text"
                  value={deliveryAddress}
                  onChange={(e) => setDeliveryAddress(e.target.value)}
                  placeholder="House / Ward / Street in Birpara"
                  className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-neutral-300 text-xs"
                />
                <div className="flex flex-wrap gap-1.5">
                  {BIRPARA_LANDMARKS.map((lm) => (
                    <button
                      key={lm}
                      type="button"
                      onClick={() => {
                        setLandmark(lm);
                        setDeliveryAddress(lm);
                      }}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition ${
                        landmark === lm
                          ? 'bg-[#111111] text-[#FCEE00] border-[#111111]'
                          : 'bg-neutral-50 text-neutral-700 border-neutral-200'
                      }`}
                    >
                      {lm}
                    </button>
                  ))}
                </div>
              </div>

              {/* Promo Code */}
              <div className="space-y-2 pt-2 border-t border-neutral-100">
                <label htmlFor="checkout-promo" className="block text-xs font-bold text-[#111111]">
                  Promo Code
                </label>
                <div className="flex gap-2">
                  <input
                    id="checkout-promo"
                    type="text"
                    value={promoInput}
                    onChange={(e) => setPromoInput(e.target.value.toUpperCase())}
                    placeholder="Try BIRPARA10 or FREEDEL"
                    className="flex-1 min-h-[40px] px-3 py-1.5 rounded-xl border border-neutral-300 text-xs font-mono uppercase"
                  />
                  <button
                    type="button"
                    onClick={handleApplyPromo}
                    className="min-h-[40px] px-4 py-1.5 rounded-xl bg-neutral-100 hover:bg-[#FCEE00] text-xs font-bold text-[#111111] whitespace-nowrap"
                  >
                    Apply
                  </button>
                </div>
                {totals.promoError && (
                  <p className="text-[11px] font-semibold text-rose-600">{totals.promoError}</p>
                )}
                {totals.appliedPromo && (
                  <p className="text-[11px] font-semibold text-emerald-700">
                    Code {totals.appliedPromo} applied.
                  </p>
                )}
              </div>

              {/* Payment Method */}
              <div className="space-y-2.5 pt-2 border-t border-neutral-100">
                <span className="block text-xs font-bold text-[#111111]">Payment Method</span>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setPaymentMethod('COD')}
                    className={`min-h-[42px] px-3 py-2 rounded-xl text-xs font-bold border transition ${
                      paymentMethod === 'COD'
                        ? 'bg-[#111111] text-[#FCEE00] border-[#111111]'
                        : 'bg-white text-neutral-700 border-neutral-300'
                    }`}
                  >
                    Cash on Delivery
                  </button>
                  <button
                    type="button"
                    onClick={() => setPaymentMethod('UPI')}
                    className={`min-h-[42px] px-3 py-2 rounded-xl text-xs font-bold border transition ${
                      paymentMethod === 'UPI'
                        ? 'bg-[#111111] text-[#FCEE00] border-[#111111]'
                        : 'bg-white text-neutral-700 border-neutral-300'
                    }`}
                  >
                    Pay via UPI
                  </button>
                </div>

                {paymentMethod === 'UPI' && (
                  <UpiPaymentWidget
                    compact
                    title="Pay via UPI (Any UPI App)"
                    subtitle="Save your UPI ID and launch PhonePe, GPay, Paytm, BHIM, or scan QR."
                    defaultAmount={Math.max(1, totals.total)}
                    allowCustomAmount
                    initialUpiId={initialUpiId}
                    paymentNote="A2Z Bazar Order"
                    verifiedInfo={upiVerifiedInfo}
                    submitLabel="Save UPI ID & Confirm"
                    onConfirmUtr={async (info) => {
                      setUpiVerifiedInfo(info);
                      await onSaveUpiId?.(info.upiId, info.appName);
                      onNotify('UPI Ready', `${info.upiId} saved for your order.`, 'success');
                    }}
                    onResetVerified={() => setUpiVerifiedInfo(null)}
                  />
                )}
              </div>
            </>
          )}
        </div>

        <div className="p-4 sm:p-5 border-t border-neutral-200 bg-neutral-50 space-y-2 pb-safe">
          {!totals.meetsMinimum && totals.subtotal > 0 && (
            <p className="text-xs font-semibold text-amber-800">
              Add ₹{totals.amountNeededForMin} more to meet the ₹{settings.minOrderAmount} minimum order.
            </p>
          )}
          <div className="flex items-center justify-between text-xs text-neutral-600">
            <span>Subtotal</span>
            <span className="font-bold text-[#111111] tabular-nums">₹{totals.subtotal}</span>
          </div>
          <div className="flex items-center justify-between text-xs text-neutral-600">
            <span>Delivery Fee (Free ₹{settings.freeDeliveryAbove}+)</span>
            <span className="font-bold text-[#111111] tabular-nums">
              {totals.deliveryFee === 0 && totals.subtotal > 0 ? 'FREE' : `₹${totals.deliveryFee}`}
            </span>
          </div>
          {totals.discountAmount > 0 && (
            <div className="flex items-center justify-between text-xs text-emerald-700">
              <span>Promo Discount</span>
              <span className="font-bold tabular-nums">-₹{totals.discountAmount}</span>
            </div>
          )}
          <div className="flex items-center justify-between text-base font-extrabold text-[#111111] pt-2 border-t border-neutral-200">
            <span>Total Payable</span>
            <span className="tabular-nums">₹{totals.total}</span>
          </div>
          <button
            type="button"
            disabled={submitting || items.length === 0}
            onClick={handleCheckout}
            className="w-full min-h-[48px] py-3 rounded-xl bg-[#111111] hover:bg-neutral-800 disabled:opacity-50 text-[#FCEE00] font-extrabold text-sm transition"
          >
            {submitting ? 'Placing Order...' : `Place ${paymentMethod} Order · ₹${totals.total}`}
          </button>
        </div>
      </div>
    </div>
  );
}
