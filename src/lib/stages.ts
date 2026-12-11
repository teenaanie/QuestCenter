/**
 * A student's job-search position from all their logged interviews: the
 * furthest step reached (applied < interviewed < next round < offer < placed),
 * or a later outcome (not selected, declined, withdrawn, left) when that came
 * after it. Pure, so it can be unit-tested.
 */
export const PROGRESS = ["applied", "interviewed", "next_round", "offer", "placed"] as const;
const OUTCOMES = new Set(["declined", "not_selected", "offer_withdrawn", "left_job"]);

export type StageEntry = { stage: string; heldOn: string };

export function furthestStage(entries: StageEntry[]): string | null {
  if (entries.length === 0) return null;
  const ordered = [...entries].sort((a, b) => a.heldOn.localeCompare(b.heldOn));
  let best: StageEntry | null = null;
  for (const e of ordered) {
    const rank = PROGRESS.indexOf(e.stage as (typeof PROGRESS)[number]);
    if (rank >= 0 && (!best || rank >= PROGRESS.indexOf(best.stage as (typeof PROGRESS)[number]))) best = e;
  }
  const latestOutcome = [...ordered].reverse().find((e) => OUTCOMES.has(e.stage));
  if (latestOutcome && (!best || latestOutcome.heldOn >= best.heldOn)) return latestOutcome.stage;
  return best?.stage ?? ordered[ordered.length - 1].stage;
}
