import { NextResponse, type NextRequest } from "next/server";
import { getMe } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { classroomEnv } from "@/lib/env";
import { authUrl, makeState } from "@/lib/classroom/google";

/** Starts "Connect Google Classroom" for a batch: checks permission, then sends the person to Google. */
export async function POST(request: NextRequest) {
  const form = await request.formData();
  const batch = String(form.get("batch") ?? "");
  const origin = request.nextUrl.origin;
  const back = new URL(`/batch/${encodeURIComponent(batch)}/classroom`, origin);
  if (!/^[0-9a-f-]{36}$/.test(batch)) return NextResponse.redirect(new URL("/", origin), { status: 303 });
  const me = await getMe();
  if (!me || me === "uninvited") return NextResponse.redirect(new URL("/login", origin), { status: 303 });
  if (!classroomEnv().ready) { back.searchParams.set("error", "notready"); return NextResponse.redirect(back, { status: 303 }); }
  const supabase = await createClient();
  const { data: ok } = await supabase.rpc("can_manage_classroom", { p_batch: batch });
  if (!ok) { back.searchParams.set("error", "denied"); return NextResponse.redirect(back, { status: 303 }); }
  return NextResponse.redirect(authUrl(origin, makeState(batch, me.profileId)), { status: 303 });
}
