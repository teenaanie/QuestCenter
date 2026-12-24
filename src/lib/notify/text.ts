/**
 * Words for reminders and emails (PRD D57). Pure functions, so they're unit-tested.
 */

/** Alerts that are also emailed. Everything else stays in the bell and on the phone. */
export const EMAIL_KINDS = new Set(["class_reminder", "due_soon", "overdue", "assignment_nudge", "announcement", "support_urgent"]);

/** Test accounts and sample people use made-up addresses that can't receive email. */
export function canEmail(address: string | null | undefined) {
  if (!address) return false;
  const a = address.trim().toLowerCase();
  return /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/.test(a) && !/(\.example|@example\.(org|com|net))$/.test(a);
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** A short, plain email for one alert: subject, HTML and text. */
export function alertEmail(n: { title: string; body: string | null; link: string | null }, site: string) {
  const url = n.link ? new URL(n.link, site).toString() : site;
  const text = [n.title, n.body ?? "", `Open QuestConnect: ${url}`, "", "You get this because reminders are on in QuestConnect. To stop emails, open Notifications and switch email off."]
    .filter((l, i) => l || i > 1).join("\n\n");
  const html = `<!doctype html><html><body style="margin:0;background:#F6FAF9;font-family:Arial,Helvetica,sans-serif;color:#1d2b2d">
<div style="max-width:520px;margin:0 auto;padding:24px">
<p style="margin:0 0 16px;font-weight:bold;color:#00424B">QuestConnect · The Quest Center</p>
<div style="background:#fff;border-radius:12px;padding:20px;border:1px solid #dbe6e4">
<h1 style="font-size:18px;margin:0 0 8px;color:#00424B">${esc(n.title)}</h1>
${n.body ? `<p style="margin:0 0 16px;line-height:1.5">${esc(n.body)}</p>` : ""}
<a href="${esc(url)}" style="display:inline-block;background:#00424B;color:#fff;text-decoration:none;padding:10px 16px;border-radius:8px">Open QuestConnect</a>
</div>
<p style="font-size:12px;color:#5b6b6d;margin:16px 0 0">You get this because reminders are on in QuestConnect. To stop emails, open Notifications and switch email off.</p>
</div></body></html>`;
  return { subject: n.title, html, text };
}

/** WhatsApp message a teacher can send about one assignment. */
export function assignmentWhatsApp(a: { title: string; dueAt: string | null; batchName: string; sender: string }) {
  const due = a.dueAt
    ? new Date(a.dueAt).toLocaleString("en-IN", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" })
    : null;
  const late = a.dueAt != null && Date.parse(a.dueAt) < Date.now();
  return [
    "Hi everyone,",
    late ? `Reminder: "${a.title}" was due ${due}. Please hand it in on Google Classroom as soon as you can.`
      : due ? `Reminder: "${a.title}" is due ${due}. Please hand it in on Google Classroom.`
      : `Reminder: please hand in "${a.title}" on Google Classroom.`,
    "If you're stuck, ask me or use Talk to Us in QuestConnect.",
    `– ${a.sender}, ${a.batchName}, The Quest Center`,
  ].join("\n");
}

/** WhatsApp message a teacher, partner or founder can send to one student about their assignments. */
export function studentAssignmentsWhatsApp(a: { firstName: string; batchName: string; sender: string; pending: { title: string; dueAt: string | null }[] }) {
  const day = (d: string) => new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
  const lines = [`Hi ${a.firstName.trim() || "there"},`];
  if (a.pending.length === 0) {
    lines.push(`You're all caught up on your ${a.batchName} assignments. Well done, keep it going!`);
  } else {
    lines.push(`A friendly check-in from ${a.batchName}. These assignments still need to be handed in on Google Classroom:`);
    for (const p of a.pending.slice(0, 8)) lines.push(`• ${p.title}${p.dueAt ? ` (due ${day(p.dueAt)})` : ""}`);
    if (a.pending.length > 8) lines.push(`…and ${a.pending.length - 8} more.`);
    lines.push("If you're stuck, tell me and we'll sort it out together.");
  }
  lines.push(`– ${a.sender}, The Quest Center`);
  return lines.join("\n");
}
