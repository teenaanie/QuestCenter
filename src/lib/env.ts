import { z } from "zod";

/**
 * Every environment value the app reads, checked once.
 * A missing or malformed value throws at start-up with its name, rather than
 * silently falling back to a default or a mock (build checklist G3/G4).
 *
 * NEXT_PUBLIC_* values are written out literally so Next.js can inline them
 * into the browser bundle; they are safe to expose (publishable keys only).
 */
const publicSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.url(),
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: z.string().startsWith("sb_publishable_"),
  NEXT_PUBLIC_SITE_URL: z.url(),
});

const serverSchema = z.object({
  ANTHROPIC_API_KEY: z.string().min(20),
});

function check<T extends z.ZodType>(schema: T, values: Record<string, unknown>): z.infer<T> {
  const parsed = schema.safeParse(values);
  if (!parsed.success) {
    const names = parsed.error.issues.map((i) => i.path.join(".")).join(", ");
    throw new Error(
      `Missing or invalid environment values: ${names}. See .env.example for what each one is.`,
    );
  }
  return parsed.data;
}

export const publicEnv = check(publicSchema, {
  NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL,
});

/**
 * Optional values for the Google Classroom connection (PRD §6.6). Until all
 * four are set, the batch's Classroom page says the connection isn't set up
 * yet, and nothing else changes.
 */
export function classroomEnv() {
  const v = {
    clientId: process.env.GOOGLE_CLIENT_ID?.trim() ?? "",
    clientSecret: process.env.GOOGLE_CLIENT_SECRET?.trim() ?? "",
    supabaseSecret: process.env.SUPABASE_SECRET_KEY?.trim() ?? "",
    stateSecret: process.env.CLASSROOM_STATE_SECRET?.trim() || process.env.GOOGLE_CLIENT_SECRET?.trim() || "",
  };
  const ready = Boolean(v.clientId.endsWith(".apps.googleusercontent.com") && v.clientSecret && v.supabaseSecret.startsWith("sb_secret_"));
  return { ...v, ready };
}

/**
 * Optional values for phone notifications and email (PRD D57). Each channel
 * works on its own: push needs the VAPID pair, email needs a Resend key.
 * Until they're set, alerts still appear in the bell.
 */
export function notifyEnv() {
  const v = {
    vapidPublic: process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim() ?? "",
    vapidPrivate: process.env.VAPID_PRIVATE_KEY?.trim() ?? "",
    vapidSubject: process.env.VAPID_SUBJECT?.trim() || "mailto:hello@thequestcenter.org",
    resendKey: process.env.RESEND_API_KEY?.trim() ?? "",
    emailFrom: process.env.EMAIL_FROM?.trim() || "QuestConnect <reminders@thequestcenter.org>",
    secret: process.env.NOTIFY_SECRET?.trim() ?? "",
  };
  return { ...v, pushReady: Boolean(v.vapidPublic && v.vapidPrivate), emailReady: v.resendKey.startsWith("re_") };
}

/** Server-only values. Call from server code; never import into a client component. */
export function serverEnv() {
  return check(serverSchema, { ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY });
}
