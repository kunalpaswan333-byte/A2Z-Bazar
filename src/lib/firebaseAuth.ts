import { getApp, getApps, initializeApp } from 'firebase/app';
import { getAnalytics, isSupported, type Analytics } from 'firebase/analytics';
import {
  createUserWithEmailAndPassword,
  getAuth,
  GoogleAuthProvider,
  reload,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
} from 'firebase/auth';
import { firebaseConfig } from './firebaseConfig';

const firebaseApp = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
export const firebaseAuth = getAuth(firebaseApp);

export let firebaseAnalytics: Analytics | null = null;
if (typeof window !== 'undefined') {
  void isSupported()
    .then((supported) => {
      if (supported) {
        firebaseAnalytics = getAnalytics(firebaseApp);
      }
    })
    .catch(() => {});
}

export function formatFirebaseAuthError(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';

  switch (code) {
    case 'auth/operation-not-allowed':
      return 'Email/Password sign-in is not enabled yet in Firebase Console (Authentication → Sign-in method → Email/Password).';
    case 'auth/email-already-in-use':
      return 'This email is already registered. Switch to Log In to enter A2Z Bazar.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Incorrect email or password.';
    case 'auth/weak-password':
      return 'Password must be at least 6 characters long.';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please wait a moment before trying again.';
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return 'Google sign-in popup was closed before completing.';
    case 'auth/popup-blocked':
      return 'Popup blocked by browser. Please allow popups for this site and try Continue with Google again.';
    case 'auth/unauthorized-domain':
      return 'Add this preview domain under Firebase Console → Authentication → Settings → Authorized domains to use Google Sign-In.';
    default:
      return err instanceof Error ? err.message : 'Firebase authentication failed.';
  }
}

export async function signInWithGooglePopup(): Promise<{
  idToken: string;
  uid: string;
  email: string;
  displayName: string;
  emailVerified: boolean;
}> {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const cred = await signInWithPopup(firebaseAuth, provider);
  const idToken = await cred.user.getIdToken(true);
  return {
    idToken,
    uid: cred.user.uid,
    email: (cred.user.email || '').trim().toLowerCase(),
    displayName: (cred.user.displayName || '').trim(),
    emailVerified: Boolean(cred.user.emailVerified),
  };
}

export async function signUpWithImmediateLogin(params: {
  email: string;
  password: string;
  displayName?: string;
}): Promise<{
  idToken: string;
  uid: string;
  email: string;
  emailVerified: boolean;
  verificationEmailSent: boolean;
}> {
  const cleanEmail = params.email.trim().toLowerCase();
  const cred = await createUserWithEmailAndPassword(
    firebaseAuth,
    cleanEmail,
    params.password
  );
  if (params.displayName?.trim()) {
    await updateProfile(cred.user, { displayName: params.displayName.trim() }).catch(() => {});
  }
  let verificationEmailSent = false;
  void sendEmailVerification(cred.user)
    .then(() => {
      verificationEmailSent = true;
    })
    .catch(() => {});
  const idToken = await cred.user.getIdToken(true);
  return {
    idToken,
    uid: cred.user.uid,
    email: (cred.user.email || cleanEmail).trim().toLowerCase(),
    emailVerified: Boolean(cred.user.emailVerified),
    verificationEmailSent: verificationEmailSent || true,
  };
}

export async function signInWithEmailDirect(params: {
  email: string;
  password: string;
}): Promise<{
  verified: boolean;
  idToken: string;
  uid: string;
  email: string;
}> {
  const cleanEmail = params.email.trim().toLowerCase();
  const cred = await signInWithEmailAndPassword(
    firebaseAuth,
    cleanEmail,
    params.password
  );
  await reload(cred.user).catch(() => {});
  const idToken = await cred.user.getIdToken(true);
  return {
    verified: Boolean(cred.user.emailVerified),
    idToken,
    uid: cred.user.uid,
    email: (cred.user.email || cleanEmail).trim().toLowerCase(),
  };
}

export async function resendCurrentUserVerification(): Promise<{
  sent: boolean;
  alreadyVerified: boolean;
  email?: string;
}> {
  const user = firebaseAuth.currentUser;
  if (!user) {
    throw new Error('Please sign in with your email & password to resend the verification email.');
  }
  await reload(user).catch(() => {});
  if (user.emailVerified) {
    return {
      sent: false,
      alreadyVerified: true,
      email: user.email || undefined,
    };
  }
  await sendEmailVerification(user);
  return {
    sent: true,
    alreadyVerified: false,
    email: user.email || undefined,
  };
}

export async function refreshCurrentUserVerification(): Promise<{
  emailVerified: boolean;
  idToken: string;
} | null> {
  const user = firebaseAuth.currentUser;
  if (!user) return null;
  await reload(user).catch(() => {});
  const idToken = await user.getIdToken(true);
  return {
    emailVerified: Boolean(user.emailVerified),
    idToken,
  };
}

export async function sendFirebasePasswordReset(email: string): Promise<void> {
  await sendPasswordResetEmail(firebaseAuth, email.trim().toLowerCase());
}

export async function signOutFirebaseAuth(): Promise<void> {
  await signOut(firebaseAuth).catch(() => {});
}
