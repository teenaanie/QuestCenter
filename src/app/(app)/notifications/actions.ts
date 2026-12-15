"use server";
import webpush from "web-push";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { notifyEnv } from "@/lib/env";
import { say, type Result } from "@/lib/forms";

const sub = z.object({
  endpoint: z.url().startsWith("https://").max(1000),
  keys: z.object({ p256dh: z.string().min(20).max(200), auth: z.string().min(8).max(100) }),
});

/** Saves this phone's notification sign-up. Called from the browser after the person taps Allow. */
export async function savePushSubscription(raw: unknown, userAgent: string): Promise<Result> {
  await requireRole();
  const parsed = sub.safeParse(raw);
  if (!parsed.success) return { ok: false, message: "This browser gave an unexpected sign-up. Try again." };
  const { error } = await (await createClient()).rpc("save_push_subscription", {
    p_endpoint: parsed.data.endpoint, p_p256dh: parsed.data.keys.p256dh, p_auth: parsed.data.keys.auth,
    p_user_agent: userAgent.slice(0, 300),
  });
  return error ? say(error, "Couldn't turn on notifications.") : { ok: true, message: "Notifications are on for this phone." };
}

export async function removePushSubscription(endpoint: string): Promise<Result> {
  await requireRole();
  const { error } = await (await createClient()).rpc("remove_push_subscription", { p_endpoint: endpoint.slice(0, 1000) });
  return error ? say(error, "Couldn't turn off notifications.") : { ok: true, message: "Notifications are off for this phone." };
}

/** Sends a test notification to every phone this person has signed up. */
export async function sendTestPush(): Promise<Result> {
  await requireRole();
  const env = notifyEnv();
  if (!env.pushReady) return { ok: false, message: "Phone notifications aren't set up yet." };
  const { data } = await (await createClient()).from("push_subscription").select("endpoint, p256dh, auth");
  if (!data?.length) return { ok: false, message: "Turn on notifications on this phone first." };
  webpush.setVapidDetails(env.vapidSubject, env.vapidPublic, env.vapidPrivate);
  let sent = 0;
  for (const s of data) {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        JSON.stringify({ title: "QuestConnect test", body: "Notifications are working on this phone.", url: "/notifications", tag: "test" }));
      sent++;
    } catch { /* an old sign-up; it's cleaned up on the next real send */ }
  }
  return sent ? { ok: true, message: `Test sent to ${sent} ${sent === 1 ? "device" : "devices"}.` } : { ok: false, message: "The test didn't go through. Turn notifications off and on again." };
}

export async function setNotificationPref(_: Result | null, form: FormData): Promise<Result> {
  await requireRole();
  const { error } = await (await createClient()).rpc("set_notification_pref", {
    p_push: form.get("push") === "on", p_email: form.get("email") === "on",
  });
  if (error) return say(error, "Couldn't save your choices.");
  revalidatePath("/notifications");
  return { ok: true, message: "Saved." };
}

export type RecentAlert = { id: string; title: string; body: string | null; link: string | null; read: boolean; at: string };

/** The latest alerts, for the drop-down under the bell. */
export async function recentAlerts(): Promise<RecentAlert[]> {
  const me = await requireRole();
  const { data } = await (await createClient()).from("notification").select("id, title, body, link, read_at, created_at")
    .eq("profile_id", me.profileId).order("created_at", { ascending: false }).limit(8);
  return (data ?? []).map((n) => ({ id: n.id, title: n.title, body: n.body, link: n.link, read: !!n.read_at, at: n.created_at }));
}

/** Marks one alert read (opening it from the drop-down), or all of them when no id is given. */
export async function markAlertsRead(id?: string): Promise<void> {
  const me = await requireRole();
  const supabase = await createClient();
  let q = supabase.from("notification").update({ read_at: new Date().toISOString() }).eq("profile_id", me.profileId).is("read_at", null);
  if (id) q = q.eq("id", z.uuid().parse(id));
  await q;
  revalidatePath("/", "layout");
}
