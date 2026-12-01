// Quick Paste parser: reads a pasted daily text report (KBE Production style)
// and maps recognized lines onto form fields. Number parsing handles both
// Indonesian (1.250,50) and English (1,250.50) conventions plus plain decimals.

import type { DailyRecord, OperationMode, Shift, StockKbe, StockMos, StockTank, Weather, WellStatus } from '../types';

export interface ParsedReport {
  wellHint: string | null;
  date: string | null; // YYYY-MM-DD
  daily: Partial<Omit<DailyRecord, 'id' | 'well_id'>>;
  kbe: Partial<Omit<StockKbe, 'id'>>;
  mos: Partial<Omit<StockMos, 'id'>>;
  cpa: Partial<Omit<StockTank, 'id'>>;
  matched: string[];
  unmatched: string[];
}

// A dot followed by exactly 1-2 digits is a decimal point ("4.47", "900.14");
// dot groups of three are thousands separators ("1.250"). Only the first
// numeric token of the value is used, so "236 Psi (Last 233)" yields 236.
function parseNumber(raw: string): number | null {
  const text = raw.trim().replace(/\s/g, ' ');
  const token = text.match(/-?[\d.,]+/);
  if (!token) return null;
  let s = token[0];
  if (!/\d/.test(s)) return null;
  const idStyle = /^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s); // 1.250 or 1.250,50
  const enStyle = /^\d{1,3}(,\d{3})+(\.\d+)?$/.test(s); // 1,250 or 1,250.50
  if (idStyle) s = s.replace(/\./g, '').replace(',', '.');
  else if (enStyle) s = s.replace(/,/g, '');
  else s = s.replace(',', '.');
  const v = Number(s);
  return Number.isFinite(v) ? v : null;
}

type FieldTarget =
  | 'bopd'
  | 'bwpd'
  | 'online_hours'
  | 'thp_psi'
  | 'cp_psi'
  | 'pip_avg_psi'
  | 'pip_last_psi'
  | 'pdp_psi'
  | 'flowline_psi'
  | 'esp_hz'
  | 'spm'
  | 'stroke_length_m'
  | 'sfl_m'
  | 'wfl_m'
  | 'ambient_temp_c'
  | 'shift'
  | 'weather'
  | 'status'
  | 'op_mode'
  | 'date'
  | 'well'
  | 'kbe_opening'
  | 'kbe_production'
  | 'kbe_transfer'
  | 'kbe_closing'
  | 'mos_opening'
  | 'mos_receipt'
  | 'mos_lifting'
  | 'mos_losses'
  | 'mos_lifting_total'
  | 'cpa_opening'
  | 'cpa_receipt'
  | 'cpa_lifting'
  | 'cpa_losses'
  | 'cpa_lifting_total';

interface Alias {
  target: FieldTarget;
  patterns: string[];
}

