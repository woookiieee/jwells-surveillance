// Seed = REAL history converted from the field Excel workbooks (realData.ts).
// Checks: coverage, the real last-day values, mass-balance chains, and wells.

import { describe, expect, it } from 'vitest';
import { REPORT_DATE, generateSeedDaily, generateSeedStocks, generateSeedWells } from './seed';
import { grossFluid, waterCut } from '../calc/production';

describe('real seed data', () => {
  it('spans the real production history ending 2026-10-11', () => {
    const daily = generateSeedDaily();
    expect(REPORT_DATE).toBe('2026-10-11');
    expect(daily[0].date).toBe('2024-12-12');
    expect(daily.at(-1)!.date).toBe('2026-10-11');
    const wsiDays = daily.filter((r) => r.well_id === 'WSI-01');
    const calDays = daily.filter((r) => r.well_id === 'CAL-01');
    expect(wsiDays.length).toBeGreaterThan(600);
    expect(calDays.length).toBeGreaterThan(90);
    expect(calDays[0].date).toBe('2026-07-06'); // CAL-01 first production
  });

  it('carries the real last-day values (2026-10-11)', () => {
    const daily = generateSeedDaily();
    const wsi = daily.find((r) => r.well_id === 'WSI-01' && r.date === REPORT_DATE)!;
    const cal = daily.find((r) => r.well_id === 'CAL-01' && r.date === REPORT_DATE)!;
    expect(wsi.bopd).toBeCloseTo(7.144, 3);
    expect(wsi.bwpd).toBeCloseTo(910.86, 3);
    expect(waterCut(wsi.bopd, wsi.bwpd)).toBeCloseTo(99.2, 1);
    expect(grossFluid(wsi.bopd, wsi.bwpd)).toBeCloseTo(918.004, 3);
    expect(cal.bopd).toBeCloseTo(24.183, 3);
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

  it('seeds WSI-01 as ESP and CAL-01 as natural flow', () => {
    const wells = generateSeedWells();
    expect(wells.find((w) => w.id === 'WSI-01')?.lift_type).toBe('esp');
    expect(wells.find((w) => w.id === 'CAL-01')?.lift_type).toBe('nf');
  });

  it('has WSI pump telemetry (Hz / PIP) on trend-covered days', () => {
    const daily = generateSeedDaily();
    const withHz = daily.filter((r) => r.well_id === 'WSI-01' && r.esp_hz !== null);
    const withPip = daily.filter((r) => r.well_id === 'WSI-01' && r.pip_avg_psi !== null);
    expect(withHz.length).toBeGreaterThan(250);
    expect(withPip.length).toBeGreaterThan(250);
  });
});
