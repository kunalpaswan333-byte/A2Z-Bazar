import { useState, type FormEvent } from 'react';
import type {
  BazarSettings,
  BazarUser,
  OrderRecord,
  PendingPartnerRequest,
  Product,
  PromoCode,
  SupportLog,
  UserPermissions,
} from '../types/bazar';

interface AdminViewProps {
  settings: BazarSettings;
  users: BazarUser[];
  pendingRequests: PendingPartnerRequest[];
  supportLogs: SupportLog[];
  promos: PromoCode[];
  orders: OrderRecord[];
  products: Product[];
  onDecision: (reqId: string, decision: 'approve' | 'reject') => Promise<void>;
  onTogglePermission: (userId: string, permission: keyof UserPermissions) => Promise<void>;
  onRemoveUser: (userId: string) => Promise<void>;
  onSaveSettings: (patch: Partial<BazarSettings>) => Promise<void>;
  onCreatePromo: (payload: {
    code: string;
    type: 'percent' | 'free_delivery' | 'flat';
    value: number;
    minOrder: number;
  }) => Promise<void>;
}

export function AdminView({
  settings,
  users,
  pendingRequests,
  supportLogs,
  promos,
  orders,
  products,
  onDecision,
  onTogglePermission,
  onRemoveUser,
  onSaveSettings,
  onCreatePromo,
}: AdminViewProps) {
  const [cfg, setCfg] = useState<BazarSettings>(settings);
  const [promoCode, setPromoCode] = useState('');
  const [promoType, setPromoType] = useState<'percent' | 'free_delivery' | 'flat'>('percent');
  const [promoValue, setPromoValue] = useState(10);
  const [promoMinOrder, setPromoMinOrder] = useState(100);
  const [saving, setSaving] = useState(false);

  const totalGrossRevenue = orders
    .filter((o) => o.status !== 'Cancelled' && o.status !== 'Rejected')
    .reduce((sum, o) => sum + o.grossAmount, 0);

  const handleSaveSettings = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSaveSettings(cfg);
    } finally {
      setSaving(false);
    }
  };

  const handleCreatePromo = async (e: FormEvent) => {
    e.preventDefault();
    if (!promoCode.trim()) return;
    await onCreatePromo({
      code: promoCode.trim().toUpperCase(),
      type: promoType,
      value: promoValue,
      minOrder: promoMinOrder,
    });
    setPromoCode('');
  };

  const partnerPendingRequests = pendingRequests.filter(
    (req) => req.role === 'seller' || req.role === 'rider'
  );

  return (
    <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 space-y-6">
      <section className="bg-[#111111] text-white rounded-3xl p-6 sm:p-7 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <span className="text-xs font-bold text-[#FCEE00]">Super Admin Control Center</span>
          <h1 className="text-2xl font-extrabold mt-1">A2Z Bazar Operations &amp; Approvals</h1>
          <p className="text-xs sm:text-sm text-neutral-300 mt-1">
            Approve Seller &amp; Rider applications to activate their dashboards, adjust Birpara fares, and manage promo codes.
          </p>
        </div>
        <div className="text-left sm:text-right shrink-0">
          <div className="text-xs text-neutral-400">Active Gross Volume</div>
          <div className="text-2xl font-extrabold text-[#FCEE00] tabular-nums">
            ₹{totalGrossRevenue}
          </div>
        </div>
      </section>

      {/* KPIs */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-[#161618] p-4 rounded-2xl border border-neutral-200 dark:border-neutral-800">
          <div className="text-xs font-semibold text-neutral-500 dark:text-neutral-400">Seller &amp; Rider Queue</div>
          <div className="text-2xl font-extrabold text-amber-700 dark:text-amber-400 mt-1 tabular-nums">
            {partnerPendingRequests.length}
          </div>
        </div>
        <div className="bg-white dark:bg-[#161618] p-4 rounded-2xl border border-neutral-200 dark:border-neutral-800">
          <div className="text-xs font-semibold text-neutral-500 dark:text-neutral-400">Active Members</div>
          <div className="text-2xl font-extrabold text-[#111111] dark:text-white mt-1 tabular-nums">
            {users.length}
          </div>
        </div>
        <div className="bg-white dark:bg-[#161618] p-4 rounded-2xl border border-neutral-200 dark:border-neutral-800">
          <div className="text-xs font-semibold text-neutral-500 dark:text-neutral-400">Catalog Items</div>
          <div className="text-2xl font-extrabold text-[#111111] dark:text-white mt-1 tabular-nums">
            {products.length}
          </div>
        </div>
        <div className="bg-white dark:bg-[#161618] p-4 rounded-2xl border border-neutral-200 dark:border-neutral-800">
          <div className="text-xs font-semibold text-neutral-500 dark:text-neutral-400">Total Orders &amp; Rides</div>
          <div className="text-2xl font-extrabold text-[#111111] dark:text-white mt-1 tabular-nums">
            {orders.length}
          </div>
        </div>
      </section>

      {/* Pending Approvals (Strictly Sellers & Riders Only) */}
      <section className="bg-white dark:bg-[#161618] rounded-3xl border border-neutral-200 dark:border-neutral-800 p-6 space-y-4">
        <div>
          <h2 className="text-lg font-extrabold text-[#111111] dark:text-white">
            Pending Seller &amp; Rider Approvals
          </h2>
          <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
            Customers enter the Customer Dashboard automatically. Review and activate Seller &amp; Rider partners here.
          </p>
        </div>
        {partnerPendingRequests.length === 0 ? (
          <p className="text-xs text-neutral-500 dark:text-neutral-400">No pending Seller or Rider approvals right now.</p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {partnerPendingRequests.map((req) => (
              <div
                key={req.id}
                className="p-4 rounded-2xl border border-neutral-200 bg-neutral-50 space-y-3"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-extrabold text-[#111111]">{req.name}</span>
                    <span className="text-xs font-bold uppercase text-neutral-700">{req.role}</span>
                  </div>
                  <div className="text-xs text-neutral-600 mt-0.5">
                    +91 {req.phone} · {req.email}
                  </div>
                  {req.shopName && (
                    <div className="text-xs font-bold text-[#111111] mt-1">
                      Store: {req.shopName} ·{' '}
                      {req.category === 'Others' && req.customCategory
                        ? req.customCategory
                        : req.category}
                    </div>
                  )}
                  <div className="text-xs font-semibold text-neutral-800 mt-1">{req.note}</div>
                  {req.upiId && (
                    <div className="text-xs font-semibold text-emerald-700 mt-1">
                      UPI: {req.upiId} · Verified
                    </div>
                  )}
                  {req.termsAcceptedAt && (
                    <div className="text-[11px] text-neutral-500 mt-0.5">
                      Terms &amp; Conditions accepted
                    </div>
                  )}
                  {(req.shopPhoto || req.ownerPhoto) && (
                    <div className="grid grid-cols-2 gap-2.5 mt-2.5">
                      {req.shopPhoto && (
                        <div className="rounded-xl overflow-hidden border border-neutral-200 bg-white">
                          <img
                            src={req.shopPhoto}
                            alt={`${req.shopName || req.name} shop`}
                            referrerPolicy="no-referrer"
                            className="w-full h-24 object-cover"
                          />
                          <div className="px-2 py-1 text-[10px] font-bold text-neutral-600">
                            Shop Photo
                          </div>
                        </div>
                      )}
                      {req.ownerPhoto && (
                        <div className="rounded-xl overflow-hidden border border-neutral-200 bg-white">
                          <img
                            src={req.ownerPhoto}
                            alt={`${req.name} profile`}
                            referrerPolicy="no-referrer"
                            className="w-full h-24 object-cover"
                          />
                          <div className="px-2 py-1 text-[10px] font-bold text-neutral-600">
                            Owner Photo
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => onDecision(req.id, 'approve')}
                    className="flex-1 min-h-[40px] rounded-xl bg-[#111111] text-[#FCEE00] text-xs font-extrabold"
                  >
                    Approve &amp; Activate
                  </button>
                  <button
                    type="button"
                    onClick={() => onDecision(req.id, 'reject')}
                    className="px-4 min-h-[40px] rounded-xl border border-rose-200 text-rose-700 text-xs font-bold"
                  >
                    Reject
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Active Members & Permissions */}
      <section className="bg-white rounded-3xl border border-neutral-200 p-6 space-y-4">
        <h2 className="text-lg font-extrabold text-[#111111]">Active Members &amp; Role Access</h2>
        <div className="space-y-3">
          {users.map((u) => (
            <div
              key={u.id}
              className="p-4 rounded-2xl border border-neutral-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
            >
              <div>
                <div className="text-sm font-extrabold text-[#111111]">
                  {u.name} · <span className="text-xs font-semibold uppercase text-neutral-500">{u.role}</span>
                </div>
                <div className="text-xs text-neutral-500">
                  +91 {u.phone} · {u.email}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {(['shopping', 'rides', 'seller', 'rider'] as const).map((perm) => (
                  <button
                    key={perm}
                    type="button"
                    onClick={() => onTogglePermission(u.id, perm)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold border ${
                      u.permissions[perm]
                        ? 'bg-[#111111] text-[#FCEE00] border-[#111111]'
                        : 'bg-white text-neutral-500 border-neutral-200'
                    }`}
                  >
                    {u.permissions[perm] ? '✓' : '✕'} {perm}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => onRemoveUser(u.id)}
                  className="px-3 py-1.5 rounded-xl bg-rose-600 text-white text-xs font-bold"
                >
                  Remove
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Birpara Pricing, Commissions & Promo Codes */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <form
          onSubmit={handleSaveSettings}
          className="lg:col-span-7 bg-white rounded-3xl border border-neutral-200 p-6 space-y-4"
        >
          <h2 className="text-lg font-extrabold text-[#111111]">
            Birpara Order Rules, Ride Fares &amp; Commissions
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div>
              <label htmlFor="adm-min-order" className="block text-xs font-bold text-neutral-700 mb-1">
                Min Order (₹)
              </label>
              <input
                id="adm-min-order"
                type="number"
                value={cfg.minOrderAmount}
                onChange={(e) => setCfg({ ...cfg, minOrderAmount: Number(e.target.value) })}
                className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-neutral-300 text-sm font-bold tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="adm-small-fee" className="block text-xs font-bold text-neutral-700 mb-1">
                Small-Order Fee (₹)
              </label>
              <input
                id="adm-small-fee"
                type="number"
                value={cfg.smallOrderFee}
                onChange={(e) => setCfg({ ...cfg, smallOrderFee: Number(e.target.value) })}
                className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-neutral-300 text-sm font-bold tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="adm-free-above" className="block text-xs font-bold text-neutral-700 mb-1">
                Free Delivery Above (₹)
              </label>
              <input
                id="adm-free-above"
                type="number"
                value={cfg.freeDeliveryAbove}
                onChange={(e) => setCfg({ ...cfg, freeDeliveryAbove: Number(e.target.value) })}
                className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-neutral-300 text-sm font-bold tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="adm-ride-base" className="block text-xs font-bold text-neutral-700 mb-1">
                Ride Base (₹)
              </label>
              <input
                id="adm-ride-base"
                type="number"
                value={cfg.rideBaseFare}
                onChange={(e) => setCfg({ ...cfg, rideBaseFare: Number(e.target.value) })}
                className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-neutral-300 text-sm font-bold tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="adm-ride-inside" className="block text-xs font-bold text-neutral-700 mb-1">
                Inside Extra/km (₹)
              </label>
              <input
                id="adm-ride-inside"
                type="number"
                value={cfg.ridePerKmInside}
                onChange={(e) => setCfg({ ...cfg, ridePerKmInside: Number(e.target.value) })}
                className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-neutral-300 text-sm font-bold tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="adm-ride-outside" className="block text-xs font-bold text-neutral-700 mb-1">
                Outside/km (₹)
              </label>
              <input
                id="adm-ride-outside"
                type="number"
                value={cfg.ridePerKmOutside}
                onChange={(e) => setCfg({ ...cfg, ridePerKmOutside: Number(e.target.value) })}
                className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-neutral-300 text-sm font-bold tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="adm-rider-comm" className="block text-xs font-bold text-neutral-700 mb-1">
                Rider Fee (%)
              </label>
              <input
                id="adm-rider-comm"
                type="number"
                step="0.5"
                value={cfg.riderCommissionPct}
                onChange={(e) => setCfg({ ...cfg, riderCommissionPct: Number(e.target.value) })}
                className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-neutral-300 text-sm font-bold tabular-nums"
              />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="adm-support-phone" className="block text-xs font-bold text-neutral-700 mb-1">
                WhatsApp Support Number (10 digits)
              </label>
              <input
                id="adm-support-phone"
                type="tel"
                value={cfg.supportPhone}
                onChange={(e) => setCfg({ ...cfg, supportPhone: e.target.value })}
                placeholder="Optional WhatsApp support route"
                className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-neutral-300 text-sm tabular-nums"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="min-h-[42px] px-5 py-2 rounded-xl bg-[#111111] text-[#FCEE00] text-xs font-extrabold"
          >
            {saving ? 'Saving...' : 'Save Rules & Commissions'}
          </button>
        </form>

        <div className="lg:col-span-5 bg-white rounded-3xl border border-neutral-200 p-6 space-y-4">
          <h2 className="text-lg font-extrabold text-[#111111]">Promo Codes</h2>
          <form onSubmit={handleCreatePromo} className="space-y-2.5">
            <div className="grid grid-cols-2 gap-2.5">
              <input
                type="text"
                placeholder="Code (e.g., DIWALI20)"
                value={promoCode}
                onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
                className="min-h-[40px] px-3 py-1.5 rounded-xl border border-neutral-300 text-xs font-mono uppercase"
              />
              <select
                value={promoType}
                onChange={(e) =>
                  setPromoType(e.target.value as 'percent' | 'free_delivery' | 'flat')
                }
                className="min-h-[40px] px-3 py-1.5 rounded-xl border border-neutral-300 text-xs font-semibold"
              >
                <option value="percent">% Discount</option>
                <option value="flat">Flat ₹ Off</option>
                <option value="free_delivery">Free Delivery</option>
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <input
                type="number"
                placeholder="Value"
                value={promoValue}
                onChange={(e) => setPromoValue(Number(e.target.value))}
                className="min-h-[40px] px-3 py-1.5 rounded-xl border border-neutral-300 text-xs tabular-nums"
              />
              <input
                type="number"
                placeholder="Min Order ₹"
                value={promoMinOrder}
                onChange={(e) => setPromoMinOrder(Number(e.target.value))}
                className="min-h-[40px] px-3 py-1.5 rounded-xl border border-neutral-300 text-xs tabular-nums"
              />
            </div>
            <button
              type="submit"
              className="w-full min-h-[40px] rounded-xl bg-[#FCEE00] text-[#111111] text-xs font-extrabold"
            >
              + Add / Update Promo Code
            </button>
          </form>

          <div className="space-y-2 pt-2 border-t border-neutral-100">
            {promos.map((p) => (
              <div
                key={p.code}
                className="p-2.5 rounded-xl bg-neutral-50 border border-neutral-200 flex items-center justify-between text-xs"
              >
                <span className="font-mono-num font-bold text-[#111111]">{p.code}</span>
                <span className="text-neutral-600">{p.description}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Support Logs */}
      <section className="bg-white rounded-3xl border border-neutral-200 p-6 space-y-3">
        <h2 className="text-lg font-extrabold text-[#111111]">WhatsApp Support Log</h2>
        <div className="space-y-2">
          {supportLogs.map((log) => (
            <div
              key={log.id}
              className="p-3 rounded-xl bg-neutral-50 border border-neutral-200 text-xs flex items-center justify-between gap-2"
            >
              <div>
                <strong>{log.sender}:</strong> {log.message}
              </div>
              <span className="text-neutral-400 whitespace-nowrap">{log.time}</span>
            </div>
          ))}
        </div>
      </section>
    </main>
  );
}
