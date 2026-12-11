import Link from "next/link";

export default function NotFound() {
  return (
    <main className="shell" style={{ maxWidth: 480, paddingTop: 48 }}>
      <div className="card stack">
        <h1>This page doesn&apos;t exist, or isn&apos;t yours to see</h1>
        <p>The link may be old, or the page may belong to another batch or partner.</p>
        <p style={{ display: "flex", gap: 8, flexWrap: "wrap", margin: 0 }}>
          <Link className="btn primary" href="/">Go to my page</Link>
          <Link className="btn secondary" href="/student/talk">Talk to Us</Link>
        </p>
      </div>
    </main>
  );
}
