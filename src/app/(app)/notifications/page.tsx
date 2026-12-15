import { PagedList } from "../paged";
import type { Metadata } from "next";
import Link from "next/link";
import { requireRole } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { ActionForm } from "../action-form";
import { markAllRead } from "../talk/actions";
import { when } from "../talk/shared";
import { notifyEnv } from "@/lib/env";
import { PhoneAlerts } from "./phone-alerts";
import { setNotificationPref } from "./actions";

export const metadata: Metadata = { title: "Notifications" };
export const instant = false;

export default async function Notifications() {
  const me = await requireRole();
  const supabase = await createClient();
  const { data } = await supabase.from("notification").select("id, title, body, link, read_at, created_at")
    .eq("profile_id", me.profileId).order("created_at", { ascending: false }).limit(50);
  const rows = data ?? [];
  const unread = rows.filter((n) => !n.read_at).length;
  const { data: pref } = await supabase.from("notification_pref").select("push, email").eq("profile_id", me.profileId).maybeSingle();
  const env = notifyEnv();

  return (
    <>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <h1>Notifications</h1>
        {unread > 0 && <ActionForm action={markAllRead} label="Mark all as read" pendingLabel="Saving…" />}
      </div>
      <section className="card stack" aria-labelledby="how" style={{ gap: 12 }}>
        <h2 id="how" style={{ margin: 0 }}>How you get reminders</h2>
        <p className="small muted" style={{ margin: 0 }}>
          Class and assignment reminders always show here. You can also get them as phone notifications and by email.
        </p>
        <PhoneAlerts publicKey={env.vapidPublic} />
        <ActionForm action={setNotificationPref} label="Save choices" pendingLabel="Saving…" resetOnSuccess={false}>
          <label className="small"><input type="checkbox" name="push" defaultChecked={pref?.push ?? true} /> Phone notifications</label>
          <label className="small"><input type="checkbox" name="email" defaultChecked={pref?.email ?? true} /> Email reminders to {me.email}</label>
        </ActionForm>
        {!env.emailReady && <p className="small muted" style={{ margin: 0 }}>Email reminders start once TQC&apos;s email is set up.</p>}
      </section>
      {rows.length === 0 ? <p className="card">Nothing yet.</p> : (
        <PagedList className="stack" style={{ listStyle: "none", padding: 0, margin: 0, gap: 8 }} items={rows.map((n) => (
            <li key={n.id} className={`card${n.read_at ? "" : " accent"}`} style={{ padding: 12 }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                <strong>{n.link ? <Link href={n.link}>{n.title}</Link> : n.title}</strong>
                <span className="small muted">{when(n.created_at)}</span>
              </div>
              {n.body && <p className="small" style={{ margin: "4px 0 0" }}>{n.body}</p>}
            </li>
          ))} />
      )}
    </>
  );
}
