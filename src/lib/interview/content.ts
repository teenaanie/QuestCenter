/**
 * Interview topic packs and the rubric, loaded from content/interview and
 * checked once when the module loads. A pack that fails its check stops the
 * server with the reason, instead of reaching a student half-broken.
 */
import rubricJson from "../../../content/interview/rubric.json" with { type: "json" };
import daRole from "../../../content/interview/topics/TQC_DA_ROLE.json" with { type: "json" };
import intro from "../../../content/interview/topics/CV_INTRO.json" with { type: "json" };
import job from "../../../content/interview/topics/CV_JOB.json" with { type: "json" };
import team from "../../../content/interview/topics/CV_TEAM.json" with { type: "json" };
import { validateTopicBundle, type TopicBundle } from "./contracts.ts";
import { validateRubric, type Rubric } from "./rubric.ts";

function loadRubric(): Rubric {
  const r = validateRubric(rubricJson);
  if (!r.ok) throw new Error(`Interview rubric is invalid: ${r.errors.map((e) => `${e.path} ${e.message}`).join("; ")}`);
  return r.rubric;
}

function loadTopics(): TopicBundle[] {
  return [daRole, intro, job, team].map((raw) => {
    const r = validateTopicBundle(raw);
    if (!r.ok) throw new Error(`Interview topic pack is invalid: ${r.errors.map((e) => `${e.path} ${e.message}`).join("; ")}`);
    return r.bundle;
  });
}

export const RUBRIC = loadRubric();
export const TOPICS = loadTopics();

export function topicById(id: string): TopicBundle | undefined {
  return TOPICS.find((t) => t.topic.id === id);
}
