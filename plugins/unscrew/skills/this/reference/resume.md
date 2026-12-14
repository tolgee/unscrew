# When a review dies and you want to resume it

Any run can be resumed — including one you deliberately `stopped`, and one that `approved`. Stopping
to break a deadlock and resuming afterwards keeps every accepted defense; relaunching fresh discards
them and the reviewers re-raise everything already conceded.

Resuming after `approved` restarts the approval streak at zero, so the review needs its rounds in
which every reviewer approves again, as many as on a fresh launch, before it finishes.

A generator reads the dead run's own sidecar, journal and reply files and writes a small wrapper
workflow with everything inlined; you launch that file.

Never use the Workflow tool's `resumeFromRunId` — it replays cached agents from a run whose
parameters no longer match, then silently restarts at round 1 with empty state.

## 1. Generate the wrapper

```bash
python3 ${CLAUDE_PLUGIN_ROOT}/skills/this/reference/make-workflow.py resume \
  --journal   <transcriptDir>/journal.jsonl \
  --reply-base <the dead run's replyPath, without the .json> \
  --project-root ${CLAUDE_PROJECT_DIR}/.claude
```

Pass the same root flags the run was launched with, taken from the skill that launched it: a resume
does not read them back from the sidecar, so without them it rescans the default roots. Pass
`--work-dir` only if the launch did. Without it the new wrapper goes to the scratchpad of the
session doing the resume, which is the only scratchpad that session can launch from; the dead run's
files are read from where they are. The dials are NOT accepted here — `--model`, `--model-override`,
`--approval-guidance`, `--instructions`, `--confirming-rounds`, `--batching`, `--kind`, `--include`
and `--ignore` are launch-only, and they come back from the sidecar instead.

`--journal` and `--reply-base` name **the run you are resuming** — the most recent one, whatever
came before it. However many times this review has already died, you only ever name the latest run.

It prints one JSON line. Check `plugins` and `roots` the way a launch does. The roots are rescanned
exactly as on a fresh launch, so the resumed run reviews against the reviewers that exist now, and
that rescan can change which reviewers run. **Record the new `replyPath` and `defensesPath` in your
notes file**.

Do not hand-edit the file it writes.

## 2. Launch it

```
{ scriptPath: "<the `out` path it printed>" }
```

No `args`. From then on the review behaves exactly as a fresh launch: same round pings, and
`read-journal.py` reads the **new** run's `<transcriptDir>/journal.jsonl` as usual.

## What the generator reads, and what it asks you for

| It reads                          | To recover                                                |
| --------------------------------- | --------------------------------------------------------- |
| `<replyBase>.launch.json`         | the goal, the target, the kind, the selection, every dial |
| its own location                  | the workflow script                                       |
| the journal                       | the round to continue at, and who still had open findings |
| the dead run's defenses directory | every defense accepted so far, copied into a fresh one    |
| the reply files                   | any `goal`/`target` you repointed to mid-run              |
| the config roots                  | the reviewers that run, rescanned                         |

`--add-reviewers` and `--drop-reviewers` change which reviewers run. Each takes reviewers or
categories, comma-separated, and names only the change: every other reviewer the run had stays. This
is how a reviewer leaves or joins a review that is already running — stop the review, then resume it
with the change. They edit the run's `--include` and `--ignore` lists by the names you give, and
ignore still wins: to bring back one reviewer of a category the launch ignored, add the category and
drop the members you do not want. An added reviewer first runs when all reviewers next run, which is
not always the resumed round.

`--goal` and `--target` are there for the case where you genuinely want to change them on resume —
not to restate what the run already had. `--caller-agent` is there because the resumed review
carries `callerAgent` from the dead run, and if that run was launched by a different agent it would
ping that agent instead of you, so **if the agent resuming is not the one that launched, put your
name here**.

If the sidecar is missing the resume is refused, because nothing else on disk records what the run
was reviewing.

## What does not survive

The review continues as if uninterrupted, but it is a fresh process. The approval streak restarts,
and **only accepted defenses are carried** — an acceptance is permanent for the rest of the review,
but a defense that was rejected, or still awaiting a ruling when the run died, is not queued for a
new ruling. If you still stand by one, send it again in your first reply after resuming; a fresh
judge sees it, and can rule differently from the one that would have.

Reviewer continuity is also lost: the notes each reviewer wrote for its next-round self, the
findings it last raised, and any change summaries not yet delivered. The resumed reviewers read the
work cold on their first round. Nothing is needed from you — that is the cost of the death, not
something to retype — but a `changeSummary` on your first reply after resuming is worth more than
usual.

## Locating the journal when you lost the pointer

If you no longer have `<transcriptDir>` but still have the `runId`:
`ls -dt ~/.claude/projects/*/*/subagents/workflows/<runId>/journal.jsonl`. If a compaction lost the
`runId` too, `ls -dt ~/.claude/projects/*/*/subagents/workflows/*/journal.jsonl | head -1` is the
most-recently-written workflow journal — this run when a single review is live, but ambiguous if
several run at once.
