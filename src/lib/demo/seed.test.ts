// Seed data must reproduce the 25 Nov 2026 field report exactly and keep the
// stock mass balance chain consistent day over day.

import { describe, expect, it } from 'vitest';
import { REPORT_DATE, generateSeedDaily, generateSeedStocks, generateSeedWells, seedDates } from './seed';
import { grossFluid, waterCut } from '../calc/production';

describe('seed data', () => {
  it('uses a 60-day history ending on the report date', () => {
    const dates = seedDates(60, REPORT_DATE);
    expect(dates).toHaveLength(60);
    expect(dates[dates.length - 1]).toBe('2026-11-25');
  });

  it('matches the WSI-01 report values on 2026-11-25', () => {
    const daily = generateSeedDaily();
    const wsi = daily.find((r) => r.well_id === 'WSI-01' && r.date === REPORT_DATE);
    expect(wsi).toBeDefined();
    if (!wsi) return;
    expect(wsi.bopd).toBeCloseTo(4.47, 5);
    expect(wsi.bwpd).toBeCloseTo(900.14, 5);
    expect(waterCut(wsi.bopd, wsi.bwpd)).toBeCloseTo(99.5, 1);
    expect(grossFluid(wsi.bopd, wsi.bwpd)).toBeCloseTo(904.61, 5);
    expect(wsi.thp_psi).toBe(9);
    expect(wsi.cp_psi).toBe(20);
    expect(wsi.pip_avg_psi).toBe(236);
    expect(wsi.pip_last_psi).toBe(233);
    expect(wsi.esp_hz).toBe(53);
    expect(wsi.online_hours).toBe(24);
  });

  it('matches the CAL-01 report values on 2026-11-25', () => {
    const daily = generateSeedDaily();
    const cal = daily.find((r) => r.well_id === 'CAL-01' && r.date === REPORT_DATE);
    expect(cal).toBeDefined();
    if (!cal) return;
    expect(cal.bopd).toBeCloseTo(25.08, 5);
    expect(cal.bwpd).toBe(0);
    expect(cal.online_hours).toBe(3);
    expect(cal.thp_psi).toBe(0);
    expect(cal.cp_psi).toBe(0);
    expect(cal.op_mode).toBe('open_shut');
  });

  it('keeps the stock mass balance chain consistent (opening follows closing)', () => {
    const { kbe, mos } = generateSeedStocks();
    for (let i = 1; i < kbe.length; i++) {
      expect(kbe[i].opening_stock).toBeCloseTo(kbe[i - 1].closing_stock, 5);
    }
    for (let i = 1; i < mos.length; i++) {
      expect(mos[i].opening_stock).toBeCloseTo(mos[i - 1].closing_stock, 5);
    }
    for (const row of kbe) {
      expect(row.closing_stock).toBeCloseTo(row.opening_stock + row.oil_production - row.crude_transfer, 5);
    }
    for (const row of mos) {
      expect(row.closing_stock).toBeCloseTo(row.opening_stock + row.prod_receipt - row.lifting_crude - row.losses, 5);
    }
  });

  it('seeds the two known wells with ~650 m shallow depth', () => {
    const wells = generateSeedWells();
    expect(wells.map((w) => w.id).sort()).toEqual(['CAL-01', 'WSI-01']);
    for (const w of wells) {
      expect(w.depth_m).toBe(650);
      expect(w.depth_class).toBe('shallow');
    }
    expect(wells.find((w) => w.id === 'WSI-01')?.lift_type).toBe('esp');
    expect(wells.find((w) => w.id === 'CAL-01')?.lift_type).toBe('srp');
  });
});