const ALIASES: Alias[] = [
  { target: 'bopd', patterns: ['bopd', 'oil rate', 'produksi minyak', 'rate minyak'] },
  { target: 'bwpd', patterns: ['bwpd', 'water rate', 'produksi air', 'rate air'] },
  { target: 'online_hours', patterns: ['online hours', 'online hour', 'jam online', 'runtime', 'jam operasi', 'jam beroperasi'] },
  { target: 'thp_psi', patterns: ['thp', 'tubing head pressure', 'tekanan kepala tubing'] },
  { target: 'cp_psi', patterns: ['cp', 'casing pressure', 'tekanan casing'] },
  { target: 'pip_avg_psi', patterns: ['intake pressure', 'pip average', 'pip avg', 'pip', 'intake pressure average', 'tekanan intake', 'intake'] },
  { target: 'pip_last_psi', patterns: ['pip last', 'intake pressure last', 'intake last', 'pip terakhir'] },
  { target: 'pdp_psi', patterns: ['pdp', 'discharge pressure', 'discharge', 'tekanan discharge'] },
  { target: 'flowline_psi', patterns: ['flowline pressure', 'flowline', 'flp', 'tekanan flowline'] },
  { target: 'esp_hz', patterns: ['esp frequency', 'frequency', 'frekuensi', 'hz', 'esp hz'] },
  { target: 'spm', patterns: ['spm', 'stroke per minute', 'strokes per minute'] },
  { target: 'stroke_length_m', patterns: ['stroke length', 'panjang langkah'] },
  { target: 'sfl_m', patterns: ['sfl', 'static fluid level', 'static fl'] },
  { target: 'wfl_m', patterns: ['wfl', 'working fluid level', 'working fl'] },
  { target: 'ambient_temp_c', patterns: ['ambient', 'suhu', 'temperature', 'suhu ambient', 'suhu lingkungan'] },
  { target: 'shift', patterns: ['shift'] },
  { target: 'weather', patterns: ['weather', 'cuaca'] },
  { target: 'status', patterns: ['well status', 'status sumur', 'status'] },
  { target: 'op_mode', patterns: ['operation mode', 'mode operasi', 'intervention', 'intervensi', 'mode'] },
  { target: 'kbe_opening', patterns: ['opening oil stock', 'opening stock', 'stok awal'] },
  { target: 'kbe_production', patterns: ['oil production', 'oil prod', 'production', 'produksi'] },
  { target: 'kbe_transfer', patterns: ['crude transfer', 'transfer'] },
  { target: 'kbe_closing', patterns: ['closing oil stock', 'closing stock', 'stok akhir'] },
  { target: 'mos_opening', patterns: ['mos opening stock', 'mos opening', 'opening stock (mos)', 'opening stock sot'] },
  { target: 'mos_receipt', patterns: ['prod receipt', 'receipt', 'penerimaan'] },
  { target: 'mos_lifting', patterns: ['lifting crude', 'lifting'] },
  { target: 'mos_losses', patterns: ['losses total', 'losses', 'susut'] },
  { target: 'mos_lifting_total', patterns: ['lifting quantity total', 'total lifting'] },
  { target: 'cpa_opening', patterns: ['cpa opening stock', 'cpa opening', 'opening stock (cpa)', 'opening stock cpa'] },
  { target: 'cpa_receipt', patterns: ['cpa prod receipt', 'cpa receipt'] },
  { target: 'cpa_lifting', patterns: ['cpa lifting crude', 'cpa lifting'] },
  { target: 'cpa_losses', patterns: ['cpa losses total', 'cpa losses', 'cpa susut'] },
  { target: 'cpa_lifting_total', patterns: ['cpa lifting quantity total', 'cpa total lifting'] },
];

// Longest patterns first so "intake pressure last" wins over "intake pressure".
const FLAT_ALIASES = ALIASES.flatMap((a) => a.patterns.map((p) => ({ p, target: a.target }))).sort(
  (x, y) => y.p.length - x.p.length,
);

const MONTHS: Record<string, number> = {
  jan: 1, januari: 1, january: 1,
  feb: 2, februari: 2, february: 2,
  mar: 3, maret: 3, march: 3,
  apr: 4, april: 4,
  mei: 5, may: 5,
  jun: 6, juni: 6, june: 6,
  jul: 7, juli: 7, july: 7,
  agu: 8, agustus: 8, aug: 8, august: 8,
  sep: 9, september: 9,
  okt: 10, oktober: 10, oct: 10, october: 10,
  nov: 11, november: 11,
  des: 12, desember: 12, dec: 12, december: 12,
};

