import { redirect } from "next/navigation";
import { requireRole } from "@/lib/session";

export const instant = false;

/** "Talk to Us" link used by the error pages, which don't know who is signed in. */
export default async function HelpPage() {
  const me = await requireRole();
  if (me.role === "student") redirect("/student/talk");
  if (me.role === "partner") redirect("/");
  redirect("/talk");
}
