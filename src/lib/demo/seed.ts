// Deterministic seed for Demo Mode and first-run preview: REAL production
// history converted from the field Excel workbooks (see realData.ts header).
// The old generated dummy history is gone; these arrays ARE the seed for both
// Demo Mode and supabase_schema.sql.

import type { DailyRecord, StockKbe, StockMos, StockTank, Well } from '../types';
import { seedWells } from '../wells';
import { REAL_DATA_VERSION, REAL_DAILY, REAL_FIRST_DATE, REAL_KBE, REAL_MOS } from './realData';

export const REPORT_DATE = REAL_DAILY[REAL_DAILY.length - 1].date;
export { REAL_FIRST_DATE as SEED_FIRST_DATE, REAL_DATA_VERSION as SEED_DATA_VERSION };

// Kept for compatibility with older callers (Backup page labels).
export function seedDates(): string[] {
  return REAL_DAILY.filter((r) => r.well_id === 'WSI-01').map((r) => r.date);
}

export function generateSeedWells(): Well[] {
  return seedWells.map((w) => ({ ...w, equipment: [...w.equipment] }));
}

export function generateSeedDaily(): DailyRecord[] {
  return REAL_DAILY.map((r) => ({ ...r }));
}

export function generateSeedStocks(): { kbe: StockKbe[]; mos: StockMos[]; cpa: StockTank[] } {
  return {
    kbe: REAL_KBE.map((r) => ({ ...r })),
    mos: REAL_MOS.map((r) => ({ ...r })),
    cpa: [], // CPA Mudi has no history in the workbooks yet
  };
}
