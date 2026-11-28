// Deterministic seed data for Demo Mode and first-run preview.
// Final day (2026-11-25) carries the real field report values; earlier days
// are generated history so charts, analysis, and the ML forecast have context.
// The Supabase schema seed (supabase_schema.sql) contains the same numbers.

import type { DailyRecord, StockKbe, StockMos, Well, Weather } from '../types';
import { seedWells } from '../wells';
import { closingStockKbe, closingStockMos } from '../calc/production';

export const REPORT_DATE = '2026-11-25';

// mulberry32: tiny deterministic PRNG so tests and first-run screens are stable.
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const round2 = (v: number): number => Math.round(v * 100) / 100;

function isoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function seedDates(days: number, endDate: string): string[] {
  const out: string[] = [];
  const end = new Date(`${endDate}T00:00:00`);
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(end);
    d.setDate(d.getDate() - i);
    out.push(isoDate(d));
  }
  return out;
}

const HISTORY_DAYS = 60;

interface WsiProfile {
  bopd0: number;
  declinePerDay: number;
  wcRatio: number;
}

const WSI: WsiProfile = { bopd0: 5.6, declinePerDay: 0.0038, wcRatio: 0.995 };

export function generateSeedWells(): Well[] {
  return seedWells.map((w) => ({ ...w, equipment: [...w.equipment] }));
}

export function generateSeedDaily(wells: Well[] = generateSeedWells()): DailyRecord[] {
  const rand = mulberry32(20261125);
  const dates = seedDates(HISTORY_DAYS, REPORT_DATE);
  const rows: DailyRecord[] = [];

  dates.forEach((date, i) => {
    const isReportDay = date === REPORT_DATE;
    const t = i; // day index, 0 = oldest

    // --- WSI-01: continuous ESP, high water cut, 24 h online ---
    const wsiBopd = isReportDay
      ? 4.47
      : round2(Math.max(3.2, WSI.bopd0 * Math.exp(-WSI.declinePerDay * t) + (rand() - 0.5) * 0.3));
    // Water rate from the WC ratio so BFPD and WC stay coherent.
    const wsiBwpd = isReportDay
      ? 900.14
      : round2((wsiBopd * WSI.wcRatio) / (1 - WSI.wcRatio) + (rand() - 0.5) * 12);
    const wsiHz = isReportDay ? 53 : round2(50 + rand() * 3);
    const wsiThp = isReportDay ? 9 : round2(8 + rand() * 2.5);
    const wsiCp = isReportDay ? 20 : round2(18 + rand() * 3);
    const wsiPipAvg = isReportDay ? 236 : round2(228 + rand() * 10);
    const wsiPipLast = isReportDay ? 233 : round2(wsiPipAvg - rand() * 6);
    const wsiWfl = isReportDay ? 205 : round2(190 + rand() * 25);
    const wsiSfl = isReportDay ? 128 : round2(120 + rand() * 15);
    const weatherWsi: Weather = pickWeather(rand, isReportDay, 'cerah');
    rows.push({
      well_id: 'WSI-01',
      date,
      hour: '06:00',
      shift: 'pagi',
      ambient_temp_c: isReportDay ? 30 : round2(27 + rand() * 6),
      weather: weatherWsi,
      bopd: wsiBopd,
      bwpd: wsiBwpd,
      online_hours: isReportDay ? 24 : 24,
      status: 'production',
      thp_psi: wsiThp,
      cp_psi: wsiCp,
      pip_avg_psi: wsiPipAvg,
      pip_last_psi: wsiPipLast,
      pdp_psi: isReportDay ? 296 : round2(280 + rand() * 25),
      flowline_psi: isReportDay ? 38 : round2(33 + rand() * 8),
      esp_hz: wsiHz,
      spm: null,
      stroke_length_m: null,
      op_mode: 'normal',
      sfl_m: wsiSfl,
      wfl_m: wsiWfl,
    });

    // --- CAL-01: intermittent SRP, 0% water cut, ~3 h online ---
    const calBopd = isReportDay ? 25.08 : round2(Math.max(14, 28 - t * 0.045 + (rand() - 0.5) * 2.4));
    const calHours = isReportDay ? 3 : round2(2.5 + rand() * 1.5);
    const calThp = isReportDay ? 0 : round2(rand() * 3);
    const calCp = isReportDay ? 0 : round2(rand() * 2);
    const calSpm = isReportDay ? 7 : Math.round(6 + rand() * 2);
    const calWfl = isReportDay ? 280 : round2(255 + rand() * 35);
    const calSfl = isReportDay ? 110 : round2(95 + rand() * 20);
    const weatherCal: Weather = pickWeather(rand, isReportDay, 'berawan');
    rows.push({
      well_id: 'CAL-01',
      date,
      hour: '14:00',
      shift: 'siang',
      ambient_temp_c: isReportDay ? 31 : round2(28 + rand() * 6),
      weather: weatherCal,
      bopd: calBopd,
      bwpd: isReportDay ? 0 : round2(rand() * 0.4),
      online_hours: calHours,
      status: 'production',
      thp_psi: calThp,
      cp_psi: calCp,
      pip_avg_psi: null,
      pip_last_psi: null,
      pdp_psi: null,
      flowline_psi: isReportDay ? 0 : round2(rand() * 4),
      esp_hz: null,
      spm: calSpm,
      stroke_length_m: isReportDay ? 1.5 : round2(1.2 + rand() * 0.6),
      op_mode: 'open_shut',
      sfl_m: calSfl,
      wfl_m: calWfl,
    });
  });

  void wells;
  return rows;
}

