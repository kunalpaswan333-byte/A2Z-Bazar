/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Bike,
  ClipboardList,
  ShieldCheck,
  ShoppingBag,
  Store,
  User,
  X,
} from 'lucide-react';
import { AdminView } from './components/AdminView';
import { AuthView } from './components/AuthView';
import { BrandLogo } from './components/BrandLogo';
import { CartDrawer } from './components/CartDrawer';
import { OrdersView } from './components/OrdersView';
import { ProfileView } from './components/ProfileView';
import { RiderView } from './components/RiderView';
import { RidesView } from './components/RidesView';
import { SellerView } from './components/SellerView';
import { ShoppingView } from './components/ShoppingView';
import { TermsModal } from './components/TermsModal';
import { UpiConnectView } from './components/UpiConnectView';
import type { UpiVerifiedInfo } from './components/UpiPaymentWidget';
import { apiRequest, setAuthToken } from './lib/api';
import { signOutFirebaseAuth } from './lib/firebaseAuth';
import type { RideServiceType } from './lib/bazarRules';
import type {
  BazarSettings,
  BazarUser,
  BootstrapPayload,
  CartItem,
  OrderPaymentMethod,
  OrderRecord,
  OrderStatus,
  PendingPartnerRequest,
  Product,
  ProductCategory,
  PromoCode,
  SessionUser,
  SupportLog,
  UpiPaymentRecord,
  UserPermissions,
} from './types/bazar';

type ActiveTab = 'shopping' | 'rides' | 'orders' | 'seller' | 'rider' | 'upi' | 'admin' | 'profile';

interface ToastMessage {
  id: string;
  title: string;
  message: string;
  tone: 'success' | 'warning' | 'error' | 'info';
}

