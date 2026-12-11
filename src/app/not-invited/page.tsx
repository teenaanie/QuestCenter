import type { Metadata } from "next";

export const metadata: Metadata = { title: "Not invited yet" };

export default function NotInvited() {
  return (
    <main className="shell" style={{ maxWidth: 480, paddingTop: 48 }}>
      <div className="card stack accent">
        <h1>You&apos;re signed in, but not invited yet</h1>
        <p>
          Mera Safar only opens for people The Quest Center has added. If you&apos;re a student, teacher or partner,
          ask your TQC coordinator to add the email address you signed in with.
        </p>
        <form action="/auth/signout" method="post">
          <button className="btn secondary" type="submit">Sign out and try another account</button>
        </form>
      </div>
    </main>
  );
}
