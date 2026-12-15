"use client";
import { useEffect, useRef, useState } from "react";

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
export const MAX_SLOTS = 7;

type Slot = { weekday: number; start_time: string; end_time: string; online?: boolean };
type Row = { key: number; day: string; start: string; end: string; online: boolean };

/**
 * The batch's weekly class times: one row per class, with "Add another class
 * time" and "Remove". Rows are posted as slot_day_N, slot_start_N, slot_end_N,
 * slot_online_N, in order, so the server reads them the same way as before.
 */
export function SlotRows({ initial }: { initial?: Slot[] }) {
  const [rows, setRows] = useState<Row[]>(() =>
    (initial?.length ? initial : [null]).map((s, i) => ({
      key: i,
      day: s ? String(s.weekday) : "",
      start: s ? s.start_time.slice(0, 5) : "",
      end: s ? s.end_time.slice(0, 5) : "",
      online: s?.online ?? false,
    })),
  );
  const [next, setNext] = useState(rows.length);
  // React resets a form after its action runs. A reset puts each Day list back to
  // "Choose…" on screen while the saved day stays in state, so the day looked lost.
  // Redraw the rows after a reset so the screen shows the saved values again.
  const box = useRef<HTMLFieldSetElement>(null);
  const [gen, setGen] = useState(0);
  useEffect(() => {
    const form = box.current?.form;
    if (!form) return;
    const onReset = () => setTimeout(() => setGen((g) => g + 1), 0);
    form.addEventListener("reset", onReset);
    return () => form.removeEventListener("reset", onReset);
  }, []);
  const set = (key: number, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const sig = (r: Row) => `${r.day}|${r.start}|${r.end}`;
  const dupes = new Set(rows.filter((r, i) => r.day && rows.findIndex((x) => sig(x) === sig(r)) !== i).map((r) => r.key));

  return (
    <fieldset ref={box} style={{ border: 0, padding: 0, margin: 0 }}>
      <legend className="small"><strong>Weekly class times</strong></legend>
      <p className="small muted" style={{ margin: "2px 0 6px" }}>One row for each class in the week, for example Monday 10:00–12:00 and Thursday 10:00–12:00. Leave it empty if the times aren&apos;t fixed yet.</p>
      {rows.map((r, i) => (
        <div key={`${gen}-${r.key}`} style={{ display: "grid", gridTemplateColumns: "minmax(110px,1.3fr) 1fr 1fr auto", gap: 8, alignItems: "end", marginTop: i ? 10 : 0 }}>
          <label className="small">Day
            <select name={`slot_day_${i}`} aria-label={`Class ${i + 1} day`} value={r.day} onChange={(e) => set(r.key, { day: e.target.value })}>
              <option value="">Choose…</option>
              {DAYS.map((d, k) => <option key={d} value={k + 1}>{d}</option>)}
            </select>
          </label>
          <label className="small">Starts <input type="time" name={`slot_start_${i}`} aria-label={`Class ${i + 1} start`} value={r.start} onChange={(e) => set(r.key, { start: e.target.value })} /></label>
          <label className="small">Ends <input type="time" name={`slot_end_${i}`} aria-label={`Class ${i + 1} end`} value={r.end} onChange={(e) => set(r.key, { end: e.target.value })} /></label>
          <button type="button" className="chip-btn" aria-label={`Remove class time ${i + 1}`}
            onClick={() => setRows((rs) => (rs.length > 1 ? rs.filter((x) => x.key !== r.key) : [{ key: r.key, day: "", start: "", end: "", online: false }]))}>
            Remove
          </button>
          <label className="small" style={{ display: "flex", gap: 6, alignItems: "center", gridColumn: "1 / -1" }}>
            <input type="checkbox" name={`slot_online_${i}`} checked={r.online} onChange={(e) => set(r.key, { online: e.target.checked })} aria-label={`Class ${i + 1} is online`} /> This class is online
          </label>
          {dupes.has(r.key) && <p className="small" role="alert" style={{ gridColumn: "1 / -1", margin: 0, color: "var(--red-700)" }}>This is the same as another row; it will be saved once.</p>}
        </div>
      ))}
      {rows.length < MAX_SLOTS && (
        <button type="button" className="chip-btn" style={{ marginTop: 10 }}
          onClick={() => { setRows((rs) => [...rs, { key: next, day: "", start: "", end: "", online: false }]); setNext(next + 1); }}>
          + Add another class time
        </button>
      )}
    </fieldset>
  );
}
