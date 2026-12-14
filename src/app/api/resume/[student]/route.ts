import { NextResponse, type NextRequest } from "next/server";
import { getMe } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { RESUME_BUCKET } from "@/lib/resume";

/**
 * Opens a student's resume. The database's rules decide who may see it (the
 * student, their teachers and partner, placement, ops and founders); if they
 * may, this hands out a link that works for one minute.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ student: string }> }) {
  const { student } = await params;
  const me = await getMe();
  if (!me || me === "uninvited") return NextResponse.redirect(new URL("/login", request.nextUrl.origin), { status: 303 });
  if (!/^[0-9a-f-]{36}$/.test(student)) return new NextResponse("Not found", { status: 404 });
  const supabase = await createClient();
  const { data } = await supabase.from("student_resume").select("path, file_name").eq("profile_id", student).maybeSingle();
  if (!data) return new NextResponse("This resume doesn't exist, or isn't yours to see.", { status: 404 });
  const download = request.nextUrl.searchParams.get("download") === "1";
  const { data: signed, error } = await createAdminClient().storage.from(RESUME_BUCKET)
    .createSignedUrl(data.path, 60, download ? { download: data.file_name } : undefined);
  if (error || !signed) return new NextResponse("Couldn't open the resume. Please try again.", { status: 502 });
  return NextResponse.redirect(signed.signedUrl, { status: 303, headers: { "Cache-Control": "no-store" } });
}
