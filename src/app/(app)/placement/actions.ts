"use server";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";

const Input = z.object({
  enrolmentId: z.uuid(),
  ready: z.enum(["true", "false"]),
});

export type ToggleResult = { ok: true } | { ok: false; message: string };

/** Mark a student ready (or not) for placement. The database checks the role again and records it in the audit log. */
export async function setPlacementReady(_prev: ToggleResult | null, form: FormData): Promise<ToggleResult> {
  await requireRole("placement", "ops", "super_admin");
  const parsed = Input.safeParse({ enrolmentId: form.get("enrolmentId"), ready: form.get("ready") });
  if (!parsed.success) return { ok: false, message: "That request wasn't valid. Reload the page and try again." };

  const supabase = await createClient();
  const { error } = await supabase.rpc("set_placement_ready", {
    p_enrolment: parsed.data.enrolmentId,
    p_ready: parsed.data.ready === "true",
  });
  if (error) {
    console.error("setPlacementReady failed", { code: error.code });
    return { ok: false, message: "Couldn't save that change. Please try again." };
  }
  revalidatePath("/placement");
  return { ok: true };
}
