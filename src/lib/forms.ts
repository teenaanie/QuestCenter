import { z } from "zod";
import { normalisePhone, PHONE_MESSAGE } from "./phone";

export type Result = { ok: boolean; message?: string };

/** Turn a database error into words for the person, without leaking internals. */
export function say(error: { code?: string; message: string } | null, fallback: string): Result {
  if (!error) return { ok: true };
  if (error.code === "P0001") return { ok: false, message: error.message };
  if (error.code === "42501") return { ok: false, message: "You don't have permission to do that." };
  if (error.code === "23505") return { ok: false, message: "That already exists." };
  if (error.code === "23514") return { ok: false, message: "One of the values isn't allowed. Check the PIN code and phone number." };
  return { ok: false, message: fallback };
}

export const ROLES = ["student", "teacher", "ops", "placement", "partner", "super_admin"] as const;
export const email = z.email("Enter a valid email address.").max(254).transform((v) => v.trim().toLowerCase());
export const optionalEmail = z.string().trim().max(254).transform((v) => v.toLowerCase())
  .refine((v) => v === "" || z.email().safeParse(v).success, "Enter a valid email address.")
  .transform((v) => v || null);
export const name = z.string().trim().min(1, "Enter a name.").max(120);
export const optionalUuid = z.uuid().optional().or(z.literal("").transform(() => undefined));
/** Optional free text: empty becomes null. */
export const optText = (max: number) => z.string().trim().max(max, `Keep it under ${max} characters.`).optional()
  .transform((v) => (v ? v : null));
export const phone = z.string().optional().transform((v, ctx) => {
  try { return normalisePhone(v); } catch { ctx.addIssue({ code: "custom", message: PHONE_MESSAGE }); return z.NEVER; }
});
export const pin = z.string().trim().optional().transform((v) => v || null)
  .refine((v) => v === null || /^[1-9]\d{5}$/.test(v), "A PIN code is 6 digits.");
export const address = { address_line: optText(200), city: optText(80), state: optText(80), pin };
/** A checkbox: present means on. */
export const checkbox = z.enum(["on"]).optional().transform((v) => v === "on");
/** The updated_at the form was opened with, for the "someone else changed this" check. */
export const seenAt = z.string().optional().transform((v) => v || null);

/** Before saving: refuse if someone else saved this record after the form was opened. */
export async function stillUnchanged(
  supabase: { rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ error: { code?: string; message: string } | null }> },
  kind: "contact" | "programme" | "student" | "template", id: string | null | undefined, seen: string | null | undefined,
): Promise<Result> {
  if (!id || !seen) return { ok: true };
  const { error } = await supabase.rpc("assert_unchanged", { p_kind: kind, p_id: id, p_seen: seen });
  return say(error, "Couldn't check whether someone else changed this. Reload and try again.");
}

export function first(err: z.ZodError): Result {
  return { ok: false, message: err.issues[0]?.message ?? "Check the form." };
}
