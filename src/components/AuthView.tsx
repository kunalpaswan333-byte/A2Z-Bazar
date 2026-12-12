import { useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Camera,
  Eye,
  EyeOff,
  KeyRound,
  MessageCircle,
  Store,
  Trash2,
  Truck,
  Upload,
  UserCheck,
} from 'lucide-react';
import { BrandLogo } from './BrandLogo';
import { TermsModal } from './TermsModal';
import { UpiPaymentWidget, type UpiVerifiedInfo } from './UpiPaymentWidget';
import { apiRequest } from '../lib/api';
import {
  isOwnerAdminIdentity,
  validatePartnerSubmission,
  validateSixDigitPin,
} from '../lib/bazarRules';
import {
  formatFirebaseAuthError,
  sendFirebasePasswordReset,
  signInWithEmailDirect,
  signInWithGooglePopup,
  signUpWithImmediateLogin,
} from '../lib/firebaseAuth';
import type { SessionUser, UserRole } from '../types/bazar';

interface AuthViewProps {
  channelUrl: string;
  onAuthenticated: (token: string, user: SessionUser) => void;
  onOpenSupport: (prefill?: string) => void;
  onNotify: (title: string, message: string, tone?: 'success' | 'warning' | 'error' | 'info') => void;
}

const SELLER_CATEGORIES = [
  'Fast Food & Momos',
  'Grocery & Ration',
  'Fresh Veg & Fruits',
  'Sweets & Bakery',
  'Cosmetics & Care',
  'Clothing',
  'Electronics',
  'Home & Kitchen',
  'Others',
] as const;

function readImageAsCompressedDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read the selected image file.'));
    reader.onload = () => {
      const rawDataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!rawDataUrl) {
        reject(new Error('Empty image data.'));
        return;
      }
      const img = new Image();
      img.onload = () => {
        const maxDim = 900;
        if (img.width <= maxDim && img.height <= maxDim) {
          resolve(rawDataUrl);
          return;
        }
        const scale = Math.min(maxDim / img.width, maxDim / img.height);
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(rawDataUrl);
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.onerror = () => resolve(rawDataUrl);
      img.src = rawDataUrl;
    };
    reader.readAsDataURL(file);
  });
}

