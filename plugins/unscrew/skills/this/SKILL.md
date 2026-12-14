---
name: this
description: >
  Review a piece of work with the unscrew review system: a team of reviewers reports what it finds
  and you fix or defend each finding, round after round, until every reviewer approves. Follow this
  when the user asks for an unscrew review, says "unscrew this", or asks you to review something
  thoroughly.
disable-model-invocation: false
---

# unscrew:this

A review of a piece of work by a team of independent reviewers, before you adopt it. A workflow runs
the reviewers; you apply fixes and write defenses each round.

Read on demand:

- `reference/rigour-options.md` — the dials that set how the review behaves, read when something
  asks you to change them.
- `reference/envelope/<status>.md` — **when the review ends**, read the one file matching the
  envelope's `status` (e.g. `approved.md`, `no-reply.md`); no need to read the others. If you got a
  bare task-failure with no envelope at all, read `reference/envelope/no-envelope.md`.
- `reference/resume.md` — read it **when you decide to resume the review, or to add or drop
  reviewers in a review that is already running**. Resuming is the same generate-then-launch flow as
  §1 (`reference/make-workflow.py resume`): it reads the dead run's own files, so you restate
  nothing and every accepted defense survives. Never use the Workflow tool's `resumeFromRunId`
  (resume.md says why).
- `reference/review-kinds.md` — read it when you want to add or change a kind.

To change the review system itself rather than run it, use the **`internals`** skill instead.

## Choosing the reviewers

A **kind** (`review-kinds/<slug>.json` in a config root) describes a sort of work and lists the
reviewers that review it. Reviewers also declare **categories**, plain names that group them. Kinds
and reviewers come from the reviewer plugins enabled alongside this one and from the user's and the
repository's `.claude`. See them with:

```bash
python3 ${CLAUDE_PLUGIN_ROOT}/skills/this/reference/make-workflow.py list --project-root ${CLAUDE_PROJECT_DIR}/.claude
```

Choosing is two steps. The kind gives the reviewers every work of that sort gets. The rest are
specific and run only when you name them: the reviewers listed under `uncategorised`, and the
categories that the kind you chose does not list. Read their descriptions against what this work
touches and include every reviewer that matches, or a whole category when most of it does. Leave out
what the work does not touch: each included reviewer runs every time all reviewers run.

- `--kind` — the kind whose description fits the work. Optional and without a default: with no kind,
  reviewers know only what `--target` and `--instructions` tell them, and the approval guidance is
  `--approval-guidance` or none.
- `--include` — the specific reviewers and categories this work calls for, comma-separated; `*` is
  every reviewer. Say in `--target` what about this work calls for them.
- `--ignore` — reviewers or categories not worth their wait on this run. It wins over the kind and
  `--include`.

## 1. Launch it — once

You never call the workflow directly. A generator reads the config roots — which reviewers and
review kinds are on disk — mints the run's paths and writes a small wrapper workflow with all of it
inlined, because the workflow script itself has no filesystem at all. Run it:

```bash
python3 ${CLAUDE_PLUGIN_ROOT}/skills/this/reference/make-workflow.py launch \
  --goal        "…" \
  --target      "…" \
  --kind <kind> \
  --include     <the specific reviewers and categories this work calls for> \
  --project-root ${CLAUDE_PROJECT_DIR}/.claude \
  --model <your-model> \
  --caller-agent <your-agent-address>
```

- `--goal` — the task intent, in one or two sentences.
- `--target` — where to find the work, **and how to obtain it**. An absolute path for a file-shaped
  target such as a plan; an absolute path plus the command that produces the diff for a set of
  changes. Reviewers do not assume the current working directory is the right place, and the work
  may be a worktree or a directory holding several independent repositories — say which. The kind
  describes only what sort of thing is under review, so anything specific to _this_ work belongs
  here. Never pass inline text — for a plan, write it to a file and pass that path. For example:
  `--target "The work is in /abs/path/to/repo. Look at any uncommitted changes plus \`git diff
  origin/main...HEAD\`."`

  **Make sure your own fixes of findings won't render the target stale** — You edit the work every
  round, so a claim that is true at launch ("everything under review is committed") is false by the
  second round. Describe where the work lives in a form that survives your edits — name the commits
  _and_ the uncommitted tree, and say which one is authoritative. You own keeping the target true,
  through the `target` reply field in §3.

