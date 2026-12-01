-- =============================================================
-- JWells - Oil Well Production Surveillance & Forecasting System
-- supabase_schema.sql: tables, privileges, RLS policies, and seed data.
--
-- Run in the Supabase SQL editor (whole file at once). Seed rows include the
-- field report of 2026-11-25 (WSI-01: 4.47 BOPD, 900.14 BWPD, 99.5% WC,
-- THP 9 Psi, CP 20 Psi, ESP 53 Hz, Intake 236 Psi [Last 233]; CAL-01:
-- 25.08 BOPD, 0 BWPD, 3 h online, THP 0, CP 0) plus 59 days of generated
-- history so charts and the forecast models have context on first open.
-- Stock values are coherent mass-balance examples; replace them with real
-- gauging data as it becomes available.
-- =============================================================
-- ---------- 1. Tables ----------
create table if not exists public.wells (
  id text primary key,
  location text not null,
  latitude numeric not null default 0,
  longitude numeric not null default 0,
  depth_m numeric not null,
  depth_class text not null,
  lift_type text not null,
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
  username text,
  user_email text default auth.jwt() ->> 'email',
  created_at timestamptz not null default now(),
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
  check (closing_stock = opening_stock + prod_receipt - lifting_crude - losses);
-- ---------- 2. Row Level Security ----------
alter table public.wells enable row level security;
alter table public.daily_production enable row level security;
alter table public.stock_kbe enable row level security;
alter table public.stock_mos enable row level security;
alter table public.stock_cpa enable row level security;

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
  with check (true);
-- ---------- 3. Login user (username + password, no email asked) ----------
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
-- Authentication > Providers > Email so only these accounts can sign in.
-- ---------- 5. Seed wells ----------
insert into public.wells (id, location, latitude, longitude, depth_m, depth_class, lift_type, pump_depth_m, fluid_gradient_psi_per_m, equipment, gauge_classes)
values
  ('WSI-01', 'Desa Banjarejo, Blora', -6.8692, 111.3481, 650, 'shallow', 'esp', 600, 0.098, '["tubing","wellhead","gauge","vsd","flowmeter","sonolog"]', '{"thp":"low","cp":"low","pip":"medium","pdp":"medium","flowline":"low"}'),
  ('CAL-01', 'Desa Ngraho, Cepu', -7.1686, 111.5853, 650, 'shallow', 'srp', 580, 0.098, '["tubing","rig","wellhead","gauge","sonolog"]', '{"thp":"low","cp":"low","pip":"low","pdp":"low","flowline":"low"}')
on conflict (id) do nothing;
-- ---------- 6. Seed daily production (60 days ending 2026-11-25) ----------
insert into public.daily_production
  (well_id, date, hour, shift, ambient_temp_c, weather, bopd, bwpd, online_hours, status, thp_psi, cp_psi, pip_avg_psi, pip_last_psi, pdp_psi, flowline_psi, esp_hz, spm, stroke_length_m, op_mode, sfl_m, wfl_m)
values
  ('WSI-01', '2026-09-27', '06:00', 'pagi', 32.69, 'cerah', 5.53, 1098.55, 24, 'production', 8.56, 18.21, 232.38, 226.47, 291.05, 35.43, 52.13, null, null, 'normal', 133.6, 202),
  ('CAL-01', '2026-09-27', '14:00', 'siang', 33.05, 'cerah', 28.81, 0.33, 3.66, 'production', 1.84, 1.89, null, null, null, 3.5, null, 8, 1.76, 'open_shut', 105.05, 274.2),
  ('WSI-01', '2026-09-28', '06:00', 'pagi', 28.41, 'berawan', 5.71, 1130.57, 24, 'production', 8.98, 19.29, 235.07, 230.81, 289.02, 40.75, 51.39, null, null, 'normal', 120.97, 192.45),
  ('CAL-01', '2026-09-28', '14:00', 'siang', 33.47, 'hujan_ringan', 27.28, 0.3, 3.42, 'production', 1.85, 0.61, null, null, null, 2.25, null, 8, 1.29, 'open_shut', 108.87, 278.53),
  ('WSI-01', '2026-09-29', '06:00', 'pagi', 31, 'hujan_ringan', 5.62, 1114.55, 24, 'production', 10.28, 19.67, 228.93, 227.66, 303.19, 37.96, 52.38, null, null, 'normal', 133.37, 197.72),
  ('CAL-01', '2026-09-29', '14:00', 'siang', 32.38, 'hujan_ringan', 27.13, 0.21, 3.46, 'production', 0.94, 1.95, null, null, null, 0.07, null, 8, 1.38, 'open_shut', 103.61, 286.15),
  ('WSI-01', '2026-09-30', '06:00', 'pagi', 31.83, 'hujan_ringan', 5.57, 1108.49, 24, 'production', 9.07, 20.73, 231.45, 226.58, 300.35, 36.55, 51.68, null, null, 'normal', 133.65, 214.7),
  ('CAL-01', '2026-09-30', '14:00', 'siang', 33.52, 'berawan', 28.79, 0.02, 3.89, 'production', 1.55, 0.78, null, null, null, 1.32, null, 7, 1.28, 'open_shut', 99.46, 256.04),
  ('WSI-01', '2026-10-01', '06:00', 'pagi', 31.96, 'cerah', 5.46, 1088.21, 24, 'production', 10.31, 18.52, 235.27, 235.04, 300.02, 36.61, 51.72, null, null, 'normal', 121, 211.79),
  ('CAL-01', '2026-10-01', '14:00', 'siang', 28.21, 'berawan', 28.62, 0.32, 3.86, 'production', 0.11, 1.82, null, null, null, 3.97, null, 6, 1.78, 'open_shut', 109.1, 263.27),
  ('WSI-01', '2026-10-02', '06:00', 'pagi', 30.06, 'berawan', 5.39, 1069.48, 24, 'production', 9.79, 19.48, 230.6, 227.88, 302.82, 33.8, 50.31, null, null, 'normal', 129.78, 208.05),
  ('CAL-01', '2026-10-02', '14:00', 'siang', 28.93, 'cerah', 28.32, 0.1, 3.89, 'production', 2.42, 1.09, null, null, null, 0.38, null, 8, 1.78, 'open_shut', 97.46, 274.37),
  ('WSI-01', '2026-10-03', '06:00', 'pagi', 29.59, 'berawan', 5.37, 1067.76, 24, 'production', 8.25, 19.75, 229.35, 227.52, 296.48, 37.02, 51.57, null, null, 'normal', 131.6, 204.63),
  ('CAL-01', '2026-10-03', '14:00', 'siang', 28.73, 'cerah', 28.01, 0.04, 3.16, 'production', 2.05, 1.79, null, null, null, 3.68, null, 7, 1.61, 'open_shut', 102.2, 271.13),
  ('WSI-01', '2026-10-04', '06:00', 'pagi', 32.65, 'berawan', 5.42, 1074.86, 24, 'production', 10.4, 20.52, 232.54, 230.73, 280.35, 39.73, 50.05, null, null, 'normal', 131.1, 207.31),
  ('CAL-01', '2026-10-04', '14:00', 'siang', 32.35, 'berawan', 27.12, 0.2, 3.02, 'production', 2.96, 1.73, null, null, null, 1.24, null, 7, 1.53, 'open_shut', 108.56, 270.46),
  ('WSI-01', '2026-10-05', '06:00', 'pagi', 29.17, 'hujan_lebat', 5.5, 1094.55, 24, 'production', 8.98, 20.9, 237.87, 235.02, 281.63, 38.86, 52.68, null, null, 'normal', 128.64, 209.62),
  ('CAL-01', '2026-10-05', '14:00', 'siang', 30.45, 'berawan', 26.7, 0.37, 2.65, 'production', 2.18, 1.75, null, null, null, 3.08, null, 7, 1.24, 'open_shut', 101.49, 259.7),
  ('WSI-01', '2026-10-06', '06:00', 'pagi', 30.28, 'berawan', 5.37, 1068.29, 24, 'production', 9.21, 19.21, 230.3, 227.51, 298.28, 39.93, 52.02, null, null, 'normal', 133.18, 212.18),
  ('CAL-01', '2026-10-06', '14:00', 'siang', 29.43, 'cerah', 28.13, 0.08, 3.28, 'production', 1.19, 0.14, null, null, null, 0.26, null, 7, 1.5, 'open_shut', 104.74, 267.02),
  ('WSI-01', '2026-10-07', '06:00', 'pagi', 30.97, 'cerah', 5.43, 1078.75, 24, 'production', 10.46, 19.98, 232.68, 229.86, 297.07, 35.53, 52.61, null, null, 'normal', 130.78, 193.32),
  ('CAL-01', '2026-10-07', '14:00', 'siang', 31.11, 'cerah', 27.28, 0.12, 3.26, 'production', 2.13, 0.94, null, null, null, 0.07, null, 7, 1.77, 'open_shut', 104.86, 268.79),
  ('WSI-01', '2026-10-08', '06:00', 'pagi', 32.11, 'hujan_lebat', 5.31, 1059.5, 24, 'production', 9.99, 20.61, 232.09, 228.5, 299.91, 39.41, 52.74, null, null, 'normal', 134.46, 208.94),
  ('CAL-01', '2026-10-08', '14:00', 'siang', 28.5, 'berawan', 27.08, 0.08, 3.4, 'production', 1.37, 0.59, null, null, null, 2.36, null, 7, 1.6, 'open_shut', 107.97, 277.6),
  ('WSI-01', '2026-10-09', '06:00', 'pagi', 32.59, 'hujan_ringan', 5.24, 1041.14, 24, 'production', 9.88, 18.32, 234.37, 233.99, 297.26, 38.1, 53, null, null, 'normal', 130.8, 207.05),
  ('CAL-01', '2026-10-09', '14:00', 'siang', 29.03, 'cerah', 27.66, 0.09, 3.1, 'production', 1.95, 1.58, null, null, null, 3.8, null, 8, 1.41, 'open_shut', 97.93, 277.72),
  ('WSI-01', '2026-10-10', '06:00', 'pagi', 27.21, 'berawan', 5.4, 1077.36, 24, 'production', 8.09, 20.59, 237.59, 233.57, 280.04, 34.52, 52.59, null, null, 'normal', 126.78, 199.51),
  ('CAL-01', '2026-10-10', '14:00', 'siang', 28.48, 'hujan_ringan', 27.94, 0.27, 3.36, 'production', 1.3, 2, null, null, null, 3.62, null, 7, 1.73, 'open_shut', 107.77, 272.79),
  ('WSI-01', '2026-10-11', '06:00', 'pagi', 28.33, 'cerah', 5.41, 1078.88, 24, 'production', 8.03, 20.91, 229.9, 229.72, 298.81, 35.18, 52.26, null, null, 'normal', 127.42, 214.38),
  ('CAL-01', '2026-10-11', '14:00', 'siang', 32.23, 'hujan_ringan', 28.03, 0.06, 2.69, 'production', 0.61, 0.18, null, null, null, 1.78, null, 6, 1.52, 'open_shut', 103.56, 260.85),
  ('WSI-01', '2026-10-12', '06:00', 'pagi', 28.28, 'cerah', 5.19, 1029.97, 24, 'production', 8.92, 19.85, 237.47, 231.66, 295.77, 37.16, 50.2, null, null, 'normal', 132.13, 196.35),
  ('CAL-01', '2026-10-12', '14:00', 'siang', 29.29, 'hujan_ringan', 28.2, 0.3, 3, 'production', 0.57, 1.93, null, null, null, 3.58, null, 8, 1.72, 'open_shut', 99.29, 256.09),
  ('WSI-01', '2026-10-13', '06:00', 'pagi', 28.92, 'hujan_ringan', 5.39, 1072.32, 24, 'production', 9.52, 18.2, 237.23, 237.21, 290.41, 33.54, 51.43, null, null, 'normal', 121.25, 190.08),
  ('CAL-01', '2026-10-13', '14:00', 'siang', 30.21, 'berawan', 27.92, 0.34, 3.32, 'production', 0.64, 1.16, null, null, null, 1.69, null, 6, 1.56, 'open_shut', 99.43, 274.32),
  ('WSI-01', '2026-10-14', '06:00', 'pagi', 32.39, 'cerah', 5.33, 1061.71, 24, 'production', 8.17, 21, 231.99, 230.66, 299.22, 36.12, 51.75, null, null, 'normal', 130.35, 209.1),
  ('CAL-01', '2026-10-14', '14:00', 'siang', 30.87, 'cerah', 27.08, 0.28, 2.9, 'production', 2.47, 1.45, null, null, null, 1.49, null, 7, 1.59, 'open_shut', 100.66, 279.61),
  ('WSI-01', '2026-10-15', '06:00', 'pagi', 32.92, 'berawan', 5.19, 1030.2, 24, 'production', 8.56, 20.11, 236.92, 233.11, 301.54, 37.69, 51.37, null, null, 'normal', 120.83, 213.93),
  ('CAL-01', '2026-10-15', '14:00', 'siang', 30.22, 'cerah', 27.8, 0.15, 3.11, 'production', 2.57, 1.47, null, null, null, 3.24, null, 6, 1.52, 'open_shut', 114.38, 278.2),
  ('WSI-01', '2026-10-16', '06:00', 'pagi', 29.98, 'hujan_lebat', 5.16, 1031.78, 24, 'production', 8.9, 18.44, 233.61, 233.05, 283.97, 40.76, 51.82, null, null, 'normal', 131.96, 200.37),
  ('CAL-01', '2026-10-16', '14:00', 'siang', 31.15, 'berawan', 27.34, 0.37, 2.61, 'production', 2.93, 1.65, null, null, null, 0.19, null, 7, 1.52, 'open_shut', 96.7, 289.33),
  ('WSI-01', '2026-10-17', '06:00', 'pagi', 30.7, 'berawan', 5.12, 1018.45, 24, 'production', 9.65, 19.07, 229.94, 228.74, 290.34, 33.55, 50.14, null, null, 'normal', 131, 209.06),
  ('CAL-01', '2026-10-17', '14:00', 'siang', 33.56, 'cerah', 28.06, 0.15, 3.15, 'production', 1.6, 1.27, null, null, null, 2.33, null, 8, 1.41, 'open_shut', 104.31, 264.53),
  ('WSI-01', '2026-10-18', '06:00', 'pagi', 27.52, 'berawan', 5.07, 1006.82, 24, 'production', 8.51, 20.33, 228.25, 227.63, 291.59, 39.16, 51.64, null, null, 'normal', 128.12, 204.14),
  ('CAL-01', '2026-10-18', '14:00', 'siang', 33.79, 'cerah', 26.35, 0.22, 3.94, 'production', 1.5, 1.56, null, null, null, 2.23, null, 7, 1.44, 'open_shut', 95.29, 272.25),
  ('WSI-01', '2026-10-19', '06:00', 'pagi', 29.83, 'cerah', 5.1, 1011.37, 24, 'production', 8.7, 18.13, 231.28, 228.1, 297.94, 37.68, 51.71, null, null, 'normal', 131.43, 205.86),
  ('CAL-01', '2026-10-19', '14:00', 'siang', 33.03, 'cerah', 27.98, 0.34, 3.19, 'production', 0.98, 0.76, null, null, null, 2.24, null, 7, 1.73, 'open_shut', 103.9, 260.83),
  ('WSI-01', '2026-10-20', '06:00', 'pagi', 27.78, 'hujan_ringan', 5.27, 1053.51, 24, 'production', 9.79, 20.14, 230.6, 230.11, 295.13, 40.52, 50.52, null, null, 'normal', 127.97, 211.83),
  ('CAL-01', '2026-10-20', '14:00', 'siang', 30.14, 'berawan', 27.06, 0.07, 3.37, 'production', 1.56, 1.52, null, null, null, 1.3, null, 7, 1.57, 'open_shut', 98.16, 279.48),
  ('WSI-01', '2026-10-21', '06:00', 'pagi', 29.05, 'cerah', 5.09, 1009.91, 24, 'production', 9.68, 20.73, 234.13, 229.65, 296.3, 33.1, 51.25, null, null, 'normal', 129.06, 203.76),
  ('CAL-01', '2026-10-21', '14:00', 'siang', 30.34, 'berawan', 26.28, 0.37, 3.25, 'production', 0.58, 0.27, null, null, null, 1.58, null, 7, 1.78, 'open_shut', 97.52, 255.71),
  ('WSI-01', '2026-10-22', '06:00', 'pagi', 30.6, 'berawan', 5.07, 1005.8, 24, 'production', 10.39, 20.76, 235.64, 230.38, 301.94, 35.33, 51.97, null, null, 'normal', 132.66, 200.44),
  ('CAL-01', '2026-10-22', '14:00', 'siang', 33.68, 'hujan_lebat', 27.21, 0.12, 3.11, 'production', 1.99, 1, null, null, null, 2.29, null, 7, 1.2, 'open_shut', 109.75, 269.44),
  ('WSI-01', '2026-10-23', '06:00', 'pagi', 29.43, 'cerah', 4.93, 976.74, 24, 'production', 10.37, 18.42, 233.92, 228.46, 294.39, 38.21, 51.8, null, null, 'normal', 132.3, 200.78),
  ('CAL-01', '2026-10-23', '14:00', 'siang', 32.31, 'berawan', 26.24, 0.05, 2.55, 'production', 1.17, 1.65, null, null, null, 2, null, 6, 1.6, 'open_shut', 106.68, 272.28),
  ('WSI-01', '2026-10-24', '06:00', 'pagi', 29.66, 'hujan_ringan', 5, 1000.12, 24, 'production', 8.15, 18.91, 231.14, 227.45, 300.85, 38.79, 51.74, null, null, 'normal', 120.63, 197.6),
  ('CAL-01', '2026-10-24', '14:00', 'siang', 29.13, 'hujan_lebat', 26.92, 0.1, 3.05, 'production', 0.03, 1.14, null, null, null, 0.15, null, 7, 1.28, 'open_shut', 108.38, 259.23),
  ('WSI-01', '2026-10-25', '06:00', 'pagi', 29.37, 'berawan', 4.97, 992.93, 24, 'production', 9.41, 18.46, 233.77, 232.09, 282.37, 35.66, 52.85, null, null, 'normal', 131.63, 192.17),
  ('CAL-01', '2026-10-25', '14:00', 'siang', 33.72, 'berawan', 27.71, 0.21, 3.27, 'production', 2.5, 0.58, null, null, null, 1.8, null, 7, 1.34, 'open_shut', 100.5, 257.59),
  ('WSI-01', '2026-10-26', '06:00', 'pagi', 29.59, 'cerah', 4.87, 964.56, 24, 'production', 10.41, 18.6, 234.56, 229.05, 292.93, 35.13, 50.54, null, null, 'normal', 126.56, 214.47),
  ('CAL-01', '2026-10-26', '14:00', 'siang', 32.71, 'hujan_lebat', 26.53, 0.05, 2.55, 'production', 0.39, 1.58, null, null, null, 2.65, null, 6, 1.75, 'open_shut', 110.03, 258.94),
  ('WSI-01', '2026-10-27', '06:00', 'pagi', 28.01, 'cerah', 4.99, 996.14, 24, 'production', 10.45, 19.7, 231, 226.18, 303.63, 38.27, 51.59, null, null, 'normal', 126.96, 195.97),
  ('CAL-01', '2026-10-27', '14:00', 'siang', 31.55, 'cerah', 27.15, 0.3, 3.44, 'production', 2.85, 1.75, null, null, null, 3.84, null, 7, 1.32, 'open_shut', 96.54, 257.32),
  ('WSI-01', '2026-10-28', '06:00', 'pagi', 28.61, 'cerah', 5.04, 1007.45, 24, 'production', 8.99, 19.63, 233.51, 228.55, 303.16, 35.03, 52.16, null, null, 'normal', 129.31, 213.24),
  ('CAL-01', '2026-10-28', '14:00', 'siang', 29.45, 'berawan', 27.63, 0.36, 2.88, 'production', 0.65, 1.38, null, null, null, 3.31, null, 7, 1.38, 'open_shut', 104.29, 278.11),
  ('WSI-01', '2026-10-29', '06:00', 'pagi', 29.67, 'hujan_lebat', 5.05, 1000.32, 24, 'production', 8.82, 20.88, 229.77, 227.24, 282.77, 34.03, 52.36, null, null, 'normal', 126.72, 202.86),
  ('CAL-01', '2026-10-29', '14:00', 'siang', 30.27, 'berawan', 27.34, 0.37, 3.19, 'production', 2.91, 1.59, null, null, null, 2.73, null, 7, 1.22, 'open_shut', 101.31, 286.21),
  ('WSI-01', '2026-10-30', '06:00', 'pagi', 30.38, 'berawan', 4.94, 984.5, 24, 'production', 10.18, 18.83, 229.22, 226.39, 301.88, 37.11, 50.94, null, null, 'normal', 122.82, 212.27),
  ('CAL-01', '2026-10-30', '14:00', 'siang', 28.77, 'cerah', 26.31, 0.13, 3.08, 'production', 0.64, 1.04, null, null, null, 3.81, null, 6, 1.29, 'open_shut', 109.49, 287.92),
  ('WSI-01', '2026-10-31', '06:00', 'pagi', 28.08, 'cerah', 5.06, 1008.2, 24, 'production', 10.26, 18.63, 229.76, 225.15, 283.28, 40, 50.39, null, null, 'normal', 134.76, 207.6),
  ('CAL-01', '2026-10-31', '14:00', 'siang', 31.11, 'cerah', 26.99, 0.34, 2.91, 'production', 0.33, 1.97, null, null, null, 1.48, null, 6, 1.32, 'open_shut', 99.83, 265.26),
  ('WSI-01', '2026-11-01', '06:00', 'pagi', 27.61, 'hujan_lebat', 5.05, 1002.79, 24, 'production', 8.43, 20.63, 235.66, 230.48, 292.48, 35.71, 51.75, null, null, 'normal', 131.56, 195.37),
  ('CAL-01', '2026-11-01', '14:00', 'siang', 31.72, 'cerah', 27.27, 0.27, 2.88, 'production', 1.87, 0.08, null, null, null, 2.08, null, 6, 1.3, 'open_shut', 108.55, 255.1),
  ('WSI-01', '2026-11-02', '06:00', 'pagi', 28.91, 'cerah', 4.84, 960.03, 24, 'production', 9.36, 20.74, 231.24, 230.76, 289.82, 39.86, 51.94, null, null, 'normal', 127.96, 193.82),
  ('CAL-01', '2026-11-02', '14:00', 'siang', 31.92, 'cerah', 25.89, 0.21, 2.9, 'production', 0.21, 1.25, null, null, null, 3.89, null, 7, 1.63, 'open_shut', 100.32, 256.02),
  ('WSI-01', '2026-11-03', '06:00', 'pagi', 31.9, 'berawan', 4.77, 943.76, 24, 'production', 8.45, 19.06, 232.53, 230.49, 300.57, 33.15, 51.25, null, null, 'normal', 132.13, 194.04),
  ('CAL-01', '2026-11-03', '14:00', 'siang', 31.94, 'cerah', 26.82, 0.19, 3.07, 'production', 2.12, 0.24, null, null, null, 2.54, null, 7, 1.79, 'open_shut', 99.05, 278.8),
  ('WSI-01', '2026-11-04', '06:00', 'pagi', 29.86, 'cerah', 4.94, 984.13, 24, 'production', 9.12, 18.41, 229.03, 226.43, 304.89, 36.13, 50.75, null, null, 'normal', 120.7, 208.54),
  ('CAL-01', '2026-11-04', '14:00', 'siang', 29.49, 'hujan_ringan', 25.84, 0, 3.7, 'production', 0.89, 1.2, null, null, null, 2.51, null, 7, 1.42, 'open_shut', 99.33, 272.88),
  ('WSI-01', '2026-11-05', '06:00', 'pagi', 30.77, 'hujan_ringan', 4.79, 953.98, 24, 'production', 9.64, 18.04, 237.73, 236.02, 302.71, 34.47, 51.51, null, null, 'normal', 125.69, 205.89),
  ('CAL-01', '2026-11-05', '14:00', 'siang', 28.73, 'cerah', 26.29, 0.22, 3.76, 'production', 2.53, 0.69, null, null, null, 1.8, null, 7, 1.67, 'open_shut', 98.12, 270.62),
  ('WSI-01', '2026-11-06', '06:00', 'pagi', 31.66, 'berawan', 4.76, 943.45, 24, 'production', 10.19, 19.57, 231.75, 231.13, 299.82, 36.74, 51.63, null, null, 'normal', 132, 208.08),
  ('CAL-01', '2026-11-06', '14:00', 'siang', 33.92, 'berawan', 25.91, 0.19, 3.12, 'production', 0.11, 1.75, null, null, null, 3.49, null, 8, 1.5, 'open_shut', 104.51, 255.84),
  ('WSI-01', '2026-11-07', '06:00', 'pagi', 28.58, 'cerah', 4.82, 961.29, 24, 'production', 8.8, 20.67, 233.36, 232.19, 287.13, 37.44, 52.38, null, null, 'normal', 125.2, 198.96),
  ('CAL-01', '2026-11-07', '14:00', 'siang', 28.36, 'cerah', 25.13, 0.19, 2.91, 'production', 2.11, 1.13, null, null, null, 1.04, null, 7, 1.63, 'open_shut', 108.91, 269.8),
  ('WSI-01', '2026-11-08', '06:00', 'pagi', 30.94, 'berawan', 4.8, 952.16, 24, 'production', 9.91, 19.76, 232.14, 230.54, 288.86, 40.91, 51.16, null, null, 'normal', 130.97, 211.64),
  ('CAL-01', '2026-11-08', '14:00', 'siang', 28.3, 'berawan', 25.83, 0.36, 2.96, 'production', 1.78, 1.22, null, null, null, 3.67, null, 7, 1.62, 'open_shut', 98.33, 257.02),
  ('WSI-01', '2026-11-09', '06:00', 'pagi', 30.46, 'hujan_ringan', 4.88, 971.38, 24, 'production', 9.7, 18.61, 235.6, 233.65, 280.3, 40.89, 50.66, null, null, 'normal', 134.72, 192.04),
  ('CAL-01', '2026-11-09', '14:00', 'siang', 32.28, 'berawan', 27.02, 0.07, 3.85, 'production', 2.25, 0.06, null, null, null, 2.02, null, 8, 1.78, 'open_shut', 96.17, 273.65),
  ('WSI-01', '2026-11-10', '06:00', 'pagi', 30.54, 'cerah', 4.72, 938.01, 24, 'production', 8.16, 18.21, 233.01, 227.82, 294.6, 38.46, 52.34, null, null, 'normal', 121.37, 214.42),
  ('CAL-01', '2026-11-10', '14:00', 'siang', 31.36, 'cerah', 25.33, 0.06, 3.06, 'production', 1.5, 0.31, null, null, null, 2.22, null, 8, 1.23, 'open_shut', 96.97, 276.8),
  ('WSI-01', '2026-11-11', '06:00', 'pagi', 32.7, 'cerah', 4.59, 914.49, 24, 'production', 8.46, 19.09, 233.93, 229.4, 294.79, 33.88, 52.02, null, null, 'normal', 121.8, 191.68),
  ('CAL-01', '2026-11-11', '14:00', 'siang', 29.21, 'berawan', 25.25, 0, 3.57, 'production', 0.61, 1.09, null, null, null, 3.52, null, 7, 1.46, 'open_shut', 105.03, 288.33),
  ('WSI-01', '2026-11-12', '06:00', 'pagi', 27.81, 'cerah', 4.56, 912.88, 24, 'production', 9.08, 20.55, 232.3, 227.54, 295.49, 33.44, 52.92, null, null, 'normal', 122.06, 213.63),
  ('CAL-01', '2026-11-12', '14:00', 'siang', 32.92, 'cerah', 26.46, 0.13, 3.12, 'production', 1.43, 1.8, null, null, null, 0.27, null, 6, 1.39, 'open_shut', 95.94, 262.8),
  ('WSI-01', '2026-11-13', '06:00', 'pagi', 31.88, 'berawan', 4.68, 927.38, 24, 'production', 10.01, 19.58, 234.33, 230.34, 290.92, 40.53, 52.85, null, null, 'normal', 130.72, 199.29),
  ('CAL-01', '2026-11-13', '14:00', 'siang', 30.9, 'cerah', 25.74, 0.37, 3.83, 'production', 1.45, 1.77, null, null, null, 3.35, null, 7, 1.74, 'open_shut', 95.45, 267.58),
  ('WSI-01', '2026-11-14', '06:00', 'pagi', 28.19, 'cerah', 4.61, 915.96, 24, 'production', 8.91, 19.2, 233.91, 228.81, 280.51, 33.65, 51.82, null, null, 'normal', 122.29, 204.25),
  ('CAL-01', '2026-11-14', '14:00', 'siang', 29.06, 'hujan_ringan', 26.63, 0.38, 3.69, 'production', 2.81, 1.65, null, null, null, 2.15, null, 8, 1.77, 'open_shut', 102.72, 275.94),
  ('WSI-01', '2026-11-15', '06:00', 'pagi', 31.49, 'hujan_lebat', 4.76, 945.02, 24, 'production', 9.9, 20.41, 237.12, 234.43, 280.96, 40.72, 51.94, null, null, 'normal', 130.7, 197.12),
  ('CAL-01', '2026-11-15', '14:00', 'siang', 28.63, 'berawan', 25.3, 0.05, 3.06, 'production', 2.56, 0.09, null, null, null, 1.25, null, 8, 1.79, 'open_shut', 112.7, 285.35),
  ('WSI-01', '2026-11-16', '06:00', 'pagi', 27.58, 'hujan_ringan', 4.64, 918.52, 24, 'production', 8.46, 20.64, 234.77, 231.75, 287.25, 35.66, 52.66, null, null, 'normal', 124.99, 200.88),
  ('CAL-01', '2026-11-16', '14:00', 'siang', 30.28, 'cerah', 24.88, 0.35, 3.71, 'production', 2.6, 1.05, null, null, null, 3.57, null, 6, 1.26, 'open_shut', 105.44, 274.89),
  ('WSI-01', '2026-11-17', '06:00', 'pagi', 32.35, 'berawan', 4.76, 947.82, 24, 'production', 10.05, 18.41, 234.91, 231.19, 285.41, 34.83, 50.59, null, null, 'normal', 124.49, 204.5),
  ('CAL-01', '2026-11-17', '14:00', 'siang', 30.11, 'hujan_lebat', 25.61, 0.26, 3.56, 'production', 2.87, 0.96, null, null, null, 3.3, null, 7, 1.72, 'open_shut', 103.27, 287.6),
  ('WSI-01', '2026-11-18', '06:00', 'pagi', 31.45, 'cerah', 4.64, 928.66, 24, 'production', 9.09, 19.98, 230.28, 229.01, 299.68, 38.11, 52.08, null, null, 'normal', 130.2, 207.29),
  ('CAL-01', '2026-11-18', '14:00', 'siang', 33.38, 'hujan_lebat', 25.24, 0.28, 3.12, 'production', 2.18, 1.05, null, null, null, 3.18, null, 7, 1.31, 'open_shut', 110.11, 257),
  ('WSI-01', '2026-11-19', '06:00', 'pagi', 29.28, 'hujan_lebat', 4.45, 888.38, 24, 'production', 9.89, 18.34, 235.84, 235.52, 299.16, 35.92, 52.57, null, null, 'normal', 121.86, 201.72),
  ('CAL-01', '2026-11-19', '14:00', 'siang', 32.83, 'hujan_lebat', 26.65, 0.22, 2.79, 'production', 2.05, 0.99, null, null, null, 2.22, null, 7, 1.79, 'open_shut', 111.42, 280.52),
  ('WSI-01', '2026-11-20', '06:00', 'pagi', 29.84, 'berawan', 4.54, 905.12, 24, 'production', 10.44, 19.96, 229.18, 226.13, 288.46, 38.16, 50.97, null, null, 'normal', 132.64, 214.32),
  ('CAL-01', '2026-11-20', '14:00', 'siang', 29.95, 'hujan_ringan', 24.92, 0.21, 2.57, 'production', 0.69, 1.55, null, null, null, 1.48, null, 7, 1.29, 'open_shut', 109.73, 256.31),
  ('WSI-01', '2026-11-21', '06:00', 'pagi', 27.46, 'cerah', 4.43, 882.03, 24, 'production', 8.51, 20.74, 229.93, 229.06, 287.79, 38.89, 51.57, null, null, 'normal', 123.24, 207.37),
  ('CAL-01', '2026-11-21', '14:00', 'siang', 30.21, 'berawan', 26.5, 0.34, 3.56, 'production', 2.58, 1.13, null, null, null, 3.57, null, 7, 1.69, 'open_shut', 101.14, 273.59),
  ('WSI-01', '2026-11-22', '06:00', 'pagi', 32.32, 'hujan_ringan', 4.53, 898.58, 24, 'production', 8.47, 18.84, 236.5, 231.91, 289.66, 38.6, 51.65, null, null, 'normal', 134.85, 209.08),
  ('CAL-01', '2026-11-22', '14:00', 'siang', 30.92, 'cerah', 26.15, 0.07, 3.49, 'production', 1.62, 0.79, null, null, null, 0.4, null, 8, 1.55, 'open_shut', 105.32, 265.91),
  ('WSI-01', '2026-11-23', '06:00', 'pagi', 32.34, 'cerah', 4.59, 909.65, 24, 'production', 9.57, 18.57, 233.07, 228.39, 291.84, 34.97, 52.56, null, null, 'normal', 131.36, 202.24),
  ('CAL-01', '2026-11-23', '14:00', 'siang', 30.05, 'hujan_ringan', 25.25, 0.04, 3.87, 'production', 2.39, 1.29, null, null, null, 2.19, null, 6, 1.76, 'open_shut', 95.04, 274.81),
  ('WSI-01', '2026-11-24', '06:00', 'pagi', 27.87, 'hujan_ringan', 4.56, 904.2, 24, 'production', 10.14, 19.45, 235.28, 233.71, 290.94, 35.34, 51.71, null, null, 'normal', 126, 191.77),
  ('CAL-01', '2026-11-24', '14:00', 'siang', 29.31, 'hujan_ringan', 26, 0.16, 2.65, 'production', 0.85, 0.25, null, null, null, 3.19, null, 7, 1.77, 'open_shut', 95.11, 283.76),
  ('WSI-01', '2026-11-25', '06:00', 'pagi', 30, 'cerah', 4.47, 900.14, 24, 'production', 9, 20, 236, 233, 296, 38, 53, null, null, 'normal', 128, 205),
  ('CAL-01', '2026-11-25', '14:00', 'siang', 31, 'berawan', 25.08, 0, 3, 'production', 0, 0, null, null, null, 0, null, 7, 1.5, 'open_shut', 110, 280)
on conflict (well_id, date) do nothing;
-- ---------- 7. Seed stock & lifting (SPU KBE, SOT MOS Menggung) ----------
insert into public.stock_kbe (date, opening_stock, oil_production, crude_transfer, closing_stock)
values
  ('2026-09-27', 350, 34.34, 0, 384.34),
  ('2026-09-28', 384.34, 32.99, 0, 417.33),
  ('2026-09-29', 417.33, 32.75, 0, 450.08),
  ('2026-09-30', 450.08, 34.36, 0, 484.44),
  ('2026-10-01', 484.44, 34.08, 0, 518.52),
  ('2026-10-02', 518.52, 33.71, 0, 552.23),
  ('2026-10-03', 552.23, 33.38, 0, 585.61),
  ('2026-10-04', 585.61, 32.54, 0, 618.15),
  ('2026-10-05', 618.15, 32.2, 0, 650.35),
  ('2026-10-06', 650.35, 33.5, 0, 683.85),
  ('2026-10-07', 683.85, 32.71, 0, 716.56),
  ('2026-10-08', 716.56, 32.39, 0, 748.95),
  ('2026-10-09', 748.95, 32.9, 100, 681.85),
  ('2026-10-10', 681.85, 33.34, 0, 715.19),
  ('2026-10-11', 715.19, 33.44, 0, 748.63),
  ('2026-10-12', 748.63, 33.39, 0, 782.02),
  ('2026-10-13', 782.02, 33.31, 0, 815.33),
  ('2026-10-14', 815.33, 32.41, 0, 847.74),
  ('2026-10-15', 847.74, 32.99, 0, 880.73),
  ('2026-10-16', 880.73, 32.5, 0, 913.23),
  ('2026-10-17', 913.23, 33.18, 0, 946.41),
  ('2026-10-18', 946.41, 31.42, 100, 877.83),
  ('2026-10-19', 877.83, 33.08, 0, 910.91),
  ('2026-10-20', 910.91, 32.33, 100, 843.24),
  ('2026-10-21', 843.24, 31.37, 0, 874.61),
  ('2026-10-22', 874.61, 32.28, 0, 906.89),
  ('2026-10-23', 906.89, 31.17, 0, 938.06),
  ('2026-10-24', 938.06, 31.92, 0, 969.98),
  ('2026-10-25', 969.98, 32.68, 0, 1002.66),
  ('2026-10-26', 1002.66, 31.4, 0, 1034.06),
  ('2026-10-27', 1034.06, 32.14, 0, 1066.2),
  ('2026-10-28', 1066.2, 32.67, 0, 1098.87),
  ('2026-10-29', 1098.87, 32.39, 0, 1131.26),
  ('2026-10-30', 1131.26, 31.25, 0, 1162.51),
  ('2026-10-31', 1162.51, 32.05, 0, 1194.56),
  ('2026-11-01', 1194.56, 32.32, 0, 1226.88),
  ('2026-11-02', 1226.88, 30.73, 0, 1257.61),
  ('2026-11-03', 1257.61, 31.59, 0, 1289.2),
  ('2026-11-04', 1289.2, 30.78, 0, 1319.98),
  ('2026-11-05', 1319.98, 31.08, 0, 1351.06),
  ('2026-11-06', 1351.06, 30.67, 0, 1381.73),
  ('2026-11-07', 1381.73, 29.95, 0, 1411.68),
  ('2026-11-08', 1411.68, 30.63, 0, 1442.31),
  ('2026-11-09', 1442.31, 31.9, 0, 1474.21),
  ('2026-11-10', 1474.21, 30.05, 0, 1504.26),
  ('2026-11-11', 1504.26, 29.84, 0, 1534.1),
  ('2026-11-12', 1534.1, 31.02, 0, 1565.12),
  ('2026-11-13', 1565.12, 30.42, 0, 1595.54),
  ('2026-11-14', 1595.54, 31.24, 0, 1626.78),
  ('2026-11-15', 1626.78, 30.06, 0, 1656.84),
  ('2026-11-16', 1656.84, 29.52, 100, 1586.36),
  ('2026-11-17', 1586.36, 30.37, 100, 1516.73),
  ('2026-11-18', 1516.73, 29.88, 100, 1446.61),
  ('2026-11-19', 1446.61, 31.1, 100, 1377.71),
  ('2026-11-20', 1377.71, 29.46, 0, 1407.17),
  ('2026-11-21', 1407.17, 30.93, 0, 1438.1),
  ('2026-11-22', 1438.1, 30.68, 0, 1468.78),
  ('2026-11-23', 1468.78, 29.84, 0, 1498.62),
  ('2026-11-24', 1498.62, 30.56, 0, 1529.18),
  ('2026-11-25', 1529.18, 29.55, 0, 1558.73)
on conflict (date) do nothing;

insert into public.stock_mos (date, opening_stock, prod_receipt, lifting_crude, lifting_quantity_total, losses, available_to_lift, closing_stock)
values
  ('2026-09-27', 2700, 34.34, 0, 0, 0.38, 2733.96, 2733.96),
  ('2026-09-28', 2733.96, 32.99, 0, 0, 0.08, 2766.87, 2766.87),
  ('2026-09-29', 2766.87, 32.75, 0, 0, 0.33, 2799.29, 2799.29),
  ('2026-09-30', 2799.29, 34.36, 0, 0, 0.03, 2833.62, 2833.62),
  ('2026-10-01', 2833.62, 34.08, 0, 0, 0.16, 2867.54, 2867.54),
  ('2026-10-02', 2867.54, 33.71, 0, 0, 0.25, 2901, 2901),
  ('2026-10-03', 2901, 33.38, 0, 0, 0.11, 2934.27, 2934.27),
  ('2026-10-04', 2934.27, 32.54, 0, 0, 0.36, 2966.45, 2966.45),
  ('2026-10-05', 2966.45, 32.2, 0, 0, 0.29, 2998.36, 2998.36),
  ('2026-10-06', 2998.36, 33.5, 0, 0, 0.31, 3031.55, 3031.55),
  ('2026-10-07', 3031.55, 32.71, 0, 0, 0.17, 3064.09, 3064.09),
  ('2026-10-08', 3064.09, 32.39, 0, 0, 0.34, 3096.14, 3096.14),
  ('2026-10-09', 3096.14, 32.9, 0, 0, 0.18, 3128.86, 3128.86),
  ('2026-10-10', 3128.86, 33.34, 0, 0, 0.09, 3162.11, 3162.11),
  ('2026-10-11', 3162.11, 33.44, 0, 0, 0.36, 3195.19, 3195.19),
  ('2026-10-12', 3195.19, 33.39, 0, 0, 0.02, 3228.56, 3228.56),
  ('2026-10-13', 3228.56, 33.31, 0, 0, 0.31, 3261.56, 3261.56),
  ('2026-10-14', 3261.56, 32.41, 0, 0, 0.08, 3293.89, 3293.89),
  ('2026-10-15', 3293.89, 32.99, 0, 0, 0.29, 3326.59, 3326.59),
  ('2026-10-16', 3326.59, 32.5, 250, 250, 0.22, 3358.87, 3108.87),
  ('2026-10-17', 3108.87, 33.18, 0, 250, 0.39, 3141.66, 3141.66),
  ('2026-10-18', 3141.66, 31.42, 0, 250, 0.15, 3172.93, 3172.93),
  ('2026-10-19', 3172.93, 33.08, 0, 250, 0.18, 3205.83, 3205.83),
  ('2026-10-20', 3205.83, 32.33, 0, 250, 0.36, 3237.8, 3237.8),
  ('2026-10-21', 3237.8, 31.37, 0, 250, 0.36, 3268.81, 3268.81),
  ('2026-10-22', 3268.81, 32.28, 0, 250, 0.27, 3300.82, 3300.82),
  ('2026-10-23', 3300.82, 31.17, 0, 250, 0.03, 3331.96, 3331.96),
  ('2026-10-24', 3331.96, 31.92, 0, 250, 0.2, 3363.68, 3363.68),
  ('2026-10-25', 3363.68, 32.68, 0, 250, 0.07, 3396.29, 3396.29),
  ('2026-10-26', 3396.29, 31.4, 0, 250, 0.01, 3427.68, 3427.68),
  ('2026-10-27', 3427.68, 32.14, 0, 250, 0.06, 3459.76, 3459.76),
  ('2026-10-28', 3459.76, 32.67, 0, 250, 0.34, 3492.09, 3492.09),
  ('2026-10-29', 3492.09, 32.39, 0, 250, 0.39, 3524.09, 3524.09),
  ('2026-10-30', 3524.09, 31.25, 0, 250, 0.34, 3555, 3555),
  ('2026-10-31', 3555, 32.05, 0, 250, 0.13, 3586.92, 3586.92),
  ('2026-11-01', 3586.92, 32.32, 0, 250, 0.25, 3618.99, 3618.99),
  ('2026-11-02', 3618.99, 30.73, 0, 250, 0.35, 3649.37, 3649.37),
  ('2026-11-03', 3649.37, 31.59, 0, 250, 0.05, 3680.91, 3680.91),
  ('2026-11-04', 3680.91, 30.78, 0, 250, 0.18, 3711.51, 3711.51),
  ('2026-11-05', 3711.51, 31.08, 0, 250, 0.39, 3742.2, 3742.2),
  ('2026-11-06', 3742.2, 30.67, 0, 250, 0.37, 3772.5, 3772.5),
  ('2026-11-07', 3772.5, 29.95, 0, 250, 0.26, 3802.19, 3802.19),
  ('2026-11-08', 3802.19, 30.63, 0, 250, 0.24, 3832.58, 3832.58),
  ('2026-11-09', 3832.58, 31.9, 250, 500, 0.03, 3864.45, 3614.45),
  ('2026-11-10', 3614.45, 30.05, 0, 500, 0.04, 3644.46, 3644.46),
  ('2026-11-11', 3644.46, 29.84, 0, 500, 0.29, 3674.01, 3674.01),
  ('2026-11-12', 3674.01, 31.02, 0, 500, 0.12, 3704.91, 3704.91),
  ('2026-11-13', 3704.91, 30.42, 0, 500, 0.11, 3735.22, 3735.22),
  ('2026-11-14', 3735.22, 31.24, 0, 500, 0.01, 3766.45, 3766.45),
  ('2026-11-15', 3766.45, 30.06, 0, 500, 0.25, 3796.26, 3796.26),
  ('2026-11-16', 3796.26, 29.52, 0, 500, 0.01, 3825.77, 3825.77),
  ('2026-11-17', 3825.77, 30.37, 0, 500, 0.14, 3856, 3856),
  ('2026-11-18', 3856, 29.88, 0, 500, 0.4, 3885.48, 3885.48),
  ('2026-11-19', 3885.48, 31.1, 0, 500, 0.23, 3916.35, 3916.35),
  ('2026-11-20', 3916.35, 29.46, 0, 500, 0.27, 3945.54, 3945.54),
  ('2026-11-21', 3945.54, 30.93, 0, 500, 0.38, 3976.09, 3976.09),
  ('2026-11-22', 3976.09, 30.68, 250, 750, 0.01, 4006.76, 3756.76),
  ('2026-11-23', 3756.76, 29.84, 0, 750, 0.31, 3786.29, 3786.29),
  ('2026-11-24', 3786.29, 30.56, 0, 750, 0.01, 3816.84, 3816.84),
  ('2026-11-25', 3816.84, 29.55, 0, 750, 0, 3846.39, 3846.39)
on conflict (date) do nothing;
-- ---------- 8. Realtime (optional, for instant model retraining) ----------
do $$
begin
  begin
    alter publication supabase_realtime add table public.daily_production;
  exception when duplicate_object then null;
  end;
end $$;

-- Done. Sign in with: operator / jwells2026
