import "server-only";
import { createClient as createSupabase } from "@supabase/supabase-js";
import { publicEnv, classroomEnv } from "@/lib/env";

/**
 * A Supabase client with the service key: it bypasses row-level security.
 * Used only by the Classroom sync and student resumes, after the caller's own permission has
 * been checked with their signed-in client. Never import into a client component.
 */
export function createAdminClient() {
  const { supabaseSecret } = classroomEnv();
  if (!supabaseSecret.startsWith("sb_secret_")) throw new Error("SUPABASE_SECRET_KEY is not set.");
  return createSupabase(publicEnv.NEXT_PUBLIC_SUPABASE_URL, supabaseSecret, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
