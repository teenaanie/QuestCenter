# TheQuestConnect

The Quest Center's student-journey portal: learning plans, AI tutor, practice
interviews, Classroom assignments, attendance and reports for students,
teachers, operations, placement and partner organisations.

The full requirements are in the PRD (v1.0, signed off 11 Dec 2026), kept outside this repository.

## Stack

| Part | Choice |
|---|---|
| App | Next.js 16 (App Router), React 19, TypeScript |
| Database and sign-in | Supabase, project `izqvabjqegaiekdeipqq`, Mumbai (ap-south-1) |
| Sign-in | Google, with an emailed sign-in link as the fallback |
| AI | Claude (Anthropic API) only |
| Hosting | Vercel, Mumbai region (`bom1`, see `vercel.json`) |

## Run it locally

1. Install Node.js 20 or newer, then run `npm install`.
2. Copy `.env.example` to `.env.local` and fill in the values. `.env.local` is ignored by git, so never put secrets anywhere else.
3. Run `npm run dev` and open http://localhost:3000.

## Who sees what

Access is enforced in the database with row-level security (`supabase/migrations/0001_core.sql`), not only in the pages.

| Role | Sees |
|---|---|
| Student | Their own record, their batch, their batch's teachers |
| Teacher | The batches they teach and the students in them |
| Placement | Every student; can mark a student ready for placement |
| Partner | Their own organisation's batches and students |
| Ops, super admin | Everything; can change settings |
| Signed in but not invited | Nothing |

People are invited by creating a `profile` row with their email. Their first sign-in with that email links the login to the profile.

## Database

- Migrations are numbered SQL files in `supabase/migrations/`. Each one is applied once, in order.
- `supabase/seed.sql` loads made-up sample data (example.org people only). It refuses to run if the database already has data.
- `npm run test:db` builds a throwaway local Postgres, applies the migrations and seed, and runs the access-rule tests in `supabase/tests/`. It never touches the live project. It needs Homebrew `postgresql@17`.

## Data rules

- No real student data in this repository, ever. The seed uses made-up people.
- Google Classroom is read-only: the portal never posts, changes or deletes anything there.
- Secrets live only in `.env.local` and in Vercel's environment variables.

## Test accounts and journey tests

The prototype has one made-up test account per kind of user (founder, ops,
TQC teacher, partner teacher, partner admin, partner viewer, a second
partner's admin, placement, student, and a student who completed). They use
the `demo.thequestconnect.example` domain. Their people and sample activity come from
`scripts/demo-accounts.sql`; their passwords exist only in the git-ignored
`demo-logins.local.md` / `demo-logins.local.json`. Sign in under **Test
accounts** on the login page.

Journey tests (Playwright, one file per kind of user in `e2e/`) sign in as each
test account and walk its journey:

```bash
npm run dev            # in one terminal
npm run e2e            # in another; or BASE_URL=https://mera-safar-nine.vercel.app npm run e2e
npx playwright show-report
```

The tests share the prototype database. The only thing they change is a test
contact on Panaah, which they add and then remove.

**Before real students join (pilot):** run `scripts/demo-accounts-off.sql` and
set `NEXT_PUBLIC_DEMO_LOGIN=0` in Vercel.
