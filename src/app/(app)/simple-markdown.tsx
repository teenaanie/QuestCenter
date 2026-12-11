import { Fragment } from "react";

/**
 * Renders the small Markdown subset the AI is asked to use: paragraphs,
 * "-"/"1." lists, **bold**, `code` and ``` code blocks. Everything is plain
 * React text, so nothing in an AI answer can inject HTML.
 */
export function SimpleMarkdown({ text }: { text: string }) {
  const blocks: React.ReactNode[] = [];
  const parts = text.replace(/\r/g, "").split(/```[a-zA-Z]*\n?/);
  parts.forEach((part, i) => {
    if (i % 2 === 1) {
      blocks.push(<pre key={`c${i}`} className="code"><code>{part.replace(/\n$/, "")}</code></pre>);
      return;
    }
    part.split(/\n{2,}/).forEach((para, j) => {
      const lines = para.split("\n").filter((l) => l.trim());
      if (!lines.length) return;
      const bullet = lines.every((l) => /^\s*[-*•]\s+/.test(l));
      const numbered = lines.every((l) => /^\s*\d+[.)]\s+/.test(l));
      if (bullet || numbered) {
        const items = lines.map((l, k) => <li key={k}>{inline(l.replace(/^\s*([-*•]|\d+[.)])\s+/, ""))}</li>);
        blocks.push(numbered ? <ol key={`${i}-${j}`}>{items}</ol> : <ul key={`${i}-${j}`}>{items}</ul>);
      } else {
        blocks.push(
          <p key={`${i}-${j}`}>
            {lines.map((l, k) => (
              <Fragment key={k}>{k > 0 && <br />}{inline(l.replace(/^#+\s*/, ""))}</Fragment>
            ))}
          </p>,
        );
      }
    });
  });
  return <div className="md">{blocks}</div>;
}

function inline(s: string): React.ReactNode[] {
  return s.split(/(`[^`]+`|\*\*[^*]+\*\*)/g).filter(Boolean).map((t, i) => {
    if (t.startsWith("`") && t.endsWith("`")) return <code key={i}>{t.slice(1, -1)}</code>;
    if (t.startsWith("**") && t.endsWith("**")) return <strong key={i}>{t.slice(2, -2)}</strong>;
    return <Fragment key={i}>{t}</Fragment>;
  });
}
