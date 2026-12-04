// Seed = REAL history converted from the production team's Excel workbooks
// (realData.ts). Checks: coverage, the real last-day values, mass-balance
// chains, PIP telemetry coverage, and wells.

import { describe, expect, it } from 'vitest';
import { REPORT_DATE, generateSeedDaily, generateSeedStocks, generateSeedWells } from './seed';
import { grossFluid, waterCut } from '../calc/production';

describe('real seed data', () => {
  it('spans the real production history through 2026-12-01', () => {
    const daily = generateSeedDaily();
    expect(REPORT_DATE).toBe('2026-12-01');
    expect(daily[0].date).toBe('2024-12-12');
    const wsiDays = daily.filter((r) => r.well_id === 'WSI-01');
    const calDays = daily.filter((r) => r.well_id === 'CAL-01');
    expect(wsiDays.length).toBeGreaterThan(650);
    expect(calDays.length).toBeGreaterThan(140);
    expect(calDays[0].date).toBe('2026-07-06'); // CAL-01 first production
  });

  it('carries the real last-day values (2026-12-01, Lap Harian KBE)', () => {
    const daily = generateSeedDaily();
    const wsi = daily.find((r) => r.well_id === 'WSI-01' && r.date === REPORT_DATE)!;
    const cal = daily.find((r) => r.well_id === 'CAL-01' && r.date === REPORT_DATE)!;
    expect(wsi.bopd).toBeCloseTo(4.019, 3);
    expect(wsi.bwpd).toBeCloseTo(896.126, 3);
    expect(waterCut(wsi.bopd, wsi.bwpd)).toBeCloseTo(99.6, 1);
    expect(grossFluid(wsi.bopd, wsi.bwpd)).toBeCloseTo(900.145, 3);
    expect(cal.bopd).toBeCloseTo(20.6, 3);
    expect(cal.bwpd).toBe(0);
  });

  it('keeps both stock mass-balance chains consistent (real closings)', () => {
    const { kbe, mos } = generateSeedStocks();
    expect(kbe.length).toBeGreaterThan(600);
    for (let i = 1; i < kbe.length; i++) {
      expect(kbe[i].opening_stock).toBeCloseTo(kbe[i - 1].closing_stock, 6);
    }
    for (const row of kbe) {
      expect(row.closing_stock).toBeCloseTo(row.opening_stock + row.oil_production - row.crude_transfer, 6);
    }
    for (const row of mos) {
      expect(row.closing_stock).toBeCloseTo(row.opening_stock + row.prod_receipt - row.lifting_crude - row.losses, 6);
    }
    // CPA Mudi has no history in the workbooks yet.
    expect(generateSeedStocks().cpa).toEqual([]);
  });

  it('seeds WSI-01 as ESP and CAL-01 as SSP (pump start-up 16 Juli 2026)', () => {
    const wells = generateSeedWells();
    expect(wells.find((w) => w.id === 'WSI-01')?.lift_type).toBe('esp');
    expect(wells.find((w) => w.id === 'CAL-01')?.lift_type).toBe('ssp');
  });

  it('has WSI pump telemetry (Hz / PIP / WFL) on trend-covered days', () => {
    const daily = generateSeedDaily();
    const withHz = daily.filter((r) => r.well_id === 'WSI-01' && r.esp_hz !== null);
    const withPip = daily.filter((r) => r.well_id === 'WSI-01' && r.pip_avg_psi !== null);
    const withWfl = daily.filter((r) => r.well_id === 'WSI-01' && r.wfl_m !== null);
    expect(withHz.length).toBeGreaterThan(300);
    expect(withPip.length).toBeGreaterThan(300);
    expect(withWfl.length).toBeGreaterThan(300);
    // PIP is real measured data, never a fake 0.
    expect(withPip.every((r) => (r.pip_avg_psi ?? 0) > 0)).toBe(true);
  });
});
