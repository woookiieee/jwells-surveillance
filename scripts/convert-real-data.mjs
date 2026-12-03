// Re-run when the field sends updated workbooks: put the four Excel files in
// tmp-data/ (workspace root), then: node scripts/convert-real-data.mjs
// It regenerates src/lib/demo/realData.ts (real history replaces the seed).

import * as XLSX from '/Users/jelita/Documents/jwells-surveillance/node_modules/xlsx/xlsx.mjs';
import * as fs from 'node:fs';
XLSX.set_fs(fs);

const serialToIso = (s) => {
  const d = new Date(Date.UTC(1899, 11, 30) + s * 86400000);
  return d.toISOString().slice(0, 10);
};
const r6 = (v) => Math.round(v * 1e6) / 1e6;

// --- 1. WSI-01 daily operations (PIP/CP/Hz/WFL) from the trend workbook ---
const trendWb = XLSX.readFile('Trend SSP WSI-01 2026.xlsx');
const trendRows = XLSX.utils.sheet_to_json(trendWb.Sheets['2026'], { header: 1, defval: '' }).slice(3);
const trend = new Map();
for (const r of trendRows) {
  const s = Number(r[0]);
  if (!Number.isFinite(s)) continue;
  trend.set(s, {
    pip: Number.isFinite(Number(r[1])) ? r6(Number(r[1])) : null,
    cp: Number.isFinite(Number(r[2])) ? r6(Number(r[2])) : null,
    hz: Number.isFinite(Number(r[3])) ? r6(Number(r[3])) : null,
    wfl: Number.isFinite(Number(r[6])) ? r6(Number(r[6])) : null,
  });
}

// --- 2. Consolidated daily per-well production + stock from Prod Data ---
const wb = XLSX.readFile('Prod Model KBE v.10.2026-2.xlsm');
const rows = XLSX.utils.sheet_to_json(wb.Sheets['Prod Data'], { header: 1, defval: '' });
const entered = rows.slice(4).filter((r) => r[4] === 'Yes' && Number.isFinite(Number(r[0])));

const daily = [];
const kbe = [];
const mos = [];
let prevKbeClose = null;
let prevMosClose = null;

for (const r of entered) {
  const date = serialToIso(Number(r[0]));
  const t = trend.get(Number(r[0])) ?? {};

  const wsiGross = Number(r[6]) || 0;
  const wsiWater = Number(r[7]) || 0;
  const wsiOil = Number(r[8]) || 0;
  if (wsiGross > 0 || wsiWater > 0 || wsiOil > 0) {
    daily.push({
      well_id: 'WSI-01', date, hour: '06:00', shift: 'pagi', ambient_temp_c: 30, weather: 'cerah',
      bopd: r6(wsiOil), bwpd: r6(wsiWater), online_hours: 24, status: 'production',
      thp_psi: 0, cp_psi: t.cp ?? 0,
      pip_avg_psi: t.pip ?? null, pip_last_psi: null, pdp_psi: null, flowline_psi: null,
      esp_hz: t.hz ?? null, spm: null, stroke_length_m: null, op_mode: 'normal',
      sfl_m: null, wfl_m: t.wfl ?? null,
    });
  }

  const calGross = Number(r[10]) || 0;
  const calWater = Number(r[11]) || 0;
  const calOil = Number(r[12]) || 0;
  if (calGross > 0 || calWater > 0 || calOil > 0) {
    daily.push({
      well_id: 'CAL-01', date, hour: '06:00', shift: 'pagi', ambient_temp_c: 30, weather: 'cerah',
      bopd: r6(calOil), bwpd: r6(calWater), online_hours: 24, status: 'production',
      thp_psi: 0, cp_psi: 0,
      pip_avg_psi: null, pip_last_psi: null, pdp_psi: null, flowline_psi: null,
      esp_hz: null, spm: null, stroke_length_m: null, op_mode: 'normal',
      sfl_m: null, wfl_m: null,
    });
  }

  // --- Stock chains (real closings; openings chained; the odd component is
  // derived so the app's mass-balance constraint always holds) ---
  const totalOil = Number(r[14]) || 0;
  const kbeClose = Number(r[26]) || 0;
  const kbeOpen = prevKbeClose === null ? r6(kbeClose - totalOil) : prevKbeClose;
  const kbeTransfer = r6(kbeOpen + totalOil - kbeClose);
  kbe.push({ date, opening_stock: r6(kbeOpen), oil_production: r6(totalOil), crude_transfer: kbeTransfer, closing_stock: r6(kbeClose) });
  prevKbeClose = kbeClose;

  const semReceived = Number(r[17]) || 0;
  const losses = Math.abs(Number(r[25]) || 0);
  const mosClose = Number(r[28]) || 0;
  const mosOpen = prevMosClose === null ? r6(mosClose - semReceived + losses) : prevMosClose;
  const mosLifting = r6(mosOpen + semReceived - losses - mosClose);
  mos.push({ date, opening_stock: r6(mosOpen), prod_receipt: r6(semReceived), lifting_crude: mosLifting, lifting_quantity_total: 0, losses: r6(losses), closing_stock: r6(mosClose), available_to_lift: 0 });
  prevMosClose = mosClose;
}
// cumulative lifting total
let liftTot = 0;
for (const m of mos) { liftTot = r6(liftTot + m.lifting_crude); m.lifting_quantity_total = liftTot; m.available_to_lift = r6(m.opening_stock + m.prod_receipt - m.losses); }

daily.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.well_id.localeCompare(b.well_id)));
const lastWsi = daily.filter((d) => d.well_id === 'WSI-01').at(-1);
const lastCal = daily.filter((d) => d.well_id === 'CAL-01').at(-1);

const header = `// REAL production history converted from the field Excel workbooks
// (Prod Model KBE Prod Data sheet + Trend SSP WSI-01), replacing the former
// generated seed. Sources: daily per-well oil/water/gross and the KBE /
// MOS-PPSDM stock mass balance with real closings; openings are chained and
// the remaining component derived so the app mass balance always holds.
// Weather/hour/shift were not in the workbooks: neutral defaults are used and
// operators can correct them via Input Data. Data through 2026-10-31.

import type { DailyRecord, StockKbe, StockTank } from '../types';

export const REAL_FIRST_DATE = '${daily[0].date}';
`;

const body = (name, rows2, keys) =>
  `export const ${name}: ${keys}[] = [\n${rows2.map((r) => '  ' + JSON.stringify(r)).join(',\n')},\n];\n`;

fs.writeFileSync(
  '/Users/jelita/Documents/jwells-surveillance/src/lib/demo/realData.ts',
  header
    + body('REAL_DAILY', daily, 'DailyRecord') + '\n'
    + body('REAL_KBE', kbe, 'StockKbe') + '\n'
    + body('REAL_MOS', mos, 'StockTank') + '\n',
);
console.log(JSON.stringify({
  dailyRows: daily.length, wsiDays: daily.filter((d) => d.well_id === 'WSI-01').length,
  calDays: daily.filter((d) => d.well_id === 'CAL-01').length,
  first: daily[0].date, last: lastWsi.date,
  kbeRows: kbe.length, mosRows: mos.length,
  lastWsi: lastWsi, lastCal: lastCal,
  lastKbe: kbe.at(-1), lastMos: mos.at(-1),
  wsiHzSample: daily.filter((d) => d.well_id === 'WSI-01' && d.esp_hz).length,
}, null, 1));
