import { redirect } from "next/navigation";

// Admin is now split by journey: partners (with their contacts, teachers and
// batches), batches, staff and settings.
export default function AdminPage() {
  redirect("/admin/partners");
}
