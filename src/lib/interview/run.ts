import "server-only";
import { z } from "zod/v4";
import { AiUnavailable, checkCaps, structured } from "@/lib/ai";
import type { TopicBundle } from "./contracts.ts";
import { direct, learnerTurnInfo, wantsToEnd, type Direction, type Move } from "./director.ts";
import { computeMetrics, type SpeakingMetrics } from "./metrics.ts";
import { fallbackReply, partnerContext, partnerTurnMessage, validateReply, type HistoryTurn } from "./partner.ts";
import { evaluateMessage, validateCandidate, type Candidate, type EvalTurn } from "./evaluator.ts";
import { EVALUATE_PROMPT_ID, EVALUATE_SYSTEM, PARTNER_PROMPT_ID, PARTNER_SYSTEM } from "./prompts.ts";
import { scoreSession, type ScoreResult } from "./rubric.ts";
import { RUBRIC } from "./content.ts";

/**
 * Model calls for the English interview, through the app's one AI helper
 * (src/lib/ai.ts: model as a setting, usage logged, monthly cap checked).
 * Pacing is decided in code by the director; the model only phrases the reply.
 */

export type StoredTurn = {
  seq: number; speaker: "learner" | "partner"; text: string; elapsed_ms: number;
  disputed: boolean; generation: { subtopic_index?: number; subtopic_id?: string; move?: Move } | null;
  timing?: { delay_ms: number; speak_ms: number | null } | null;
};

const PartnerOut = z.object({ text: z.string() });

/** The partner's next line. Never throws: if the AI is unavailable, the pack's own line is used. */
export async function partnerTurn(opts: {
  profileId: string; sessionId: string; bundle: TopicBundle; turns: StoredTurn[]; elapsedMs: number; latest: string;
}): Promise<{ text: string; direction: Direction; origin: "live" | "fallback"; note?: string }> {
  const learner = opts.turns.filter((t) => t.speaker === "learner").map(learnerTurnInfo);
  const partner = opts.turns.filter((t) => t.speaker === "partner")
    .map((t) => ({ subtopic_index: t.generation?.subtopic_index ?? 0, move: t.generation?.move ?? "ask_subtopic" }));
  const direction = direct({
    bundle: opts.bundle, elapsed_ms: opts.elapsedMs, learner_turns: learner, partner_turns: partner,
    wants_to_end: wantsToEnd(opts.latest),
  });
  const history: HistoryTurn[] = opts.turns.map((t) => ({ speaker: t.speaker, text: t.text }));

  try {
    await checkCaps("interview_partner");
  } catch (e) {
    return { text: fallbackReply(opts.bundle, direction), direction, origin: "fallback", note: e instanceof Error ? e.message : undefined };
  }

  let rejected: string[] = [];
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const out = await structured({
        job: "interview_partner",
        profileId: opts.profileId,
        promptVersion: PARTNER_PROMPT_ID,
        sessionRef: opts.sessionId,
        // Fixed for the whole interview, so it is cached after the first turn.
        system: `${PARTNER_SYSTEM}\n\nThe persona, topic and everything you may ask about: ${partnerContext(opts.bundle)}`,
        user: partnerTurnMessage(opts.bundle, direction, history, rejected),
        schema: PartnerOut,
        maxTokens: 1500,
        effort: "low",
      });
      const reasons = validateReply(out.text, direction);
      if (!reasons.length) return { text: out.text.trim(), direction, origin: "live" };
      rejected = reasons;
    } catch (e) {
      // The AI is down, capped or refused: the student still gets a sensible next question.
      if (e instanceof AiUnavailable) break;
      throw e;
    }
  }
  return { text: fallbackReply(opts.bundle, direction), direction, origin: "fallback" };
}

const EvalOut = z.object({
  dimensions: z.array(z.object({ id: z.string(), score: z.number().int(), rationale: z.string() })),
  strengths: z.array(z.object({ text: z.string(), turn_ref: z.string(), quote: z.string() })),
  improvements: z.array(z.object({ dimension_id: z.string(), issue: z.string(), turn_ref: z.string(), quote: z.string(), better: z.string() })),
  grammar_patterns: z.array(z.object({
    pattern: z.string(), explanation: z.string(),
    examples: z.array(z.object({ turn_ref: z.string(), quote: z.string() })),
  })),
  next_goal: z.string(),
});

export type InterviewReport = {
  metrics: SpeakingMetrics;
  scored: boolean;
  reason?: string;
  score?: ScoreResult;
  candidate?: Candidate;
  vocabulary: { term: string; example: string; used: boolean }[];
  prompt_version: string;
  rubric: { id: string; version: string };
};

/**
 * Score a finished interview. Measurements are always computed in code; the
 * AI proposes 1–5 per dimension and findings, which are checked, then capped
 * by the measurements and combined into a percent in code.
 */
export async function evaluateInterview(opts: {
  profileId: string; sessionId: string; bundle: TopicBundle; turns: StoredTurn[];
}): Promise<InterviewReport> {
  const started = Date.now();
  const metrics = computeMetrics(opts.turns.map((t) => ({
    speaker: t.speaker, text: t.text, disputed: t.disputed, generation: t.generation, timing: t.timing ?? null,
  })), opts.bundle);
  const usedTerms = new Set(metrics.topic_terms_used);
  const base = {
    metrics,
    vocabulary: opts.bundle.vocabulary.map((v) => ({ ...v, used: usedTerms.has(v.term) })),
    prompt_version: EVALUATE_PROMPT_ID,
    rubric: { id: RUBRIC.rubric.id, version: RUBRIC.rubric.version },
  };

  const rules = RUBRIC.evidence_rules;
  if (metrics.learner_turns < rules.min_learner_turns || metrics.learner_words < rules.min_learner_words) {
    return { ...base, scored: false, reason: `There was too little to judge fairly: a score needs at least ${rules.min_learner_turns} answers and ${rules.min_learner_words} words.` };
  }

  await checkCaps("interview_evaluate");
  const evalTurns: EvalTurn[] = opts.turns.map((t, i) => ({ ref: `T${i + 1}`, speaker: t.speaker, text: t.text, disputed: t.disputed }));
  let rejected: string[] = [];
  for (let attempt = 1; attempt <= 2; attempt++) {
    // A second try only if there is time left inside the hosting limit.
    if (attempt === 2 && Date.now() - started > 25_000) break;
    const raw = await structured({
      job: "interview_evaluate",
      profileId: opts.profileId,
      promptVersion: EVALUATE_PROMPT_ID,
      sessionRef: opts.sessionId,
      system: EVALUATE_SYSTEM,
      user: evaluateMessage(RUBRIC, opts.bundle, evalTurns, metrics, rejected),
      schema: EvalOut,
      maxTokens: 8000,
      effort: "low",
    });
    const v = validateCandidate(raw, RUBRIC, evalTurns);
    if (v.ok && v.candidate) {
      const score = scoreSession(RUBRIC, Object.fromEntries(v.candidate.dimensions.map((d) => [d.id, d.score])), metrics);
      return { ...base, scored: true, score, candidate: v.candidate };
    }
    rejected = v.errors;
  }
  throw new AiUnavailable("failed", "The feedback could not be checked this time. Press \"Try scoring again\" in a minute.");
}
