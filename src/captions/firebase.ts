import { initializeApp, getApps } from 'firebase/app';
import { getFirestore } from 'firebase/firestore';

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID
};

export const isCaptionRelayConfigured = Boolean(
  firebaseConfig.apiKey && firebaseConfig.projectId && firebaseConfig.appId
);

const app = isCaptionRelayConfigured
  ? getApps()[0] ?? initializeApp(firebaseConfig)
  : null;

export const captionDb = app ? getFirestore(app) : null;

export const captionClientUrl = (import.meta.env.VITE_CLIENT_URL || 'https://mygpt-captions.web.app').replace(
  /\/$/,
  ''
);