- `--kind`, `--include` — as chosen in §"Choosing the reviewers". Leave `--include` out when nothing
  specific matches the work.
- `--project-root` — the repository's `.claude`. Reviewers and kinds are read from it. Pass it even
  if that directory does not exist yet. Drop it when there is no repository at all or when you are
  told to review against the plugins' reviewers alone.
- `--work-dir` — where the run's files go. **Omit it** and they go to this session's scratchpad,
  outside the repository. Pass it when the project's instructions say where temporary files belong,
  as `<that directory>/unscrew`, or when the generator reports that it could not find the
  scratchpad. It has to be inside the working directory or a directory the session has added: the
  Workflow tool refuses a wrapper anywhere else.
- `--model` — the reviewer model **ceiling** (`haiku`, `sonnet`, `opus`, or `fable`); each reviewer
  is capped to it. **Set this to your own running model tier**, or to whatever the user asked for.
  **If unsure, omit it** (defaults to `opus`).
- `--model-override` — any model name, not checked. Every agent the workflow starts runs on it,
  whatever its own `model:` and `--model` say. **Omit it** unless the user asked for a model that is
  not one of the `--model` tiers.
- `--caller-agent` — the agent every round ping is addressed to: exactly what you would pass as
  `SendMessage`'s `to` **to message yourself**. If you are the session's top-level agent that is
  `main`.

It prints one JSON line. Check that `plugins` names every reviewer plugin you expect — one missing
there is not enabled in this session, and its kinds and reviewers are absent — and that `roots`
holds each root you expect with the kind and spec counts you expect — `masked` lists the reviewers a
higher root masked, which never run and are reported nowhere else. Then **start your notes file at
`notesPath`** — §"Keep a notes file" says what goes in it. Do not hand-edit the file it writes.

### Overrides

Everything else has a default and you pass none of it unless the user asked.

- `--approval-guidance`, `--confirming-rounds`, `--batching` — **omit all three** unless the user
  asked for something else; the defaults suit almost everything. See `reference/rigour-options.md`.
- `--instructions` — what reviewers are told about this sort of work, in place of the kind's
  `instructions`.
- `--no-user-root`, `--plugin-root`, `--user-root`, `--script`, `--reply-path`, `--out` — for when
  you are told exactly where something is, or told to leave a root out.

Then launch **that file** with the **Workflow** tool:

```
{ scriptPath: "<the `out` path it printed>" }
```

The tool returns immediately with a **`runId`** and the run's transcript directory — **both go in
your notes file**; you need them every round. Tell the user the review has started:

```
**Review started:** <what is under review>
**Reviewers:** <the kind, and the reviewers you added and why>

Each round the reviewers read the work, and I fix or defend each finding. The review ends when
every reviewer approves. It takes a while and uses many tokens. You can keep talking to me, and
you can tell me to stop the review at any time.
```

Then **end your turn**. Do not poll, do not sit in a wait loop: the workflow pings you.

Two different signals reach you. Each **round** arrives as a `SendMessage` ping you must answer. The
**end** arrives differently: the terminal envelope is the workflow's return value, delivered by the
runtime's task-completion notification. So a round with no ping and instead a "task completed"
notification carrying the envelope means the review is over — read its `status` and act on it. You
never write a reply file for the terminal envelope.

## 2. Each round: read the ping, read the journal

Each round arrives as a `SendMessage` ping reading `UNSCREW ROUND N — …`. Do what it says, starting
with the `touch` ack it names, before any other work.

- **Ack every ping.** Until that file exists the review keeps re-pinging you; the moment it does,
  the review waits quietly for as long as you need. Only the **first** ping of a run has a deadline
  — that ping states it — after which the review concludes the channel is dead and stops.
- **A ping naming a reply path you have already answered is a duplicate** — ack once, reply once per
  path. A ping naming a **new** path (a correction after an unusable reply) is a fresh request: it
  has its own ack file and needs its own reply.

