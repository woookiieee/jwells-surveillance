// Re-run when the field sends updated workbooks: put the Excel files in
// tmp-data/ (workspace root), then: node scripts/convert-real-data.mjs
// It regenerates src/lib/demo/realData.ts (real history replaces the seed).
//
// Sources (December 2026 upload):
//   1. 2026__Lap_Har_Prod_KBE November.xlsx  'PRODUKSI'  -> daily per-well
//      oil/water (the production team's actual daily report) through 2026-12-01
//   2. Trend SSP WSI-01 2026.xlsx            all sheets   -> WSI intake (PIP),
//      CP, Hz, liquid level (the 2025 year file; monthly sheets merged)
//   3. Prod Model KBE v.10.2026-2.xlsm       'Prod Data'  -> KBE / MOS stock
//      chains with real closings (through the last entered day)
//   4. Monitoring SSP CAL-01 JUL-SEP 2026.xlsx -> EMPTY file (sheetData is
//      blank / workbook has a [trash] entry), so CAL-01 has no measured PIP;
//      noted in the header and left to the sonolog estimate.
// The previous realData trend days (2026 Jan-Oct) are preserved: the new
// workbook supersedes a date only when it carries values for it.

import * as XLSX from '/Users/jelita/Documents/jwells-surveillance/node_modules/xlsx/xlsx.mjs';
import * as fs from 'node:fs';
XLSX.set_fs(fs);

const serialToIso = (s) => {
  const d = new Date(Date.UTC(1899, 11, 30) + s * 86400000);
  return d.toISOString().slice(0, 10);
};
const r6 = (v) => Math.round(v * 1e6) / 1e6;
const num = (v) => (String(v).trim() !== '' && Number.isFinite(Number(v)) ? r6(Number(v)) : null);

// --- 1. NEW trend workbook: merge every sheet by date serial --------------
const trendWb = XLSX.readFile('Trend SSP WSI-01 2026.xlsx');
const trendNew = new Map();
for (const sn of Object.keys(trendWb.Sheets)) {
  const rows = XLSX.utils.sheet_to_json(trendWb.Sheets[sn], { header: 1, defval: '' });
  for (const r of rows) {
    const s = Number(r[0]);
    if (!Number.isFinite(s) || s < 40000) continue;
    const rec = {
      // A recorded 0 Psia means the well/gauge was down, not a real intake
      // pressure (user feedback: PIP must never be 0) -> store null.
      pip: num(r[1]) === null || num(r[1]) === 0 ? null : num(r[1]),
      cp: num(r[2]),
      hz: num(r[3]),
      wfl: num(r[6]) ?? null,
    };
    const prev = trendNew.get(s) ?? {};
    // Some sheets carry only the rate columns, others also the liquid level.
    trendNew.set(s, {
      pip: rec.pip ?? prev.pip ?? null,
      cp: rec.cp ?? prev.cp ?? null,
      hz: rec.hz ?? prev.hz ?? null,
      wfl: rec.wfl ?? prev.wfl ?? null,
    });
  }
}

// --- 2. OLD realData: keep 2026 trend days the new workbook lacks ---------
const oldSrc = fs.readFileSync(
  '/Users/jelita/Documents/jwells-surveillance/src/lib/demo/realData.ts',
  'utf8',
);
const trendOld = new Map();
const rowRe = /\{"well_id":"WSI-01","date":"(\d{4}-\d{2}-\d{2})"[^}]*?"pip_avg_psi":(-?[\d.]+|null),"pip_last_psi":(-?[\d.]+|null)[^}]*?"esp_hz":(-?[\d.]+|null)[^}]*?"wfl_m":(-?[\d.]+|null)/g;
for (const m of oldSrc.matchAll(rowRe)) {
  trendOld.set(m[1], {
    pip: m[2] === 'null' ? null : Number(m[2]),
    cpOld: null,
    hz: m[4] === 'null' ? null : Number(m[4]),
    wfl: m[5] === 'null' ? null : Number(m[5]),
  });
}

