import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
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
  const [gsiReady, setGsiReady] = useState(false);
  const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined;

  useEffect(() => {
    const container = btnRef.current;
    if (user || !clientId || !container) {
      if (container) container.innerHTML = '';
      return;
    }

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
        size: 'medium',
        shape: 'rectangular',
        text: 'signin',
      });
      return true;
    };

    if (init()) {
      return () => {
        if (container) container.innerHTML = '';
      };
    }
    const timer = window.setInterval(() => {
      if (init()) window.clearInterval(timer);
    }, 200);
    return () => {
      window.clearInterval(timer);
      if (container) container.innerHTML = '';
    };
  }, [clientId, user, setUser]);

  if (user) {
    const handle = user.name.split(/\s+/)[0] || user.name;
    return (
      <div
        key="fifo-user-signed-in"
        className="flex h-8 shrink-0 items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--surface-2)] pl-1 pr-1"
      >
        <Link
          to="/u/user_0x"
          className="flex items-center gap-2 rounded-[4px] px-1.5 py-0.5 transition hover:bg-[var(--surface-3)]"
          title={user.email}
        >
          {user.picture ? (
            <img
              src={user.picture}
              alt={user.name}
              className="h-5 w-5 rounded-full border border-[var(--border-strong)] object-cover"
              referrerPolicy="no-referrer"
            />
          ) : (
            <span className="flex h-5 w-5 items-center justify-center rounded-full border border-[var(--border-strong)] bg-[var(--surface-3)] text-[10px] font-semibold text-[var(--text)]">
              {user.name[0]?.toUpperCase()}
            </span>
          )}
          <span className="hidden max-w-[128px] truncate text-[12px] font-medium text-[var(--text-prose)] sm:inline">
            {handle}
          </span>
        </Link>
        <span className="h-3.5 w-px bg-[var(--border)]" />
        <button
          onClick={() => {
            window.google?.accounts?.id?.disableAutoSelect();
            signOut();
          }}
          className="flex h-6 w-6 items-center justify-center rounded-[4px] text-[var(--text-muted)] transition hover:bg-[var(--surface-3)] hover:text-[var(--text)]"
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
      <div key="fifo-signin-fallback" className="shrink-0">
        <Button size="sm" onClick={() => setSetupOpen(true)}>
          Sign in
        </Button>
        {setupOpen && (
          <div
            className="modal-backdrop fixed inset-0 z-[100] flex items-center justify-center p-4"
            onMouseDown={(e) => e.target === e.currentTarget && setSetupOpen(false)}
          >
            <div className="modal-elevation w-full max-w-[440px] rounded-xl border border-[var(--border-strong)] bg-[var(--surface-1)] p-5" role="dialog" aria-modal="true" aria-label="Configure Google Sign-In">
              <div className="flex items-start justify-between gap-3">
                <h2 className="text-sm font-semibold text-[var(--text)]">Configure Google Sign-In</h2>
                <button onClick={() => setSetupOpen(false)} className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--surface-3)] hover:text-[var(--text)]" aria-label="Close">
                  <X size={15} />
                </button>
              </div>
              <p className="mt-2 text-xs leading-5 text-[var(--text-secondary)]">
                Add your free Google OAuth 2.0 Web Client ID to <code className="rounded bg-[var(--surface-2)] px-1.5 py-0.5 text-[var(--text)]">.env</code>:
              </p>
              <pre className="mt-3 overflow-x-auto rounded-md border border-[var(--border)] bg-[var(--canvas)] p-3 font-mono text-[11px] text-[var(--text-prose)]">
                VITE_GOOGLE_CLIENT_ID=your-id.apps.googleusercontent.com
              </pre>
              <div className="mt-4 flex justify-end">
                <Button size="sm" variant="primary" onClick={() => setSetupOpen(false)}>Got it</Button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      key="fifo-gsi-button"
      className="gsi-wrapper relative flex h-8 min-w-[82px] shrink-0 items-center justify-center overflow-hidden rounded-md border border-[var(--border)] bg-[#1a1b1f]"
    >
      {!gsiReady && (
        <span className="pointer-events-none select-none px-2.5 text-[11.5px] font-medium text-[var(--text-secondary)]">
          Sign in
        </span>
      )}
      <div
        ref={(el) => {
          btnRef.current = el;
          if (el && el.childElementCount > 0 && !gsiReady) setGsiReady(true);
        }}
        className={`gsi-slot flex items-center ${!gsiReady ? 'absolute inset-0 justify-center opacity-100' : ''}`}
      />
    </div>
  );
}
