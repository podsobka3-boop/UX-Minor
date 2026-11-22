// Вход через Google (Google Identity Services, без своего сервера).
// Работает, только если в .env.local указан VITE_GOOGLE_CLIENT_ID — см. README.
// Ограничение прототипа: подпись токена Google не проверяется (проверять её должен сервер),
// из токена берутся только идентификатор, имя и почта.

const CLIENT_ID = (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined)?.trim();
export const googleEnabled = Boolean(CLIENT_ID);

export interface GoogleProfile {
  sub: string; // постоянный идентификатор аккаунта Google
  name: string;
  email?: string;
}

interface GsiApi {
  initialize: (o: { client_id: string; callback: (r: { credential: string }) => void; ux_mode?: string }) => void;
  renderButton: (el: HTMLElement, o: Record<string, unknown>) => void;
  disableAutoSelect: () => void;
}
declare global {
  interface Window {
    google?: { accounts: { id: GsiApi } };
  }
}

let loading: Promise<GsiApi> | null = null;

function loadGsi(): Promise<GsiApi> {
  if (window.google?.accounts?.id) return Promise.resolve(window.google.accounts.id);
  if (!loading) {
    loading = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client';
      s.async = true;
      s.onload = () => (window.google ? resolve(window.google.accounts.id) : reject(new Error('GSI не загрузился')));
      s.onerror = () => {
        loading = null;
        reject(new Error('Не удалось загрузить скрипт Google'));
      };
      document.head.appendChild(s);
    });
  }
  return loading;
}

// Полезная нагрузка JWT: base64url → UTF-8 JSON.
function decodeJwt(token: string): Record<string, unknown> {
  const part = token.split('.')[1] ?? '';
  const b64 = part.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(part.length / 4) * 4, '=');
  const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(bytes));
}

export async function renderGoogleButton(el: HTMLElement, width: number, onProfile: (p: GoogleProfile) => void) {
  if (!CLIENT_ID) throw new Error('VITE_GOOGLE_CLIENT_ID не задан');
  const gsi = await loadGsi();
  gsi.initialize({
    client_id: CLIENT_ID,
    callback: ({ credential }) => {
      const p = decodeJwt(credential);
      onProfile({
        sub: String(p.sub),
        name: String(p.given_name || p.name || p.email || 'Google'),
        email: typeof p.email === 'string' ? p.email : undefined,
      });
    },
  });
  el.innerHTML = '';
  gsi.renderButton(el, { theme: 'filled_black', size: 'large', shape: 'rectangular', text: 'signin_with', width, locale: 'ru' });
}

export function googleSignOut() {
  window.google?.accounts?.id?.disableAutoSelect();
}
