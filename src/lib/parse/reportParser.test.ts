import { describe, expect, it } from 'vitest';
import { parseReportText, SAMPLE_REPORT } from './reportParser';

describe('Quick Paste report parser', () => {
  it('parses the KBE Production 25 Nov 2026 sample', () => {
    const res = parseReportText(SAMPLE_REPORT);
    expect(res.wellHint).toBe('WSI-01');
    expect(res.date).toBe('2026-11-25');
    expect(res.daily.bopd).toBeCloseTo(4.47, 5);
    expect(res.daily.bwpd).toBeCloseTo(900.14, 5);
    expect(res.daily.thp_psi).toBe(9);
    expect(res.daily.cp_psi).toBe(20);
    expect(res.daily.pip_avg_psi).toBe(236);
    expect(res.daily.pip_last_psi).toBe(233);
    expect(res.daily.pdp_psi).toBe(296);
    expect(res.daily.flowline_psi).toBe(38);
    expect(res.daily.esp_hz).toBe(53);
    expect(res.daily.online_hours).toBe(24);
    expect(res.daily.sfl_m).toBe(128);
    expect(res.daily.wfl_m).toBe(205);
    expect(res.daily.shift).toBe('pagi');
    expect(res.daily.weather).toBe('cerah');
    expect(res.daily.ambient_temp_c).toBe(30);
    expect(res.kbe.opening_stock).toBeCloseTo(1152.4, 5);
    expect(res.kbe.oil_production).toBeCloseTo(29.55, 5);
    expect(res.kbe.crude_transfer).toBe(0);
    // The second "Opening Stock" in one report goes to the MOS section
    expect(res.mos.opening_stock).toBeCloseTo(2940.1, 5);
    expect(res.mos.prod_receipt).toBeCloseTo(29.55, 5);
    expect(res.mos.lifting_crude).toBe(0);
    expect(res.mos.losses).toBeCloseTo(0.2, 5);
    // CPA Mudi section (explicit cpa-prefixed labels)
    expect(res.cpa.opening_stock).toBeCloseTo(810, 5);
    expect(res.cpa.prod_receipt).toBe(0);
    expect(res.cpa.losses).toBeCloseTo(0.05, 5);
  });

  it('never imports computed fields (BFPD / Water Cut lines are skipped)', () => {
    const res = parseReportText('BOPD: 4.47\nBFPD: 904.61\nWater Cut: 99.5%\nTHP: 9 Psi');
    expect(res.daily.bopd).toBeCloseTo(4.47, 5);
    expect(res.daily.thp_psi).toBe(9);
    expect(JSON.stringify(res.daily)).not.toContain('904.61');
    expect(JSON.stringify(res.daily)).not.toContain('"wc');
  });

  it('reads Indonesian number formats (1.250,50) and dates (25 November 2026)', () => {
    const res = parseReportText('Laporan 25 November 2026\nOil Rate: 1.250,50\nWater Rate: 25.000');
    expect(res.date).toBe('2026-11-25');
    expect(res.daily.bopd).toBeCloseTo(1250.5, 3);
    // 25.000: dot + 3 digits -> thousands
    expect(res.daily.bwpd).toBeCloseTo(25000, 3);
  });

  it('reads English number formats and month names', () => {
    const res = parseReportText('KBE Production November 25, 2026\nOil Rate: 1,250.50 bopd');
    expect(res.daily.bopd).toBeCloseTo(1250.5, 3);
  });

  it('maps shift/weather/status labels in both languages', () => {
    const res = parseReportText('Shift: Night\nWeather: Heavy Rain\nWell Status: Production\nMode: Rocking');
    expect(res.daily.shift).toBe('malam');
    expect(res.daily.weather).toBe('hujan_lebat');
    expect(res.daily.status).toBe('production');
    expect(res.daily.op_mode).toBe('rocking');
  });

  it('reports unmatched lines instead of failing silently', () => {
    const res = parseReportText('Random garbage line\nBOPD: 4.47');
    expect(res.daily.bopd).toBeCloseTo(4.47, 5);
    expect(res.unmatched).toHaveLength(1);
  });
});
