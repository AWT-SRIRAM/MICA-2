export interface GoogleUserProfile {
  uid: string;
  name: string;
  email: string;
  photoURL: string;
  signedInAt: number;
}

const STORAGE_KEY = 'mica:google-user';
const GIS_SCRIPT_SRC = 'https://accounts.google.com/gsi/client';

interface GisTokenResponse {
  access_token?: string;
  error?: string;
  error_description?: string;
}

interface GoogleAccountsOAuth2 {
  initTokenClient: (config: {
    client_id: string;
    scope: string;
    callback: (response: GisTokenResponse) => void;
    error_callback?: (err: { type?: string; message?: string }) => void;
  }) => {
    requestAccessToken: (overrideConfig?: { prompt?: string }) => void;
  };
  revoke?: (token: string, done?: () => void) => void;
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        id?: {
          disableAutoSelect: () => void;
        };
        oauth2?: GoogleAccountsOAuth2;
      };
    };
  }
}

export function getGoogleClientId(): string {
  const raw = (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined) || '';
  return raw.trim();
}

export function isGoogleAuthConfigured(): boolean {
  const id = getGoogleClientId();
  return id.length > 0 && !id.startsWith('your-web-oauth-client-id');
}

export function getStoredGoogleUser(): GoogleUserProfile | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<GoogleUserProfile>;
    if (!parsed.uid || !parsed.email) return null;
    return {
      uid: String(parsed.uid),
      name: String(parsed.name || parsed.email.split('@')[0]),
      email: String(parsed.email),
      photoURL: String(parsed.photoURL || ''),
      signedInAt: Number(parsed.signedInAt) || Date.now(),
    };
  } catch {
    return null;
  }
}

export function saveGoogleUser(profile: GoogleUserProfile | null): void {
  try {
    if (!profile) {
      localStorage.removeItem(STORAGE_KEY);
    } else {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
    }
  } catch {
    // ignore storage failures
  }
}

/** Clears only Google auth session tokens; leaves playback settings untouched. */
export function signOutGoogle(): void {
  saveGoogleUser(null);
  try {
    window.google?.accounts?.id?.disableAutoSelect();
  } catch {
    // ignore if GIS not loaded
  }
}

/** Maps a Google email to a valid UserSyncStore username (^[a-zA-Z0-9._-]{3,32}$). */
export function deriveSyncUsernameFromEmail(email: string): string {
  const local = (email || '').split('@')[0] || '';
  const cleaned = local.replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 32);
  return cleaned.length >= 3 ? cleaned : `mica_${cleaned}`.padEnd(6, '0').slice(0, 32);
}

let gisLoadPromise: Promise<GoogleAccountsOAuth2> | null = null;

function loadGoogleOAuth2(): Promise<GoogleAccountsOAuth2> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Google Sign-In requires a browser environment.'));
  }
  if (window.google?.accounts?.oauth2) {
    return Promise.resolve(window.google.accounts.oauth2);
  }
  if (gisLoadPromise) return gisLoadPromise;

  gisLoadPromise = new Promise<GoogleAccountsOAuth2>((resolve, reject) => {
    const onReady = () => {
      const oauth2 = window.google?.accounts?.oauth2;
      if (oauth2) resolve(oauth2);
      else reject(new Error('Google Identity Services loaded without oauth2.'));
    };
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${GIS_SCRIPT_SRC}"]`);
    if (existing) {
      if (window.google?.accounts?.oauth2) {
        resolve(window.google.accounts.oauth2);
        return;
      }
      existing.addEventListener('load', onReady, { once: true });
      existing.addEventListener(
        'error',
        () => {
          gisLoadPromise = null;
          reject(new Error('Failed to load Google Sign-In script.'));
        },
        { once: true }
      );
      return;
    }
    const script = document.createElement('script');
    script.src = GIS_SCRIPT_SRC;
    script.async = true;
    script.defer = true;
    script.addEventListener('load', onReady, { once: true });
    script.addEventListener(
      'error',
      () => {
        gisLoadPromise = null;
        reject(new Error('Failed to load Google Sign-In script.'));
      },
      { once: true }
    );
    document.head.appendChild(script);
  });

  return gisLoadPromise;
}

/**
 * Triggers official Google Identity Services OAuth2 popup flow using a custom
 * MICA-themed button (no white rectangular GSI iframe border on dark themes).
 */
export async function signInWithGooglePopup(): Promise<GoogleUserProfile> {
  const clientId = getGoogleClientId();
  if (!isGoogleAuthConfigured()) {
    throw new Error('Set VITE_GOOGLE_CLIENT_ID in .env to enable Google Sign-In.');
  }
  const oauth2 = await loadGoogleOAuth2();
  return new Promise<GoogleUserProfile>((resolve, reject) => {
    const client = oauth2.initTokenClient({
      client_id: clientId,
      scope: 'openid email profile',
      callback: (response) => {
        if (response.error || !response.access_token) {
          reject(new Error(response.error_description || response.error || 'Google Sign-In canceled.'));
          return;
        }
        void fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
          headers: { Authorization: `Bearer ${response.access_token}` },
        })
          .then((r) => {
            if (!r.ok) throw new Error('Unable to load Google account profile.');
            return r.json();
          })
          .then((info: { sub?: string; name?: string; email?: string; picture?: string }) => {
            if (!info.sub || !info.email) {
              throw new Error('Google profile missing email or ID.');
            }
            const profile: GoogleUserProfile = {
              uid: String(info.sub),
              name: String(info.name || info.email.split('@')[0]),
              email: String(info.email),
              photoURL: String(info.picture || ''),
              signedInAt: Date.now(),
            };
            saveGoogleUser(profile);
            resolve(profile);
          })
          .catch((err) => reject(err instanceof Error ? err : new Error('Profile fetch failed.')));
      },
      error_callback: (err) => {
        reject(new Error(err.message || (err.type === 'popup_closed' ? 'Sign-in popup closed.' : 'Google Sign-In failed.')));
      },
    });
    client.requestAccessToken({ prompt: 'select_account' });
  });
}
