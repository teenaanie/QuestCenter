import Link from "next/link";
import { SampleTag } from "./sample-tag";
import type { StudentRow } from "@/lib/data";

/** One table for every role that lists students, so they all read the same way. */
export function StudentsTable({
  rows,
  showBatch,
  action,
  linkDetails,
}: {
  /** Names link to the student's details page (for people who can edit them). */
  linkDetails?: boolean;
  rows: StudentRow[];
  showBatch?: boolean;
  action?: (row: StudentRow) => React.ReactNode;
}) {
  if (rows.length === 0) return <p className="muted">No students to show yet.</p>;
  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>
            <th scope="col">Student</th>
            {showBatch && <th scope="col">Batch</th>}
            <th scope="col">Degree</th>
            <th scope="col">English</th>
            <th scope="col">Placement</th>
            {action && <th scope="col"><span className="sr-only">Action</span></th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.enrolmentId}>
              <td>{linkDetails ? <Link href={`/students/${r.studentId}/details`}>{r.name}</Link> : r.name}<SampleTag on={r.isSample} /></td>
              {showBatch && <td className="small">{r.batchName}</td>}
              <td className="small">{[r.background.degree, r.background.year].filter(Boolean).join(", ") || "-"}</td>
              <td className="small">{r.background.english_level ?? "-"}</td>
              <td>{r.placementReady ? <span className="chip ok">Ready</span> : <span className="chip warn">Not yet</span>}</td>
              {action && <td>{action(r)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
