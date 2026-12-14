/**
 * WhatsApp class reminders, sent by hand (PRD D55): QuestConnect writes the
 * message and opens WhatsApp with it; the teacher checks it and presses send.
 * Nothing is sent automatically. Pure functions, so they're unit-tested.
 */

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "Mon, 15 Dec" from "2026-12-15". */
export function shortDay(iso: string) {
  const d = new Date(iso + "T00:00:00Z");
  return `${DAYS[(d.getUTCDay() + 6) % 7]}, ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}

export type Reminder = {
  firstName?: string | null;     // none: the message greets the whole group
  batchName: string;
  next?: { date: string; start: string; end: string; online?: boolean } | null;
  onlineUrl?: string | null;
  classroomUrl?: string | null;
  sender: string;
};

export function reminderText(r: Reminder) {
  const lines = [`Hi ${r.firstName?.trim() || "everyone"},`];
  if (r.next) {
    const where = r.next.online ? " (online)" : "";
    lines.push(`Reminder: your ${r.batchName} class is on ${shortDay(r.next.date)}, ${r.next.start.slice(0, 5)}–${r.next.end.slice(0, 5)}${where}.`);
  } else {
    lines.push(`Reminder about your ${r.batchName} class.`);
  }
  if (r.onlineUrl) lines.push(`Join the online class: ${r.onlineUrl}`);
  if (r.classroomUrl) lines.push(`Google Classroom: ${r.classroomUrl}`);
  lines.push("See you there!", `– ${r.sender}, The Quest Center`);
  return lines.join("\n");
}

/** A wa.me link with the message. With a phone it opens that chat; without one, WhatsApp asks whom to send it to. */
export function waLink(phone: string | null | undefined, text: string) {
  const digits = (phone ?? "").replace(/\D/g, "");
  const to = digits.length === 10 ? `91${digits}` : digits;
  return `https://wa.me/${to}?text=${encodeURIComponent(text)}`;
}
