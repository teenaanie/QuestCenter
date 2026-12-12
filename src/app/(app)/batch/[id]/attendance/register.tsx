"use client";
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { saveRegister } from "./actions";

type Status = "present" | "late" | "absent" | "excused";
type Pending = { batchId: string; date: string; topic: string; online?: boolean; marks: { student: string; status: Status }[] };

const LABEL: Record<Status, string> = { present: "Present", late: "Late", absent: "Absent", excused: "Excused" };
const SHORT: Record<Status, string> = { present: "P", late: "L", absent: "A", excused: "E" };
const QUEUE_KEY = "ms-attendance-queue";

function readQueue(): Record<string, Pending> {
  try { return JSON.parse(localStorage.getItem(QUEUE_KEY) ?? "{}"); } catch { return {}; }
}
function writeQueue(q: Record<string, Pending>) {
  localStorage.setItem(QUEUE_KEY, JSON.stringify(q));
}

/** Send every register kept on this phone. Returns how many are still waiting. */
async function flushQueue(): Promise<number> {
  const q = readQueue();
  for (const [key, reg] of Object.entries(q)) {
    try {
      const r = await saveRegister(reg);
      if (r.ok || !r.retry) delete q[key];
    } catch {
      break; // still offline
    }
  }
  writeQueue(q);
  return Object.keys(q).length;
}

export function Register({ batchId, date, topic: initialTopic, online: initialOnline = false, readOnly = false, readOnlyNote, students, initial }: {
  batchId: string;
  date: string;
  topic: string;
  online?: boolean;
  readOnly?: boolean;
  /** Why the register can't be saved; a general note is used when not given. */
  readOnlyNote?: string;
  students: { id: string; name: string }[];
  initial: Record<string, Status>;
}) {
  const router = useRouter();
  const [marks, setMarks] = useState<Record<string, Status>>(() =>
    Object.fromEntries(students.map((s) => [s.id, initial[s.id] ?? "present"])));
  const [topic, setTopic] = useState(initialTopic);
  const [online, setOnline] = useState(initialOnline);
  const [message, setMessage] = useState<{ text: string; tone: "info" | "error" } | null>(null);
  const [waiting, setWaiting] = useState(0);
  const [pending, start] = useTransition();

  // Registers saved while offline go out as soon as the page opens online, or the phone reconnects.
  useEffect(() => {
    const send = () => {
      const before = Object.keys(readQueue()).length;
      flushQueue().then((left) => {
        setWaiting(left);
        if (before > 0 && left === 0) {
          setMessage({ text: "Back online. The register saved on this phone has been sent.", tone: "info" });
          router.refresh();
        }
      });
    };
    if (navigator.onLine) send(); else Promise.resolve(Object.keys(readQueue()).length).then(setWaiting);
    window.addEventListener("online", send);
    return () => window.removeEventListener("online", send);
  }, [router]);

  const counts = Object.values(marks).reduce((a, s) => ({ ...a, [s]: (a[s] ?? 0) + 1 }), {} as Record<Status, number>);

  function save() {
    const reg: Pending = { batchId, date, topic, online, marks: students.map((s) => ({ student: s.id, status: marks[s.id] })) };
    start(async () => {
      try {
        const r = await saveRegister(reg);
        if (r.ok) { setMessage({ text: `Register saved for ${r.saved} students.`, tone: "info" }); router.refresh(); return; }
        if (!r.retry) { setMessage({ text: r.message, tone: "error" }); return; }
        throw new Error("retry");
      } catch {
        const q = readQueue();
        q[`${batchId}:${date}`] = reg;
        writeQueue(q);
        setWaiting(Object.keys(q).length);
        setMessage({ text: "No connection. The register is saved on this phone and will be sent when you're back online.", tone: "info" });
      }
    });
  }

  return (
    <div className="stack">
      {waiting > 0 && (
        <p className="notice info" role="status" style={{ margin: 0 }}>
          {waiting} register{waiting > 1 ? "s" : ""} waiting on this phone to be sent.
        </p>
      )}
      <label className="small">What was taught (optional)
        <input value={topic} maxLength={160} onChange={(e) => setTopic(e.target.value)} placeholder="e.g. Pandas: filtering rows" disabled={readOnly} />
      </label>
      <label className="small" style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <input type="checkbox" checked={online} onChange={(e) => setOnline(e.target.checked)} disabled={readOnly} style={{ width: "auto" }} />
        Online class (Google Meet). Importing Meet attendance automatically comes in the pilot.
      </label>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <button type="button" className="btn secondary" onClick={() => setMarks(Object.fromEntries(students.map((s) => [s.id, "present"])))}>
          Everyone present
        </button>
        <span className="small muted">
          {(["present", "late", "absent", "excused"] as Status[]).map((s) => `${counts[s] ?? 0} ${LABEL[s].toLowerCase()}`).join(" · ")}
        </span>
      </div>
      <ul className="register" aria-label="Students">
        {students.map((s) => (
          <li key={s.id}>
            <span>{s.name}</span>
            <span role="group" aria-label={`${s.name}: ${LABEL[marks[s.id]]}`} className="register-buttons">
              {(["present", "late", "absent", "excused"] as Status[]).map((st) => (
                <button key={st} type="button" className={`mark ${st}`} aria-pressed={marks[s.id] === st} title={LABEL[st]}
                  onClick={() => setMarks((m) => ({ ...m, [s.id]: st }))}>
                  {SHORT[st]}<span className="sr-only"> {LABEL[st]}</span>
                </button>
              ))}
            </span>
          </li>
        ))}
      </ul>
      {readOnly ? <p className="small muted" style={{ margin: 0 }}>{readOnlyNote ?? "You can view this register. Only teachers, partner admins and TQC\u2019s team can save it."}</p> : <div>
        <button type="button" className="btn primary" onClick={save} disabled={pending || students.length === 0} aria-busy={pending}>
          {pending ? "Saving…" : "Save register"}
        </button>
      </div>}
      {message && <p className={`notice ${message.tone}`} role={message.tone === "error" ? "alert" : "status"} style={{ margin: 0 }}>{message.text}</p>}
    </div>
  );
}
