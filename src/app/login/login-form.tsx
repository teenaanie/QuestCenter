"use client";
import { useState } from "react";
import { createClient } from "@/lib/supabase/browser";
import { nextFromLocation } from "@/lib/next-path";

type State =
  | { step: "choose" }
  | { step: "sending" }
  | { step: "sent"; email: string }
  | { step: "error"; message: string };

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export function LoginForm() {
  const [state, setState] = useState<State>({ step: "choose" });
  const [email, setEmail] = useState("");
  const busy = state.step === "sending";

  // Read at click time: the component is also rendered on the server, where window doesn't exist.
  const callbackUrl = () => {
    const next = nextFromLocation();
    return `${window.location.origin}/auth/callback${next ? `?next=${encodeURIComponent(next)}` : ""}`;
  };

  async function google() {
    setState({ step: "sending" });
    const { error } = await createClient().auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: callbackUrl() },
    });
    // On success the browser leaves for Google, so only failure lands here.
    if (error) setState({ step: "error", message: "Couldn't reach Google. Check your connection and try again." });
  }

  async function sendLink(e: React.FormEvent) {
    e.preventDefault();
    const value = email.trim().toLowerCase();
    if (!EMAIL.test(value) || value.length > 254) {
      setState({ step: "error", message: "Please enter a valid email address." });
      return;
    }
    setState({ step: "sending" });
    const { error } = await createClient().auth.signInWithOtp({
      email: value,
      options: { emailRedirectTo: callbackUrl() },
    });
    if (error) {
      const tooMany = error.status === 429;
      setState({
        step: "error",
        message: tooMany
          ? "Too many sign-in emails were sent recently. Please wait a few minutes, or use Google sign-in."
          : "Couldn't send the email. Check the address and try again.",
      });
      return;
    }
    setState({ step: "sent", email: value });
  }

  if (state.step === "sent") {
    return (
      <div className="stack" role="status">
        <h2>Check your email</h2>
        <p>
          We sent a sign-in link to <strong>{state.email}</strong>. Open it on this phone or computer to continue.
        </p>
        <button className="btn secondary block" onClick={() => setState({ step: "choose" })}>
          Use a different email
        </button>
      </div>
    );
  }

  return (
    <div className="stack">
      <button className="btn primary block" onClick={google} disabled={busy}>
        Continue with Google
      </button>
      <p className="small muted" style={{ textAlign: "center", margin: 0 }}>or get a sign-in link by email</p>
      <form className="stack" onSubmit={sendLink} noValidate>
        <div>
          <label htmlFor="email">Email address</label>
          <input
            id="email"
            type="email"
            inputMode="email"
            autoComplete="email"
            value={email}
            maxLength={254}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
        </div>
        <button className="btn secondary block" type="submit" disabled={busy}>
          {busy ? "Sending…" : "Email me a sign-in link"}
        </button>
      </form>
      {state.step === "error" && <p className="notice error" role="alert">{state.message}</p>}
    </div>
  );
}
