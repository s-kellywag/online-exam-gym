# Online Exam Gym

> **About this repo:** a de-identified, generally adoptable version of a trainer built for its author's own online exams. Course notes, exam papers and school material are replaced with a sample statistics subject written from scratch, and the exam format and subject are configurable so anyone can adopt it with their own notes.

Turn your own notes into timed, marked practice for exams with short written answers. You give it your
notes and an exam format; it gives you a bank of questions in four types (true / false / uncertain,
quote analysis, short essay, calculation), each with a model answer and marking points. You practice in
untimed drills or timed mocks, mark yourself against the points (or let Claude suggest the marks), and
see your score by topic. Mocks never repeat a question you have already seen, missed questions come back
after 1, 3 and 7 days, and every keystroke is saved on the server.

It is for anyone facing a closed-book exam where the answer box is small and the marks go to the right
verdict plus one clear mechanism. It ships with a sample subject (introductory statistics) written from
scratch, so it runs with no setup and no API key.

![A timed mock in progress](docs/screenshots/02-timed-mock.png)

| Score by topic after a mock | Marking points with the model answer |
|---|---|
| ![Score by topic](docs/screenshots/04-score-by-topic.png) | ![Marking points](docs/screenshots/03-marking-points.png) |

More screenshots: [home](docs/screenshots/01-home.png), [home after two mocks, with the "generate
more" refusal](docs/screenshots/05-home-after-mocks.png), [a drill](docs/screenshots/06-drill.png).
All were taken from the sample subject in self-mark mode (no API key), at 1166 px wide, with headless
Chromium.

## Quick start

Needs Node.js 24 or later. No database server, no account, no key.

```bash
git clone <this repo> online-exam-gym
cd online-exam-gym
npm ci
npm run build
npm start            # http://localhost:3000 (PORT=3001 npm start if 3000 is taken)
```

That runs the sample statistics bank in **self-mark mode**: after each answer you press **Check**, read
the model answer, and tick the marking points you made. Answers are stored in `.data/trainer.db`
(SQLite) on the machine running the server.

To turn on Claude grading and question generation, copy `.env.example` to `.env.local` and set
`ANTHROPIC_API_KEY` (never commit it). Restart the server; a **Grade with Claude** button appears on
each marked question.

Checks:

```bash
npm test             # 48 tests: validator, memory rules, stores, mocked Claude API, CLI
npm run typecheck
npx gym validate sample/statistics
```

## Bring your own course

1. **Make a subject folder** (for example `courses/my-course/`) with your notes: Markdown, plain text or
   a PDF you own.
2. **Write `exam.yaml`**. Copy `sample/statistics/exam.yaml` and change the title, the answer box
   (`answer_chars`, default 500), the mock length and question mix (for example 3 `tfu` + 10 `quote`),
   and your topics with weights.
3. **Generate a bank** (needs `ANTHROPIC_API_KEY`):

   ```bash
   npx gym generate --notes courses/my-course/notes.md --exam courses/my-course/exam.yaml
   ```

   It writes one file per type into `courses/my-course/bank/`, for example `tfu.202612101830.json`, then
   validates the whole folder. A file the validator refuses is renamed `_rejected-*.json` (the app
   ignores it) so you can fix it by hand. Use `--type quote --count 5` to top up one type.
4. **Review the bank.** It is plain JSON in your repo, not hidden state. Check each model answer against
   your notes (every item carries a `source` such as `notes.md#confidence-intervals`), fix what is wrong,
   delete what you do not want, then run `npx gym validate courses/my-course`.
5. **Practice**: `SUBJECT_DIR=courses/my-course npm start`.

You can also write items by hand; the format is in `src/lib/bank.ts`. The validator refuses a bank with
a duplicate id (across files), a model answer longer than the box, a true / false / uncertain item with
no verdict, a calculation without an answer and a tolerance, a missing source reference, fewer than 3 or
more than 6 marking points, an unknown topic, or a quote excerpt not labeled `fictional excerpt` or
`public domain: <source>`.

### Item types

| Type | The learner gives | Marked on |
|---|---|---|
| `tfu` | True, False or Uncertain, plus a justification | the verdict (key or `alsoAccept`) and the marking points |
| `quote` | an analysis of a short news-style excerpt (invented and labeled, or public domain) | the verdict if the item has one, and the marking points |
| `essay` | a short essay within the box | the marking points |
| `calc` | a number and a written interpretation line | the number (within `tolerance`) as one point, and the marking points |

Model answers follow a "verdict + one mechanism" style: lead with the answer, then the single mechanism
that decides it, in fewer characters than the box.

## Architecture

```mermaid
flowchart LR
  subgraph Subject folder
    N[notes.md / .pdf] --> G
    Y[exam.yaml] --> G
    G["gym generate<br/>(Claude API)"] --> B[bank/*.json]
    B --> V{validator}
    Y --> V
  end
  V -- refused --> R[_rejected-*.json<br/>fix by hand]
  V -- ok --> APP
  subgraph Next.js app
    APP[Pages: home, drill, mock] -- server actions --> ACT[actions.ts]
    ACT --> MEM[memory rules<br/>unseen-only mocks,<br/>1-3-7 day review]
    ACT --> GR["grade.ts<br/>(Claude API, optional)"]
    ACT --> ST[(Store adapter)]
  end
  ST --> SQL[(SQLite file<br/>default)]
  ST -.-> SB[(Supabase + RLS<br/>optional)]
  APP <-- "autosave every keystroke" --> ACT
```

- `src/lib/bank.ts`: item and exam schemas (zod) and the validator.
- `src/lib/trainer.ts`: answers, marking, score by topic, the autosave payload checks.
- `src/lib/memory.ts`: mock drawing (unseen items only, topic weights), drills, spaced review.
- `src/lib/store/`: the storage interface, the SQLite store (Node's built-in `node:sqlite`, so nothing
  to compile) and the Supabase adapter. Migration: `supabase/migrations/`.
- `src/lib/claude/`: `generate.ts` and `grade.ts`. Only server actions and the CLI import them; the key
  is read from `ANTHROPIC_API_KEY` on the server and never sent to the browser.
- `src/components/useAutosave.ts`: debounced autosave (700 ms) with retry and backoff; flushes when the
  tab is hidden or closed, and warns before leaving with unsaved edits.
- `cli/gym.ts`: `gym validate` and `gym generate`.

### Claude API use

Both calls use `claude-opus-5-5` (override with `GYM_MODEL`), structured outputs through the SDK's zod
helper, and server-side fallback on a policy decline.

- **Generate**: one request per batch of up to 4 items of one type. The notes go in as a document block
  marked for prompt caching, so later batches reuse them. Effort `high`. The prompt asks for items that
  test only what the notes teach, a model answer that fits the box, 3 to 6 marking points, a source
  reference, and invented excerpts with no real people or organizations.
- **Grade**: the rubric (question, marking points, model answer) goes in as JSON and the learner's
  answer as data in its own tag. The grader is told to mark like a strict examiner and to quote the
  learner's words for each point met. Effort `medium`. The code then checks the reply: a point counts as
  met only if its quote really appears in the answer; the verdict and the calculation's number are
  checked in code against the key, not by the model; a refusal or an unreadable reply is an error, never
  a grade. The grade only suggests ticks; you can change every one.

## Memory rules

- **Mocks never reuse a seen item.** Starting a mock or a drill records its items as seen, in the same
  database transaction that creates the session, before any question is shown.
- **A loss of answers never re-opens seen items.** The seen log is separate from the answers. Clearing
  answers, a crash mid-mock or a lost session leaves it intact, so the next mock is still drawn only from
  unseen items. (Tested: `src/lib/memory.test.ts`.)
- **If the unseen pool is too small for the mix, the app refuses** and says which type is short:
  "Not enough unseen questions for this mock (quote analysis: 3 unseen, the mix needs 4). Mocks never
  repeat a question you have seen. Generate more questions from your notes (npx gym generate), or lower
  the mix in exam.yaml."
- **Spaced review.** When you save a marked mock or drill, every question without full marks is
  scheduled for review in 1 day. Full marks on a review moves it to 3 days, then 7, then it retires; a
  miss starts the ladder again. Due reviews come first in drills and start blank, with your earlier
  attempt shown under the model answer.
- **Answers live on the server.** Every keystroke autosaves to the server store. Until the server
  confirms an edit, the browser keeps it in a small outbox in `localStorage` so a dropped connection
  cannot lose it; the outbox entry is deleted as soon as the server confirms. The browser is never the
  only store of an answer you have already saved. Answers survive a server restart (tested in
  `src/lib/store/sqlite.test.ts`).

## How Claude built it

This started as one EMBA student's exam trainer, built with Claude Code across a course whose exams are
online and timed, with short written answers and at most an official formula sheet. Claude agents marked
her practice mocks and wrote fresh questions on her weak spots, and a weekly agent added new questions on
each week's classes. The two memory rules above (answers kept on the server, mocks that never repeat a seen
question) came from using it.

