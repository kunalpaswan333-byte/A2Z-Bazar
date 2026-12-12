import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { CheckCircle2, Copy, ExternalLink, QrCode, Smartphone } from 'lucide-react';
import {
  buildUpiIntentUrl,
  DEFAULT_OWNER_SETTLEMENT,
  detectUpiAppFromHandle,
  validateUpiId,
  validateUtrReference,
} from '../lib/bazarRules';

export interface UpiAppOption {
  id: string;
  label: string;
  suffix: string;
}

export const UPI_APP_OPTIONS: UpiAppOption[] = [
  { id: 'PhonePe', label: 'PhonePe', suffix: '@ybl' },
  { id: 'Google Pay', label: 'Google Pay', suffix: '@okaxis' },
  { id: 'Paytm', label: 'Paytm', suffix: '@paytm' },
  { id: 'BHIM', label: 'BHIM', suffix: '@upi' },
  { id: 'Amazon Pay', label: 'Amazon Pay', suffix: '@apl' },
  { id: 'Other UPI App', label: 'Other UPI App', suffix: '' },
];

export interface UpiVerifiedInfo {
  upiId: string;
  appName: string;
  amount: number;
  utr: string;
}

interface UpiPaymentWidgetProps {
  mode?: 'connect' | 'payment';
  title?: string;
  subtitle?: string;
  defaultAmount?: number;
  allowCustomAmount?: boolean;
  initialUpiId?: string;
  merchantVpa?: string;
  merchantName?: string;
  paymentNote?: string;
  compact?: boolean;
  verifiedInfo?: UpiVerifiedInfo | null;
  submitLabel?: string;
  onConfirmUtr: (payload: UpiVerifiedInfo) => void | Promise<void>;
  onResetVerified?: () => void;
}

