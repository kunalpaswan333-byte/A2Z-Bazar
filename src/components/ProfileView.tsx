import { useEffect, useState, type FormEvent } from 'react';
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  CreditCard,
  FileText,
  LogOut,
  MailCheck,
  MapPin,
  Moon,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sun,
  Trash2,
  User,
} from 'lucide-react';
import { BrandLogo } from './BrandLogo';
import { apiRequest } from '../lib/api';
import {
  DEFAULT_SAVED_ADDRESSES,
  RIDE_PRESET_LOCATIONS,
  validateUpiId,
} from '../lib/bazarRules';
import {
  formatFirebaseAuthError,
  refreshCurrentUserVerification,
  resendCurrentUserVerification,
} from '../lib/firebaseAuth';
import type { BazarSettings, SessionUser } from '../types/bazar';

interface ProfileViewProps {
  currentUser: SessionUser;
  settings: BazarSettings;
  theme: 'light' | 'dark';
  onToggleTheme: (next: 'light' | 'dark') => void;
  onUpdateUser: (user: SessionUser, newToken?: string) => void;
  onOpenRoleDashboard: () => void;
  onOpenUpiPage: () => void;
  onOpenTerms: () => void;
  onLogout: () => void;
  onNotify: (title: string, message: string, tone?: 'success' | 'warning' | 'error' | 'info') => void;
}

const PAYMENT_APP_BADGES = [
  'PhonePe',
  'Google Pay',
  'Paytm',
  'BHIM UPI',
  'Any UPI App',
  'COD (4-Digit OTP)',
];

type ProfileSectionId = 'account' | 'addresses' | 'payments' | 'preferences';

