import { describe, expect, it } from 'vitest';
import {
  availableToLift,
  closingStockKbe,
  closingStockMos,
  classifyDepth,
  deltaVsPrevious,
  exceedsGaugeClass,
  grossFluid,
  hydrostaticPsi,
  pipDeltaPsi,
  pressureClassFor,
  psiToBar,
  psiToKpa,
  submergenceM,
  waterCut,
} from './production';

describe('production formulas', () => {
  it('computes gross fluid and water cut like the field report (WSI-01)', () => {
    expect(grossFluid(4.47, 900.14)).toBeCloseTo(904.61, 5);
    // 99.5%, never 100% while BOPD > 0
    expect(waterCut(4.47, 900.14)).toBeCloseTo(99.5057, 3);
    expect(waterCut(3, 597)).toBeCloseTo(99.5, 1);
  });

  it('returns 0 water cut for shut-in wells (no NaN)', () => {
    expect(waterCut(0, 0)).toBe(0);
  });

  it('computes PIP delta as last - average', () => {
    expect(pipDeltaPsi(236, 233)).toBeCloseTo(-3, 5);
    expect(pipDeltaPsi(null, 233)).toBeNull();
    expect(pipDeltaPsi(236, null)).toBeNull();
  });

  it('computes pump submergence and hydrostatic pressure', () => {
    expect(submergenceM(600, 205)).toBeCloseTo(395, 5);
    expect(hydrostaticPsi(600, 205, 0.098)).toBeCloseTo(38.71, 2);
    expect(hydrostaticPsi(600, 700, 0.098)).toBe(0); // fluid level below pump: no negative head
  });

  it('computes closing stock from the mass balance (never typed)', () => {
    expect(closingStockKbe({ opening_stock: 1152.4, oil_production: 29.55, crude_transfer: 0 })).toBeCloseTo(1181.95, 5);
    expect(
      closingStockMos({ opening_stock: 2940.1, prod_receipt: 29.55, lifting_crude: 0, losses: 0.2 }),
    ).toBeCloseTo(2969.45, 5);
    expect(availableToLift({ opening_stock: 2940.1, prod_receipt: 29.55, losses: 0.2 })).toBeCloseTo(2969.45, 5);
  });

  it('computes deltas with absolute and percentage change', () => {
    const d = deltaVsPrevious(10, 8);
    expect(d.abs).toBeCloseTo(2, 5);
    expect(d.pct).toBeCloseTo(25, 5);
    expect(deltaVsPrevious(10, null).pct).toBeNull();
  });

  it('converts Psi to Bar and kPa', () => {
    expect(psiToBar(9)).toBeCloseTo(0.6205, 3);
    expect(psiToKpa(9)).toBeCloseTo(62.05, 2);
    expect(psiToBar(236)).toBeCloseTo(16.27, 2);
  });

  it('classifies depth per the project thresholds', () => {
    expect(classifyDepth(650)).toBe('shallow');
    expect(classifyDepth(800)).toBe('intermediate');
    expect(classifyDepth(2000)).toBe('intermediate');
    expect(classifyDepth(2001)).toBe('deep');
    expect(classifyDepth(3500)).toBe('deep');
    expect(classifyDepth(3600)).toBe('ultra_deep');
  });

  it('classifies pressure ranges per the gauge selector', () => {
    expect(pressureClassFor(9)).toBe('low');
    expect(pressureClassFor(20)).toBe('low');
    expect(pressureClassFor(236)).toBe('medium');
    expect(pressureClassFor(800)).toBe('high');
    expect(pressureClassFor(2500)).toBe('ultra_high');
  });

  it('flags THP beyond the gauge class limit (high backpressure)', () => {
    expect(exceedsGaugeClass(9, 'low')).toBe(false);
    expect(exceedsGaugeClass(60, 'low')).toBe(true);
    expect(exceedsGaugeClass(600, 'medium')).toBe(true);
    expect(exceedsGaugeClass(1500, 'high')).toBe(false);
  });
});
