import * as React from 'react';
import { api, getSession, onSessionChange, setSession, type Session } from './api';

interface AuthContextValue {
  user: Session['user'] | null;
  login: (email: string, password: string) => Promise<Session['user']>;
  register: (input: { email: string; password: string; fullName: string; phone?: string }) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = React.createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = React.useState(getSession()?.user ?? null);
  React.useEffect(() => onSessionChange((s) => setUser(s?.user ?? null)), []);

  const value = React.useMemo<AuthContextValue>(
    () => ({
      user,
      async login(email, password) {
        const s = await api<Session>('/auth/login', { method: 'POST', json: { email, password } });
        setSession(s);
        return s.user;
      },
      async register(input) {
        setSession(await api<Session>('/auth/register', { method: 'POST', json: input }));
      },
      async logout() {
        const s = getSession();
        if (s) await api('/auth/logout', { method: 'POST', json: { refreshToken: s.refreshToken } }).catch(() => undefined);
        setSession(null);
      },
    }),
    [user],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = React.useContext(AuthContext);
  if (!ctx) throw new Error('useAuth outside AuthProvider');
  return ctx;
}
