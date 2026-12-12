import { useState } from 'react';
import { calculateRiderSettlement } from '../lib/bazarRules';
import type { BazarSettings, OrderRecord, OrderStatus } from '../types/bazar';

interface RiderViewProps {
  settings: BazarSettings;
  orders: OrderRecord[];
  onToggleDuty: (onDuty: boolean) => Promise<void>;
  onAdvanceStatus: (orderId: string, status: OrderStatus) => Promise<void>;
  onVerifyDeliveryOtp: (orderId: string, otp: string) => Promise<void>;
}

export function RiderView({
  settings,
  orders,
  onToggleDuty,
  onAdvanceStatus,
  onVerifyDeliveryOtp,
}: RiderViewProps) {
  const [taskFilter, setTaskFilter] = useState<'all' | 'active'>('all');
  const [otpInputs, setOtpInputs] = useState<Record<string, string>>({});

  const settlement = calculateRiderSettlement(orders, settings.riderCommissionPct);

  const visibleTasks = orders.filter((ord) => {
    if (ord.status === 'Cancelled' || ord.status === 'Rejected') return false;
    if (taskFilter === 'active') return !ord.otpVerified;
    return true;
  });

  return (
    <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-6 space-y-6">
      {/* Duty Status & Wallet Settlement Summary */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-4 bg-white dark:bg-[#161618] rounded-3xl border border-neutral-200 dark:border-neutral-800 p-6 flex flex-col justify-between gap-4">
          <div>
            <span className="text-xs font-bold text-neutral-500 dark:text-neutral-400">Rider Panel · Duty Control</span>
            <h1 className="text-xl font-extrabold text-[#111111] dark:text-white mt-1">
              Rider Dashboard
            </h1>
            <p className="text-xs text-neutral-600 dark:text-neutral-400 mt-1">
              Pick up directly at shops without shop OTP, then verify customer Delivery OTP at handover.
            </p>
          </div>
          <div className="flex items-center justify-between pt-3 border-t border-neutral-100 dark:border-neutral-800">
            <span className="text-xs font-bold text-[#111111] dark:text-white">
              {settings.riderOnDuty ? 'On Duty' : 'Off Duty'}
            </span>
            <button
              type="button"
              onClick={() => onToggleDuty(!settings.riderOnDuty)}
              className={`min-h-[40px] px-4 py-2 rounded-xl text-xs font-extrabold transition ${
                settings.riderOnDuty
                  ? 'bg-[#111111] text-[#FCEE00]'
                  : 'bg-neutral-200 text-neutral-800'
              }`}
            >
              {settings.riderOnDuty ? 'Go Offline' : 'Go Online'}
            </button>
          </div>
        </div>

        <div className="lg:col-span-8 grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="bg-white dark:bg-[#161618] rounded-2xl border border-neutral-200 dark:border-neutral-800 p-4">
            <div className="text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">Completed Tasks</div>
            <div className="text-2xl font-extrabold text-[#111111] dark:text-white mt-1 tabular-nums">
              {settlement.completedTasks}
            </div>
          </div>
          <div className="bg-white dark:bg-[#161618] rounded-2xl border border-neutral-200 dark:border-neutral-800 p-4">
            <div className="text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">COD Cash Collected</div>
            <div className="text-2xl font-extrabold text-[#111111] dark:text-white mt-1 tabular-nums">
              ₹{settlement.codCashCollected}
            </div>
          </div>
          <div className="bg-white dark:bg-[#161618] rounded-2xl border border-neutral-200 dark:border-neutral-800 p-4">
            <div className="text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">Net Earnings</div>
            <div className="text-2xl font-extrabold text-emerald-700 dark:text-emerald-400 mt-1 tabular-nums">
              ₹{settlement.netEarningTotal}
            </div>
          </div>
          <div className="bg-white dark:bg-[#161618] rounded-2xl border border-neutral-200 dark:border-neutral-800 p-4">
            <div className="text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">
              Platform Fee ({settings.riderCommissionPct}%)
            </div>
            <div className="text-2xl font-extrabold text-neutral-800 dark:text-neutral-200 mt-1 tabular-nums">
              ₹{settlement.cashToSettleWithAdmin}
            </div>
          </div>
        </div>
      </section>

      {/* Active & Completed Tasks */}
      <section className="bg-white dark:bg-[#161618] rounded-3xl border border-neutral-200 dark:border-neutral-800 p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h2 className="text-lg font-extrabold text-[#111111] dark:text-white">Assigned Deliveries &amp; Rides</h2>
          <div className="flex gap-1.5 p-1 bg-neutral-100 rounded-xl border border-neutral-200 self-start">
            <button
              type="button"
              onClick={() => setTaskFilter('all')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold ${
                taskFilter === 'all' ? 'bg-[#111111] text-[#FCEE00]' : 'text-neutral-700'
              }`}
            >
              All Tasks
            </button>
            <button
              type="button"
              onClick={() => setTaskFilter('active')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold ${
                taskFilter === 'active' ? 'bg-[#111111] text-[#FCEE00]' : 'text-neutral-700'
              }`}
            >
              Active OTP Pending
            </button>
          </div>
        </div>

        {visibleTasks.length === 0 ? (
          <div className="p-8 text-center text-xs font-semibold text-neutral-500 bg-neutral-50 rounded-2xl">
            No tasks match this filter.
          </div>
        ) : (
          <div className="space-y-3">
            {visibleTasks.map((ord) => {
              const feeCut = Math.round(
                (ord.grossAmount * Number(settings.riderCommissionPct || 0)) / 100
              );
              const netEarning = ord.grossAmount - feeCut;
              const nextStatus: OrderStatus | null =
                ord.kind === 'ride'
                  ? ord.status === 'Rider Assigned'
                    ? 'Arrived at Pickup'
                    : ord.status === 'Arrived at Pickup'
                      ? 'On Trip'
                      : null
                  : ord.status !== 'Out for Delivery' && !ord.otpVerified
                    ? 'Out for Delivery'
                    : null;

              return (
                <div
                  key={ord.id}
                  className="p-4 rounded-2xl bg-neutral-50 border border-neutral-200 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-mono-num font-bold text-[#111111]">{ord.id}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-bold text-[#111111]">
                        {ord.otpVerified ? 'Delivered' : ord.status}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="text-neutral-600">{ord.paymentMethod}</span>
                    </div>
                    <p className="text-sm font-bold text-[#111111]">{ord.summary}</p>
                    <p className="text-xs text-neutral-600">
                      Customer: {ord.customerName} ({ord.deliveryAddress}) · Gross:{' '}
                      <span className="tabular-nums">₹{ord.grossAmount}</span> · Net Earning:{' '}
                      <strong className="text-emerald-700 tabular-nums">₹{netEarning}</strong>
                    </p>
                  </div>

                  {ord.otpVerified ? (
                    <span className="px-3 py-1.5 rounded-xl bg-emerald-100 text-emerald-800 text-xs font-extrabold whitespace-nowrap self-start lg:self-auto">
                      Customer OTP Verified
                    </span>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2">
                      {nextStatus && (
                        <button
                          type="button"
                          onClick={() => onAdvanceStatus(ord.id, nextStatus)}
                          className="min-h-[40px] px-3.5 py-2 rounded-xl bg-white border border-neutral-300 hover:border-[#111111] text-xs font-bold text-[#111111] whitespace-nowrap"
                        >
                          Mark {nextStatus}
                        </button>
                      )}

                      <input
                        type="text"
                        maxLength={4}
                        inputMode="numeric"
                        aria-label={`Customer OTP for ${ord.id}`}
                        value={otpInputs[ord.id] || ''}
                        onChange={(e) =>
                          setOtpInputs((prev) => ({
                            ...prev,
                            [ord.id]: e.target.value.replace(/\D/g, '').slice(0, 4),
                          }))
                        }
                        placeholder="4-digit OTP"
                        className="w-28 min-h-[40px] px-3 rounded-xl border border-neutral-300 bg-white text-center font-mono-num text-xs font-bold"
                      />
                      <button
                        type="button"
                        onClick={() => onVerifyDeliveryOtp(ord.id, otpInputs[ord.id] || '')}
                        className="min-h-[40px] px-4 py-2 rounded-xl bg-[#111111] text-[#FCEE00] text-xs font-extrabold whitespace-nowrap"
                      >
                        Verify &amp; Deliver
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </main>
  );
}
