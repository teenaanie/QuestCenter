import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getMe, HOME } from "@/lib/session";

export default function Home() {
  return (
    <Suspense fallback={<p className="shell muted" role="status">Opening TheQuestConnect…</p>}>
      <SendHome />
    </Suspense>
  );
}

async function SendHome(): Promise<null> {
  const me = await getMe();
  if (me === null) redirect("/login");
  if (me === "uninvited") redirect("/not-invited");
  redirect(HOME[me.role]);
}
