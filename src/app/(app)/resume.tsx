import { createClient } from "@/lib/supabase/server";
import { formatDate } from "@/lib/data";
import { formatBytes, RESUME_ACCEPT } from "@/lib/resume";
import { ActionForm } from "./action-form";
import { uploadResume, removeResume } from "./student/profile/resume-actions";

type Row = { profile_id: string; file_name: string; size_bytes: number; uploaded_at: string };

/** The resume rows the signed-in person may see, for these students. */
export async function resumesFor(studentIds: string[]): Promise<Map<string, Row>> {
  if (studentIds.length === 0) return new Map();
  const supabase = await createClient();
  const { data } = await supabase.from("student_resume").select("profile_id, file_name, size_bytes, uploaded_at").in("profile_id", studentIds);
  return new Map((data ?? []).map((r) => [r.profile_id, r as Row]));
}

/** "View resume" for staff, teachers, partners and placement; a note when there is none. */
export async function ResumeCard({ studentId }: { studentId: string }) {
  const r = (await resumesFor([studentId])).get(studentId);
  return (
    <section className="card stack" aria-labelledby="resume-h">
      <h2 id="resume-h" style={{ margin: 0 }}>Resume</h2>
      {r ? (
        <>
          <p style={{ margin: 0 }}>{r.file_name} · {formatBytes(r.size_bytes)} · uploaded {formatDate(r.uploaded_at.slice(0, 10))}</p>
          <p style={{ margin: 0, display: "flex", gap: 8, flexWrap: "wrap" }}>
            <a className="btn primary" href={`/api/resume/${studentId}`} target="_blank" rel="noopener noreferrer">View resume ↗</a>
            <a className="btn secondary" href={`/api/resume/${studentId}?download=1`}>Download</a>
          </p>
        </>
      ) : (
        <p className="muted" style={{ margin: 0 }}>No resume uploaded yet. The student adds it from My details.</p>
      )}
    </section>
  );
}

/** A small link for tables. */
export function ResumeLink({ studentId, has }: { studentId: string; has: boolean }) {
  return has
    ? <a href={`/api/resume/${studentId}`} target="_blank" rel="noopener noreferrer">View ↗</a>
    : <span className="muted">None</span>;
}

/** The student's own resume: upload, replace, view, remove. */
export async function MyResume({ studentId }: { studentId: string }) {
  const r = (await resumesFor([studentId])).get(studentId);
  return (
    <section className="card stack" style={{ maxWidth: 640 }} aria-labelledby="my-resume-h">
      <h2 id="my-resume-h" style={{ margin: 0 }}>My resume</h2>
      <p className="muted" style={{ margin: 0 }}>
        Your teacher, your organisation and the TQC placement team can see it. PDF or Word, up to 4 MB.
      </p>
      {r && (
        <p style={{ margin: 0 }}>
          <a href={`/api/resume/${studentId}`} target="_blank" rel="noopener noreferrer">{r.file_name} ↗</a>{" "}
          <span className="muted">· {formatBytes(r.size_bytes)} · uploaded {formatDate(r.uploaded_at.slice(0, 10))}</span>
        </p>
      )}
      <ActionForm action={uploadResume} label={r ? "Replace resume" : "Upload resume"} pendingLabel="Uploading…" variant="primary">
        <label>
          {r ? "New resume file" : "Resume file"}
          <input type="file" name="resume" accept={RESUME_ACCEPT} required />
        </label>
      </ActionForm>
      {r && <ActionForm action={removeResume} label="Remove resume" confirm="Remove your resume? Your teacher and the placement team won't see it any more." />}
    </section>
  );
}