export default function App() {
  const [loading, setLoading] = useState(true);
  const [bootstrap, setBootstrap] = useState<BootstrapPayload | null>(null);
  const [currentUser, setCurrentUser] = useState<SessionUser | null>(null);
  const [activeTab, setActiveTab] = useState<ActiveTab>('shopping');

  // Theme & Terms Modal state
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      return window.localStorage.getItem('a2z_theme') === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });
  const [termsViewerOpen, setTermsViewerOpen] = useState(false);

  // Google Maps Platform Demo Key Quota Warning Banner
  const [gmpQuotaExceeded, setGmpQuotaExceeded] = useState(false);

  // Shopping & Cart state
  const [searchQuery, setSearchQuery] = useState('');
  const [cart, setCart] = useState<CartItem[]>([]);
  const [cartOpen, setCartOpen] = useState(false);

  // Admin dashboard state
  const [adminUsers, setAdminUsers] = useState<BazarUser[]>([]);
  const [adminPending, setAdminPending] = useState<PendingPartnerRequest[]>([]);
  const [adminSupportLogs, setAdminSupportLogs] = useState<SupportLog[]>([]);
  const [adminPromos, setAdminPromos] = useState<PromoCode[]>([]);

  // Notifications & Support Modal
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [supportOpen, setSupportOpen] = useState(false);
  const [supportMessage, setSupportMessage] = useState('');
  const [supportResultUrl, setSupportResultUrl] = useState<string | null>(null);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    try {
      window.localStorage.setItem('a2z_theme', theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  useEffect(() => {
    const onQuotaExceeded = () => setGmpQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuotaExceeded);
    return () => {
      window.removeEventListener('gmp-quota-exceeded', onQuotaExceeded);
    };
  }, []);

  const notify = useCallback(
    (
      title: string,
      message: string,
      tone: 'success' | 'warning' | 'error' | 'info' = 'info'
    ) => {
      const id = `${Date.now()}-${Math.random()}`;
      setToasts((prev) => [...prev.slice(-1), { id, title, message, tone }]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 3500);
    },
    []
  );

  const loadBootstrap = useCallback(async () => {
    const data = await apiRequest<BootstrapPayload>('/api/bootstrap');
    setBootstrap(data);
    return data;
  }, []);

  const loadAdminDashboard = useCallback(async () => {
    const data = await apiRequest<{
      users: BazarUser[];
      pendingRequests: PendingPartnerRequest[];
      supportLogs: SupportLog[];
      promos: PromoCode[];
      settings: BazarSettings;
      orders: OrderRecord[];
      products: Product[];
    }>('/api/admin/dashboard');
    setAdminUsers(data.users);
    setAdminPending(data.pendingRequests);
    setAdminSupportLogs(data.supportLogs);
    setAdminPromos(data.promos);
    setBootstrap((prev) =>
      prev
        ? {
            ...prev,
            settings: data.settings,
            orders: data.orders,
            products: data.products,
          }
        : prev
    );
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        await loadBootstrap();
        const params = new URLSearchParams(window.location.search);
        if (params.get('autostart') === '1') {
          const demo = await apiRequest<{ token: string; user: SessionUser }>(
            '/api/auth/demo',
            {
              method: 'POST',
              body: JSON.stringify({ role: 'customer' }),
            }
          );
          if (active) {
            setAuthToken(demo.token);
            setCurrentUser(demo.user);
          }
        }
      } catch (err) {
        if (active) {
          notify(
            'Connection Error',
            err instanceof Error ? err.message : 'Unable to load A2Z Bazar.',
            'error'
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [loadBootstrap, notify]);

  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [activeTab]);

  const syncUserSession = useCallback(async () => {
    if (!currentUser) return;
    try {
      const res = await apiRequest<{ user: SessionUser; token?: string }>('/api/auth/session');
      if (res.token) setAuthToken(res.token);
      const next = res.user;
      const wasSeller = Boolean(currentUser.role === 'seller' || currentUser.permissions.seller);
      const wasRider = Boolean(currentUser.role === 'rider' || currentUser.permissions.rider);
      const nowSeller = Boolean(!next.isSuperAdmin && next.role !== 'admin' && (next.role === 'seller' || next.permissions.seller));
      const nowRider = Boolean(!next.isSuperAdmin && next.role !== 'admin' && (next.role === 'rider' || next.permissions.rider));

      setCurrentUser(next);

      if (!wasSeller && nowSeller) {
        setActiveTab('seller');
        notify('Seller Panel Activated', 'Admin approved your store! Your Seller Panel is now live.', 'success');
      } else if (!wasRider && nowRider) {
        setActiveTab('rider');
        notify('Rider Dashboard Activated', 'Admin approved your profile! Your Rider Dashboard is now live.', 'success');
      }
    } catch {
      // ignore transient network failures during background sync
    }
  }, [currentUser, notify]);

  useEffect(() => {
    if (!currentUser) return;
    const onFocus = () => {
      void syncUserSession();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void syncUserSession();
      }
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);

    const intervalId = currentUser.pendingPartnerRole
      ? window.setInterval(() => {
          void syncUserSession();
        }, 10000)
      : null;

    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
      if (intervalId !== null) window.clearInterval(intervalId);
    };
  }, [currentUser, syncUserSession]);

  const handleAuthenticated = async (token: string, user: SessionUser) => {
    setAuthToken(token);
    setCurrentUser(user);
    await loadBootstrap();

    if (user.isSuperAdmin || user.role === 'admin') {
      setActiveTab('admin');
      await loadAdminDashboard();
    } else if (user.role === 'rider' || user.permissions.rider) {
      setActiveTab('rider');
    } else if (user.role === 'seller' || user.permissions.seller) {
      setActiveTab('seller');
    } else {
      setActiveTab('shopping');
    }
    notify('Welcome to A2Z Bazar', `Signed in as ${user.name}.`, 'success');
  };

  const handleLogout = () => {
    void signOutFirebaseAuth();
    setAuthToken(null);
    setCurrentUser(null);
    setCart([]);
    setCartOpen(false);
    setActiveTab('shopping');
    notify('Logged Out', 'You have signed out of A2Z Bazar.', 'info');
  };

  const handleAddToCart = (product: Product, variantLabel: string, unitPrice: number) => {
    setCart((prev) => {
      const idx = prev.findIndex(
        (c) => c.productId === product.id && c.variantLabel === variantLabel
      );
      if (idx >= 0) {
        return prev.map((c, i) => (i === idx ? { ...c, qty: c.qty + 1 } : c));
      }
      return [
        ...prev,
        {
          productId: product.id,
          name: product.name,
          shopName: product.shopName,
          category: product.category,
          variantLabel,
          unitPrice,
          qty: 1,
          emoji: product.emoji,
        },
      ];
    });
    notify('Added to Cart', `${product.name} (${variantLabel}) added.`, 'success');
  };

  const handleUpdateCartQty = (productId: string, variantLabel: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((c) =>
          c.productId === productId && c.variantLabel === variantLabel
            ? { ...c, qty: c.qty + delta }
            : c
        )
        .filter((c) => c.qty > 0)
    );
  };

  const handlePlaceOrder = async (payload: {
    deliveryAddress: string;
    landmark: string;
    paymentMethod: OrderPaymentMethod;
    promoCode: string;
    upiUtr?: string;
    upiApp?: string;
    upiId?: string;
  }) => {
    try {
      const res = await apiRequest<{ order: OrderRecord }>('/api/orders', {
        method: 'POST',
        body: JSON.stringify({
          items: cart.map((c) => ({
            productId: c.productId,
            variantLabel: c.variantLabel,
            qty: c.qty,
          })),
          ...payload,
        }),
      });
      setCart([]);
      setCartOpen(false);
      await loadBootstrap();
      setActiveTab('orders');
      notify('Order Placed', `Delivery OTP: ${res.order.deliveryOtp}`, 'success');
    } catch (err) {
      notify('Order Error', err instanceof Error ? err.message : 'Unable to place order.', 'error');
    }
  };

  const handleBookRide = async (payload: {
    service: RideServiceType;
    zone: 'inside' | 'outside';
    distanceKm: number;
    pickup: string;
    drop: string;
    receiverName?: string;
    receiverPhone?: string;
    paymentMethod: OrderPaymentMethod;
    upiUtr?: string;
    upiApp?: string;
    upiId?: string;
  }) => {
    try {
      const res = await apiRequest<{ order: OrderRecord }>('/api/rides', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      await loadBootstrap();
      setActiveTab('orders');
      notify('Ride Booked', `OTP: ${res.order.deliveryOtp}`, 'success');
    } catch (err) {
      notify('Booking Error', err instanceof Error ? err.message : 'Unable to book ride.', 'error');
    }
  };

  const handleCancelOrder = async (orderId: string) => {
    try {
      await apiRequest(`/api/orders/${orderId}/cancel`, { method: 'PATCH' });
      await loadBootstrap();
      notify('Order Cancelled', `${orderId} has been cancelled.`, 'info');
    } catch (err) {
      notify('Cancel Error', err instanceof Error ? err.message : 'Cannot cancel order.', 'error');
    }
  };

  const handleRateOrder = async (orderId: string, rating: number, note: string) => {
    try {
      await apiRequest(`/api/orders/${orderId}/rate`, {
        method: 'POST',
        body: JSON.stringify({ rating, note }),
      });
      await loadBootstrap();
      notify('Thank You', 'Your feedback has been saved.', 'success');
    } catch (err) {
      notify('Rating Error', err instanceof Error ? err.message : 'Unable to submit rating.', 'error');
    }
  };

  const handleSaveUpiId = async (upiId: string, appName = 'Any UPI App') => {
    try {
      const res = await apiRequest<{
        connected: boolean;
        upiId: string;
        user: SessionUser;
        token?: string;
      }>('/api/upi/connect', {
        method: 'POST',
        body: JSON.stringify({ upiId, appName }),
      });
      if (res.token) setAuthToken(res.token);
      setCurrentUser(res.user);
    } catch (err) {
      notify('UPI Error', err instanceof Error ? err.message : 'Unable to save UPI ID.', 'error');
      throw err;
    }
  };

  const handleVerifyUpi = async (payload: UpiVerifiedInfo) => {
    try {
      if (!payload.utr) {
        await handleSaveUpiId(payload.upiId, payload.appName);
        notify(
          'UPI ID Connected',
          `${payload.upiId} (${payload.appName}) saved to your account.`,
          'success'
        );
        return;
      }

      const res = await apiRequest<{
        connected: boolean;
        upiId: string;
        payments: UpiPaymentRecord[];
      }>('/api/upi/verify', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setCurrentUser((prev) =>
        prev
          ? {
              ...prev,
              upiId: res.upiId,
              upiVerified: true,
              upiPayments: res.payments,
            }
          : prev
      );
      notify(
        'UPI Payment Confirmed',
        `₹${payload.amount} verified via ${payload.appName} (UTR ${payload.utr}).`,
        'success'
      );
    } catch (err) {
      notify('UPI Error', err instanceof Error ? err.message : 'Unable to save UPI.', 'error');
      throw err;
    }
  };

  const handleSubmitSupport = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiRequest<{ waUrl: string }>('/api/support', {
        method: 'POST',
        body: JSON.stringify({
          sender: currentUser ? `${currentUser.name} (${currentUser.role})` : 'Visitor',
          message: supportMessage,
        }),
      });
      setSupportResultUrl(res.waUrl);
      notify('Support Logged', 'Use the WhatsApp button below to open chat.', 'success');
    } catch (err) {
      notify('Support Error', err instanceof Error ? err.message : 'Unable to send support message.', 'error');
    }
  };

  if (loading || !bootstrap) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F8F9FA] dark:bg-[#0D0D0F] text-sm font-bold text-neutral-600 dark:text-neutral-300">
        Loading A2Z Bazar...
      </div>
    );
  }

  const cartCount = cart.reduce((sum, item) => sum + item.qty, 0);
  const isAdmin = Boolean(currentUser?.isSuperAdmin || currentUser?.role === 'admin');
  const isSeller = Boolean(isAdmin || currentUser?.role === 'seller' || currentUser?.permissions.seller);
  const isRider = Boolean(isAdmin || currentUser?.role === 'rider' || currentUser?.permissions.rider);

  return (
    <div className="min-h-screen flex flex-col bg-[#F8F9FA] dark:bg-[#0D0D0F] text-[#111111] dark:text-neutral-100">
      {/* Google Maps Demo Quota Banner (Case A) */}
      {gmpQuotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}

      {/* Toast Notifications */}
      <div
        aria-live="polite"
        className="fixed bottom-20 lg:bottom-5 right-4 z-50 flex flex-col gap-2 max-w-xs w-full pointer-events-none px-4 sm:px-0"
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            className="pointer-events-auto bg-[#111111] text-white p-3.5 rounded-2xl shadow-xl border border-neutral-800 flex items-start justify-between gap-3"
          >
            <div>
              <div className="text-xs font-extrabold text-[#FCEE00]">{t.title}</div>
              <div className="text-xs text-neutral-200 mt-0.5">{t.message}</div>
            </div>
            <button
              type="button"
              aria-label="Dismiss notification"
              onClick={() => setToasts((prev) => prev.filter((item) => item.id !== t.id))}
              className="text-neutral-400 hover:text-white text-xs font-bold"
            >
              ✕
            </button>
          </div>
        ))}
      </div>

      {!currentUser ? (
        <AuthView
          channelUrl={bootstrap.settings.channelUrl}
          onAuthenticated={handleAuthenticated}
          onOpenSupport={(prefill = '') => {
            setSupportMessage(prefill);
            setSupportResultUrl(null);
            setSupportOpen(true);
          }}
          onNotify={notify}
        />
      ) : (
        <div className="min-h-screen flex flex-col pb-28 lg:pb-0">
          {/* Clean 3-Zone Top Bar */}
          <header className="sticky top-0 z-30 bg-white dark:bg-[#161618] border-b border-neutral-200 dark:border-neutral-800">
            <div className="max-w-7xl mx-auto px-3 sm:px-6 h-16 flex items-center justify-between gap-2 sm:gap-6">
              {/* Brand Trigger -> Opens Profile Hub */}
              <button
                type="button"
                aria-label="Open A2Z Bazar Profile"
                onClick={() => setActiveTab('profile')}
                className="flex items-center gap-2.5 shrink-0 text-left group"
              >
                <BrandLogo className="w-9 h-9 shrink-0" />
                <div>
                  <span className="block text-base sm:text-lg font-extrabold tracking-tight text-[#111111] dark:text-white group-hover:underline leading-tight whitespace-nowrap">
                    A2Z Bazar
                  </span>
                  <span className="block text-[11px] font-semibold text-neutral-500 dark:text-[#FCEE00] leading-tight whitespace-nowrap">
                    Marketing &amp; Food
                  </span>
                </div>
              </button>

              <nav
                aria-label="Primary navigation"
                className="hidden lg:flex items-center gap-5 text-xs font-bold text-neutral-600 dark:text-neutral-300"
              >
                {isAdmin && (
                  <button
                    type="button"
                    onClick={async () => {
                      setActiveTab('admin');
                      await loadAdminDashboard();
                    }}
                    className={`whitespace-nowrap pb-1 border-b-2 transition ${
                      activeTab === 'admin'
                        ? 'border-[#111111] dark:border-[#FCEE00] text-[#111111] dark:text-[#FCEE00]'
                        : 'border-transparent hover:text-[#111111] dark:hover:text-white'
                    }`}
                  >
                    Admin Center
                  </button>
                )}
                {isSeller && !isAdmin && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('seller')}
                    className={`whitespace-nowrap pb-1 border-b-2 transition ${
                      activeTab === 'seller'
                        ? 'border-[#111111] dark:border-[#FCEE00] text-[#111111] dark:text-[#FCEE00]'
                        : 'border-transparent hover:text-[#111111] dark:hover:text-white'
                    }`}
                  >
                    Seller Panel
                  </button>
                )}
                {isRider && !isAdmin && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('rider')}
                    className={`whitespace-nowrap pb-1 border-b-2 transition ${
                      activeTab === 'rider'
                        ? 'border-[#111111] dark:border-[#FCEE00] text-[#111111] dark:text-[#FCEE00]'
                        : 'border-transparent hover:text-[#111111] dark:hover:text-white'
                    }`}
                  >
                    Rider Dashboard
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setActiveTab('shopping')}
                  className={`whitespace-nowrap pb-1 border-b-2 transition ${
                    activeTab === 'shopping'
                      ? 'border-[#111111] dark:border-[#FCEE00] text-[#111111] dark:text-[#FCEE00]'
                      : 'border-transparent hover:text-[#111111] dark:hover:text-white'
                  }`}
                >
                  Shop &amp; Food
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('rides')}
                  className={`whitespace-nowrap pb-1 border-b-2 transition ${
                    activeTab === 'rides'
                      ? 'border-[#111111] dark:border-[#FCEE00] text-[#111111] dark:text-[#FCEE00]'
                      : 'border-transparent hover:text-[#111111] dark:hover:text-white'
                  }`}
                >
                  Rides &amp; Parcel
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('orders')}
                  className={`whitespace-nowrap pb-1 border-b-2 transition tabular-nums ${
                    activeTab === 'orders'
                      ? 'border-[#111111] dark:border-[#FCEE00] text-[#111111] dark:text-[#FCEE00]'
                      : 'border-transparent hover:text-[#111111] dark:hover:text-white'
                  }`}
                >
                  Orders ({bootstrap.orders.length})
                </button>
                {isAdmin && isSeller && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('seller')}
                    className={`whitespace-nowrap pb-1 border-b-2 transition ${
                      activeTab === 'seller'
                        ? 'border-[#111111] dark:border-[#FCEE00] text-[#111111] dark:text-[#FCEE00]'
                        : 'border-transparent hover:text-[#111111] dark:hover:text-white'
                    }`}
                  >
                    Seller Panel
                  </button>
                )}
                {isAdmin && isRider && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('rider')}
                    className={`whitespace-nowrap pb-1 border-b-2 transition ${
                      activeTab === 'rider'
                        ? 'border-[#111111] dark:border-[#FCEE00] text-[#111111] dark:text-[#FCEE00]'
                        : 'border-transparent hover:text-[#111111] dark:hover:text-white'
                    }`}
                  >
                    Rider Dashboard
                  </button>
                )}
                <button
                  type="button"
                  data-testid="nav-profile-tab"
                  onClick={() => setActiveTab('profile')}
                  className={`whitespace-nowrap pb-1 border-b-2 transition inline-flex items-center gap-1.5 ${
                    activeTab === 'profile'
                      ? 'border-[#111111] dark:border-[#FCEE00] text-[#111111] dark:text-[#FCEE00]'
                      : 'border-transparent hover:text-[#111111] dark:hover:text-white'
                  }`}
                >
                  <User className="w-3.5 h-3.5" />
                  <span>Profile</span>
                </button>
              </nav>

              <div className="flex items-center gap-2.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setCartOpen(true)}
                  className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#111111] dark:bg-[#FCEE00] text-[#FCEE00] dark:text-[#111111] text-xs font-extrabold whitespace-nowrap"
                >
                  <ShoppingBag className="w-3.5 h-3.5" />
                  <span className="tabular-nums">Cart ({cartCount})</span>
                </button>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="min-h-[40px] px-3 py-2 rounded-xl text-xs font-bold text-neutral-600 dark:text-neutral-300 hover:text-rose-700 hover:bg-rose-50 dark:hover:bg-rose-950/50 whitespace-nowrap"
                >
                  Logout
                </button>
              </div>
            </div>
          </header>

          {/* Compact mobile/tablet role switcher row */}
          {(isSeller || isRider || isAdmin) && (
            <div className="lg:hidden bg-white dark:bg-[#161618] border-b border-neutral-200 dark:border-neutral-800 px-4 py-2 flex items-center gap-2 overflow-x-auto no-scrollbar">
              {isAdmin && (
                <button
                  type="button"
                  onClick={async () => {
                    setActiveTab('admin');
                    await loadAdminDashboard();
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap ${
                    activeTab === 'admin'
                      ? 'bg-[#FCEE00] text-[#111111]'
                      : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300'
                  }`}
                >
                  Admin Center
                </button>
              )}
              {isSeller && (
                <button
                  type="button"
                  onClick={() => setActiveTab('seller')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap ${
                    activeTab === 'seller'
                      ? 'bg-[#111111] text-[#FCEE00]'
                      : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300'
                  }`}
                >
                  Seller Panel
                </button>
              )}
              {isRider && (
                <button
                  type="button"
                  onClick={() => setActiveTab('rider')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap ${
                    activeTab === 'rider'
                      ? 'bg-[#111111] text-[#FCEE00]'
                      : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300'
                  }`}
                >
                  Rider Dashboard
                </button>
              )}
            </div>
          )}

          {activeTab === 'shopping' && (
            <ShoppingView
              settings={bootstrap.settings}
              products={bootstrap.products}
              cart={cart}
              searchQuery={searchQuery}
              onSearchChange={setSearchQuery}
              onAddToCart={handleAddToCart}
              onUpdateCartQty={handleUpdateCartQty}
              onSwitchToRides={() => setActiveTab('rides')}
              onOpenCart={() => setCartOpen(true)}
            />
          )}

          {activeTab === 'rides' && (
            <RidesView
              settings={bootstrap.settings}
              routePresets={bootstrap.routePresets}
              initialUpiId={currentUser.upiId}
              onSaveUpiId={handleSaveUpiId}
              onBookRide={handleBookRide}
              onNotify={notify}
            />
          )}

          {activeTab === 'orders' && (
            <OrdersView
              orders={bootstrap.orders}
              onCancelOrder={handleCancelOrder}
              onRateOrder={handleRateOrder}
            />
          )}

          {activeTab === 'seller' && isSeller && (
            <SellerView
              settings={bootstrap.settings}
              products={bootstrap.products}
              orders={bootstrap.orders}
              incomingRider={bootstrap.incomingRider}
              onToggleShopOpen={async (open) => {
                await apiRequest('/api/seller/shop-status', {
                  method: 'PATCH',
                  body: JSON.stringify({ shopOpen: open }),
                });
                await loadBootstrap();
                notify('Store Updated', open ? 'Store is now open.' : 'Store is now closed.', 'info');
              }}
              onAddProduct={async (payload) => {
                await apiRequest('/api/seller/products', {
                  method: 'POST',
                  body: JSON.stringify(payload),
                });
                await loadBootstrap();
                notify('Item Published', `${payload.name} added to catalog.`, 'success');
              }}
              onUpdateProduct={async (id, patch) => {
                await apiRequest(`/api/seller/products/${id}`, {
                  method: 'PATCH',
                  body: JSON.stringify(patch),
                });
                await loadBootstrap();
                notify('Catalog Updated', 'Product availability saved.', 'success');
              }}
              onDeleteProduct={async (id) => {
                await apiRequest(`/api/seller/products/${id}`, { method: 'DELETE' });
                await loadBootstrap();
                notify('Item Removed', 'Product deleted from catalog.', 'info');
              }}
              onUpdateOrderStatus={async (orderId, status: OrderStatus) => {
                await apiRequest(`/api/seller/orders/${orderId}/status`, {
                  method: 'PATCH',
                  body: JSON.stringify({ status }),
                });
                await loadBootstrap();
                notify('Order Updated', `${orderId} marked ${status}.`, 'success');
              }}
              onNotify={notify}
            />
          )}

          {activeTab === 'rider' && isRider && (
            <RiderView
              settings={bootstrap.settings}
              orders={bootstrap.orders}
              onToggleDuty={async (onDuty) => {
                await apiRequest('/api/rider/duty', {
                  method: 'PATCH',
                  body: JSON.stringify({ riderOnDuty: onDuty }),
                });
                await loadBootstrap();
                notify('Duty Updated', onDuty ? 'You are now online.' : 'You are offline.', 'info');
              }}
              onAdvanceStatus={async (orderId, status) => {
                await apiRequest(`/api/rider/orders/${orderId}/status`, {
                  method: 'PATCH',
                  body: JSON.stringify({ status }),
                });
                await loadBootstrap();
                notify('Status Updated', `${orderId} is now ${status}.`, 'success');
              }}
              onVerifyDeliveryOtp={async (orderId, otp) => {
                try {
                  await apiRequest(`/api/rider/orders/${orderId}/verify-otp`, {
                    method: 'POST',
                    body: JSON.stringify({ otp }),
                  });
                  await loadBootstrap();
                  notify('Delivered', `${orderId} verified with customer OTP.`, 'success');
                } catch (err) {
                  notify(
                    'OTP Mismatch',
                    err instanceof Error ? err.message : 'Check customer OTP.',
                    'error'
                  );
                }
              }}
            />
          )}

          {activeTab === 'upi' && (
            <UpiConnectView
              userName={currentUser.name}
              initialUpiId={currentUser.upiId}
              initialConnected={currentUser.upiVerified}
              initialPayments={currentUser.upiPayments}
              onVerifyUpi={handleVerifyUpi}
            />
          )}

          {activeTab === 'admin' && isAdmin && (
            <AdminView
              settings={bootstrap.settings}
              users={adminUsers}
              pendingRequests={adminPending}
              supportLogs={adminSupportLogs}
              promos={adminPromos}
              orders={bootstrap.orders}
              products={bootstrap.products}
              onDecision={async (reqId, decision) => {
                await apiRequest(`/api/admin/approvals/${reqId}`, {
                  method: 'POST',
                  body: JSON.stringify({ decision }),
                });
                await loadAdminDashboard();
                notify('Updated', `Partner request ${decision}d.`, 'success');
              }}
              onTogglePermission={async (userId, permission: keyof UserPermissions) => {
                await apiRequest(`/api/admin/users/${userId}/permissions`, {
                  method: 'PATCH',
                  body: JSON.stringify({ permission }),
                });
                await loadAdminDashboard();
              }}
              onRemoveUser={async (userId) => {
                await apiRequest(`/api/admin/users/${userId}`, { method: 'DELETE' });
                await loadAdminDashboard();
                notify('Member Removed', 'User access removed.', 'info');
              }}
              onSaveSettings={async (patch) => {
                await apiRequest('/api/admin/settings', {
                  method: 'PATCH',
                  body: JSON.stringify(patch),
                });
                await loadAdminDashboard();
                notify('Settings Saved', 'Birpara pricing and commissions updated.', 'success');
              }}
              onCreatePromo={async (payload) => {
                await apiRequest('/api/admin/promos', {
                  method: 'POST',
                  body: JSON.stringify(payload),
                });
                await loadAdminDashboard();
                await loadBootstrap();
                notify('Promo Saved', `Code ${payload.code} is active.`, 'success');
              }}
            />
          )}

          {activeTab === 'profile' && (
            <ProfileView
              currentUser={currentUser}
              settings={bootstrap.settings}
              theme={theme}
              onToggleTheme={setTheme}
              onUpdateUser={(updatedUser, newToken) => {
                setCurrentUser(updatedUser);
                if (newToken) setAuthToken(newToken);
              }}
              onOpenRoleDashboard={() => {
                if (isAdmin) setActiveTab('admin');
                else if (isSeller) setActiveTab('seller');
                else if (isRider) setActiveTab('rider');
                else setActiveTab('shopping');
              }}
              onOpenUpiPage={() => setActiveTab('upi')}
              onOpenTerms={() => setTermsViewerOpen(true)}
              onLogout={handleLogout}
              onNotify={notify}
            />
          )}

          <footer className="bg-white dark:bg-[#161618] border-t border-neutral-200 dark:border-neutral-800 mt-10">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 py-5 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-neutral-500 dark:text-neutral-400">
              <button
                type="button"
                onClick={() => setActiveTab('profile')}
                className="flex items-center gap-2 text-left hover:underline"
              >
                <BrandLogo className="w-7 h-7" />
                <span className="font-bold text-[#111111] dark:text-white">A2Z Bazar · Marketing &amp; Food</span>
                <span>· {currentUser.name} ({currentUser.role})</span>
              </button>
              <div className="flex items-center gap-4 font-semibold">
                <button
                  type="button"
                  onClick={() => {
                    setSupportMessage('Hello A2Z Bazar Support!');
                    setSupportResultUrl(null);
                    setSupportOpen(true);
                  }}
                  className="text-neutral-700 dark:text-neutral-300 hover:text-[#111111] dark:hover:text-white"
                >
                  WhatsApp Support
                </button>
                <a
                  href={bootstrap.settings.channelUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[#111111] dark:text-[#FCEE00] underline"
                >
                  Join WhatsApp Channel
                </a>
              </div>
            </div>
          </footer>

          {/* Mobile Bottom Taskbar Navigation */}
          <nav
            aria-label="Mobile navigation"
            className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white dark:bg-[#161618] border-t border-neutral-200 dark:border-neutral-800 pb-safe"
          >
            <div className="grid grid-cols-5 h-15 max-w-xl mx-auto">
              {isAdmin ? (
                <button
                  type="button"
                  onClick={async () => {
                    setActiveTab('admin');
                    await loadAdminDashboard();
                  }}
                  className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-bold ${
                    activeTab === 'admin'
                      ? 'text-[#111111] bg-[#FCEE00]/30 dark:text-[#FCEE00]'
                      : 'text-neutral-600 dark:text-neutral-300'
                  }`}
                >
                  <ShieldCheck className="w-4 h-4" />
                  <span>Admin</span>
                </button>
              ) : isSeller ? (
                <button
                  type="button"
                  onClick={() => setActiveTab('seller')}
                  className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-bold ${
                    activeTab === 'seller'
                      ? 'text-[#111111] bg-[#FCEE00]/30 dark:text-[#FCEE00]'
                      : 'text-neutral-600 dark:text-neutral-300'
                  }`}
                >
                  <Store className="w-4 h-4" />
                  <span>Seller</span>
                </button>
              ) : isRider ? (
                <button
                  type="button"
                  onClick={() => setActiveTab('rider')}
                  className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-bold ${
                    activeTab === 'rider'
                      ? 'text-[#111111] bg-[#FCEE00]/30 dark:text-[#FCEE00]'
                      : 'text-neutral-600 dark:text-neutral-300'
                  }`}
                >
                  <Bike className="w-4 h-4" />
                  <span>Rider</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setCartOpen(true)}
                  className="flex flex-col items-center justify-center gap-0.5 text-[11px] font-bold text-neutral-700 dark:text-neutral-200 tabular-nums"
                >
                  <ShoppingBag className="w-4 h-4" />
                  <span>Cart ({cartCount})</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setActiveTab('shopping')}
                className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-bold ${
                  activeTab === 'shopping'
                    ? 'text-[#111111] bg-[#FCEE00]/30 dark:text-[#FCEE00]'
                    : 'text-neutral-600 dark:text-neutral-300'
                }`}
              >
                <ShoppingBag className="w-4 h-4" />
                <span>Shop</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('rides')}
                className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-bold ${
                  activeTab === 'rides'
                    ? 'text-[#111111] bg-[#FCEE00]/30 dark:text-[#FCEE00]'
                    : 'text-neutral-600 dark:text-neutral-300'
                }`}
              >
                <Bike className="w-4 h-4" />
                <span>Rides</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('orders')}
                className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-bold ${
                  activeTab === 'orders'
                    ? 'text-[#111111] bg-[#FCEE00]/30 dark:text-[#FCEE00]'
                    : 'text-neutral-600 dark:text-neutral-300'
                }`}
              >
                <ClipboardList className="w-4 h-4" />
                <span>Orders</span>
              </button>

              <button
                type="button"
                data-testid="mobile-profile-tab"
                onClick={() => setActiveTab('profile')}
                className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-bold ${
                  activeTab === 'profile'
                    ? 'text-[#111111] bg-[#FCEE00]/30 dark:text-[#FCEE00]'
                    : 'text-neutral-600 dark:text-neutral-300'
                }`}
              >
                <User className="w-4 h-4" />
                <span>Profile</span>
              </button>
            </div>
          </nav>

          <CartDrawer
            open={cartOpen}
            onClose={() => setCartOpen(false)}
            items={cart}
            settings={bootstrap.settings}
            promos={bootstrap.promos}
            initialUpiId={currentUser.upiId}
            onSaveUpiId={handleSaveUpiId}
            onUpdateQty={handleUpdateCartQty}
            onPlaceOrder={handlePlaceOrder}
            onNotify={notify}
          />

          <TermsModal
            open={termsViewerOpen}
            role={currentUser.role}
            applicantName={currentUser.name}
            readOnly
            onAgree={() => setTermsViewerOpen(false)}
            onClose={() => setTermsViewerOpen(false)}
          />
        </div>
      )}

      {/* Support Modal */}
      {supportOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-white dark:bg-[#161618] rounded-3xl border border-neutral-200 dark:border-neutral-800 max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <BrandLogo className="w-9 h-9" />
                <div>
                  <h3 className="text-base font-extrabold text-[#111111] dark:text-white">
                    A2Z Bazar Support
                  </h3>
                  <p className="text-xs text-neutral-500 dark:text-neutral-400">
                    WhatsApp Assistance &amp; Channel
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close support modal"
                onClick={() => setSupportOpen(false)}
                className="min-w-[36px] min-h-[36px] rounded-xl hover:bg-neutral-100 dark:hover:bg-neutral-800 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitSupport} className="space-y-3">
              <div>
                <label htmlFor="support-msg" className="block text-xs font-bold text-neutral-700 dark:text-neutral-300 mb-1">
                  Your Message
                </label>
                <textarea
                  id="support-msg"
                  rows={3}
                  required
                  value={supportMessage}
                  onChange={(e) => setSupportMessage(e.target.value)}
                  placeholder="Write your query for A2Z Bazar support..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
                />
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="submit"
                  className="flex-1 min-h-[42px] px-4 py-2 rounded-xl bg-[#111111] text-[#FCEE00] text-xs font-extrabold"
                >
                  Save Support Message
                </button>
                <a
                  href={supportResultUrl || bootstrap.settings.channelUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[42px] inline-flex items-center justify-center px-4 py-2 rounded-xl bg-emerald-700 text-white text-xs font-bold"
                >
                  {supportResultUrl ? 'Open WhatsApp' : 'Join Channel'}
                </a>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
