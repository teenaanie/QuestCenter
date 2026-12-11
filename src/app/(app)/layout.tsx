import Link from "next/link";
import { Suspense } from "react";
import { requireRole, type Role } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { NavLinks } from "./nav-links";

const NAV: Record<Role, { href: string; label: string }[]> = {
  student: [
    { href: "/student", label: "My journey" },
    { href: "/student/plan", label: "My plan" },
    { href: "/student/tutor", label: "Tutor" },
    { href: "/student/interview", label: "Interviews" },
    { href: "/student/talk", label: "Talk to Us" },
    { href: "/report", label: "Weekly report" },
  ],
  teacher: [
    { href: "/teacher", label: "My batches" },
    { href: "/report", label: "Weekly report" },
    { href: "/talk", label: "Talk to Us" },
    { href: "/ops/tutor", label: "Try the tutor" },
  ],
  ops: [
    { href: "/ops", label: "Overview" },
    { href: "/report", label: "Reports" },
    { href: "/admin", label: "Admin" },
    { href: "/placement", label: "Placement" },
    { href: "/talk", label: "Talk to Us" },
    { href: "/ops/tutor", label: "Try the tutor" },
  ],
  super_admin: [
    { href: "/ops", label: "Overview" },
    { href: "/report", label: "Reports" },
    { href: "/admin", label: "Admin" },
    { href: "/placement", label: "Placement" },
    { href: "/talk", label: "Talk to Us" },
    { href: "/ops/tutor", label: "Try the tutor" },
  ],
  placement: [
    { href: "/placement", label: "Students" },
    { href: "/report", label: "Weekly report" },
    { href: "/talk", label: "Talk to Us" },
  ],
  partner: [{ href: "/partner", label: "Our students" }, { href: "/report", label: "Weekly report" }],
};

const ROLE_LABEL: Record<Role, string> = {
  student: "Student",
  teacher: "Teacher",
  ops: "Operations",
  super_admin: "Super admin",
  placement: "Placement",
  partner: "Partner",
};

// The frame (logo, spacing) paints at once; the parts that depend on who is
// signed in stream in. Every page also checks the role itself.
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <header className="topbar">
        <div className="inner">
          <Link href="/" prefetch={false} className="brand" aria-label="Mera Safar home">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/tqc-icon.svg" alt="" width={28} height={28} />
            <span>Mera Safar</span>
          </Link>
          <Suspense fallback={null}>
            <RoleNav />
          </Suspense>
        </div>
      </header>
      {/* loading.tsx shows while each page's data streams in. */}
      <main className="shell stack">{children}</main>
      <Suspense fallback={null}>
        <SignedInFooter />
      </Suspense>
    </>
  );
}

async function RoleNav() {
  const me = await requireRole();
  const supabase = await createClient();
  const { count } = await supabase.from("notification").select("id", { count: "exact", head: true })
    .eq("profile_id", me.profileId).is("read_at", null);
  const alerts = { href: "/notifications", label: count ? `Alerts (${count})` : "Alerts" };
  return <NavLinks items={[...NAV[me.role], alerts]} />;
}

async function SignedInFooter() {
  const me = await requireRole();
  return (
    <footer className="shell small muted" style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
      <span>
        Signed in as {me.name} · {ROLE_LABEL[me.role]}
      </span>
      <form action="/auth/signout" method="post">
        <button className="btn secondary" type="submit">Sign out</button>
      </form>
    </footer>
  );
}
