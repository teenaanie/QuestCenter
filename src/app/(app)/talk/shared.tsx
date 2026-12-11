import "server-only";
import { createClient } from "@/lib/supabase/server";
import { ActionForm } from "../action-form";
import { reply } from "./actions";

export const TOPIC: Record<string, string> = {
  course: "Finishing the course",
  placement: "Placement and jobs",
  other: "Something else about the course",
  concern: "A concern or complaint",
  teacher_feedback: "Feedback about a teacher or class",
};
export const STATUS: Record<string, { label: string; chip: string }> = {
  sent: { label: "Waiting for TQC", chip: "warn" },
  seen: { label: "Seen", chip: "" },
  replied: { label: "Replied", chip: "ok" },
  closed: { label: "Closed", chip: "" },
};

export type RequestRow = {
  id: string; topic: string; mode: string; preferred_time?: string | null; subject: string; status: string; flagged: boolean; founder_only?: boolean;
  created_at: string; updated_at: string; first_response_at: string | null;
  student_id: string; assigned_to: string | null; about_teacher_id: string | null;
};

export function when(iso: string) {
  return new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
}

/** The message thread of one request, with a reply box unless it's closed. */
export async function Thread({ request, meId, closedNote }: { request: RequestRow; meId: string; closedNote: string }) {
  const supabase = await createClient();
  const { data: msgs } = await supabase
    .from("support_message").select("id, body, created_at, author:author_id(id, full_name, role)")
    .eq("request_id", request.id).order("created_at").limit(200);

  return (
    <section className="stack" style={{ gap: 10 }}>
      <ol className="stack" style={{ listStyle: "none", padding: 0, margin: 0, gap: 10 }} aria-label="Messages">
        {(msgs ?? []).map((m) => {
          const a = Array.isArray(m.author) ? m.author[0] : m.author;
          const mine = a?.id === meId;
          const fromStudent = a?.id === request.student_id;
          return (
            <li key={m.id} className={`bubble ${mine ? "me" : "tutor"}`}>
              <p className="small muted" style={{ margin: "0 0 4px" }}>
                {mine ? "You" : fromStudent ? a?.full_name : `${a?.full_name ?? "TQC"} · TQC`} · {when(m.created_at)}
              </p>
              <p style={{ margin: 0, whiteSpace: "pre-wrap" }}>{m.body}</p>
            </li>
          );
        })}
      </ol>
      {request.status === "closed" ? (
        <p className="small muted">{closedNote}</p>
      ) : (
        <div className="card">
          <ActionForm action={reply} hidden={{ requestId: request.id }} label="Send" pendingLabel="Sending…" variant="primary">
            <label htmlFor="body">Your message</label>
            <textarea id="body" name="body" rows={3} maxLength={4000} required />
          </ActionForm>
        </div>
      )}
    </section>
  );
}
