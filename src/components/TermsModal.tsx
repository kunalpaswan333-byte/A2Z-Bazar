import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Pause, Play, RotateCcw, ShieldCheck, X } from 'lucide-react';

interface TermsModalProps {
  open: boolean;
  role: 'customer' | 'seller' | 'rider' | 'admin';
  applicantName: string;
  shopName?: string;
  readOnly?: boolean;
  onAgree: () => void;
  onClose: () => void;
}

const TERMS_SECTIONS = [
  {
    title: '1. Marketplace Eligibility & Identity Integrity',
    body: 'All A2Z Bazar partners and customers operating in Birpara, Ethalbari, Gairkata, Telipara, Dalgaon, and surrounding Dooars wards agree to submit genuine owner details, store names, and authentic live/store photographs. Any misrepresentation or impersonation may lead to immediate suspension by Admin Control.',
  },
  {
    title: '2. Storefront Photos, Product Pricing & Quality Standards',
    body: 'Sellers must maintain honest local pricing, accurate weights/portion labels, and hygienic packaging for Fast Food, Sweets, Groceries, Fresh Vegetables, Cosmetics, Clothing, and Retail items. Uploaded storefront and owner profile photos are displayed to Admin during verification for local trust.',
  },
  {
    title: '3. Delivery Handover, OTP Verification & Rider Conduct',
    body: 'Every marketplace order and Toto/Bike ride is protected by a 4-digit Delivery OTP. Riders must verify the customer OTP in person at handover before marking any delivery complete and must uphold safe local traffic conduct across Birpara wards.',
  },
  {
    title: '4. UPI Payments, Deposits & Cash on Delivery',
    body: 'Connected UPI IDs, rider refundable deposits (₹500 Toto / ₹1,000 Bike), and customer UPI order payments work across PhonePe, Google Pay, Paytm, BHIM, Amazon Pay, or any standard UPI app alongside Cash on Delivery (4-digit OTP).',
  },
  {
    title: '5. Cancellations, Refunds & Dispute Resolution',
    body: 'Customers may cancel orders prior to counter dispatch. Partner grievances, settlement clarifications, and urgent order support are handled directly through A2Z Bazar Admin Control and verified WhatsApp Support channels.',
  },
  {
    title: '6. Data Privacy, Google Maps Terms & Local Compliance',
    body: 'Contact numbers, UPI handles, delivery addresses, and verification photos are used solely to operate A2Z Bazar orders, rides, and partner onboarding. Ride maps and route tools integrate Google Maps features subject to Google Maps Platform End User Terms and local Indian digital commerce guidelines.',
  },
];

