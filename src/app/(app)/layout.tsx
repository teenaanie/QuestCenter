import Link from "next/link";
import { Suspense } from "react";
import { requireRole, type Role } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { AlertBell, ProfileMenu, SideNav, type NavGroup } from "./nav-links";
import { getStudentView } from "@/lib/view-as";
import { stopViewAs } from "./view-as-actions";

type Groups = NavGroup[];

// Founders and ops: grouped by job, following the journey partner -> batch ->
// people -> placement -> results. Setup items are folded away.
const TQC_STAFF: Groups = [
  { items: [{ href: "/ops", label: "Dashboard" }] },
  { title: "Partners", items: [
    { href: "/admin/partners", label: "All partners" },
    { href: "/admin/batches", label: "All batches" },
  ] },
  { title: "People", items: [
    { href: "/teachers", label: "Teachers" },
    { href: "/students", label: "Students" },
    { href: "/talk", label: "Talk to Us" },
  ] },
  { title: "Placement", items: [
    { href: "/placement", label: "Ready students" },
    { href: "/placement/interviews", label: "Job interviews and offers" },
  ] },
  { title: "Insights", items: [{ href: "/report", label: "Reports" }] },
  { title: "Setup", folded: true, items: [
    { href: "/programmes", label: "Programmes" },
    { href: "/admin/feedback-templates", label: "Feedback templates" },
    { href: "/admin/staff", label: "TQC staff" },
    { href: "/admin/settings", label: "Settings" },
    { href: "/ops/tutor", label: "Try the tutor" },
  ] },
];

// Every other role keeps a short menu, following their own journey.
const NAV: Record<Role, Groups> = {
  // The student dashboard first, then what they do, grouped.
  student: [
    { items: [{ href: "/student", label: "My journey" }] },
    { title: "Learn", items: [
      { href: "/student/batch", label: "My batch" },
      { href: "/student/plan", label: "My plan" },
      { href: "/student/attendance", label: "Attendance" },
      { href: "/student/tutor", label: "Tutor" },
    ] },
    { title: "Practice", items: [{ href: "/student/interview", label: "Interviews" }] },
    { title: "Me", items: [
      { href: "/student/profile", label: "My details" },
      { href: "/student/certificate", label: "My certificates" },
      { href: "/report", label: "My reports" },
    ] },
    { title: "Help", items: [{ href: "/student/talk", label: "Talk to Us" }] },
  ],
  teacher: [{ items: [
    { href: "/teacher", label: "Dashboard" },
    { href: "/talk", label: "Talk to Us" },
    { href: "/report", label: "Reports" },
    { href: "/ops/tutor", label: "Try the tutor" },
  ] }],
  ops: TQC_STAFF,
  super_admin: TQC_STAFF,
  placement: [{ items: [
    { href: "/placement/dashboard", label: "Dashboard" },
    { href: "/placement", label: "Ready students" },
    { href: "/placement/interviews", label: "Job interviews and offers" },
    { href: "/report", label: "Reports" },
    { href: "/talk", label: "Talk to Us" },
  ] }],
  partner: [{ items: [
    { href: "/partner", label: "Dashboard" },
    { href: "/partner/organisation", label: "Our organisation" },
    { href: "/teachers", label: "Our teachers" },
    { href: "/partner/students", label: "Our students" },
    { href: "/report", label: "Reports" },
  ] }],
};

// A student who has completed their course (and has no running batch) keeps
// what still matters after the course: interviews, the certificate, help.
const ALUMNI: Groups = [
  { items: [{ href: "/student", label: "My journey" }] },
  { title: "Practice", items: [{ href: "/student/interview", label: "Interviews" }] },
  { title: "Me", items: [
    { href: "/student/profile", label: "My details" },
    { href: "/student/certificate", label: "My certificates" },
  ] },
  { title: "Help", items: [{ href: "/student/talk", label: "Talk to Us" }] },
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
          <Link href="/" prefetch={false} className="brand" aria-label="QuestConnect home">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/tqc-icon.svg" alt="" width={28} height={28} />
            <span>QuestConnect</span>
          </Link>
          <div className="topbar-actions">
            <Suspense fallback={null}>
              <RoleNav />
            </Suspense>
          </div>
        </div>
      </header>
      <div className="app-body">
        {/* loading.tsx shows while each page's data streams in. */}
        <main className="shell stack">
          <Suspense fallback={null}><ViewAsBanner /></Suspense>
          {children}
        </main>
      </div>
    </div>
  );
}

async function RoleNav() {
  const me = await requireRole();
  const supabase = await createClient();
  // One round trip for the bell count, the partner level and the organisation name.
  const [{ count }, { data: who }, org] = await Promise.all([
    supabase.from("notification").select("id", { count: "exact", head: true })
      .eq("profile_id", me.profileId).is("read_at", null),
    supabase.from("profile").select("partner_level").eq("id", me.profileId).maybeSingle(),
    me.partnerId ? supabase.from("partner_org").select("name").eq("id", me.partnerId).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const level = who?.partner_level as "admin" | "viewer" | null | undefined;
  const role = me.role === "partner" ? `Partner ${level === "viewer" ? "viewer" : "admin"}` : ROLE_LABEL[me.role];
  let organisation = org.data?.name ?? (me.role === "student" ? null : "The Quest Center");
  let groups = NAV[me.role];
  const view = me.role === "super_admin" ? await getStudentView() : null;
  if (view?.readOnly) {
    // A founder viewing as a student gets the student's menu (no reports: those are the founder's own).
    groups = NAV.student.map((g) => ({ ...g, items: g.items.filter((i) => i.href !== "/report") }));
  }
  if (me.role === "student") {
    const { data: places } = await supabase.from("enrolment").select("status, batch:batch_id(partner:partner_id(name))")
      .eq("student_id", me.profileId).order("created_at", { ascending: false }).limit(20);
    const statuses = (places ?? []).map((p) => p.status);
    if (!statuses.includes("active") && statuses.includes("completed")) groups = ALUMNI;
    const batch = places?.[0]?.batch as unknown as { partner: { name: string } | null } | null;
    organisation = batch?.partner?.name ?? null;
  }
  return (
    <>
      <AlertBell unread={count ?? 0} />
      <ProfileMenu name={me.name} email={me.email} role={role} organisation={organisation} />
      <SideNav groups={groups} />
    </>
  );
}

/** Shown on every page while a founder is viewing as a student. Forms are switched off too. */
async function ViewAsBanner() {
  const view = await getStudentView();
  if (!view?.readOnly) return null;
  return (
    <div className="notice warn view-as-banner" role="status" style={{ margin: 0, display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap", justifyContent: "space-between" }}>
      <span><strong>Viewing as {view.name}</strong> (student) · read-only. Nothing can be changed or sent, and this visit is recorded.</span>
      <form action={stopViewAs}><button type="submit" className="btn secondary view-as-stop">Stop viewing as {view.name.split(" ")[0]}</button></form>
      <style>{`main.shell form:not(:has(.view-as-stop)) :is(button, input, select, textarea) { pointer-events: none; opacity: .55; }`}</style>
    </div>
  );
}
