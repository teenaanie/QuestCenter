"use client";
import { useEffect, useId, useMemo, useRef, useState } from "react";

export type PickOption = { id: string; label: string; detail?: string };

const MAX_SHOWN = 20;

/**
 * Type part of a name (or email, batch…) and choose from the matches, instead
 * of scrolling a long dropdown. The chosen id is posted under `name`, so the
 * server action reads it exactly as it read the old <select>.
 * Keyboard: arrows move, Enter chooses, Escape closes.
 */
export function SearchPicker({ name, label, options, required = false, placeholder = "Type to search…", defaultId = "", emptyText = "No matches." }: {
  name: string;
  label: string;
  options: PickOption[];
  required?: boolean;
  placeholder?: string;
  defaultId?: string;
  emptyText?: string;
}) {
  const uid = useId();
  const listId = `${uid}-list`;
  const start = options.find((o) => o.id === defaultId) ?? null;
  const [chosen, setChosen] = useState<PickOption | null>(start);
  const [text, setText] = useState(start?.label ?? "");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [missing, setMissing] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const hidden = useRef<HTMLInputElement>(null);

  const matches = useMemo(() => {
    const t = text.trim().toLowerCase();
    if (chosen && text === chosen.label) return options.slice(0, MAX_SHOWN);
    const hits = t ? options.filter((o) => `${o.label} ${o.detail ?? ""}`.toLowerCase().includes(t)) : options;
    return hits.slice(0, MAX_SHOWN);
  }, [text, options, chosen]);
  const total = useMemo(() => {
    const t = text.trim().toLowerCase();
    return t && !(chosen && text === chosen.label)
      ? options.filter((o) => `${o.label} ${o.detail ?? ""}`.toLowerCase().includes(t)).length
      : options.length;
  }, [text, options, chosen]);

  // Refuse to submit the form without a choice, with a message on the field.
  useEffect(() => {
    const form = hidden.current?.form;
    if (!form || !required) return;
    const onSubmit = (e: Event) => {
      if (!hidden.current?.value) {
        e.preventDefault();
        e.stopImmediatePropagation();
        setMissing(true);
        input.current?.focus();
      }
    };
    form.addEventListener("submit", onSubmit, true);
    return () => form.removeEventListener("submit", onSubmit, true);
  }, [required]);

  // The browser's own check too: typed text that isn't a choice doesn't count.
  useEffect(() => {
    input.current?.setCustomValidity(required && !chosen ? "Choose from the list." : "");
  }, [required, chosen]);

  const choose = (o: PickOption) => {
    setChosen(o);
    setText(o.label);
    setOpen(false);
    setMissing(false);
  };
  const clear = () => {
    setChosen(null);
    setText("");
    setOpen(true);
    input.current?.focus();
  };

  const onKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setOpen(true); setActive((a) => Math.min(a + 1, matches.length - 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
    else if (e.key === "Enter") {
      if (open && matches[active]) { e.preventDefault(); choose(matches[active]); }
    } else if (e.key === "Escape") { if (open) { e.preventDefault(); e.stopPropagation(); setOpen(false); } }
  };

  const optionId = (i: number) => `${uid}-opt-${i}`;
  return (
    <div className="picker">
      <label className="small" htmlFor={`${uid}-input`}>{label}</label>
      <div className="picker-box">
        <input
          ref={input}
          id={`${uid}-input`}
          type="text"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls={listId}
          aria-activedescendant={open && matches[active] ? optionId(active) : undefined}
          aria-invalid={missing || undefined}
          required={required}
          autoComplete="off"
          placeholder={placeholder}
          value={text}
          onChange={(e) => { setText(e.target.value); setChosen(null); setOpen(true); setActive(0); }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          onKeyDown={onKey}
        />
        {text && <button type="button" className="picker-clear" aria-label={`Clear ${label}`} onClick={clear}>×</button>}
      </div>
      <input ref={hidden} type="hidden" name={name} value={chosen?.id ?? ""} />
      {open && (
        <ul id={listId} role="listbox" className="picker-list" aria-label={label}>
          {matches.length ? matches.map((o, i) => (
            <li key={o.id} id={optionId(i)} role="option" aria-selected={i === active}
              className={i === active ? "active" : undefined}
              onMouseDown={(e) => { e.preventDefault(); choose(o); }}
              onMouseEnter={() => setActive(i)}>
              <span>{o.label}</span>{o.detail && <span className="small muted"> · {o.detail}</span>}
            </li>
          )) : <li className="small muted picker-empty">{emptyText}</li>}
          {total > matches.length && <li className="small muted picker-empty">{total - matches.length} more. Type more of the name.</li>}
        </ul>
      )}
      {missing && <span className="small" role="alert" style={{ color: "var(--red-700)" }}>Choose from the list.</span>}
    </div>
  );
}
