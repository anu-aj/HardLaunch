/** The signed-in person's profile and the app's fixed choices, shared by every screen. */

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';

import { ApiError, api } from './api';
import { useAuth } from './auth';
import type { AppConfig, SessionView } from './types';

interface SessionState {
  config: AppConfig | null;
  /** undefined while loading, null when this account has no profile yet. */
  me: SessionView | null | undefined;
  error: string | null;
  setMe: (me: SessionView | null) => void;
  refresh: () => Promise<void>;
}

const SessionContext = createContext<SessionState | null>(null);

/** Remounted whenever the account signs in or out, so no profile carries over between accounts. */
export function SessionProvider({ children }: { children: ReactNode }) {
  const { ready, signedIn } = useAuth();
  return <AccountSession key={`${ready}-${signedIn}`}>{children}</AccountSession>;
}

function AccountSession({ children }: { children: ReactNode }) {
  const { ready, signedIn, signOut } = useAuth();
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [me, setMe] = useState<SessionView | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setError(null);
    try {
      const [loadedConfig, loadedMe] = await Promise.all([
        api.config(),
        api.me().catch((e) => {
          if (e instanceof ApiError && e.status === 404) return null;
          throw e;
        }),
      ]);
      setConfig(loadedConfig);
      setMe(loadedMe);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        await signOut();  // Expired or revoked: sign in again.
        return;
      }
      setError(e instanceof Error ? e.message : 'Something went wrong.');
    }
  }, [signOut]);

  useEffect(() => {
    // Loading starts once per sign-in; this component remounts for the next one.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (ready && signedIn) refresh();
  }, [ready, signedIn, refresh]);

  return <SessionContext.Provider value={{ config, me, error, setMe, refresh }}>{children}</SessionContext.Provider>;
}

export function useSession() {
  const value = useContext(SessionContext);
  if (!value) throw new Error('useSession must be used inside SessionProvider');
  return value;
}
