import { FoldCard } from "../../fold-card";
import type { Metadata } from "next";
import Link from "next/link";
import { requireStudentView } from "@/lib/view-as";
import { createClient } from "@/lib/supabase/server";
import { formatDate, getSetting } from "@/lib/data";
import { TOPICS } from "@/lib/interview/content";
import { ActionForm } from "../../action-form";
import { FormDialog } from "../../form-dialog";
import { startInterview } from "../../interview/actions";
import { InterviewLog, AddJobInterview } from "../../placement/interview-log";
import { placementInterviews } from "@/lib/tracking";
import { TechnicalStart } from "./technical-start";

export const metadata: Metadata = { title: "Mock interviews" };
export const instant = false;

type Session = {
  id: string; kind: "english" | "technical"; topic_title: string | null; attempt_no: number; state: string;
  started_at: string; ended_at: string | null; percent: number | null; band: string | null;
};

const STATE: Record<string, string> = {
  active: "In progress", scoring: "Report not ready", scored: "Scored", unscored: "No score (too short)", abandoned: "Left early",
};

export default async function StudentInterviewPage() {
  const me = await requireStudentView();
  const supabase = await createClient();
  const [{ data: sessions }, { data: english }, { data: technical }, technicalUrl] = await Promise.all([
    supabase.from("interview_session").select("id, kind, topic_title, attempt_no, state, started_at, ended_at, percent, band")
      .eq("student_id", me.profileId).order("created_at", { ascending: false }),
    supabase.rpc("interview_allowance", { p_student: me.profileId, p_kind: "english" }),
    supabase.rpc("interview_allowance", { p_student: me.profileId, p_kind: "technical" }),
    getSetting<string>("interview.technical_url", ""),
  ]);
  const jobInterviews = await placementInterviews({ studentId: me.profileId });
  const rows = (sessions ?? []) as Session[];
  const allowance = (english as { used: number; allowed: number }[] | null)?.[0] ?? { used: 0, allowed: 2 };
  const left = Math.max(0, allowance.allowed - allowance.used);
  const active = rows.find((r) => r.kind === "english" && r.state === "active");
  const englishAll = rows.filter((r) => r.kind === "english" && r.state !== "active");
  // Sessions left before any report are summed up in one line, not listed one by one.
  const englishRows = englishAll.filter((r) => r.percent !== null || r.state === "scoring");
  const leftEarly = englishAll.length - englishRows.length;
  const technicalRows = rows.filter((r) => r.kind === "technical");
  const techAllowance = (technical as { used: number; allowed: number }[] | null)?.[0] ?? { used: 0, allowed: 2 };
  const techLeft = Math.max(0, techAllowance.allowed - techAllowance.used);

  return (
    <>
      <div>
        <p className="small muted"><Link href="/student">← My journey</Link></p>
        <h1>Mock interviews</h1>
        <p className="muted">Practise before the real thing. Each report shows what went well and what to say differently.</p>
      </div>

      <FoldCard id="sint-english-interview" title="English interview" defaultOpen>
        <p style={{ margin: 0 }}>
          A spoken practice interview with an AI partner, about 15 minutes. You choose a topic, then answer by speaking or typing,
          and get a report with what went well and what to say differently.{" "}
          <strong>{left} of {allowance.allowed} attempts left.</strong>
        </p>
        <p className="small muted" style={{ margin: 0 }}>An attempt counts once you give your first answer. If you need another, ask your teacher.</p>
        {active ? (
          <div><Link className="btn primary" href={`/interview/${active.id}`}>Continue your interview</Link></div>
        ) : left > 0 ? (
          <div>
            <FormDialog label="Start a practice interview" title="Choose what to practise">
              <ActionForm action={startInterview} label="Start interview" pendingLabel="Starting…" variant="primary">
                <fieldset className="topic-choice">
                  <legend className="small muted">Pick one topic. You can practise a different one next time.</legend>
                  {TOPICS.map((t, i) => (
                    <label key={t.topic.id} className="topic-option">
                      <input type="radio" name="topic" value={t.topic.id} defaultChecked={i === 0} required />
                      <span><strong>{t.topic.title}</strong><span className="small muted">{t.topic.summary}</span></span>
                    </label>
                  ))}
                </fieldset>
              </ActionForm>
            </FormDialog>
          </div>
        ) : (
          <p className="notice info" style={{ margin: 0 }}>You&apos;ve used all your attempts. Your teacher can give you another one.</p>
        )}
      </FoldCard>

      {englishAll.length > 0 && (
        <FoldCard id="sint-your-english-interviews" title="Your English interviews" defaultOpen>
          {englishRows.length === 0 && <p className="muted" style={{ margin: 0 }}>No finished interviews yet.</p>}
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Attempt</th><th>Topic</th><th>Date</th><th>Result</th></tr></thead>
              <tbody>
                {englishRows.map((r) => (
                  <tr key={r.id}>
                    <td>{r.attempt_no}</td>
                    <td><Link href={`/interview/${r.id}`}>{r.topic_title}</Link></td>
                    <td>{formatDate((r.ended_at ?? r.started_at).slice(0, 10))}</td>
                    <td>{r.percent !== null ? `${r.percent}% · ${r.band}` : STATE[r.state]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {leftEarly > 0 && <p className="small muted" style={{ margin: 0 }}>{leftEarly} practice session{leftEarly === 1 ? "" : "s"} left before the end (no report).</p>}
        </FoldCard>
      )}

      <FoldCard id="sint-technical-interview" title="Technical interview" defaultOpen>
        <p style={{ margin: 0 }}>
          The technical interview runs on NG&apos;s tool. It opens in a new tab; TQC adds your result here afterwards.
          You have {techLeft} of {techAllowance.allowed} attempts left, and an attempt counts as soon as you start it.
        </p>
        {!technicalUrl ? (
          <p className="small muted" style={{ margin: 0 }}>The technical interview link isn&apos;t set up yet.</p>
        ) : techLeft > 0 ? (
          <TechnicalStart left={techLeft} />
        ) : (
          <p className="small" style={{ margin: 0 }}><span className="chip warn">No attempts left</span> Your teacher can give you another one.</p>
        )}
        {technicalRows.length > 0 ? (
          <ul style={{ margin: 0, paddingLeft: 18 }}>
            {technicalRows.map((r) => (
              <li key={r.id}>
                {r.state === "started"
                  ? <>Attempt {r.attempt_no}: started on {formatDate(r.started_at.slice(0, 10))}, waiting for TQC to add your result.</>
                  : <Link href={`/interview/${r.id}`}>{formatDate(r.started_at.slice(0, 10))}: {r.percent}%{r.band ? ` · ${r.band}` : ""}</Link>}
              </li>
            ))}
          </ul>
        ) : (
          <p className="small muted" style={{ margin: 0 }}>No technical attempts yet.</p>
        )}
      </FoldCard>
      <FoldCard id="sint-my-job-interviews" title="My job interviews" defaultOpen actions={<><AddJobInterview /></>}>
        <p className="small muted" style={{ margin: 0 }}>Record every real interview you attend. Your teacher and the placement team see this and can help you prepare for the next one.</p>
        <InterviewLog rows={jobInterviews} hideAdd />
      </FoldCard>
    </>
  );
}
