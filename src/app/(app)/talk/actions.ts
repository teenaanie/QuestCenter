"use server";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { looksDistressed } from "@/lib/tutor";
import { parseQuestions, cleanAnswers, type Question } from "@/lib/feedback";

export type Result = { ok: boolean; message?: string; helpline?: boolean };
const Id = z.uuid();

const NewRequest = z.object({
  topic: z.enum(["course", "placement", "other", "concern", "teacher_feedback"], "Pick what it's about."),
  mode: z.enum(["written", "call"]),
  subject: z.string().trim().min(3, "Add a short subject.").max(140),
  body: z.string().trim().min(5, "Tell us a little more.").max(4000),
  aboutTeacher: z.union([Id, z.literal("")]).optional(),
  preferredTime: z.string().trim().max(120, "Keep the preferred time short.").optional(),
});

/** A student opens a Talk to Us request. */
export async function openRequest(_: Result | null, form: FormData): Promise<Result> {
  const me = await requireRole("student");
  const p = NewRequest.safeParse({
    topic: form.get("topic"), mode: form.get("mode") ?? "written", subject: form.get("subject"),
    body: form.get("body"), aboutTeacher: form.get("aboutTeacher") ?? "",
    preferredTime: String(form.get("preferredTime") ?? ""),
  });
  if (!p.success) return { ok: false, message: p.error.issues[0]?.message };
  const preferred = p.data.mode === "call" ? (p.data.preferredTime ?? "") : "";
  if (p.data.mode === "call" && preferred.length < 2) return { ok: false, message: "Tell us a good time to call, e.g. weekday evenings after 6." };
  const flagged = looksDistressed(`${p.data.subject} ${p.data.body}`);

  const supabase = await createClient();
  const { data, error } = await supabase.from("support_request").insert({
    student_id: me.profileId, topic: p.data.topic, mode: p.data.mode, subject: p.data.subject, flagged,
    preferred_time: preferred || null,
    about_teacher_id: (p.data.topic === "concern" || p.data.topic === "teacher_feedback") && p.data.aboutTeacher ? p.data.aboutTeacher : null,
  }).select("id").single();
  if (error || !data) {
    console.error("open request failed", { code: error?.code });
    return { ok: false, message: "Couldn't send. Please try again.", helpline: flagged };
  }
  const msg = await supabase.from("support_message").insert({ request_id: data.id, author_id: me.profileId, body: p.data.body });
  if (msg.error) console.error("first message failed", { code: msg.error.code });
  revalidatePath("/student/talk");
  if (flagged) return { ok: true, helpline: true, message: "Sent. Someone from TQC will contact you soon." };
  redirect(`/student/talk/${data.id}?sent=1`);
}

/** Anyone who can see a request (the student, ops, the assignee) adds a message. */
export async function reply(_: Result | null, form: FormData): Promise<Result> {
  const me = await requireRole();
  const p = z.object({ requestId: Id, body: z.string().trim().min(1, "Write a message first.").max(4000) })
    .safeParse({ requestId: form.get("requestId"), body: form.get("body") });
  if (!p.success) return { ok: false, message: p.error.issues[0]?.message };
  const supabase = await createClient();
  const { error } = await supabase.from("support_message").insert({ request_id: p.data.requestId, author_id: me.profileId, body: p.data.body });
  if (error) return { ok: false, message: error.code === "42501" ? "This conversation is closed." : "Couldn't send. Please try again." };
  revalidatePath("/", "layout");
  return { ok: true, message: "Sent.", helpline: me.role === "student" && looksDistressed(p.data.body) };
}

