"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/browser";
import { nextFromLocation } from "@/lib/next-path";

export const DEMO_DOMAIN = "@demo.thequestconnect.example";

/**
 * Password sign-in for the made-up test accounts only (prototype). Real people
 * use Google or an emailed link. Switched off by NEXT_PUBLIC_DEMO_LOGIN=0.
 */
export function DemoLogin() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const value = email.trim().toLowerCase();
    if (!value.endsWith(DEMO_DOMAIN)) {
      setError(`Test accounts end in ${DEMO_DOMAIN}. Everyone else signs in with Google or an email link above.`);
      return;
    }
    setBusy(true);
    setError(null);
    const { error: err } = await createClient().auth.signInWithPassword({ email: value, password });
    setBusy(false);
    if (err) {
      setError("That test account and password don't match.");
      return;
    }
    router.replace(nextFromLocation() ?? "/");
    router.refresh();
  }

  return (
    <details className="card">
      <summary>Test accounts (prototype)</summary>
      <form className="stack" onSubmit={submit} style={{ paddingTop: 10 }} noValidate>
        <div>
          <label htmlFor="demo-email">Test account email</label>
          <input id="demo-email" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} placeholder={`e.g. student${DEMO_DOMAIN}`} />
        </div>
        <div>
          <label htmlFor="demo-password">Password</label>
          <input id="demo-password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </div>
        <button className="btn secondary block" type="submit" disabled={busy}>{busy ? "Signing in…" : "Sign in to the test account"}</button>
        {error && <p className="notice error" role="alert" style={{ margin: 0 }}>{error}</p>}
      </form>
    </details>
  );
}
