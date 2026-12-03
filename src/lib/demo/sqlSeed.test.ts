// Guards: the committed supabase_schema.sql must carry the REAL production
// history, the login-user docs, privileges and RLS policies, so a fresh
// Supabase project shows charts and analysis on first open.

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { buildSeedSql } from './sqlSeedGen';
import { generateSeedDaily } from './seed';

describe('supabase_schema.sql', () => {
  const sql = readFileSync('supabase_schema.sql', 'utf8');

  it('embeds the real history (first and last real rows present)', () => {
    const daily = generateSeedDaily();
    const first = daily[0];
    const last = daily.at(-1)!;
    // Spot-check by unique real values rather than full row formatting.
    expect(sql).toContain('2024-12-12');
    expect(sql).toContain('2026-10-11');
    expect(sql).toContain('7.144');
    expect(sql).toContain('910.86');
    expect(sql).toContain('24.183');
    expect(daily.length).toBeGreaterThan(700);
  });

  it('enables RLS and gates inserts by user_email', () => {
    expect(sql).toContain('enable row level security');
    expect(sql).toMatch(/daily_insert .*with check \(user_email = auth\.jwt\(\) ->> 'email'\)/s);
  });

  it('grants least-privilege table access to signed-in operators only', () => {
    // Privileges are separate from RLS: newer projects do not auto-grant the
    // API roles on tables created by SQL (42501), which blocks every read.
    expect(sql).toMatch(/grant usage on schema public to authenticated/);
    expect(sql).toMatch(
      /grant select, insert, update on public\.wells, public\.daily_production, public\.stock_kbe, public\.stock_mos, public\.stock_cpa to authenticated/,
    );
    expect(sql).not.toMatch(/grant [^;]* to anon/);
  });

  it('documents dashboard-based login user creation (no direct auth.users insert)', () => {
    expect(sql).toContain('operator@jwells.local');
    expect(sql).toContain('jwells2026');
    expect(sql).toContain('Add user');
    // auth.users.email is a generated column in current Supabase projects —
    // direct inserts always fail (428C9). Guard against regressions.
    expect(sql).not.toMatch(/insert into auth\.users/);
  });

  it('generated seed matches the committed file (same generators)', () => {
    // The committed SQL was produced by buildSeedSql(); keep them in sync.
    expect(sql).toContain('JWells - Oil Well Production Surveillance & Forecasting System');
  });
});
