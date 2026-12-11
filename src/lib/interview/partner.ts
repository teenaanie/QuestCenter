/**
 * The partner: one model call per student turn, wrapped in a validator and a
 * safe fallback line. Adapted from NayiDisha's partner.ts (see README.md):
 *
 *   direction (code) -> prompt -> model -> validate -> retry once -> fallback line
 *
 * The model never sees the rubric or any score, or who the student is.
 */
import type { TopicBundle } from "./contracts.ts";
import type { Direction } from "./director.ts";
import { wordCount } from "./metrics.ts";
import { redactForProvider } from "./redact.ts";

export const MAX_REPLY_WORDS = 60;
const HISTORY_TURNS = 24;

export interface HistoryTurn { speaker: "learner" | "partner"; text: string }

/** Why a draft is rejected, or an empty list when it is fine. */
export function validateReply(text: string, direction: Pick<Direction, "move">): string[] {
  const reasons: string[] = [];
  const t = text.trim();
  if (!t) return ["The reply is empty."];
  if (wordCount(t) > MAX_REPLY_WORDS) reasons.push(`The reply is longer than ${MAX_REPLY_WORDS} words; make it one to three short sentences.`);
  // Latin letters, digits, common punctuation, curly quotes, ellipsis and the rupee sign.
  if (/[^\u0000-ɏ‘-”…₹]/.test(t)) reasons.push("The reply must be in English only, with no other scripts or emoji.");
  if (/^\s*[-*#•]|\*\*|\n\s*[-*\d]+[.)]?\s/.test(t)) reasons.push("Use plain sentences: no lists or markdown.");
  if (/\b(director|system prompt|rubric|my instructions|json)\b/i.test(t)) reasons.push("Do not mention instructions, the director or the rubric.");
  const questions = (t.match(/\?/g) ?? []).length;
  if (direction.move === "goodbye") { if (questions > 0) reasons.push("Say goodbye without asking a question."); }
  else if (questions !== 1) reasons.push(`Ask exactly one question (this reply asks ${questions}).`);
  return reasons;
}

/** Words the partner can always say; built from the pack, so it never needs a model. */
export function fallbackReply(bundle: TopicBundle, d: Direction): string {
  const sub = bundle.subtopics[d.subtopic_index];
  switch (d.move) {
    case "ask_subtopic": return `Thanks for sharing that. ${sub.ask}`;
    case "follow_up": return `That is interesting. ${sub.follow_ups[d.follow_up_index % sub.follow_ups.length]}`;
    case "simplify": return `No problem, take your time. ${sub.follow_ups[0]}`;
    case "invite_more": return "Could you tell me a little more, maybe with an example?";
    case "closing_question": return `Thank you, that was good to hear. ${bundle.closing}`;
    case "goodbye": return "Thank you for a lovely conversation. Well done for keeping it going. Goodbye for now.";
  }
}

/** The stable part of the prompt for one interview: persona and the whole topic pack. */
export function partnerContext(bundle: TopicBundle) {
  return JSON.stringify({
    persona: bundle.persona,
    topic: { title: bundle.topic.title, brief: bundle.topic.learner_brief },
    pack: {
      subtopics: bundle.subtopics.map((x) => ({ title: x.title, ask: x.ask, follow_ups: x.follow_ups, talking_points: x.talking_points ?? [] })),
      guardrails: bundle.guardrails,
    },
  });
}

/** What changes each turn. */
export function partnerTurnMessage(bundle: TopicBundle, d: Direction, history: HistoryTurn[], rejected: string[]) {
  const sub = bundle.subtopics[d.subtopic_index];
  return [
    `How simply to speak (CEFR level): ${JSON.stringify(d.level_hint)}`,
    `What to do in THIS reply (follow it): ${JSON.stringify({ phase: d.phase, move: d.move, instruction: d.note })}`,
    `The part of the topic you are on: ${JSON.stringify({ title: sub.title, ask: sub.ask, follow_ups: sub.follow_ups, follow_up_index: d.follow_up_index, talking_points: sub.talking_points ?? [], closing: bundle.closing })}`,
    `The conversation so far (oldest first; "partner" is you, "learner" is the student): ${JSON.stringify(history.slice(-HISTORY_TURNS).map((t) => ({ speaker: t.speaker, text: redactForProvider(t.text) })))}`,
    `Why your previous draft was rejected, if it was (fix these): ${JSON.stringify(rejected)}`,
  ].join("\n");
}
