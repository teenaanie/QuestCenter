import { PagedBlocks, PagedTable } from "../../paged";
import Link from "next/link";
import { SampleTag } from "../../sample-tag";
import { notFound } from "next/navigation";
import type { Me } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { formatDate } from "@/lib/data";
import { showPhone } from "@/lib/phone";
import { isStaff, managesPartner } from "@/lib/access";
import { ActionForm } from "../../action-form";
import { FoldCard } from "../../fold-card";
import { FormDialog } from "../../form-dialog";
import { UploadDialog } from "../../upload-dialog";
import { SearchPicker } from "../../search-picker";
import { SlotRows } from "./slot-rows";
import { PlanTemplate } from "./plan-template";
import {
  makePrimary, removeContact, saveBatch, saveContact, savePartner, saveStaff, setBatchArchived, setPartnerActive, setPartnerTeacher,
} from "./actions";

/**
 * One partner, in the order the journey runs: details, contacts (with portal
 * access), teachers, batches. Used by TQC (/admin/partners/[id]) and by the
 * partner's own users (/partner/organisation). Viewers see it read-only.
 */

const KIND: Record<string, string> = { tqc: "TQC", nonprofit: "Non-profit", college: "College" };
const DAYS = ["", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const one = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? v[0] ?? null : v ?? null);

type Address = { address_line: string | null; city: string | null; state: string | null; pin: string | null; maps_link?: string | null };
type Detail = Address & { profile_id: string; phone: string | null; qualification: string | null; notes: string | null };

function AddressFields({ v }: { v?: Partial<Address> }) {
  return (
    <fieldset className="stack" style={{ gap: 8, border: 0, padding: 0, margin: 0 }}>
      <legend className="small muted">Address (optional)</legend>
      <label className="small">Address <input name="address_line" maxLength={200} defaultValue={v?.address_line ?? ""} /></label>
      <div className="grid cols-3" style={{ gap: 8 }}>
        <label className="small">City <input name="city" maxLength={80} defaultValue={v?.city ?? ""} /></label>
        <label className="small">State <input name="state" maxLength={80} defaultValue={v?.state ?? ""} /></label>
        <label className="small">PIN code <input name="pin" inputMode="numeric" pattern="[1-9][0-9]{5}" maxLength={6} defaultValue={v?.pin ?? ""} /></label>
      </div>
      <label className="small">Google Maps link (optional) <input name="maps_link" inputMode="url" maxLength={500} placeholder="https://maps.app.goo.gl/…" defaultValue={v?.maps_link ?? ""} /></label>
    </fieldset>
  );
}

/** "Open in Maps ↗" for a saved Google Maps link. */
export function MapsLink({ href, label = "Open in Maps" }: { href?: string | null; label?: string }) {
  if (!href) return null;
  return <a className="maps-link" href={href} target="_blank" rel="noopener noreferrer">{label} ↗</a>;
}

function place(a: Partial<Address>) {
  return [a.city, a.state].filter(Boolean).join(", ");
}

