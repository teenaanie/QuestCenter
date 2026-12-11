import { test } from "node:test";
import assert from "node:assert/strict";
import { parseQuestions, questionsToText, cleanAnswers, type Question } from "./feedback.ts";

test("reads ratings, written answers and choices", () => {
  const r = parseQuestions("How clear were classes?\n* What should change?\n? Pace | Too slow | Just right | Too fast\n");
  assert.ok(r.ok);
  assert.deepEqual(r.questions.map((q) => q.kind), ["rating", "text", "choice"]);
  assert.deepEqual((r.questions[2] as Extract<Question, { kind: "choice" }>).options, ["Too slow", "Just right", "Too fast"]);
  assert.equal(r.questions[1].label, "What should change?");
});

test("refuses a choice with one option or repeated options", () => {
  assert.equal(parseQuestions("? Pick | Only").ok, false);
  assert.equal(parseQuestions("? Pick | Yes | yes").ok, false);
  assert.equal(parseQuestions("? Pick | a | b | c | d | e | f | g").ok, false);
  assert.equal(parseQuestions("").ok, false);
});

test("editor text round-trips", () => {
  const text = "How clear?\n* Anything else?\n? Pace | Slow | Right";
  const r = parseQuestions(text);
  assert.ok(r.ok);
  assert.equal(questionsToText(r.questions), text);
});

test("answers keep only valid values", () => {
  const r = parseQuestions("How clear?\n? Pace | Slow | Right\n* Notes");
  assert.ok(r.ok);
  const a = cleanAnswers(r.questions, (id) => ({ q1: "7", q2: "Right", q3: " ok " } as Record<string, string>)[id] ?? "");
  assert.deepEqual(a, { q2: "Right", q3: "ok" });
  assert.deepEqual(cleanAnswers(r.questions, (id) => (id === "q2" ? "Fast" : "")), {});
});
