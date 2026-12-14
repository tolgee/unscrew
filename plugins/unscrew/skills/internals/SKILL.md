---
name: internals
description: >
  Read before changing the unscrew system itself — the workflow script, the skills, the
  reviewers, or the review kinds. Covers what is deliberate and must not be "improved" away, and
  the mistakes this codebase has made in the past. Not needed to *run* a review; the `unscrew:this`
  skill covers that.
disable-model-invocation: false
---

# Changing the unscrew system

Read this before editing anything under the plugin. It is not about running a review — it is about
not undoing decisions that were made for a reason.

`${CLAUDE_PLUGIN_ROOT}/README.md` covers the layout: what is build output, how to rebuild, and where
reviewers and review kinds are read from. Start there if you have not seen the plugin before.

`reference/workflow-runtime.md` records what the workflow runtime allows. Empirically measured.

## Rebuild and verify

`workflow/unscrew.js` is **generated**. Edit the sources under `workflow/src/`, then:

```bash
node ${CLAUDE_PLUGIN_ROOT}/workflow/build.mjs        # concatenates meta.js + src/**/*.js
node ${CLAUDE_PLUGIN_ROOT}/workflow/verify.mjs       # runs test/cases; refuses to run against a stale build
node ${CLAUDE_PLUGIN_ROOT}/workflow/style.mjs --fix  # formats the js, the markdown and the python
```

Commit sources and the regenerated script together.

## Formatting

By a tool: **prettier** for the JS and the markdown (`.prettierrc.json`) and **ruff** for the Python
(`ruff.toml`), both pinned in `workflow/style.mjs`. `verify.mjs` runs the check and prints the
offending files; `style.mjs --fix` rewrites them. Markdown wraps at 100 rather than the 130 the code
uses, and is formatted with `embeddedLanguageFormatting` off so a code sample inside a doc stays
exactly as it was written. No need to re-wrap prose by hand — `--fix` owns it, and a hand wrap just
becomes drift the next run corrects.

A fourth gate checks line width over the js and python files only, and it is the one `--fix` cannot
repair — it prints its own hint when it fires.

## Set in stone

These are settled. Each was arrived at by something going wrong. **Do not change one without the
user saying so** — if a change seems to require it, say so and ask rather than working around it.

- **We trust the agent. We make wrong output unrepresentable, not wrong behaviour impossible.**
  Shaping what an agent _can return_ is worth real effort — a schema that admits only valid answers,
  an enum that offers only the reviewers with a live defense, a field that simply is not there when
  we do not want it. Shaping what an agent _can do_ is not: it can do anything, the edge cases are
  endless, and every guard against one of them is complexity that makes the next mistake more
  likely, because the harder a job is to understand the worse an agent performs it. So do NOT add a
  check because an agent _might_ misbehave. Give it its goal, let it get there its own way, and when
  something is seen to fail in practice, fix it by guiding the whole system toward the right
  behaviour rather than by forbidding the wrong one. This is an open system, not a dictatorship: the
  guidance is indirect. A new guard whose only justification is "what if the agent…" is the thing
  this bullet exists to stop.
- **The core flow** — agent starts the workflow through a generated wrapper, workflow reviews and
  returns all findings reported by reviewers, agent addresses them and returns defenses (if any),
  workflow addresses defenses and runs another round. This repeats until all reviewers approve. For
  optimisation, only the reviewers that didn't approve last round run first; the rest of the roster
  runs only once those approve.
- **Pings and envelopes carry no finding or defense text** — only counts, reviewer names and
  pointers. See `reference/pings-carry-no-findings.md`.
- **Reviewers override by slug; review kinds merge by slug.** Roots are any number of plugin roots →
  `user` → `project`, and precedence is fixed. Between two plugins nothing overrides: the same
  reviewer slug, or the same prose field of one kind, refuses.
- **A reviewer's `outcome` is the only thing that finishes a review.** A reviewer returns
  `approved`, `changes-requested`, `not-applicable` or `failed` (a technical problem kept it from
  reviewing). Approving while still reporting findings is normal and expected, not a contradiction.
  A full-roster round in which none returns `changes-requested` or `failed` is considered an
  approving round and ends the review once the `confirmingRounds` extra rounds on top of it have
  also come back clean. The workflow does NOT track whether findings were addressed, and approval
  never decides what is _surfaced_: a round ping names every reviewer that returned findings at all,
  and the caller triages all of them.
- **Workflow agents have no `Agent`/`Task` tool.** `claude -p` via Bash is the only route to a
  sub-agent from inside a workflow, and children spawned that way are invisible to the progress tree
  and token accounting.
