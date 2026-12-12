import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export type Role = "student" | "teacher" | "ops" | "placement" | "partner" | "super_admin";

export type Me = {
  profileId: string;
  name: string;
  email: string;
  role: Role;
  partnerId: string | null;
};

/** Where each role lands after sign-in. */
export const HOME: Record<Role, string> = {
  student: "/student",
  teacher: "/teacher",
  ops: "/ops",
  super_admin: "/ops",
  placement: "/placement/dashboard",
  partner: "/partner",
};

/**
 * The signed-in person and their profile, once per request.
 * Returns null if signed out; "uninvited" if signed in with no profile.
 */
export const getMe = cache(async (): Promise<Me | null | "uninvited"> => {
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims?.sub;
  if (!userId) return null;

  // RLS lets a person read their own profile, so this needs no special access.
  const { data: profile } = await supabase
    .from("profile")
    .select("id, full_name, email, role, partner_id, active")
    .eq("auth_user_id", userId)
    .maybeSingle();

  if (!profile || !profile.active) return "uninvited";
  return {
    profileId: profile.id,
    name: profile.full_name,
    email: profile.email,
    role: profile.role as Role,
    partnerId: profile.partner_id,
  };
});

/**
 * Use at the top of every signed-in page. Sends people elsewhere if they are
 * signed out, not invited, or not one of the allowed roles. The database's
 * access rules still apply on top of this.
 */
export async function requireRole(...allowed: Role[]): Promise<Me> {
  const me = await getMe();
  if (me === null) redirect("/login");
  if (me === "uninvited") redirect("/not-invited");
  if (allowed.length && !allowed.includes(me.role)) redirect(HOME[me.role]);
  return me;
}
