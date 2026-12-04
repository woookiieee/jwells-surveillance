// Backup & Export: full JSON dump, XLSX workbook, IndexedDB backup log,
// and the auto-download setting. All client-side.

import { useCallback, useEffect, useState } from 'react';
import { clearBackupLog, getBackupLog, type BackupEntry } from '../lib/backup/local-backup';
import { exportReportXlsx } from '../lib/export/exporters';
import { useAppData } from '../lib/AppDataContext';
import { useI18n, t } from '../lib/i18n';
import { isSupabaseConfigured } from '../lib/supabase/client';
import { PageLegend } from '../components/PageLegend';

export function BackupPage() {
  const { snapshot, alertsFor, autoDownloadBackup, setAutoDownloadBackup, exportJson, pushToast, wells } = useAppData();
  const { d, t: tr, fmtNum } = useI18n();
  const [log, setLog] = useState<BackupEntry[]>([]);

  const reloadLog = useCallback(async () => {
    setLog(await getBackupLog(100));
  }, []);

  useEffect(() => {
    void reloadLog();
  }, [reloadLog]);

  const allAlerts = wells.flatMap((w) => alertsFor(w.id)).map((a) => ({
    well_id: a.well_id,
    date: a.date,
    code: a.code,
    level: a.level,
  }));

  const onExportXlsx = () => {
    if (snapshot) {
      exportReportXlsx(snapshot, allAlerts);
      pushToast({ kind: 'success', message: 'saved' });
    }
  };

  const onClearLog = async () => {
    await clearBackupLog();
    await reloadLog();
    pushToast({ kind: 'info', message: 'backupReady' });
  };

  return (
    <div className="space-y-4 rise-list">
      <div>
        <h1 className="text-lg font-extrabold">{d.backup.title}</h1>
        <p className="text-xs text-slate-500 dark:text-slate-400">{d.backup.subtitle}</p>
      </div>

      <PageLegend page="backup" />

      <section className="panel p-4">
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-primary" onClick={() => void exportJson()}>
            ⤓ {d.backup.exportJson}
          </button>
          <button type="button" className="btn-ghost" onClick={onExportXlsx} disabled={!snapshot}>
            ⤓ {d.backup.exportXlsx}
          </button>
        </div>
        <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
          {isSupabaseConfigured ? d.states.connected : d.backup.demoDataNote}
        </p>
        <div className="mt-3 flex items-start gap-3">
          <input
            id="auto-backup"
            type="checkbox"
            className="mt-1 h-4 w-4 accent-amber-500"
            checked={autoDownloadBackup}
            onChange={(e) => setAutoDownloadBackup(e.target.checked)}
          />
          <label htmlFor="auto-backup" className="text-sm">
            <span className="font-semibold">{d.backup.autoDownload}</span>
            <span className="block text-xs text-slate-500 dark:text-slate-400">{d.backup.autoDownloadHint}</span>
          </label>
        </div>
      </section>

      <section className="panel p-4" aria-label={d.backup.logTitle}>
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold">{d.backup.logTitle}</h2>
          <button type="button" className="btn-ghost !min-h-0 px-2 py-1 text-xs" onClick={() => void onClearLog()} disabled={log.length === 0}>
            {d.backup.clearLog}
          </button>
        </div>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          {tr(d.backup.localCount, { count: fmtNum(log.length, 0) })}
        </p>
        {log.length === 0 ? (
          <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">{d.backup.logEmpty}</p>
        ) : (
          <ul className="mt-2 max-h-72 space-y-1 overflow-y-auto text-xs">
            {log.map((entry, i) => (
              <li key={i} className="num flex items-center justify-between rounded border border-slate-100 px-2 py-1 dark:border-slate-800">
                <span>
                  <span className="font-semibold text-accent">{entry.op}</span> {entry.table}
                </span>
                <span className="text-slate-400">{entry.at.slice(0, 19).replace('T', ' ')}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