export function ProfileView({
  currentUser,
  settings,
  theme,
  onToggleTheme,
  onUpdateUser,
  onOpenRoleDashboard,
  onOpenUpiPage,
  onOpenTerms,
  onLogout,
  onNotify,
}: ProfileViewProps) {
  const [activeSection, setActiveSection] = useState<ProfileSectionId>('account');
  const [upiInput, setUpiInput] = useState(
    currentUser.upiId || settings.ownerSettlement.upiId
  );
  const [addresses, setAddresses] = useState<string[]>(
    currentUser.savedAddresses && currentUser.savedAddresses.length > 0
      ? currentUser.savedAddresses
      : DEFAULT_SAVED_ADDRESSES
  );
  const [newAddress, setNewAddress] = useState('');
  const [savingUpi, setSavingUpi] = useState(false);
  const [savingAddresses, setSavingAddresses] = useState(false);
  const [resending, setResending] = useState(false);
  const [syncingStatus, setSyncingStatus] = useState(false);

  useEffect(() => {
    setUpiInput(currentUser.upiId || settings.ownerSettlement.upiId);
    setAddresses(
      currentUser.savedAddresses && currentUser.savedAddresses.length > 0
        ? currentUser.savedAddresses
        : DEFAULT_SAVED_ADDRESSES
    );
  }, [currentUser, settings.ownerSettlement.upiId]);

  const isEmailVerified = Boolean(currentUser.emailVerified);
  const isAdmin = Boolean(currentUser.isSuperAdmin || currentUser.role === 'admin');
  const isSeller = Boolean(!isAdmin && (currentUser.role === 'seller' || currentUser.permissions.seller));
  const isRider = Boolean(!isAdmin && (currentUser.role === 'rider' || currentUser.permissions.rider));

  const dashboardCtaLabel = isAdmin
    ? 'Open Admin Center'
    : isSeller
      ? 'Open Seller Panel'
      : isRider
        ? 'Open Rider Dashboard'
        : 'Continue Shopping';

  const jumpToSection = (section: ProfileSectionId) => {
    setActiveSection(section);
    const el = document.getElementById(`profile-${section}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const persistAddresses = async (nextList: string[]) => {
    setSavingAddresses(true);
    try {
      const res = await apiRequest<{ user: SessionUser; token: string }>('/api/user/profile', {
        method: 'PATCH',
        body: JSON.stringify({ savedAddresses: nextList }),
      });
      setAddresses(res.user.savedAddresses || nextList);
      onUpdateUser(res.user, res.token);
      onNotify('Addresses Saved', 'Birpara & Dooars delivery addresses updated.', 'success');
    } catch (err) {
      onNotify(
        'Address Update Error',
        err instanceof Error ? err.message : 'Unable to save addresses.',
        'error'
      );
    } finally {
      setSavingAddresses(false);
    }
  };

  const handleAddAddress = async (e: FormEvent) => {
    e.preventDefault();
    const clean = newAddress.trim();
    if (!clean) return;
    if (addresses.includes(clean)) {
      setNewAddress('');
      return;
    }
    const nextList = [clean, ...addresses].slice(0, 8);
    setNewAddress('');
    await persistAddresses(nextList);
  };

  const handleRemoveAddress = async (addr: string) => {
    const nextList = addresses.filter((a) => a !== addr);
    await persistAddresses(nextList);
  };

  const handleSaveUpi = async (e: FormEvent) => {
    e.preventDefault();
    const check = validateUpiId(upiInput);
    if (!check.valid) {
      onNotify('Invalid UPI ID', check.error || 'Enter a valid UPI ID such as yourname@bank.', 'warning');
      return;
    }
    setSavingUpi(true);
    try {
      const res = await apiRequest<{ user: SessionUser; token?: string }>('/api/upi/connect', {
        method: 'POST',
        body: JSON.stringify({ upiId: check.normalized, appName: check.appLabel }),
      });
      setUpiInput(check.normalized);
      onUpdateUser(res.user, res.token);
      onNotify('UPI ID Connected', `${check.normalized} (${check.appLabel}) saved cleanly.`, 'success');
    } catch (err) {
      onNotify('Save Error', err instanceof Error ? err.message : 'Unable to save UPI ID.', 'error');
    } finally {
      setSavingUpi(false);
    }
  };

  const handleResendVerification = async () => {
    setResending(true);
    try {
      const res = await resendCurrentUserVerification();
      if (res.alreadyVerified) {
        const refreshed = await refreshCurrentUserVerification();
        if (refreshed?.idToken) {
          const synced = await apiRequest<{ user: SessionUser; token: string }>('/api/auth/sync-verification', {
            method: 'POST',
            body: JSON.stringify({ idToken: refreshed.idToken }),
          });
          onUpdateUser(synced.user, synced.token);
        }
        onNotify('Email Verified', 'Your email address is already verified!', 'success');
      } else {
        onNotify('Verification Email Sent', `Verification link sent to ${res.email || currentUser.email}.`, 'success');
      }
    } catch (err) {
      onNotify('Verification Link', formatFirebaseAuthError(err), 'info');
    } finally {
      setResending(false);
    }
  };

  const handleSyncVerification = async () => {
    setSyncingStatus(true);
    try {
      const refreshed = await refreshCurrentUserVerification();
      if (!refreshed) {
        onNotify('Session Check', 'Sign in with your email or Google account to refresh verification.', 'info');
        return;
      }
      const res = await apiRequest<{ emailVerified: boolean; user: SessionUser; token: string }>(
        '/api/auth/sync-verification',
        {
          method: 'POST',
          body: JSON.stringify({ idToken: refreshed.idToken }),
        }
      );
      onUpdateUser(res.user, res.token);
      onNotify(
        res.emailVerified ? 'Email Verified' : 'Verify Email Later',
        res.emailVerified
          ? 'Your email verification status is now confirmed.'
          : 'Not verified yet — you can keep browsing and verify anytime.',
        res.emailVerified ? 'success' : 'info'
      );
    } catch (err) {
      onNotify('Sync Error', err instanceof Error ? err.message : 'Unable to check status.', 'error');
    } finally {
      setSyncingStatus(false);
    }
  };

  return (
    <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 space-y-6">
      {/* Profile Hero Header */}
      <section className="bg-[#111111] text-white rounded-3xl p-6 sm:p-7 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5 min-w-0">
          <BrandLogo className="w-11 h-11 shrink-0" />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold text-[#FCEE00]">Your Account &amp; Profile</span>
              <span className="px-2 py-0.5 rounded-md bg-white/10 text-white text-[11px] font-bold uppercase">
                {currentUser.role}
              </span>
            </div>
            <h1 id="profile-page-title" className="text-xl sm:text-2xl font-extrabold text-white mt-0.5 truncate">
              {currentUser.name}
            </h1>
            <p className="text-xs text-neutral-300 truncate mt-0.5">
              {currentUser.phone
                ? `${currentUser.email} · +91 ${currentUser.phone}`
                : currentUser.email}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onOpenRoleDashboard}
          className="min-h-[42px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-[#FCEE00] hover:bg-[#f2e400] text-[#111111] text-xs font-extrabold whitespace-nowrap shrink-0"
        >
          <span>{dashboardCtaLabel}</span>
          <ArrowRight className="w-4 h-4" />
        </button>
      </section>

      {/* Quick Section Jump Bar */}
      <nav
        aria-label="Profile sections"
        className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1"
      >
        {(
          [
            { id: 'account', label: 'Account & Status' },
            { id: 'addresses', label: 'Saved Addresses' },
            { id: 'payments', label: 'Payments & UPI' },
            { id: 'preferences', label: 'Theme & Policies' },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => jumpToSection(item.id)}
            className={`min-h-[38px] px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap border transition ${
              activeSection === item.id
                ? 'bg-[#111111] text-[#FCEE00] border-[#111111] dark:bg-[#FCEE00] dark:text-[#111111] dark:border-[#FCEE00]'
                : 'bg-white dark:bg-[#161618] text-neutral-700 dark:text-neutral-300 border-neutral-200 dark:border-neutral-800 hover:border-neutral-400'
            }`}
          >
            {item.label}
          </button>
        ))}
      </nav>

      {/* Multi-Column Profile Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Column 1: Account, Email Verification & Saved Addresses */}
        <div className="space-y-6">
          <section
            id="profile-account"
            className="p-5 sm:p-6 rounded-3xl bg-white dark:bg-[#161618] border border-neutral-200 dark:border-neutral-800 space-y-4 scroll-mt-20"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-9 h-9 rounded-xl bg-[#FCEE00] text-[#111111] flex items-center justify-center shrink-0">
                  <User className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <h2 className="text-sm font-extrabold truncate">Profile Overview</h2>
                  <p className="text-xs text-neutral-500 dark:text-neutral-400 truncate">
                    Manage verification and partner approval status
                  </p>
                </div>
              </div>
              <span className="px-2.5 py-1 rounded-lg bg-[#111111] text-[#FCEE00] text-[11px] font-bold uppercase shrink-0">
                {currentUser.role}
              </span>
            </div>

            {currentUser.pendingPartnerRole && (
              <div className="p-3 rounded-2xl bg-[#FFFDF0] dark:bg-[#25210F] border border-[#FCEE00] text-xs font-semibold text-[#111111] dark:text-[#FCEE00]">
                Partner application ({currentUser.pendingPartnerRole}) is pending Admin approval — you have full Customer access until activated.
              </div>
            )}

            {(isSeller || isRider) && !currentUser.pendingPartnerRole && (
              <div className="p-3 rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 text-xs font-semibold text-emerald-900 dark:text-emerald-200 flex items-center justify-between gap-2">
                <span>
                  {isSeller ? 'Seller Panel is active on your account.' : 'Rider Dashboard is active on your account.'}
                </span>
                <button
                  type="button"
                  onClick={onOpenRoleDashboard}
                  className="text-xs font-extrabold underline shrink-0"
                >
                  {isSeller ? 'Open Seller Panel' : 'Open Rider Dashboard'}
                </button>
              </div>
            )}

            <div className="pt-3 border-t border-neutral-200 dark:border-neutral-800 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold flex items-center gap-1.5">
                  <MailCheck className="w-4 h-4 text-neutral-600 dark:text-neutral-300" />
                  <span>Email Verification</span>
                </span>
                <span
                  data-testid="settings-email-badge"
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold ${
                    isEmailVerified
                      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                      : 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200'
                  }`}
                >
                  {isEmailVerified ? 'Email Verified' : 'Verify Email Later'}
                </span>
              </div>

              {!isEmailVerified && (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={handleResendVerification}
                    disabled={resending}
                    className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#111111] text-[#FCEE00] text-xs font-bold whitespace-nowrap"
                  >
                    {resending ? 'Sending...' : 'Resend Verification Link'}
                  </button>
                  <button
                    type="button"
                    onClick={handleSyncVerification}
                    disabled={syncingStatus}
                    className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-neutral-50 dark:bg-neutral-800 border border-neutral-300 dark:border-neutral-700 text-xs font-bold whitespace-nowrap"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${syncingStatus ? 'animate-spin' : ''}`} />
                    <span>{syncingStatus ? 'Checking...' : 'Check Status'}</span>
                  </button>
                </div>
              )}
            </div>
          </section>

          <section
            id="profile-addresses"
            className="p-5 sm:p-6 rounded-3xl bg-white dark:bg-[#161618] border border-neutral-200 dark:border-neutral-800 space-y-3 scroll-mt-20"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-extrabold flex items-center gap-1.5">
                <MapPin className="w-4 h-4 text-[#111111] dark:text-[#FCEE00]" />
                <span>Saved Birpara &amp; Dooars Addresses</span>
              </h2>
              <span className="text-[11px] text-neutral-500 dark:text-neutral-400 tabular-nums">
                {addresses.length} saved
              </span>
            </div>

            <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
              {addresses.map((addr) => (
                <div
                  key={addr}
                  className="px-3 py-2 rounded-xl bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 flex items-center justify-between gap-2 text-xs"
                >
                  <span className="truncate font-medium">{addr}</span>
                  <button
                    type="button"
                    aria-label={`Remove address ${addr}`}
                    disabled={savingAddresses}
                    onClick={() => handleRemoveAddress(addr)}
                    className="text-neutral-400 hover:text-rose-600 p-1 shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>

            <form onSubmit={handleAddAddress} className="flex gap-2">
              <input
                type="text"
                value={newAddress}
                onChange={(e) => setNewAddress(e.target.value)}
                placeholder="Add ward, tea garden, or landmark..."
                className="flex-1 min-w-0 min-h-[40px] px-3 py-1.5 rounded-xl bg-neutral-50 dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 text-xs"
              />
              <button
                type="submit"
                disabled={savingAddresses}
                className="min-h-[40px] inline-flex items-center gap-1 px-3.5 py-1.5 rounded-xl bg-[#FCEE00] text-[#111111] text-xs font-extrabold shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add</span>
              </button>
            </form>

            <div className="flex flex-wrap gap-1.5">
              {RIDE_PRESET_LOCATIONS.slice(0, 4).map((hub) => (
                <button
                  key={hub}
                  type="button"
                  onClick={() => setNewAddress(`${hub}, Alipurduar`)}
                  className="px-2.5 py-1 rounded-lg bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 text-[11px] font-semibold hover:border-[#111111]"
                >
                  + {hub}
                </button>
              ))}
            </div>
          </section>
        </div>

        {/* Column 2: Payments, Settlement Bank, Theme & Session */}
        <div className="space-y-6">
          <section
            id="profile-payments"
            className="p-5 sm:p-6 rounded-3xl bg-white dark:bg-[#161618] border border-neutral-200 dark:border-neutral-800 space-y-4 scroll-mt-20"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-extrabold flex items-center gap-1.5">
                <CreditCard className="w-4 h-4 text-[#111111] dark:text-[#FCEE00]" />
                <span>Payments &amp; Direct UPI</span>
              </h2>
              <button
                type="button"
                onClick={onOpenUpiPage}
                className="text-xs font-extrabold underline text-[#111111] dark:text-[#FCEE00]"
              >
                Connect Any UPI App
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {PAYMENT_APP_BADGES.map((method) => (
                <div
                  key={method}
                  className="px-2.5 py-2 rounded-xl bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 text-[11px] font-bold flex items-center gap-1.5"
                >
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  <span className="truncate">{method}</span>
                </div>
              ))}
            </div>

            <div className="pt-3 border-t border-neutral-200 dark:border-neutral-800 space-y-3">
              <div className="text-xs font-extrabold flex items-center gap-1.5">
                <Building2 className="w-4 h-4 text-[#111111] dark:text-[#FCEE00]" />
                <span>Settlement Bank &amp; UPI Account</span>
              </div>

              <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-xs bg-neutral-50 dark:bg-neutral-900 p-3 rounded-xl border border-neutral-200 dark:border-neutral-700">
                <div>
                  <dt className="text-[10px] text-neutral-500">Account Holder</dt>
                  <dd className="font-extrabold">{settings.ownerSettlement.accountHolder}</dd>
                </div>
                <div>
                  <dt className="text-[10px] text-neutral-500">Bank &amp; Branch</dt>
                  <dd className="font-bold">
                    {settings.ownerSettlement.bankName} · {settings.ownerSettlement.branchName}
                  </dd>
                </div>
                <div>
                  <dt className="text-[10px] text-neutral-500">Account Number</dt>
                  <dd className="font-mono-num font-bold">{settings.ownerSettlement.accountNumber}</dd>
                </div>
                <div>
                  <dt className="text-[10px] text-neutral-500">IFSC Code</dt>
                  <dd className="font-mono-num font-bold">{settings.ownerSettlement.ifscCode}</dd>
                </div>
              </dl>

              <form onSubmit={handleSaveUpi} className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="settings-upi-id" className="block text-[11px] font-bold text-neutral-600 dark:text-neutral-300">
                    Your Connected UPI ID (Any UPI App)
                  </label>
                  {validateUpiId(upiInput).valid && (
                    <span className="text-[10px] font-bold text-emerald-700 dark:text-emerald-400">
                      {validateUpiId(upiInput).handle} · {validateUpiId(upiInput).appLabel}
                    </span>
                  )}
                </div>
                <div className="flex gap-2">
                  <input
                    id="settings-upi-id"
                    type="text"
                    value={upiInput}
                    onChange={(e) => setUpiInput(e.target.value)}
                    placeholder="yourname@bank or mobile@ybl"
                    className="flex-1 min-w-0 min-h-[40px] px-3 py-1.5 rounded-xl bg-neutral-50 dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 text-xs font-mono"
                  />
                  <button
                    type="submit"
                    disabled={savingUpi}
                    className="min-h-[40px] px-4 py-1.5 rounded-xl bg-[#111111] text-[#FCEE00] text-xs font-extrabold shrink-0"
                  >
                    {savingUpi ? 'Saving...' : 'Save UPI'}
                  </button>
                </div>
              </form>
            </div>
          </section>

          <section
            id="profile-preferences"
            className="p-5 sm:p-6 rounded-3xl bg-white dark:bg-[#161618] border border-neutral-200 dark:border-neutral-800 space-y-4 scroll-mt-20"
          >
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-extrabold">Display Theme</h2>
                <p className="text-xs text-neutral-500 dark:text-neutral-400">
                  Switch between clean Light and Dark Yellow-Black mode
                </p>
              </div>
              <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 shrink-0">
                <button
                  type="button"
                  onClick={() => onToggleTheme('light')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition ${
                    theme === 'light'
                      ? 'bg-[#FCEE00] text-[#111111]'
                      : 'text-neutral-600 dark:text-neutral-300'
                  }`}
                >
                  <Sun className="w-3.5 h-3.5" />
                  <span>Light</span>
                </button>
                <button
                  type="button"
                  onClick={() => onToggleTheme('dark')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition ${
                    theme === 'dark'
                      ? 'bg-[#111111] text-[#FCEE00] border border-[#FCEE00]/40'
                      : 'text-neutral-600 dark:text-neutral-300'
                  }`}
                >
                  <Moon className="w-3.5 h-3.5" />
                  <span>Dark</span>
                </button>
              </div>
            </div>

            <div className="pt-3 border-t border-neutral-200 dark:border-neutral-800 space-y-3">
              <div className="text-xs font-extrabold flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-[#111111] dark:text-[#FCEE00]" />
                <span>Terms, Policies &amp; Account Session</span>
              </div>
              <p className="text-xs text-neutral-600 dark:text-neutral-400 leading-relaxed">
                Protected by 4-digit Delivery &amp; Ride OTP, verified Birpara storefronts, and direct UPI / COD settlement.
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={onOpenTerms}
                  className="flex-1 min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-neutral-50 dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 text-xs font-bold whitespace-nowrap"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>Terms &amp; Policies</span>
                </button>
                <button
                  type="button"
                  onClick={onLogout}
                  className="flex-1 min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold whitespace-nowrap"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Logout</span>
                </button>
              </div>
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}