const trend = new Map();
// New workbook wins for dates it carries; old realData fills the rest (2026).
for (const [serial, n] of trendNew) {
  const iso = serialToIso(serial);
  const o = trendOld.get(iso) ?? {};
  trend.set(iso, {
    pip: n.pip ?? o.pip ?? null,
    cp: n.cp ?? null, // CP comes only from the new workbook
    hz: n.hz ?? o.hz ?? null,
    wfl: n.wfl ?? o.wfl ?? null,
  });
}
for (const [iso, o] of trendOld) {
  if (!trend.has(iso)) {
    trend.set(iso, { pip: o.pip, cp: null, hz: o.hz, wfl: o.wfl });
  }
}
// Final guard: a 0 (or negative) intake is "well/gauge down", never a real
// reading (user feedback: PIP must not be 0).
for (const v of trend.values()) {
  if (v.pip !== null && v.pip <= 0) v.pip = null;
}

// --- 3. CAL-01 SSP monitoring (Juli-September 2026): one sheet per day,
// hourly rows. Columns (row 11): TIME, STATUS, VSD Freq(Hz), AMP, VOLT,
// Intake Press (psia), Intake Temp, Motor Temp, TP (Psi), CP (Psi), R/S/T
// Amp, BFPD, BOPD, WC. "-" means no reading that hour.
const calMonFiles = [
  ['7. Monitoring SSP CAL-01 Bulan Juli 26 - By PE KBE.xlsx', '07'],
  ['8. Monitoring SSP CAL -01 Bulan Agustus 26.xlsx', '08'],
  ['9. Monitoring SSP CAL -01 Bulan September 26.xlsx', '09'],
];
const cellNum = (v) => (String(v).trim() === '' || String(v).trim() === '-' ? null : (Number.isFinite(Number(v)) ? r6(Number(v)) : null));
const calMon = new Map(); // '2026-MM-DD' -> averaged daily readings
for (const [f, mm] of calMonFiles) {
  const wb2 = XLSX.readFile(f);
  for (const sn of Object.keys(wb2.Sheets)) {
    if (sn.includes('detailed')) continue;
    const day = Number(sn);
    if (!Number.isFinite(day) || day < 1 || day > 31) continue;
    const date = `2026-${mm}-${String(day).padStart(2, '0')}`;
    const rows2 = XLSX.utils.sheet_to_json(wb2.Sheets[sn], { header: 1, defval: '' });
    const acc = { pip: [], cp: [], thp: [], hz: [] };
    for (const r of rows2.slice(12)) {
      const pip = cellNum(r[6]);
      const cp = cellNum(r[10]);
      const tp = cellNum(r[9]);
      const hz = cellNum(r[3]);
      if (pip !== null && pip > 0) acc.pip.push(pip);
      if (cp !== null) acc.cp.push(cp);
      if (tp !== null) acc.thp.push(tp);
      if (hz !== null && hz > 0) acc.hz.push(hz);
    }
    const mean = (a) => (a.length ? r6(a.reduce((x, y) => x + y, 0) / a.length) : null);
    if (acc.pip.length || acc.cp.length || acc.thp.length || acc.hz.length) {
      calMon.set(date, {
        pipAvg: mean(acc.pip),
        pipLast: acc.pip.length ? acc.pip[acc.pip.length - 1] : null,
        cp: mean(acc.cp),
        thp: mean(acc.thp),
        hz: mean(acc.hz),
        pipHours: acc.pip.length,
      });
    }
  }
}

// --- 4. Lap Harian PRODUKSI: daily per-well actuals -----------------------
const lh = XLSX.readFile('2026__Lap_Har_Prod_KBE November.xlsx');
const prodRows = XLSX.utils.sheet_to_json(lh.Sheets['PRODUKSI'], { header: 1, defval: '' });

const daily = [];
for (const r of prodRows.slice(4)) {
  const s = Number(r[0]);
  if (!Number.isFinite(s) || s < 40000) continue;
  const date = serialToIso(s);
  const t = trend.get(date) ?? {};

  const wsiOil = Number(r[1]) || 0;
  const wsiWater = Number(r[2]) || 0;
  if (wsiOil > 0 || wsiWater > 0) {
    daily.push({
      well_id: 'WSI-01', date, hour: '06:00', shift: 'pagi', ambient_temp_c: 30, weather: 'cerah',
      bopd: r6(wsiOil), bwpd: r6(wsiWater), online_hours: 24, status: 'production',
      thp_psi: 0, cp_psi: t.cp ?? 0,
      pip_avg_psi: t.pip ?? null, pip_last_psi: null, pdp_psi: null, flowline_psi: null,
      esp_hz: t.hz ?? null, spm: null, stroke_length_m: null, op_mode: 'normal',
      sfl_m: null, wfl_m: t.wfl ?? null,
    });
  }

  const calOil = Number(r[9]) || 0;
  const calWater = Number(r[10]) || 0;
  if (calOil > 0 || calWater > 0) {
    // SSP monitoring (when present) carries the day's PIP/TP/CP/Hz averages.
    const cm = calMon.get(date) ?? {};
    daily.push({
      well_id: 'CAL-01', date, hour: '06:00', shift: 'pagi', ambient_temp_c: 30, weather: 'cerah',
      bopd: r6(calOil), bwpd: r6(calWater), online_hours: 24, status: 'production',
      thp_psi: cm.thp ?? 0, cp_psi: cm.cp ?? 0,
      pip_avg_psi: cm.pipAvg ?? null, pip_last_psi: cm.pipLast ?? null, pdp_psi: null, flowline_psi: null,
      esp_hz: cm.hz ?? null, spm: null, stroke_length_m: null, op_mode: 'normal',
      sfl_m: null, wfl_m: null,
    });
  }
}

