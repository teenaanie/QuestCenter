import type { Metadata } from "next";
import { createClient } from "@/lib/supabase/server";
import { formatDate } from "@/lib/data";

export const metadata: Metadata = { title: "Check a certificate" };
export const instant = false;

/** Public page printed on each certificate: shows only the name, course, batch and dates. */
export default async function VerifyPage({ params }: PageProps<"/verify/[code]">) {
  const { code } = await params;
  const valid = /^[A-Za-z0-9]{10}$/.test(code);
  const supabase = await createClient();
  const { data } = valid ? await supabase.rpc("verify_certificate", { p_code: code }) : { data: null };
  const c = (data as { student_name: string; programme: string; batch: string; starts_on: string; completed_on: string | null }[] | null)?.[0];
  return (
    <main className="shell" style={{ maxWidth: 520, paddingTop: 48 }}>
      <div className="stack">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/tqc-logo.svg" alt="The Quest Center" style={{ height: 36, width: "auto" }} />
        {c ? (
          <div className="card stack accent">
            <p className="chip ok" style={{ alignSelf: "flex-start" }}>Genuine certificate</p>
            <h1 style={{ margin: 0 }}>{c.student_name}</h1>
            <p style={{ margin: 0 }}>completed <strong>{c.programme}</strong> with The Quest Center</p>
            <p className="small muted" style={{ margin: 0 }}>{c.batch} · {formatDate(c.starts_on)} to {c.completed_on ? formatDate(c.completed_on) : "–"} · code {code.toUpperCase()}</p>
          </div>
        ) : (
          <div className="card stack">
            <h1>No certificate found</h1>
            <p>Check the code printed on the certificate. If it still doesn&apos;t match, the certificate may have been re-issued or withdrawn.</p>
          </div>
        )}
      </div>
    </main>
  );
}
