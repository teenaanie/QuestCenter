import { FoldCard } from "../../fold-card";
import type { Metadata } from "next";
import { requireStudentView, studentBatches } from "@/lib/view-as";
import { todayIST } from "@/lib/data";
import { batchDetail } from "@/lib/batch";
import { nextClassDates } from "@/lib/schedule";
import { Announcements, ClassroomButton, ContentList, OnlineClassButton, ProgrammeAbout, ScheduleFacts } from "../../batch/[id]/batch-parts";
import { NoBatch } from "../no-batch";
import { ClassroomModules } from "../../batch/[id]/classroom-modules";

export const metadata: Metadata = { title: "My batch" };
export const instant = false;

export default async function MyBatch() {
  const me = await requireStudentView();
  const [batches, today] = await Promise.all([studentBatches(me), todayIST()]);
  const b = batches[0] ? await batchDetail(batches[0].id) : null;
  if (!b) return <NoBatch firstName={me.name.split(" ")[0]} />;
  const nextDates = nextClassDates(b.slots, b.breaks, today > b.startsOn ? today : b.startsOn, 3, b.endsOn);

  return (
    <>
      <div className="stack" style={{ gap: 8 }}>
        <h1 style={{ margin: 0 }}>My batch</h1>
        <p className="muted" style={{ margin: 0 }}>{b.name} · {b.programme.title}</p>
      </div>
      <section className="card stack">
        {(b.onlineUrl || b.classroomUrl) && (
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <OnlineClassButton url={b.onlineUrl} />
            <ClassroomButton url={b.classroomUrl} />
          </div>
        )}
        <ScheduleFacts b={b} nextDates={nextDates} />
      </section>
      {b.programmes.filter((p) => p.about || p.website).map((p) => (
        <FoldCard key={p.id} id={`about-${p.code}`} title={`About ${p.title}`}>
          <ProgrammeAbout p={p} />
        </FoldCard>
      ))}
      <ClassroomModules batchId={b.id} />
      <ContentList b={b} editable={false} />
      <Announcements b={b} canPost={false} />
    </>
  );
}
