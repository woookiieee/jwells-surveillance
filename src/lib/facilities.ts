// Storage / lifting facilities that receive crude from SPU KBE. Each facility
// has its own table and its own mass balance (closing = opening + receipt -
// lifting - losses), so the stocks of two facilities never mix.

import type { FacilityKey } from './types';

export interface Facility {
  key: FacilityKey;
  table: string;
  snapshotKey: 'mos' | 'cpa';
  nameKey: 'mosName' | 'cpaName';
  titleKey: 'mosTitle' | 'cpaTitle';
}

export const FACILITIES: Facility[] = [
  { key: 'mos', table: 'stock_mos', snapshotKey: 'mos', nameKey: 'mosName', titleKey: 'mosTitle' },
  { key: 'cpa', table: 'stock_cpa', snapshotKey: 'cpa', nameKey: 'cpaName', titleKey: 'cpaTitle' },
];

export const facilityByKey = (key: FacilityKey): Facility =>
  FACILITIES.find((f) => f.key === key) as Facility;
