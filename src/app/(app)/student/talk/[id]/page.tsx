import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireRole } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { TOPIC, STATUS, Thread, type RequestRow } from "../../../talk/shared";
import { ClearDraft } from "../clear-draft";

export const metadata: Metadata = { title: "Talk to Us" };
export const instant = false;

export default async function StudentRequest({ params, searchParams }: PageProps<"/student/talk/[id]">) {
  const me = await requireRole("student");
  const { id } = await params;
  const { sent } = await searchParams;
  const supabase = await createClient();
  const { data } = await supabase.from("support_request").select("*").eq("id", id).maybeSingle();
  if (!data) notFound();
  const r = data as RequestRow;

  return (
    <>
      <div>
        <p className="small muted"><Link href="/student/talk">← Talk to Us</Link></p>
        <h1>{r.subject}</h1>
        <p className="muted">{TOPIC[r.topic]} · <span className={`chip ${STATUS[r.status].chip}`}>{STATUS[r.status].label}</span>{r.mode === "call" && ` · you asked for a call${r.preferred_time ? ` (${r.preferred_time})` : ""}`}</p>
      </div>
      {sent && <ClearDraft />}
      {sent && <p className="notice info" role="status">Sent. The TQC team will reply here, and you&apos;ll see a notification.</p>}
      <Thread request={r} meId={me.profileId} closedNote="This conversation is closed. Start a new one from Talk to Us if you need more help." />
    </>
  );
}
