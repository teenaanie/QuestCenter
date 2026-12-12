import { NextResponse, type NextRequest } from "next/server";
import { classroomEnv } from "@/lib/env";
import { syncAll } from "@/lib/classroom/sync";

export const maxDuration = 300;

/** Daily sync of every connected batch, called by Vercel Cron with the CRON_SECRET. */
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "not allowed" }, { status: 401 });
  }
  if (!classroomEnv().ready) return NextResponse.json({ skipped: "Classroom isn't set up" });
  const results = await syncAll();
  return NextResponse.json({ batches: results.length, failed: results.filter((r) => !r.ok).length });
}
