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
| `content/interview/topics/CV_STUDY, CV_CHALLENGE, CV_LEARN, CV_TECH, CV_HOME.json` | `content/topics/*/pack.json` | None (added 11 Dec) |
| `src/lib/sarvam.ts` | `src/modules/adapters/sarvam.ts` | Speech-to-text and read-aloud only; usage logged to `ai_usage` by the caller |
| `voice.ts` | `voice.ts` | Access check, daily cap and usage log rewritten for Supabase; consent is the on-screen notice |
| `src/app/(app)/interview/[id]/server-recorder.ts` | `src/app/roleplay/s/[id]/voice.tsx` (`useVoice`) | Recording, pause detection, 30-second pieces and WAV conversion kept; React hook turned into a plain function |

Left out: NayiDisha's sign-in, teams, background jobs, cost dashboard,
calibration, the live browser preview while recording, and the role-play and
Hindi modules.

Voice: with `SARVAM_API_KEY` set, answers are turned into text by Sarvam
(saaras:v3) and Maya is read aloud by Sarvam (bulbul:v3, voice `ishita`, pace
0.85), through `/api/interview/[id]/transcribe` and `/speech`. Without the key,
the browser's own speech recognition and voice are used. Each Sarvam call is
logged to `ai_usage` (job `interview_voice`) and counts toward the monthly AI
budget; students get `interview.voice_daily_cap` (200) calls a day.

Testing voice without a key or cost: `scripts/sarvam-standin.mjs` stands in for
Sarvam; `e2e/voice.spec.ts` (opt-in, `VOICE_E2E=1`) answers through a fake
microphone.

Fixes made in NayiDisha after `356ab63` do not reach this copy automatically.