export async function PartnerPage({ me, partnerId, backHref }: { me: Me; partnerId: string; backHref?: string }) {
  const supabase = await createClient();
  const staff = isStaff(me);
  const canEdit = await managesPartner(me, partnerId);

  const { data: partner } = await supabase.from("partner_org")
    .select("id, name, kind, active, address_line, city, state, pin, updated_at, about, website, maps_link").eq("id", partnerId).maybeSingle();
  if (!partner) notFound();

  const [contacts, homeTeachers, links, batches, programmes, tqcTeachers] = await Promise.all([
    supabase.rpc("partner_contacts", { p_partner: partnerId } as never),
    supabase.from("profile").select("id, full_name, email, active, auth_user_id, updated_at").eq("role", "teacher").eq("partner_id", partnerId).order("full_name"),
    supabase.from("partner_teacher").select("teacher:teacher_id(id, full_name, email, active, auth_user_id, updated_at)").eq("partner_id", partnerId),
    supabase.from("batch").select("id, name, starts_on, ends_on, planned_ends_on, plan_cadence, archived, is_sample, updated_at, programme_id, location, location_maps_link, online_url, programme:programme_id(code, title), batch_programme(position, programme_id, programme:programme_id(code, title)), enrolment(count), batch_class_slot(weekday, start_time, end_time, online), batch_resource(kind, url, active)")
      .eq("partner_id", partnerId).eq("enrolment.status", "active").order("starts_on", { ascending: false }),
    supabase.from("programme").select("id, code, title").order("code"),
    staff ? supabase.from("profile").select("id, full_name, partner_id").eq("role", "teacher").eq("active", true).order("full_name") : Promise.resolve({ data: [] as { id: string; full_name: string; partner_id: string | null }[] }),
  ]);

  type T = { id: string; full_name: string; email: string; active: boolean; auth_user_id: string | null; updated_at: string };
  const own = (homeTeachers.data ?? []) as T[];
  const linked = (links.data ?? []).map((l) => one(l.teacher as unknown as T | T[])).filter(Boolean) as T[];
  const teacherIds = [...own, ...linked].map((t) => t.id);
  const { data: detailRows } = teacherIds.length
    ? await supabase.rpc("staff_details", { p_ids: teacherIds })
    : { data: [] };
  const [{ data: staffMaps }, { data: contactMaps }] = await Promise.all([
    teacherIds.length ? supabase.rpc("staff_maps", { p_ids: teacherIds } as never) : Promise.resolve({ data: [] }),
    supabase.rpc("contact_maps", { p_partner: partnerId } as never),
  ]);
  const teacherMaps = new Map(((staffMaps ?? []) as { profile_id: string; maps_link: string }[]).map((m) => [m.profile_id, m.maps_link]));
  const contactMap = new Map(((contactMaps ?? []) as { id: string; maps_link: string }[]).map((m) => [m.id, m.maps_link]));
  const details = new Map(((detailRows ?? []) as Detail[]).map((d) => [d.profile_id, { ...d, maps_link: teacherMaps.get(d.profile_id) ?? null }]));

  const batchIds = (batches.data ?? []).map((b) => b.id);
  const { data: bt } = batchIds.length
    ? await supabase.from("batch_teacher").select("batch_id, is_lead, teacher:teacher_id(full_name)").in("batch_id", batchIds)
    : { data: [] };
  const teachersOf = new Map<string, string[]>();
  for (const r of bt ?? []) {
    const n = one(r.teacher as unknown as { full_name: string } | null)?.full_name;
    if (n) teachersOf.set(r.batch_id, [...(teachersOf.get(r.batch_id) ?? []), r.is_lead ? `${n} (lead)` : n]);
  }
  const running = (batches.data ?? []).filter((b) => !b.archived).length;
  const linkable = (tqcTeachers.data ?? []).filter((t) => t.partner_id !== partnerId && !linked.some((l) => l.id === t.id) && !own.some((o) => o.id === t.id));
  const contactRows = ((contacts.data ?? []) as Contact[]).map((c) => ({ ...c, maps_link: contactMap.get(c.id) ?? null }));
  const access = partner.kind !== "tqc";

  return (
    <>
      <div>
        {backHref && <p className="small muted"><Link href={backHref}>← All partners</Link></p>}
        <h1>{partner.name}</h1>
        <p className="muted">
          {KIND[partner.kind]}{place(partner) && ` · ${place(partner)}`}
          {!partner.active && <> · <span className="chip risk">archived</span></>}
          {!canEdit && <> · <span className="chip warn">view only</span></>}
        </p>
      </div>

      {/* 1. Details */}
      <FoldCard id="partner-details" defaultOpen title={<>1. Details</>} actions={<>{canEdit && (<FormDialog label="Edit details" title="Edit details" variant="secondary">
              <ActionForm action={savePartner} hidden={{ partner: partner.id, seen_at: partner.updated_at }} label="Save details" variant="primary">
                <label>Name <input name="name" required minLength={2} maxLength={120} defaultValue={partner.name} /></label>
                {staff && partner.kind !== "tqc" ? (
                  <label>Type <select name="kind" defaultValue={partner.kind}>
                    <option value="nonprofit">Non-profit</option><option value="college">College</option>
                  </select></label>
                ) : <input type="hidden" name="kind" value={partner.kind} />}
                <label>About (optional) <textarea name="about" rows={3} maxLength={1000} placeholder="Who you are and who you work with" defaultValue={partner.about ?? ""} /></label>
                <label>Website (optional) <input name="website" inputMode="url" maxLength={300} placeholder="https://" defaultValue={partner.website ?? ""} /></label>
                <AddressFields v={partner} />
              </ActionForm>
            
</FormDialog>)}</>}>
        {partner.about && <p style={{ margin: 0, whiteSpace: "pre-line" }}>{partner.about}</p>}
        {(partner.address_line || partner.pin || partner.maps_link || partner.website) && (
          <p className="small detail-links" style={{ margin: 0 }}>
            {[partner.address_line, partner.pin].filter(Boolean).join(" · ")}
            <MapsLink href={partner.maps_link} />
            {partner.website && <a href={partner.website} target="_blank" rel="noopener noreferrer">Website ↗</a>}
          </p>
        )}
        {staff && partner.kind !== "tqc" && (
          partner.active ? (
            <ActionForm action={setPartnerActive} hidden={{ partner: partner.id, active: "0" }} label="Archive partner"
              confirm={running ? `${partner.name} has ${running} batch(es) that aren't archived. Running batches must end or be archived first. Try anyway?` : `Archive ${partner.name}? Its ${(batches.data ?? []).length} batch(es), contacts and people are kept, and you can restore it later.`} />
          ) : (
            <ActionForm action={setPartnerActive} hidden={{ partner: partner.id, active: "1" }} label="Restore partner" />
          )
        )}
      </FoldCard>

      {/* 2. Contacts */}
      <FoldCard id="partner-contacts" count={contactRows.length} title={<>2. Contacts</>} actions={<>{canEdit && <UploadDialog kind="contact" context={partner.id} />}{canEdit && (<FormDialog label="+ Add contact" title={"Add a contact"}>
              <ActionForm action={saveContact} hidden={{ partner: partner.id }} label="Add contact" variant="primary">
                <ContactFields access={access} />
              </ActionForm>
            
</FormDialog>)}</>}>
        {access && <p className="small muted" style={{ margin: 0 }}>Portal access lets a contact sign in to QuestConnect with their email. An admin can change everything on this page; a viewer can only look.</p>}
        {contactRows.length ? (
          <PagedTable head={<thead><tr><th>Name</th><th>Phone</th><th>Email</th>{access && <th>Portal access</th>}<th>City</th><th></th></tr></thead>} rows={contactRows.map((c) => (
                  <tr key={c.id}>
                    <td>{c.name} {c.is_primary && <span className="chip ok">Primary</span>}
                      {c.role_title && <div className="small muted">{c.role_title}</div>}
                      {c.notes && <div className="small muted">{c.notes}</div>}</td>
                    <td className="small">{c.phone ? <a href={`tel:${c.phone}`}>{showPhone(c.phone)}</a> : "—"}</td>
                    <td className="small">{c.email ? <a href={`mailto:${c.email}`}>{c.email}</a> : "—"}</td>
                    {access && <td className="small"><AccessCell c={c} /></td>}
                    <td className="small">{c.city ?? ""}{c.maps_link && <div><MapsLink href={c.maps_link} /></div>}</td>
                    <td>
                      {canEdit && (
                        <div className="row-actions">
                          <FormDialog label="Edit" title="Edit contact" variant="secondary" small>
                            <ActionForm action={saveContact} hidden={{ partner: partner.id, contact: c.id, seen_at: c.updated_at }} label="Save contact">
                              <ContactFields v={c} access={access} self={c.profile_id === me.profileId} />
                            </ActionForm>
                          </FormDialog>
                          {!c.is_primary && <ActionForm action={makePrimary} hidden={{ partner: partner.id, contact: c.id }} label="Make primary" />}
                          {c.profile_id !== me.profileId && <ActionForm action={removeContact} hidden={{ partner: partner.id, contact: c.id }} label="Remove" confirm={c.access ? `Remove ${c.name}? They will no longer be able to sign in.` : `Remove ${c.name} from the contacts?`} />}
                        </div>
                      )}
                    </td>
                  </tr>
                ))} />
        ) : <p className="notice info" style={{ margin: 0 }}>No contacts yet.{canEdit && " Add the main person TQC should call. Give portal access to anyone who should sign in."}</p>}
      </FoldCard>

      {/* 3. Teachers */}
      <FoldCard id="partner-teachers" count={own.length + linked.length} title={<>3. Teachers</>} actions={<>{staff && partner.kind !== "tqc" && linkable.length > 0 && (<FormDialog label="Link TQC teacher" title={"Link a TQC teacher"}>
              <ActionForm action={setPartnerTeacher} hidden={{ partner: partner.id, on: "1" }} label="Link teacher">
                <SearchPicker name="teacher" label="TQC teacher" required placeholder="Type part of the teacher's name"
                  options={linkable.filter((t) => !t.partner_id || t.partner_id !== partnerId).map((t) => ({ id: t.id, label: t.full_name }))} />
              </ActionForm>
            
</FormDialog>)}{canEdit && <UploadDialog kind="teacher" context={partner.id} />}{canEdit && (<FormDialog label="+ Add teacher" title={`Add a ${partner.kind === "tqc" ? "TQC" : "partner"} teacher`}>
              <ActionForm action={saveStaff} hidden={{ role: "teacher", home: partner.id }} label="Add teacher" variant="primary">
                <PersonFields showNotes={staff || partner.kind !== "tqc"} notesLabel={staff ? undefined : "Notes, seen by your organisation and TQC (optional)"} />
              </ActionForm>
            
</FormDialog>)}</>}>
        <p className="small muted" style={{ margin: 0 }}>
          Partner teachers belong to {partner.name}. TQC teachers are linked by TQC and can teach several partners.
        </p>
        {own.length + linked.length ? (
          <PagedTable head={<thead><tr><th>Teacher</th><th>Kind</th><th>Phone</th><th>Qualification</th><th></th></tr></thead>} rows={[...own.map((t) => ({ t, kind: "partner" as const })), ...linked.map((t) => ({ t, kind: "tqc" as const }))].map(({ t, kind }) => {
                  const d = details.get(t.id);
                  return (
                    <tr key={t.id}>
                      <td>{t.full_name} {!t.active && <span className="chip risk">switched off</span>}
                        <div className="small muted">{t.email}</div>
                        {d?.notes && <div className="small muted">Note: {d.notes}</div>}</td>
                      <td>{kind === "tqc" ? <span className="chip ok">TQC</span> : <span className="chip warn">Partner</span>}</td>
                      <td className="small">{d?.phone ? <a href={`tel:${d.phone}`}>{showPhone(d.phone)}</a> : "—"}
                        {d?.maps_link && <div><MapsLink href={d.maps_link} /></div>}</td>
                      <td className="small">{d?.qualification ?? "—"}</td>
                      <td>
                        {kind === "partner" && canEdit && (
                          <FormDialog label="Edit" title="Edit teacher" variant="secondary" small>
                              <ActionForm action={saveStaff} hidden={{ profile: t.id, role: "teacher", home: partner.id, seen_at: t.updated_at }} label="Save teacher">
                                <PersonFields v={{ ...t, ...d }} showNotes={staff || (kind === "partner" && partner.kind !== "tqc")} notesLabel={staff ? undefined : "Notes, seen by your organisation and TQC (optional)"} />
                                <label className="small"><input type="checkbox" name="active" defaultChecked={t.active} /> Can sign in</label>
                              </ActionForm>
                            </FormDialog>
                        )}
                        {kind === "tqc" && staff && (
                          <ActionForm action={setPartnerTeacher} hidden={{ partner: partner.id, teacher: t.id, on: "0" }} label="Unlink" confirm={`Unlink ${t.full_name} from ${partner.name}?`} />
                        )}
                      </td>
                    </tr>
                  );
                })} />
        ) : <p className="notice info" style={{ margin: 0 }}>No teachers yet.</p>}
      </FoldCard>

      {/* 4. Batches */}
      <FoldCard id="partner-batches" count={(batches.data ?? []).length} title={<>4. Batches</>} actions={<>{canEdit && partner.active && <UploadDialog kind="batch" context={partner.id} title={`Upload a list of batches for ${partner.name}`} />}{canEdit && partner.active && (<FormDialog label="+ Add batch" title={"Add a batch"}>
              <ActionForm action={saveBatch} hidden={{ partner: partner.id }} label="Add batch" variant="primary">
                <BatchFields programmes={programmes.data ?? []} />
              </ActionForm>
            
</FormDialog>)}</>}>
        {(batches.data ?? []).length ? <PagedBlocks items={(batches.data ?? []).map((b) => {
          const progList = ((b.batch_programme ?? []) as unknown as { position: number; programme_id: string; programme: { code: string; title: string } | { code: string; title: string }[] | null }[])
            .sort((x, y) => x.position - y.position);
          const progNames = progList.map((x) => one(x.programme)).filter(Boolean) as { code: string; title: string }[];
          const main = one(b.programme as unknown as { code: string; title: string } | null);
          const prog = progNames.length ? { code: progNames.map((x) => x.code).join(" + "), title: progNames.map((x) => x.title).join(" + ") } : main;
          const programmeIds = progList.length ? progList.map((x) => x.programme_id) : [b.programme_id];
          const slots = ((b.batch_class_slot ?? []) as { weekday: number; start_time: string; end_time: string; online: boolean }[]).sort((x, y) => x.weekday - y.weekday);
          const classroom = ((b.batch_resource ?? []) as { kind: string; url: string; active: boolean }[]).find((r) => r.kind === "classroom" && r.active)?.url ?? "";
          const moved = b.ends_on !== b.planned_ends_on;
          return (
            <div key={b.id} className="stack" style={{ gap: 6, borderTop: "1px solid var(--line)", paddingTop: 12 }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                <div>
                  <strong><Link href={`/batch/${b.id}`}>{b.name}</Link></strong><SampleTag on={b.is_sample} /> {b.archived && <span className="chip risk">archived</span>}
                  <div className="small muted">
                    {prog?.code} · {formatDate(b.starts_on)} to {formatDate(b.ends_on)}
                    {moved && <> (planned {formatDate(b.planned_ends_on)}; moved for holidays)</>}
                  </div>
                  <div className="small">
                    {slots.length ? slots.map((s) => `${DAYS[s.weekday]} ${s.start_time.slice(0, 5)}–${s.end_time.slice(0, 5)}${s.online ? " (online)" : ""}`).join(" · ") : <span className="muted">No class times yet</span>}
                  </div>
                  {(b.location || b.location_maps_link) && (
                    <div className="small">Class location: {b.location ?? ""} <MapsLink href={b.location_maps_link} /></div>
                  )}
                  <div className="small">
                    Teachers: {teachersOf.get(b.id)?.join(", ") ?? <span className="chip warn">none</span>} · Students: {(b.enrolment as { count: number }[] | null)?.[0]?.count ?? 0}
                    {classroom && <> · <a href={classroom} target="_blank" rel="noreferrer">Google Classroom ↗</a></>}
                  </div>
                </div>
                <div><Link className="btn secondary" href={`/batch/${b.id}/people`}>Students and teachers</Link></div>
              </div>
              {canEdit && (
                <div className="row-actions">
                  <FormDialog label="Edit" title="Edit batch" variant="secondary" small>
                    <ActionForm action={saveBatch} hidden={{ batch: b.id, partner: partner.id, seen_at: b.updated_at }} label="Save batch">
                      <BatchFields programmes={programmes.data ?? []} v={{ ...b, programme_ids: programmeIds, planned_ends_on: b.planned_ends_on, classroom, slots, location: b.location, location_maps_link: b.location_maps_link, online_url: b.online_url }} />
                    </ActionForm>
                  </FormDialog>
                  <ActionForm action={setBatchArchived} hidden={{ batch: b.id, partner: partner.id, archived: b.archived ? "0" : "1" }}
                    label={b.archived ? "Restore batch" : "Archive batch"}
                    confirm={b.archived ? undefined : `Archive ${b.name}? It has ${(b.enrolment as { count: number }[] | null)?.[0]?.count ?? 0} active student(s) and ${teachersOf.get(b.id)?.length ?? 0} teacher(s). Students must be marked completed or dropped first. Records are kept and you can restore it.`} />
                </div>
              )}
            </div>
          );
        })} /> : <p className="notice info" style={{ margin: 0 }}>No batches yet.</p>}
      </FoldCard>
    </>
  );
}

type Contact = Address & {
  id: string; name: string; role_title: string | null; phone: string | null; email: string | null; is_primary: boolean;
  notes: string | null; updated_at: string; profile_id: string | null; access: "admin" | "viewer" | null; signed_in: boolean | null;
};

function AccessCell({ c }: { c: Contact }) {
  if (!c.access) return <span className="muted">No access</span>;
  return (
    <>
      {c.access === "admin" ? "Admin" : "Viewer"}
      <div>{c.signed_in ? <span className="chip ok">Signed in</span> : <span className="chip warn">Not signed in yet</span>}</div>
    </>
  );
}

function ContactFields({ v, access, self }: { v?: Contact; access?: boolean; self?: boolean }) {
  return (
    <>
      <label className="small">Name <input name="name" required maxLength={120} defaultValue={v?.name ?? ""} /></label>
      <label className="small">Role (optional) <input name="role_title" maxLength={80} placeholder="e.g. Programme coordinator" defaultValue={v?.role_title ?? ""} /></label>
      <label className="small">Mobile <input name="phone" type="tel" inputMode="tel" placeholder="98765 43210" defaultValue={showPhone(v?.phone)} /></label>
      <label className="small">Email <input name="email" type="email" maxLength={254} defaultValue={v?.email ?? ""} /></label>
      <p className="small muted" style={{ margin: 0 }}>Give a mobile number, an email, or both.</p>
      <label className="small"><input type="checkbox" name="primary" defaultChecked={v?.is_primary ?? false} /> Primary contact</label>
      {access && (self ? (
        <p className="small muted" style={{ margin: 0 }}>Portal access: {v?.access === "viewer" ? "Viewer" : "Admin"} (you can&apos;t change your own).</p>
      ) : (
        <label className="small">Portal access <select name="access" defaultValue={v?.access ?? "none"}>
          <option value="none">No access</option>
          <option value="admin">Admin: can change everything for this partner</option>
          <option value="viewer">Viewer: can only look</option>
        </select>
          <span className="small muted"> Needs an email: the Google account they&apos;ll sign in with.</span></label>
      ))}
      <label className="small">Notes (optional) <textarea name="notes" rows={2} maxLength={1000} defaultValue={v?.notes ?? ""} /></label>
      <AddressFields v={v} />
    </>
  );
}

function PersonFields({ v, showNotes, noQualification, notesLabel }: {
  v?: { full_name: string; email: string; phone?: string | null; qualification?: string | null; notes?: string | null } & Partial<Address>;
  showNotes: boolean; noQualification?: boolean; notesLabel?: string;
}) {
  return (
    <>
      <label className="small">Name <input name="name" required maxLength={120} defaultValue={v?.full_name ?? ""} /></label>
      <label className="small">Email (the one they&apos;ll sign in with) <input name="email" type="email" required maxLength={254} defaultValue={v?.email ?? ""} /></label>
      <label className="small">Mobile (optional) <input name="phone" type="tel" inputMode="tel" placeholder="98765 43210" defaultValue={showPhone(v?.phone)} /></label>
      {!noQualification && <label className="small">Qualification (optional) <input name="qualification" maxLength={200} placeholder="e.g. MCA, 3 years teaching Excel" defaultValue={v?.qualification ?? ""} /></label>}
      {showNotes && <label className="small">{notesLabel ?? "Notes, seen by TQC and the teacher's own organisation (optional)"} <textarea name="notes" rows={2} maxLength={1000} defaultValue={v?.notes ?? ""} /></label>}
      <AddressFields v={v} />
    </>
  );
}

export function BatchFields({ programmes, v, partners }: {
  programmes: { id: string; code: string; title: string }[];
  partners?: { id: string; name: string }[];
  v?: { name: string; programme_ids: string[]; starts_on: string; planned_ends_on: string; plan_cadence: string; classroom: string; slots: { weekday: number; start_time: string; end_time: string; online?: boolean }[];
    location?: string | null; location_maps_link?: string | null; online_url?: string | null };
}) {
  return (
    <>
      <label className="small">Name <input name="name" required maxLength={120} defaultValue={v?.name ?? ""} placeholder="e.g. Panaah DA – Jan 2027" /></label>
      {partners && (
        <SearchPicker name="partner" label="Partner" required placeholder="Type part of the partner's name"
          options={partners.map((p) => ({ id: p.id, label: p.name }))} />
      )}
      <ProgrammePicker programmes={programmes} selected={v?.programme_ids ?? []} />
      {!v && <PlanTemplate />}
      <div className="grid cols-2" style={{ gap: 8 }}>
        <label className="small">Starts <input type="date" name="starts_on" required defaultValue={v?.starts_on ?? ""} /></label>
        <label className="small">Ends (planned) <input type="date" name="ends_on" required defaultValue={v?.planned_ends_on ?? ""} /></label>
      </div>
      <p className="small muted" style={{ margin: 0 }}>Holidays and exam breaks move the end date automatically.</p>
      <label className="small">Plan <select name="cadence" defaultValue={v?.plan_cadence ?? "weekly"}>
        <option value="weekly">Weekly (short programmes, e.g. 3 months)</option>
        <option value="monthly">Monthly (long programmes, e.g. college)</option>
      </select></label>
      <label className="small">Google Classroom link (optional) <input name="classroom_url" type="url" maxLength={300} placeholder="https://classroom.google.com/c/…" defaultValue={v?.classroom ?? ""} /></label>
      <label className="small">Online class link (optional) <input name="online_url" type="url" maxLength={300} placeholder="https://meet.google.com/abc-defg-hij" defaultValue={v?.online_url ?? ""} /></label>
      <label className="small">Class location (optional) <input name="location" maxLength={300} placeholder="e.g. Room 4, Panaah Centre, Kothrud, Pune" defaultValue={v?.location ?? ""} /></label>
      <label className="small">Google Maps link for the class (optional) <input name="location_maps_link" inputMode="url" maxLength={500} placeholder="https://maps.app.goo.gl/…" defaultValue={v?.location_maps_link ?? ""} /></label>
      <SlotRows initial={v?.slots} />
    </>
  );
}

/**
 * Tick one or more programmes (0041). Ticked ones come first, in the batch's order,
 * so saving keeps that order; the first ticked is the main programme.
 */
function ProgrammePicker({ programmes, selected }: { programmes: { id: string; code: string; title: string }[]; selected: string[] }) {
  const rank = (id: string) => { const i = selected.indexOf(id); return i < 0 ? selected.length + 1 : i; };
  const list = [...programmes].sort((a, b) => rank(a.id) - rank(b.id));
  return (
    <fieldset className="stack" style={{ gap: 4, border: "1px solid var(--line)", borderRadius: 8, padding: "8px 12px", margin: 0 }}>
      <legend className="small">Programmes (tick one or more)</legend>
      {/* A fixed-height box that scrolls, however many programmes there are. */}
      <div className="stack" style={{ gap: 4, maxHeight: 200, overflowY: "auto", paddingRight: 4 }}>
      {list.map((p) => (
        <label key={p.id} className="small" style={{ display: "flex", gap: 8, alignItems: "center", fontWeight: 400 }}>
          <input type="checkbox" name="programmes" value={p.id} defaultChecked={selected.includes(p.id)} style={{ width: "auto" }} />
          {p.code}: {p.title}
        </label>
      ))}
      </div>
      <p className="small muted" style={{ margin: 0 }}>Modules run in this order. The first ticked is the main programme.</p>
    </fieldset>
  );
}
