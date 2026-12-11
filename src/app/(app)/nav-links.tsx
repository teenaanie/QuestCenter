"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";

export type NavItem = { href: string; label: string };

/**
 * The side menu. On a wide screen it sits on the left; on a phone a "Menu"
 * button opens it as a drawer that closes on a choice, on Escape, or on a tap
 * outside, and keeps keyboard focus inside while open.
 */
export function SideNav({ items }: { items: NavItem[] }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const [lastPath, setLastPath] = useState(path);
  const panel = useRef<HTMLElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  // Close the drawer after navigating (adjusting state during render, not in an effect).
  if (path !== lastPath) {
    setLastPath(path);
    if (open) setOpen(false);
  }

  useEffect(() => {
    if (!open) return;
    const el = panel.current;
    el?.querySelector<HTMLElement>("a")?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { setOpen(false); button.current?.focus(); return; }
      if (e.key !== "Tab" || !el) return;
      const links = Array.from(el.querySelectorAll<HTMLElement>("a, button"));
      const firstEl = links[0], lastEl = links[links.length - 1];
      if (e.shiftKey && document.activeElement === firstEl) { e.preventDefault(); lastEl?.focus(); }
      else if (!e.shiftKey && document.activeElement === lastEl) { e.preventDefault(); firstEl?.focus(); }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  // Highlight only the longest matching link, so /ops/tutor doesn't also light up /ops.
  const active = items
    .filter((i) => path === i.href || path.startsWith(i.href + "/"))
    .sort((a, b) => b.href.length - a.href.length)[0]?.href;

  return (
    <>
      <button ref={button} type="button" className="btn secondary menu-button" aria-expanded={open} aria-controls="side-menu"
        onClick={() => setOpen((v) => !v)}>
        {open ? "Close" : "Menu"}
      </button>
      {open && <div className="drawer-scrim" onClick={() => setOpen(false)} aria-hidden="true" />}
      <nav ref={panel} id="side-menu" className={`sidenav${open ? " open" : ""}`} aria-label="Main">
        {items.map((i) => (
          <Link key={i.href} href={i.href} aria-current={i.href === active ? "page" : undefined}>
            {i.label}
          </Link>
        ))}
      </nav>
    </>
  );
}
