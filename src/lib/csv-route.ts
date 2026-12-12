import { NextResponse } from "next/server";
import { getMe, type Role } from "@/lib/session";
import { csvBody, csvFilename } from "@/lib/month";

/** The signed-in person if their role may download this list, else a 403 response. */
export async function csvAllowed(...roles: Role[]) {
  const me = await getMe();
  if (!me || me === "uninvited" || !roles.includes(me.role)) return { me: null, refuse: new NextResponse("Not allowed", { status: 403 }) };
  return { me, refuse: null };
}

/** A CSV download response (UTF-8 with BOM, formulas neutralised). */
export function csvResponse(rows: (string | number | null | undefined)[][], ...nameParts: string[]) {
  return new NextResponse(csvBody(rows), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${csvFilename(...nameParts)}"`,
      "Cache-Control": "no-store",
    },
  });
}

export const one = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? v[0] ?? null : v ?? null);