This open version was generalized from that tool with Claude Code, in one day, working from a written
spec:

- **Claude Code** ported the answer, autosave and storage logic from the earlier app, removed everything
  course-specific, and wrote the item types, validator, memory rules, SQLite and Supabase stores, CLI,
  pages and tests. The build agent took the screenshots in headless Chromium (that script is not part of
  this repo); that answers survive a restart is covered by `src/lib/store/sqlite.test.ts`.
- **The Claude API** (with the `claude-api` skill supplying current model IDs and parameters) is used by
  the app itself for generating and grading. No API key was available in the build environment, so the
  live calls were **not** made during this build; the request and response shapes are covered by tests
  against a mocked client.
- **The sample subject** (notes and 40 items) was written by the Claude Code agent, following the same
  rules the `generate` prompt gives the API. A **second Claude agent** then reviewed the 40 questions,
  and the problems it found were fixed before the owner read it.
- **A human decided** the design: a generic builder rather than a course tool, the memory rules, the
  "verdict + one mechanism" answer style, the honesty statement on the results screen, and that no
  course material, exam or name from the original course is included.

## Configure it for your own use

All settings are optional environment variables (see `.env.example`):

| Variable | Default | What it does |
|---|---|---|
| `ANTHROPIC_API_KEY` | (none) | Turns on "Grade with Claude" and `gym generate`. Without it the app is self-mark only. |
| `GYM_MODEL` | `claude-opus-5-5` | Model for generating and grading. |
| `SUBJECT_DIR` | `sample/statistics` | Folder holding `exam.yaml` and `bank/`. |
| `STORE` | `sqlite` | `sqlite` or `supabase`. |
| `GYM_DB` | `.data/trainer.db` | SQLite file. |
| `GYM_TIMEZONE` | server's zone | Time zone that decides "today" for spaced review. |

