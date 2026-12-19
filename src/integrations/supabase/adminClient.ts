// Re-export the shared client so admin and public pages share one GoTrueClient instance.
export { supabase as adminSupabase } from './client';
