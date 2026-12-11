import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { publicEnv } from "@/lib/env";

/**
 * A Supabase client that acts as the signed-in user, so every query is
 * filtered by the database's row-level security rules (checklist S2).
 */
export async function createClient() {
  // Everything after this runs per request, never while building the page
  // shell. Supabase reads the clock to check session expiry, which Next.js
  // would otherwise flag as a build-time timestamp.
  await connection();
  const cookieStore = await cookies();
  return createServerClient(
    publicEnv.NEXT_PUBLIC_SUPABASE_URL,
    publicEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    {
      cookies: {
        getAll: () => cookieStore.getAll(),
        setAll: (toSet) => {
          try {
            toSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
          } catch {
            // Called from a Server Component, where cookies are read-only.
            // The proxy refreshes the session cookie on the next request instead.
          }
        },
      },
    },
  );
}
