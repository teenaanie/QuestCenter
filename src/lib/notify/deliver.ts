import "server-only";
import webpush from "web-push";
import { createAdminClient } from "@/lib/supabase/admin";
import { notifyEnv, publicEnv } from "@/lib/env";
import { EMAIL_KINDS, alertEmail, canEmail } from "./text";

type Claimed = {
  id: string; profile_id: string; kind: string; title: string; body: string | null; link: string | null;
  email: string | null; want_push: boolean; want_email: boolean;
};

/**
 * Sends waiting alerts to phones (web push) and by email, once each.
 * The database hands each alert to exactly one run (claim_deliveries).
 */
export async function deliverPending(limit = 200) {
  const env = notifyEnv();
  const db = createAdminClient();
  const { data, error } = await db.rpc("claim_deliveries", { p_limit: limit });
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as Claimed[];
  if (rows.length === 0) return { claimed: 0, pushed: 0, emailed: 0, failed: 0 };

  const pushed: string[] = [];
  const emailed: string[] = [];
  let failed = 0;

  if (env.pushReady) {
    webpush.setVapidDetails(env.vapidSubject, env.vapidPublic, env.vapidPrivate);
    const wanted = rows.filter((r) => r.want_push);
    const ids = [...new Set(wanted.map((r) => r.profile_id))];
    const { data: subs } = ids.length
      ? await db.from("push_subscription").select("id, profile_id, endpoint, p256dh, auth").in("profile_id", ids)
      : { data: [] };
    const gone: string[] = [];
    await Promise.all(wanted.map(async (r) => {
      const mine = (subs ?? []).filter((s) => s.profile_id === r.profile_id);
      let ok = false;
      for (const s of mine) {
        try {
          await webpush.sendNotification(
            { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
            JSON.stringify({ title: r.title, body: r.body ?? "", url: r.link ?? "/", tag: r.kind }),
            { TTL: 6 * 3600, urgency: r.kind === "class_reminder" || r.kind === "support_urgent" ? "high" : "normal" },
          );
          ok = true;
        } catch (e) {
          const code = (e as { statusCode?: number }).statusCode;
          if (code === 404 || code === 410) gone.push(s.id); else failed++;
        }
      }
      if (ok) pushed.push(r.id);
    }));
    if (gone.length) await db.from("push_subscription").delete().in("id", gone);
  }

  if (env.emailReady) {
    const site = publicEnv.NEXT_PUBLIC_SITE_URL;
    const mail = rows.filter((r) => r.want_email && EMAIL_KINDS.has(r.kind) && canEmail(r.email));
    for (let i = 0; i < mail.length; i += 100) {
      const chunk = mail.slice(i, i + 100);
      const res = await fetch("https://api.resend.com/emails/batch", {
        method: "POST",
        headers: { Authorization: `Bearer ${env.resendKey}`, "Content-Type": "application/json" },
        body: JSON.stringify(chunk.map((r) => ({ from: env.emailFrom, to: [r.email], ...alertEmail(r, site) }))),
      });
      if (res.ok) emailed.push(...chunk.map((r) => r.id)); else failed += chunk.length;
    }
  }

  if (pushed.length || emailed.length) {
    await db.rpc("mark_delivered", { p_pushed: pushed, p_emailed: emailed });
  }
  return { claimed: rows.length, pushed: pushed.length, emailed: emailed.length, failed };
}