### Multi-user with Supabase

`supabase/migrations/20260101000001_trainer.sql` creates the four tables with row-level security (each
learner reads and writes only their own rows; no aggregate view), row caps, and a function that starts a
session and records its items as seen in one transaction. `src/lib/store/supabase.ts` implements the
store against a Supabase client **already signed in as the learner**. The app has no sign-in screen, so
`STORE=supabase` stops with an explanation: to use it, add sign-in and construct a `SupabaseStore` per
request from the learner's session. Never construct it with a service-role key.

## Limits and known issues

**LLM grading is a study aid, not an official grade. It can be wrong or inconsistent; check its reasons
against the model answer and your notes.** The same statement is shown on the results screen.

- Generated items can be wrong. The validator checks structure, not truth: review every item against
  your notes before you rely on it.
- The live Claude API calls were not exercised in this build (no key in the build environment); only
  mocked tests cover them.
- Self-marking is only as honest as the person ticking.
- The Supabase adapter and migration are tested against a fake client, not a live project, and need a
  sign-in flow you add yourself.
- Single user by default: the SQLite store has no accounts. Anyone who can reach the server sees the
  same answers, so run it locally.
- A calculation answer must be typed as a plain number in the unit the question asks for ("16.2", not
  "0.162" for a percentage).
- Spaced review counts calendar days in one time zone (`GYM_TIMEZONE`).
- When the unseen pool runs out, the app tells you to run `npx gym generate`; it does not generate from
  inside the app (generation is a deliberate step, followed by your review of the new items).
- The timed mock is locked in the browser, not on the server: model answers and marking points are sent
  to the page with the questions and shown only after you submit, and the server accepts edits after the
  timer ends. Fine for self-study; not a proctored exam.
- No GIF of the full flow yet; the screenshots show each step.

## License

Code: MIT (`LICENSE`). Sample content in `sample/`: CC BY 4.0 (`sample/LICENSE`).
