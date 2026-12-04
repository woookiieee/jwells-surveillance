// Simulation engine tests: synthetic wells with a known answer, so the test
// can check the number, not just that something runs.

import { describe, expect, it } from 'vitest';
import type { DailyRecord, Well } from '../types';
import { simulate, wellContext, defaultValues, wellRows } from './engine';
import { methodById, METHODS } from './methods';
import { trainWell } from '../ml/train';

const seedWells: Well[] = [
  {
    id: 'ESP-T',
    location: 'Test',
    latitude: 0,
    longitude: 0,
    depth_m: 650,
    depth_class: 'shallow',
    lift_type: 'esp',
    pump_depth_m: 600,
    fluid_gradient_psi_per_m: 0.098,
    equipment: [],
    gauge_classes: { thp: 'low', cp: 'low', pip: 'medium', pdp: 'medium', flowline: 'low' },
    created_at: '',
  },
  {
    id: 'SRP-T',
    location: 'Test',
    latitude: 0,
    longitude: 0,
    depth_m: 650,
    depth_class: 'shallow',
    lift_type: 'ssp',
    pump_depth_m: 600,
    fluid_gradient_psi_per_m: 0.098,
    equipment: [],
    gauge_classes: { thp: 'low', cp: 'low', pip: 'low', pdp: 'low', flowline: 'low' },
    created_at: '',
  },
];

function iso(i: number): string {
  const d = new Date('2026-01-01T00:00:00');
  d.setDate(d.getDate() + i);
  return d.toISOString().slice(0, 10);
}

// ESP well: bopd = 10 + 0.2 * hz, so the regression answer is exact.
// SRP well: intermittent, 3 h/day, spm 7, stroke 1.5.
function makeRows(): DailyRecord[] {
  const rows: DailyRecord[] = [];
  for (let i = 0; i < 40; i++) {
    const hz = 40 + (i % 21); // 40..60 repeating: real variance
    rows.push({
      well_id: 'ESP-T',
      date: iso(i),
      hour: '06:00',
      shift: 'pagi',
      ambient_temp_c: 30,
      weather: 'cerah',
      bopd: 10 + 0.2 * hz,
      bwpd: 1900 - 0.2 * hz, // WC ~99%, total 1910
      online_hours: 24,
      status: 'production',
      thp_psi: 9,
      cp_psi: 20,
      pip_avg_psi: 236,
      pip_last_psi: 236,
      pdp_psi: null,
      flowline_psi: null,
      esp_hz: hz,
      spm: null,
      stroke_length_m: null,
      op_mode: 'normal',
      sfl_m: null,
      wfl_m: 205,
    });
    rows.push({
      well_id: 'SRP-T',
      date: iso(i),
      hour: '14:00',
      shift: 'siang',
      ambient_temp_c: 30,
      weather: 'berawan',
      bopd: 20,
      bwpd: 0,
      online_hours: 3,
      status: 'production',
      thp_psi: 0,
      cp_psi: 0,
      pip_avg_psi: null,
      pip_last_psi: null,
      pdp_psi: null,
      flowline_psi: 0,
      esp_hz: null,
      spm: 7,
      stroke_length_m: 1.5,
      op_mode: 'open_shut',
      sfl_m: null,
      wfl_m: 280,
    });
  }
  return rows;
}

