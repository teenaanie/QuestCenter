"use server";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";

const Register = z.object({
  batchId: z.uuid(),
  date: z.iso.date(),
  topic: z.string().trim().max(160).optional(),
  online: z.boolean().optional(),
  marks: z.array(z.object({ student: z.uuid(), status: z.enum(["present", "late", "absent", "excused"]) })).max(300),
});

export type SaveResult = { ok: true; saved: number } | { ok: false; message: string; retry: boolean };

/**
 * Save one class's register. Called straight from the register screen, which
 * keeps the register on the phone until this succeeds (works on patchy data).
 */
export async function saveRegister(input: z.input<typeof Register>): Promise<SaveResult> {
  await requireRole("teacher", "ops", "super_admin", "partner");
  const p = Register.safeParse(input);
  if (!p.success) return { ok: false, message: "That register wasn't valid. Reload the page and try again.", retry: false };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("save_attendance", {
    p_batch: p.data.batchId, p_date: p.data.date, p_topic: p.data.topic ?? "", p_marks: p.data.marks, p_online: p.data.online ?? false,
  });
  if (error) {
    if (error.code === "P0001") return { ok: false, message: error.message, retry: false };
    if (error.code === "42501") return { ok: false, message: "You can only take the register for your own batches.", retry: false };
    console.error("saveRegister failed", { code: error.code });
    return { ok: false, message: "Couldn't save just now.", retry: true };
  }
  revalidatePath(`/batch/${p.data.batchId}/attendance`);
  return { ok: true, saved: (data as number) ?? 0 };
}
