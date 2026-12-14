import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requireRole, type Role } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { showPhone } from "@/lib/phone";
import { ActionForm } from "../action-form";
import { saveMyProfile, saveMyOrganisation } from "./actions";

export const metadata: Metadata = { title: "My profile" };
export const instant = false;

const ROLE_LABEL: Record<Role, string> = {
  student: "Student", teacher: "Teacher", ops: "Operations", super_admin: "Founder", placement: "Placement", partner: "Partner",
};

type Detail = { phone: string | null; qualification: string | null; address_line: string | null; city: string | null; state: string | null; pin: string | null };

/**
 * "My profile", opened from the header. Name, email, role and organisation are
 * read-only (TQC or the partner admin change those); everyone except students
 * updates their own phone and address here. Students use My details.
 */
export default async function MyProfile() {
  const me = await requireRole();
  if (me.role === "student") redirect("/student/profile");
  const supabase = await createClient();
  const [{ data: who }, org, det, maps] = await Promise.all([
    supabase.from("profile").select("partner_level, auth_user_id").eq("id", me.profileId).maybeSingle(),
    me.partnerId ? supabase.from("partner_org").select("name, kind, about, website, maps_link").eq("id", me.partnerId).maybeSingle() : Promise.resolve({ data: null }),
    supabase.rpc("staff_details", { p_ids: [me.profileId] }),
    supabase.rpc("staff_maps", { p_ids: [me.profileId] } as never),
  ]);
  const myMaps = ((maps.data ?? []) as { maps_link: string | null }[])[0]?.maps_link ?? "";
  const o = org.data as { name: string; kind: string; about: string | null; website: string | null; maps_link: string | null } | null;
  const showOrg = me.role === "partner" && o && o.kind !== "tqc";
  const orgAdmin = who?.partner_level !== "viewer";
  const d = ((det.data ?? []) as Detail[])[0] ?? null;
  const role = me.role === "partner" ? `Partner ${who?.partner_level === "viewer" ? "viewer (can only look)" : "admin"}` : ROLE_LABEL[me.role];
  const organisation = org.data?.name ?? "The Quest Center";

  return (
    <>
      <div>
        <h1>My profile</h1>
        <p className="muted" style={{ marginTop: 0 }}>How TheQuestConnect knows you. Keep your phone number up to date so TQC can reach you.</p>
      </div>
      <section className="card stack" style={{ maxWidth: 640 }} aria-labelledby="about-me">
        <h2 id="about-me" style={{ margin: 0 }}>About you</h2>
        <dl className="facts">
          <div><dt>Name</dt><dd>{me.name}</dd></div>
          <div><dt>Email</dt><dd>{me.email}</dd></div>
          <div><dt>Role</dt><dd>{role}</dd></div>
          <div><dt>Organisation</dt><dd>{organisation}</dd></div>
        </dl>
        <p className="small muted" style={{ margin: 0 }}>
          To change your name, email or role, ask {me.role === "partner" || (me.role === "teacher" && organisation !== "The Quest Center") ? "your organisation's admin or TQC" : "a TQC founder"}.
        </p>
      </section>
      <section className="card stack" style={{ maxWidth: 640 }} aria-labelledby="contact">
        <h2 id="contact" style={{ margin: 0 }}>Contact details</h2>
        <ActionForm action={saveMyProfile} label="Save my profile" variant="primary" resetOnSuccess={false}>
          <label className="small">Mobile <input name="phone" type="tel" inputMode="tel" placeholder="98765 43210" defaultValue={showPhone(d?.phone)} /></label>
          {me.role === "teacher" && (
            <label className="small">Qualification <input name="qualification" maxLength={200} placeholder="e.g. MCA, 3 years teaching Excel" defaultValue={d?.qualification ?? ""} /></label>
          )}
          <label className="small">Address <input name="address_line" maxLength={200} defaultValue={d?.address_line ?? ""} /></label>
          <div className="grid cols-3">
            <label className="small">City <input name="city" maxLength={80} defaultValue={d?.city ?? ""} /></label>
            <label className="small">State <input name="state" maxLength={80} defaultValue={d?.state ?? ""} /></label>
            <label className="small">PIN code <input name="pin" inputMode="numeric" maxLength={6} defaultValue={d?.pin ?? ""} /></label>
          </div>
          <label className="small">Google Maps link (optional) <input name="maps_link" inputMode="url" maxLength={300} placeholder="https://maps.app.goo.gl/…" defaultValue={myMaps} /></label>
        </ActionForm>
      </section>
      {showOrg && (
        <section className="card stack" style={{ maxWidth: 640 }} aria-labelledby="org">
          <h2 id="org" style={{ margin: 0 }}>Your organisation: {o.name}</h2>
          {orgAdmin ? (
            <ActionForm action={saveMyOrganisation} label="Save organisation details" variant="primary" resetOnSuccess={false}>
              <label className="small">About (optional) <textarea name="about" rows={3} maxLength={1000} placeholder="Who you are and who you work with" defaultValue={o.about ?? ""} /></label>
              <label className="small">Website (optional) <input name="website" inputMode="url" maxLength={300} placeholder="https://" defaultValue={o.website ?? ""} /></label>
              <label className="small">Google Maps link (optional) <input name="maps_link" inputMode="url" maxLength={300} placeholder="https://maps.app.goo.gl/…" defaultValue={o.maps_link ?? ""} /></label>
            </ActionForm>
          ) : (
            <dl className="facts">
              <div><dt>About</dt><dd>{o.about ?? "–"}</dd></div>
              <div><dt>Website</dt><dd>{o.website ? <a href={o.website} target="_blank" rel="noopener noreferrer">{o.website} ↗</a> : "–"}</dd></div>
              <div><dt>Maps</dt><dd>{o.maps_link ? <a href={o.maps_link} target="_blank" rel="noopener noreferrer">Open in Maps ↗</a> : "–"}</dd></div>
            </dl>
          )}
          <p className="small muted" style={{ margin: 0 }}>Address, contacts and batches are on <a href="/partner/organisation">Our organisation</a>.</p>
        </section>
      )}
    </>
  );
}
