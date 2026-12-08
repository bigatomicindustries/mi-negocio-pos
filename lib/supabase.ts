import { createClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

export const supabase = createClient(supabaseUrl, supabaseKey, {
  auth: {
    // The recovery page consumes its link in an isolated, in-memory session.
    detectSessionInUrl: typeof window === "undefined" || window.location.pathname !== "/restablecer-contrasena",
  },
});