import { monthlyBudgetUsd } from "@/lib/money";
import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { z } from "zod/v4";
import { serverEnv } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";
import { getSetting } from "@/lib/data";

/**
 * The one place the app calls Claude (PRD D38, checklist A1/A5/A6/A8).
 * - The model for each job is a setting, not code.
 * - Every call is logged to ai_usage with its prompt version and tokens.
 * - A monthly spend cap and per-person daily caps are checked first.
 * - Refusals fall back server-side to another model, and are reported plainly.
 */

export type AiJob = "plan" | "plan_adjust" | "tutor" | "translate" | "interview_partner" | "interview_evaluate" | "report";

export class AiUnavailable extends Error {
  constructor(public reason: "cap" | "daily_cap" | "refused" | "failed" | "not_configured" | "credit", message: string) {
    super(message);
  }
}

let client: Anthropic | null = null;
function anthropic() {
  if (!client) client = new Anthropic({ apiKey: serverEnv().ANTHROPIC_API_KEY, maxRetries: 2, timeout: 55_000 });
  return client;
}

const DEFAULT_MODEL: Record<AiJob, string> = {
  plan: "claude-opus-5-5",
  plan_adjust: "claude-opus-5-5",
  tutor: "claude-haiku-5-5",
  translate: "claude-haiku-5-5",
  interview_partner: "claude-sonnet-5-5",
  interview_evaluate: "claude-opus-5-5",
  report: "claude-haiku-5-5",
};

export async function modelFor(job: AiJob) {
  return getSetting<string>(`ai.model.${job}`, DEFAULT_MODEL[job]);
}

/** Tells the founders and ops (once per 12 hours) that the AI is paused, and why. Never breaks the call it is reporting. */
async function reportAiProblem(kind: "ai_credit" | "ai_cap" | "ai_credit_low") {
  try {
    await (await createClient()).rpc("report_ai_problem", { p_kind: kind });
  } catch {
    console.error("Couldn't report an AI problem", { kind });
  }
}

/** Throws AiUnavailable if this call would break the monthly or daily cap. */
export async function checkCaps(job: AiJob, dailyCap?: number) {
  const supabase = await createClient();
  const [cap, spend] = await Promise.all([
    monthlyBudgetUsd(),
    supabase.rpc("ai_month_spend_usd"),
  ]);
  if (Number(spend.data ?? 0) >= cap) {
    await reportAiProblem("ai_cap");
    throw new AiUnavailable("cap", "The AI features have reached this month's budget. TQC has been told; please try again later.");
  }
  if (dailyCap !== undefined) {
    const { data } = await supabase.rpc("my_ai_calls_today", { p_job: job });
    if ((data ?? 0) >= dailyCap) {
      throw new AiUnavailable("daily_cap", `You've used today's ${dailyCap} AI questions. They reset at midnight.`);
    }
  }
}

async function logUsage(row: {
  profileId: string; job: AiJob; model: string; promptVersion: string; sessionRef?: string;
  input: number; output: number; cached: number; latencyMs: number; status: string;
}) {
  const supabase = await createClient();
  const { error } = await supabase.from("ai_usage").insert({
    profile_id: row.profileId, job: row.job, provider: "anthropic", model: row.model,
    prompt_version: row.promptVersion, session_ref: row.sessionRef ?? null,
    input_tokens: row.input, output_tokens: row.output, cached_tokens: row.cached,
    latency_ms: row.latencyMs, status: row.status,
  });
  // Losing a usage row must never break the feature, but it must be visible.
  if (error) console.error("ai_usage insert failed", { code: error.code, job: row.job });
}

type StructuredArgs<S extends z.ZodType> = {
  job: AiJob;
  profileId: string;
  promptVersion: string;
  system: string;
  user: string;
  schema: S;
  maxTokens?: number;
  effort?: "low" | "medium" | "high";
  sessionRef?: string;
};

/** One Claude call that must return JSON matching `schema`. */
export async function structured<S extends z.ZodType>(args: StructuredArgs<S>): Promise<z.infer<S>> {
  if (!process.env.ANTHROPIC_API_KEY) throw new AiUnavailable("not_configured", "AI isn't set up on this server yet.");
  const model = await modelFor(args.job);
  const started = Date.now();
  let status = "ok";
  let usage = { input: 0, output: 0, cached: 0 };
  let servedBy = model;
  try {
    // Haiku has no server-side refusal fallback; the larger models do.
    const fallback = model.startsWith("claude-haiku")
      ? {}
      : { betas: ["server-side-fallback-2026-07-01"] as ["server-side-fallback-2026-07-01"], fallbacks: "default" as const };
    const res = await anthropic().beta.messages.parse({
      model,
      max_tokens: args.maxTokens ?? 8000,
      ...fallback,
      // The fixed instructions are cached; only the per-request part is new each time.
      system: [{ type: "text", text: args.system, cache_control: { type: "ephemeral" } }],
      messages: [{ role: "user", content: args.user }],
      output_config: { effort: args.effort ?? "low", format: betaZodOutputFormat(args.schema) },
    });
    servedBy = res.model ?? model;
    usage = {
      input: res.usage.input_tokens ?? 0,
      output: res.usage.output_tokens ?? 0,
      cached: res.usage.cache_read_input_tokens ?? 0,
    };
    if (res.stop_reason === "refusal") {
      status = "error:refusal";
      throw new AiUnavailable("refused", "The AI declined this request. Please rephrase or ask your teacher.");
    }
    if (res.stop_reason === "max_tokens" || !res.parsed_output) {
      status = "error:incomplete";
      throw new AiUnavailable("failed", "The AI's answer was cut short. Please try again.");
    }
    return res.parsed_output as z.infer<S>;
  } catch (e) {
    if (e instanceof AiUnavailable) throw e;
    // The Claude account itself is out of credit (a 400 from the API): say so, and tell TQC once.
    if (e instanceof Anthropic.APIError && e.status === 400 && /credit balance/i.test(e.message)) {
      status = "error:credit";
      console.error("Claude call failed: the account is out of credit", { job: args.job });
      await reportAiProblem("ai_credit");
      throw new AiUnavailable("credit", "The AI is paused for now. TQC has been told and will switch it back on. Please try again later.");
    }
    status = e instanceof Anthropic.APIError ? `error:${e.status ?? "api"}` : "error:unknown";
    console.error("Claude call failed", { job: args.job, status });
    throw new AiUnavailable("failed", "The AI couldn't be reached just now. Please try again in a minute.");
  } finally {
    await logUsage({
      profileId: args.profileId, job: args.job, model: servedBy, promptVersion: args.promptVersion,
      sessionRef: args.sessionRef, ...usage, latencyMs: Date.now() - started, status,
    });
    // After a good call, let the database check whether the estimated Claude credit is now low (it decides, and alerts once).
    if (status === "ok") await reportAiProblem("ai_credit_low");
  }
}
