// Username + password login (no email asked). Supabase mode maps the username
// to a synthetic email (<username>@jwells.local) so real Supabase auth and RLS
// apply; Demo Mode verifies against a salted SHA-256 list in localStorage.

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { isSupabaseConfigured, supabase, syntheticEmail } from './supabase/client';
import type { AuditUser } from './store';

export interface SessionUser extends AuditUser {
  mode: 'supabase' | 'demo';
}

type SignInResult =
  | { ok: true }
  | { ok: false; reason: 'invalid' | 'required' | 'network' | 'unconfirmed' };

interface AuthContextValue {
  user: SessionUser | null;
  ready: boolean;
  signIn: (username: string, password: string) => Promise<SignInResult>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const SESSION_KEY = 'jw-demo-session';
const USERS_KEY = 'jw-demo-users';

interface DemoUserRecord {
  username: string;
  salt: string;
  hash: string;
}

async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

const randomSalt = (): string => crypto.randomUUID().replace(/-/g, '');

async function demoUsers(): Promise<DemoUserRecord[]> {
  const raw = localStorage.getItem(USERS_KEY);
  if (raw) return JSON.parse(raw) as DemoUserRecord[];
  const salt = randomSalt();
  const users: DemoUserRecord[] = [
    { username: 'operator', salt, hash: await sha256(salt + 'jwells2026') },
  ];
  localStorage.setItem(USERS_KEY, JSON.stringify(users));
  return users;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    (async () => {
      if (isSupabaseConfigured && supabase) {
        const { data } = await supabase.auth.getSession();
        const email = data.session?.user?.email ?? null;
        if (email) {
          setUser({
            username: email.split('@')[0],
            email,
            mode: 'supabase',
          });
        }
        supabase.auth.onAuthStateChange((_event, session) => {
          const e = session?.user?.email ?? null;
          setUser(e ? { username: e.split('@')[0], email: e, mode: 'supabase' } : null);
        });
        setReady(true);
        return;
      }
      const saved = localStorage.getItem(SESSION_KEY);
      if (saved) setUser({ username: saved, email: `${saved}@demo.local`, mode: 'demo' });
      setReady(true);
    })();
  }, []);

  const signIn = useCallback(async (username: string, password: string): Promise<SignInResult> => {
    if (!username.trim() || !password) return { ok: false, reason: 'required' };

    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase.auth.signInWithPassword({
        email: syntheticEmail(username),
        password,
      });
      if (error) {
        const msg = error.message.toLowerCase();
        if (msg.includes('fetch') || msg.includes('network')) return { ok: false, reason: 'network' };
        // Synthetic @jwells.local addresses cannot receive confirmation mail,
        // so an unconfirmed account can only be fixed by an administrator.
        if (error.code === 'email_not_confirmed') return { ok: false, reason: 'unconfirmed' };
        return { ok: false, reason: 'invalid' };
      }
      const email = syntheticEmail(username);
      setUser({ username: username.trim(), email, mode: 'supabase' });
      return { ok: true };
    }

    const users = await demoUsers();
    const found = users.find((u) => u.username === username.trim().toLowerCase());
    const hash = found ? await sha256(found.salt + password) : '';
    if (!found || hash !== found.hash) return { ok: false, reason: 'invalid' };
    localStorage.setItem(SESSION_KEY, found.username);
    setUser({ username: found.username, email: `${found.username}@demo.local`, mode: 'demo' });
    return { ok: true };
  }, []);

  const signOut = useCallback(async () => {
    if (isSupabaseConfigured && supabase) {
      await supabase.auth.signOut();
    }
    localStorage.removeItem(SESSION_KEY);
    setUser(null);
  }, []);

  const value = useMemo(() => ({ user, ready, signIn, signOut }), [user, ready, signIn, signOut]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
