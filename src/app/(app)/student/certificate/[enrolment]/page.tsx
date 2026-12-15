import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireStudentView } from "@/lib/view-as";
import { createClient } from "@/lib/supabase/server";
import { nestedProgrammes } from "@/lib/batch-programmes";
import { formatDate } from "@/lib/data";
import { PrintButton } from "../print-button";

export const metadata: Metadata = { title: "Certificate" };
export const instant = false;

const one = <T,>(v: T | T[] | null): T | null => (Array.isArray(v) ? v[0] ?? null : v);

/**
 * The completion certificate, ready to print or save as PDF from the browser.
 * The check code links to a public page that confirms it is genuine.
 */
export default async function Certificate({ params }: { params: Promise<{ enrolment: string }> }) {
  const me = await requireStudentView();
  const { enrolment } = await params;
  if (!/^[0-9a-f-]{36}$/.test(enrolment)) notFound();
  const supabase = await createClient();
  const { data: place } = await supabase.from("enrolment")
    .select("id, ended_on, batch:batch_id(name, starts_on, programme:programme_id(title, hours), batch_programme(position, programme:programme_id(title, hours)))")
    .eq("id", enrolment).eq("student_id", me.profileId).eq("status", "completed").maybeSingle();
  if (!place) notFound();
  // Viewing as a student must not issue a certificate on their behalf.
  if (me.readOnly) {
    return <p className="notice info">The certificate opens for the student themself. Viewing as them, you can see that it&apos;s ready on My certificates.</p>;
  }
  const { data: code, error } = await supabase.rpc("issue_certificate", { p_enrolment: place.id });
  if (error || typeof code !== "string") throw new Error(`Couldn't prepare the certificate (${error?.code})`);
  const batch = one(place.batch) as { name: string; starts_on: string; programme: unknown; batch_programme: unknown } | null;
  const ps = nestedProgrammes(batch);
  const programme = ps.length ? { title: ps.map((p) => p.title).join(" + "), hours: ps.reduce((n, p) => n + (p.hours ?? 0), 0) || null } : null;
  const site = process.env.NEXT_PUBLIC_SITE_URL ?? "";

  return (
    <>
      <p className="no-print" style={{ display: "flex", gap: 8 }}>
        <Link className="btn secondary" href="/student/certificate">Back to my certificates</Link>
        <PrintButton />
      </p>
      <article className="certificate">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/tqc-logo.svg" alt="The Quest Center" style={{ height: 44, width: "auto" }} />
        <p className="small" style={{ letterSpacing: "0.2em", textTransform: "uppercase", margin: "24px 0 4px" }}>Certificate of completion</p>
        <p style={{ margin: 0 }}>This is to certify that</p>
        <h1 style={{ fontSize: "2.4rem", margin: "8px 0" }}>{me.name}</h1>
        <p style={{ margin: 0 }}>has successfully completed</p>
        <h2 style={{ margin: "8px 0" }}>{programme?.title ?? "the course"}</h2>
        <p className="muted" style={{ margin: 0 }}>
          {batch?.name}{programme?.hours ? ` · ${programme.hours} hours` : ""}
          {batch && ` · ${formatDate(batch.starts_on)} to ${place.ended_on ? formatDate(place.ended_on) : ""}`}
        </p>
        <p className="small muted" style={{ marginTop: 32 }}>
          Check this certificate at {site.replace(/^https?:\/\//, "")}/verify/{code} · code <strong>{code}</strong>
        </p>
      </article>
    </>
  );
}
