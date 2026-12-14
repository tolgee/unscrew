const CONFIG_ROOTS_LOW_TO_HIGH_PRECEDENCE = ['plugin', 'user', 'project']

const MAX_CONFIRMING_ROUNDS = 5
const MAX_BATCHING = 8

// Absolute, and free of the characters that would break out of the shell commands it is interpolated into.
// The glob characters matter as much as the quoting: the wait script sweeps `"$replyFile"*`, so a path
// carrying one would widen that delete over another run's files, and a reviewer reads its defenses with
// `cat <defensesPath>/<slug>/*.md`.
const SAFE_PATH = /^\/[^"$`\\*?[\]\x00-\x1f]*$/

// The agent the round pings are addressed to. The set SendMessage accepts as a `to`, which is also narrow
// enough to be safe in the relay prompt that interpolates it.
const SAFE_CALLER_AGENT = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/

const DEFAULT_CALLER_AGENT = 'main'

const HOW_LAUNCH_ARGS_ARE_MADE =
  'Launch the wrapper `reference/make-workflow.py` writes — `resume` mode for a run that died, see ' +
  'reference/resume.md — rather than writing these by hand.'

const RESUME_SHAPE = {
  fromRound: { required: true, type: 'int', range: [1, Infinity] },
  openFindingReviewers: { type: 'array', each: { type: 'nonEmptyString' } },
}

function launchSpec() {
  return {
    required: true,
    type: 'object',
    shape: {
      goal: { required: true, type: 'nonEmptyString' },
      target: { required: true, type: 'nonEmptyString' },
      kind: { type: 'nonEmptyString', check: kindProblem },
      include: { type: 'array', each: { type: 'nonEmptyString' } },
      ignore: { type: 'array', each: { type: 'nonEmptyString' } },
      replyPath: { required: true, type: 'nonEmptyString', pattern: SAFE_PATH },
      defensesPath: { required: true, type: 'nonEmptyString', pattern: SAFE_PATH },
      systemRoot: { required: true, type: 'nonEmptyString', pattern: SAFE_PATH },
      callerAgent: { type: 'nonEmptyString', pattern: SAFE_CALLER_AGENT },
      discovery: discoverySpec(),
      resume: { type: 'object', shape: RESUME_SHAPE },
      model: { type: 'nonEmptyString', check: modelProblem },
      approvalGuidance: { type: 'nonEmptyString' },
      instructions: { type: 'nonEmptyString' },
      batching: { type: 'int', range: [1, MAX_BATCHING] },
      confirmingRounds: { type: 'int', range: [0, MAX_CONFIRMING_ROUNDS] },
    },
  }
}

function parseConfig(rawArgs) {
  const parsedArgs = asArgsObject(rawArgs)
  const problems = checkValue(parsedArgs, launchSpec(), { path: 'the launch args' })
  if (problems.length) {
    const listed = problems.map((problem) => `  - ${problem}`).join('\n')
    throw new Error(`${WF}: the launch args are unusable:\n${listed}\n${HOW_LAUNCH_ARGS_ARE_MADE}`)
  }

  const discoveryRoots = parsedArgs.discovery.roots
  const kind = normalizedKind(parsedArgs.kind)
  const selection = { kind, include: parsedArgs.include || [], ignore: parsedArgs.ignore || [] }
  const resolved = resolveRoster(discoveryRoots, selection)
  refuseUnusableRoster(selection, resolved)

  const resume = parseResume(parsedArgs.resume)
  const replyBase = parsedArgs.replyPath.replace(/\.json$/, '')
  const callerGuidance = (parsedArgs.approvalGuidance || '').trim()
  const approvalGuidance = callerGuidance || resolved.spec.approvalGuidance || ''
  const batching = parsedArgs.batching === undefined ? 1 : parsedArgs.batching
  const confirmingRounds = parsedArgs.confirmingRounds === undefined ? 0 : parsedArgs.confirmingRounds

  return Object.freeze({
    goal: parsedArgs.goal,
    target: parsedArgs.target,
    kind,
    include: selection.include,
    systemRoot: parsedArgs.systemRoot,
    roster: resolved.items,
    instructions: (parsedArgs.instructions || '').trim() || resolved.spec.instructions,
    discovery: resolved.discovery,
    ceiling: Models.isTier(parsedArgs.model) ? parsedArgs.model : Models.DEFAULT,
    modelOverride: parsedArgs.model && !Models.isTier(parsedArgs.model) ? parsedArgs.model : undefined,
    defensesPath: parsedArgs.defensesPath.replace(/\/+$/, ''),
    resume,
    startRound: resume ? resume.fromRound : 1,
    callerAgent: parsedArgs.callerAgent || DEFAULT_CALLER_AGENT,
    replyFileFor: (n) => `${replyBase}.r${n}.json`,
    ackFileFor: (n) => `${replyBase}.r${n}.ack`,
    approvalGuidance,
    approvalGuidanceFrom: callerGuidance ? 'the launch arg' : approvalGuidance ? 'the review kind' : '',
    batching,
    batchMode: batching > 1,
    confirmingRounds,
    approvalStreakTarget: streakTargetFor(confirmingRounds),
  })
}

// The caller's dial counts the rounds in which every reviewer approves AFTER the first such round; `approvalStreak`
// counts them all. These two are the only place that offset exists — read the streak through them.
function streakTargetFor(confirmingRounds) {
  return confirmingRounds + 1
}

function confirmingRoundsIn(approvalStreak) {
  return Math.max(0, approvalStreak - 1)
}

function asArgsObject(rawArgs) {
  if (typeof rawArgs !== 'string') return rawArgs
  try {
    return JSON.parse(rawArgs)
  } catch {
    throw new Error(`${WF}: args was a string and not valid JSON. Pass args as a JSON object, not a JSON-encoded string.`)
  }
}

function normalizedKind(raw) {
  return raw ? String(raw).toLowerCase().trim() : ''
}

function modelProblem(raw, ctx) {
  const tier = raw.trim().toLowerCase()
  if (raw === tier || !Models.isTier(tier)) return null
  return `${ctx.path} "${raw}" looks like the tier "${tier}" — tiers are lowercase, with no spaces`
}

function kindProblem(raw, ctx) {
  if (/^[a-z0-9][a-z0-9._-]*$/.test(normalizedKind(raw))) return null
  return `${ctx.path} must be the slug of a file in review-kinds/ (lowercase letters, digits, dot, dash, underscore)`
}

function parseResume(resume) {
  if (!resume) return null
  return {
    fromRound: resume.fromRound,
    openFindingReviewers: resume.openFindingReviewers || [],
  }
}
