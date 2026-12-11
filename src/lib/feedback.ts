/**
 * Feedback form questions, written one per line in the form editor:
 *   How clear were the classes?             → a 1 to 5 rating
 *   * What should we change?                → a written answer
 *   ? How is the pace? | Too slow | Just right | Too fast
 *                                           → one choice from 2 to 6 options
 * The database checks the same rules (app.valid_questions in 0014).
 */
export type Question =
  | { id: string; kind: "rating"; label: string }
  | { id: string; kind: "text"; label: string }
  | { id: string; kind: "choice"; label: string; options: string[] };

export type Parsed = { ok: true; questions: Question[] } | { ok: false; message: string };

export function parseQuestions(text: string): Parsed {
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
  if (lines.length < 1 || lines.length > 12) return { ok: false, message: "Add 1 to 12 questions, one per line." };
  const questions: Question[] = [];
  for (const [i, line] of lines.entries()) {
    const id = `q${i + 1}`;
    const n = i + 1;
    if (line.startsWith("?")) {
      const [label, ...rest] = line.slice(1).split("|").map((p) => p.trim());
      const options = rest.filter(Boolean);
      if (options.length < 2 || options.length > 6) {
        return { ok: false, message: `Question ${n}: a choice needs 2 to 6 options, separated by |.` };
      }
      if (new Set(options.map((o) => o.toLowerCase())).size !== options.length) {
        return { ok: false, message: `Question ${n}: each option must be different.` };
      }
      if (options.some((o) => o.length > 80)) return { ok: false, message: `Question ${n}: keep each option under 80 characters.` };
      questions.push({ id, kind: "choice", label, options });
    } else if (line.startsWith("*")) {
      questions.push({ id, kind: "text", label: line.slice(1).trim() });
    } else {
      questions.push({ id, kind: "rating", label: line });
    }
    const label = questions[i].label;
    if (label.length < 3 || label.length > 200) return { ok: false, message: `Question ${n}: write 3 to 200 characters.` };
  }
  return { ok: true, questions };
}

/** The editor text for a list of questions, e.g. from a template. */
export function questionsToText(questions: Question[]): string {
  return questions.map((q) =>
    q.kind === "choice" ? `? ${q.label} | ${q.options.join(" | ")}` : q.kind === "text" ? `* ${q.label}` : q.label,
  ).join("\n");
}

/** Checks one student's answers against the form; drops anything invalid. */
export function cleanAnswers(questions: Question[], get: (id: string) => string): Record<string, string | number> {
  const answers: Record<string, string | number> = {};
  for (const q of questions) {
    const v = get(q.id).trim();
    if (!v) continue;
    if (q.kind === "rating") {
      const n = Number(v);
      if (Number.isInteger(n) && n >= 1 && n <= 5) answers[q.id] = n;
    } else if (q.kind === "choice") {
      if (q.options.includes(v)) answers[q.id] = v;
    } else answers[q.id] = v.slice(0, 1000);
  }
  return answers;
}
