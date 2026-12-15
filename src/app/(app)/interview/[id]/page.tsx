import { FoldCard } from "../../fold-card";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireRole } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { formatDate } from "@/lib/data";
import { topicById, RUBRIC } from "@/lib/interview/content";
import { TARGET_END_MS } from "@/lib/interview/director";
import type { InterviewReport } from "@/lib/interview/run";
import { ActionForm } from "../../action-form";
import { retryScoring, type TurnView } from "../actions";
import { InterviewClient } from "./interview-client";
import { voiceCaps } from "@/lib/interview/voice";

export const metadata: Metadata = { title: "English interview" };
export const instant = false;
export const maxDuration = 60;

async function nowMs() {
  return Date.now();
}

export default async function InterviewPage({ params }: PageProps<"/interview/[id]">) {
  const { id } = await params;
  const me = await requireRole("student", "teacher", "ops", "super_admin", "placement", "partner");
  const supabase = await createClient();
  const { data: s } = await supabase.from("interview_session")
    .select("id, student_id, kind, topic_id, topic_title, attempt_no, state, started_at, ended_at, percent, band, report, verified, notes, profile:student_id(full_name)")
    .eq("id", id).maybeSingle();
  if (!s) notFound();
  const own = s.student_id === me.profileId;
  const bundle = topicById(s.topic_id ?? "");
  const { data: turnRows } = await supabase.from("interview_turn")
    .select("id, seq, speaker, text, input_mode, disputed, generation").eq("session_id", id).order("seq");
  const rows = (turnRows ?? []) as (TurnView & { generation: { move?: string } | null })[];
  const turns: TurnView[] = rows.map((t) => ({ id: t.id, seq: t.seq, speaker: t.speaker, text: t.text, input_mode: t.input_mode, disputed: t.disputed }));
  const back = own ? "/student/interview" : null;
  const studentName = (s.profile as unknown as { full_name: string } | null)?.full_name ?? "Student";

  if (own && s.state === "active" && bundle) {
    const elapsed = (await nowMs()) - new Date(s.started_at).getTime();
    const saidGoodbye = rows.at(-1)?.generation?.move === "goodbye";
    return (
      <>
        <p className="small muted"><Link href="/student/interview">← Interviews</Link></p>
        <InterviewClient
          sessionId={s.id} partnerName={bundle.persona.name} topicTitle={bundle.topic.title} brief={bundle.topic.learner_brief}
          initialTurns={turns} remainingMs={Math.max(0, TARGET_END_MS - elapsed)}
          over={elapsed >= TARGET_END_MS || saidGoodbye} voice={voiceCaps()}
        />
      </>
    );
  }

  const report = s.report as InterviewReport | null;
  return (
    <>
      <div>
        {back && <p className="small muted"><Link href={back}>← Interviews</Link></p>}
        <h1>{s.kind === "technical" ? "Technical interview" : s.topic_title ?? "English interview"}</h1>
        <p className="muted">
          {!own && <>{studentName} · </>}Attempt {s.attempt_no} · {formatDate(s.ended_at ?? s.started_at)}
          {s.kind === "english" && !s.verified && s.state === "scored" && <> · <span className="chip warn" title="Saved from the student's own session. Becomes tamper-proof once the server has a Supabase secret key.">unverified</span></>}
        </p>
      </div>

      {s.state === "scoring" && (
        <FoldCard id="irep-your-report-isnt-ready-yet" title="Your report isn't ready yet" defaultOpen>
          <p className="muted">Scoring didn&apos;t finish. It&apos;s safe to try again; it won&apos;t use another attempt.</p>
          {own && <ActionForm action={retryScoring} hidden={{ session: s.id }} label="Try scoring again" pendingLabel="Scoring…" variant="primary" note="Up to a minute." />}
        </FoldCard>
      )}
      {s.state === "abandoned" && <section className="card"><p className="muted" style={{ margin: 0 }}>This interview was left without finishing, so there is no report.</p></section>}

      {s.kind === "technical" && s.state === "started" && (
        <section className="card"><p className="muted" style={{ margin: 0 }}>Started on NG&apos;s tool. TQC will add the result here.</p></section>
      )}
      {s.kind === "technical" && s.state !== "started" && (
        <section className="card stack">
          <p className="stat">{s.percent ?? "–"}%</p>
          {s.band && <p style={{ margin: 0 }}>{s.band}</p>}
          {s.notes && <p className="muted" style={{ margin: 0, whiteSpace: "pre-wrap" }}>{s.notes}</p>}
          <p className="small muted" style={{ margin: 0 }}>Entered by TQC staff from NG&apos;s result.</p>
        </section>
      )}

      {report && (report.metrics ? <ReportView report={report} /> : (
        // A short report (staff-entered, or sample data): score, summary and next goal only.
        <section className="card accent stack">
          {s.percent != null && <p className="stat">{s.percent}%</p>}
          {s.band && <p style={{ margin: 0 }}><strong>Level {s.band}</strong></p>}
          {(report as { summary?: string }).summary && <p style={{ margin: 0 }}>{(report as { summary?: string }).summary}</p>}
          {(report as { next_goal?: string }).next_goal && <p style={{ margin: 0 }}><strong>Next time, try this:</strong> {(report as { next_goal?: string }).next_goal}</p>}
        </section>
      ))}

      {s.kind === "english" && turns.length > 0 && (
        <FoldCard id="irep-transcript" title="Transcript">
          <ol className="stack" style={{ listStyle: "none", padding: 0, margin: 0, gap: 8 }}>
            {turns.map((t) => (
              <li key={t.id} className={`bubble ${t.speaker === "learner" ? "me" : "tutor"}`} style={t.disputed ? { opacity: 0.6 } : undefined}>
                <p className="small muted" style={{ margin: 0 }}>{t.speaker === "partner" ? bundle?.persona.name ?? "Partner" : own ? "You" : studentName}{t.disputed ? " · marked not what was said" : ""}</p>
                <p style={{ margin: 0 }}>{t.text}</p>
              </li>
            ))}
          </ol>
        </FoldCard>
      )}
    </>
  );
}