export function UpiPaymentWidget({
  mode = 'payment',
  title = 'Pay via Any UPI App',
  subtitle,
  defaultAmount = 0,
  allowCustomAmount = true,
  initialUpiId = '',
  merchantVpa = DEFAULT_OWNER_SETTLEMENT.upiId,
  merchantName = DEFAULT_OWNER_SETTLEMENT.accountHolder,
  paymentNote = 'A2Z Bazar Payment',
  compact = false,
  verifiedInfo = null,
  submitLabel,
  onConfirmUtr,
  onResetVerified,
}: UpiPaymentWidgetProps) {
  const [selectedApp, setSelectedApp] = useState<UpiAppOption>(UPI_APP_OPTIONS[0]);
  const [upiId, setUpiId] = useState(initialUpiId);
  const [useCustomAmount, setUseCustomAmount] = useState(false);
  const [customAmountInput, setCustomAmountInput] = useState(
    String(Math.max(0, Math.round(defaultAmount)))
  );
  const [utrInput, setUtrInput] = useState(verifiedInfo?.utr || '');
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [copiedLink, setCopiedLink] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  const isConnectMode = mode === 'connect';

  useEffect(() => {
    if (!useCustomAmount) {
      setCustomAmountInput(String(Math.max(0, Math.round(defaultAmount))));
    }
  }, [defaultAmount, useCustomAmount]);

  useEffect(() => {
    if (initialUpiId && !upiId) {
      setUpiId(initialUpiId);
      const detected = detectUpiAppFromHandle(initialUpiId);
      const matched = UPI_APP_OPTIONS.find((opt) => opt.label === detected.appLabel);
      if (matched) {
        setSelectedApp(matched);
      } else if (detected.handle) {
        setSelectedApp(UPI_APP_OPTIONS[UPI_APP_OPTIONS.length - 1]);
      }
    }
  }, [initialUpiId, upiId]);

  const activeAmount = isConnectMode
    ? 0
    : Math.max(1, Math.round(useCustomAmount ? Number(customAmountInput) || 1 : defaultAmount || 1));

  const resolvedMerchantVpa = merchantVpa.trim() || DEFAULT_OWNER_SETTLEMENT.upiId;
  const resolvedMerchantName = merchantName.trim() || DEFAULT_OWNER_SETTLEMENT.accountHolder;

  const upiIntentUrl = buildUpiIntentUrl({
    payeeVpa: resolvedMerchantVpa,
    payeeName: resolvedMerchantName,
    amount: Math.max(1, activeAmount || 1),
    note: `${paymentNote} (${selectedApp.label})`,
  });

  useEffect(() => {
    if (isConnectMode) return;
    let mounted = true;
    QRCode.toDataURL(upiIntentUrl, {
      width: 180,
      margin: 1,
      color: { dark: '#111111', light: '#FFFFFF' },
    })
      .then((url) => {
        if (mounted) setQrDataUrl(url);
      })
      .catch(() => {
        if (mounted) setQrDataUrl('');
      });
    return () => {
      mounted = false;
    };
  }, [upiIntentUrl, isConnectMode]);

  const handleUpiInputChange = (rawVal: string) => {
    setUpiId(rawVal);
    const detected = detectUpiAppFromHandle(rawVal);
    if (detected.handle) {
      const matched = UPI_APP_OPTIONS.find((opt) => opt.label === detected.appLabel);
      if (matched) {
        setSelectedApp(matched);
      } else {
        setSelectedApp(UPI_APP_OPTIONS[UPI_APP_OPTIONS.length - 1]);
      }
    }
    setErrorMsg(null);
    onResetVerified?.();
  };

  const handleSelectApp = (app: UpiAppOption) => {
    setSelectedApp(app);
    if (app.suffix) {
      const cleanBase = upiId.includes('@')
        ? upiId.split('@')[0].trim().replace(/\s+/g, '')
        : upiId.trim().replace(/\s+/g, '');
      if (cleanBase) {
        setUpiId(`${cleanBase}${app.suffix}`);
      }
    }
    setErrorMsg(null);
    onResetVerified?.();
  };

  const handleCopyIntent = async () => {
    try {
      await navigator.clipboard.writeText(upiIntentUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      setErrorMsg('Copy failed — use the Open UPI App button or scan the QR code.');
    }
  };

  const handleSaveAndConfirm = async () => {
    const upiCheck = validateUpiId(upiId);
    if (!upiCheck.valid) {
      setErrorMsg(upiCheck.error || 'Enter a valid UPI ID such as yourname@bank.');
      return;
    }

    const cleanUtr = utrInput.trim().toUpperCase();
    if (!isConnectMode && cleanUtr && !validateUtrReference(cleanUtr)) {
      setErrorMsg('If entering a UTR, use 8–22 alphanumeric characters (e.g., 432198765432).');
      return;
    }

    const resolvedAppName =
      upiCheck.appLabel !== 'Any UPI App'
        ? upiCheck.appLabel
        : selectedApp.id === 'Other UPI App'
          ? 'Any UPI App'
          : selectedApp.label;

    setUpiId(upiCheck.normalized);
    setErrorMsg(null);
    setConfirming(true);
    try {
      await onConfirmUtr({
        upiId: upiCheck.normalized,
        appName: resolvedAppName,
        amount: activeAmount,
        utr: isConnectMode ? '' : cleanUtr,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save UPI ID.');
    } finally {
      setConfirming(false);
    }
  };

  const liveCheck = validateUpiId(upiId);
  const buttonText = confirming
    ? 'Saving UPI...'
    : verifiedInfo
      ? isConnectMode
        ? 'UPI Connected ✓'
        : 'UPI Saved & Ready ✓'
      : submitLabel || (isConnectMode ? 'Save & Connect UPI ID' : 'Save UPI ID & Confirm');

  return (
    <div
      className={`rounded-2xl bg-[#FFFDF0] dark:bg-[#23200D] text-[#111111] dark:text-neutral-100 border border-[#FCEE00] ${
        compact ? 'p-3.5 space-y-3' : 'p-4 sm:p-5 space-y-4'
      }`}
    >
      {/* Header & Payable Amount (only for payment mode) */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-xs font-extrabold text-[#111111] dark:text-[#FCEE00] flex items-center gap-1.5">
            <Smartphone className="w-3.5 h-3.5 shrink-0" />
            <span>{title}</span>
          </div>
          {subtitle && (
            <p className="text-[11px] text-neutral-600 dark:text-neutral-300 mt-0.5">{subtitle}</p>
          )}
        </div>
        {!isConnectMode && (
          <div className="text-right">
            <span className="text-[11px] font-semibold text-neutral-500 dark:text-neutral-300 block">
              Payable
            </span>
            <span className="text-base font-extrabold text-[#111111] dark:text-white tabular-nums">
              ₹{activeAmount}
            </span>
          </div>
        )}
      </div>

      {/* Choose Any UPI App */}
      <div className="space-y-1.5">
        <span className="block text-[11px] font-bold text-neutral-700 dark:text-neutral-200">
          Choose Your UPI App (or enter any UPI handle)
        </span>
        <div
          className={
            compact
              ? 'flex flex-wrap gap-1.5'
              : 'grid grid-cols-2 sm:grid-cols-3 gap-1.5'
          }
        >
          {UPI_APP_OPTIONS.map((app) => {
            const active = selectedApp.id === app.id;
            return (
              <button
                key={app.id}
                type="button"
                onClick={() => handleSelectApp(app)}
                className={`min-h-[36px] px-3 py-1.5 rounded-xl text-[11px] font-bold border transition whitespace-nowrap ${
                  active
                    ? 'bg-[#111111] text-[#FCEE00] border-[#111111]'
                    : 'bg-white dark:bg-neutral-900 text-[#111111] dark:text-neutral-200 border-neutral-200 dark:border-neutral-700 hover:border-[#111111]'
                }`}
              >
                {app.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* UPI ID Input + Auto-Detected Handle */}
      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
        <div className={!isConnectMode && allowCustomAmount ? 'sm:col-span-7' : 'sm:col-span-12'}>
          <div className="flex items-center justify-between gap-2 mb-1">
            <label className="block text-[11px] font-bold text-neutral-700 dark:text-neutral-200">
              Your UPI ID (from any UPI app)
            </label>
            {liveCheck.valid && (
              <span className="text-[10px] font-bold text-emerald-700 dark:text-emerald-400">
                Handle {liveCheck.handle} ({liveCheck.appLabel})
              </span>
            )}
          </div>
          <input
            type="text"
            aria-label="Your UPI ID"
            value={upiId}
            onChange={(e) => handleUpiInputChange(e.target.value)}
            placeholder={
              selectedApp.suffix ? `yourname${selectedApp.suffix}` : 'yourname@bank'
            }
            className="w-full min-h-[42px] px-3 py-1.5 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs sm:text-sm text-[#111111] dark:text-white font-mono"
          />
        </div>

        {!isConnectMode && allowCustomAmount && (
          <div className="sm:col-span-5">
            {!useCustomAmount ? (
              <button
                type="button"
                onClick={() => setUseCustomAmount(true)}
                className="w-full min-h-[42px] px-3 py-1.5 rounded-xl border border-[#111111]/25 dark:border-neutral-700 bg-white dark:bg-neutral-900 hover:bg-neutral-50 text-xs font-extrabold text-[#111111] dark:text-white whitespace-nowrap"
              >
                + Custom Amount
              </button>
            ) : (
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[11px] font-bold text-neutral-700 dark:text-neutral-200">
                    Amount (₹)
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setUseCustomAmount(false);
                      onResetVerified?.();
                    }}
                    className="text-[10px] font-bold text-neutral-500 underline"
                  >
                    Use Default (₹{Math.max(1, Math.round(defaultAmount))})
                  </button>
                </div>
                <input
                  type="number"
                  min={1}
                  max={100000}
                  aria-label="Custom UPI Amount"
                  value={customAmountInput}
                  onChange={(e) => {
                    setCustomAmountInput(e.target.value);
                    onResetVerified?.();
                  }}
                  className="w-full min-h-[42px] px-3 py-1.5 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm font-extrabold tabular-nums"
                />
              </div>
            )}
          </div>
        )}
      </div>

      {/* Payment Link + QR Code (Payment Mode) OR Standard App Launcher (Connect Mode) */}
      {!isConnectMode ? (
        <div className="p-3 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 flex flex-col sm:flex-row items-center gap-3.5">
          <div className="shrink-0 flex flex-col items-center">
            {qrDataUrl ? (
              <img
                src={qrDataUrl}
                alt={`UPI QR code for ₹${activeAmount}`}
                referrerPolicy="no-referrer"
                className="w-28 h-28 rounded-xl border border-neutral-200 bg-white p-1"
              />
            ) : (
              <div className="w-28 h-28 rounded-xl border border-neutral-200 bg-neutral-50 flex items-center justify-center text-neutral-400">
                <QrCode className="w-8 h-8" />
              </div>
            )}
            <span className="text-[10px] font-bold text-neutral-500 mt-1">
              Scan to Pay ₹{activeAmount}
            </span>
          </div>

          <div className="flex-1 min-w-0 space-y-2 w-full">
            <div className="text-[11px] text-neutral-600 dark:text-neutral-300 leading-relaxed">
              Pay <strong className="text-[#111111] dark:text-white tabular-nums">₹{activeAmount}</strong> to{' '}
              <strong className="text-[#111111] dark:text-white">{resolvedMerchantName}</strong> (
              <span className="font-mono font-bold text-[#111111] dark:text-[#FCEE00]">
                {resolvedMerchantVpa}
              </span>
              ) via <strong>{selectedApp.label}</strong> or any UPI QR scanner.
            </div>
            <div className="text-[10px] font-semibold text-neutral-500 dark:text-neutral-400">
              Settlement: {DEFAULT_OWNER_SETTLEMENT.bankName} ({DEFAULT_OWNER_SETTLEMENT.branchName}) · A/C{' '}
              <span className="font-mono">{DEFAULT_OWNER_SETTLEMENT.accountNumber}</span> · IFSC{' '}
              <span className="font-mono">{DEFAULT_OWNER_SETTLEMENT.ifscCode}</span>
            </div>

            <div className="flex flex-wrap gap-2">
              <a
                href={upiIntentUrl}
                className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#111111] hover:bg-neutral-800 text-[#FCEE00] text-xs font-extrabold whitespace-nowrap"
              >
                <span>Open UPI App · ₹{activeAmount}</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
              <button
                type="button"
                onClick={handleCopyIntent}
                className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 text-[#111111] dark:text-white text-xs font-bold whitespace-nowrap"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>{copiedLink ? 'Link Copied' : 'Copy UPI Link'}</span>
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="p-3 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 flex flex-wrap items-center justify-between gap-2.5 text-[11px]">
          <div className="text-neutral-600 dark:text-neutral-300 leading-relaxed flex-1 min-w-[200px]">
            Enter your UPI ID from PhonePe, GPay, Paytm, BHIM, Amazon Pay, or any bank app and save right away. You can also launch an installed UPI app anytime.
          </div>
          <a
            href={upiIntentUrl}
            className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 text-[#111111] dark:text-white text-xs font-bold whitespace-nowrap shrink-0"
          >
            <span>Open UPI App</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      )}

      {/* Optional UTR (Payment Mode) + Primary Save & Connect Button */}
      <div className="space-y-2 pt-1">
        {!isConnectMode && (
          <div>
            <label className="block text-[11px] font-bold text-neutral-700 dark:text-neutral-200 mb-1">
              Transaction UTR / Reference ID (Optional — if your UPI app returns one)
            </label>
            <input
              type="text"
              aria-label="Transaction UTR Reference ID"
              value={utrInput}
              onChange={(e) => {
                setUtrInput(e.target.value.toUpperCase());
                setErrorMsg(null);
                onResetVerified?.();
              }}
              placeholder="Optional: e.g., 432198765432"
              className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs sm:text-sm font-mono uppercase"
            />
          </div>
        )}

        <button
          type="button"
          data-testid="save-connect-upi-button"
          disabled={confirming}
          onClick={handleSaveAndConfirm}
          className={`w-full min-h-[42px] px-4 py-2 rounded-xl text-xs font-extrabold whitespace-nowrap transition ${
            verifiedInfo
              ? 'bg-emerald-700 text-white'
              : 'bg-[#111111] hover:bg-neutral-800 text-[#FCEE00]'
          }`}
        >
          {buttonText}
        </button>

        {errorMsg && <p className="text-[11px] font-semibold text-rose-600">{errorMsg}</p>}

        {verifiedInfo && !errorMsg && (
          <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-400">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>
              UPI Connected: <span className="font-mono">{verifiedInfo.upiId}</span> ({verifiedInfo.appName})
              {verifiedInfo.utr ? ` · UTR ${verifiedInfo.utr}` : ''}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
