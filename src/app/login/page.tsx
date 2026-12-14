import type { Metadata } from "next";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getMe, HOME } from "@/lib/session";
import { LoginForm } from "./login-form";
import { safeNext } from "@/lib/next-path";
import { DemoLogin } from "./demo-login";

// Test accounts are on for the prototype; set NEXT_PUBLIC_DEMO_LOGIN=0 before real students join.
const DEMO = process.env.NEXT_PUBLIC_DEMO_LOGIN !== "0";

export const metadata: Metadata = { title: "Sign in" };

const ERRORS: Record<string, string> = {
  callback: "That sign-in link has expired or was already used. Please try again.",
};

// The page itself is static so it loads fast on slow data; the two parts that
// depend on the request (already signed in? an error in the URL?) stream in.
export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <main className="shell" style={{ maxWidth: 440, paddingTop: 48 }}>
      <div className="stack">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/tqc-logo.svg" alt="The Quest Center" style={{ height: 36, width: "auto" }} />
        <div>
          <h1>TheQuestConnect</h1>
          <p className="muted">Your journey with The Quest Center: your plan, your classes, your practice interviews, all in one place.</p>
        </div>
        <Suspense fallback={null}>
          <AlreadySignedIn searchParams={searchParams} />
          <CallbackError searchParams={searchParams} />
        </Suspense>
        <div className="card stack">
          <LoginForm />
        </div>
        {DEMO && <DemoLogin />}
        <p className="small muted">
          TheQuestConnect is open to students, teachers and partners invited by The Quest Center.
        </p>
      </div>
    </main>
  );
}

async function AlreadySignedIn({ searchParams }: { searchParams: PageProps<"/login">["searchParams"] }): Promise<null> {
  const next = safeNext((await searchParams).next);
  const me = await getMe();
  if (me && next) redirect(next);
  if (me === "uninvited") redirect("/not-invited");
  if (me) redirect(HOME[me.role]);
  return null;
}

async function CallbackError({ searchParams }: { searchParams: PageProps<"/login">["searchParams"] }) {
  const { error } = await searchParams;
  const message = typeof error === "string" ? ERRORS[error] : undefined;
  return message ? <p className="notice error" role="alert">{message}</p> : null;
}
