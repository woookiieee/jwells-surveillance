// Login: username + password only (no email field). Demo accounts are shown
// when Supabase is not configured; Supabase mode maps username to a synthetic
// email internally, so operators never type one.

import { useState, type FormEvent } from 'react';
import { motion } from 'motion/react';
import { useAuth } from '../lib/auth';
import { useI18n } from '../lib/i18n';
import { useTheme } from '../lib/theme';
import { isSupabaseConfigured } from '../lib/supabase/client';
import { WellIcon } from '../components/ui/Schematics';

export function LoginPage() {
  const { signIn } = useAuth();
  const { d, lang, setLang } = useI18n();
  const { theme, toggle } = useTheme();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await signIn(username, password);
    setBusy(false);
    if (!res.ok) {
      const messages = {
        required: d.login.requiredFields,
        network: d.login.networkError,
        unconfirmed: d.login.emailNotConfirmed,
        invalid: d.login.invalidCredentials,
      } as const;
      setError(messages[res.reason]);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-surface-light p-4 dark:bg-surface-dark">
      <div className="absolute right-4 top-4 flex gap-2">
        <button type="button" onClick={() => setLang(lang === 'id' ? 'en' : 'id')} className="btn-ghost !min-h-0 px-3 py-1.5 text-xs">
          {lang === 'id' ? 'ID | EN' : 'EN | ID'}
        </button>
        <button type="button" onClick={toggle} className="btn-ghost !min-h-0 px-3 py-1.5 text-xs" aria-label={theme === 'dark' ? d.theme.light : d.theme.dark}>
          {theme === 'dark' ? '☀' : '☾'}
        </button>
      </div>
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.2, ease: 'easeOut' }}
        className="panel w-full max-w-sm p-6"
      >
        <div className="mb-6 flex items-center gap-3">
          <span className="text-slate-700 dark:text-slate-200">
            <WellIcon size={40} />
          </span>
          <div>
            <h1 className="text-xl font-extrabold tracking-tight text-accent">{d.app.title}</h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">{d.app.subtitle}</p>
          </div>
        </div>
        <h2 className="mb-1 text-lg font-bold">{d.login.title}</h2>
        <p className="mb-4 text-sm text-slate-500 dark:text-slate-400">{d.login.subtitle}</p>
        <form onSubmit={onSubmit} className="space-y-3">
          <div>
            <label htmlFor="login-username" className="field-label">
              {d.login.username}
            </label>
            <input
              id="login-username"
              className="input"
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              required
            />
          </div>
          <div>
            <label htmlFor="login-password" className="field-label">
              {d.login.password}
            </label>
            <input
              id="login-password"
              type="password"
              className="input"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </div>
          {error && (
            <p role="alert" className="rounded border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-600 dark:text-red-400">
              {error}
            </p>
          )}
          <button type="submit" className="btn-primary w-full" disabled={busy}>
            {busy ? d.login.signingIn : d.login.signIn}
          </button>
        </form>
        <p className="mt-4 text-xs text-slate-500 dark:text-slate-400">
          {isSupabaseConfigured ? d.login.connectHint : `${d.login.demoHint} operator / jwells2026`}
        </p>
      </motion.div>
    </div>
  );
}