export function AuthView({
  channelUrl,
  onAuthenticated,
  onOpenSupport,
  onNotify,
}: AuthViewProps) {
  const [role, setRole] = useState<'customer' | 'seller' | 'rider'>('customer');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [pin, setPin] = useState('');
  const [showPin, setShowPin] = useState(false);

  // Seller onboarding fields (for new seller accounts)
  const [shopName, setShopName] = useState('');
  const [shopCategory, setShopCategory] = useState<string>('Fast Food & Momos');
  const [customCategory, setCustomCategory] = useState('');
  const [shopPhoto, setShopPhoto] = useState('');
  const [ownerPhoto, setOwnerPhoto] = useState('');

  // Rider onboarding fields (for new rider accounts)
  const [vehicleType, setVehicleType] = useState<'Toto' | 'Bike'>('Toto');
  const [vehicleNumber, setVehicleNumber] = useState('');

  // Partner Direct UPI verification state
  const [upiVerifiedInfo, setUpiVerifiedInfo] = useState<UpiVerifiedInfo | null>(null);

  // Terms & Conditions modal for new Partner onboarding
  const [termsOpen, setTermsOpen] = useState(false);

  const [authError, setAuthError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);

  const handleRoleSwitch = (nextRole: 'customer' | 'seller' | 'rider') => {
    setRole(nextRole);
    setAuthError(null);
    setTermsOpen(false);
  };

  const handlePhotoUpload = async (
    e: ChangeEvent<HTMLInputElement>,
    setter: (dataUrl: string) => void,
    label: string
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      onNotify('Invalid File', `Please select an image file for ${label}.`, 'warning');
      return;
    }
    try {
      const dataUrl = await readImageAsCompressedDataUrl(file);
      setter(dataUrl);
      onNotify('Photo Uploaded', `${label} preview ready.`, 'success');
    } catch (err) {
      onNotify('Upload Error', err instanceof Error ? err.message : 'Unable to load photo.', 'error');
    } finally {
      e.target.value = '';
    }
  };

  const handleForgotPin = async () => {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      onNotify('Enter Email First', 'Enter your Email ID first to receive a PIN reset link.', 'warning');
      return;
    }
    try {
      await sendFirebasePasswordReset(cleanEmail);
      onNotify('Reset Link Sent', `Check ${cleanEmail} for the Firebase password/PIN reset email.`, 'success');
    } catch (err) {
      onNotify('Reset Error', formatFirebaseAuthError(err), 'warning');
    }
  };

  const notifyAuthSuccess = (
    status: 'admin_login' | 'old_user_login' | 'new_user_created',
    user: SessionUser,
    viaFirebase = false
  ) => {
    if (status === 'admin_login') {
      onNotify('Admin Access Active', `Welcome back, ${user.name}. Admin dashboard opened.`, 'success');
    } else if (status === 'old_user_login') {
      onNotify(
        'Welcome Back',
        viaFirebase
          ? `Signed into ${user.name} via Firebase Email login.`
          : `Logged into your ${user.name} profile automatically.`,
        'success'
      );
    } else {
      onNotify(
        'Account Created',
        viaFirebase
          ? `Firebase account ready for ${user.name}. Verification link sent in background.`
          : `Fresh account ready for ${user.name} — entering dashboard.`,
        'success'
      );
    }
  };

  const submitUnifiedAuth = async (acceptedTimestamp?: string) => {
    setSubmitting(true);
    setAuthError(null);
    const cleanName = name.trim();
    const cleanPhone = phone.replace(/\D/g, '');
    const cleanEmail = email.trim().toLowerCase();
    const cleanPin = pin.trim();
    const hasEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail);
    const hasValidPin = validateSixDigitPin(cleanPin);

    try {
      // 1. Firebase Email + 6-Digit Login PIN flow (when both Email & 6-digit PIN are entered)
      if (hasEmail && hasValidPin) {
        let shouldFallbackToUnified = false;
        const { known } = await apiRequest<{ known: boolean }>('/api/auth/check-email', {
          method: 'POST',
          body: JSON.stringify({ email: cleanEmail }),
        }).catch(() => ({ known: false }));

        const completeFirebaseLogin = async (idToken: string) => {
          const res = await apiRequest<{ token: string; user: SessionUser }>(
            '/api/auth/firebase-login',
            {
              method: 'POST',
              body: JSON.stringify({
                idToken,
                name: cleanName,
                phone: cleanPhone,
                pin: cleanPin,
              }),
            }
          );
          notifyAuthSuccess(
            res.user.isSuperAdmin || res.user.role === 'admin' ? 'admin_login' : 'old_user_login',
            res.user,
            true
          );
          onAuthenticated(res.token, res.user);
        };

        const completeFirebaseSignup = async (idToken: string) => {
          const res = await apiRequest<{ token: string; user: SessionUser }>(
            '/api/auth/firebase-signup',
            {
              method: 'POST',
              body: JSON.stringify({
                idToken,
                name: cleanName,
                phone: cleanPhone,
                email: cleanEmail,
                pin: cleanPin,
                role,
                shopName: shopName.trim(),
                category: shopCategory,
                customCategory: shopCategory === 'Others' ? customCategory.trim() : undefined,
                shopPhoto: role === 'seller' ? shopPhoto : undefined,
                ownerPhoto: role === 'seller' ? ownerPhoto : undefined,
                termsAcceptedAt: acceptedTimestamp,
                vehicleType,
                vehicleNumber,
                upiId: upiVerifiedInfo?.upiId || '',
                upiVerified: Boolean(upiVerifiedInfo),
                upiUtr: upiVerifiedInfo?.utr || '',
                upiApp: upiVerifiedInfo?.appName || '',
                upiAmount: upiVerifiedInfo?.amount || 1,
              }),
            }
          );
          notifyAuthSuccess(
            res.user.isSuperAdmin || res.user.role === 'admin' ? 'admin_login' : 'new_user_created',
            res.user,
            true
          );
          onAuthenticated(res.token, res.user);
        };

        const extractFbCode = (err: unknown): string =>
          typeof err === 'object' && err !== null && 'code' in err
            ? String((err as { code?: unknown }).code || '')
            : '';

        if (!known) {
          // New email: sign up first cleanly (sends verification email in background)
          try {
            const fbSignup = await signUpWithImmediateLogin({
              email: cleanEmail,
              password: cleanPin,
              displayName: cleanName || undefined,
            });
            await completeFirebaseSignup(fbSignup.idToken);
            return;
          } catch (signupErr) {
            const signupCode = extractFbCode(signupErr);
            if (signupCode === 'auth/email-already-in-use') {
              try {
                const fbLogin = await signInWithEmailDirect({
                  email: cleanEmail,
                  password: cleanPin,
                });
                await completeFirebaseLogin(fbLogin.idToken);
                return;
              } catch (loginErr) {
                const loginCode = extractFbCode(loginErr);
                if (
                  loginCode === 'auth/wrong-password' ||
                  loginCode === 'auth/invalid-credential'
                ) {
                  const msg =
                    'Incorrect 6-digit login PIN for this Firebase email. Enter your correct PIN, tap Forgot PIN, or clear the PIN field to continue with Name, Phone & Email.';
                  setAuthError(msg);
                  onNotify('Incorrect Login PIN', msg, 'warning');
                  return;
                }
                if (
                  loginCode === 'auth/operation-not-allowed' ||
                  loginCode === 'auth/network-request-failed' ||
                  loginCode === 'auth/internal-error' ||
                  !loginCode
                ) {
                  shouldFallbackToUnified = true;
                } else {
                  const msg = formatFirebaseAuthError(loginErr);
                  setAuthError(msg);
                  onNotify('Firebase Login', msg, 'warning');
                  return;
                }
              }
            } else if (
              signupCode === 'auth/operation-not-allowed' ||
              signupCode === 'auth/network-request-failed' ||
              signupCode === 'auth/internal-error' ||
              !signupCode
            ) {
              shouldFallbackToUnified = true;
            } else {
              const msg = formatFirebaseAuthError(signupErr);
              setAuthError(msg);
              onNotify('Firebase Sign-Up', msg, 'warning');
              return;
            }
          }
        } else {
          // Returning email: sign in first cleanly
          try {
            const fbLogin = await signInWithEmailDirect({
              email: cleanEmail,
              password: cleanPin,
            });
            await completeFirebaseLogin(fbLogin.idToken);
            return;
          } catch (loginErr) {
            const code = extractFbCode(loginErr);
            if (code === 'auth/user-not-found' || code === 'auth/invalid-credential') {
              try {
                const fbSignup = await signUpWithImmediateLogin({
                  email: cleanEmail,
                  password: cleanPin,
                  displayName: cleanName || undefined,
                });
                await completeFirebaseSignup(fbSignup.idToken);
                return;
              } catch (signupErr) {
                const signupCode = extractFbCode(signupErr);
                if (signupCode === 'auth/email-already-in-use') {
                  const msg =
                    'Incorrect 6-digit login PIN for this Firebase email. Enter your correct PIN, tap Forgot PIN, or clear the PIN field to continue with Name, Phone & Email.';
                  setAuthError(msg);
                  onNotify('Incorrect Login PIN', msg, 'warning');
                  return;
                }
                if (
                  signupCode === 'auth/operation-not-allowed' ||
                  signupCode === 'auth/network-request-failed' ||
                  signupCode === 'auth/internal-error'
                ) {
                  shouldFallbackToUnified = true;
                } else {
                  const msg = formatFirebaseAuthError(signupErr);
                  setAuthError(msg);
                  onNotify('Firebase Sign-Up', msg, 'warning');
                  return;
                }
              }
            } else if (code === 'auth/wrong-password') {
              const msg =
                'Incorrect 6-digit login PIN for this Firebase email. Enter your correct PIN, tap Forgot PIN, or clear the PIN field to continue with Name, Phone & Email.';
              setAuthError(msg);
              onNotify('Incorrect Login PIN', msg, 'warning');
              return;
            } else if (
              code === 'auth/operation-not-allowed' ||
              code === 'auth/network-request-failed' ||
              code === 'auth/internal-error' ||
              !code
            ) {
              shouldFallbackToUnified = true;
            } else {
              const msg = formatFirebaseAuthError(loginErr);
              setAuthError(msg);
              onNotify('Firebase Login', msg, 'warning');
              return;
            }
          }
        }

        if (!shouldFallbackToUnified) {
          return;
        }
      }

      // 2. Fallback / Name + Phone + Email (or Name + 6-digit PIN) Unified Auto-Auth
      const res = await apiRequest<{
        status: 'admin_login' | 'old_user_login' | 'new_user_created';
        isNewUser: boolean;
        token: string;
        user: SessionUser;
      }>('/api/auth/unified', {
        method: 'POST',
        body: JSON.stringify({
          name: cleanName,
          phone: cleanPhone,
          email: cleanEmail,
          pin: cleanPin,
          role,
          shopName: shopName.trim(),
          category: shopCategory,
          customCategory: shopCategory === 'Others' ? customCategory.trim() : undefined,
          shopPhoto: role === 'seller' ? shopPhoto : undefined,
          ownerPhoto: role === 'seller' ? ownerPhoto : undefined,
          termsAcceptedAt: acceptedTimestamp,
          vehicleType,
          vehicleNumber,
          upiId: upiVerifiedInfo?.upiId || '',
          upiVerified: Boolean(upiVerifiedInfo),
          upiUtr: upiVerifiedInfo?.utr || '',
          upiApp: upiVerifiedInfo?.appName || '',
          upiAmount: upiVerifiedInfo?.amount || 1,
        }),
      });

      notifyAuthSuccess(res.status, res.user, false);
      onAuthenticated(res.token, res.user);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to continue right now.';
      setAuthError(msg);
      onNotify('Check Details', msg, 'warning');
    } finally {
      setSubmitting(false);
    }
  };

  const handleUnifiedFormSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setAuthError(null);

    const cleanName = name.trim();
    const cleanPhone = phone.replace(/\D/g, '');
    const cleanEmail = email.trim().toLowerCase();
    const cleanPin = pin.trim();
    const hasEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail);

    if (cleanPin && !validateSixDigitPin(cleanPin)) {
      const msg = 'Login PIN must be exactly 6 numeric digits (e.g. 123456).';
      setAuthError(msg);
      onNotify('Invalid PIN', msg, 'warning');
      return;
    }

    const isOwnerLogin = isOwnerAdminIdentity({
      name: cleanName,
      phone: cleanPhone,
      email: cleanEmail,
    });

    if (!isOwnerLogin && !cleanName && !(hasEmail && cleanPin.length === 6) && cleanPhone.length !== 10) {
      const msg = 'Enter Email + 6-digit PIN, or your Full Name, Phone Number & Email ID.';
      setAuthError(msg);
      onNotify('Details Required', msg, 'warning');
      return;
    }

    // Fast path for Customer, Owner Admin, Email+PIN Firebase login, or Returning User quick entry
    if (
      role === 'customer' ||
      isOwnerLogin ||
      (cleanPin.length === 6 && !shopName.trim() && !vehicleNumber.trim() && !upiVerifiedInfo && (!cleanPhone || !cleanEmail))
    ) {
      await submitUnifiedAuth();
      return;
    }

    // New Partner (Seller or Rider) validation + Terms before account creation
    if (!cleanName || cleanPhone.length !== 10 || !hasEmail) {
      const msg = 'Enter Owner/Rider Full Name, 10-digit Phone Number, and valid Email ID for partner registration.';
      setAuthError(msg);
      onNotify('Required Details', msg, 'warning');
      return;
    }

    const check = validatePartnerSubmission(role, {
      ownerName: cleanName,
      shopName,
      category: shopCategory,
      customCategory,
      shopPhoto,
      ownerPhoto,
      vehicleNumber,
      upiVerified: Boolean(upiVerifiedInfo),
      upiId: upiVerifiedInfo?.upiId || '',
    });
    if (!check.valid) {
      setAuthError(check.error || 'Please fill all required partner fields.');
      onNotify('Complete Details', check.error || 'Please fill required partner fields.', 'warning');
      return;
    }

    setTermsOpen(true);
  };

  const handleAgreeTermsAndSubmit = async () => {
    setTermsOpen(false);
    await submitUnifiedAuth(new Date().toISOString());
  };

  const handleGoogleSignIn = async () => {
    setAuthError(null);
    setGoogleLoading(true);
    try {
      const googleRes = await signInWithGooglePopup();
      const res = await apiRequest<{ token: string; user: SessionUser }>(
        '/api/auth/firebase-login',
        {
          method: 'POST',
          body: JSON.stringify({
            idToken: googleRes.idToken,
            name: googleRes.displayName || name.trim(),
            phone: phone.replace(/\D/g, ''),
          }),
        }
      );
      const outcome: 'admin_login' | 'old_user_login' =
        res.user.isSuperAdmin || res.user.role === 'admin' ? 'admin_login' : 'old_user_login';
      notifyAuthSuccess(outcome, res.user, true);
      onAuthenticated(res.token, res.user);
    } catch (err) {
      const msg = formatFirebaseAuthError(err);
      setAuthError(msg);
      onNotify('Google Sign-In', msg, 'warning');
    } finally {
      setGoogleLoading(false);
    }
  };

  const handleDemoLogin = async (demoRole: UserRole) => {
    setSubmitting(true);
    try {
      const res = await apiRequest<{ token: string; user: SessionUser }>('/api/auth/demo', {
        method: 'POST',
        body: JSON.stringify({ role: demoRole }),
      });
      onAuthenticated(res.token, res.user);
    } catch (err) {
      onNotify('Error', err instanceof Error ? err.message : 'Unable to start preview.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col justify-between bg-[#F8F9FA] dark:bg-[#0D0D0F] overflow-x-hidden">
      {/* Clean Header — No Admin panel button */}
      <header className="w-full border-b border-neutral-200/70 dark:border-neutral-800 bg-white dark:bg-[#161618]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <BrandLogo className="w-9 h-9 sm:w-10 sm:h-10 shrink-0" />
            <div className="min-w-0">
              <span className="block text-base sm:text-lg font-extrabold tracking-tight text-[#111111] dark:text-white leading-tight truncate">
                A2Z Bazar
              </span>
              <span className="block text-[11px] font-semibold text-neutral-500 dark:text-neutral-400 leading-tight truncate">
                Marketing &amp; Food
              </span>
            </div>
          </div>

          <nav className="hidden sm:flex items-center gap-6 text-sm font-medium text-neutral-600 dark:text-neutral-300">
            <a
              href={channelUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-[#111111] dark:hover:text-[#FCEE00] transition-colors whitespace-nowrap"
            >
              WhatsApp Channel
            </a>
            <button
              type="button"
              onClick={() => onOpenSupport('Hello A2Z Bazar Support, I need help entering the app.')}
              className="hover:text-[#111111] dark:hover:text-[#FCEE00] transition-colors whitespace-nowrap"
            >
              Support
            </button>
          </nav>

          <button
            type="button"
            onClick={() => onOpenSupport('Hello A2Z Bazar Support!')}
            className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 sm:px-4 py-2 rounded-xl bg-[#FCEE00] hover:bg-[#f2e400] text-xs font-bold text-[#111111] border border-black/10 transition whitespace-nowrap shrink-0"
          >
            <MessageCircle className="w-3.5 h-3.5" />
            <span>Help</span>
          </button>
        </div>
      </header>

      <main className="w-full max-w-6xl mx-auto px-3 sm:px-6 py-4 sm:py-10">
        {/* Responsive Split Layout: Auto-stacks cleanly on phones, side-by-side on desktop */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-8 items-stretch">
          {/* LEFT PANEL: Unified Smart Entry (No Login / Create Account toggle) */}
          <section
            data-testid="auth-account-panel"
            className="lg:col-span-7 min-w-0 bg-white dark:bg-[#161618] rounded-2xl sm:rounded-3xl border border-neutral-200 dark:border-neutral-800 p-4 sm:p-8 space-y-5"
          >
            <div className="space-y-1">
              <h2
                data-testid="unified-auth-heading"
                className="text-lg sm:text-2xl font-extrabold text-[#111111] dark:text-white"
              >
                Enter A2Z Bazar
              </h2>
              <p className="text-xs text-neutral-500 dark:text-neutral-400 leading-relaxed">
                Enter once — Customers enter right away, while approved Sellers, Riders, and Admin land directly on their dedicated dashboard.
              </p>
            </div>

            <button
              type="button"
              data-testid="google-signin-button"
              onClick={handleGoogleSignIn}
              disabled={googleLoading || submitting}
              className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-white dark:bg-neutral-900 hover:bg-neutral-50 dark:hover:bg-neutral-800 border border-neutral-300 dark:border-neutral-700 text-[#111111] dark:text-white text-sm font-bold inline-flex items-center justify-center gap-2.5 transition disabled:opacity-60"
            >
              <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#4285F4"
                  d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                />
              </svg>
              <span>{googleLoading ? 'Connecting Google...' : 'Continue with Google'}</span>
            </button>

            <div className="flex items-center gap-3 text-[11px] font-semibold text-neutral-400">
              <div className="h-px flex-1 bg-neutral-200 dark:bg-neutral-800" />
              <span>or enter with email &amp; details</span>
              <div className="h-px flex-1 bg-neutral-200 dark:bg-neutral-800" />
            </div>

            <div className="grid grid-cols-3 gap-1.5 p-1 rounded-2xl bg-neutral-100 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700">
              <button
                type="button"
                onClick={() => handleRoleSwitch('customer')}
                className={`min-h-[42px] px-2 py-2 rounded-xl text-[11px] sm:text-xs font-bold inline-flex items-center justify-center gap-1.5 transition whitespace-nowrap ${
                  role === 'customer'
                    ? 'bg-[#111111] text-[#FCEE00]'
                    : 'text-neutral-600 dark:text-neutral-300 hover:text-[#111111]'
                }`}
              >
                <UserCheck className="w-3.5 h-3.5 shrink-0" />
                <span>Customer</span>
              </button>
              <button
                type="button"
                onClick={() => handleRoleSwitch('seller')}
                className={`min-h-[42px] px-2 py-2 rounded-xl text-[11px] sm:text-xs font-bold inline-flex items-center justify-center gap-1.5 transition whitespace-nowrap ${
                  role === 'seller'
                    ? 'bg-[#111111] text-[#FCEE00]'
                    : 'text-neutral-600 dark:text-neutral-300 hover:text-[#111111]'
                }`}
              >
                <Store className="w-3.5 h-3.5 shrink-0" />
                <span>Seller / Store</span>
              </button>
              <button
                type="button"
                onClick={() => handleRoleSwitch('rider')}
                className={`min-h-[42px] px-2 py-2 rounded-xl text-[11px] sm:text-xs font-bold inline-flex items-center justify-center gap-1.5 transition whitespace-nowrap ${
                  role === 'rider'
                    ? 'bg-[#111111] text-[#FCEE00]'
                    : 'text-neutral-600 dark:text-neutral-300 hover:text-[#111111]'
                }`}
              >
                <Truck className="w-3.5 h-3.5 shrink-0" />
                <span>Rider</span>
              </button>
            </div>

            {authError && (
              <div
                data-testid="unified-auth-error"
                className="p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-xs font-semibold text-rose-800 dark:text-rose-200"
              >
                {authError}
              </div>
            )}

            <form data-testid="unified-auth-form" onSubmit={handleUnifiedFormSubmit} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="min-w-0">
                  <label htmlFor="auth-name" className="block text-xs font-bold text-neutral-700 dark:text-neutral-300 mb-1">
                    {role === 'seller'
                      ? 'Owner Full Name'
                      : role === 'rider'
                        ? 'Rider Full Name'
                        : 'Full Name'}
                  </label>
                  <input
                    id="auth-name"
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder={role === 'seller' ? 'e.g., Suman Ghosh' : 'Enter your full name'}
                    className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm text-[#111111] dark:text-white focus:outline-none focus:border-[#111111]"
                  />
                </div>

                <div className="min-w-0">
                  <label htmlFor="auth-phone" className="block text-xs font-bold text-neutral-700 dark:text-neutral-300 mb-1">
                    Phone Number
                  </label>
                  <div className="flex">
                    <span className="inline-flex items-center px-3 rounded-l-xl border border-r-0 border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-200 text-xs font-bold">
                      +91
                    </span>
                    <input
                      id="auth-phone"
                      type="tel"
                      maxLength={10}
                      value={phone}
                      onChange={(e) => setPhone(e.target.value.replace(/\D/g, '').slice(0, 10))}
                      placeholder="10-digit mobile"
                      className="w-full min-w-0 min-h-[44px] px-3 py-2 rounded-r-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm text-[#111111] dark:text-white tabular-nums focus:outline-none focus:border-[#111111]"
                    />
                  </div>
                </div>
              </div>

              <div className="min-w-0">
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label htmlFor="auth-email" className="block text-xs font-bold text-neutral-700 dark:text-neutral-300">
                    Email ID
                  </label>
                  <span className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
                    Used for Firebase login
                  </span>
                </div>
                <input
                  id="auth-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm text-[#111111] dark:text-white focus:outline-none focus:border-[#111111]"
                />
              </div>

              {/* Directly below Email ID: Create your login PIN (6-digit) */}
              <div className="min-w-0 p-3.5 rounded-2xl bg-neutral-50 dark:bg-[#1E1E22] border border-neutral-200 dark:border-neutral-800 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="auth-pin" className="block text-xs font-extrabold text-[#111111] dark:text-white">
                    Create your login PIN
                  </label>
                  <div className="flex items-center gap-2.5">
                    {email.includes('@') && (
                      <button
                        type="button"
                        onClick={handleForgotPin}
                        className="text-[11px] font-bold text-[#111111] dark:text-[#FCEE00] underline underline-offset-2"
                      >
                        Forgot PIN?
                      </button>
                    )}
                    <span className="text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">
                      6 digits · Optional
                    </span>
                  </div>
                </div>

                <div className="relative flex items-center">
                  <KeyRound className="w-4 h-4 text-neutral-400 absolute left-3 pointer-events-none" />
                  <input
                    id="auth-pin"
                    type={showPin ? 'text' : 'password'}
                    inputMode="numeric"
                    maxLength={6}
                    value={pin}
                    onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="Enter 6-digit PIN (e.g. 123456)"
                    className="w-full min-h-[44px] pl-9 pr-10 py-2 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm text-[#111111] dark:text-white tabular-nums tracking-widest focus:outline-none focus:border-[#111111]"
                  />
                  <button
                    type="button"
                    aria-label={showPin ? 'Hide 6-digit PIN' : 'Show 6-digit PIN'}
                    onClick={() => setShowPin((v) => !v)}
                    className="absolute right-2.5 p-1 text-neutral-500 hover:text-[#111111] dark:hover:text-white"
                  >
                    {showPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>

                <p className="text-[11px] text-neutral-500 dark:text-neutral-400 leading-relaxed">
                  Use your Email + 6-digit PIN for Firebase login (first-time verification email sent in background), or leave PIN blank and enter directly with Name, Phone &amp; Email.
                </p>
              </div>

              {role === 'seller' && (
                <div className="p-3.5 sm:p-4 rounded-2xl bg-neutral-50 dark:bg-[#1E1E22] border border-neutral-200 dark:border-neutral-800 space-y-4">
                  <div className="text-xs font-extrabold text-[#111111] dark:text-white">
                    Seller / Store Details &amp; Photos (New Stores)
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="min-w-0">
                      <label htmlFor="seller-shop-name" className="block text-xs font-bold text-neutral-700 dark:text-neutral-300 mb-1">
                        Shop / Restaurant Name
                      </label>
                      <input
                        id="seller-shop-name"
                        type="text"
                        value={shopName}
                        onChange={(e) => setShopName(e.target.value)}
                        placeholder="e.g., Birpara Fresh Corner"
                        className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
                      />
                    </div>

                    <div className="min-w-0">
                      <label htmlFor="seller-shop-cat" className="block text-xs font-bold text-neutral-700 dark:text-neutral-300 mb-1">
                        Primary Category
                      </label>
                      <select
                        id="seller-shop-cat"
                        value={shopCategory}
                        onChange={(e) => setShopCategory(e.target.value)}
                        className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm font-semibold"
                      >
                        {SELLER_CATEGORIES.map((cat) => (
                          <option key={cat} value={cat}>
                            {cat}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {shopCategory === 'Others' && (
                    <div>
                      <label htmlFor="seller-custom-category" className="block text-xs font-bold text-neutral-700 dark:text-neutral-300 mb-1">
                        Custom Category Name
                      </label>
                      <input
                        id="seller-custom-category"
                        type="text"
                        value={customCategory}
                        onChange={(e) => setCustomCategory(e.target.value)}
                        placeholder="Type your category (e.g., Hardware, Pharmacy, Stationery)"
                        className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
                      />
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                    <div className="p-3 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 space-y-2">
                      <span className="block text-xs font-bold text-[#111111] dark:text-white">
                        Shop / Restaurant Photo <span className="text-rose-600">*</span>
                      </span>
                      {shopPhoto ? (
                        <div className="relative rounded-xl overflow-hidden border border-neutral-200 bg-neutral-100">
                          <img
                            src={shopPhoto}
                            alt="Shop or Restaurant preview"
                            referrerPolicy="no-referrer"
                            className="w-full h-28 object-cover"
                          />
                          <button
                            type="button"
                            aria-label="Remove Shop Photo"
                            onClick={() => setShopPhoto('')}
                            className="absolute top-2 right-2 p-1.5 rounded-lg bg-[#111111]/85 text-white hover:bg-[#111111]"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <div className="h-24 rounded-xl border border-dashed border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 flex flex-col items-center justify-center text-[11px] text-neutral-500 dark:text-neutral-400 px-2 text-center">
                          <Upload className="w-4 h-4 mb-1 text-neutral-400" />
                          <span>Upload storefront photo</span>
                        </div>
                      )}
                      <input
                        id="seller-shop-photo"
                        type="file"
                        accept="image/*"
                        onChange={(e) => handlePhotoUpload(e, setShopPhoto, 'Shop / Restaurant Photo')}
                        className="sr-only"
                      />
                      <label
                        htmlFor="seller-shop-photo"
                        className="min-h-[38px] w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#FCEE00] hover:bg-[#f2e400] text-[#111111] text-xs font-bold cursor-pointer transition whitespace-nowrap"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <span>{shopPhoto ? 'Change Shop Photo' : 'Upload Shop Photo'}</span>
                      </label>
                    </div>

                    <div className="p-3 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 space-y-2">
                      <span className="block text-xs font-bold text-[#111111] dark:text-white">
                        Owner Live / Profile Photo <span className="text-rose-600">*</span>
                      </span>
                      {ownerPhoto ? (
                        <div className="relative rounded-xl overflow-hidden border border-neutral-200 bg-neutral-100">
                          <img
                            src={ownerPhoto}
                            alt="Owner profile preview"
                            referrerPolicy="no-referrer"
                            className="w-full h-28 object-cover"
                          />
                          <button
                            type="button"
                            aria-label="Remove Owner Photo"
                            onClick={() => setOwnerPhoto('')}
                            className="absolute top-2 right-2 p-1.5 rounded-lg bg-[#111111]/85 text-white hover:bg-[#111111]"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <div className="h-24 rounded-xl border border-dashed border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 flex flex-col items-center justify-center text-[11px] text-neutral-500 dark:text-neutral-400 px-2 text-center">
                          <Camera className="w-4 h-4 mb-1 text-neutral-400" />
                          <span>Capture or upload owner photo</span>
                        </div>
                      )}
                      <input
                        id="seller-owner-photo"
                        type="file"
                        accept="image/*"
                        capture="user"
                        onChange={(e) => handlePhotoUpload(e, setOwnerPhoto, 'Owner Live / Profile Photo')}
                        className="sr-only"
                      />
                      <label
                        htmlFor="seller-owner-photo"
                        className="min-h-[38px] w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#111111] hover:bg-neutral-800 text-[#FCEE00] text-xs font-bold cursor-pointer transition whitespace-nowrap"
                      >
                        <Camera className="w-3.5 h-3.5" />
                        <span>{ownerPhoto ? 'Change Owner Photo' : 'Upload / Live Photo'}</span>
                      </label>
                    </div>
                  </div>
                </div>
              )}

              {role === 'rider' && (
                <div className="p-3.5 sm:p-4 rounded-2xl bg-neutral-50 dark:bg-[#1E1E22] border border-neutral-200 dark:border-neutral-800 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-[#111111] dark:text-white">
                      Rider / Delivery Partner Details
                    </span>
                    <span className="text-xs font-bold text-neutral-700 dark:text-neutral-300 tabular-nums">
                      Refundable Deposit: {vehicleType === 'Bike' ? '₹1,000 (Bike)' : '₹500 (Toto)'}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="rider-veh-type" className="block text-xs font-bold text-neutral-700 dark:text-neutral-300 mb-1">
                        Vehicle Type
                      </label>
                      <select
                        id="rider-veh-type"
                        value={vehicleType}
                        onChange={(e) => setVehicleType(e.target.value === 'Bike' ? 'Bike' : 'Toto')}
                        className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm font-semibold"
                      >
                        <option value="Toto">Toto (₹500 Deposit)</option>
                        <option value="Bike">Bike (₹1,000 Deposit)</option>
                      </select>
                    </div>
                    <div>
                      <label htmlFor="rider-veh-num" className="block text-xs font-bold text-neutral-700 dark:text-neutral-300 mb-1">
                        Vehicle Number
                      </label>
                      <input
                        id="rider-veh-num"
                        type="text"
                        value={vehicleNumber}
                        onChange={(e) => setVehicleNumber(e.target.value.toUpperCase())}
                        placeholder="WB-74-AR-4102"
                        className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm font-mono uppercase"
                      />
                    </div>
                  </div>
                </div>
              )}

              {(role === 'seller' || role === 'rider') && (
                <UpiPaymentWidget
                  mode="connect"
                  compact
                  title={
                    role === 'rider'
                      ? `Connect Your UPI ID (Deposit: ₹${vehicleType === 'Bike' ? 1000 : 500})`
                      : 'Connect Your UPI ID (Any UPI App)'
                  }
                  subtitle="Pick PhonePe, Google Pay, Paytm, BHIM, Amazon Pay, or enter any @bank UPI ID."
                  defaultAmount={role === 'rider' ? (vehicleType === 'Bike' ? 1000 : 500) : 0}
                  allowCustomAmount={false}
                  paymentNote={`A2Z Bazar ${role} registration`}
                  verifiedInfo={upiVerifiedInfo}
                  submitLabel="Save & Connect UPI ID"
                  onConfirmUtr={(info) => {
                    setUpiVerifiedInfo(info);
                    onNotify('UPI ID Connected', `${info.upiId} (${info.appName}) connected.`, 'success');
                  }}
                  onResetVerified={() => setUpiVerifiedInfo(null)}
                />
              )}

              <button
                type="submit"
                data-testid="unified-auth-submit"
                disabled={submitting}
                className="w-full min-h-[48px] py-3 rounded-xl bg-[#FCEE00] hover:bg-[#f2e400] text-[#111111] font-extrabold text-sm border border-black/10 transition"
              >
                {submitting ? 'Entering Dashboard...' : 'Continue to Dashboard'}
              </button>
            </form>
          </section>

          {/* RIGHT PANEL: Black Instructions / Quick-Try Card */}
          <aside
            data-testid="auth-instructions-panel"
            className="lg:col-span-5 min-w-0 h-[496.993px] bg-[#111111] text-white rounded-2xl sm:rounded-3xl p-5 sm:p-8 flex flex-col justify-between gap-6"
          >
            <div className="space-y-4">
              <div className="flex items-center gap-3.5">
                <BrandLogo className="w-11 h-11 sm:w-12 sm:h-12 shrink-0" />
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#FCEE00]">
                    Birpara · Ethalbari · Gairkata · Telipara · Dalgaon
                  </p>
                  <h1 className="text-xl sm:text-3xl font-extrabold tracking-tight text-white">
                    Shopping, Food &amp; Rides in One App
                  </h1>
                </div>
              </div>
              <p className="text-xs sm:text-sm text-neutral-300 leading-relaxed">
                Order groceries, fresh momos, sweets, clothing &amp; cosmetics with ₹50 minimum order, or book Toto, Bike &amp; parcel delivery with live 4-digit OTP handover.
              </p>
            </div>

            <div className="space-y-3 border-t border-white/10 pt-5">
              <div className="flex items-start gap-3">
                <span className="w-7 h-7 rounded-lg bg-[#FCEE00] text-[#111111] flex items-center justify-center text-xs font-extrabold shrink-0">
                  01
                </span>
                <div>
                  <div className="text-xs font-bold text-white">Firebase Email Login &amp; 6-Digit PIN</div>
                  <div className="text-xs text-neutral-400">
                    Use Email + Create your 6-digit login PIN for Firebase login, or enter directly with your Name, Phone &amp; Email.
                  </div>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <span className="w-7 h-7 rounded-lg bg-[#FCEE00] text-[#111111] flex items-center justify-center text-xs font-extrabold shrink-0">
                  02
                </span>
                <div>
                  <div className="text-xs font-bold text-white">Preset or Custom Ride Points</div>
                  <div className="text-xs text-neutral-400">
                    ₹12 base + ₹4/km inside Birpara · ₹8/km outside across preset or custom pickup &amp; drop points.
                  </div>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <span className="w-7 h-7 rounded-lg bg-[#FCEE00] text-[#111111] flex items-center justify-center text-xs font-extrabold shrink-0">
                  03
                </span>
                <div>
                  <div className="text-xs font-bold text-white">Quick Preview Access</div>
                  <div className="flex flex-wrap gap-2 mt-2">
                    <button
                      type="button"
                      onClick={() => handleDemoLogin('customer')}
                      className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold text-white transition whitespace-nowrap"
                    >
                      Try Customer
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDemoLogin('seller')}
                      className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold text-white transition whitespace-nowrap"
                    >
                      Try Seller
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDemoLogin('rider')}
                      className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold text-white transition whitespace-nowrap"
                    >
                      Try Rider
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </aside>
        </div>
      </main>

      <footer className="w-full max-w-6xl mx-auto px-4 sm:px-6 py-4 flex flex-col sm:flex-row items-center justify-between text-xs text-neutral-500 dark:text-neutral-400 gap-2">
        <span className="text-center sm:text-left">&copy; 2026 A2Z Bazar · Marketing &amp; Food · Birpara Local Network</span>
        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={() => onOpenSupport('Help inquiry on A2Z Bazar')}
            className="hover:text-[#111111] dark:hover:text-white"
          >
            WhatsApp Support
          </button>
          <a
            href={channelUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="hover:text-[#111111] dark:hover:text-white"
          >
            WhatsApp Channel
          </a>
        </div>
      </footer>

      <TermsModal
        open={termsOpen}
        role={role}
        applicantName={name.trim()}
        shopName={role === 'seller' ? shopName.trim() : undefined}
        onAgree={handleAgreeTermsAndSubmit}
        onClose={() => setTermsOpen(false)}
      />
    </div>
  );
}
