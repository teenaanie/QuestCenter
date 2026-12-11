import Link from "next/link";
import { Suspense } from "react";
import { requireRole, type Role } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { SideNav } from "./nav-links";

const TQC_STAFF = [
  { href: "/ops", label: "Dashboard" },
  { href: "/admin/partners", label: "Partners" },
  { href: "/teachers", label: "Teachers" },
  { href: "/students", label: "Students" },
  { href: "/admin/batches", label: "Batches" },
  { href: "/programmes", label: "Programmes" },
  { href: "/admin/feedback-templates", label: "Feedback templates" },
  { href: "/placement", label: "Placement" },
  { href: "/talk", label: "Talk to Us" },
  { href: "/report", label: "Reports" },
  { href: "/admin/staff", label: "TQC staff" },
  { href: "/admin/settings", label: "Settings" },
  { href: "/ops/tutor", label: "Try the tutor" },
];

// The menu follows each person's journey through Mera Safar.
const NAV: Record<Role, { href: string; label: string }[]> = {
  student: [
    { href: "/student", label: "My journey" },
    { href: "/student/batch", label: "My batch" },
    { href: "/student/plan", label: "My plan" },
    { href: "/student/attendance", label: "Attendance" },
    { href: "/student/tutor", label: "Tutor" },
    { href: "/student/interview", label: "Interviews" },
    { href: "/student/talk", label: "Talk to Us" },
    { href: "/student/profile", label: "My details" },
    { href: "/report", label: "Reports" },
  ],
  teacher: [
    { href: "/teacher", label: "My batches" },
    { href: "/report", label: "Reports" },
    { href: "/talk", label: "Talk to Us" },
    { href: "/ops/tutor", label: "Try the tutor" },
  ],
  ops: TQC_STAFF,
  super_admin: TQC_STAFF,
  placement: [
    { href: "/placement", label: "Students" },
    { href: "/report", label: "Reports" },
    { href: "/talk", label: "Talk to Us" },
  ],
  partner: [
    { href: "/partner/organisation", label: "Our organisation" },
    { href: "/teachers", label: "Our teachers" },
    { href: "/partner", label: "Our students" },
    { href: "/report", label: "Reports" },
  ],
};

// A student who has completed their course (and has no running batch) keeps
// what still matters after the course: interviews, the certificate, help.
const ALUMNI = [
  { href: "/student", label: "My journey" },
  { href: "/student/interview", label: "Interviews" },
  { href: "/student/certificate", label: "My certificate" },
  { href: "/student/talk", label: "Talk to Us" },
  { href: "/student/profile", label: "My details" },
];

const ROLE_LABEL: Record<Role, string> = {
  student: "Student",
  teacher: "Teacher",
  ops: "Operations",
  super_admin: "Founder",
  placement: "Placement",
  partner: "Partner",
};

// The frame (logo, spacing) paints at once; the parts that depend on who is
// signed in stream in. Every page also checks the role itself.
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="app-frame">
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
      <div className="app-body">
        {/* loading.tsx shows while each page's data streams in. */}
        <main className="shell stack">{children}</main>
        <Suspense fallback={null}>
          <SignedInFooter />
        </Suspense>
      </div>
    </div>
  );
}

async function RoleNav() {
  const me = await requireRole();
  const supabase = await createClient();
  const { count } = await supabase.from("notification").select("id", { count: "exact", head: true })
    .eq("profile_id", me.profileId).is("read_at", null);
  const alerts = { href: "/notifications", label: count ? `Alerts (${count})` : "Alerts" };
  let items = NAV[me.role];
  if (me.role === "student") {
    const { data: places } = await supabase.from("enrolment").select("status").eq("student_id", me.profileId).limit(20);
    const statuses = (places ?? []).map((p) => p.status);
    if (!statuses.includes("active") && statuses.includes("completed")) items = ALUMNI;
  }
  return <SideNav items={[...items, alerts]} />;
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
