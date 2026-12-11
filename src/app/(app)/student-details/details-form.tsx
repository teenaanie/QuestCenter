import { ActionForm } from "../action-form";
import { saveStudentDetails } from "./actions";

export type StudentDetail = {
  phone: string | null; date_of_birth: string | null; guardian_name: string | null; guardian_phone: string | null;
  address_line: string | null; city: string | null; state: string | null; pin: string | null;
  degree: string | null; stream: string | null; year_of_study: string | null; college: string | null;
  prior_skills: string | null; english_level: string | null; goals: string | null;
  device: string | null; connectivity: string | null; parent_consent_on: string | null; updated_at?: string | null;
};

export const DETAIL_COLUMNS =
  "phone, date_of_birth, guardian_name, guardian_phone, address_line, city, state, pin, degree, stream, year_of_study, college, prior_skills, english_level, goals, device, connectivity, parent_consent_on, updated_at";

const LEVELS: [string, string][] = [
  ["A1", "A1: I know a few words"], ["A2", "A2: simple sentences"], ["B1", "B1: I can talk about everyday things"],
  ["B2", "B2: I'm comfortable in most conversations"], ["C1", "C1: fluent"],
];
const DEVICES: [string, string][] = [
  ["own_smartphone", "My own smartphone"], ["shared_phone", "A shared phone"], ["laptop", "A laptop"], ["computer_lab", "A college computer lab"],
];
const LINKS: [string, string][] = [["wifi", "Wi-Fi"], ["mobile_data", "Mobile data"], ["patchy", "Patchy: it often drops"]];

/** Age in whole years on today's date, or null without a date of birth. */
export function ageOn(dob: string | null, today: string): number | null {
  if (!dob) return null;
  const [y, m, d] = dob.split("-").map(Number);
  const [ty, tm, td] = today.split("-").map(Number);
  return ty - y - (tm < m || (tm === m && td < d) ? 1 : 0);
}

const phoneValue = (v: string | null) => (v ? v.replace(/^\+91/, "") : "");

/** The details form, shared by the student's own page and the staff page. */
export function DetailsForm({ studentId, d, self }: { studentId: string; d: StudentDetail | null; self: boolean }) {
  const you = self ? "your" : "their";
  const v = (k: keyof StudentDetail) => d?.[k] ?? "";
  const pick = (name: keyof StudentDetail, label: string, options: [string, string][]) => (
    <label>{label}
      <select name={name} defaultValue={v(name)}>
        <option value="">Not given</option>
        {options.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
      </select>
    </label>
  );
  return (
    <ActionForm action={saveStudentDetails} hidden={{ student: studentId, seen_at: d?.updated_at ?? "" }} label="Save details" pendingLabel="Saving…" variant="primary">
      <fieldset className="stack" style={{ border: 0, padding: 0, margin: 0 }}>
        <legend><h2 style={{ margin: 0 }}>Studies and goals</h2></legend>
        <label>Degree <input name="degree" maxLength={80} defaultValue={v("degree")} placeholder="e.g. BCom, BSc, BA" /></label>
        <label>Stream or subject <input name="stream" maxLength={80} defaultValue={v("stream")} placeholder="e.g. Accounts, Computer Science" /></label>
        <label>Year <input name="year_of_study" maxLength={40} defaultValue={v("year_of_study")} placeholder="e.g. Final year, Graduated 2025" /></label>
        <label>College <input name="college" maxLength={120} defaultValue={v("college")} /></label>
        <label>Skills {self ? "you" : "they"} already have <textarea name="prior_skills" rows={2} maxLength={500} defaultValue={v("prior_skills")} placeholder="e.g. Excel basics, typing" /></label>
        {pick("english_level", `How ${self ? "you rate your" : "they rate their"} English`, LEVELS)}
        <label>Goals <textarea name="goals" rows={2} maxLength={500} defaultValue={v("goals")} placeholder="e.g. A data analyst job in Pune" /></label>
      </fieldset>
      <fieldset className="stack" style={{ border: 0, padding: 0, margin: 0 }}>
        <legend><h2 style={{ margin: 0 }}>How {self ? "you" : "they"} study</h2></legend>
        {pick("device", "Device used for classes", DEVICES)}
        {pick("connectivity", "Internet", LINKS)}
      </fieldset>
      <fieldset className="stack" style={{ border: 0, padding: 0, margin: 0 }}>
        <legend><h2 style={{ margin: 0 }}>Contact</h2></legend>
        <label>Mobile number <input name="phone" inputMode="tel" maxLength={16} defaultValue={phoneValue(d?.phone ?? null)} placeholder="10-digit mobile" /></label>
        <label>Date of birth <input name="date_of_birth" type="date" defaultValue={v("date_of_birth")} /></label>
        <label>Parent or guardian name <input name="guardian_name" maxLength={120} defaultValue={v("guardian_name")} /></label>
        <label>Parent or guardian mobile <input name="guardian_phone" inputMode="tel" maxLength={16} defaultValue={phoneValue(d?.guardian_phone ?? null)} /></label>
        <label>Address <input name="address_line" maxLength={200} defaultValue={v("address_line")} /></label>
        <div style={{ display: "grid", gap: 8, gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))" }}>
          <label>City <input name="city" maxLength={80} defaultValue={v("city")} /></label>
          <label>State <input name="state" maxLength={80} defaultValue={v("state")} /></label>
          <label>PIN <input name="pin" inputMode="numeric" maxLength={6} defaultValue={v("pin")} /></label>
        </div>
      </fieldset>
      <p className="small muted" style={{ margin: 0 }}>
        Everything here is optional. Only {you} teachers, {you} organisation and TQC see it; the placement team sees the mobile number only.
      </p>
    </ActionForm>
  );
}