// --- 5. Stock chains from Prod Model (unchanged layout) -------------------
const wb = XLSX.readFile('Prod Model KBE v.10.2026-2.xlsm');
const rows = XLSX.utils.sheet_to_json(wb.Sheets['Prod Data'], { header: 1, defval: '' });
const entered = rows.slice(4).filter((r) => r[4] === 'Yes' && Number.isFinite(Number(r[0])));

const kbe = [];
const mos = [];
let prevKbeClose = null;
let prevMosClose = null;
for (const r of entered) {
  const date = serialToIso(Number(r[0]));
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
let liftTot = 0;
for (const m of mos) { liftTot = r6(liftTot + m.lifting_crude); m.lifting_quantity_total = liftTot; m.available_to_lift = r6(m.opening_stock + m.prod_receipt - m.losses); }

daily.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.well_id.localeCompare(b.well_id)));
const lastWsi = daily.filter((d) => d.well_id === 'WSI-01').at(-1);
const lastCal = daily.filter((d) => d.well_id === 'CAL-01').at(-1);
const wsiAll = daily.filter((d) => d.well_id === 'WSI-01');
const calAll = daily.filter((d) => d.well_id === 'CAL-01');
const pipDays = wsiAll.filter((d) => d.pip_avg_psi !== null).length;

const header = `// REAL production history converted from the production team's Excel workbooks
// (scripts/convert-real-data.mjs). Sources:
//   - 2026__Lap_Har_Prod_KBE November.xlsx 'PRODUKSI': daily per-well
//     oil/water actuals, 2024-12-12 through ${lastWsi.date}.
//   - Trend SSP WSI-01 2026.xlsx (all sheets merged): WSI-01 Intake Press
//     (PIP, reported Psia and kept in Psi per field convention), CP, ESP Hz,
//     liquid level. 2026 trend days from the previous upload are preserved.
//   - Prod Model KBE v.10.2026-2.xlsm 'Prod Data': KBE / MOS-PPSDM stock with
//     real closings through ${kbe.at(-1).date}; openings chained and the odd
//     component derived so the app mass balance always holds.
//   - Monitoring SSP CAL-01 (Juli/Agustus/September 26, three workbooks,
//     one sheet per day): CAL-01 hourly PIP (psia), TP, CP and VSD Hz; the
//     day stores the averages plus the last intake reading. CAL-01 ran an
//     SSP (ESP) from its 16 Juli 2026 start-up, intake at 457.93 m.
// Weather/hour/shift were not in the workbooks: neutral defaults, operator-
// editable via Input Data.

import type { DailyRecord, StockKbe, StockTank } from '../types';

// Bump when the converted dataset changes shape/values; Demo Mode browsers
// reseed automatically when their stored copy carries an older version.
export const REAL_DATA_VERSION = 'real-${lastWsi.date}-v3';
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
  dailyRows: daily.length,
  wsiDays: wsiAll.length, calDays: calAll.length,
  first: daily[0].date, lastWsi: lastWsi.date, lastCal: lastCal.date,
  calFirst: calAll[0]?.date,
  pipDays: pipDays,
  hzDays: wsiAll.filter((d) => d.esp_hz !== null).length,
  wflDays: wsiAll.filter((d) => d.wfl_m !== null).length,
  lastWsiRow: lastWsi, lastCalRow: lastCal,
  kbeRows: kbe.length, mosRows: mos.length,
  lastKbe: kbe.at(-1), lastMos: mos.at(-1),
}, null, 1));