export function TermsModal({
  open,
  role,
  applicantName,
  shopName,
  readOnly = false,
  onAgree,
  onClose,
}: TermsModalProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [manualPaused, setManualPaused] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const [isTouched, setIsTouched] = useState(false);
  const [reachedBottom, setReachedBottom] = useState(false);

  const isScrollingPaused = manualPaused || isHovered || isTouched || reachedBottom;

  useEffect(() => {
    if (!open) return;
    setManualPaused(false);
    setIsHovered(false);
    setIsTouched(false);
    setReachedBottom(false);
    if (scrollRef.current) {
      scrollRef.current.scrollTop = 0;
    }
  }, [open]);

  useEffect(() => {
    if (!open || isScrollingPaused) return;

    let frameId = 0;
    let lastTime = performance.now();
    let carry = 0;
    const speedPxPerSec = 36;

    const step = (now: number) => {
      const el = scrollRef.current;
      if (!el) return;

      const dt = Math.min(0.1, (now - lastTime) / 1000);
      lastTime = now;
      carry += speedPxPerSec * dt;

      if (carry >= 1) {
        const px = Math.floor(carry);
        carry -= px;
        const maxScroll = el.scrollHeight - el.clientHeight;
        if (el.scrollTop + px >= maxScroll - 1) {
          el.scrollTop = maxScroll;
          setReachedBottom(true);
          return;
        }
        el.scrollTop += px;
      }

      frameId = requestAnimationFrame(step);
    };

    frameId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frameId);
  }, [open, isScrollingPaused]);

  if (!open) return null;

  const handleRestartScroll = () => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = 0;
    }
    setReachedBottom(false);
    setManualPaused(false);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="terms-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
    >
      <div className="bg-white dark:bg-[#161618] rounded-3xl border border-neutral-200 dark:border-neutral-800 max-w-xl w-full overflow-hidden shadow-2xl">
        {/* Header */}
        <div className="bg-[#111111] text-white px-5 py-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-9 h-9 rounded-xl bg-[#FCEE00] text-[#111111] flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <h2 id="terms-modal-title" className="text-base font-extrabold text-white truncate">
                Terms &amp; Conditions
              </h2>
              <p className="text-[11px] text-neutral-300 truncate">
                {applicantName || 'Applicant'} · {role.toUpperCase()}
                {shopName ? ` · ${shopName}` : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close Terms and Conditions"
            onClick={onClose}
            className="min-w-[36px] min-h-[36px] rounded-xl bg-white/10 hover:bg-white/20 text-white flex items-center justify-center shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scroll Control Strip */}
        <div className="px-5 py-2.5 bg-[#FFFDF0] dark:bg-[#1E1E22] border-b border-neutral-200 dark:border-neutral-800 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-neutral-700 dark:text-neutral-300">
            {reachedBottom
              ? 'Reached end of Terms & Conditions'
              : isScrollingPaused
                ? 'Scroll paused — hover, touch, or read at your pace'
                : 'Auto-scrolling bottom to top — hover or tap Pause anytime'}
          </span>

          <div className="flex items-center gap-2">
            {reachedBottom && (
              <button
                type="button"
                onClick={handleRestartScroll}
                className="min-h-[32px] inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white dark:bg-neutral-800 border border-neutral-300 dark:border-neutral-700 text-xs font-bold text-[#111111] dark:text-white whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Replay</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                if (reachedBottom) {
                  handleRestartScroll();
                } else {
                  setManualPaused((prev) => !prev);
                }
              }}
              className="min-h-[32px] inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-[#111111] text-[#FCEE00] text-xs font-extrabold whitespace-nowrap"
            >
              {manualPaused || reachedBottom ? (
                <>
                  <Play className="w-3.5 h-3.5" />
                  <span>Resume Scroll</span>
                </>
              ) : (
                <>
                  <Pause className="w-3.5 h-3.5" />
                  <span>Pause Scroll</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Auto-Scrolling Content Viewport */}
        <div
          ref={scrollRef}
          data-testid="terms-scroll-container"
          onMouseEnter={() => setIsHovered(true)}
          onMouseLeave={() => setIsHovered(false)}
          onTouchStart={() => setIsTouched(true)}
          onTouchEnd={() => setIsTouched(false)}
          onScroll={() => {
            const el = scrollRef.current;
            if (!el) return;
            if (el.scrollTop + el.clientHeight >= el.scrollHeight - 4) {
              setReachedBottom(true);
            }
          }}
          className="h-64 sm:h-72 overflow-y-auto px-5 py-4 space-y-4 bg-white dark:bg-[#161618] text-xs sm:text-sm text-neutral-700 dark:text-neutral-300 leading-relaxed"
        >
          <div className="p-3.5 rounded-2xl bg-neutral-50 dark:bg-[#1E1E22] border border-neutral-200 dark:border-neutral-800 text-xs text-neutral-800 dark:text-neutral-200">
            <strong>A2Z Bazar Partner &amp; Member Charter (Birpara):</strong> Please review the policy terms below before completing registration and activation.
          </div>

          {TERMS_SECTIONS.map((sec) => (
            <div key={sec.title} className="space-y-1">
              <h3 className="text-xs sm:text-sm font-extrabold text-[#111111] dark:text-white">{sec.title}</h3>
              <p className="text-xs text-neutral-600 dark:text-neutral-400 leading-relaxed">{sec.body}</p>
            </div>
          ))}

          <div className="p-3.5 rounded-2xl bg-[#FFFDF0] dark:bg-[#23200D] border border-[#FCEE00] text-xs font-semibold text-[#111111] dark:text-[#FCEE00]">
            By clicking &ldquo;I Agree &amp; Accept&rdquo;, you confirm all details, photos, and UPI records provided are accurate and agree to A2Z Bazar policies.
          </div>
        </div>

        {/* Actions Footer */}
        <div className="px-5 py-4 bg-neutral-50 dark:bg-[#1E1E22] border-t border-neutral-200 dark:border-neutral-800 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-4 py-2 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-800 hover:bg-neutral-100 text-xs font-bold text-neutral-700 dark:text-neutral-200 whitespace-nowrap"
          >
            {readOnly ? 'Close' : 'Back & Edit Details'}
          </button>
          {!readOnly && (
            <button
              type="button"
              onClick={onAgree}
              className="min-h-[44px] flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-xl bg-[#FCEE00] hover:bg-[#f2e400] text-[#111111] text-xs sm:text-sm font-extrabold border border-black/15 transition whitespace-nowrap"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>I Agree &amp; Accept</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
