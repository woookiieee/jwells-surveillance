// App-wide state: snapshot loading, selected well, models retraining on data
// change, alert evaluation, toasts, and the unified save path with backup.

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { DailyRecord, StockKbe, StockMos, StockTank, Well, WellAlert } from './types';
import {
  buildBackupPayload,
  flushOutbox,
  loadAll,
  saveDailyRecord,
  saveStockCpa,
  saveStockKbe,
  saveStockMos,
  upsertWell,
  type AuditUser,
  type DataSnapshot,
} from './store';
import { useAuth } from './auth';
import { availableToLift, closingStockKbe, closingStockMos, roundStock } from './calc/production';
import { trainAll, type WellModels } from './ml/train';
import { evaluateAlerts } from './alerts/rules';
import { downloadRowBackup, exportBackupJson } from './export/exporters';
import { isSupabaseConfigured } from './supabase/client';

export interface Toast {
  id: number;
  kind: 'info' | 'success' | 'warning' | 'error';
  message: string;
  actionLabel?: string;
  onAction?: () => void;
}

interface AppContextValue {
  snapshot: DataSnapshot | null;
  loading: boolean;
  loadError: boolean;
  refresh: () => Promise<void>;
  selectedWellId: string | null;
  setSelectedWellId: (id: string) => void;
  selectedWell: Well | null;
  wells: Well[];
  // Wells checked in the scope dropdown: they feed the multi-well charts and
  // the periodic report; the active well drives the single-well detail pages.
  checkedWellIds: string[];
  toggleCheckedWell: (id: string) => void;
  models: Record<string, WellModels>;
  retraining: boolean;
  alertsFor: (wellId: string) => WellAlert[];
  saveDaily: (
    record: DailyRecord,
    kbe?: Omit<StockKbe, 'closing_stock' | 'username' | 'user_email' | 'created_at'> | null,
    mos?: Omit<StockMos, 'closing_stock' | 'available_to_lift' | 'username' | 'user_email' | 'created_at'> | null,
    cpa?: Omit<StockTank, 'closing_stock' | 'available_to_lift' | 'username' | 'user_email' | 'created_at'> | null,
  ) => Promise<boolean>;
  saveWell: (well: Well) => Promise<boolean>;
  online: boolean;
  queuedCount: number;
  toasts: Toast[];
  pushToast: (t: Omit<Toast, 'id'>) => void;
  dismissToast: (id: number) => void;
  autoDownloadBackup: boolean;
  setAutoDownloadBackup: (v: boolean) => void;
  exportJson: () => Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);

const AUTO_BACKUP_KEY = 'jw-auto-backup';

let toastSeq = 1;

