export interface GoogleUserProfile {
  uid: string;
  name: string;
  email: string;
  photoURL: string;
  signedInAt: number;
}

const STORAGE_KEY = 'mica:google-user';
const GIS_SCRIPT_SRC = 'https://accounts.google.com/gsi/client';

interface GisCredentialResponse {
  credential?: string;
}

interface GoogleAccountsId {
  initialize: (config: {
    client_id: string;
    callback: (response: GisCredentialResponse) => void;
    auto_select?: boolean;
    cancel_on_tap_outside?: boolean;
    use_fedcm_for_prompt?: boolean;
  }) => void;
  renderButton: (
    parent: HTMLElement,
    options: {
      theme?: 'outline' | 'filled_blue' | 'filled_black';
      size?: 'large' | 'medium' | 'small';
      shape?: 'pill' | 'rectangular';
      text?: 'signin_with' | 'continue_with' | 'signin';
      width?: number;
    }
  ) => void;
  prompt: () => void;
  disableAutoSelect: () => void;
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        id?: GoogleAccountsId;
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

function decodeJwtPayload(token: string): Record<string, unknown> | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const json = atob(padded);
    return JSON.parse(json) as Record<string, unknown>;
  } catch {
    return null;
  }
}

let gisLoadPromise: Promise<GoogleAccountsId> | null = null;

export function loadGoogleIdentityServices(): Promise<GoogleAccountsId> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Google Sign-In requires a browser environment.'));
  }
  if (window.google?.accounts?.id) {
    return Promise.resolve(window.google.accounts.id);
  }
  if (gisLoadPromise) return gisLoadPromise;

  gisLoadPromise = new Promise<GoogleAccountsId>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${GIS_SCRIPT_SRC}"]`);
    const onReady = () => {
      const id = window.google?.accounts?.id;
      if (id) resolve(id);
      else reject(new Error('Google Identity Services loaded without accounts.id.'));
    };
    if (existing) {
      existing.addEventListener('load', onReady, { once: true });
      existing.addEventListener('error', () => reject(new Error('Failed to load Google Sign-In script.')), { once: true });
      return;
    }
    const script = document.createElement('script');
    script.src = GIS_SCRIPT_SRC;
    script.async = true;
    script.defer = true;
    script.addEventListener('load', onReady, { once: true });
    script.addEventListener('error', () => {
      gisLoadPromise = null;
      reject(new Error('Failed to load Google Sign-In script.'));
    }, { once: true });
    document.head.appendChild(script);
  });

  return gisLoadPromise;
}

export async function mountGoogleSignInButton(
  container: HTMLElement,
  onSuccess: (profile: GoogleUserProfile) => void,
  onError?: (message: string) => void
): Promise<void> {
  const clientId = getGoogleClientId();
  if (!isGoogleAuthConfigured()) {
    onError?.('Set VITE_GOOGLE_CLIENT_ID in .env to enable Google Sign-In.');
    return;
  }
  try {
    const gis = await loadGoogleIdentityServices();
    gis.initialize({
      client_id: clientId,
      auto_select: false,
      cancel_on_tap_outside: true,
      use_fedcm_for_prompt: true,
      callback: (response) => {
        if (!response.credential) {
          onError?.('Google Sign-In did not return a credential.');
          return;
        }
        const payload = decodeJwtPayload(response.credential);
        if (!payload?.sub || !payload?.email) {
          onError?.('Unable to decode Google account profile.');
          return;
        }
        const profile: GoogleUserProfile = {
          uid: String(payload.sub),
          name: String(payload.name || String(payload.email).split('@')[0]),
          email: String(payload.email),
          photoURL: String(payload.picture || ''),
          signedInAt: Date.now(),
        };
        saveGoogleUser(profile);
        onSuccess(profile);
      },
    });
    container.innerHTML = '';
    gis.renderButton(container, {
      theme: 'filled_black',
      size: 'large',
      shape: 'pill',
      text: 'continue_with',
      width: 260,
    });
  } catch (err) {
    onError?.(err instanceof Error ? err.message : 'Google Sign-In unavailable.');
  }
}
