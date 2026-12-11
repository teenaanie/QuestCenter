/**
 * Runs one short practice interview against Claude with made-up answers, then
 * scores it, using the same prompts, checks and scoring as the app. Nothing is
 * saved. Costs a few US cents.
 *
 *   node --experimental-strip-types --no-warnings --env-file=.env.local scripts/try-interview.ts
 */
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod/v4";
import { readFileSync } from "node:fs";
import { validateTopicBundle, type TopicBundle } from "../src/lib/interview/contracts.ts";
import { direct, learnerTurnInfo, type Move } from "../src/lib/interview/director.ts";
import { computeMetrics } from "../src/lib/interview/metrics.ts";
import { partnerContext, partnerTurnMessage, validateReply, fallbackReply } from "../src/lib/interview/partner.ts";
import { evaluateMessage, validateCandidate, type EvalTurn } from "../src/lib/interview/evaluator.ts";
import { PARTNER_SYSTEM, EVALUATE_SYSTEM } from "../src/lib/interview/prompts.ts";
import { scoreSession, validateRubric, type Rubric } from "../src/lib/interview/rubric.ts";

const client = new Anthropic();
const load = (p: string) => JSON.parse(readFileSync(new URL(`../content/interview/${p}`, import.meta.url), "utf8"));
const bundle = (validateTopicBundle(load("topics/TQC_DA_ROLE.json")) as { bundle: TopicBundle }).bundle;
const rubric = (validateRubric(load("rubric.json")) as { rubric: Rubric }).rubric;

const answers = [
  "My name is Priya, I am from Nagpur. I am doing BCom final year and also data analytics course in TQC.",
  "In the course I learned statistics like mean median mode, and Tableau for making charts. Now we are learning Python.",
  "I made one dashboard in Tableau on superstore sales data. I find that the furniture category is giving less profit because of discount.",
  "I use Excel for cleaning the data, like removing the blank rows, and Tableau for visualisation. I want to be more better in Python.",
  "In our assignment we was three members. I did the charts part and my friend did the data cleaning, so we divided the work.",
  "Because I like to find answers from numbers and I think every company needs data. What kind of work will a fresher do in your team?",
];

type Turn = { speaker: "learner" | "partner"; text: string; generation?: { subtopic_index: number; subtopic_id: string; move: Move } };
const turns: Turn[] = [{ speaker: "partner", text: bundle.opening, generation: { subtopic_index: 0, subtopic_id: bundle.subtopics[0].id, move: "ask_subtopic" } }];
console.log(`PARTNER: ${bundle.opening}`);

const t0 = Date.now();
for (const [i, a] of answers.entries()) {
  // Pretend each answer comes about two minutes apart, so the whole topic is covered.
  const elapsed = (i + 1) * 120_000;
  turns.push({ speaker: "learner", text: a });
  console.log(`STUDENT: ${a}`);
  const d = direct({
    bundle, elapsed_ms: elapsed,
    learner_turns: turns.filter((t) => t.speaker === "learner").map((t) => learnerTurnInfo({ text: t.text, elapsed_ms: elapsed })),
    partner_turns: turns.filter((t) => t.speaker === "partner").map((t) => ({ subtopic_index: t.generation!.subtopic_index, move: t.generation!.move })),
  });
  let text = "", rejected: string[] = [], origin = "fallback";
  for (let k = 0; k < 2 && !text; k++) {
    const started = Date.now();
    const res = await client.beta.messages.parse({
      model: "claude-sonnet-5-5", max_tokens: 1500,
      betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
      system: [{ type: "text", text: `${PARTNER_SYSTEM}\n\nThe persona, topic and everything you may ask about: ${partnerContext(bundle)}`, cache_control: { type: "ephemeral" } }],
      messages: [{ role: "user", content: partnerTurnMessage(bundle, d, turns, rejected) }],
      output_config: { effort: "low", format: betaZodOutputFormat(z.object({ text: z.string() })) },
    });
    const draft = res.parsed_output?.text ?? "";
    const reasons = validateReply(draft, d);
    console.log(`   [${d.move}, ${Date.now() - started} ms, cached ${res.usage.cache_read_input_tokens ?? 0}${reasons.length ? `, rejected: ${reasons.join("; ")}` : ""}]`);
    if (!reasons.length) { text = draft; origin = "live"; } else rejected = reasons;
  }
  if (!text) text = fallbackReply(bundle, d);
  turns.push({ speaker: "partner", text, generation: { subtopic_index: d.subtopic_index, subtopic_id: d.subtopic_id, move: d.move } });
  console.log(`PARTNER (${origin}): ${text}`);
}

const metrics = computeMetrics(turns.map((t) => ({ ...t, generation: t.generation ?? null })), bundle);
const evalTurns: EvalTurn[] = turns.map((t, i) => ({ ref: `T${i + 1}`, speaker: t.speaker, text: t.text, disputed: false }));
const Out = z.object({
  dimensions: z.array(z.object({ id: z.string(), score: z.number().int(), rationale: z.string() })),
  strengths: z.array(z.object({ text: z.string(), turn_ref: z.string(), quote: z.string() })),
  improvements: z.array(z.object({ dimension_id: z.string(), issue: z.string(), turn_ref: z.string(), quote: z.string(), better: z.string() })),
  grammar_patterns: z.array(z.object({ pattern: z.string(), explanation: z.string(), examples: z.array(z.object({ turn_ref: z.string(), quote: z.string() })) })),
  next_goal: z.string(),
});
const e0 = Date.now();
const res = await client.beta.messages.parse({
  model: "claude-opus-5-5", max_tokens: 8000,
  betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
  system: [{ type: "text", text: EVALUATE_SYSTEM, cache_control: { type: "ephemeral" } }],
  messages: [{ role: "user", content: evaluateMessage(rubric, bundle, evalTurns, metrics, []) }],
  output_config: { effort: "low", format: betaZodOutputFormat(Out) },
});
const v = validateCandidate(res.parsed_output, rubric, evalTurns);
console.log(`\nEVALUATE: ${Date.now() - e0} ms, stop ${res.stop_reason}, valid ${v.ok}`, v.ok ? "" : v.errors, v.dropped.length ? `dropped: ${v.dropped.join(" | ")}` : "");
if (v.ok && v.candidate) {
  const s = scoreSession(rubric, Object.fromEntries(v.candidate.dimensions.map((d) => [d.id, d.score])), metrics);
  console.log(`SCORE ${s.percent}% · ${s.band.label}`);
  for (const d of s.dimensions) console.log(`  ${d.name}: ${d.score}${d.capped_by ? ` (model ${d.model_score}, capped: ${d.capped_by.reason})` : ""}`);
  console.log("STRENGTHS", v.candidate.strengths.map((x) => x.text));
  console.log("IMPROVE", v.candidate.improvements.map((x) => `${x.quote} -> ${x.better}`));
  console.log("PATTERNS", v.candidate.grammar_patterns.map((x) => x.pattern));
  console.log("NEXT", v.candidate.next_goal);
}
console.log(`\nTotal ${Math.round((Date.now() - t0) / 1000)} s`);
