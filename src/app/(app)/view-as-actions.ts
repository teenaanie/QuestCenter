"use server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { VIEW_AS_COOKIE } from "@/lib/view-as";

/** Founders only: open the student pages as this student sees them (read-only, logged). */
export async function startViewAs(form: FormData) {
  await requireRole("super_admin");
  const id = String(form.get("student") ?? "");
  if (!/^[0-9a-f-]{36}$/.test(id)) redirect("/students");
  const supabase = await createClient();
  const { error } = await supabase.rpc("log_view_as", { p_student: id, p_start: true });
  if (error) redirect(`/students/${id}/details`);
  (await cookies()).set(VIEW_AS_COOKIE, id, { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 60 * 60 });
  redirect("/student");
}

export async function stopViewAs() {
  await requireRole("super_admin");
  const jar = await cookies();
  const id = jar.get(VIEW_AS_COOKIE)?.value;
  jar.delete(VIEW_AS_COOKIE);
  if (id && /^[0-9a-f-]{36}$/.test(id)) {
    const supabase = await createClient();
    await supabase.rpc("log_view_as", { p_student: id, p_start: false });
    redirect(`/students/${id}/details`);
  }
  redirect("/students");
}
