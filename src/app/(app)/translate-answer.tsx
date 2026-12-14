"use client";
import { useState, useTransition } from "react";
import { SimpleMarkdown } from "./simple-markdown";
import { LANGS, type Lang } from "@/lib/translate-lang";
import { translateMyAnswer, translatePreview } from "./translate-actions";

/**
 * Shows a tutor answer with buttons to read it in Hindi or Marathi (PRD D58).
 * English stays the original; translations are made on the first tap.
 */
export function TranslatedAnswer({ text, messageId, saved = {} }: { text: string; messageId?: string; saved?: Partial<Record<Lang, string>> }) {
  const [lang, setLang] = useState<Lang | "en">("en");
  const [done, setDone] = useState<Partial<Record<Lang, string>>>(saved);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [asking, setAsking] = useState<Lang | null>(null);

  const pick = (l: Lang | "en") => {
    setError(null);
    if (l === "en" || done[l]) return setLang(l);
    setAsking(l);
    start(async () => {
      const r = messageId ? await translateMyAnswer(messageId, l) : await translatePreview(text, l);
      setAsking(null);
      if (r.ok && r.text) { setDone((d) => ({ ...d, [l]: r.text })); setLang(l); }
      else setError(r.message ?? "Couldn't translate just now.");
    });
  };

  const shown = lang === "en" ? text : done[lang] ?? text;
  return (
    <div className="stack" style={{ gap: 6 }}>
      <div data-testid="answer-text" lang={lang === "en" ? "en" : lang}><SimpleMarkdown text={shown} /></div>
      <div className="translate-bar" role="group" aria-label="Read this answer in">
        <span className="small muted">Read in:</span>
        {(["en", "hi", "mr"] as const).map((l) => (
          <button key={l} type="button" className={`chip-btn${lang === l ? " on" : ""}`} aria-pressed={lang === l}
            onClick={() => pick(l)} disabled={pending && asking !== l} lang={l === "en" ? "en" : l}>
            {asking === l ? "Translating…" : l === "en" ? "English" : LANGS[l].label}
          </button>
        ))}
      </div>
      {lang !== "en" && <p className="small muted" style={{ margin: 0 }}>Translated by AI from the English answer. If something is unclear, check the English.</p>}
      {error && <p className="small" role="alert" style={{ margin: 0 }}>{error}</p>}
    </div>
  );
}
