// Simulation report builders (Reporting module): Excel workbook and PDF
// summary from one simulation result. All text via the i18n dictionary; the
// language is passed in so the exported file matches the active language.

import * as XLSX from 'xlsx';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { Lang } from '../i18n';
import { getDict, t } from '../i18n';
import type { Dictionary } from '../i18n/id';
import type { SimulationResult } from './engine';
import { evaluateAlerts } from '../alerts/rules';
import { forecastArps } from '../ml/arps';
import type { DailyRecord, Well, WellAlert } from '../types';

function locale(lang: Lang): string {
  return lang === 'id' ? 'id-ID' : 'en-US';
}

function fmtNum(lang: Lang, v: number, dp = 2): string {
  return new Intl.NumberFormat(locale(lang), { maximumFractionDigits: dp }).format(v);
}

function fmtDate(lang: Lang, iso: string): string {
  const dt = new Date(`${iso}T00:00:00`);
  return Number.isNaN(dt.getTime())
    ? iso
    : new Intl.DateTimeFormat(locale(lang), { day: '2-digit', month: 'short', year: 'numeric' }).format(dt);
}

function noteText(d: Dictionary, lang: Lang, note: SimulationResult['notes'][number]): string {
  const key = `simulation.n_${note.key}` as keyof Dictionary['simulation'];
  // Function replacer: `$` sequences in values ($&, $1) are literal, unlike
  // the pattern form of String.replace.
  return t(d.simulation[key] as string, note.params).replace(/\{(\w+)\}/g, () => '');
}

export interface SimReportInput {
  d: Dictionary;
  sim: SimulationResult;
  lang: Lang;
  well: Well;
  alerts: WellAlert[];
  generatedAtIso: string;
}

function verdictText(d: Dictionary, sim: SimulationResult): string {
  const conf = ((): string => {
    const key = `simulation.conf_${sim.confidence}` as keyof Dictionary['simulation'];
    return d.simulation[key] as string;
  })();
  const key = `simulation.sumVerdict_${sim.recommendation}` as keyof Dictionary['simulation'];
  return t(d.simulation[key] as string, { conf });
}

function recommendationLabel(d: Dictionary, sim: SimulationResult): string {
  const key = `simulation.rec_${sim.recommendation}` as keyof Dictionary['simulation'];
  return d.simulation[key] as string;
}

export function buildReportModel(input: SimReportInput): {
  d: Dictionary;
  sim: SimulationResult;
  verdict: string;
  recLabel: string;
  alertLines: string[];
} {
  const { d, sim } = input;
  return {
    d,
    sim,
    verdict: verdictText(d, sim),
    recLabel: recommendationLabel(d, sim),
    alertLines: input.alerts.map((a) => {
      const name = d.analysis[`rule_${a.code}` as keyof Dictionary['analysis']] as string;
      return `${name} (${a.level}) ${a.date}`;
    }),
  };
}

export function exportSimulationXlsx(input: SimReportInput): void {
  const { d, lang, sim } = input;
  const f = (v: number, dp = 2) => fmtNum(lang, v, dp);
  const wb = XLSX.utils.book_new();

  const sum: (string | number)[][] = [
    [d.simulation.sumWell, input.well.id, input.well.location],
    [d.simulation.sumMethod, d.simulation[`m_${sim.method.id}` as keyof Dictionary['simulation']] as string],
    [d.simulation.sumHorizon, t(d.simulation.repDays, { days: sim.horizon })],
    [d.simulation.sumUplift, `${f((sim.factor - 1) * 100, 1)} %`],
    [d.simulation.sumDelta, f(sim.cumulative.delta[sim.horizon - 1])],
    [d.simulation.tblBaseline, f(sim.cumulative.baseline[sim.horizon - 1])],
    [d.simulation.tblScenario, f(sim.cumulative.scenario[sim.horizon - 1])],
    [d.simulation.baselineR2, sim.baseline.r2 !== null ? f(sim.baseline.r2, 3) : d.simulation.sumNone],
    [d.simulation.confLabel, d.simulation[`conf_${sim.confidence}` as keyof Dictionary['simulation']] as string],
    [d.simulation.sumRecommendation, recommendationLabel(d, sim)],
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(sum), 'Summary');

  const proj: (string | number)[][] = [
    [d.simulation.tblDays, d.simulation.legendBaseline, d.simulation.legendScenario, d.simulation.legendDelta],
  ];
  sim.cumulative.baseline.forEach((b, i) => {
    proj.push([i + 1, Number(b.toFixed(2)), Number(sim.cumulative.scenario[i].toFixed(2)), Number(sim.cumulative.delta[i].toFixed(2))]);
  });
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(proj), 'Projection');

  const params: (string | number)[][] = [[d.simulation.methodCatalog, '']];
  sim.method.inputs.forEach((inp) => {
    params.push([d.simulation[`p_${inp.key}` as keyof Dictionary['simulation']] as string, sim.values[inp.key], inp.unit]);
  });
  params.push(['', '']);
  params.push([d.simulation.sensTitle, d.simulation.sensLow, d.simulation.sensHigh]);
  sim.sensitivity.forEach((s) => {
    params.push([d.simulation[`p_${s.key}` as keyof Dictionary['simulation']] as string, `${f(s.low, 1)} %`, `${f(s.high, 1)} %`]);
  });
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(params), 'Parameters');

  const notes: (string | number)[][] = [[d.simulation.notesTitle, '']];
  sim.notes.forEach((n: SimulationResult['notes'][number]) => notes.push([n.kind, noteText(d, lang, n)]));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(notes), 'Analysis');

  const blob = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  download(
    new Blob([blob], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
    `jwells-simulation-${input.well.id}-${sim.method.id}-${new Date().toISOString().slice(0, 10)}.xlsx`,
  );
}

