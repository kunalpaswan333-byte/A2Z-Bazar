import { useState } from 'react';
import { UpiPaymentWidget, type UpiVerifiedInfo } from './UpiPaymentWidget';
import type { UpiPaymentRecord } from '../types/bazar';

interface UpiConnectViewProps {
  userName: string;
  initialUpiId?: string;
  initialConnected?: boolean;
  initialPayments?: UpiPaymentRecord[];
  onVerifyUpi: (payload: UpiVerifiedInfo) => Promise<void>;
}

export function UpiConnectView({
  userName,
  initialUpiId = '',
  initialConnected = false,
  initialPayments = [],
  onVerifyUpi,
}: UpiConnectViewProps) {
  const [presetAmount, setPresetAmount] = useState(100);
  const [latestSaved, setLatestSaved] = useState<UpiVerifiedInfo | null>(
    initialConnected && initialUpiId
      ? { upiId: initialUpiId, appName: 'Connected UPI', amount: 0, utr: '' }
      : null
  );

  return (
    <main className="flex-1 max-w-2xl w-full mx-auto px-4 sm:px-6 py-8 space-y-6">
      {/* Quick Connect UPI ID Section */}
      <section className="bg-white dark:bg-[#161618] rounded-3xl border border-neutral-200 dark:border-neutral-800 p-6 sm:p-8 space-y-5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <span className="text-xs font-bold text-neutral-500 dark:text-neutral-400">
              UPI Connection &amp; Payments
            </span>
            <h1 className="text-2xl font-extrabold text-[#111111] dark:text-white mt-1">
              Connect Your UPI ({userName})
            </h1>
          </div>
          <span
            className={`text-xs font-extrabold ${
              initialConnected || latestSaved
                ? 'text-emerald-700 dark:text-emerald-400'
                : 'text-amber-700 dark:text-amber-400'
            }`}
          >
            {initialConnected || latestSaved ? 'UPI Connected' : 'Add UPI ID'}
          </span>
        </div>

        <p className="text-xs sm:text-sm text-neutral-600 dark:text-neutral-400 leading-relaxed">
          Enter your UPI ID from PhonePe, Google Pay, Paytm, BHIM, Amazon Pay, or any other UPI app. Your UPI handle is normalized and saved immediately — no test payment needed.
        </p>

        <UpiPaymentWidget
          mode="connect"
          title="Save & Connect Your UPI ID"
          subtitle="Works with any @bank or UPI app handle"
          initialUpiId={initialUpiId}
          paymentNote="A2Z Bazar UPI Setup"
          verifiedInfo={latestSaved}
          submitLabel="Save & Connect UPI ID"
          onConfirmUtr={async (payload) => {
            await onVerifyUpi(payload);
            setLatestSaved(payload);
          }}
        />
      </section>

      {/* Optional Direct Payment / Deposit Section */}
      <section className="bg-white dark:bg-[#161618] rounded-3xl border border-neutral-200 dark:border-neutral-800 p-6 sm:p-8 space-y-4">
        <div>
          <h2 className="text-lg font-extrabold text-[#111111] dark:text-white">
            Pay Deposit or Top-Up via UPI
          </h2>
          <p className="text-xs text-neutral-600 dark:text-neutral-400 mt-0.5">
            Optional: launch your UPI app or scan QR for rider deposits or wallet payments.
          </p>
        </div>

        <div className="space-y-1.5">
          <span className="block text-xs font-bold text-neutral-700 dark:text-neutral-300">
            Quick Amount Presets
          </span>
          <div className="flex flex-wrap gap-2">
            {[
              { label: '₹100 Wallet Top-Up', value: 100 },
              { label: '₹500 Toto Deposit', value: 500 },
              { label: '₹1,000 Bike Deposit', value: 1000 },
            ].map((item) => (
              <button
                key={item.value}
                type="button"
                onClick={() => setPresetAmount(item.value)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition whitespace-nowrap tabular-nums ${
                  presetAmount === item.value
                    ? 'bg-[#111111] text-[#FCEE00] border-[#111111]'
                    : 'bg-neutral-50 dark:bg-neutral-900 text-[#111111] dark:text-neutral-200 border-neutral-200 dark:border-neutral-700 hover:border-[#111111]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        <UpiPaymentWidget
          mode="payment"
          title="Direct UPI App Launch & QR"
          subtitle="Open any UPI app via upi://pay or scan QR"
          defaultAmount={presetAmount}
          allowCustomAmount
          initialUpiId={latestSaved?.upiId || initialUpiId}
          paymentNote="A2Z Bazar Direct UPI"
          submitLabel="Record Payment & Save UPI"
          onConfirmUtr={async (payload) => {
            await onVerifyUpi(payload);
            setLatestSaved(payload);
          }}
        />
      </section>

      {initialPayments.length > 0 && (
        <section className="bg-white dark:bg-[#161618] rounded-3xl border border-neutral-200 dark:border-neutral-800 p-6 space-y-3">
          <h2 className="text-base font-extrabold text-[#111111] dark:text-white">
            Saved UPI Activity
          </h2>
          <div className="space-y-2">
            {initialPayments.map((rec) => (
              <div
                key={`${rec.utr || rec.upiId}-${rec.verifiedAt}`}
                className="p-3 rounded-2xl bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div>
                  <span className="font-extrabold text-[#111111] dark:text-white">{rec.appName}</span>
                  <span className="text-neutral-500 dark:text-neutral-400"> · {rec.upiId}</span>
                </div>
                <div className="flex items-center gap-3">
                  {rec.utr && (
                    <span className="font-mono font-bold text-neutral-700 dark:text-neutral-300">
                      UTR: {rec.utr}
                    </span>
                  )}
                  {rec.amount > 0 && (
                    <span className="font-extrabold text-emerald-700 dark:text-emerald-400 tabular-nums">
                      ₹{rec.amount}
                    </span>
                  )}
                  <span className="text-neutral-400">{rec.verifiedAt}</span>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </main>
  );
}