The results are **not** in the ping — read them from the run's journal with the bundled parser:

```bash
python3 ${CLAUDE_PLUGIN_ROOT}/skills/this/reference/read-journal.py <transcriptDir>/journal.jsonl <N>
```

It prints `{ "counts": …, "verdicts": {reviewer → verdict}, "rulings": {reviewer → [decisions]} }`
for round `<N>`. `counts` holds how many reviewers ran (`reviewers`), how many returned each outcome
(`approved`, `changesRequested`, `notApplicable`, `failed`, `unreadable`) and the total of their
`findings` — it is what your decisions have to add up to. Findings arrive from approving reviewers
too, so `findings` is not bounded by `changesRequested`.

Run the parser once per round the `FINDINGS:` line names, not just the round in the ping's banner.

`--history` in place of `<N>` prints the same counts for **every** round the journal holds, oldest
first. Use it to rebuild the rounds line in §3 when you no longer have its numbers. It leaves out a
round that never ran review, and it only sees **this** run: rounds from before a resume are in the
dead run's journal.

If you no longer have `<transcriptDir>` or `runId` (e.g. a compaction lost them),
`reference/resume.md` has the commands for locating the journal.

A round in which any defense was **rejected** doesn't run review and just returns the rejections.

## 3. Each round: fix, defend, reply

For **every** finding, decide — including the ones an approving reviewer raised. Those are not
lesser findings: approving means the reviewer would not hold the round open, which is a different
question from whether the finding is worth acting on.

- **Fix** it — change the work.
- **Defend** it — write a clear, specific justification for why the current approach is correct.
  Vague defenses get rejected, which costs a whole round in which nothing is reviewed.
- **Already gone** — the finding will not be there the next time a reviewer looks, so there is
  nothing to fix or defend.

You are the one who has to decide. Use the context you have to determine whether the finding should
be addressed and how. If you're not running autonomously and don't have enough context to decide,
ask the user for context. If you apply a fix for a finding that doesn't really need fixing (e.g.,
fixing every possible failure mode of a developer tool, or changing the behaviour of a feature in a
way that wasn't intended), you'll waste time on a solution that will need to be rewritten anyway. If
you don't apply a fix for something that would genuinely make the whole solution better, you are
delivering a worse solution for no reason.

Rather than asking the user immediately, you can make a decision yourself and ask the user later. If
you go that route, pick a path and act as if you made that decision — defend or fix the finding, and
note the open question down. The status block below carries those questions every round, so the user
can break in mid-review with an answer.

Before you write the reply file, read back every file you touched this round with the Read tool (not
`grep`/`cat`) and fix what you find: a slip you leave in costs the reviewers a whole round.

Re-read the target in the same breath, every round. If this round moved the work, or falsified
anything the target says about it, resend `target` — reviewers are handed it verbatim and have no
way to notice it went stale.

Then write the reply file at the path the ping named. **Write it atomically** — temp file plus `mv`,
never truncate-then-write. The shape is:

```json
{ "action": "continue", "newDefenses": [{ "reviewer": "", "findingTitle": "", "finding": "", "defense": "" }] }
```

or `{"action":"stop"}` to end the review.

`findingTitle` is the finding's `title`, copied **verbatim**; `finding` is its `detail`, copied the
same way and left out when the finding carried none; `defense` is your justification. Include
**only** the findings you defended this round — not the ones you fixed, and never ones already
accepted. Empty `newDefenses` is normal on a round where you only fixed things.

Stop the review early when you and a reviewer are deadlocked and the user needs to break the tie —
and say so to the user. Reviewers reporting that the work is missing, stale, or not what the brief
describes are usually seeing a stale target. Repoint it and carry on.

### Taking back a defense

Every defense a judge accepts is written to a file under `<defensesPath>/<reviewer-slug>/`, and the
reviewer treats what it reads there as settled. You are allowed **one** operation on that directory:
**delete a file** whose concession your own later changes have invalidated — you rewrote the code
the defense argued about, and the reviewer should be free to look at it again. Note the deletion in
your notes file; nothing else records it.

Never create or edit a file there. A defense enters that directory only by a judge accepting it.

### Optional reply fields

