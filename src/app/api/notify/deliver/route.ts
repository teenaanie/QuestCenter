import { NextResponse, type NextRequest } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { classroomEnv, notifyEnv } from "@/lib/env";
import { deliverPending } from "@/lib/notify/deliver";

export const maxDuration = 60;

function allowed(header: string | null, secret: string) {
  if (!secret || !header) return false;
  const a = Buffer.from(header), b = Buffer.from(`Bearer ${secret}`);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Called by the database every minute while alerts are waiting (app.kick_delivery). */
export async function POST(request: NextRequest) {
  const env = notifyEnv();
  if (!allowed(request.headers.get("authorization"), env.secret)) {
    return NextResponse.json({ error: "not allowed" }, { status: 401 });
  }
  if (!classroomEnv().supabaseSecret.startsWith("sb_secret_")) return NextResponse.json({ skipped: "no service key" });
  if (!env.pushReady && !env.emailReady) return NextResponse.json({ skipped: "push and email aren't set up" });
  return NextResponse.json(await deliverPending());
}