export function exportSimulationPdf(input: SimReportInput): void {
  const { lang, well } = input;
  const d = input.d;
  const sim = input.sim;
  const f = (v: number, dp = 2) => fmtNum(lang, v, dp);
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 42;
  let y = 56;

  doc.setFontSize(18);
  doc.setTextColor('#0f172a');
  doc.text(d.simulation.repSummaryTitle, margin, y);
  doc.setFontSize(10);
  doc.setTextColor('#64748b');
  y += 16;
  doc.text(`${d.app.title} · ${fmtDate(lang, sim.ctx.latest.date)} · ${input.generatedAtIso.slice(0, 16).replace('T', ' ')}`, margin, y);
  y += 22;

  autoTable(doc, {
    startY: y,
    theme: 'grid',
    head: [[d.simulation.repSummaryTitle, '']],
    body: [
      [d.simulation.sumWell, `${well.id} · ${well.location}`],
      [d.simulation.sumMethod, d.simulation[`m_${sim.method.id}` as keyof Dictionary['simulation']] as string],
      [d.simulation.sumHorizon, t(d.simulation.repDays, { days: sim.horizon })],
      [d.simulation.sumUplift, `${f((sim.factor - 1) * 100, 1)} %`],
      [d.simulation.tblBaseline, `${f(sim.cumulative.baseline[sim.horizon - 1])} bbl`],
      [d.simulation.tblScenario, `${f(sim.cumulative.scenario[sim.horizon - 1])} bbl`],
      [d.simulation.sumDelta, `${f(sim.cumulative.delta[sim.horizon - 1])} bbl`],
      [d.simulation.baselineR2, sim.baseline.r2 !== null ? f(sim.baseline.r2, 3) : d.simulation.sumNone],
      [d.simulation.confLabel, d.simulation[`conf_${sim.confidence}` as keyof Dictionary['simulation']] as string],
      [d.simulation.sumRecommendation, recommendationLabel(d, sim)],
    ],
    styles: { fontSize: 9, cellPadding: 4 },
    headStyles: { fillColor: '#0f172a', textColor: '#ffffff' },
    columnStyles: { 0: { cellWidth: 150, fontStyle: 'bold' } },
  });
  type WithAuto = jsPDF & { lastAutoTable?: { finalY: number } };
  y = ((doc as WithAuto).lastAutoTable?.finalY ?? y) + 18;

  doc.setFontSize(11);
  doc.setTextColor('#0f172a');
  doc.text(d.simulation.notesTitle, margin, y);
  y += 14;
  doc.setFontSize(9);
  doc.setTextColor('#334155');
  sim.notes.forEach((n) => {
    const lines = doc.splitTextToSize(`- ${noteText(d, lang, n)}`, pageWidth - margin * 2);
    doc.text(lines, margin, y);
    y += lines.length * 12;
  });

  y += 10;
  doc.setFontSize(9);
  doc.setTextColor('#64748b');
  const verdict = doc.splitTextToSize(verdictText(d, sim), pageWidth - margin * 2);
  doc.text(verdict, margin, y);
  y += verdict.length * 12 + 6;
  const disc = doc.splitTextToSize(d.simulation.sumDisclaimer, pageWidth - margin * 2);
  doc.text(disc, margin, y);

  // Soft hero band echoing the reference palette (peach to sky).
  doc.setFillColor('#f59e0b');
  doc.rect(margin, 24, pageWidth - margin * 2, 4, 'F');

  doc.save(`jwells-simulation-${well.id}-${sim.method.id}.pdf`);
}

function download(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function currentAlertLines(well: Well, rows: DailyRecord[], dict: Dictionary): string[] {
  const alerts = evaluateAlerts(well, rows);
  return alerts.map(
    (a) => `${dict.analysis[`rule_${a.code}` as keyof Dictionary['analysis']] as string} (${a.level}) ${a.date}`,
  );
}

// Baseline forecast snapshot used by the Reporting tab: the well model answers
// 7 and 30 days without any intervention (pure historical model).
export function baselineForecast(
  models: import('../ml/train').WellModels | undefined,
  latest: import('../types').DailyRecord,
): { days: number; q: number }[] {
  const out: { days: number; q: number }[] = [];
  if (models?.arps.ok) {
    const f = forecastArps(models.arps.model, 30, models.arpsStartT);
    out.push({ days: 7, q: f[7]?.q ?? 0 }, { days: 30, q: f[30]?.q ?? 0 });
  } else {
    out.push({ days: 7, q: latest.bopd }, { days: 30, q: latest.bopd });
  }
  return out;
}
