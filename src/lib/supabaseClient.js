import { createClient } from '@supabase/supabase-js';

// Public keys only (safe in the browser). If they are not set, the app runs in guest mode
// with the database and AI turned off instead of crashing.
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || '';
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || '';

export const backendConfigured = Boolean(supabaseUrl && supabaseAnonKey);

export const supabase = createClient(
  backendConfigured ? supabaseUrl : 'https://not-configured.invalid',
  backendConfigured ? supabaseAnonKey : 'not-configured'
);
