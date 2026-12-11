/** What each "Upload list" accepts: the template's columns, an example row and a line of help. */
export type UploadKind = "partner" | "contact" | "teacher" | "partner_person" | "staff" | "batch" | "student";

export const UPLOADS: Record<UploadKind, { noun: string; columns: readonly string[]; example: readonly string[]; help: string }> = {
  partner: {
    noun: "partners",
    columns: ["name", "type", "city", "contact_name", "contact_phone", "contact_email"],
    example: ["Sample Trust", "non-profit", "Pune", "Asha Patil", "98765 43210", "asha@example.org"],
    help: "type is non-profit or college. The contact is optional and becomes the primary contact.",
  },
  contact: {
    noun: "contacts",
    columns: ["name", "role", "phone", "email"],
    example: ["Asha Patil", "Programme lead", "98765 43210", "asha@example.org"],
    help: "Give a phone or an email for each contact. The first contact of a partner becomes the primary one.",
  },
  teacher: {
    noun: "teachers",
    columns: ["name", "email", "phone", "qualification", "city", "notes"],
    example: ["Ravi Kumar", "ravi@example.org", "98765 43210", "MCA", "Nagpur", ""],
    help: "email is the Google account they will sign in with. The rest is optional.",
  },
  partner_person: {
    noun: "people who sign in",
    columns: ["name", "email", "phone", "access"],
    example: ["Meera Joshi", "meera@example.org", "", "viewer"],
    help: "access is admin (can change things) or viewer (can only look).",
  },
  staff: {
    noun: "TQC staff",
    columns: ["name", "email", "phone", "role"],
    example: ["Nidhi Rao", "nidhi@example.org", "", "placement"],
    help: "role is placement, ops or founder. Only a founder can add ops or founders.",
  },
  batch: {
    noun: "batches",
    columns: ["partner", "programme", "name", "starts_on", "ends_on", "plan", "classroom_link"],
    example: ["Panaah", "TQDA-01", "Panaah DA 2027-28", "2027-07-05", "2027-10-30", "weekly", ""],
    help: "partner is the partner's name and programme its code (e.g. TQDA-01). Dates as 2027-07-05 or 05/07/2027. plan is weekly or monthly. Class times are set on each batch afterwards.",
  },
  student: {
    noun: "students",
    columns: ["name", "email", "degree", "year", "english_level"],
    example: ["Asha Patil", "asha@example.org", "B.Com", "2nd year", "A2"],
    help: "email is the Google account they will sign in with. English level is A1 to C1. The rest is optional.",
  },
};

export const MAX_UPLOAD_ROWS = 200;

/** 2027-07-05, 05/07/2027 or 05-07-2027 (day first, as written in India) to 2027-07-05. */
export function isoDate(v: string): string {
  const s = v.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (!m) return s;
  return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
}
