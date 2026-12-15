import type { Metadata } from "next";
import Link from "next/link";
import { requireStudentView, studentBatches } from "@/lib/view-as";
import { createClient } from "@/lib/supabase/server";
import { getSetting } from "@/lib/data";
import type { Citation } from "@/lib/tutor";
import { TranslatedAnswer } from "../../translate-answer";
import { AskForm } from "./ask-form";
import { FollowUps } from "./follow-ups";

export const metadata: Metadata = { title: "Ask the tutor" };
export const instant = false;
export const maxDuration = 60;

type Row = {
  id: string; question: string; answer: string; general: boolean; created_at: string; translations: Record<string, string> | null;
  citations: { items?: Citation[]; talkToUs?: boolean };
};

export default async function TutorPage() {
  const me = await requireStudentView();
  const supabase = await createClient();
  const [[batch], cap, used, history] = await Promise.all([
    studentBatches(me),
    getSetting<number>("tutor.daily_question_cap", 30),
    supabase.rpc("my_ai_calls_today", { p_job: "tutor" }),
    supabase.from("tutor_message").select("id, question, answer, general, created_at, citations, translations")
      .eq("student_id", me.profileId).order("created_at", { ascending: false }).limit(20),
  ]);
  const rows = ((history.data ?? []) as Row[]).reverse();
  const remaining = Math.max(0, cap - Number(used.data ?? 0));

  return (
    <>
      <div>
        <p className="small muted"><Link href="/student">← My journey</Link></p>
        <h1>Ask the tutor</h1>
        <p className="muted">
          Answers come from TQC&apos;s own {batch?.programmeTitle ?? "course"} slides and notes, with the source shown.
          The tutor can make mistakes, so check with your teacher when it matters.
        </p>
      </div>

      {rows.length === 0 && (
        <section className="card stack">
          <h2>Try asking</h2>
          <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
            <li>What is the difference between mean and median?</li>
            <li>How do I remove empty rows in Pandas?</li>
            <li>Explain standard deviation with an example.</li>
          </ul>
        </section>
      )}

      <ol className="stack" style={{ listStyle: "none", padding: 0, margin: 0, gap: 12 }} aria-label="Your questions and answers">
        {rows.map((r, i) => (
          <li key={r.id} className="stack" style={{ gap: 6 }}>
            <div className="bubble me"><p style={{ margin: 0 }}>{r.question}</p></div>
            <div className="bubble tutor stack" style={{ gap: 6 }}>
              <TranslatedAnswer text={r.answer} messageId={r.id} saved={(r.translations ?? {}) as Record<"hi" | "mr", string>} />
              {r.citations.items && r.citations.items.length > 0 && (
                <p className="small muted" style={{ margin: 0 }}>
                  From TQC material:{" "}
                  {r.citations.items.map((c, i) => (
                    <span key={c.n}>
                      {i > 0 && " · "}
                      {c.url ? <a href={c.url} target="_blank" rel="noopener noreferrer">{c.title}</a> : c.title}
                      {c.heading && ` (${c.heading})`}
                    </span>
                  ))}
                </p>
              )}
              {r.general && (
                <p className="small muted" style={{ margin: 0 }}>
                  {r.citations.items?.length ? "Some of this is not from TQC material: general explanation, so check with your teacher." : "Not from TQC material: general explanation."}
                </p>
              )}
              {r.citations.talkToUs && (
                <p className="small" style={{ margin: 0 }}><Link href="/student/talk">Talk to Us</Link>: TQC&apos;s team can help with this.</p>
              )}
            </div>
            {i === rows.length - 1 && <FollowUps question={r.question} remaining={remaining} />}
          </li>
        ))}
      </ol>

      <AskForm remaining={remaining} />
    </>
  );
}
