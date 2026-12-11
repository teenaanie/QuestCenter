/**
 * Works out each plan unit's dates (PRD FR-PLAN-1, FR-PLAN-5, FR-PLAN-6).
 *
 * The plan's clock pauses during breaks: a weekly unit takes 7 days that are
 * not inside a break, a monthly unit 30. So adding a holiday or exam break
 * pushes every later unit back, and the end date moves with it. Nothing is
 * stored, so the dates can never drift out of step with the breaks.
 *
 * Dates are plain "YYYY-MM-DD" strings, handled in UTC so time zones and
 * daylight saving never shift a day.
 */

export type Cadence = "weekly" | "monthly";
export type Break = { starts_on: string; ends_on: string; label?: string; kind?: string };
export type Slot = { startsOn: string; endsOn: string; pausedDays: number };

export const UNIT_DAYS: Record<Cadence, number> = { weekly: 7, monthly: 30 };

const DAY = 86_400_000;
const toTime = (d: string) => Date.parse(d + "T00:00:00Z");
const toDate = (t: number) => new Date(t).toISOString().slice(0, 10);

export function addDays(d: string, n: number) {
  return toDate(toTime(d) + n * DAY);
}

export function daysBetween(a: string, b: string) {
  return Math.round((toTime(b) - toTime(a)) / DAY);
}

function inBreak(t: number, breaks: { s: number; e: number }[]) {
  return breaks.some((b) => t >= b.s && t <= b.e);
}

/** Dates for `count` consecutive units starting on `startsOn`. */
export function schedule(startsOn: string, cadence: Cadence, count: number, breaks: Break[]): Slot[] {
  const spans = breaks
    .map((b) => ({ s: toTime(b.starts_on), e: toTime(b.ends_on) }))
    .filter((b) => Number.isFinite(b.s) && Number.isFinite(b.e) && b.e >= b.s);
  const per = UNIT_DAYS[cadence];
  const slots: Slot[] = [];
  let t = toTime(startsOn);
  // Guard against a break list that would never end (e.g. a 10-year break).
  const limit = t + 20 * 365 * DAY;

  for (let i = 0; i < count; i++) {
    let paused = 0;
    while (inBreak(t, spans) && t < limit) { t += DAY; paused++; }
    const start = t;
    let active = 0;
    let end = t;
    while (active < per && t < limit) {
      if (inBreak(t, spans)) paused++;
      else { active++; end = t; }
      t += DAY;
    }
    slots.push({ startsOn: toDate(start), endsOn: toDate(end), pausedDays: paused });
  }
  return slots;
}

/** How many whole units fit between two dates once breaks are taken out. */
export function unitsThatFit(startsOn: string, endsOn: string, cadence: Cadence, breaks: Break[]) {
  let n = 0;
  while (n < 200) {
    const slots = schedule(startsOn, cadence, n + 1, breaks);
    if (slots[n].endsOn > endsOn) break;
    n++;
  }
  return Math.max(1, n);
}

export type UnitState = "done" | "in_progress" | "overdue" | "current" | "upcoming";

export function unitState(slot: Slot, today: string, progress?: "done" | "in_progress"): UnitState {
  if (progress === "done") return "done";
  if (slot.endsOn < today) return "overdue";
  if (progress === "in_progress") return "in_progress";
  if (slot.startsOn <= today) return "current";
  return "upcoming";
}

export type Pace = { label: "on track" | "ahead" | "behind" | "not started"; unitsBehind: number; atRisk: boolean };

/**
 * Compares units finished with units that should be finished by today.
 * "At risk" when behind by more than the threshold (PRD FR-PLAN-6).
 */
export function pace(slots: Slot[], doneCount: number, today: string, cadence: Cadence, thresholdWeeks: number): Pace {
  if (slots.length === 0 || today < slots[0].startsOn) return { label: "not started", unitsBehind: 0, atRisk: false };
  const due = slots.filter((s) => s.endsOn < today).length;
  const behind = due - doneCount;
  const thresholdUnits = cadence === "weekly" ? thresholdWeeks : Math.max(1, Math.ceil(thresholdWeeks / 4));
  if (behind > 0) return { label: "behind", unitsBehind: behind, atRisk: behind >= thresholdUnits };
  if (doneCount > due + 1) return { label: "ahead", unitsBehind: 0, atRisk: false };
  return { label: "on track", unitsBehind: 0, atRisk: false };
}

/** Units whose dates change if `extra` is added: the preview shown before saving a break. */
export function previewShift(startsOn: string, cadence: Cadence, count: number, breaks: Break[], extra: Break) {
  const before = schedule(startsOn, cadence, count, breaks);
  const after = schedule(startsOn, cadence, count, [...breaks, extra]);
  const moved = before
    .map((b, i) => ({ index: i, from: b, to: after[i] }))
    .filter((m) => m.from.startsOn !== m.to.startsOn || m.from.endsOn !== m.to.endsOn);
  return {
    moved,
    endBefore: before.at(-1)?.endsOn ?? startsOn,
    endAfter: after.at(-1)?.endsOn ?? startsOn,
  };
}

/** Today's date in India, as YYYY-MM-DD. */
export function todayIST() {
  return new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
}
