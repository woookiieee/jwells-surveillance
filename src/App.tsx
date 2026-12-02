// App shell: control-room header, bilingual + theme toggles, offline badge,
// Lenis smooth scrolling (reduced-motion aware), and page transitions.

import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import Lenis from 'lenis';
import { useEffect, useState } from 'react';
import { useI18n } from './lib/i18n';
import { useTheme } from './lib/theme';
import { useAuth } from './lib/auth';
import { useAppData } from './lib/AppDataContext';
import { WellIcon } from './components/ui/Schematics';
import { ToastHost } from './components/ToastHost';
import { SkeletonPage } from './components/ui/Skeleton';
import { LoginPage } from './pages/LoginPage';
import { DashboardPage } from './pages/DashboardPage';
import { DataEntryPage } from './pages/DataEntryPage';
import { AnalysisPage } from './pages/AnalysisPage';
import { ForecastPage } from './pages/ForecastPage';
import { SimulationPage } from './pages/SimulationPage';
import { BackupPage } from './pages/BackupPage';

type Page = 'dashboard' | 'entry' | 'analysis' | 'forecast' | 'simulation' | 'backup';

const NAV: { key: Page; label: keyof ReturnType<typeof navKeys> }[] = [
  { key: 'dashboard', label: 'dashboard' },
  { key: 'entry', label: 'dataEntry' },
  { key: 'analysis', label: 'analysis' },
  { key: 'forecast', label: 'forecast' },
  { key: 'simulation', label: 'simulation' },
  { key: 'backup', label: 'backup' },
];
function navKeys() {
  return { dashboard: '', dataEntry: '', analysis: '', forecast: '', simulation: '', backup: '' };
}

function SmoothScroll() {
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const lenis = new Lenis({ duration: 0.9 });
    let raf = requestAnimationFrame(function loop(time) {
      lenis.raf(time);
      raf = requestAnimationFrame(loop);
    });
    return () => {
      cancelAnimationFrame(raf);
      lenis.destroy();
    };
  }, []);
  return null;
}

export default function App() {
  const { d, lang, setLang } = useI18n();
  const { theme, toggle } = useTheme();
  const { user, ready, signOut } = useAuth();
  const { online, loading, loadError, refresh, snapshot, retraining } = useAppData();
  const [page, setPage] = useState<Page>('dashboard');

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [page]);

  if (!ready) {
    return <div className="flex min-h-screen items-center justify-center text-sm text-slate-500">{d.states.loading}</div>;
  }

  if (!user) {
    return (
      <MotionConfig reducedMotion="user">
        <LoginPage />
        <ToastHost />
      </MotionConfig>
    );
  }

  const offlineBadged = !online;

  return (
    <MotionConfig reducedMotion="user">
      <SmoothScroll />
      <div className="min-h-screen bg-surface-light text-slate-800 dark:bg-surface-dark dark:text-slate-200">
        <header className="sticky top-0 z-30 border-b border-slate-200 bg-panel-light/90 backdrop-blur dark:border-slate-800 dark:bg-panel-dark/90">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-3 px-4 py-2.5">
            <div className="flex items-center gap-2">
              <span className="text-accent">
                <WellIcon size={30} />
              </span>
              <div>
                <span className="block text-base font-extrabold tracking-tight text-accent">{d.app.title}</span>
                <span className="block text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400">{d.app.subtitle}</span>
              </div>
            </div>

            <nav className="flex flex-1 flex-wrap items-center gap-1" aria-label={d.app.title}>
              {NAV.map((n) => (
                <button
                  key={n.key}
                  type="button"
                  onClick={() => setPage(n.key)}
                  aria-current={page === n.key ? 'page' : undefined}
                  className={`min-h-[44px] rounded px-3 py-1.5 text-sm font-semibold transition ${
                    page === n.key
                      ? 'bg-accent/15 text-accent-strong dark:text-accent'
                      : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                  }`}
                >
                  {d.nav[n.label as keyof typeof d.nav]}
                </button>
              ))}
            </nav>

            <div className="flex items-center gap-2">
              {offlineBadged && (
                <span className="rounded-full border border-amber-500/50 bg-amber-500/10 px-2 py-0.5 text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                  {d.states.offlineBadge}
                </span>
              )}
              {!isSupabaseOn() && (
                <span className="rounded-full border border-sky-500/50 bg-sky-500/10 px-2 py-0.5 text-[11px] font-semibold text-sky-600 dark:text-sky-400">
                  {d.states.demoMode}
                </span>
              )}
              {retraining && (
                <span className="hidden text-[11px] text-slate-500 dark:text-slate-400 sm:inline">{d.states.retraining}</span>
              )}
              <button
                type="button"
                onClick={() => setLang(lang === 'id' ? 'en' : 'id')}
                className="btn-ghost !min-h-0 px-2.5 py-1.5 text-xs font-bold"
                aria-label={d.lang.label}
              >
                {lang.toUpperCase()} / {lang === 'id' ? 'EN' : 'ID'}
              </button>
              <button
                type="button"
                onClick={toggle}
                className="btn-ghost !min-h-0 !w-9 px-0 py-1.5 text-sm"
                aria-label={theme === 'dark' ? d.theme.light : d.theme.dark}
              >
                {theme === 'dark' ? '☀' : '☾'}
              </button>
              <span className="hidden text-xs font-semibold text-slate-500 dark:text-slate-300 md:inline">{user.username}</span>
              <button type="button" className="btn-ghost !min-h-0 px-2.5 py-1.5 text-xs" onClick={() => void signOut()}>
                {d.nav.logout}
              </button>
            </div>
          </div>
        </header>

        <main className="mx-auto max-w-7xl px-4 py-5">
          {loadError && (
            <div role="alert" className="mb-4 rounded border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-600 dark:text-red-400">
              {d.states.error}{' '}
              <button type="button" className="ml-2 font-bold underline" onClick={() => void refresh()}>
                {d.common.retry}
              </button>
            </div>
          )}
          {loading && !snapshot ? (
            <SkeletonPage label={d.states.loading} />
          ) : (
            <AnimatePresence mode="wait">
              <motion.div
                key={page}
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
              >
                {page === 'dashboard' && <DashboardPage onNavigate={(p) => setPage(p as Page)} />}
                {page === 'entry' && <DataEntryPage />}
                {page === 'analysis' && <AnalysisPage />}
                {page === 'forecast' && <ForecastPage />}
                {page === 'simulation' && <SimulationPage />}
                {page === 'backup' && <BackupPage />}
              </motion.div>
            </AnimatePresence>
          )}
        </main>

        <footer className="mx-auto max-w-7xl px-4 pb-6 text-[11px] text-slate-400 dark:text-slate-500">
          {d.app.title} · {d.app.tagline}
        </footer>
      </div>
      <ToastHost />
    </MotionConfig>
  );
}

function isSupabaseOn(): boolean {
  return Boolean(import.meta.env.VITE_SUPABASE_URL && import.meta.env.VITE_SUPABASE_ANON_KEY);
}