A `continue` may also carry optional override fields:

- **`changeSummary`** — what you changed this round: which files, which parts of the plan. Each
  reviewer sees it the next time it runs, so a reviewer that sat out several rounds gets every
  summary written since it last looked. Worth writing on any round where you actually edited
  something: without it a reviewer re-reads the work with no idea which of its findings you acted
  on. It describes the work, not the reviewers — do not use it to argue a finding, which is what
  `newDefenses` is for.
- **`target`** / **`goal`** — repoint the target whenever the work moved or the target stopped
  describing it truthfully. Not a nicety: the round your own fixes falsify it, resending it is the
  difference between reviewers reading your work and reviewers reading something else. Restate the
  goal the same way when the goal moved.
- **`runAllReviewers`** — run every reviewer next round instead of just the ones with open findings.
  All reviewers run anyway once those approve, so set this only when getting their approval would
  mean approving the wrong thing: you reworked a large part of the work, or enough has changed
  across rounds that a look from every reviewer beats finishing with whoever is still open. Or when
  the user asks. A handful of small fixes does not need it, however many files they touch.

### The status message

After you reply, write a short summary of what you did this round, then the status block below.
Every list in it covers **the whole review so far**, not just this round's news, so the last round's
status alone tells the user everything that happened. A round in which all reviewers ran usually
brings more findings than the one before it. Leave out issues you both introduced and fixed during
the review, unless asked.

Where each number comes from:

- The first line uses the `counts` of the round in the ping's banner. **reviewers that ran** is
  `reviewers`; the total it is "of" is in the ping's `REVIEWERS:` line.
- **approved** is `approved` plus `notApplicable`: both let the review finish.
- **findings** is `findings`. The fixed, defended and already-gone numbers add up to it, over every
  round the ping's `FINDINGS:` line names.
- After a round that ran no review, the first line says so and has no counts:
  `**Review round 4** — no review ran: 1 defense rejected.`
- **Rounds** has one entry per round `read-journal.py --history` returns, oldest first, so a round
  that ran no review has none. An entry is that round's `findings`, then approved "of" its
  `reviewers`.

```
**Review round 3** — 7 of 7 reviewers ran, 2 approved. 8 findings: 6 fixed, 1 defended, 1 already gone.

<Short summary of round 3>

**Review so far**
**Rounds:** 1: 12 findings, 5 of 7 approved · 2: 2 findings, 1 of 2 approved · 3: 8 findings, 2 of 7 approved
**Behavioural changes:**
- <list of behavioural changes>
**Issues fixed:**
- <list of issues fixed>
**Defended:**
- <finding, and in a few words why the work stays as it is>
**Open questions:**
- <list of open questions for user>
```

Then **end your turn** again. The next ping comes when the round finishes.

### Requests that arrive mid-round

Between your reply and the next ping, the reviewers are reading the work. If anyone — the user or
anything else — asks for a change in that window, defer it: say you will do it once the round comes
back, and apply it when the next ping arrives, alongside that round's fixes.

### Keep a notes file

The `notesPath` the generator printed. **Write the `runId`, `transcriptDir`, `replyPath` and
`defensesPath` into it at launch**, then append every defense you write verbatim, each round's
decisions, any defense file you deleted, anything deferred, and any detail you deliberately kept out
of the work. This file is the record of the review.

- **Behavioural changes, issues fixed, defended findings and open questions** — appended every
  round, never rewritten. These are yours; nothing else records them, and after a compaction this
  file is where they live. When you later fix a finding you had defended, append it under issues
  fixed and say it was defended before.
- **The rounds line**, extended by one entry each round. Its counts can always be recomputed with
  `read-journal.py --history`, but a resume starts a fresh journal, so the entries from before a
  resume survive only here.

## 4. Closing summary

When the review has finished, summarise it for the user from your notes file. Several reviews of one
piece of work summarise together. N is the envelope's `approvedReviewers` plus
`notApplicableReviewers`, and R is its `round`.

```
**Review finished:** <approved by N reviewers after R rounds | stopped in round R | ended early in round R: the status and why>

**Behavioural changes:**
**Issues fixed:**
**Defended:**
**Open questions:**
```