function ReportView({ report }: { report: InterviewReport }) {
  const m = report.metrics;
  const dims = new Map(RUBRIC.dimensions.map((d) => [d.id, d.name]));
  return (
    <>
      <section className="card accent stack">
        {report.scored && report.score ? (
          <>
            <p className="stat">{report.score.percent}%</p>
            <p style={{ margin: 0 }}><strong>{report.score.band.label}</strong>: {report.score.band.description}</p>
          </>
        ) : (
          <p style={{ margin: 0 }}>{report.reason ?? "No score this time."}</p>
        )}
        {report.candidate?.next_goal && <p style={{ margin: 0 }}><strong>Next time, try this:</strong> {report.candidate.next_goal}</p>}
      </section>

      {report.score && (
        <FoldCard id="irep-scores-by-skill" title="Scores by skill" defaultOpen>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Skill</th><th>Score</th><th>Why</th></tr></thead>
              <tbody>
                {report.score.dimensions.map((d) => (
                  <tr key={d.id}>
                    <td>{d.name}</td>
                    <td>{d.score} / {d.max}</td>
                    <td className="small">
                      {report.candidate?.dimensions.find((x) => x.id === d.id)?.rationale}
                      {d.capped_by && <span className="muted"> Limited to {d.capped_by.max_score}: {d.capped_by.reason}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </FoldCard>
      )}

      {report.candidate && (
        <FoldCard id="irep-what-went-well" title="What went well" defaultOpen>
          <ul style={{ margin: 0, paddingLeft: 18 }}>
            {report.candidate.strengths.map((s, i) => <li key={i}>{s.text} <span className="muted">&ldquo;{s.quote}&rdquo;</span></li>)}
          </ul>
          <h2>Try saying it this way</h2>
          <ul className="stack" style={{ margin: 0, paddingLeft: 18, gap: 8 }}>
            {report.candidate.improvements.map((s, i) => (
              <li key={i}>
                <span className="small muted">{dims.get(s.dimension_id)}</span><br />
                {s.issue}<br />
                <span className="muted">You said: &ldquo;{s.quote}&rdquo;</span><br />
                <strong>Better: &ldquo;{s.better}&rdquo;</strong>
              </li>
            ))}
          </ul>
          {report.candidate.grammar_patterns.length > 0 && (
            <>
              <h2>Patterns to work on</h2>
              <ul style={{ margin: 0, paddingLeft: 18 }}>
                {report.candidate.grammar_patterns.map((p, i) => (
                  <li key={i}><strong>{p.pattern}</strong>: {p.explanation} <span className="muted">({p.examples.map((e) => `“${e.quote}”`).join(", ")})</span></li>
                ))}
              </ul>
            </>
          )}
        </FoldCard>
      )}

      <FoldCard id="irep-measurements" title="Measurements">
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 12 }}>
          <Metric label="Answers" value={m.learner_turns} />
          <Metric label="Words per answer" value={m.words_per_turn} />
          <Metric label="Longest answer (words)" value={m.longest_turn_words} />
          <Metric label="Different words" value={m.unique_words} />
          <Metric label="Linking words" value={m.linkers_used} />
          <Metric label="Questions you asked" value={m.questions_asked} />
          {m.timed_turns > 0 && <Metric label="Words per minute" value={m.words_per_minute} />}
          {m.timed_turns > 0 && <Metric label="Long pauses (5s+)" value={m.long_pauses} />}
        </div>
        <h2>Useful words for this topic</h2>
        <ul style={{ margin: 0, paddingLeft: 18 }}>
          {report.vocabulary.map((v) => (
            <li key={v.term}><strong>{v.term}</strong>{v.used && <span className="chip ok" style={{ marginLeft: 6 }}>you used it</span>}<br /><span className="small muted">{v.example}</span></li>
          ))}
        </ul>
        <p className="small muted" style={{ margin: 0 }}>Scored by AI against TQC&apos;s rubric ({report.rubric.id} {report.rubric.version}). Ask your teacher if something looks wrong.</p>
      </FoldCard>
    </>
  );
}

function Metric({ label, value }: { label: string; value: number }) {
  return <div><p className="stat" style={{ fontSize: "1.5rem", margin: 0 }}>{value}</p><p className="small muted" style={{ margin: 0 }}>{label}</p></div>;
}
