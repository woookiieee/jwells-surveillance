// Domain types for JWells Surveillance. Field names mirror supabase_schema.sql.

// Lift methods in use per domain owner (Dec 2026): ESP, SSP (subsurface /
// sucker-rod pump, the site's own label), and Natural Flow. There is no "SRP"
// in this field's vocabulary.
export type LiftType = 'esp' | 'ssp' | 'nf';
// What powers the well site (ESP motor, instruments): diesel genset, gas
// engine, or the PLN grid.
export type PowerSource = 'diesel' | 'gas' | 'pln';
export type WellStatus = 'production' | 'injection' | 'suspended' | 'abandoned';
export type OperationMode = 'normal' | 'rocking' | 'open_shut';
export type Shift = 'pagi' | 'siang' | 'sore' | 'malam';
export type Weather = 'cerah' | 'berawan' | 'hujan_ringan' | 'hujan_lebat';
export type DepthClass = 'shallow' | 'intermediate' | 'deep' | 'ultra_deep';
export type PressureClass = 'low' | 'medium' | 'high' | 'ultra_high';
export type EquipmentKey =
  | 'tubing'
  | 'rig'
  | 'wellhead'
  | 'gauge'
  | 'vsd'
  | 'flowmeter'
  | 'sonolog';

export interface Well {
  id: string;
  location: string;
  latitude: number;
  longitude: number;
  depth_m: number;
  depth_class: DepthClass;
  lift_type: LiftType;
  power_source?: PowerSource | null;
  pump_depth_m: number;
  fluid_gradient_psi_per_m: number;
  equipment: EquipmentKey[];
  gauge_classes: Record<GaugeParam, PressureClass>;
  created_at: string;
}

export type GaugeParam = 'thp' | 'cp' | 'pip' | 'pdp' | 'flowline';

// A pressure reading taken at a specific time during the day. Wells often
// change pressure several times a day; the daily record stores the average.
export interface GaugeReading {
  time: string; // HH:MM
  value: number; // Psi
}

export type PressureReadings = Partial<
  Record<'thp' | 'cp' | 'pip' | 'pdp' | 'flowline', GaugeReading[]>
>;

export interface DailyRecord {
  id?: string;
  well_id: string;
  date: string; // YYYY-MM-DD (local)
  hour: string; // HH:MM
  shift: Shift;
  ambient_temp_c: number;
  weather: Weather;
  bopd: number;
  bwpd: number;
  online_hours: number;
  status: WellStatus;
  thp_psi: number;
  cp_psi: number;
  pip_avg_psi: number | null;
  pip_last_psi: number | null;
  pdp_psi: number | null;
  flowline_psi: number | null;
  esp_hz: number | null;
  spm: number | null;
  stroke_length_m: number | null;
  op_mode: OperationMode;
  sfl_m: number | null;
  wfl_m: number | null;
  pressure_readings?: PressureReadings;
  user_email?: string;
  username?: string;
  created_at?: string;
  updated_at?: string;
}

export interface StockKbe {
  id?: string;
  date: string;
  opening_stock: number;
  oil_production: number;
  crude_transfer: number;
  closing_stock: number; // always computed: opening + production - transfer
  user_email?: string;
  username?: string;
  created_at?: string;
}

// Stock of a storage / lifting facility that receives crude from SPU KBE.
// Every facility keeps the same mass balance, each one in its own table.
export interface StockTank {
  id?: string;
  date: string;
  opening_stock: number;
  prod_receipt: number;
  lifting_crude: number;
  lifting_quantity_total: number;
  losses: number;
  closing_stock: number; // computed: opening + receipt - lifting - losses
  available_to_lift: number; // computed: opening + receipt - losses
  user_email?: string;
  username?: string;
  created_at?: string;
}

export type StockMos = StockTank; // SOT MOS Menggung

export type FacilityKey = 'mos' | 'cpa';

export type AlertLevel = 'normal' | 'warning' | 'critical';

export interface WellAlert {
  code: string;
  well_id: string;
  level: AlertLevel;
  date: string;
  params: Record<string, string | number>;
}
