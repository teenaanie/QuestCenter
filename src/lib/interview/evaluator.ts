/**
 * Checks on the evaluator's output, copied from NayiDisha's evaluator.ts (see
 * README.md). The model proposes scores and findings; nothing it says is used
 * unless it checks out: quotes must be the student's own words, from a reliable
 * turn, and patterns need examples from different turns.
 */
import type { SpeakingMetrics } from "./metrics.ts";
import { wordCount } from "./metrics.ts";
import { redactForProvider } from "./redact.ts";
import { SCALE_MAX, SCALE_MIN, type Rubric } from "./rubric.ts";
import type { TopicBundle } from "./contracts.ts";

export interface EvalTurn { ref: string; speaker: "learner" | "partner"; text: string; disputed: boolean }

export interface Candidate {
  dimensions: { id: string; score: number; rationale: string }[];
  strengths: { text: string; turn_ref: string; quote: string }[];
  improvements: { dimension_id: string; issue: string; turn_ref: string; quote: string; better: string }[];
  grammar_patterns: { pattern: string; explanation: string; examples: { turn_ref: string; quote: string }[] }[];
  next_goal: string;
}

/** Lower case, letters and digits only, single spaces: tolerant of punctuation the recogniser adds or drops. */
export const normalise = (s: string) => s.toLowerCase().replace(/[^a-z0-9' ]+/g, " ").replace(/\s+/g, " ").trim();

/** True when the quote's words appear in the text as a run of whole words. */
export function containsWords(text: string, quote: string): boolean {
  const h = normalise(text).split(" "), n = normalise(quote).split(" ");
  if (!n.length || n.length > h.length) return false;
  for (let i = 0; i + n.length <= h.length; i++) if (n.every((w, j) => h[i + j] === w)) return true;
  return false;
}

export interface Validation { ok: boolean; candidate?: Candidate; errors: string[]; dropped: string[] }

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const text = (v: unknown, min: number, max: number): v is string => typeof v === "string" && v.trim().length >= min && v.trim().length <= max;

export function validateCandidate(raw: unknown, rubric: Rubric, turns: EvalTurn[]): Validation {
  const errors: string[] = [], dropped: string[] = [];
  if (!isObj(raw)) return { ok: false, errors: ["The output must be one JSON object."], dropped };

  const dimIds = rubric.dimensions.map((d) => d.id);
  const learner = new Map(turns.filter((t) => t.speaker === "learner" && !t.disputed).map((t) => [t.ref, normalise(t.text)]));
  const maxWords = rubric.evidence_rules.max_quote_words;

  const badQuote = (ref: unknown, quote: unknown): string | null => {
    if (typeof ref !== "string" || !learner.has(ref)) return `turn_ref "${String(ref)}" is not a reliable learner turn`;
    if (typeof quote !== "string") return "quote is missing";
    const n = wordCount(quote);
    if (n < 3 || n > maxWords) return `quote "${quote.slice(0, 40)}" must be 3 to ${maxWords} words`;
    if (!containsWords(learner.get(ref)!, quote)) return `quote "${quote.slice(0, 60)}" is not in ${ref} word for word`;
    return null;
  };

  const seen = new Set<string>();
  const dimensions: Candidate["dimensions"] = [];
  if (!Array.isArray(raw.dimensions)) errors.push("dimensions must be a list.");
  else for (const d of raw.dimensions) {
    if (!isObj(d) || typeof d.id !== "string" || !dimIds.includes(d.id)) { errors.push(`A dimension has an unknown id (${isObj(d) ? String(d.id).slice(0, 30) : "not an object"}).`); continue; }
    if (seen.has(d.id)) { errors.push(`Dimension ${d.id} appears twice.`); continue; }
    seen.add(d.id);
    if (!Number.isInteger(d.score) || (d.score as number) < SCALE_MIN || (d.score as number) > SCALE_MAX) { errors.push(`Dimension ${d.id} needs a whole-number score from ${SCALE_MIN} to ${SCALE_MAX}.`); continue; }
    if (!text(d.rationale, 5, 500)) { errors.push(`Dimension ${d.id} needs a rationale of one or two sentences.`); continue; }
    dimensions.push({ id: d.id, score: d.score as number, rationale: d.rationale.trim() });
  }
  for (const id of dimIds) if (!seen.has(id)) errors.push(`Dimension ${id} is missing.`);

  const strengths: Candidate["strengths"] = [];
  for (const [i, s] of (Array.isArray(raw.strengths) ? raw.strengths : []).entries()) {
    const why = !isObj(s) ? "not an object" : !text(s.text, 5, 300) ? "text must be a sentence" : badQuote(s.turn_ref, s.quote);
    if (why) dropped.push(`strength ${i + 1}: ${why}`); else { const o = s as Record<string, string>; strengths.push({ text: o.text.trim(), turn_ref: o.turn_ref, quote: o.quote.trim() }); }
  }
  const improvements: Candidate["improvements"] = [];
  for (const [i, s] of (Array.isArray(raw.improvements) ? raw.improvements : []).entries()) {
    const why = !isObj(s) ? "not an object" : typeof s.dimension_id !== "string" || !dimIds.includes(s.dimension_id) ? "unknown dimension_id"
      : !text(s.issue, 5, 300) ? "issue must be a sentence" : !text(s.better, 3, 400) ? "better must be an improved version"
      : normalise(String(s.better)) === normalise(String(s.quote)) ? "better must differ from the quote"
      : /\?\s*$/.test(String(s.better).trim()) && !/\?\s*$/.test(String(s.quote).trim()) ? "better must not turn a statement into a question" : badQuote(s.turn_ref, s.quote);
    if (why) dropped.push(`improvement ${i + 1}: ${why}`); else { const o = s as Record<string, string>; improvements.push({ dimension_id: o.dimension_id, issue: o.issue.trim(), turn_ref: o.turn_ref, quote: o.quote.trim(), better: o.better.trim() }); }
  }
  const patterns: Candidate["grammar_patterns"] = [];
  for (const [i, p] of (Array.isArray(raw.grammar_patterns) ? raw.grammar_patterns : []).entries()) {
    if (!isObj(p) || !text(p.pattern, 3, 80) || !text(p.explanation, 5, 300) || !Array.isArray(p.examples)) { dropped.push(`pattern ${i + 1}: needs pattern, explanation and examples`); continue; }
    const good = p.examples.filter((e) => isObj(e) && badQuote(e.turn_ref, e.quote) === null) as { turn_ref: string; quote: string }[];
    const distinct = new Set(good.map((e) => e.turn_ref)).size;
    if (distinct < rubric.evidence_rules.min_pattern_examples) { dropped.push(`pattern ${i + 1}: needs ${rubric.evidence_rules.min_pattern_examples} verified examples from different turns (has ${distinct})`); continue; }
    patterns.push({ pattern: p.pattern.trim(), explanation: p.explanation.trim(), examples: good.map((e) => ({ turn_ref: e.turn_ref, quote: e.quote.trim() })) });
  }
  if (!strengths.length) errors.push("Give at least one strength with a quote copied word for word from a reliable learner turn.");
  if (!improvements.length) errors.push("Give at least one improvement with a quote copied word for word from a reliable learner turn and a better version.");
  if (!text(raw.next_goal, 5, 300)) errors.push("next_goal must be one concrete sentence.");

  if (errors.length) return { ok: false, errors, dropped };
  return {
    ok: true, errors, dropped,
    candidate: {
      dimensions, next_goal: String(raw.next_goal).trim(),
      strengths: strengths.slice(0, rubric.report.max_strengths),
      improvements: improvements.slice(0, rubric.report.max_improvements),
      grammar_patterns: patterns.slice(0, 3),
    },
  };
}

/** The per-interview message for the evaluator: data only, no names. */
export function evaluateMessage(rubric: Rubric, bundle: TopicBundle, turns: EvalTurn[], metrics: SpeakingMetrics, rejected: string[]) {
  return [
    `The topic: ${JSON.stringify({ title: bundle.topic.title, summary: bundle.topic.summary })}`,
    `The rubric: ${JSON.stringify({ dimensions: rubric.dimensions.map((d) => ({ id: d.id, name: d.name, measures: d.measures, anchors: d.anchors })), scale: { min: SCALE_MIN, max: SCALE_MAX } })}`,
    `The transcript. Each turn has a ref such as "T3". "unreliable": true marks a line the student says is not what they said: never quote it or judge grammar from it: ${JSON.stringify(turns.map((t) => ({ ref: t.ref, speaker: t.speaker === "learner" ? "student" : "partner", text: redactForProvider(t.text), ...(t.disputed ? { unreliable: true } : {}) })))}`,
    `Speaking measurements already calculated in code (do not recalculate): ${JSON.stringify(metrics)}`,
    `Words and phrases suited to this topic: ${JSON.stringify(bundle.vocabulary.map((v) => v.term))}`,
    `Rules for evidence: ${JSON.stringify({ min_pattern_examples: rubric.evidence_rules.min_pattern_examples, max_quote_words: rubric.evidence_rules.max_quote_words, max_strengths: rubric.report.max_strengths, max_improvements: rubric.report.max_improvements })}`,
    `Why your previous attempt was rejected, if it was (fix every point): ${JSON.stringify(rejected)}`,
  ].join("\n");
}
