import { initializeApp, getApps, getApp } from 'firebase/app';
import { 
  getAuth, 
  GoogleAuthProvider, 
  signInWithPopup, 
  signInWithCredential,
  getRedirectResult,
  signOut as firebaseSignOut, 
  onAuthStateChanged,
  User 
} from 'firebase/auth';
import { 
  getFirestore, 
  collection, 
  doc, 
  setDoc, 
  updateDoc,
  arrayUnion,
  arrayRemove,
  getDocs, 
  getDoc, 
  getDocFromServer,
  deleteDoc, 
  query, 
  where, 
  orderBy, 
  limit,
  onSnapshot 
} from 'firebase/firestore';

import firebaseConfigJson from '../firebase-applet-config.json';

// Support both firebase-applet-config.json and import.meta.env for deployment platforms
const env = (import.meta as any).env || {};
const firebaseConfig = {
  apiKey: env.VITE_FIREBASE_API_KEY || firebaseConfigJson.apiKey,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN || firebaseConfigJson.authDomain,
  projectId: env.VITE_FIREBASE_PROJECT_ID || firebaseConfigJson.projectId,
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET || firebaseConfigJson.storageBucket,
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID || firebaseConfigJson.messagingSenderId,
  appId: env.VITE_FIREBASE_APP_ID || firebaseConfigJson.appId,
  firestoreDatabaseId: env.VITE_FIREBASE_DATABASE_ID || firebaseConfigJson.firestoreDatabaseId,
};

const app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApp();

export const firebaseProjectId = firebaseConfig.projectId;
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

// Proactively initialize Firebase Auth's popup iframe & origin validation after auth state settles
// so desktop Chrome / embedded preview iframes do not lose click activation waiting on network loads.
if (typeof window !== 'undefined' && typeof auth.authStateReady === 'function') {
  auth.authStateReady()
    .then(() => {
      const resolver = (auth as unknown as {
        _popupRedirectResolver?: {
          _initialize?: (a: typeof auth) => Promise<unknown>;
          _originValidation?: (a: typeof auth) => Promise<unknown>;
        };
      })._popupRedirectResolver;
      if (resolver) {
        Promise.resolve(resolver._initialize?.(auth)).catch(() => {});
        Promise.resolve(resolver._originValidation?.(auth)).catch(() => {});
      }
    })
    .catch(() => {});
}

// Custom database ID support from config
export const db = getFirestore(
  app, 
  firebaseConfig.firestoreDatabaseId || undefined
);

// Validate connection to Firestore on startup
async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
testConnection();

// Always use signInWithPopup (signInWithRedirect causes 403 inside iframes / unallowlisted redirect URIs)
export const signInWithGoogle = async () => {
  const result = await signInWithPopup(auth, googleProvider);
  return result.user;
};

export const signInWithGoogleResult = async () => {
  return signInWithPopup(auth, googleProvider);
};

export const signInWithGoogleTokens = async (idToken?: string, accessToken?: string) => {
  if (!idToken && !accessToken) {
    throw new Error('Missing Google OAuth credentials');
  }
  try {
    const credential = GoogleAuthProvider.credential(idToken || undefined, accessToken || undefined);
    const result = await signInWithCredential(auth, credential);
    return result.user;
  } catch (err) {
    // Fallback to accessToken alone if idToken fails validation (e.g., nonce mismatch)
    if (accessToken && idToken) {
      const fallbackCred = GoogleAuthProvider.credential(undefined, accessToken);
      const result = await signInWithCredential(auth, fallbackCred);
      return result.user;
    }
    throw err;
  }
};

export { GoogleAuthProvider };

export const checkRedirectResult = async () => {
  try {
    const result = await getRedirectResult(auth);
    if (result) {
      return result.user;
    }
  } catch (error) {
    console.error("Redirect sign in error:", error);
  }
  return null;
};

export const logoutUser = async () => {
  try {
    await firebaseSignOut(auth);
  } catch (error) {
    console.error("Sign out error:", error);
    throw error;
  }
};

export { 
  onAuthStateChanged,
  collection, 
  doc, 
  setDoc, 
  updateDoc,
  arrayUnion,
  arrayRemove,
  getDocs, 
  getDoc, 
  deleteDoc, 
  query, 
  where, 
  orderBy, 
  limit,
  onSnapshot 
};
export type { User };
