import { NextResponse, type NextRequest } from "next/server";
import { getMe } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { exchangeCode, readState, SCOPES } from "@/lib/classroom/google";

/** Google sends the person back here after they allow read-only Classroom access. */
export async function GET(request: NextRequest) {
  const origin = request.nextUrl.origin;
  const me = await getMe();
  if (!me || me === "uninvited") return NextResponse.redirect(new URL("/login", origin));
  const st = readState(request.nextUrl.searchParams.get("state"), me.profileId);
  if (!st) return NextResponse.redirect(new URL("/?classroom=expired", origin));
  const back = new URL(`/batch/${st.batchId}/classroom`, origin);
  const fail = (code: string) => { back.searchParams.set("error", code); return NextResponse.redirect(back); };

  if (request.nextUrl.searchParams.get("error")) return fail("cancelled");
  const code = request.nextUrl.searchParams.get("code");
  if (!code) return fail("cancelled");

  // Permission again, as the signed-in person (state alone isn't enough).
  const supabase = await createClient();
  const { data: ok } = await supabase.rpc("can_manage_classroom", { p_batch: st.batchId });
  if (!ok) return fail("denied");

  let g;
  try { g = await exchangeCode(code, origin); } catch { return fail("google"); }
  const needed = SCOPES.filter((s) => s.startsWith("https://"));
  const granted = g.scopes.split(" ");
  // A broader permission (same name without ".readonly") also allows reading.
  const missing = needed.filter((s) => !granted.includes(s) && !granted.includes(s.replace(/\.readonly$/, "")));
  if (missing.length) {
    back.searchParams.set("missing", missing.map((s) => s.split("/").pop()).join(","));
    back.searchParams.set("granted", granted.filter((s) => s.includes("/auth/classroom")).map((s) => s.split("/").pop()).join(","));
    return fail("scopes");
  }

  const db = createAdminClient();
  if (g.refreshToken) {
    const { error } = await db.rpc("classroom_save_grant", { p_profile: me.profileId, p_email: g.email, p_refresh: g.refreshToken, p_scopes: g.scopes });
    if (error) return fail("save");
  } else {
    const { data } = await db.rpc("classroom_get_grant", { p_profile: me.profileId });
    if (!(data as unknown[] | null)?.length) return fail("norefresh");
  }

  const { data: batch } = await db.from("batch").select("classroom_course_id").eq("id", st.batchId).maybeSingle();
  const { error } = await db.from("classroom_sync").upsert({
    batch_id: st.batchId, connected_by: me.profileId, google_email: g.email,
    course_id: (batch?.classroom_course_id as string | null) ?? null, updated_at: new Date().toISOString(),
  }, { onConflict: "batch_id" });
  if (error) return fail("save");
  await db.from("audit_event").insert({ actor_id: me.profileId, action: "classroom_connect", entity: "batch", entity_id: st.batchId, after: { google_email: g.email } });
  back.searchParams.set("connected", "1");
  return NextResponse.redirect(back);
}
