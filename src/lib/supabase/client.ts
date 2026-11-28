import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

// Only the anon key ever lives in the client bundle; RLS policies in
// supabase_schema.sql protect the data server-side.
export const isSupabaseConfigured = Boolean(url && anonKey);

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(url as string, anonKey as string)
  : null;

// Login is username-only; Supabase auth receives a synthetic email domain.
export const SYNTHETIC_EMAIL_DOMAIN = 'jwells.local';

export const syntheticEmail = (username: string): string =>
  `${username.trim().toLowerCase()}@${SYNTHETIC_EMAIL_DOMAIN}`;
