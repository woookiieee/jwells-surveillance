// Toast host: translates the message keys passed by the save path and renders
// motion micro-transitions. Actions (download backup) are wired by the caller.
import { AnimatePresence, motion } from 'motion/react';
import { useAppData, type Toast } from '../lib/AppDataContext';
import { useI18n, type Dictionary } from '../lib/i18n';

type ToastKey =
  | 'AUTH_REQUIRED'
  | 'offlineQueued'
  | 'savedBackupReady'
  | 'savedBackupOffer'
  | 'saved'
  | 'downloadBackup'
  | 'errorSave'
  | 'negativeValues'
  | 'wellSaved'
  | 'backupReady'
  | 'backupFailed';

function resolveMessage(d: Dictionary, key: string): string {
  const map: Record<ToastKey, string> = {
    AUTH_REQUIRED: d.states.authRequired,
    offlineQueued: d.states.offlineQueued,
    savedBackupReady: d.form.savedBackupReady,
    savedBackupOffer: d.form.savedBackupOffer,
    saved: d.form.saved,
    downloadBackup: d.form.downloadBackup,
    errorSave: d.states.errorSave,
    negativeValues: d.form.negativeValues,
    wellSaved: d.states.wellSaved,
    backupReady: d.states.backupReady,
    backupFailed: d.states.backupFailed,
  };
  return map[key as ToastKey] ?? key;
}

const KIND_STYLE: Record<Toast['kind'], string> = {
  info: 'border-sky-500/50 bg-sky-500/10',
  success: 'border-emerald-500/50 bg-emerald-500/10',
  warning: 'border-amber-500/50 bg-amber-500/10',
  error: 'border-red-500/50 bg-red-500/10',
};

export function ToastHost() {
  const { toasts, dismissToast } = useAppData();
  const { d } = useI18n();

  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-50 flex w-80 flex-col gap-2" role="status" aria-live="polite">
      <AnimatePresence>
        {toasts.map((t) => (
          <motion.div
            key={t.id}
            layout
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97 }}
            transition={{ duration: 0.2, ease: 'easeOut' }}
            className={`pointer-events-auto rounded border p-3 shadow-lg backdrop-blur-sm ${KIND_STYLE[t.kind]} bg-panel-light/95 dark:bg-panel-dark/95`}
          >
            <div className="flex items-start justify-between gap-2">
              <p className="text-sm">{resolveMessage(d, t.message)}</p>
              <button
                type="button"
                onClick={() => dismissToast(t.id)}
                className="text-xs text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100"
                aria-label={d.common.close}
              >
                ✕
              </button>
            </div>
            {t.actionLabel && t.onAction && (
              <button type="button" className="btn-ghost mt-2 !min-h-0 px-2 py-1 text-xs" onClick={t.onAction}>
                {resolveMessage(d, t.actionLabel)}
              </button>
            )}
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
