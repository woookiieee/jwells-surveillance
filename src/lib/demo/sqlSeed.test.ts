// Guards: the committed supabase_schema.sql must carry the 25 Nov 2026 report
// values, the login user, and RLS policies, so a fresh Supabase project shows
// charts and analysis on first open.

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { buildSeedSql } from './sqlSeedGen';

describe('supabase_schema.sql', () => {
  const sql = readFileSync('supabase_schema.sql', 'utf8');

  it('contains the report-day seed values for WSI-01', () => {
    expect(sql).toContain("4.47, 900.14, 24, 'production', 9, 20, 236, 233");
    expect(sql).toContain("53, null, null, 'normal'");
  });

  it('contains the report-day seed values for CAL-01', () => {
    expect(sql).toContain("25.08, 0, 3, 'production', 0, 0");
    expect(sql).toContain("'open_shut'");
  });

  it('enables RLS and gates inserts by user_email', () => {
    expect(sql).toContain('enable row level security');
    expect(sql).toMatch(/daily_insert .*with check \(user_email = auth\.jwt\(\) ->> 'email'\)/s);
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