- **Confirming rounds clear a reviewer's memory.** A confirming round is shown nothing but its
  accepted defenses: no notes, no prior findings, no change summaries. It is still asked to write
  notes, and they are kept, because a confirming round that fails is followed by a round that needs
  what that pass saw. Each confirming round clears memory again, so the only notes a later round
  inherits are those of the last confirming round that didn't approve.
- **There is deliberately no maximum round count.** A review that never reaches approval needs an
  active caller replying every round to keep going — a silent one ends as `no-reply` — so the caller
  is present each round and is the thing that stops it. This was considered and rejected, not
  forgotten.
- **The workflow keeps no account of defenses.** The caller sends defenses, the judge rules,
  accepted ones become files reviewers read, rejected ones go back. The workflow does NOT check
  whether a defense duplicates one already conceded, whether a ruling answers a defense that was
  sent, whether the judge ruled on everything it was handed, or whether a fix ever happened —
  nothing in this system "confirms" anything. A defense simply evaporates if the judge returns no
  ruling for it. Each of those guards was tried and removed: they defended against agent
  misbehaviour that does not occur, and each cost real complexity. The runaway case is stopped by
  the caller, which is present every round; see the no-maximum-rounds entry.
- **Reviewers defined at plugin level are generic.** They don't mention anything project specific.
- **The `unscrew` plugin ships no reviewers, kinds or categories.** Reviewer plugins do. Whoever
  does not want a reviewer ignores it for a run (`--ignore`), masks it for good (an empty spec with
  the same slug), or disables its plugin.
- **The workflow script is self-contained.** The runtime injects `args`, `agent`, `parallel`,
  `pipeline`, `phase`, `log` and nothing else: no imports, no filesystem, no environment, and
  `Date.now()` / `Math.random()` / `new Date()` throw.
- **`MODEL_RANK` (models.js) is the whole vocabulary of a reviewer's `model:` (`haiku` / `sonnet` /
  `opus` / `fable`); any other value refuses.** `--model` is not held to it: a name off the list
  becomes `config.modelOverride` (launch-args.js) and replaces the model of every agent the workflow
  starts, the relay and the judge included; a tier in the wrong case or with spaces refuses. The
  `claude -p` researcher a reviewer may delegate to is not one of those and keeps `haiku`.
- **A reviewer's own applicability call is trusted.** Whatever it returns is honoured as-is — a
  `not-applicable` verdict is counted clean/approved.
- **An agent's schema exposes EXACTLY the fields we want back — never a superset gated by prose.**
  We do not hand an agent a field and ask it to leave it blank; if a call does not want a field, the
  schema does not offer it. Build the schema per call so the option simply is not there.
- **Never restate the output schema in a prompt.** The agent is already told the schema is the
  contract, and it arrives with every `description` intact — see `reference/workflow-runtime.md`,
  which records what was probed. So a prompt never says "return a JSON object with fields X" — it
  says how to _decide_ what goes in them, and everything else lives in the schema's descriptions.
- **`const`, `enum` and `pattern` in an output schema are enforced.** Prefer them to prose: `round`
  is `const`, `reviewer` is an `enum` of the group's slugs, so a value outside the set is impossible
  rather than detected. But an `enum` guarantees _membership, not correctness_: an agent told to
  return a value outside the set picks an arbitrary allowed one rather than failing.
- **`batching > 1` accepts a real loss of reviewer independence.** Grouping is by model tier, so
  batching can place mutually-adversarial reviewers (e.g. `architecture-guardian` and
  `architecture-devils-advocate`) in ONE agent, whose single context cannot hold both opposed
  stances with genuine vigour. This severely limits thoroughness and is the reason `batching`
  defaults to `1`; it is a deliberate cost-saving trade a caller opts into. Do NOT add per-reviewer
  isolation to "protect" the adversarial pair — the limitation is accepted as the price of the
  feature.
- **The relay pins `agentType: 'general-purpose'`.** It drives the handshake with SendMessage/Bash,
  which the default subagent is not guaranteed to provide. Everything else runs under the runtime
  default.
- **`plugin.json` declares no `version`**, so the commit SHA is the version and every commit counts
  as an update.
- **The handshake wait window stays as long as the host allows — do not shrink it.** A shorter
  window multiplies the Bash calls a long wait costs, and the windows an unacked wait spends agents
  on.
- **The round ping carries only what changes per round** — the round number, this round's notices,
  the reply path and the ack path. The reply shape and the optional reply fields live in the
  `unscrew:this` skill, which the caller reads once; repeating them costs the caller's context every
  round. `ping-hygiene.test.mjs` holds that line, including that no recovery shape travels in the
  ping: a resume reads the run's own artifacts, so the caller needs to keep nothing from a ping to
  recover. The one exception is a correction ping naming an _unknown_ field: it lists the valid
  ones, because that is the only thing that lets the caller fix the field it invented.
