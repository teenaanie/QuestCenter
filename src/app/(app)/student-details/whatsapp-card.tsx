import { createClient } from "@/lib/supabase/server";
import { myAssignments } from "@/lib/tracking";
import { batchDetail, reminderLink } from "@/lib/batch";
import { waLink } from "@/lib/whatsapp";
import { studentAssignmentsWhatsApp } from "@/lib/notify/text";
import { pendingOf } from "./assignments-card";

/**
 * "Message this student on WhatsApp": QuestConnect writes the message and opens
 * WhatsApp; the sender checks it and presses send. Nothing is sent by the app.
 * The student's phone is read through the database, which decides who may see it.
 */
export async function StudentWhatsAppCard({ studentId, studentName, batch, sender, today }: {
  studentId: string; studentName: string; batch: { id: string; name: string } | null; sender: string; today: string;
}) {
  if (!batch) return null;
  const supabase = await createClient();
  const [assignments, phoneRes, detail] = await Promise.all([
    myAssignments(batch.id, studentId),
    supabase.rpc("student_contact", { p_student: studentId }),
    batchDetail(batch.id),
  ]);
  const phone = (phoneRes.data as string | null) ?? null;
  const firstName = studentName.split(" ")[0];
  const from = sender.trim() || "Your teacher";
  const pendingLink = waLink(phone, studentAssignmentsWhatsApp({
    firstName, batchName: batch.name, sender: from, pending: pendingOf(assignments).map((a) => ({ title: a.title, dueAt: a.dueAt })),
  }));
  const classLink = detail ? reminderLink(detail, today, from, { firstName, phone }) : null;
  return (
    <section className="card stack" aria-labelledby="wa-h" style={{ gap: 8 }}>
      <h2 id="wa-h" style={{ margin: 0 }}>Message {firstName} on WhatsApp</h2>
      <p className="small muted" style={{ margin: 0 }}>
        QuestConnect writes the message and opens WhatsApp; you check it and press send. Nothing goes out by itself.
        {!phone && " No mobile number is saved for this student, so WhatsApp will ask you to choose the chat."}
      </p>
      <div className="form-actions">
        <a className="btn secondary" href={pendingLink} target="_blank" rel="noopener noreferrer">💬 About their assignments ↗</a>
        {classLink && <a className="btn secondary" href={classLink} target="_blank" rel="noopener noreferrer">💬 Class reminder ↗</a>}
      </div>
    </section>
  );
}
