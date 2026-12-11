# English mock interview

Copied from NayiDisha's English conversation coach (PRD decision D36), from
`teenaanie/NayiDisha` `origin/main` at commit `356ab63`, folder
`src/modules/conversation`, on 11 Dec 2026.

| File | From NayiDisha | Changes |
|---|---|---|
| `contracts.ts` | `contracts.ts` | Import paths only |
| `director.ts` | `director.ts` | Import paths only |
| `metrics.ts` | `metrics.ts` | Import paths only |
| `rubric.ts` | `rubric.ts` | Import paths only |
| `redact.ts` | `redact.ts` | None |
| `evaluator.ts` | `evaluator.ts` | Checks kept; the model call moved to `run.ts` |
| `partner.ts` | `partner.ts` | Checks and fallback kept; the model call moved to `run.ts` |
| `prompts.ts` | `prompt-converse-v2.ts`, `prompt-assess-v3.ts` | Reworded for students and interviews; split into a cached system part and a per-turn part |
| `run.ts` | (new) | Calls Claude through `src/lib/ai.ts` and stores turns in Supabase |
| `content/interview/rubric.json` | `content/rubrics/CONV_COMM` | None |
| `content/interview/topics/CV_*.json` | `content/topics/CV_*` | None |
| `content/interview/topics/TQC_DA_ROLE.json` | (new) | A data analyst practice interview |

Left out: NayiDisha's sign-in, teams, background jobs, Sarvam voice, cost
dashboard, calibration and the role-play and Hindi modules. Voice here uses the
browser's own speech recognition and read-aloud.

Fixes made in NayiDisha after `356ab63` do not reach this copy automatically.