- **A correction ping carries the error and nothing else — no round body.** The caller already has
  the round ping it answered badly; what it needs is what to fix and where to write it. A timeout
  re-ping is the opposite: it re-sends the SAME built message verbatim, because the caller may never
  have seen it.
- **Findings are queued, and the queue is cleared when the caller reads them.** Every round files
  what its reviewers found into one list. The list is rendered into a ping when one is composed, but
  emptied only once a reply comes back. So when handshake fails, those same findings stay queued and
  ride the terminal envelope instead.
- **Tests never run `claude`.** They never run actual Claude Code and never use an LLM — all agent
  behaviour is mocked. An LLM costs money and does not give the same answer twice; tests have to be
  free, fast and deterministic so a change can be verified as often as it takes.
- **Reviewing the unscrew system with itself.** Use `--kind tooling-changes --include agentic`. This
  system is developer tooling whose files are agent-facing, and the general `changes` reviewers read
  it as production code: they have repeatedly pushed this codebase to grow — more guards, more
  coverage, more handling for cases nobody hit — which is the opposite of what it needs. Also put
  "read the `internals` skill before you start" in the `--goal`, which reaches every reviewer
  verbatim. Without it the reviewers re-raise decisions this document has already settled. Launch
  with `--plugin-root <path to unscrew-opinionated-reviewers> --no-user-root` and **no**
  `--project-root`, so only that plugin's reviewers and kinds run.

## Ways to shoot yourself in the foot

Each of these has actually happened here.

- **Editing `workflow/unscrew.js`.** It is regenerated; your edit disappears at the next build, and
  `verify.mjs` fails on the drift.
- **Splitting a `meta` value across two lines to satisfy `printWidth`.** The runtime parses the meta
  literal and refuses anything that is not a literal, so joining two strings with `+` — the obvious
  way to wrap a long `description` — makes the whole script unlaunchable, and nothing fails until a
  real run. Keep every value a single literal and shorten the text instead;
  `test/cases/sources.test.mjs` holds that line.
- **Code at the top level of a fragment.** Nothing may run before `main()` — that is what makes the
  concatenation order irrelevant and lets a file be moved between directories freely. A fragment may
  declare functions, and `const`s whose initialiser reads nothing another fragment declares; a
  cross-fragment initialiser is a temporal-dead-zone crash decided by the filename sort. Both are
  caught by `test/cases/order-independence.test.mjs`, which builds the fragments in reverse.
- **Reaching for module state.** The run's state is created in `main()` and passed down. A `let` at
  the top of a fragment would be shared by every run in the process and invisible to the tests,
  which drive the compiled script directly.
- **A new file that is not `git add`-ed.** CI and the packaging test resolve paths that exist
  locally and nowhere else.
- **Cleaning `tmp/` while a review is live.** Two files there have no second copy anywhere:
  `<replyBase>.launch.json`, the only record of what a run was launched with, and the run's defenses
  directory, the only record of every concession the review has made. Delete either and that review
  cannot be resumed as itself — the sidecar's absence is refused outright, the directory's crashes
  the copy. Both are correct: **nothing here tries to survive a deleted file, and nothing should**.
  This is a note about not doing it, not a case to handle.
- **Assertions that pass vacuously.** `array.every(...)` on an empty probe array is `true`, so a
  regression that ends the run before the phase under test _passes_ the test meant to catch it. Use
  the suite's `allOf` / `noneOf`, which require evidence.
- **Asserting against the ping's standing instructions.** Every ping repeats the same standing text,
  so a bare substring match can pass whether or not the feature under test fired. Anchor to the
  emitted line (`/^REJECTED:/m`).
- **Inventing stub fields.** Every schema is `additionalProperties: false`, so the real runtime
  strips what the schema does not declare. `verify.mjs` checks stub responses against the declared
  schema for exactly this reason — do not add an `allowSchemaViolation` case without saying why the
  violation is the point.
- **Assuming which copy of the plugin is live.** A plugin may be served from the repo or a cached
  copy. Iterate by running the files directly (`verify.mjs` needs no plugin at all), and check
  rather than assume when a change has to be live in a session.

## Testing a change to the workflow

The suite drives the compiled script with stubbed globals, so a behavioural change is testable
without running a real review. Two habits worth keeping:

- **Mutation-test every new guard.** Break the code deliberately and confirm the suite goes red. A
  guard whose test passes with the guard deleted is not a test. More than one guard here was found
  to be untested that way, and more than one test was found to be asserting nothing.
- **Prefer a structural fix to a test.** Where two values must agree across files, derive one from
  the other, or keep only one of them, instead of testing that they match.
