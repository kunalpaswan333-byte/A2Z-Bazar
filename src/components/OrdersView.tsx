import { useState } from 'react';
import { Star } from 'lucide-react';
import { canCustomerCancelOrder, getOrderProgressionSteps } from '../lib/bazarRules';
import type { OrderRecord } from '../types/bazar';

interface OrdersViewProps {
  orders: OrderRecord[];
  onCancelOrder: (orderId: string) => Promise<void>;
  onRateOrder: (orderId: string, rating: number, note: string) => Promise<void>;
}

export function OrdersView({ orders, onCancelOrder, onRateOrder }: OrdersViewProps) {
  const [filter, setFilter] = useState<'all' | 'active' | 'completed'>('all');
  const [draftRatings, setDraftRatings] = useState<Record<string, { rating: number; note: string }>>({});

  const visibleOrders = orders.filter((ord) => {
    if (filter === 'active') return !ord.otpVerified && ord.status !== 'Cancelled' && ord.status !== 'Rejected';
    if (filter === 'completed') return ord.otpVerified || ord.status === 'Delivered';
    return true;
  });

  return (
    <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 py-6 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-[#111111] dark:text-white">My Orders &amp; Delivery OTP</h1>
          <p className="text-xs sm:text-sm text-neutral-500 dark:text-neutral-400">
            Track live delivery progress and share your 4-digit Delivery OTP only upon handover.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-neutral-100 dark:bg-neutral-900 rounded-xl border border-neutral-200 dark:border-neutral-800 self-start">
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'active', label: 'Active' },
              { id: 'completed', label: 'Completed' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition ${
                filter === tab.id
                  ? 'bg-[#111111] text-[#FCEE00]'
                  : 'text-neutral-600 dark:text-neutral-300 hover:text-[#111111]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {visibleOrders.length === 0 ? (
        <div className="bg-white dark:bg-[#161618] rounded-2xl border border-neutral-200 dark:border-neutral-800 p-8 text-center text-xs font-semibold text-neutral-500 dark:text-neutral-400">
          No orders in this filter yet.
        </div>
      ) : (
        <div className="space-y-4">
          {visibleOrders.map((ord) => {
            const { steps, currentIndex } = getOrderProgressionSteps(ord);
            const draft = draftRatings[ord.id] || { rating: 5, note: '' };

            return (
              <article
                key={ord.id}
                className="bg-white dark:bg-[#161618] rounded-2xl border border-neutral-200 dark:border-neutral-800 p-5 space-y-4"
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-mono-num font-bold text-[#111111]">{ord.id}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-bold text-neutral-800">
                        {ord.otpVerified ? 'Delivered & Verified' : ord.status}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="text-neutral-500">{ord.paymentMethod}</span>
                      <span aria-hidden="true">·</span>
                      <span className="text-neutral-500">{ord.createdAt}</span>
                    </div>
                    <p className="text-sm font-bold text-[#111111]">{ord.summary}</p>
                    <p className="text-xs text-neutral-500">
                      Address: {ord.deliveryAddress} · Rider: {ord.riderName} ({ord.riderVehicle})
                    </p>
                    {ord.upiUtr && (
                      <p className="text-xs font-semibold text-emerald-700">
                        Paid via {ord.upiApp || 'UPI'} · UTR: <span className="font-mono">{ord.upiUtr}</span>
                      </p>
                    )}
                    {ord.receiverName && (
                      <p className="text-xs text-neutral-600">
                        Parcel Receiver: {ord.receiverName} ({ord.receiverPhone})
                      </p>
                    )}
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-5 pt-2 sm:pt-0 border-t sm:border-t-0 border-neutral-100 shrink-0">
                    <div>
                      <div className="text-[11px] font-medium text-neutral-500">Delivery OTP</div>
                      <div className="text-lg font-mono-num font-bold text-[#111111] tracking-widest">
                        {ord.deliveryOtp}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-[11px] font-medium text-neutral-500">Total</div>
                      <div className="text-lg font-extrabold text-[#111111] tabular-nums">
                        ₹{ord.grossAmount}
                      </div>
                    </div>
                  </div>
                </div>

                {ord.status !== 'Cancelled' && ord.status !== 'Rejected' && (
                  <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 pt-2 border-t border-neutral-100">
                    {steps.map((stepName, idx) => {
                      const done = idx <= currentIndex || ord.otpVerified;
                      return (
                        <div
                          key={stepName}
                          className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold text-center border ${
                            done
                              ? 'bg-[#FFFDF0] border-[#FCEE00] text-[#111111]'
                              : 'bg-neutral-50 border-neutral-200 text-neutral-400'
                          }`}
                        >
                          {stepName}
                        </div>
                      );
                    })}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  {canCustomerCancelOrder(ord.status) && !ord.otpVerified && (
                    <button
                      type="button"
                      onClick={() => onCancelOrder(ord.id)}
                      className="min-h-[38px] px-3.5 py-1.5 rounded-xl border border-rose-200 text-rose-700 hover:bg-rose-50 text-xs font-bold transition"
                    >
                      Cancel Order
                    </button>
                  )}

                  {(ord.otpVerified || ord.status === 'Delivered') && !ord.rating && (
                    <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                      <div className="flex items-center gap-1">
                        {[1, 2, 3, 4, 5].map((star) => (
                          <button
                            key={star}
                            type="button"
                            aria-label={`Rate ${star} stars for ${ord.id}`}
                            onClick={() =>
                              setDraftRatings((prev) => ({
                                ...prev,
                                [ord.id]: { ...draft, rating: star },
                              }))
                            }
                            className="p-1"
                          >
                            <Star
                              className={`w-4 h-4 ${
                                star <= draft.rating
                                  ? 'fill-[#FCEE00] text-[#111111]'
                                  : 'text-neutral-300'
                              }`}
                            />
                          </button>
                        ))}
                      </div>
                      <input
                        type="text"
                        placeholder="Quick feedback (optional)"
                        value={draft.note}
                        onChange={(e) =>
                          setDraftRatings((prev) => ({
                            ...prev,
                            [ord.id]: { ...draft, note: e.target.value },
                          }))
                        }
                        className="min-h-[36px] px-3 py-1 rounded-xl border border-neutral-300 text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => onRateOrder(ord.id, draft.rating, draft.note)}
                        className="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-[#111111] text-[#FCEE00] text-xs font-bold"
                      >
                        Submit Rating
                      </button>
                    </div>
                  )}

                  {ord.rating && (
                    <div className="text-xs font-semibold text-neutral-700">
                      Your Rating: ★ {ord.rating}/5 {ord.ratingNote ? `· "${ord.ratingNote}"` : ''}
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </main>
  );
}
