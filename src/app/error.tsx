"use client";
import Link from "next/link";

export default function ErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="shell" style={{ maxWidth: 480, paddingTop: 48 }}>
      <div className="card stack">
        <h1>Something went wrong</h1>
        <p>This is on our side, not yours. Try again in a moment; if it keeps happening, tell the TQC team.</p>
        <p style={{ display: "flex", gap: 8, flexWrap: "wrap", margin: 0 }}>
          <button className="btn primary" type="button" onClick={() => reset()}>Try again</button>
          <Link className="btn secondary" href="/">Go to my page</Link>
          <Link className="btn secondary" href="/help">Talk to Us</Link>
        </p>
      </div>
    </main>
  );
}
