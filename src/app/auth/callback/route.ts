import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { safeNext } from "@/lib/next-path";

/**
 * Google sign-in and emailed sign-in links both come back here with a one-time
 * code, which is swapped for a session cookie.
 */
export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const failed = new URL("/login?error=callback", url.origin);

  if (!code) return NextResponse.redirect(failed);

  const supabase = await createClient();
  const { error } = await supabase.auth.exchangeCodeForSession(code);
  if (error) {
    console.error("auth callback: code exchange failed", { reason: error.code ?? error.name });
    return NextResponse.redirect(failed);
  }
  return NextResponse.redirect(new URL(safeNext(url.searchParams.get("next")) ?? "/", url.origin));
}
