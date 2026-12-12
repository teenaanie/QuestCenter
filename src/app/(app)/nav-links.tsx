"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";

export type NavItem = { href: string; label: string };
/** A titled group of menu links. `folded` groups start closed unless the current page is inside. */
export type NavGroup = { title?: string; items: NavItem[]; folded?: boolean };

/**
 * The side menu, in groups. On a wide screen it sits on the left; on a phone
 * a "Menu" button opens it as a drawer that closes on a choice, on Escape, or
 * on a tap outside, and keeps keyboard focus inside while open.
 */
export function SideNav({ groups }: { groups: NavGroup[] }) {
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
      const links = Array.from(el.querySelectorAll<HTMLElement>("a, summary"));
      const firstEl = links[0], lastEl = links[links.length - 1];
      if (e.shiftKey && document.activeElement === firstEl) { e.preventDefault(); lastEl?.focus(); }
      else if (!e.shiftKey && document.activeElement === lastEl) { e.preventDefault(); firstEl?.focus(); }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  // Highlight only the longest matching link, so /ops/tutor doesn't also light up /ops.
  const all = groups.flatMap((g) => g.items);
  const active = all
    .filter((i) => path === i.href || path.startsWith(i.href + "/"))
    .sort((a, b) => b.href.length - a.href.length)[0]?.href;

  const links = (items: NavItem[]) =>
    items.map((i) => (
      <Link key={i.href} href={i.href} aria-current={i.href === active ? "page" : undefined}>
        {i.label}
      </Link>
    ));

  return (
    <>
      <button ref={button} type="button" className="btn secondary menu-button" aria-expanded={open} aria-controls="side-menu"
        onClick={() => setOpen((v) => !v)}>
        {open ? "Close" : "Menu"}
      </button>
      {open && <div className="drawer-scrim" onClick={() => setOpen(false)} aria-hidden="true" />}
      <nav ref={panel} id="side-menu" className={`sidenav${open ? " open" : ""}`} aria-label="Main">
        {groups.map((g, n) => {
          const key = g.title ?? `g${n}`;
          if (!g.title) return <div key={key} className="nav-group">{links(g.items)}</div>;
          if (g.folded) {
            const inside = g.items.some((i) => i.href === active);
            return (
              <details key={key} className="nav-group folded" open={inside || undefined}>
                <summary className="nav-group-title">{g.title}</summary>
                {links(g.items)}
              </details>
            );
          }
          return (
            <div key={key} className="nav-group" role="group" aria-label={g.title}>
              <div className="nav-group-title">{g.title}</div>
              {links(g.items)}
            </div>
          );
        })}
      </nav>
    </>
  );
}

/** The alerts bell in the header, with the number of unread alerts. */
export function AlertBell({ unread }: { unread: number }) {
  const path = usePathname();
  const label = unread ? `Alerts: ${unread} unread` : "Alerts";
  return (
    <Link href="/notifications" className={`bell${path === "/notifications" ? " current" : ""}`} aria-label={label} title={label}>
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
        strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
        <path d="M13.73 21a2 2 0 0 1-3.46 0" />
      </svg>
      {unread > 0 && <span className="bell-count">{unread > 99 ? "99+" : unread}</span>}
    </Link>
  );
}

/** Initials for the avatar: first letters of the first and last name. */
function initials(name: string) {
  // Letters only, so "Demo Teacher (Panaah)" gives "DT", not "D(".
  const parts = name.replace(/\([^)]*\)/g, " ").split(/\s+/).map((w) => w.match(/\p{L}/u)?.[0] ?? "").filter(Boolean);
  const first = parts[0] ?? "?";
  const last = parts.length > 1 ? parts[parts.length - 1] : "";
  return (first + last).toUpperCase();
}

/**
 * Who is signed in: a round initials button beside the bell. It opens a small
 * panel with the person's details, "My profile" and Sign out. Escape, a click
 * outside, or choosing a link closes it.
 */
export function ProfileMenu({ name, email, role, organisation }: {
  name: string; email: string; role: string; organisation: string | null;
}) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const [lastPath, setLastPath] = useState(path);
  const wrap = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  if (path !== lastPath) {
    setLastPath(path);
    if (open) setOpen(false);
  }

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); button.current?.focus(); } };
    const onDown = (e: MouseEvent | TouchEvent) => {
      if (wrap.current && !wrap.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("touchstart", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("touchstart", onDown);
    };
  }, [open]);

  return (
    <div className="profile-menu" ref={wrap}>
      <button ref={button} type="button" className="avatar" aria-expanded={open} aria-controls="profile-panel"
        aria-label={`Signed in as ${name}. Open profile menu`} title={name} onClick={() => setOpen((v) => !v)}>
        {initials(name)}
      </button>
      {open && (
        <div id="profile-panel" className="profile-panel" role="dialog" aria-label="Signed in as">
          <div className="profile-who">
            <span className="avatar big" aria-hidden="true">{initials(name)}</span>
            <div>
              <div className="profile-name">{name}</div>
              <div className="small muted profile-email">{email}</div>
            </div>
          </div>
          <dl className="profile-facts small">
            <div><dt>Role</dt><dd>{role}</dd></div>
            {organisation && <div><dt>Organisation</dt><dd>{organisation}</dd></div>}
          </dl>
          <div className="profile-actions">
            <Link href="/profile" className="btn secondary small-btn">My profile</Link>
            <form action="/auth/signout" method="post">
              <button className="btn primary small-btn" type="submit">Sign out</button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
