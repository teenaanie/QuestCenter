import "server-only";
import { z } from "zod/v4";
import { structured, checkCaps } from "@/lib/ai";
import { LANGS, type Lang } from "@/lib/translate-lang";

export const TRANSLATE_PROMPT = "translate_v1";
/** Translations a person can ask for in a day: generous, but still a cost limit. */
export const TRANSLATE_DAILY_CAP = 60;

const SYSTEM = `You translate a course tutor's answer for Indian college students who are more at ease in their mother tongue.

Rules:
- Translate into the language asked for, in Devanagari script, in simple, everyday words a first-year college student uses. Not formal or literary language.
- Keep technical terms, tool names, code, function names, numbers and formulas in English as they are (for example Python, Pandas, DataFrame, mean, median, SQL, Excel). Add a short explanation in brackets only when a term would otherwise be unclear.
- Keep the formatting exactly: headings, bullet points, numbered steps, bold, and code blocks. Never translate inside code blocks or inline code.
- Translate only. Don't add, remove or correct anything, and don't answer questions in the text.`;

const Out = z.object({ text: z.string().min(1).max(12000) });

/** Translates one tutor answer. Contains only the answer: no names or other personal data. */
export async function translateAnswer(opts: { profileId: string; text: string; lang: Lang }) {
  await checkCaps("translate", TRANSLATE_DAILY_CAP);
  const out = await structured({
    job: "translate",
    profileId: opts.profileId,
    promptVersion: TRANSLATE_PROMPT,
    system: SYSTEM,
    user: `Translate into ${LANGS[opts.lang].name}.\n\n<answer>\n${opts.text.slice(0, 8000)}\n</answer>`,
    schema: Out,
    maxTokens: 6000,
    effort: "low",
  });
  return out.text;
}
