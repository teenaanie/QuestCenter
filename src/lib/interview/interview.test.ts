import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { validateTopicBundle, type TopicBundle } from "./contracts.ts";
import { direct, wantsToEnd, WRAP_UP_START_MS, TARGET_END_MS } from "./director.ts";
import { computeMetrics } from "./metrics.ts";
import { scoreSession, validateRubric, type Rubric } from "./rubric.ts";
import { validateCandidate, type EvalTurn } from "./evaluator.ts";
import { validateReply, fallbackReply } from "./partner.ts";
import { redactForProvider } from "./redact.ts";

const dir = new URL("../../../content/interview/", import.meta.url);
const rubricCheck = validateRubric(JSON.parse(readFileSync(new URL("rubric.json", dir), "utf8")));
assert.ok(rubricCheck.ok);
const RUBRIC = (rubricCheck as { rubric: Rubric }).rubric;
const packs = readdirSync(new URL("topics/", dir)).map((f) => JSON.parse(readFileSync(new URL(`topics/${f}`, dir), "utf8")));
const DA = validateTopicBundle(packs.find((p) => p.topic.id === "TQC_DA_ROLE")) as { ok: true; bundle: TopicBundle };

test("every topic pack passes its check", () => {
  for (const p of packs) {
    const r = validateTopicBundle(p);
    assert.ok(r.ok, `${p.topic?.id}: ${JSON.stringify(!r.ok && r.errors)}`);
  }
});

test("director: warm-up stays on the first sub-topics, then wraps up and says goodbye", () => {
  const b = DA.bundle;
  const early = direct({ bundle: b, elapsed_ms: 30_000, learner_turns: [{ words: 20, elapsed_ms: 30_000 }], partner_turns: [{ subtopic_index: 0, move: "ask_subtopic" }] });
  assert.equal(early.phase, "warm_up");
  assert.ok(early.subtopic_index <= 1);
  const wrap = direct({ bundle: b, elapsed_ms: WRAP_UP_START_MS + 1000, learner_turns: [{ words: 20, elapsed_ms: WRAP_UP_START_MS + 1000 }], partner_turns: [] });
  assert.equal(wrap.move, "closing_question");
  const done = direct({ bundle: b, elapsed_ms: TARGET_END_MS + 1, learner_turns: [], partner_turns: [] });
  assert.equal(done.move, "goodbye");
  assert.equal(done.conversation_over, true);
});

test("director: two very short answers ask for something easier", () => {
  const d = direct({ bundle: DA.bundle, elapsed_ms: 200_000, learner_turns: [{ words: 2, elapsed_ms: 100_000 }, { words: 1, elapsed_ms: 200_000 }], partner_turns: [{ subtopic_index: 0, move: "ask_subtopic" }] });
  assert.equal(d.move, "simplify");
});

test("a student asking to stop ends the interview at once", () => {
  assert.equal(wantsToEnd("I would like to end the call now"), true);
  assert.equal(wantsToEnd("I want to end up working in a bank"), false);
  const d = direct({ bundle: DA.bundle, elapsed_ms: 60_000, learner_turns: [], partner_turns: [], wants_to_end: true });
  assert.equal(d.move, "goodbye");
});

test("partner replies must ask exactly one question, in English, without lists", () => {
  assert.deepEqual(validateReply("That sounds useful. Which tool did you use?", { move: "follow_up" }), []);
  assert.equal(validateReply("Nice. Why? And how?", { move: "follow_up" }).length, 1);
  assert.equal(validateReply("Goodbye, well done! See you?", { move: "goodbye" }).length, 1);
  assert.ok(validateReply("बहुत अच्छा. What next?", { move: "follow_up" }).length >= 1);
  const d = direct({ bundle: DA.bundle, elapsed_ms: 400_000, learner_turns: [{ words: 20, elapsed_ms: 400_000 }], partner_turns: [{ subtopic_index: 0, move: "ask_subtopic" }] });
  assert.deepEqual(validateReply(fallbackReply(DA.bundle, d), d), []);
});

test("scoring: metric caps lower an inflated score, percent is integer arithmetic", () => {
  const turns = [
    { speaker: "partner" as const, text: "Tell me about yourself?" },
    { speaker: "learner" as const, text: "I am Ravi" },
    { speaker: "partner" as const, text: "What do you study?" },
    { speaker: "learner" as const, text: "Data analytics" },
  ];
  const m = computeMetrics(turns, DA.bundle);
  const all5 = Object.fromEntries(RUBRIC.dimensions.map((d) => [d.id, 5]));
  const s = scoreSession(RUBRIC, all5, m);
  assert.ok(s.dimensions.find((d) => d.id === "fluency")!.score <= 2, "short answers cap fluency");
  assert.ok(Number.isInteger(s.percent) && s.percent < 100);
  const all1 = Object.fromEntries(RUBRIC.dimensions.map((d) => [d.id, 1]));
  assert.equal(scoreSession(RUBRIC, all1, m).percent, 0);
});

test("evaluator output: quotes must be the student's own words from a reliable turn", () => {
  const turns: EvalTurn[] = [
    { ref: "T1", speaker: "partner", text: "Tell me about a project?", disputed: false },
    { ref: "T2", speaker: "learner", text: "I made a dashboard in Tableau for sales data", disputed: false },
    { ref: "T3", speaker: "learner", text: "she go to market every day", disputed: true },
  ];
  const dims = RUBRIC.dimensions.map((d) => ({ id: d.id, score: 3, rationale: "Clear but short answers." }));
  const good = {
    dimensions: dims,
    strengths: [{ text: "You named a real tool.", turn_ref: "T2", quote: "a dashboard in Tableau" }],
    improvements: [{ dimension_id: "depth", issue: "Say what the dashboard showed.", turn_ref: "T2", quote: "I made a dashboard in Tableau", better: "I made a Tableau dashboard that showed monthly sales." }],
    grammar_patterns: [], next_goal: "Give one example in every answer.",
  };
  assert.equal(validateCandidate(good, RUBRIC, turns).ok, true);
  const invented = { ...good, strengths: [{ text: "Great.", turn_ref: "T2", quote: "I built a machine learning model" }] };
  assert.equal(validateCandidate(invented, RUBRIC, turns).ok, false);
  const disputed = { ...good, improvements: [{ ...good.improvements[0], turn_ref: "T3", quote: "she go to market", better: "she goes to the market" }] };
  assert.equal(validateCandidate(disputed, RUBRIC, turns).ok, false);
  const partnerQuote = { ...good, strengths: [{ text: "Nice.", turn_ref: "T1", quote: "Tell me about a" }] };
  assert.equal(validateCandidate(partnerQuote, RUBRIC, turns).ok, false);
});

test("emails and phone numbers are removed before text goes to the AI", () => {
  assert.equal(redactForProvider("mail me at a.b@example.org or 98765 43210"), "mail me at [email] or [number]");
});
