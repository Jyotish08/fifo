import { useEffect, useRef, useState } from 'react';
import { LogOut, X } from 'lucide-react';
import { useAppStore, type GoogleUser } from '../store/useAppStore';
import { Button } from './primitives';

declare global {
  interface Window {
    google?: {
      accounts: {
        id: {
          initialize: (config: {
            client_id: string;
            callback: (response: { credential: string }) => void;
          }) => void;
          renderButton: (
            parent: HTMLElement,
            options: {
              theme?: 'outline' | 'filled_blue' | 'filled_black';
              size?: 'large' | 'medium' | 'small';
              shape?: 'rectangular' | 'pill' | 'circle' | 'square';
              text?: 'signin_with' | 'signup_with' | 'continue_with' | 'signin';
            },
          ) => void;
          disableAutoSelect: () => void;
        };
      };
    };
  }
}

function decodeJwtPayload(token: string): GoogleUser | null {
  try {
    const part = token.split('.')[1];
    if (!part) return null;
    const base64 = part.replace(/-/g, '+').replace(/_/g, '/');
    const json = decodeURIComponent(
      atob(base64)
        .split('')
        .map((c) => `%${c.charCodeAt(0).toString(16).padStart(2, '0')}`)
        .join(''),
    );
    const payload = JSON.parse(json) as Partial<GoogleUser>;
    if (!payload.sub || !payload.email) return null;
    return {
      sub: payload.sub,
      name: payload.name ?? payload.email.split('@')[0],
      email: payload.email,
      picture: payload.picture,
    };
  } catch {
    return null;
  }
}

export function GoogleSignInButton() {
  const user = useAppStore((s) => s.user);
  const setUser = useAppStore((s) => s.setUser);
  const signOut = useAppStore((s) => s.signOut);
  const btnRef = useRef<HTMLDivElement>(null);
  const [setupOpen, setSetupOpen] = useState(false);
  const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined;

  useEffect(() => {
    if (user || !clientId || !btnRef.current) return;

    const init = () => {
      if (!window.google?.accounts?.id || !btnRef.current) return false;
      window.google.accounts.id.initialize({
        client_id: clientId,
        callback: ({ credential }) => {
          const decoded = decodeJwtPayload(credential);
          if (decoded) setUser(decoded);
        },
      });
      btnRef.current.innerHTML = '';
      window.google.accounts.id.renderButton(btnRef.current, {
        theme: 'filled_black',
        size: 'small',
        shape: 'rectangular',
        text: 'signin',
      });
      return true;
    };

    if (init()) return;
    const timer = window.setInterval(() => {
      if (init()) window.clearInterval(timer);
    }, 200);
    return () => window.clearInterval(timer);
  }, [clientId, user, setUser]);

  if (user) {
    return (
      <div className="flex items-center gap-2">
        {user.picture ? (
          <img
            src={user.picture}
            alt={user.name}
            className="h-7 w-7 rounded-full border border-[#303036] object-cover"
            referrerPolicy="no-referrer"
          />
        ) : (
          <span className="flex h-7 w-7 items-center justify-center rounded-full border border-[#303036] bg-[#18181b] text-[11px] font-medium text-zinc-200">
            {user.name[0]?.toUpperCase()}
          </span>
        )}
        <span className="hidden max-w-[120px] truncate text-xs text-zinc-300 sm:inline">{user.name}</span>
        <button
          onClick={() => {
            window.google?.accounts?.id?.disableAutoSelect();
            signOut();
          }}
          className="rounded-md p-1.5 text-zinc-500 transition hover:bg-[#18181b] hover:text-zinc-200"
          aria-label="Sign out"
          title="Sign out"
        >
          <LogOut size={13} />
        </button>
      </div>
    );
  }

  if (!clientId) {
    return (
      <>
        <Button size="sm" onClick={() => setSetupOpen(true)}>
          Sign in
        </Button>
        {setupOpen && (
          <div
            className="modal-backdrop fixed inset-0 z-[100] flex items-center justify-center p-4"
            onMouseDown={(e) => e.target === e.currentTarget && setSetupOpen(false)}
          >
            <div className="modal-elevation w-full max-w-[440px] rounded-lg border border-[#323238] bg-[#17171a] p-5" role="dialog" aria-modal="true" aria-label="Configure Google Sign-In">
              <div className="flex items-start justify-between gap-3">
                <h2 className="text-sm font-semibold text-zinc-100">Configure Google Sign-In</h2>
                <button onClick={() => setSetupOpen(false)} className="rounded p-1 text-zinc-500 hover:bg-[#242428] hover:text-zinc-100" aria-label="Close">
                  <X size={15} />
                </button>
              </div>
              <p className="mt-2 text-xs leading-5 text-zinc-400">
                Add your free Google OAuth 2.0 Web Client ID to <code className="rounded bg-[#222226] px-1 py-0.5 text-zinc-200">.env</code> (no billing account or Firebase needed):
              </p>
              <pre className="mt-3 overflow-x-auto rounded-md border border-[#2a2a2e] bg-[#0e0e10] p-3 font-mono text-[11px] text-zinc-300">
                VITE_GOOGLE_CLIENT_ID=your-id.apps.googleusercontent.com
              </pre>
              <div className="mt-4 flex justify-end">
                <Button size="sm" variant="primary" onClick={() => setSetupOpen(false)}>Got it</Button>
              </div>
            </div>
          </div>
        )}
      </>
    );
  }

  return <div ref={btnRef} className="flex h-8 items-center" />;
}
