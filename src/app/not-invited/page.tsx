import type { Metadata } from "next";
import { createClient } from "@/lib/supabase/server";
import { ActionForm } from "@/app/(app)/action-form";
import { askForAccess } from "./actions";

export const metadata: Metadata = { title: "Not invited yet" };
export const instant = false;

/**
 * Signed in, but with an email TQC hasn't added (often a personal Gmail
 * instead of the college one). Shows which email was used and lets the person
 * ask to be added; ops can then add it as a second sign-in email.
 */
export default async function NotInvited() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const email = typeof data?.claims?.email === "string" ? data.claims.email : null;
  return (
    <main className="shell" style={{ maxWidth: 480, paddingTop: 48 }}>
      <div className="card stack accent">
        <h1>This email isn&apos;t invited yet</h1>
        {email && <p style={{ margin: 0 }}>You signed in as <strong>{email}</strong>.</p>}
        <p>
          If TQC added you with a different email (for example your college email), sign out and use that one.
          Otherwise, ask us to add this email.
        </p>
        <ActionForm action={askForAccess} label="Ask TQC to add me" variant="primary">
          <label>Your full name <input name="name" required minLength={2} maxLength={120} autoComplete="name" /></label>
          <label>Anything we should know? (optional) <input name="note" maxLength={300} placeholder="e.g. I'm in the Panaah batch, I usually use my college email" /></label>
        </ActionForm>
        <form action="/auth/signout" method="post">
          <button className="btn secondary" type="submit">Sign out and try another account</button>
        </form>
      </div>
    </main>
  );
}