function pickWeather(rand: () => number, isReportDay: boolean, reportDay: Weather): Weather {
  if (isReportDay) return reportDay;
  const r = rand();
  if (r < 0.45) return 'cerah';
  if (r < 0.75) return 'berawan';
  if (r < 0.92) return 'hujan_ringan';
  return 'hujan_lebat';
}

export function generateSeedStocks(daily: DailyRecord[] = generateSeedDaily()): {
  kbe: StockKbe[];
  mos: StockMos[];
} {
  const rand = mulberry32(882026);
  const dates = seedDates(HISTORY_DAYS, REPORT_DATE);
  const kbe: StockKbe[] = [];
  const mos: StockMos[] = [];

  let kbeOpening = 350;
  let mosOpening = 2700;
  let mosLiftingTotal = 0;

  dates.forEach((date) => {
    const dayProd = daily
      .filter((r) => r.date === date)
      .reduce((acc, r) => acc + r.bopd, 0);
    const production = round2(dayProd);
    const transfer = rand() < 0.1 ? 100 : 0;
    const kbeRow: StockKbe = {
      date,
      opening_stock: round2(kbeOpening),
      oil_production: production,
      crude_transfer: transfer,
      closing_stock: 0,
    };
    kbeRow.closing_stock = round2(closingStockKbe(kbeRow));
    kbe.push(kbeRow);
    kbeOpening = kbeRow.closing_stock;

    const lifting = rand() < 0.07 ? 250 : 0;
    const losses = round2(rand() * 0.4);
    mosLiftingTotal = round2(mosLiftingTotal + lifting);
    const mosRow: StockMos = {
      date,
      opening_stock: round2(mosOpening),
      prod_receipt: production,
      lifting_crude: lifting,
      lifting_quantity_total: mosLiftingTotal,
      losses,
      closing_stock: 0,
      available_to_lift: 0,
    };
    mosRow.closing_stock = round2(closingStockMos(mosRow));
    mosRow.available_to_lift = round2(mosRow.opening_stock + mosRow.prod_receipt - mosRow.losses);
    mos.push(mosRow);
    mosOpening = mosRow.closing_stock;
  });

  return { kbe, mos };
}