function parseDate(text: string): string | null {
  const t = text.toLowerCase();
  const mY = t.match(/(\d{1,2})\s+([a-z]+)\s+(\d{4})/);
  if (mY && MONTHS[mY[2]]) {
    return `${mY[3]}-${String(MONTHS[mY[2]]).padStart(2, '0')}-${mY[1].padStart(2, '0')}`;
  }
  const iso = t.match(/(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const slash = t.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (slash) return `${slash[3]}-${slash[2].padStart(2, '0')}-${slash[1].padStart(2, '0')}`;
  return null;
}

const WEATHER_MAP: Record<string, Weather> = {
  cerah: 'cerah', clear: 'cerah', sunny: 'cerah',
  berawan: 'berawan', cloudy: 'berawan',
  'hujan ringan': 'hujan_ringan', 'light rain': 'hujan_ringan', drizzle: 'hujan_ringan',
  'hujan lebat': 'hujan_lebat', 'hujan lebat/badai': 'hujan_lebat', 'heavy rain': 'hujan_lebat',
  badai: 'hujan_lebat', storm: 'hujan_lebat',
};

const SHIFT_MAP: Record<string, Shift> = {
  pagi: 'pagi', morning: 'pagi',
  siang: 'siang', afternoon: 'siang',
  sore: 'sore', evening: 'sore',
  malam: 'malam', night: 'malam',
};

const STATUS_MAP: Record<string, WellStatus> = {
  production: 'production', produksi: 'production',
  injection: 'injection', injeksi: 'injection',
  suspended: 'suspended',
  abandoned: 'abandoned', 'produksi berhenti': 'abandoned',
};

const MODE_MAP: Record<string, OperationMode> = {
  normal: 'normal',
  rocking: 'rocking',
  'buka-tutup': 'open_shut', 'buka tutup': 'open_shut', 'open-shut': 'open_shut',
  'open shut': 'open_shut', intermittent: 'open_shut', shutin: 'open_shut', 'shut-in': 'open_shut',
};

function mapEnum(target: FieldTarget, raw: string): string | null {
  const v = raw.toLowerCase().replace(/[:.]+$/, '').trim();
  switch (target) {
    case 'weather': return WEATHER_MAP[v] ?? null;
    case 'shift': return SHIFT_MAP[v] ?? null;
    case 'status': return STATUS_MAP[v] ?? null;
    case 'op_mode': return MODE_MAP[v] ?? null;
    default: return null;
  }
}

export function parseReportText(text: string): ParsedReport {
  const result: ParsedReport = {
    wellHint: null,
    date: null,
    daily: {},
    kbe: {},
    mos: {},
    cpa: {},
    matched: [],
    unmatched: [],
  };

  const wellMatch = text.match(/\b(WSI[-_ ]?\d{2}|CAL[-_ ]?\d{2}|[A-Z]{2,5}[-_ ]?\d{2,3})\b/);
  if (wellMatch) {
    result.wellHint = wellMatch[1].replace(/[\s_]/g, '-').toUpperCase();
    result.matched.push(`well: ${result.wellHint}`);
  }
  result.date = parseDate(text);
  if (result.date) result.matched.push(`date: ${result.date}`);

  const lines = text.split(/\r?\n/);
  for (const line of lines) {
    const clean = line.replace(/\(.*?\)/g, ' ').replace(/\t/g, ' ').trim();
    if (!clean) continue;
    const lower = clean.toLowerCase();

    // Pip Last appears inline: "Intake Pressure: 236 Psi (Last 233 Psi)".
    // The parentheses are stripped for the value, so search "last <num>" in
    // the ORIGINAL line, not the cleaned one.
    const isIntakeLine = /intake|pip/.test(lower);
    const lastInline = isIntakeLine ? line.toLowerCase().match(/last\s*:?\s*([\d.,]+)/i) : null;

    const kv = lower.match(/^([\w\s\-\/%]+?)\s*[:=]\s*(.+)$/);
    let label = kv ? kv[1].trim() : '';
    let rest = kv ? kv[2] : clean;

    if (!kv) {
      // "Label value" without separator, e.g. "BOPD 4.47"
      const m = lower.match(/^([\w\s\-\/%]+?)\s+([\d.,]+\s*\w*)$/);
      if (m) {
        label = m[1].trim();
        rest = m[2];
      }
    }
    if (!label) {
      result.unmatched.push(line.trim());
      continue;
    }

    // Computed fields are never imported: BFPD and WC are formulas.
    if (/water cut|(^|\s)wc(\s|$)|bfpd|gross fluid/.test(label)) {
      result.matched.push(`${line.trim()} (= computed, skipped)`);
      continue;
    }

    const alias = FLAT_ALIASES.find((a) =>
      label === a.p || label.endsWith(` ${a.p}`) || label.startsWith(`${a.p} `),
    );

    if (!alias) {
      // A header line carrying the report date counts as matched via parseDate.
      if (parseDate(lower) && result.matched.some((m) => m.includes(result.date ?? '§'))) {
        result.matched.push(line.trim());
      } else {
        result.unmatched.push(line.trim());
      }
      continue;
    }

    if (alias.target === 'well') {
      result.wellHint = rest.trim().toUpperCase();
      result.matched.push(line.trim());
      continue;
    }

    if (alias.target === 'date') {
      const d = parseDate(rest);
      if (d) result.date = d;
      result.matched.push(line.trim());
      continue;
    }

    const enumVal = mapEnum(alias.target, rest);
    if (enumVal) {
      if (alias.target === 'weather') result.daily.weather = enumVal as Weather;
      if (alias.target === 'shift') result.daily.shift = enumVal as Shift;
      if (alias.target === 'status') result.daily.status = enumVal as WellStatus;
      if (alias.target === 'op_mode') result.daily.op_mode = enumVal as OperationMode;
      result.matched.push(line.trim());
      continue;
    }

    const num = parseNumber(rest.replace(/[A-Za-z°%]/g, ' '));
    if (num === null) {
      result.unmatched.push(line.trim());
      continue;
    }

    switch (alias.target) {
      case 'bopd': result.daily.bopd = num; break;
      case 'bwpd': result.daily.bwpd = num; break;
      case 'online_hours': result.daily.online_hours = num; break;
      case 'thp_psi': result.daily.thp_psi = num; break;
      case 'cp_psi': result.daily.cp_psi = num; break;
      case 'pip_avg_psi': result.daily.pip_avg_psi = num; break;
      case 'pdp_psi': result.daily.pdp_psi = num; break;
      case 'flowline_psi': result.daily.flowline_psi = num; break;
      case 'esp_hz': result.daily.esp_hz = num; break;
      case 'spm': result.daily.spm = num; break;
      case 'stroke_length_m': result.daily.stroke_length_m = num; break;
      case 'sfl_m': result.daily.sfl_m = num; break;
      case 'wfl_m': result.daily.wfl_m = num; break;
      case 'ambient_temp_c': result.daily.ambient_temp_c = num; break;
      case 'kbe_opening':
        // A second "Opening Stock" in one report belongs to the MOS section.
        if (result.kbe.opening_stock !== undefined && result.mos.opening_stock === undefined) {
          result.mos.opening_stock = num;
        } else {
          result.kbe.opening_stock = num;
        }
        break;
      case 'kbe_production': result.kbe.oil_production = num; break;
      case 'kbe_transfer': result.kbe.crude_transfer = num; break;
      case 'kbe_closing': break; // closing is always computed, never imported
      case 'mos_opening': result.mos.opening_stock = num; break;
      case 'mos_receipt': result.mos.prod_receipt = num; break;
      case 'mos_lifting': result.mos.lifting_crude = num; break;
      case 'mos_lifting_total': result.mos.lifting_quantity_total = num; break;
      case 'mos_losses': result.mos.losses = num; break;
      case 'cpa_opening': result.cpa.opening_stock = num; break;
      case 'cpa_receipt': result.cpa.prod_receipt = num; break;
      case 'cpa_lifting': result.cpa.lifting_crude = num; break;
      case 'cpa_lifting_total': result.cpa.lifting_quantity_total = num; break;
      case 'cpa_losses': result.cpa.losses = num; break;
      default: break;
    }

    if (lastInline) {
      const lastNum = parseNumber(lastInline[1]);
      if (lastNum !== null) result.daily.pip_last_psi = lastNum;
    }

    result.matched.push(line.trim());
  }

  return result;
}

export const SAMPLE_REPORT = `KBE Production 25 Nov 2026
Well: WSI-01
BOPD: 4.47
BWPD: 900.14
Online Hours: 24
THP: 9 Psi
CP: 20 Psi
Intake Pressure: 236 Psi (Last 233 Psi)
Discharge Pressure: 296 Psi
Flowline: 38 Psi
ESP Frequency: 53 Hz
SFL: 128 m
WFL: 205 m
Shift: Pagi
Weather: Cerah
Suhu: 30 C
Opening Oil Stock: 1152.40
Oil Production: 29.55
Crude Transfer: 0
Opening Stock: 2940.10
Prod Receipt: 29.55
Lifting Crude: 0
Losses Total: 0.20
CPA Opening Stock: 810.00
CPA Prod Receipt: 0
CPA Lifting Crude: 0
CPA Losses Total: 0.05`;
