import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireRole } from "@/lib/session";
import { formatDate, todayIST } from "@/lib/data";
import { batchDetail, canEditBatch } from "@/lib/batch";
import { latestClassDate } from "@/lib/schedule";
import { checkMeet, meetCode } from "@/lib/meet";

export const metadata: Metadata = { title: "Google Meet attendance" };
export const instant = false;

const WHY: Record<string, string> = {
  "no-link": "This batch has no online class link yet. Add the Google Meet link on the batch page.",
  "not-meet": "The online class link isn't a Google Meet link (meet.google.com/abc-defg-hij), so there's nothing to read.",
  "not-set-up": "Google isn't set up on this copy of QuestConnect yet (the Google keys are missing).",
  "not-connected": "No Google account is connected for this batch. Connect it on the batch's Google Classroom sync page.",
  "no-permission": "Google didn't allow reading this call. Reconnect Google on the Google Classroom sync page and tick the Meet permission. The connected account must have organised or joined the call.",
  "no-call": "Google has no call on this link for that date. Check the date, and that the class used this Meet link.",
  google: "Google didn't answer properly. Try again in a minute.",
};

export default async function MeetCheckPage({ params, searchParams }: PageProps<"/batch/[id]/attendance/meet">) {
  const me = await requireRole("teacher", "ops", "super_admin", "partner");
  const { id } = await params;
  const sp = await searchParams;
  const b = await batchDetail(id);
  if (!b || !(await canEditBatch(me, b))) notFound();
  const today = await todayIST();
  const date = typeof sp.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) && sp.date <= today
    ? sp.date : latestClassDate(b.slots, b.breaks, today, b.startsOn);
  const min = Math.min(240, Math.max(1, Number(sp.min) || 30));
  const r = await checkMeet({ batchId: b.id, onlineUrl: b.onlineUrl, date, minMinutes: min, askerId: me.profileId });

  return (
    <>
      <div>
        <p className="small muted"><Link href={`/batch/${b.id}/attendance?date=${date}`}>← Back to attendance</Link></p>
        <h1>Google Meet attendance</h1>
        <p className="muted">{b.name}. Reads who joined the online class{meetCode(b.onlineUrl) ? ` (meet.google.com/${meetCode(b.onlineUrl)})` : ""} and for how long. Nothing is saved until you save the register.</p>
      </div>
      <section className="card stack">
        <form className="small" style={{ display: "flex", gap: 8, alignItems: "end", flexWrap: "wrap" }}>
          <label>Class date <input type="date" name="date" defaultValue={date} max={today} /></label>
          <label>Present if in the call at least <input type="number" name="min" min={1} max={240} defaultValue={min} style={{ width: 80 }} /> minutes</label>
          <button className="btn secondary" type="submit">Check</button>
        </form>
        {!r.ok ? (
          <p className="notice info" role="status" style={{ margin: 0 }}>{WHY[r.reason]}{r.detail ? <span className="small muted"> ({r.detail})</span> : null}</p>
        ) : (
          <>
            <p className="small muted" style={{ margin: 0 }}>
              {r.calls.length} call{r.calls.length === 1 ? "" : "s"} on {formatDate(date)}, read with {r.account}.
              Students are matched by the Google account they sign in to QuestConnect with; &ldquo;by name&rdquo; matches need a check.
            </p>
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>Student</th><th>Minutes in the call</th><th>Matched</th><th>Suggested</th></tr></thead>
                <tbody>
                  {r.marks.map((m) => (
                    <tr key={m.profileId}>
                      <td>{m.name}</td>
                      <td>{m.minutes}</td>
                      <td className="small">{m.matchedBy === "google" ? "Google account" : m.matchedBy === "name" ? <span className="chip warn">By name: check</span> : <span className="muted">Not seen</span>}</td>
                      <td>{m.status === "present" ? <span className="chip ok">Present</span> : <span className="chip">Absent</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {r.unmatched.length > 0 && (
              <p className="small" style={{ margin: 0 }}>
                <strong>In the call but not matched to a student:</strong>{" "}
                {r.unmatched.map((u) => `${u.name} (${u.kind === "phone" ? "phone" : u.kind === "anonymous" ? "not signed in" : "other account"}, ${u.minutes} min)`).join(" · ")}.
                Mark them by hand if they&apos;re your students.
              </p>
            )}
            <p style={{ margin: 0 }}>
              <Link className="btn primary" href={`/batch/${b.id}/attendance?date=${date}&meet=${min}`}>Fill the register with these</Link>
            </p>
          </>
        )}
      </section>
    </>
  );
}
