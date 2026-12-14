async function runRound(run) {
  run.round++

  const { rejected, acceptedCount, crashed } = await judge(run)
  if (rejected.length || crashed.length) return await reportBlockedByDefenses(run, rejected, acceptedCount, crashed)
  if (acceptedCount) log(`Round ${run.round}: all ${acceptedCount} new defense(s) accepted. Proceeding to review.`)

  phase('Review')
  const pass = partitionRoster(run, { runAllReviewers: Run.takeRunAllReviewers(run) })
  const { verdicts, ranPriorityOnly } = await collectVerdicts(run, pass)
  Run.recordUnreported(run, verdicts)

  const open = verdicts.filter(Verdicts.isOpen)
  if (!open.length) {
    Run.recordProgress(run, true)
    return await Approval.settleApproval(run, verdicts)
  }

  const crashedReviewers = open.filter((v) => v.agentFailed).map((v) => v.reviewer)
  const madeProgress = acceptedCount > 0 || verdicts.some((v) => !Verdicts.isOpen(v) && pass.priorityNames.has(v.reviewer))
  const nothingButCrashesLeft = crashedReviewers.length === open.length
  const stalled = nothingButCrashesLeft && !madeProgress
  // Must stay above the nothingButCrashesLeft return below, or a roster that crashes every round runs
  // forever with no envelope.
  Run.recordProgress(run, !stalled)
  if (Run.isStuckTooLong(run)) {
    return Envelope.stuck(
      run,
      'review agents crashed with no progress for too many rounds',
      crashedReviewers,
      repeatedCrashAction(crashedReviewers, run.config.modelOverride)
    )
  }
  if (nothingButCrashesLeft) {
    logCrashOnlyRound(run, crashedReviewers)
    return null
  }

  run.approvalStreak = 0
  return await handBackFindings(run, { open, crashedReviewers, ranPriorityOnly, pass })
}

async function reportBlockedByDefenses(run, rejected, acceptedCount, crashed) {
  const headline =
    `${rejected.length} defense(s) rejected` +
    (crashed.length ? `, ${crashed.length} judge(s) crashed` : '') +
    ' — no review ran this round.'
  log(`Round ${run.round}: ${headline} (${acceptedCount} accepted)`)

  // No-progress covers both arms; counting only crashes would let a caller re-defend forever.
  Run.recordProgress(run, acceptedCount > 0)
  if (Run.isStuckTooLong(run)) {
    return Envelope.stuck(
      run,
      rejected.length
        ? 'defenses were rejected with nothing accepted for too many rounds — no review has run'
        : 'judges crashed with no progress for too many rounds',
      [...new Set([...crashed.map((c) => c.reviewer), ...rejected.map((d) => d.reviewer)])],
      crashed.length ? modelOverrideHint(run.config.modelOverride) : undefined
    )
  }

  if (rejected.length) Notices.rejected(run, rejected)
  if (crashed.length) Notices.crashedJudge(run, crashed)
  return await askCallerWhatToDo(run, headline)
}

function partitionRoster(run, { runAllReviewers }) {
  const priority = []
  const rest = []
  for (const item of run.config.roster) {
    const bucket = !runAllReviewers && Run.hadOpenFindings(run, item) ? priority : rest
    bucket.push(item)
  }
  if (runAllReviewers) {
    log(
      `Round ${run.round}: the author asked for all reviewers — running all ${run.config.roster.length}, not only the ` +
        `ones with open findings.`
    )
  }
  if (priority.length) {
    log(
      `Round ${run.round}: re-running ${priority.length} reviewer(s) that had open findings last round ` +
        `first: ${priority.map((item) => item.name).join(', ')}.`
    )
  }
  return { priority, rest, runAllReviewers, priorityNames: new Set(priority.map((item) => item.name)) }
}

const RECHECK_PASS = 'recheck'

async function collectVerdicts(run, pass) {
  const { priority, rest, runAllReviewers } = pass
  const priorityVerdicts = await runReviewers(run, priority, RECHECK_PASS)
  const stillOpen = priorityVerdicts.filter(Verdicts.isOpen)
  if (stillOpen.length) {
    log(`Round ${run.round}: ${stillOpen.length} reviewer(s) still have open findings — the other ${rest.length} do not run yet.`)
    return { verdicts: priorityVerdicts, ranPriorityOnly: true }
  }

  if (priority.length)
    log(`Round ${run.round}: the reviewers with open findings approved — running the other ${rest.length} reviewer(s).`)
  const verdicts = [...priorityVerdicts, ...(await runReviewers(run, rest, restPassLabel(run, runAllReviewers)))]
  return { verdicts, ranPriorityOnly: false }
}

function restPassLabel(run, runAllReviewers) {
  if (runAllReviewers) return 'all'
  if (run.round !== run.config.startRound) return 'rest'
  return run.config.resume ? 'resumed' : 'initial'
}

function repeatedCrashAction(crashedReviewers, modelOverride) {
  if (!crashedReviewers.length) return undefined
  return (
    `${crashedReviewers.join(', ')} crashed on every attempt for several rounds — a repeated crash is usually ` +
    `a broken reviewer spec, not a transient failure. Inspect or remove ` +
    `${crashedReviewers.length > 1 ? 'those reviewers' : 'that reviewer'} from the review kind before resuming; ` +
    `a blind resume hits the same wall.` +
    (modelOverride ? ` ${modelOverrideHint(modelOverride)}` : '')
  )
}

function modelOverrideHint(modelOverride) {
  if (!modelOverride) return undefined
  return `Every agent ran on \`--model ${modelOverride}\`, which is not a known tier — check that model name first.`
}

function logCrashOnlyRound(run, crashedReviewers) {
  log(
    `Round ${run.round}: the only open verdicts are ${crashedReviewers.length} crashed agent(s) ` +
      `(${crashedReviewers.join(', ')}) — re-running them next round rather than asking the caller for something it cannot fix.`
  )
}

async function handBackFindings(run, { open, crashedReviewers, ranPriorityOnly, pass }) {
  Notices.whichReviewersRan(run, {
    ranPriorityOnly,
    priorityCount: pass.priority.length,
    restCount: pass.rest.length,
  })
  if (crashedReviewers.length) Notices.crashedReviewers(run, crashedReviewers)

  return await askCallerWhatToDo(run, 'reviewers are holding the round open.', {
    openReviewers: open.map((v) => v.reviewer),
  })
}
