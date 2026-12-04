// Builds supabase_schema.sql content from the same deterministic seed
// generators the app uses, so the SQL seed and Demo Mode data always match.

import { generateSeedDaily, generateSeedStocks, generateSeedWells, REPORT_DATE } from './seed';

const num = (v: number | null | undefined): string =>
  v === null || v === undefined ? 'null' : String(v);

const q = (s: string): string => `'${s.replace(/'/g, "''")}'`;

export function buildSeedSql(): string {
  const wells = generateSeedWells();
  const daily = generateSeedDaily();
  const { kbe, mos } = generateSeedStocks();

  const parts: string[] = [];

  parts.push(`-- =============================================================
-- JWells - Oil Well Production Surveillance & Forecasting System
-- supabase_schema.sql: tables, privileges, RLS policies, and seed data.
--
-- Run in the Supabase SQL editor (whole file at once). The seed is the REAL
-- production history converted from the field Excel workbooks: daily
-- per-well oil/water/gross (WSI-01 from Dec 2024, CAL-01 since Jul 2026)
-- through ${REPORT_DATE}, plus the KBE / MOS-PPSDM stock mass balance with
-- real tank closings. Openings are chained from the previous closing and the
-- remaining movement derived, so the app mass-balance constraints hold.
-- Weather/shift/hour were not in the workbooks and carry neutral defaults.
-- daily_production also carries pressure_readings (intraday Psi readings,
-- the *_psi columns store the daily average) and updated_at for same-day
-- report edits (upsert on well_id + date, no duplicate daily reports).
-- =============================================================`);

  parts.push(`-- ---------- 1. Tables ----------
create table if not exists public.wells (
  id text primary key,
  location text not null,
  latitude numeric not null default 0,
  longitude numeric not null default 0,
  depth_m numeric not null,
  depth_class text not null,
  lift_type text not null,
  power_source text,
  pump_depth_m numeric not null,
  fluid_gradient_psi_per_m numeric not null default 0.098,
  equipment jsonb not null default '[]'::jsonb,
  gauge_classes jsonb not null default '{}'::jsonb,
  username text,
  user_email text default auth.jwt() ->> 'email',
  created_at timestamptz not null default now()
);

create table if not exists public.daily_production (
  id uuid primary key default gen_random_uuid(),
  well_id text not null references public.wells (id),
  date date not null,
  hour text not null default '00:00',
  shift text not null default 'pagi',
  ambient_temp_c numeric,
  weather text not null default 'cerah',
  bopd numeric not null check (bopd >= 0),
  bwpd numeric not null check (bwpd >= 0),
  online_hours numeric not null default 0 check (online_hours >= 0),
  status text not null default 'production',
  thp_psi numeric not null default 0,
  cp_psi numeric not null default 0,
  pip_avg_psi numeric,
  pip_last_psi numeric,
  pdp_psi numeric,
  flowline_psi numeric,
  esp_hz numeric,
  spm numeric,
  stroke_length_m numeric,
  op_mode text not null default 'normal',
  sfl_m numeric,
  wfl_m numeric,
  -- Intraday gauge readings; the *_psi columns above hold the daily average.
  pressure_readings jsonb not null default '{}'::jsonb,
  username text,
  user_email text default auth.jwt() ->> 'email',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (well_id, date)
);

create table if not exists public.stock_kbe (
  id uuid primary key default gen_random_uuid(),
  date date not null unique,
  opening_stock numeric not null default 0,
  oil_production numeric not null default 0,
  crude_transfer numeric not null default 0,
  closing_stock numeric not null default 0,
  username text,
  user_email text default auth.jwt() ->> 'email',
  created_at timestamptz not null default now()
);

create table if not exists public.stock_mos (
  id uuid primary key default gen_random_uuid(),
  date date not null unique,
  opening_stock numeric not null default 0,
  prod_receipt numeric not null default 0,
  lifting_crude numeric not null default 0,
  lifting_quantity_total numeric not null default 0,
  losses numeric not null default 0,
  available_to_lift numeric not null default 0,
  closing_stock numeric not null default 0,
  username text,
  user_email text default auth.jwt() ->> 'email',
  created_at timestamptz not null default now()
);

-- CPA Mudi: a second storage / lifting facility with the same mass balance,
-- kept in its own table so its stock never mixes with MOS Menggung.
create table if not exists public.stock_cpa (
  id uuid primary key default gen_random_uuid(),
  date date not null unique,
  opening_stock numeric not null default 0,
  prod_receipt numeric not null default 0,
  lifting_crude numeric not null default 0,
  lifting_quantity_total numeric not null default 0,
  losses numeric not null default 0,
  available_to_lift numeric not null default 0,
  closing_stock numeric not null default 0,
  username text,
  user_email text default auth.jwt() ->> 'email',
  created_at timestamptz not null default now()
);

-- Prevent manual closing stock input: it must always come from the app's
-- mass balance (Opening + Production - Transfer / - Lifting - Losses).
alter table public.stock_kbe
  drop constraint if exists stock_kbe_closing_check;
alter table public.stock_kbe
  add constraint stock_kbe_closing_check
  check (closing_stock = opening_stock + oil_production - crude_transfer);
alter table public.stock_mos
  drop constraint if exists stock_mos_closing_check;
alter table public.stock_mos
  add constraint stock_mos_closing_check
  check (closing_stock = opening_stock + prod_receipt - lifting_crude - losses);
alter table public.stock_cpa
  drop constraint if exists stock_cpa_closing_check;
alter table public.stock_cpa
  add constraint stock_cpa_closing_check
  check (closing_stock = opening_stock + prod_receipt - lifting_crude - losses);`);

  parts.push(`-- ---------- 2. Row Level Security ----------
alter table public.wells enable row level security;
alter table public.daily_production enable row level security;
alter table public.stock_kbe enable row level security;
alter table public.stock_mos enable row level security;
alter table public.stock_cpa enable row level security;

-- Migration: the wells power-source column was added after the first run;
-- existing projects get it without touching their rows.
alter table public.wells add column if not exists power_source text;

-- ---------- 2b. Table privileges ----------
-- Privileges are separate from RLS policies: newer projects do not auto-grant
-- the API roles on tables created by this script (42501 permission denied).
-- Grant only what the app uses, only to signed-in operators. The anon role
-- gets nothing because every read and write happens after login.
grant usage on schema public to authenticated;
grant select, insert, update on public.wells, public.daily_production, public.stock_kbe, public.stock_mos, public.stock_cpa to authenticated;

-- Read: every signed-in operator sees the whole dataset (team surveillance).
drop policy if exists wells_read on public.wells;
create policy wells_read on public.wells for select to authenticated using (true);
drop policy if exists wells_write on public.wells;
create policy wells_write on public.wells for insert to authenticated
  with check (user_email = auth.jwt() ->> 'email');
-- Update policies are team-wide: any signed-in operator may correct any row
-- (seed wells carry no user_email, and a date re-save by another operator must
-- overwrite the earlier entry). The audit stamp still records the editor.
drop policy if exists wells_update on public.wells;
create policy wells_update on public.wells for update to authenticated
  using (true)
  with check (true);

drop policy if exists daily_read on public.daily_production;
create policy daily_read on public.daily_production for select to authenticated using (true);
drop policy if exists daily_insert on public.daily_production;
create policy daily_insert on public.daily_production for insert to authenticated
  with check (user_email = auth.jwt() ->> 'email');
-- Update policies back the app's upsert path (re-saving a date overwrites,
-- matching Demo Mode's replace-by-date behaviour).
drop policy if exists daily_update on public.daily_production;
create policy daily_update on public.daily_production for update to authenticated
  using (true)
  with check (true);

drop policy if exists kbe_read on public.stock_kbe;
create policy kbe_read on public.stock_kbe for select to authenticated using (true);
drop policy if exists kbe_insert on public.stock_kbe;
create policy kbe_insert on public.stock_kbe for insert to authenticated
  with check (user_email = auth.jwt() ->> 'email');
drop policy if exists kbe_update on public.stock_kbe;
create policy kbe_update on public.stock_kbe for update to authenticated
  using (true)
  with check (true);

drop policy if exists mos_read on public.stock_mos;
create policy mos_read on public.stock_mos for select to authenticated using (true);
drop policy if exists mos_insert on public.stock_mos;
create policy mos_insert on public.stock_mos for insert to authenticated
  with check (user_email = auth.jwt() ->> 'email');
drop policy if exists mos_update on public.stock_mos;
create policy mos_update on public.stock_mos for update to authenticated
  using (true)
  with check (true);

drop policy if exists cpa_read on public.stock_cpa;
create policy cpa_read on public.stock_cpa for select to authenticated using (true);
drop policy if exists cpa_insert on public.stock_cpa;
create policy cpa_insert on public.stock_cpa for insert to authenticated
  with check (user_email = auth.jwt() ->> 'email');
drop policy if exists cpa_update on public.stock_cpa;
create policy cpa_update on public.stock_cpa for update to authenticated
  using (true)
  with check (true);`);

  parts.push(`-- ---------- 3. Login user (username + password, no email asked) ----------
-- The app maps the typed username to the synthetic email <username>@jwells.local.
-- auth.users.email is a GENERATED column in current Supabase projects
-- (inserting it via SQL fails with 428C9 "generated column"), so create the
-- account through the dashboard, which calls GoTrue properly:
--
--   Authentication > Users > Add user > Create new user
--     email:    operator@jwells.local
--     password: jwells2026      (change after first login)
--     check "Auto Confirm User"
--
-- Add more users the same way; then DISABLE public sign-ups in
-- Authentication > Providers > Email so only these accounts can sign in.`);

  // ---------- 4. Seed wells ----------
  const wellRows = wells.map(
    (w) =>
      `  (${q(w.id)}, ${q(w.location)}, ${w.latitude}, ${w.longitude}, ${w.depth_m}, ${q(w.depth_class)}, ${q(w.lift_type)}, ${w.power_source ? q(w.power_source) : 'null'}, ${w.pump_depth_m}, ${w.fluid_gradient_psi_per_m}, ${q(JSON.stringify(w.equipment))}, ${q(JSON.stringify(w.gauge_classes))})`,
  );
  parts.push(`-- ---------- 5. Seed wells ----------
insert into public.wells (id, location, latitude, longitude, depth_m, depth_class, lift_type, power_source, pump_depth_m, fluid_gradient_psi_per_m, equipment, gauge_classes)
values
${wellRows.join(',\n')}
on conflict (id) do nothing;`);

  // ---------- 6. Seed daily production ----------
  const dailyRows = daily.map(
    (r) =>
      `  (${q(r.well_id)}, ${q(r.date)}, ${q(r.hour)}, ${q(r.shift)}, ${r.ambient_temp_c}, ${q(r.weather)}, ${num(r.bopd)}, ${num(r.bwpd)}, ${num(r.online_hours)}, ${q(r.status)}, ${num(r.thp_psi)}, ${num(r.cp_psi)}, ${num(r.pip_avg_psi)}, ${num(r.pip_last_psi)}, ${num(r.pdp_psi)}, ${num(r.flowline_psi)}, ${num(r.esp_hz)}, ${num(r.spm)}, ${num(r.stroke_length_m)}, ${q(r.op_mode)}, ${num(r.sfl_m)}, ${num(r.wfl_m)})`,
  );
  parts.push(`-- ---------- 6. Seed daily production (real history through ${REPORT_DATE}) ----------
insert into public.daily_production
  (well_id, date, hour, shift, ambient_temp_c, weather, bopd, bwpd, online_hours, status, thp_psi, cp_psi, pip_avg_psi, pip_last_psi, pdp_psi, flowline_psi, esp_hz, spm, stroke_length_m, op_mode, sfl_m, wfl_m)
values
${dailyRows.join(',\n')}
on conflict (well_id, date) do nothing;`);

  // ---------- 7. Seed stocks ----------
  const kbeRows = kbe.map(
    (r) =>
      `  (${q(r.date)}, ${num(r.opening_stock)}, ${num(r.oil_production)}, ${num(r.crude_transfer)}, ${num(r.closing_stock)})`,
  );
  const mosRows = mos.map(
    (r) =>
      `  (${q(r.date)}, ${num(r.opening_stock)}, ${num(r.prod_receipt)}, ${num(r.lifting_crude)}, ${num(r.lifting_quantity_total)}, ${num(r.losses)}, ${num(r.available_to_lift)}, ${num(r.closing_stock)})`,
  );
  parts.push(`-- ---------- 7. Seed stock & lifting (SPU KBE, SOT MOS Menggung) ----------
insert into public.stock_kbe (date, opening_stock, oil_production, crude_transfer, closing_stock)
values
${kbeRows.join(',\n')}
on conflict (date) do nothing;

insert into public.stock_mos (date, opening_stock, prod_receipt, lifting_crude, lifting_quantity_total, losses, available_to_lift, closing_stock)
values
${mosRows.join(',\n')}
on conflict (date) do nothing;`);

  parts.push(`-- ---------- 8. Realtime (optional, for instant model retraining) ----------
do $$
begin
  begin
    alter publication supabase_realtime add table public.daily_production;
  exception when duplicate_object then null;
  end;
end $$;

-- Done. Sign in with: operator / jwells2026`);
  parts.push('');

  return parts.join('\n');
}
