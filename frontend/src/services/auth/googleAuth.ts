export const GOOGLE_CLIENT_ID =
  (import.meta as any).env?.VITE_GOOGLE_CLIENT_ID ||
  '315148873294-mjpkraaous0lf9c8cj184grgjgtor5d9.apps.googleusercontent.com';

export interface GoogleUserProfile {
  sub: string;
  name: string;
  given_name?: string;
  family_name?: string;
  picture?: string;
  email: string;
  email_verified: boolean;
  /** Sent to our server, which asks Google who it belongs to. */
  accessToken: string;
}

/**
 * Dynamically ensures the Google GSI client library is loaded in the DOM.
 */
export const loadGoogleGsiScript = (): Promise<void> => {
  return new Promise((resolve, reject) => {
    if (typeof window !== 'undefined' && (window as any).google?.accounts?.oauth2) {
      resolve();
      return;
    }
    const existing = document.querySelector('script[src*="accounts.google.com/gsi/client"]');
    if (existing) {
      existing.addEventListener('load', () => resolve());
      existing.addEventListener('error', (e) => reject(e));
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Failed to load Google Identity Services library.'));
    document.head.appendChild(script);
  });
};

/**
 * Initiates the Google OAuth popup flow using Google Identity Services token client.
 */
export const triggerGoogleLogin = (): Promise<GoogleUserProfile> => {
  return new Promise((resolve, reject) => {
    loadGoogleGsiScript()
      .then(() => {
        try {
          const client = (window as any).google.accounts.oauth2.initTokenClient({
            client_id: GOOGLE_CLIENT_ID,
            scope: 'email profile openid',
            callback: async (tokenResponse: any) => {
              if (tokenResponse.error) {
                reject(new Error(tokenResponse.error_description || tokenResponse.error));
                return;
              }
              if (!tokenResponse.access_token) {
                reject(new Error('No access token received from Google.'));
                return;
              }

              try {
                const res = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
                  headers: {
                    Authorization: `Bearer ${tokenResponse.access_token}`,
                  },
                });
                if (!res.ok) {
                  throw new Error(`Failed to fetch Google user profile: ${res.statusText}`);
                }
                const profile = await res.json();
                resolve({ ...profile, accessToken: tokenResponse.access_token });
              } catch (fetchErr: any) {
                reject(fetchErr);
              }
            },
          });

          client.requestAccessToken({ prompt: 'select_account' });
        } catch (err: any) {
          reject(err);
        }
      })
      .catch((err) => {
        reject(err);
      });
  });
};