describe('simulation engine', () => {
  const rows = makeRows();
  const esp = seedWells[0];
  const srp = seedWells[1];
  const espModels = trainWell(wellRows('ESP-T', rows));
  const srpModels = trainWell(wellRows('SRP-T', rows));

  it('answers an ESP frequency what-if with the regression model (hz 40..60 data)', () => {
    const method = methodById('esp_frequency');
    const ctx = wellContext(esp, rows)!;
    const values = defaultValues(method, ctx);
    values.hz = 60; // latest hz is 58 (i=39): model answer (10+0.2*60)/(10+0.2*58) = 22/21.6
    const out = simulate({ well: esp, rows, models: espModels, methodId: 'esp_frequency', values, horizon: 30 });
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.baseline.kind).toBe('arps');
    expect(out.factor).toBeCloseTo(22 / 21.6, 3);
    expect(out.notes.some((n) => n.key === 'basis_regression')).toBe(true);
    expect(out.notes.some((n) => n.key === 'extrapolation')).toBe(false);
    // hz 70 is above the historical max of 60 -> extrapolation note
    values.hz = 70;
    const out2 = simulate({ well: esp, rows, models: espModels, methodId: 'esp_frequency', values, horizon: 7 });
    expect(out2.ok && out2.notes.some((n) => n.key === 'extrapolation')).toBe(true);
  });

  it('blocks methods that do not fit the well', () => {
    const srpOnEsp = simulate({ well: esp, rows, models: espModels, methodId: 'ssp_pump', values: { spm: 8, stroke: 1.5 } as never, horizon: 7 });
    expect(srpOnEsp.ok).toBe(false);
    expect(srpOnEsp.ok ? null : srpOnEsp.block).toBe('sspOnly');
    const downtimeOnSrp = simulate({ well: srp, rows, models: srpModels, methodId: 'downtime', values: { hours: 24 } as never, horizon: 7 });
    expect(downtimeOnSrp.ok).toBe(false);
    expect(downtimeOnSrp.ok ? null : downtimeOnSrp.block).toBe('continuousOnly');
    const wso = simulate({ well: esp, rows, models: espModels, methodId: 'water_shutoff', values: { wcTarget: 98, gross: 1910 } as never, horizon: 30 });
    expect(wso.ok).toBe(true); // WC ~99% -> allowed
  });

  it('computes water shut-off from mass balance', () => {
    const ctx = wellContext(esp, rows)!;
    const values = defaultValues(methodById('water_shutoff'), ctx);
    values.wcTarget = 98;
    values.gross = 1910;
    const out = simulate({ well: esp, rows, models: espModels, methodId: 'water_shutoff', values, horizon: 30 });
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    // oil: 1910 * 0.02 = 38.2 vs latest bopd 10 + 0.2 * hz(latest=59 -> 21.8)
    expect(out.factor).toBeCloseTo(38.2 / out.ctx.latest.bopd, 5);
    expect(out.waterSaved).not.toBeNull();
    expect(out.notes.some((n) => n.key === 'basis_massbalance')).toBe(true);
  });

  it('returns a constant uplift for assumption methods and computes payback', () => {
    const values = { upliftPct: 10 } as never;
    const econ = { oilPrice: 80, interventionCost: 800 };
    const out = simulate({ well: esp, rows, models: espModels, methodId: 'gas_lift', values, horizon: 7, economics: econ });
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.factor).toBeCloseTo(1.1, 5);
    expect(out.notes.some((n) => n.key === 'basis_assumption')).toBe(true);
    // daily baseline ~ (10+0.2*hz) declining slightly; delta*price crosses 800 within 7 days
    expect(out.economics?.paybackDays).not.toBeNull();
    expect(out.economics!.paybackDays! <= 7).toBe(true);
  });

  it('exposes cumulative horizons inside the requested range', () => {
    const ctx = wellContext(esp, rows)!;
    const values = defaultValues(methodById('esp_frequency'), ctx);
    values.hz = 60;
    const out = simulate({ well: esp, rows, models: espModels, methodId: 'esp_frequency', values, horizon: 30 });
    expect(out.ok && out.horizons.map((h) => h.days).join(',')).toBe('7,30');
    const out90 = simulate({ well: esp, rows, models: espModels, methodId: 'esp_frequency', values, horizon: 90 });
    expect(out90.ok && out90.horizons.map((h) => h.days).join(',')).toBe('7,30,90');
  });

  it('sensitivity shifts inputs by 10 percent', () => {
    const ctx = wellContext(esp, rows)!;
    const values = defaultValues(methodById('esp_frequency'), ctx);
    values.hz = 50;
    const out = simulate({ well: esp, rows, models: espModels, methodId: 'esp_frequency', values, horizon: 7 });
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    const sens = out.sensitivity[0];
    expect(sens.low).toBeLessThan((out.factor - 1) * 100);
    expect(sens.high).toBeGreaterThan((out.factor - 1) * 100);
  });

  it('catalogue covers every method with a model and inputs', () => {
    for (const m of METHODS) {
      expect(m.inputs.length).toBeGreaterThan(0);
      expect(m.applies).toBeTypeOf('function');
    }
  });
});
