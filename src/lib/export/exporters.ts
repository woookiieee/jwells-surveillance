// Export helpers: JSON database backup and .xlsx report workbook.
// xlsx (SheetJS CE) runs fully client-side.

import * as XLSX from 'xlsx';
import { buildBackupPayload, type DataSnapshot } from '../store';
import { grossFluid, waterCut } from '../calc/production';
import type { DailyRecord } from '../types';

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export async function exportBackupJson(): Promise<void> {
  const payload = await buildBackupPayload();
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  downloadBlob(blob, `jwells-backup-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.json`);
}

function dailyRows(snapshot: DataSnapshot): Record<string, unknown>[] {
  return snapshot.daily.map((r: DailyRecord) => ({
    well_id: r.well_id,
    date: r.date,
    hour: r.hour,
    shift: r.shift,
    weather: r.weather,
    ambient_temp_c: r.ambient_temp_c,
    BOPD: r.bopd,
    BWPD: r.bwpd,
    BFPD: round(grossFluid(r.bopd, r.bwpd)),
    WC_pct: round(waterCut(r.bopd, r.bwpd)),
    online_hours: r.online_hours,
    status: r.status,
    THP_psi: r.thp_psi,
    CP_psi: r.cp_psi,
    PIP_avg_psi: r.pip_avg_psi ?? '',
    PIP_last_psi: r.pip_last_psi ?? '',
    PDP_psi: r.pdp_psi ?? '',
    flowline_psi: r.flowline_psi ?? '',
    ESP_hz: r.esp_hz ?? '',
    SPM: r.spm ?? '',
    stroke_length_m: r.stroke_length_m ?? '',
    op_mode: r.op_mode,
    SFL_m: r.sfl_m ?? '',
    WFL_m: r.wfl_m ?? '',
    username: r.username ?? '',
  }));
}

const round = (v: number): number => Math.round(v * 100) / 100;

export function exportReportXlsx(snapshot: DataSnapshot, alerts: { well_id: string; date: string; code: string; level: string }[]): void {
  const wb = XLSX.utils.book_new();

  const dailySheet = XLSX.utils.json_to_sheet(dailyRows(snapshot));
  XLSX.utils.book_append_sheet(wb, dailySheet, 'Daily Production');

  const kbeSheet = XLSX.utils.json_to_sheet(
    snapshot.kbe.map((r) => ({
      date: r.date,
      opening_stock: r.opening_stock,
      oil_production: r.oil_production,
      crude_transfer: r.crude_transfer,
      closing_stock: r.closing_stock,
      username: r.username ?? '',
    })),
  );
  XLSX.utils.book_append_sheet(wb, kbeSheet, 'SPU KBE');

  const mosSheet = XLSX.utils.json_to_sheet(
    snapshot.mos.map((r) => ({
      date: r.date,
      opening_stock: r.opening_stock,
      prod_receipt: r.prod_receipt,
      lifting_crude: r.lifting_crude,
      lifting_quantity_total: r.lifting_quantity_total,
      losses: r.losses,
      available_to_lift: r.available_to_lift,
      closing_stock: r.closing_stock,
      username: r.username ?? '',
    })),
  );
  XLSX.utils.book_append_sheet(wb, mosSheet, 'MOS Menggung');

  const cpaSheet = XLSX.utils.json_to_sheet(
    snapshot.cpa.map((r) => ({
      date: r.date,
      opening_stock: r.opening_stock,
      prod_receipt: r.prod_receipt,
      lifting_crude: r.lifting_crude,
      lifting_quantity_total: r.lifting_quantity_total,
      losses: r.losses,
      available_to_lift: r.available_to_lift,
      closing_stock: r.closing_stock,
      username: r.username ?? '',
    })),
  );
  XLSX.utils.book_append_sheet(wb, cpaSheet, 'CPA Mudi');

  const alertSheet = XLSX.utils.json_to_sheet(
    alerts.map((a) => ({ well_id: a.well_id, date: a.date, rule: a.code, level: a.level })),
  );
  XLSX.utils.book_append_sheet(wb, alertSheet, 'Alerts');

  const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  downloadBlob(
    new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
    `jwells-report-${new Date().toISOString().slice(0, 10)}.xlsx`,
  );
}

// Small single-row JSON backup offered right after each save.
export function downloadRowBackup(row: DailyRecord | Record<string, unknown>, table: string): void {
  const blob = new Blob(
    [JSON.stringify({ exported_at: new Date().toISOString(), table, rows: [row] }, null, 2)],
    { type: 'application/json' },
  );
  downloadBlob(blob, `jwells-save-backup-${Date.now()}.json`);
}