/** A student reopens their own closed request; whoever handles it is told (migration 0019). */
export async function reopenRequest(_: Result | null, form: FormData): Promise<Result> {
  await requireRole("student");
  const id = Id.safeParse(form.get("requestId"));
  if (!id.success) return { ok: false, message: "Unknown conversation." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("support_reopen", { p_request: id.data });
  if (error) return { ok: false, message: error.code === "P0001" ? error.message : "Couldn't reopen it. Please try again." };
  revalidatePath("/", "layout");
  return { ok: true, message: "Reopened. Write your message below and the TQC team will see it." };
}

/** Staff change status, or ops assigns. All checks are in the database function. */
export async function updateRequest(_: Result | null, form: FormData): Promise<Result> {
  await requireRole("ops", "super_admin", "teacher", "placement");
  const p = z.object({
    requestId: Id,
    status: z.enum(["seen", "replied", "closed", "sent"]).optional(),
    assign: z.union([Id, z.literal("")]).optional(),
  }).safeParse({ requestId: form.get("requestId"), status: form.get("status") || undefined, assign: form.get("assign") ?? undefined });
  if (!p.success) return { ok: false, message: "Reload the page and try again." };
  const unassign = p.data.assign === "";
  const supabase = await createClient();
  const { error } = await supabase.rpc("support_update", {
    p_request: p.data.requestId,
    p_status: p.data.status ?? null,
    p_assign: p.data.assign ? p.data.assign : null,
    p_unassign: unassign && form.has("assign"),
  });
  if (error) {
    console.error("support_update failed", { code: error.code });
    return { ok: false, message: error.code === "22023" ? "That person can't handle this request." : "Couldn't update." };
  }
  revalidatePath("/", "layout");
  return { ok: true, message: "Updated." };
}

/** A student answers a feedback form. */
export async function answerFeedback(_: Result | null, form: FormData): Promise<Result> {
  const me = await requireRole("student");
  const formId = Id.safeParse(form.get("formId"));
  if (!formId.success) return { ok: false, message: "Reload the page and try again." };
  const supabase = await createClient();
  const { data: f } = await supabase.from("feedback_form").select("questions").eq("id", formId.data).single();
  if (!f) return { ok: false, message: "This form isn't open any more." };
  const answers = cleanAnswers(f.questions as Question[], (id) => String(form.get(id) ?? ""));
  if (Object.keys(answers).length === 0) return { ok: false, message: "Answer at least one question." };
  const { error } = await supabase.from("feedback_response").insert({ form_id: formId.data, student_id: me.profileId, answers });
  if (error) return { ok: false, message: error.code === "23505" ? "You've already answered this one. Thank you!" : "Couldn't send. Please try again." };
  revalidatePath("/student/talk");
  return { ok: true, message: "Thank you. Your teacher sees only the combined answers, never your name." };
}

/** A teacher or ops creates a feedback form for a batch. */
export async function createFeedbackForm(_: Result | null, form: FormData): Promise<Result> {
  const me = await requireRole("teacher", "ops", "super_admin");
  const batchId = Id.safeParse(form.get("batchId"));
  const title = z.string().trim().min(3, "Give the form a title.").max(140).safeParse(form.get("title"));
  if (!batchId.success || !title.success) return { ok: false, message: title.error?.issues[0]?.message ?? "Reload and try again." };
  const qs = parseQuestions(String(form.get("questions") ?? ""));
  if (!qs.ok) return { ok: false, message: qs.message };
  const closes = String(form.get("closes_on") ?? "");
  const supabase = await createClient();
  const { error } = await supabase.from("feedback_form").insert({
    batch_id: batchId.data, title: title.data, created_by: me.profileId,
    questions: qs.questions,
    closes_on: /^\d{4}-\d{2}-\d{2}$/.test(closes) ? closes : null,
  });
  if (error) {
    console.error("feedback form failed", { code: error.code });
    return { ok: false, message: "Couldn't create the form." };
  }
  revalidatePath(`/batch/${batchId.data}/feedback`);
  return { ok: true, message: "Form opened. Students in this batch got an alert and see it under Talk to Us." };
}

export async function markAllRead(): Promise<Result> {
  const me = await requireRole();
  const supabase = await createClient();
  await supabase.from("notification").update({ read_at: new Date().toISOString() }).eq("profile_id", me.profileId).is("read_at", null);
  revalidatePath("/", "layout");
  return { ok: true };
}
