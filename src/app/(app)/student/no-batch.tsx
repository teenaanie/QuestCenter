import Link from "next/link";
import { formatDate } from "@/lib/data";

/** Shown to a student with no active place: not added yet, waiting for approval, or their place has ended. */
export function NoBatch({ firstName, pending = false, ended = null }: { firstName: string; pending?: boolean; ended?: string | null }) {
  return (
    <div className="card stack">
      <h1>Welcome, {firstName}</h1>
      <p style={{ margin: 0 }}>
        {pending
          ? "You've asked to join a batch. Your teacher will approve you soon, and your batch will appear here."
          : ended
            ? `Your place in your batch ended on ${formatDate(ended)}. Your interview reports and job interviews stay on the Interviews page. If you think this is a mistake, use Talk to Us.`
            : "You aren't in an active batch right now. If you've just joined, your coordinator will add you soon. If your course has ended, your interview reports and job interviews stay on the Interviews page."}
      </p>
      <p style={{ margin: 0, display: "flex", gap: 8, flexWrap: "wrap" }}>
        <Link className="btn secondary" href="/student/interview">Interviews</Link>
        <Link className="btn secondary" href="/student/talk">Talk to Us</Link>
      </p>
    </div>
  );
}