export function AppDataProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [snapshot, setSnapshot] = useState<DataSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [selectedWellId, setSelectedWellId] = useState<string | null>(null);
  const [checkedWellIds, setCheckedWellIds] = useState<string[]>([]);
  const [models, setModels] = useState<Record<string, WellModels>>({});
  const [retraining, setRetraining] = useState(false);
  const [online, setOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine);
  const [queuedCount, setQueuedCount] = useState(0);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [autoDownloadBackup, setAutoDownloadBackupState] = useState<boolean>(() =>
    localStorage.getItem(AUTO_BACKUP_KEY) !== '0',
  );
  const retrainTimer = useRef<number | null>(null);

  const pushToast = useCallback((t: Omit<Toast, 'id'>) => {
    const id = toastSeq++;
    setToasts((prev) => [...prev, { ...t, id }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((x) => x.id !== id));
    }, 6000);
  }, []);

  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((x) => x.id !== id));
  }, []);

  const setAutoDownloadBackup = useCallback((v: boolean) => {
    setAutoDownloadBackupState(v);
    localStorage.setItem(AUTO_BACKUP_KEY, v ? '1' : '0');
  }, []);

  // Retrain debounced ~500 ms so bulk loads do not retrain per row.
  const scheduleRetrain = useCallback((daily: DailyRecord[]) => {
    if (retrainTimer.current) window.clearTimeout(retrainTimer.current);
    setRetraining(true);
    retrainTimer.current = window.setTimeout(() => {
      setModels(trainAll(daily));
      setRetraining(false);
    }, 500);
  }, []);

  const refresh = useCallback(async () => {
    setLoading(true);
    setLoadError(false);
    try {
      const snap = await loadAll();
      setSnapshot(snap);
      if (!selectedWellId && snap.wells.length > 0) {
        setSelectedWellId(snap.wells[0].id);
      }
      // Scope defaults to every well; drop wells that no longer exist.
      setCheckedWellIds((prev) => {
        const ids = snap.wells.map((w) => w.id);
        const kept = prev.filter((id) => ids.includes(id));
        return kept.length > 0 ? kept : ids;
      });
      scheduleRetrain(snap.daily);
      flushOutbox()
        .then((sent) => {
          if (sent > 0) {
            setQueuedCount(0);
          }
        })
        .catch(() => {});
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scheduleRetrain]);

  useEffect(() => {
    if (user) void refresh();
    else {
      setSnapshot(null);
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  useEffect(() => {
    const goOnline = () => {
      setOnline(true);
      flushOutbox()
        .then((sent) => {
          if (sent > 0) {
            setQueuedCount(0);
          }
        })
        .catch(() => {});
    };
    const goOffline = () => setOnline(false);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, []);

  const wells = useMemo(() => snapshot?.wells ?? [], [snapshot]);
  const toggleCheckedWell = useCallback((id: string) => {
    setCheckedWellIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  }, []);

  // The active well always lives inside the checked scope: unchecking the
  // active well hands "active" to another checked well; an empty scope means
  // no active well anywhere (user rule: centang = aktif).
  const selectedWell = useMemo(() => {
    const inScope = wells.filter((w) => checkedWellIds.includes(w.id));
    if (inScope.length === 0) return null;
    return inScope.find((w) => w.id === selectedWellId) ?? inScope[0] ?? null;
  }, [wells, checkedWellIds, selectedWellId]);

  const alertsFor = useCallback(
    (wellId: string): WellAlert[] => {
      if (!snapshot) return [];
      const well = snapshot.wells.find((w) => w.id === wellId);
      if (!well) return [];
      return evaluateAlerts(well, snapshot.daily.filter((r) => r.well_id === wellId));
    },
    [snapshot],
  );

  const saveDaily = useCallback<AppContextValue['saveDaily']>(
    async (record, kbe, mos, cpa) => {
      if (!user) {
        pushToast({ kind: 'warning', message: 'AUTH_REQUIRED' });
        return false;
      }
      const audit: AuditUser = { username: user.username, email: user.email };
      try {
        const { status, row } = await saveDailyRecord(record, audit);
        if (kbe) await saveStockKbe(kbe, audit);
        if (mos) await saveStockMos(mos, audit);
        if (cpa) await saveStockCpa(cpa, audit);
        // Optimistic local update + immediate retrain (models refresh on new data).
        const updatedDaily = [
          ...(snapshot?.daily ?? []).filter((r) => !(r.well_id === record.well_id && r.date === record.date)),
          record,
        ];
        setSnapshot((prev) => {
          if (!prev) return prev;
          const tankRow = (tank: Omit<StockTank, 'closing_stock' | 'available_to_lift'>) => ({
            ...tank,
            username: user.username,
            user_email: user.email,
            created_at: new Date().toISOString(),
            closing_stock: roundStock(closingStockMos(tank)),
            available_to_lift: roundStock(availableToLift(tank)),
          });
          const kbeRow = kbe
            ? { ...kbe, username: user.username, user_email: user.email, created_at: new Date().toISOString(), closing_stock: roundStock(closingStockKbe(kbe)) }
            : null;
          const mosRow = mos ? tankRow(mos) : null;
          const cpaRow = cpa ? tankRow(cpa) : null;
          return {
            ...prev,
            daily: updatedDaily,
            kbe: kbeRow ? [...prev.kbe.filter((r) => r.date !== kbeRow.date), kbeRow] : prev.kbe,
            mos: mosRow ? [...prev.mos.filter((r) => r.date !== mosRow.date), mosRow] : prev.mos,
            cpa: cpaRow ? [...prev.cpa.filter((r) => r.date !== cpaRow.date), cpaRow] : prev.cpa,
          };
        });
        scheduleRetrain(updatedDaily);

        const offerDownload = () => void exportBackupJson();
        if (autoDownloadBackup) {
          try {
            downloadRowBackup(row, 'daily_production');
            pushToast({
              kind: 'success',
              message: status === 'queued' ? 'offlineQueued|savedBackupReady' : 'savedBackupReady',
            });
          } catch {
            pushToast({
              kind: 'success',
              message: 'savedBackupOffer',
              actionLabel: 'downloadBackup',
              onAction: offerDownload,
            });
          }
        } else {
          pushToast({
            kind: 'success',
            message: status === 'queued' ? 'offlineQueued' : 'saved',
            actionLabel: status === 'saved' ? 'downloadBackup' : undefined,
            onAction: status === 'saved' ? offerDownload : undefined,
          });
        }
        return true;
      } catch (err) {
        pushToast({
          kind: 'error',
          message: err instanceof Error && err.message === 'NEGATIVE_VALUES' ? 'negativeValues' : 'errorSave',
        });
        return false;
      }
    },
    [user, autoDownloadBackup, pushToast, scheduleRetrain, snapshot],
  );

  const saveWell = useCallback<AppContextValue['saveWell']>(
    async (well) => {
      if (!user) return false;
      try {
        await upsertWell(well, { username: user.username, email: user.email });
        setSnapshot((prev) =>
          prev
            ? {
                ...prev,
                wells: [...prev.wells.filter((w) => w.id !== well.id), well].sort((a, b) => a.id.localeCompare(b.id)),
              }
            : prev,
        );
        setSelectedWellId(well.id);
        setCheckedWellIds((prev) => (prev.includes(well.id) ? prev : [...prev, well.id]));
        pushToast({ kind: 'success', message: 'wellSaved' });
        return true;
      } catch {
        pushToast({ kind: 'error', message: 'errorSave' });
        return false;
      }
    },
    [user, pushToast],
  );

  const exportJson = useCallback(async () => {
    await exportBackupJson();
    pushToast({ kind: 'info', message: 'backupReady' });
  }, [pushToast]);

  void buildBackupPayload; // referenced for completeness in the single dump path

  const value = useMemo<AppContextValue>(
    () => ({
      snapshot,
      loading,
      loadError,
      refresh,
      selectedWellId,
      setSelectedWellId,
      selectedWell,
      wells,
      checkedWellIds,
      toggleCheckedWell,
      models,
      retraining,
      alertsFor,
      saveDaily,
      saveWell,
      online,
      queuedCount,
      toasts,
      pushToast,
      dismissToast,
      autoDownloadBackup,
      setAutoDownloadBackup,
      exportJson,
    }),
    [
      snapshot, loading, loadError, refresh, selectedWellId, selectedWell, wells, checkedWellIds,
      toggleCheckedWell, models, retraining, alertsFor, saveDaily, saveWell, online, queuedCount,
      toasts, pushToast, dismissToast, autoDownloadBackup, setAutoDownloadBackup, exportJson,
    ],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useAppData(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useAppData must be used within AppDataProvider');
  return ctx;
}

export const supabaseMode = isSupabaseConfigured;
