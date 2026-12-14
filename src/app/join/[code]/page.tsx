import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { getMe, HOME } from "@/lib/session";
import { ActionForm } from "@/app/(app)/action-form";
import { askToJoin } from "./actions";

export const metadata: Metadata = { title: "Join a batch" };
export const instant = false;

/**
 * Opened from a batch's join link or QR code. Shows only the batch, partner
 * and course names; the person signs in, fills in a few details, and their
 * teacher approves them.
 */
export default async function JoinPage({ params }: PageProps<"/join/[code]">) {
  const { code } = await params;
  const valid = /^[a-z0-9]{8}$/.test(code);
  const supabase = await createClient();
  const { data } = valid ? await supabase.rpc("join_info", { p_code: code }) : { data: null };
  const info = (data as { batch: string; partner: string; programme: string; open: boolean }[] | null)?.[0];
  const me = await getMe();

  return (
    <main className="shell" style={{ maxWidth: 480, paddingTop: 48 }}>
      <div className="stack">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/tqc-logo.svg" alt="The Quest Center" style={{ height: 36, width: "auto" }} />
        {!info || !info.open ? (
          <div className="card stack accent">
            <h1>This join link isn&apos;t working</h1>
            <p>It may have expired or been switched off. Ask your teacher or coordinator for a new link.</p>
          </div>
        ) : (
          <div className="card stack">
            <h1 style={{ margin: 0 }}>Join {info.batch}</h1>
            <p className="muted" style={{ margin: 0 }}>{info.programme} · {info.partner}, with The Quest Center</p>
            {me === null && (
              <>
                <p>Sign in first with the email you use every day. Your teacher will then approve you.</p>
                <Link className="btn primary block" href={`/login?next=${encodeURIComponent(`/join/${code}`)}`}>Sign in to join</Link>
              </>
            )}
            {me !== null && me !== "uninvited" && (
              <>
                <p>You&apos;re already in TheQuestConnect.</p>
                <Link className="btn primary" href={HOME[me.role]}>Go to my page</Link>
              </>
            )}
            {me === "uninvited" && (
              <ActionForm action={askToJoin} hidden={{ code }} label="Ask to join" variant="primary">
                <label>Your full name <input name="name" required minLength={2} maxLength={120} autoComplete="name" /></label>
                <label>Mobile number (optional) <input name="phone" inputMode="tel" autoComplete="tel" placeholder="98765 43210" /></label>
                <label>Degree (optional) <input name="degree" maxLength={60} placeholder="e.g. B.Com" /></label>
                <label>Year (optional) <input name="year" maxLength={20} placeholder="e.g. Final year" /></label>
                <label>How comfortable are you speaking English? (optional)
                  <select name="english_level" defaultValue="">
                    <option value="">Not sure</option>
                    <option value="A2">Basic</option>
                    <option value="B1">Okay in simple conversations</option>
                    <option value="B2">Comfortable</option>
                    <option value="C1">Very comfortable</option>
                  </select>
                </label>
              </ActionForm>
            )}
          </div>
        )}
      </div>
    </main>
  );
}
