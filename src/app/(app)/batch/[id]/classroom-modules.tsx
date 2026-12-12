import { createClient } from "@/lib/supabase/server";

type Topic = { external_id: string; name: string; position: number };
type Work = { id: string; title: string; topic_id: string | null; due_at: string | null; link: string | null };
type Item = { kind: "drive" | "video" | "link" | "form"; title: string; url: string };
type Material = { external_id: string; title: string; topic_id: string | null; link: string | null; items: Item[]; created_at: string | null };

const ICON: Record<Item["kind"], string> = { drive: "📄", video: "▶️", link: "🔗", form: "📝" };

function due(iso: string | null) {
  if (!iso) return null;
  return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
}

/**
 * The batch's Google Classroom topics ("modules"), each with its assignments
 * and materials, as copied by the Classroom sync. Renders nothing until a
 * sync has brought topics or materials in. Read-only for everyone.
 */
export async function ClassroomModules({ batchId }: { batchId: string }) {
  const supabase = await createClient();
  const [topics, work, materials] = await Promise.all([
    supabase.from("classroom_topic").select("external_id, name, position").eq("batch_id", batchId).order("position"),
    supabase.from("coursework").select("id, title, topic_id, due_at, link").eq("batch_id", batchId).eq("source", "classroom").order("due_at", { nullsFirst: false }),
    supabase.from("classroom_material").select("external_id, title, topic_id, link, items, created_at").eq("batch_id", batchId).order("created_at"),
  ]);
  const t = (topics.data ?? []) as Topic[];
  const w = (work.data ?? []) as Work[];
  const m = (materials.data ?? []) as Material[];
  if (t.length === 0 && m.length === 0) return null;

  const known = new Set(t.map((x) => x.external_id));
  const groups = [
    ...t.map((x) => ({ key: x.external_id, name: x.name })),
    ...(w.some((x) => !x.topic_id || !known.has(x.topic_id)) || m.some((x) => !x.topic_id || !known.has(x.topic_id)) ? [{ key: "", name: "Other" }] : []),
  ];
  const inGroup = (topicId: string | null, key: string) => (key ? topicId === key : !topicId || !known.has(topicId));

  return (
    <section className="card stack" aria-labelledby="classroom-modules">
      <h2 id="classroom-modules" style={{ margin: 0 }}>Modules from Google Classroom</h2>
      <p className="small muted" style={{ margin: 0 }}>The class&apos;s topics, with their assignments and materials. Links open in Google Classroom or Drive.</p>
      {groups.map((g, i) => {
        const gw = w.filter((x) => inGroup(x.topic_id, g.key));
        const gm = m.filter((x) => inGroup(x.topic_id, g.key));
        if (!gw.length && !gm.length) return null;
        return (
          <details key={g.key || "other"} open={i === 0} className="module">
            <summary><strong>{g.name}</strong> <span className="small muted">· {gm.length} material{gm.length === 1 ? "" : "s"} · {gw.length} assignment{gw.length === 1 ? "" : "s"}</span></summary>
            <ul className="stack" style={{ listStyle: "none", padding: 0, margin: "8px 0 0", gap: 8 }}>
              {gm.map((x) => (
                <li key={x.external_id}>
                  <span aria-hidden="true">📚 </span>
                  {x.link ? <a href={x.link} target="_blank" rel="noopener noreferrer">{x.title}</a> : x.title}
                  {x.items.length > 0 && (
                    <ul className="small" style={{ listStyle: "none", paddingLeft: 24, margin: "4px 0 0" }}>
                      {x.items.map((it) => (
                        <li key={it.url}><span aria-hidden="true">{ICON[it.kind]} </span><a href={it.url} target="_blank" rel="noopener noreferrer">{it.title}</a></li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
              {gw.map((x) => (
                <li key={x.id}>
                  <span aria-hidden="true">✏️ </span>
                  {x.link ? <a href={x.link} target="_blank" rel="noopener noreferrer">{x.title}</a> : x.title}
                  {due(x.due_at) && <span className="small muted"> · due {due(x.due_at)}</span>}
                </li>
              ))}
            </ul>
          </details>
        );
      })}
    </section>
  );
}
