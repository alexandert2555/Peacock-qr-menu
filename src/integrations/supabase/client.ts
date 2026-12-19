import { createClient } from '@supabase/supabase-js';
import type { Database } from './types';

// Support both NEXT_PUBLIC_* (for Next.js/Vercel compatibility) and VITE_* (for Vite)
const getEnvVar = (nextPublicName: string, viteName: string): string | undefined => {
  if (typeof process !== 'undefined' && process.env) {
    const nextPublic = process.env[nextPublicName];
    if (nextPublic) return nextPublic;
  }
  const viteEnv = import.meta.env as Record<string, string | undefined>;
  if (viteEnv[nextPublicName]) {
    return viteEnv[nextPublicName];
  }
  return viteEnv[viteName];
};

const SUPABASE_URL =
  getEnvVar('NEXT_PUBLIC_SUPABASE_URL', 'VITE_SUPABASE_URL') || '';
const SUPABASE_PUBLISHABLE_KEY =
  getEnvVar('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'VITE_SUPABASE_PUBLISHABLE_KEY') || '';

if (!SUPABASE_URL || !SUPABASE_PUBLISHABLE_KEY) {
  console.error(
    'Missing Supabase environment variables. Please set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY (or NEXT_PUBLIC_ equivalents).',
  );
}

// Single shared Supabase client to avoid duplicate GoTrueClient instances.
export const supabase = createClient<Database>(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: {
    storage: localStorage,
    persistSession: true,
    autoRefreshToken: true,
  },
});
