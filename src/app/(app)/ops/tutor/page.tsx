import type { Metadata } from "next";
import Link from "next/link";
import { requireRole } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { PreviewForm } from "./preview-form";

export const metadata: Metadata = { title: "Try the tutor" };
export const instant = false;
export const maxDuration = 60;

export default async function TutorPreviewPage() {
  const me = await requireRole("teacher", "ops", "super_admin");
  const supabase = await createClient();
  const [{ data: programmes }, { data: chunks }] = await Promise.all([
    supabase.from("programme").select("id, title").order("code"),
    supabase.from("content_chunk").select("programme_id"),
  ]);
  const counts = new Map<string, number>();
  for (const c of chunks ?? []) counts.set(c.programme_id, (counts.get(c.programme_id) ?? 0) + 1);

  return (
    <>
      <div>
        <p className="small muted"><Link href={me.role === "teacher" ? "/teacher" : "/ops"}>← Back</Link></p>
        <h1>Try the tutor</h1>
        <p className="muted">
          Ask what a student might ask and see the answer and its sources. Nothing is saved, apart from the AI cost log.
        </p>
      </div>
      <PreviewForm programmes={(programmes ?? []).map((p) => ({ ...p, chunks: counts.get(p.id) ?? 0 }))} />
    </>
  );
}
