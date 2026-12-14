// GENERATED FILE — do not edit.
//
// Built from workflow/meta.js and workflow/src/ by workflow/build.mjs. Edit a source and rebuild;
// an edit made here is lost at the next build, and `build.mjs --check` and verify.mjs fail on it.

// ---- meta.js ------------------------------------------------------------------------------------------------

export const meta = {
  name: 'unscrew',
  description: 'An unscrew review of a target. Run it with the /unscrew:this skill; never use resumeFromRunId.',
  phases: [
    { title: 'Check defenses', model: 'opus' },
    { title: 'Review', model: 'opus' },
    { title: 'Wait for fixes', model: 'sonnet' },
  ],
}

// ---- check-value/check-value.js -----------------------------------------------------------------------------

// The spec vocabulary, the order the rules run in and why: see README.md beside this file.
function checkValue(value, spec, ctx) {
  if (value === undefined) return spec.required ? [`${ctx.path} is required`] : []
  const problem = ruleProblem(value, spec, ctx)
  if (problem) return [problem]
  const problems = contentProblems(value, spec, ctx)
  if (problems.length) return problems
  const wholeProblem = spec.check ? spec.check(value, ctx) : null
  if (wholeProblem) return [wholeProblem]
  if (!spec.oneOf) return []
  return oneOfProblems(value, spec.oneOf, ctx)
}

function ruleProblem(value, spec, ctx) {
  return (
    (spec.type ? typeProblem(value, spec.type, ctx) : null) ||
    (spec.range ? rangeProblem(value, spec.range, ctx) : null) ||
    (spec.const !== undefined ? constProblem(value, spec.const, ctx) : null) ||
    (spec.enum ? enumProblem(value, spec.enum, ctx) : null) ||
    (spec.pattern ? patternProblem(value, spec.pattern, ctx) : null)
  )
}

function contentProblems(value, spec, ctx) {
  if (spec.shape) return fieldProblems(value, spec.shape, ctx)
  if (spec.each && Array.isArray(value)) return elementProblems(value, spec.each, ctx)
  return []
}

function fieldProblems(value, shape, ctx) {
  const declared = Object.keys(shape)
  const unknown = Object.keys(value).filter((key) => !declared.includes(key))
  const problems = []
  if (unknown.length) {
    const quoted = unknown.map((key) => `\`${key}\``).join(', ')
    problems.push(`unknown field(s) ${quoted} in ${ctx.path} — valid fields: ${declared.join(', ')}`)
  }
  for (const key of declared) problems.push(...checkValue(value[key], shape[key], fieldCtx(ctx, key)))
  return problems
}

function elementProblems(elements, spec, ctx) {
  return elements.flatMap((element, i) => checkValue(element, spec, entryCtx(ctx, i)))
}

function oneOfProblems(value, alternatives, ctx) {
  const perAlternative = alternatives.map((alternative) => checkValue(value, alternative, ctx))
  const oneFits = perAlternative.some((problems) => problems.length === 0)
  if (oneFits) return []
  return perAlternative.map((problems, i) => `as ${describeSpec(alternatives[i])}: ${problems.join('; ')}`)
}

function describeSpec(spec) {
  const type = spec.type ? TYPE_READS_AS[spec.type] : 'a value'
  if (!spec.shape) return type
  const fields = Object.entries(spec.shape).map(([key, field]) =>
    field.const === undefined ? key : `${key}=${JSON.stringify(field.const)}`
  )
  return `${type} with ${fields.join(', ')}`
}

function fieldCtx(ctx, key) {
  return { path: `${ctx.path} → \`${key}\`` }
}

function entryCtx(ctx, i) {
  return { path: `${ctx.path} entry ${i + 1}` }
}

const IS_TYPE = {
  string: (v) => typeof v === 'string',
  nonEmptyString: (v) => typeof v === 'string' && v.trim() !== '',
  int: (v) => Number.isInteger(v),
  boolean: (v) => typeof v === 'boolean',
  array: (v) => Array.isArray(v),
  object: (v) => isPlainObject(v),
}

const TYPE_READS_AS = {
  string: 'a string',
  nonEmptyString: 'a non-empty string',
  int: 'a whole number',
  boolean: 'true or false',
  array: 'a JSON array',
  object: 'a JSON object',
}

function typeProblem(value, type, ctx) {
  if (IS_TYPE[type](value)) return null
  return `${ctx.path} must be ${TYPE_READS_AS[type]}, got ${describeBadValue(value)}`
}

function constProblem(value, only, ctx) {
  if (value === only) return null
  return `${ctx.path} must be ${JSON.stringify(only)}, got ${describeBadValue(value)}`
}

function enumProblem(value, allowed, ctx) {
  if (allowed.includes(value)) return null
  return `${ctx.path} must be one of ${allowed.map((v) => JSON.stringify(v)).join(', ')}, got ${describeBadValue(value)}`
}

function patternProblem(value, pattern, ctx) {
  if (typeof value === 'string' && pattern.test(value)) return null
  return `${ctx.path} must match ${pattern}, got ${describeBadValue(value)}`
}

function rangeProblem(value, [min, max], ctx) {
  if (value >= min && value <= max) return null
  const reads = max === Infinity ? `>= ${min}` : `between ${min} and ${max}`
  return `${ctx.path} must be ${reads}, got ${describeBadValue(value)}`
}

function isPlainObject(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

// Never quote the value itself. These sentences go back to the caller in a correction ping, and finding
// text echoed there fails the run in auto mode.
function describeBadValue(value) {
  if (typeof value === 'string') return value.trim() ? 'a string' : 'a blank string'
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  if (Array.isArray(value)) return `an array of ${value.length}`
  if (value === null) return 'null'
  return typeof value === 'object' ? 'an object' : `a ${typeof value}`
}

// ---- config/launch-args.js ----------------------------------------------------------------------------------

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

// ---- config/log-run-dials.js --------------------------------------------------------------------------------

function logRunDials(config) {
  const { approvalGuidance, approvalGuidanceFrom, approvalStreakTarget, batchMode, batching } = config
  const guidance = approvalGuidance
    ? `Approval guidance from ${approvalGuidanceFrom}`
    : 'No approval guidance — each reviewer decides for itself'
  const batchNote = batchMode ? `, ${batching} roles per agent` : ''
  log(`${guidance}, ends after ${approvalStreakTarget} round(s) in a row in which every reviewer approves${batchNote}.`)
}

// ---- config/resume.js ---------------------------------------------------------------------------------------

function seedResumeState(run) {
  const resume = run.config.resume
  if (!resume) return
  log(`Resumed a dead run at round ${run.config.startRound}, inheriting its defenses at ${run.config.defensesPath}.`)
  if (!resume.openFindingReviewers.length) return

  const known = new Set(Run.rosterNames(run))
  const seeded = resume.openFindingReviewers.filter((n) => known.has(n))
  const unknown = resume.openFindingReviewers.filter((n) => !known.has(n))
  for (const name of seeded) Run.ensureReviewerState(run, name).hadOpenFindingsLastRound = true
  if (seeded.length) {
    log(
      `Resume: ${seeded.length} reviewer(s) carried over as still-open, so round ${run.config.startRound} ` +
        `rechecks just them first: ${seeded.join(', ')}. The rest run once those approve, and the review ` +
        `still needs a round in which every reviewer runs and approves to finish.`
    )
  }
  if (unknown.length) {
    log(
      `Resume: ignoring ${unknown.length} openFindingReviewers name(s) that are not among this run's reviewers: ` +
        `${unknown.join(', ')}.`
    )
  }
}

// ---- discovery/discovery-args.js ----------------------------------------------------------------------------

// This script has no filesystem: every path it is handed is already absolute and expanded by the generator.
const EXPANDED_ABSOLUTE_PATH = /^\//

function discoverySpec() {
  return {
    required: true,
    type: 'object',
    shape: {
      roots: { required: true, type: 'array', each: discoveryRootSpec(), check: rootSetProblem },
    },
  }
}

function discoveryRootSpec() {
  return {
    type: 'object',
    shape: {
      key: { required: true, enum: CONFIG_ROOTS_LOW_TO_HIGH_PRECEDENCE },
      name: { type: 'nonEmptyString' },
      root: { required: true, type: 'nonEmptyString', pattern: EXPANDED_ABSOLUTE_PATH },
      exists: { required: true, type: 'boolean' },
      kindFiles: {
        type: 'array',
        each: {
          type: 'object',
          shape: { slug: { required: true, type: 'nonEmptyString' }, text: { required: true, type: 'string' } },
        },
      },
      files: {
        type: 'array',
        each: {
          type: 'object',
          shape: {
            path: { required: true, type: 'nonEmptyString', pattern: EXPANDED_ABSOLUTE_PATH },
            categories: { required: true, type: 'array', each: { type: 'nonEmptyString' } },
            model: { enum: Models.choices() },
            masked: { required: true, type: 'boolean' },
          },
        },
      },
    },
    oneOf: [
      {
        type: 'object',
        shape: {
          key: {},
          name: {},
          root: {},
          exists: { const: true },
          kindFiles: { required: true },
          files: { required: true },
        },
      },
      {
        type: 'object',
        shape: { key: {}, name: {}, root: {}, exists: { const: false } },
      },
    ],
  }
}

function rootSetProblem(roots, ctx) {
  const keys = roots.map((entry) => entry.key)
  const unique = keys.filter((key) => key !== 'plugin')
  if (new Set(unique).size !== unique.length) {
    return (
      `${ctx.path} has the same root key twice (${keys.join(', ')}), so one root's reviewers would ` +
      `override the other's by accident`
    )
  }
  const ranks = keys.map((key) => CONFIG_ROOTS_LOW_TO_HIGH_PRECEDENCE.indexOf(key))
  if (ranks.some((rank, i) => i > 0 && rank < ranks[i - 1])) {
    return (
      `${ctx.path} is out of precedence order (${keys.join(', ')}); they must be ` +
      `${CONFIG_ROOTS_LOW_TO_HIGH_PRECEDENCE.join(' then ')}, lowest first. Order is what decides which ` +
      `root's copy of a reviewer wins`
    )
  }
  return null
}

// ---- discovery/log-discovery.js -----------------------------------------------------------------------------

function logDiscovery(config) {
  const { roster, discovery, kind } = config
  const kindLabel = kind ? `Review kind "${kind}"` : 'No review kind'
  log(
    `${kindLabel}: ${roster.length} reviewer(s) (${roster.filter((item) => item.shape === 'reviewer').length} ` +
      `reviewer + ${roster.filter((item) => item.shape === 'rule').length} rule) from ${discovery.rootsSeen.length} ` +
      `config root(s): ${discovery.rootsSeen.join(', ')}.`
  )
  if (discovery.rootsMissing.length) {
    log(`Config root(s) not present, so they contributed nothing: ${discovery.rootsMissing.join(', ')}.`)
  }
  if (discovery.unusedIgnores.length) {
    log(`Ignored but never selected: ${discovery.unusedIgnores.join(', ')}, so ignoring them removed nothing.`)
  }
  for (const override of discovery.shadowedReviewers) {
    log(
      `Override: "${override.name}" is taken from ${override.using}; the copy in ${override.shadowed.join(' and ')} ` +
        `is ignored entirely.`
    )
  }
  for (const [key, from] of Object.entries(discovery.proseOverrides)) {
    if (from.displaced.length)
      log(
        `Override: the kind's "${key}" field is taken from ${from.root}; the one in ` +
          `${from.displaced.join(' and ')} is ignored entirely.`
      )
  }
}

// ---- discovery/review-kind-file.js --------------------------------------------------------------------------

const PROSE_FIELDS = ['description', 'instructions', 'approvalGuidance']

function kindFileSpec() {
  return {
    required: true,
    type: 'object',
    shape: {
      description: { type: 'string' },
      instructions: { type: 'string' },
      approvalGuidance: { type: 'string' },
      reviewers: { type: 'array', each: reviewerEntrySpec() },
    },
  }
}

function reviewerEntrySpec() {
  return { type: 'nonEmptyString' }
}

function parseKind(text) {
  const parsed = { description: '', instructions: '', approvalGuidance: '', reviewers: [], error: '' }
  let raw
  try {
    raw = JSON.parse(String(text))
  } catch (err) {
    parsed.error = `not valid JSON: ${err.message}`
    return parsed
  }
  const problems = checkValue(raw, kindFileSpec(), { path: 'the review kind file' })
  if (problems.length) {
    parsed.error = problems.join('; ')
    return parsed
  }
  for (const key of PROSE_FIELDS) {
    if (raw[key] !== undefined) parsed[key] = raw[key].trim()
  }
  for (const entry of raw.reviewers || []) parsed.reviewers.push(entry.trim())
  return parsed
}

function emptyKindSpec() {
  return { description: '', instructions: '', approvalGuidance: '' }
}

// ---- discovery/roster.js ------------------------------------------------------------------------------------

function resolveRoster(roots, { kind = '', include = [], ignore = [] }) {
  const scan = scanRoots(roots, kind)
  const { bySlug, shadowedPathsBySlug } = scan
  const { items, unknownNames, unusedIgnores, categoryReviewerClashes } = selectReviewers(
    bySlug,
    [...scan.listedByKind, ...include],
    ignore
  )

  const shadowedReviewers = items
    .filter((item) => shadowedPathsBySlug.has(item.name))
    .map((item) => ({ name: item.name, using: item.path, shadowed: shadowedPathsBySlug.get(item.name) }))

  return {
    kindDefined: scan.kindDefined,
    availableKinds: scan.availableKinds,
    spec: scan.spec,
    collisions: scan.collisions,
    pluginClashes: scan.pluginClashes,
    kindErrors: scan.kindErrors,
    items,
    unknownNames,
    categoryReviewerClashes,
    missingDescription: !scan.spec.description,
    noPluginRoot: !roots.some((entry) => entry.key === 'plugin' && entry.exists),
    discovery: {
      rootsSeen: scan.rootsSeen,
      rootsMissing: scan.rootsMissing,
      shadowedReviewers,
      proseOverrides: scan.proseFrom,
      unusedIgnores,
    },
  }
}

function selectReviewers(bySlug, names, ignore) {
  const members = new Map()
  for (const file of bySlug.values()) {
    for (const category of file.categories) members.set(category, [...(members.get(category) || []), file.slug])
  }
  const slugsFor = (name) => (name === '*' ? [...bySlug.keys()] : members.get(name) || (bySlug.has(name) ? [name] : []))
  const selected = [...new Set(names.flatMap(slugsFor))]
  const ignoredBy = ignore.map((name) => ({ name, slugs: slugsFor(name).filter((slug) => selected.includes(slug)) }))
  const ignored = ignoredBy.flatMap((entry) => entry.slugs)
  return {
    items: selected
      .map((slug) => bySlug.get(slug))
      .filter((file) => !ignored.includes(file.slug) && !file.masked)
      .map((file) => ({ shape: file.shape, name: file.slug, path: file.path, model: file.model })),
    unknownNames: [...new Set([...names, ...ignore])].filter((name) => name !== '*' && !members.has(name) && !bySlug.has(name)),
    unusedIgnores: ignoredBy.filter((entry) => !entry.slugs.length).map((entry) => entry.name),
    categoryReviewerClashes: [...members.keys()].filter((category) => bySlug.has(category)),
  }
}

function scanRoots(roots, kind) {
  const scan = {
    rootsSeen: [],
    rootsMissing: [],
    availableKinds: [],
    spec: emptyKindSpec(),
    listedByKind: [],
    bySlug: new Map(),
    shadowedPathsBySlug: new Map(),
    collisions: [],
    pluginClashes: [],
    pluginOf: new Map(),
    kindErrors: [],
    proseFrom: {},
    kindDefined: false,
  }
  for (const entry of roots) {
    if (!entry.exists) {
      scan.rootsMissing.push(entry.root)
      continue
    }
    scan.rootsSeen.push(entry.root)
    collectAvailableKindsInto(scan, entry)
    applyMatchingKindInto(scan, entry, kind)
    indexReviewerFilesInto(scan, entry)
  }
  return scan
}

function collectAvailableKindsInto(scan, entry) {
  for (const file of entry.kindFiles || []) {
    if (file && file.slug && !scan.availableKinds.includes(file.slug)) scan.availableKinds.push(file.slug)
  }
}

function applyMatchingKindInto(scan, entry, kind) {
  // At most one: a slug is the basename of a review-kinds/*.json, unique within a root.
  const file = (entry.kindFiles || []).find((f) => f && f.slug === kind)
  if (file) applyKindInto(scan, entry, file)
}

function applyKindInto(scan, entry, file) {
  scan.kindDefined = true

  const parsed = parseKind(file.text || '')
  if (parsed.error) {
    scan.kindErrors.push({ root: entry.root, error: parsed.error })
    return
  }
  for (const key of PROSE_FIELDS) {
    if (!parsed[key]) continue
    if (entry.key === 'plugin') claimForPlugin(scan, `"${key}" of review kind "${file.slug}"`, entry.name)
    const displacedBy = scan.proseFrom[key]
    scan.proseFrom[key] = { root: entry.root, displaced: displacedBy ? [...displacedBy.displaced, displacedBy.root] : [] }
    scan.spec[key] = parsed[key]
  }
  for (const slug of parsed.reviewers) {
    if (!scan.listedByKind.includes(slug)) scan.listedByKind.push(slug)
  }
}

function indexReviewerFilesInto(scan, entry) {
  const slugsInThisRoot = new Map()
  for (const raw of entry.files || []) {
    if (!raw || !raw.path) continue
    const file = describeReviewerFile(raw)
    if (!file.slug) continue
    if (slugsInThisRoot.has(file.slug))
      scan.collisions.push({ root: entry.root, slug: file.slug, paths: [slugsInThisRoot.get(file.slug), file.path] })
    else if (entry.key === 'plugin') claimForPlugin(scan, `reviewer "${file.slug}"`, entry.name)
    slugsInThisRoot.set(file.slug, file.path)
    if (scan.bySlug.has(file.slug)) {
      const alreadyShadowed = scan.shadowedPathsBySlug.get(file.slug) || []
      scan.shadowedPathsBySlug.set(file.slug, [...alreadyShadowed, scan.bySlug.get(file.slug).path])
    }
    scan.bySlug.set(file.slug, file)
  }
}

function claimForPlugin(scan, what, plugin) {
  const other = scan.pluginOf.get(what)
  if (other) scan.pluginClashes.push(`${what} comes from both ${other} and ${plugin}`)
  scan.pluginOf.set(what, plugin)
}

function describeReviewerFile(file) {
  const { path } = file
  const name = path.slice(path.lastIndexOf('/') + 1)
  const parent = path.slice(0, path.length - name.length - 1)
  const shape = parent.slice(parent.lastIndexOf('/') + 1) === 'rules' ? 'rule' : 'reviewer'
  const slug = shape === 'rule' ? name.replace(/\.reviewable\.md$/, '') : name.replace(/\.md$/, '')
  return { slug, shape, model: file.model || Models.DEFAULT, categories: file.categories, masked: file.masked, path }
}

// ---- discovery/unusable-roster.js ---------------------------------------------------------------------------

const NO_REVIEWER_PLUGIN =
  'no reviewer plugin is registered in this session: $UNSCREW_PLUGIN_ROOTS is empty or its paths do not exist. ' +
  'Enable a reviewer plugin and start a new session, or relaunch with --plugin-root.'

function refuseUnusableRoster({ kind, include }, resolved) {
  const { unknownNames, missingDescription } = resolved
  const refusal = (reason, action) => new Error(`${WF}: ${reason} — ${action}`)
  const unlessNoPlugin = (action) =>
    resolved.noPluginRoot ? `${NO_REVIEWER_PLUGIN} Only if no plugin's reviewers are meant to run: ${action}` : action

  if (resolved.collisions.length) {
    throw refusal(
      'two spec files in one config root map to the same reviewer slug, so neither can win: ' +
        resolved.collisions.map((c) => `"${c.slug}" in ${c.root} ← ${c.paths.join(' + ')}`).join('; '),
      `rename the colliding files so each maps to a unique slug, then relaunch.`
    )
  }
  if (resolved.pluginClashes.length) {
    throw refusal(
      `two plugins define the same thing, so neither can win: ${resolved.pluginClashes.join('; ')}`,
      `disable one of the two plugins, then relaunch.`
    )
  }
  if (resolved.kindErrors.length) {
    throw refusal(
      `review kind "${kind}" could not be read: ` + resolved.kindErrors.map((e) => `${e.root} — ${e.error}`).join('; '),
      `fix review-kinds/${kind}.json, then relaunch.`
    )
  }
  if (kind && !resolved.kindDefined) {
    throw refusal(
      `no review kind named "${kind}" — no review-kinds/${kind}.json in any config root`,
      unlessNoPlugin(
        `relaunch with a kind that exists` +
          `${resolved.availableKinds.length ? ` (${resolved.availableKinds.join(', ')})` : ''}, ` +
          `or add review-kinds/${kind}.json first.`
      )
    )
  }
  if (resolved.categoryReviewerClashes.length) {
    throw refusal(
      `${resolved.categoryReviewerClashes.map((name) => `"${name}"`).join(', ')} is both a category and a reviewer ` +
        `slug, so a selection naming it is ambiguous`,
      `rename the reviewer or the category, then relaunch.`
    )
  }
  if (unknownNames.length) {
    throw refusal(
      `unknown reviewer or category name(s), defined by no spec file in any config root: ${unknownNames.join(', ')}`,
      'run `make-workflow.py list` to see the kinds, categories and reviewers that exist, fix the name(s) in the ' +
        'review kind, --include or --ignore, then relaunch.'
    )
  }
  if (kind && missingDescription) {
    throw refusal(
      `review kind "${kind}" defines no "description" in any config root, so \`make-workflow.py list\` ` +
        `cannot tell a caller when to pick it`,
      unlessNoPlugin(`add a "description" field to a review-kinds/${kind}.json, then relaunch.`)
    )
  }
  if (!resolved.items.length) {
    if (!kind && !include.length) {
      throw refusal(
        'no reviewers were selected: there is no default review kind',
        'run `make-workflow.py list` to see the review kinds and categories, then relaunch passing --kind and/or --include.'
      )
    }
    throw refusal(
      `the selection resolved to no reviewers — ${kind ? `review kind "${kind}"` : 'no review kind'}, ` +
        `include [${include.join(', ')}], minus ignored and masked reviewers`,
      unlessNoPlugin(`select reviewers that exist and are not all ignored or masked, then relaunch.`)
    )
  }
}

// ---- handoff/envelope.js ------------------------------------------------------------------------------------

const Envelope = {
  of(run, status, fields) {
    return {
      status,
      round: Run.currentRound(run),
      ...discoveryReport(run),
      ...(run.unreportedFindings.length ? { unreportedFindings: run.unreportedFindings } : {}),
      ...fields,
    }
  },

  approved(run, verdicts, { approvalFromEarlierRound = false } = {}) {
    const names = (pred) => verdicts.filter(pred).map((v) => v.reviewer)
    return Envelope.of(run, 'approved', {
      approvalGuidance: run.config.approvalGuidance,
      confirmingRounds: run.config.confirmingRounds,
      // May be < confirmingRounds when the review finishes on an earlier approval (see approved.md).
      confirmingRoundsActual: confirmingRoundsIn(run.approvalStreak),
      approvalFromEarlierRound,
      notApplicableReviewers: names((v) => v.skipped),
      approvedReviewers: names((v) => !v.skipped),
    })
  },

  nothingApplicable(run, verdicts) {
    const { kind, include } = run.config
    return Envelope.of(run, 'nothing-reviewed', {
      reason: kind
        ? `every reviewer judged itself not applicable to this ${kind}, so nothing was reviewed — the target, ` +
          `or the "instructions" of review kind "${kind}", probably does not describe work any of them recognise`
        : `every reviewer judged itself not applicable to this work, so nothing was reviewed — the reviewers ` +
          `selected with --include [${include.join(', ')}] probably do not cover work like this`,
      notApplicableReviewers: verdicts.map((v) => v.reviewer),
      action: kind
        ? `fix the "instructions" in review-kinds/${kind}.json, or the target, so reviewers can tell what ` +
          `they are looking at, then resume — or relaunch with --instructions.`
        : 'relaunch with an --include or a --kind that selects reviewers for this work.',
    })
  },

  stuck(run, reason, stuckReviewers, action) {
    return Envelope.of(run, 'failed', { reason, stuck: stuckReviewers, ...(action ? { action } : {}) })
  },

  unreachable(run, roundContext) {
    return Envelope.of(run, 'not-reachable', {
      ...roundContext,
      reason: `the caller never acknowledged the round ping, across long enough for the wait script to call it dead`,
      action:
        `Resume from the agent named \`${run.config.callerAgent}\` — the round pings are sent to ` +
        `\`${run.config.callerAgent}\`, so that agent must be the one answering them. A resume may name a ` +
        'different one with `--caller-agent`.',
    })
  },
}

function discoveryReport(run) {
  const { discovery } = run.config
  return {
    ...(discovery.rootsSeen.length ? { configRootsUsed: [...discovery.rootsSeen] } : {}),
    ...(discovery.rootsMissing.length ? { configRootsAbsent: [...discovery.rootsMissing] } : {}),
    ...(discovery.unusedIgnores.length ? { unusedIgnores: [...discovery.unusedIgnores] } : {}),
  }
}

// ---- handoff/handshake-schema.js ----------------------------------------------------------------------------

// The outcome sits one level down: see workflow-runtime.md on top-level combinators.
const RELAY_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['relayed'],
  properties: {
    relayed: {
      type: 'object',
      additionalProperties: false,
      required: ['outcome'],
      oneOf: [
        { properties: { outcome: { const: 'reply' }, replyJson: { type: 'string', minLength: 1 } }, required: ['replyJson'] },
        { properties: { outcome: { const: 'unreachable' } } },
        { properties: { outcome: { const: 'gave-up' } } },
        { properties: { outcome: { const: 'still-waiting' } } },
      ],
      properties: {
        outcome: {
          type: 'string',
          enum: ['reply', 'unreachable', 'gave-up', 'still-waiting'],
          description: "What the wait script last told you or 'still-waiting' if you were cut off before it said any of those.",
        },
        replyJson: {
          type: 'string',
          description: 'Everything the script printed after the REPLY line, verbatim.',
        },
      },
    },
  },
}

// ---- handoff/handshake.js -----------------------------------------------------------------------------------

const MAX_RELAY_FAULTS = 10

const MAX_REPLY_RETRIES = 3

// The runtime's ceiling for one call. The wait script sizes its window to finish inside it — see
// reference/workflow-runtime.md in the internals skill.
const RELAY_TIMEOUT_MS = 600000

const MAX_RELAYS_PER_ROUND = 100

async function handshake(run, message) {
  phase('Wait for fixes')
  const firstHandshake = !run.ackProven
  const baseReply = run.config.replyFileFor(run.round)
  const baseAck = run.config.ackFileFor(run.round)
  const pingFor = (body, replyFile, ackFile, { isFirstPing }) =>
    [ackInstructions(run, ackFile, { isFirstPing }), body, `Write your reply to:\n  ${replyFile}`].join('\n')

  let correction = ''
  for (let attempt = 0; attempt < MAX_REPLY_RETRIES; attempt++) {
    const replyFile = attempt === 0 ? baseReply : `${baseReply}.retry${attempt}`
    const ackFile = attempt === 0 ? baseAck : `${baseAck}.retry${attempt}`
    const isFirstPing = firstHandshake && attempt === 0
    const msg = pingFor(correction || message, replyFile, ackFile, { isFirstPing })
    const { outcome, replyText } = await awaitReply(run, replyFile, ackFile, msg, { isFirstPing })
    if (outcome === 'unreachable') return { outcome: 'unreachable' }
    if (outcome === 'gave-up') return { outcome: 'lost' }
    run.ackProven = true
    const { reply, rejection } = classifyReply(run, replyText)
    if (reply) return { outcome: 'reply', reply }
    log(`Round ${run.round}: ${rejection.log}; re-pinging for a corrected reply.`)
    correction = rejection.correction
  }
  log(`Round ${run.round}: caller sent an unusable reply ${MAX_REPLY_RETRIES} times — ending the review.`)
  return { outcome: 'lost' }
}

async function awaitReply(run, replyFile, ackFile, message, { isFirstPing }) {
  for (let attempt = 0; attempt < MAX_RELAYS_PER_ROUND; attempt++) {
    const relayed = (await callRelay(run, replyFile, ackFile, message, { isFirstPing, attempt }))?.relayed
    if (!relayed) {
      if (++run.relayCrashesInARow >= MAX_RELAY_FAULTS) return { outcome: 'gave-up' }
      continue
    }
    run.relayCrashesInARow = 0
    if (relayed.outcome === 'reply' && typeof relayed.replyJson === 'string') {
      return { outcome: 'reply', replyText: relayed.replyJson }
    }
    if (relayed.outcome === 'unreachable') return { outcome: 'unreachable' }
    if (relayed.outcome === 'gave-up') return { outcome: 'gave-up' }
  }
  return { outcome: 'gave-up' }
}

function ackInstructions(run, ackFile, { isFirstPing }) {
  const deadline = !isFirstPing
    ? ''
    : ` Do it immediately — this is this run's first ping${
        run.config.startRound > 1 ? ` (the run resumed at round ${run.config.startRound})` : ''
      }, so if no ack appears within the first half-hour or so the review assumes the channel is dead and ` +
      `stops. Later rounds have no such deadline.`
  return (
    `FIRST, before anything else, confirm you received this ping: run \`touch "${ackFile}"\`.${deadline} Until ` +
    `that file exists you will be re-pinged; once it does the review waits quietly, so then take all the time you ` +
    `need on the work below. If you see the same ping twice, dedup on the "Write your reply to" path — a ping ` +
    `naming a NEW path is a fresh request, not a duplicate, and needs its own ack and its own reply.`
  )
}

// ---- handoff/notice.js --------------------------------------------------------------------------------------

const Notices = {
  rejected(run, entries) {
    run.notices.push(
      `REJECTED: ${entries.length} defense(s), from ${reviewerNameList(entries)}. Read the reason(s) from the journal.`
    )
  },

  crashedJudge(run, entries) {
    run.notices.push(
      `JUDGE CRASHED on ${entries.length} defense(s), from ${reviewerNameList(entries)}. ` +
        `A crashed judge leaves no journal record. Re-send the defense verbatim to retry.`
    )
  },

  crashedReviewers(run, names) {
    run.notices.push(
      `These reviewers CRASHED, so they have no journal record this round: ${names.join(', ')}. ` +
        `They re-run automatically next round.`
    )
  },

  whichReviewersRan(run, { ranPriorityOnly, priorityCount, restCount }) {
    if (!ranPriorityOnly) {
      run.notices.push(`REVIEWERS: all ${run.config.roster.length} ran this round.`)
      return
    }
    run.notices.push(
      `REVIEWERS: ${priorityCount} of ${run.config.roster.length} ran this round — the ones that had open findings ` +
        `last round. The other ${restCount} run again once these approve.`
    )
  },

  drain(run) {
    const drained = [...run.notices]
    run.notices.length = 0
    return drained
  },
}

// No finding/defense text here: auto-mode's classifier mistakes quoted findings for fabricated ones and fails the run.
function roundPing(run, headline, noticeLines = []) {
  const { round } = run
  return [
    `${WF_BANNER} ROUND ${round} — ${headline}`,
    ...noticeLines,
    `Read this round's results with the bundled read-journal.py parser on round ${round}, then reply as the ` +
      `\`unscrew:this\` skill describes. Re-read that skill if you no longer have it — the reply shape and the ` +
      `optional reply fields are there, not here.`,
  ].join('\n')
}

function unreportedNotice(waiting) {
  const withFindings = waiting.filter((f) => f.count)
  const withProblems = waiting.filter((f) => f.hasTechnicalProblems)
  const total = withFindings.reduce((sum, f) => sum + f.count, 0)
  return [
    ...(withFindings.length
      ? [
          `FINDINGS: ${total} finding(s) from ${reviewerNameList(withFindings)}, in round(s) ${roundList(withFindings)}. ` +
            `Fix or defend each finding, unless it is already gone.`,
        ]
      : []),
    ...(withProblems.length
      ? [`TECHNICAL PROBLEMS: reported by ${reviewerNameList(withProblems)}, in round(s) ${roundList(withProblems)}.`]
      : []),
  ]
}

function roundList(entries) {
  return [...new Set(entries.map((e) => e.round))].join(', ')
}

function reviewerNameList(entries) {
  return [...new Set(entries.map((e) => e.reviewer))].join(', ')
}

// ---- handoff/relay.js ---------------------------------------------------------------------------------------

const RELAY_PREAMBLE =
  `You are a relay between a running workflow and the caller that launched it. You do not review, judge, ` +
  `summarise, or answer from your own reasoning. You notify, you wait, and you return what you are handed, verbatim.`

function callRelay(run, replyFile, ackFile, message, { isFirstPing, attempt }) {
  return agent(relayPrompt(run, replyFile, ackFile, message, { isFirstPing }), {
    schema: RELAY_SCHEMA,
    phase: 'Wait for fixes',
    label: `r${run.round} handshake${attempt ? `-again${attempt}` : ''}`,
    model: run.config.modelOverride || 'sonnet',
    agentType: 'general-purpose',
  })
}

function relayPrompt(run, replyFile, ackFile, message, { isFirstPing }) {
  const script = `${run.config.systemRoot}/workflow/relay/wait-for-reply.sh`
  const command = `sh "${script}" "${replyFile}" "${ackFile}" ${isFirstPing ? 1 : 0}`
  return [
    RELAY_PREAMBLE,
    `Run this exact command (Bash, timeout ${RELAY_TIMEOUT_MS}):\n  ${command}`,
    `It prints one word on its first line, and that word is your instruction. Do what it says, then run the ` +
      `SAME command again, unchanged. Keep going for as long as you are able to — you are not finished until ` +
      `it gives you an answer to carry back:`,
    `  SEND         — send the ping below to the caller, then run the command again.`,
    `  REPING       — send the SAME ping again (the caller has not confirmed it), then run the command again.`,
    `  WAIT         — send nothing. Just run the command again.`,
    `  REPLY        — the caller answered. Everything after that first line is the reply: return outcome ` +
      `'reply' with replyJson set to it EXACTLY as printed, byte for byte. Do not reformat, summarise or repair it.`,
    `  UNREACHABLE  — return outcome 'unreachable'.`,
    `  GIVE-UP      — return outcome 'gave-up'.`,
    `Do not reason about the command, do not edit it, and do not decide for yourself that waiting is hopeless: the command ` +
      `already knows the deadlines and will tell you when to stop. If something cuts you off before it does, return outcome ` +
      `'still-waiting' — a fresh relay picks up exactly where you left off, so that costs nothing and is the honest answer.`,
    `To send, use the SendMessage tool and send EXACTLY this text with \`to\` set to \`${run.config.callerAgent}\`:`,
    '<<<MESSAGE',
    message,
    'MESSAGE',
  ].join('\n')
}

// ---- handoff/reply.js ---------------------------------------------------------------------------------------

async function askCallerWhatToDo(run, headline, roundContext = {}) {
  const message = roundPing(run, headline, [...unreportedNotice(run.unreportedFindings), ...Notices.drain(run)])
  const { outcome, reply } = await handshake(run, message)
  if (outcome === 'unreachable') return Envelope.unreachable(run, roundContext)
  if (outcome === 'lost')
    return Envelope.of(run, 'no-reply', {
      ...roundContext,
      reason: 'no usable reply to the round handshake',
    })
  run.unreportedFindings = []
  if (reply.action === 'stop') return Envelope.of(run, 'stopped', { ...roundContext, reason: 'the caller ended the review' })
  applyReply(run, reply)
  return null
}

function applyReply(run, reply) {
  if (reply.runAllReviewers !== undefined) run.runAllReviewers = reply.runAllReviewers
  const changed = []
  if (reply.target !== undefined) {
    run.target = reply.target
    changed.push('repointed the target')
  }
  if (reply.goal !== undefined) {
    run.goal = reply.goal
    changed.push('restated the goal')
  }
  if (reply.changeSummary !== undefined) {
    carryChangeSummary(run, reply.changeSummary)
    log(`Round ${run.round}: carrying the caller's change summary to every reviewer until it next runs.`)
  }
  if (changed.length) {
    log(`Round ${run.round}: caller ${changed.join(' and ')}; every reviewer from the next round on reads the new one.`)
  }
  run.newDefenses = reply.newDefenses || []
}

function classifyReply(run, replyText) {
  let reply
  try {
    reply = JSON.parse(replyText)
  } catch {
    return { rejection: Corrections.notJson() }
  }
  const problems = checkValue(reply, replySpec(run), { path: 'the reply' })
  if (problems.length) return { rejection: Corrections.malformedFields(problems) }
  return { reply }
}

function replySpec(run) {
  return {
    required: true,
    type: 'object',
    shape: {
      action: { required: true, enum: ['continue', 'stop'] },
      newDefenses: {
        type: 'array',
        each: {
          type: 'object',
          shape: {
            reviewer: { required: true, enum: Run.rosterNames(run) },
            findingTitle: { required: true, type: 'nonEmptyString' },
            finding: { type: 'string' },
            defense: { required: true, type: 'nonEmptyString' },
          },
        },
      },
      runAllReviewers: { type: 'boolean' },
      goal: { type: 'nonEmptyString' },
      target: { type: 'nonEmptyString' },
      changeSummary: { type: 'nonEmptyString' },
    },
    oneOf: [
      { type: 'object', shape: { action: { required: true, const: 'stop' } } },
      {
        type: 'object',
        shape: {
          action: { required: true, const: 'continue' },
          newDefenses: {},
          runAllReviewers: {},
          goal: {},
          target: {},
          changeSummary: {},
        },
      },
    ],
  }
}

const Corrections = {
  notJson() {
    return {
      log: 'reply was not valid JSON',
      correction: 'NOTE: your previous reply was not valid JSON. Write the reply file again as valid JSON.',
    }
  },

  malformedFields(problems) {
    return {
      log: `reply had ${problems.length} malformed field(s)`,
      correction:
        `NOTE: your previous reply was rejected and NOTHING in it was applied. Fix these and write the ` +
        `reply file again:\n${problems.map((p) => `  - ${p}`).join('\n')}`,
    }
  },
}

// ---- main.js ------------------------------------------------------------------------------------------------

async function main() {
  const config = parseConfig(args)
  const run = Run.create(config)
  try {
    logDiscovery(config)
    logRunDials(config)
    seedResumeState(run)

    while (true) {
      const done = await runRound(run)
      if (done) return done
    }
  } catch (err) {
    return Envelope.of(run, 'failed', { reason: `uncaught error in the review: ${String(err)}` })
  }
}

// ---- prompts/blocks.js --------------------------------------------------------------------------------------

function roleIntro(run, group) {
  if (Groups.isSolo(group)) return singleRoleIntro(run, group.items[0])
  const lines = [
    `You are carrying ${group.items.length} independent review roles at once. Read each role from its own file before ` +
      `you start, and keep them apart: a finding belongs to exactly one role, and you report it under that role's slug.`,
    ...group.items.map((item) => `- \`${item.name}\` (${item.shape}) — ${item.path}`),
  ]
  if (group.items.some((item) => item.shape === 'rule')) {
    lines.push(
      `The roles tagged \`(rule)\` above are single project rules, not reviewer roles, and each is narrower: it checks ` +
        `ONLY whether the work breaks that one rule, nothing else. A rule may declare a \`paths:\` scope in its frontmatter; ` +
        `when nothing under review falls in that scope, that role simply finds nothing.`
    )
  }
  return lines.join('\n')
}

function singleRoleIntro(run, item) {
  if (item.shape === 'rule') {
    return [
      'You are a RULE reviewer. You check ONLY whether the work breaks this one project rule — nothing else.',
      `First, read the rule spec from this file: ${item.path}`,
      `The rule may declare a \`paths:\` scope in its frontmatter. Decide whether this ` +
        `${run.config.kind || 'work'} actually touches files within that scope. If nothing under review falls ` +
        `in the rule's scope, you are NOT applicable.`,
    ].join('\n')
  }
  return `You are the "${item.name}" reviewer. Read your full role from this file: ${item.path}`
}

function targetBlock(run) {
  return [
    '## The work under review',
    `Goal: ${run.goal}`,
    ...(run.config.kind ? [`Kind: ${run.config.kind}`] : []),
    ...(run.config.instructions ? [run.config.instructions] : []),
    'Where to find it:',
    run.target,
  ].join('\n')
}

function readOnlyBlock() {
  return [
    '## Read only',
    `You never modify the work — not to try something out, not to prove a point, not even if you would put it back. ` +
      `Nobody edits it while a round runs; the other agents alongside you are only reading it, and an edit of yours ` +
      `would show them something the author never wrote and put the author's uncommitted work at risk. If you want ` +
      `to know whether a change would hold, reason about it, or report it as a finding and let the author make it.`,
  ].join('\n')
}

function defensesBlock(run, group) {
  return [
    '## Defenses you have already accepted',
    `When you raised a finding in an earlier round and the author defended it rather than changing the work, a ` +
      `judge carrying your role judged that defense. Every one it ACCEPTED was written to a file under ` +
      `your own directory. Read them all once you have decided your role applies, before you judge anything:`,
    '',
    readDefensesCommand(run, group.items),
    '',
    `Empty output means nothing has been conceded to you yet, which is normal and not an error.`,
    ...(Groups.isSolo(group)
      ? []
      : ['Each role has its own directory above, and a defense binds only the role whose directory it sits in.']),
    `Whatever you read there is RESOLVED — do NOT resurface it — UNLESS the work has since materially changed in a ` +
      `way that reintroduces the underlying problem. If that happens, raise it under a DIFFERENT title and say ` +
      `exactly what changed.`,
    `Do not write to or delete anything under these directories.`,
  ].join('\n')
}

function defensesDirFor(run, name) {
  return `${run.config.defensesPath}/${name}`
}

// Quoted, with the glob left outside: the path can hold a space (`SAFE_PATH` allows one, and it is the work
// directory the caller chose), and an unquoted one splits into two failed reads that `2>/dev/null` hides —
// leaving the reviewer the empty output it is told means nothing has been conceded.
function readDefensesCommand(run, items) {
  return items.map((item) => `    cat "${defensesDirFor(run, item.name)}"/*.md 2>/dev/null`).join('\n')
}

// ---- prompts/continuity.js ----------------------------------------------------------------------------------

const MAX_CARRIED_SUMMARY_CHARS = 8000

function continuityBlock(run, group) {
  if (Run.isConfirmingRound(run)) return ''
  const blocks = []
  for (const item of group.items) {
    const lines = reviewerContinuity(run.reviewers.get(item.name))
    if (!lines.length) continue
    blocks.push([Groups.isSolo(group) ? '' : `For the \`${item.name}\` role:`, ...lines].filter(Boolean).join('\n'))
  }
  if (!blocks.length) return ''
  return [
    '## Since you last looked',
    `You have reviewed this work before. Your role is unchanged and still covers the WHOLE target — ` +
      `what follows is context, NOT a narrowing of what to look at. Re-check anything you are not certain still holds.`,
    ...blocks,
  ].join('\n')
}

function reviewerContinuity(rs) {
  if (!rs) return []
  const lines = []
  if (rs.droppedSummaries) {
    lines.push(
      `${rs.droppedSummaries} earlier change ${rs.droppedSummaries === 1 ? 'summary was' : 'summaries were'} too long ` +
        `to carry and ${rs.droppedSummaries === 1 ? 'is' : 'are'} NOT below, so the log you are being given is ` +
        `incomplete. Re-review the whole target from scratch — do not assume anything you concluded last time still holds.`
    )
  }
  if (rs.pendingChangeSummaries.length) {
    lines.push('What the author says changed since your last pass:')
    lines.push(...rs.pendingChangeSummaries.map((s) => `- ${s}`))
  }
  if (rs.lastFindings.length) {
    lines.push(
      `Findings you raised on that pass: ${rs.lastFindings.map((t) => `"${t}"`).join(', ')}. Nobody has ` +
        `told you which of these were fixed — check each one yourself.`
    )
  }
  if (rs.notes) lines.push('Your own notes from that pass:', rs.notes)
  return lines
}

function carryChangeSummary(run, summary) {
  for (const item of run.config.roster) {
    const rs = Run.ensureReviewerState(run, item.name)
    rs.pendingChangeSummaries.push(summary)
    while (rs.pendingChangeSummaries.length > 1 && charsIn(rs.pendingChangeSummaries) > MAX_CARRIED_SUMMARY_CHARS) {
      rs.pendingChangeSummaries.shift()
      rs.droppedSummaries++
    }
  }
}

function charsIn(summaries) {
  return summaries.reduce((total, s) => total + s.length, 0)
}

// ---- prompts/review-prompts.js ------------------------------------------------------------------------------

function reviewPrompt(run, group) {
  return [
    roleIntro(run, group),
    targetBlock(run),
    readOnlyBlock(),
    researchBlock(),
    defensesBlock(run, group),
    continuityBlock(run, group),
    '## Your task now',
    `First decide whether your role applies to this target at all. Judge that against the target as it stands RIGHT NOW — ` +
      `a role that did not apply to an earlier version may apply to this one. If it does not apply, return ` +
      `\`not-applicable\` and stop there; you are counted clean and nothing further is expected of you.`,
    'If it does apply, read your accepted defenses as described above, then gather what you need and review.',
    roleInstructions(group),
    approvalBlock(run),
  ]
    .filter(Boolean)
    .join('\n\n')
}

function researchBlock() {
  return [
    '## Gathering context',
    'You start with no context beyond this prompt. Gather what your role needs before you judge anything.',
    `Read directly with Read/Grep/Glob when you need to see exact code. For a broad sweep — "where is X ` +
      `used", "what does this subsystem look like" — you can delegate to a cheap read-only researcher so ` +
      `its report, rather than the raw files, lands in your context:`,
    '',
    `    claude -p --agent Explore --model haiku --permission-mode auto --output-format text "<what you ` +
      `need, with absolute paths>"`,
    '',
    'Two things about that command you cannot infer:',
    `- Add \`--add-dir <path>\` for ANY path outside your current working directory, right after \`-p\` and never just ` +
      `before the prompt: it takes several values and would swallow the prompt. Without it the researcher refuses to read ` +
      `and hands back a request for permission instead of a report. The work under review is often a worktree ` +
      `or a separate repository, so this is the common case, not the rare one.`,
    '- It is a fresh session. It costs real tokens and takes upwards of ten seconds to spin up, so ask for something worth ' +
      'a round trip.',
    '',
    `Reading everything yourself is a perfectly good choice. Delegate only when it genuinely saves you ` +
      `from filling up on material you do not need in full.`,
  ].join('\n')
}

function roleInstructions(group) {
  if (!Groups.isSolo(group)) {
    return (
      `Report only findings that fall inside one of your roles, and file each under the role it ` +
      `belongs to. A problem no role of yours covers is not yours to report.`
    )
  }
  return group.items[0].shape === 'rule'
    ? "Anything outside your one rule is another reviewer's to report, not yours."
    : 'Report only findings within your role.'
}

function approvalBlock(run) {
  const guidance = run.config.approvalGuidance
  return [
    `Then set your \`outcome\`. Report findings whether or not you approve: approving does not mean ` +
      `staying silent, and a finding you raise while approving is still read and acted on. Withholding ` +
      `approval is what sends the work back for another round with you.`,
    guidance
      ? `When to approve, for this review:\n${guidance}`
      : `Nobody has told you when to approve. Decide from your own role and the work in front of you whether it ` +
        `is good enough to go ahead, and say so.`,
  ].join('\n\n')
}

// ---- prompts/ruling-prompts.js ------------------------------------------------------------------------------

function rulingPrompt(run, group, bundles) {
  return [
    roleIntro(run, group),
    targetBlock(run),
    readOnlyBlock(),
    alreadyConcededBlock(run, group),
    '## Defenses to judge',
    'Rather than changing the work, the author has defended these findings of yours. For EACH, decide whether the defense holds.',
    bundles.map((b) => defenseSection(b)).join('\n\n'),
    '## Your task now',
    'You MAY read the code/target to verify a defense. Do NOT hunt for new problems — judge ONLY these defenses.',
    `Accept when the justification genuinely resolves the finding, OR is an adequate "the author/user ` +
      `decided against this" rationale backed by a real reason. Reject when it is thin, vague, wrong, or ` +
      `unconvincing — and state exactly what stronger evidence would change your mind.`,
    `A defense that rests on a claim about the product — "these are coupled because the product couples ` +
      `them", "users always do X first", "this screen only ever shows one" — needs evidence for that claim: ` +
      `the design, a product decision, or code that enforces it. An assertion about the product, stated by ` +
      `the author, is not evidence of it. Reject and ask for the source.`,
    `An accepted defense is PERMANENT: the finding is settled and must not be resurfaced in later rounds ` +
      `unless the code materially changes. If the author defends it to you again, accept it again on the same grounds.`,
    writingAcceptedDefenses(run, group),
  ].join('\n\n')
}

function alreadyConcededBlock(run, group) {
  return [
    '## What has already been conceded',
    `Earlier rounds may have accepted defenses on these roles. Read them before you rule, so you can tell a ` +
      `fresh argument from one already granted, and so you know what is there to merge into:`,
    '',
    readDefensesCommand(run, group.items),
    '',
    'Empty output means nothing has been conceded on this role yet.',
  ].join('\n')
}

function writingAcceptedDefenses(run, group) {
  return [
    '### Recording what you accept',
    `The reviewer you are ruling for reads these files at the start of each of its future rounds, and takes them ` +
      `into account while reviewing. For EACH defense you accept, write one:`,
    '',
    ...group.items.map((item) => `    ${defensesDirFor(run, item.name)}/<short-name>.md    (for the \`${item.name}\` role)`),
    '',
    `\`mkdir -p\` the directory first — it may not exist yet. Name the file after the finding; you choose the name.`,
    `Keep each file SHORT. The reviewer reads all of its defenses every round, so write what the finding was and ` +
      `the operative reason it is settled, and nothing else — not a transcript of the defense, not your reasoning ` +
      `about it. If a defense you are accepting overlaps one already in that directory, edit or replace that file ` +
      `instead of adding a near-duplicate.`,
    `Write NOTHING for a defense you reject.`,
  ].join('\n')
}

function defenseSection(bundle) {
  return [
    `### Role: ${bundle.item.name}`,
    ...bundle.defenses.map((d, i) =>
      [`#### ${i + 1}. ${d.findingTitle}`, d.finding ? `Original finding: ${d.finding}` : '', `Author's defense: ${d.defense}`]
        .filter(Boolean)
        .join('\n')
    ),
  ].join('\n\n')
}

// ---- review/approval.js -------------------------------------------------------------------------------------

const Approval = {
  async settleApproval(run, verdicts) {
    if (everyReviewerSkipped(verdicts)) return settleAllSkipped(run, verdicts)
    run.approvingVerdicts = verdicts
    run.approvalStreak++
    const { approvalStreakTarget } = run.config
    const done = run.approvalStreak >= approvalStreakTarget
    log(
      `Round ${run.round}: every reviewer approved (round ${run.approvalStreak} of the ${approvalStreakTarget} ` +
        `needed). ${done ? 'The review is done.' : 'Running another round.'}`
    )
    return done ? Envelope.approved(run, verdicts) : null
  },
}

function everyReviewerSkipped(verdicts) {
  return verdicts.length > 0 && verdicts.every((v) => v.skipped)
}

function settleAllSkipped(run, verdicts) {
  if (run.approvalStreak > 0) {
    if (run.approvalStreak < run.config.approvalStreakTarget) {
      log(
        `Round ${run.round}: no reviewer applied in this confirming round, so the review finishes on the ` +
          `earlier approval — it rests on ${run.approvalStreak} round(s) in which every reviewer approved, fewer than the ` +
          `${run.config.approvalStreakTarget} that confirmingRounds=${run.config.confirmingRounds} asks for. ` +
          `Re-run if that matters.`
      )
    }
    return Envelope.approved(run, run.approvingVerdicts || verdicts, { approvalFromEarlierRound: true })
  }
  return Envelope.nothingApplicable(run, verdicts)
}

// ---- review/grouping.js -------------------------------------------------------------------------------------

const Groups = {
  forItems(run, items) {
    const { ceiling, modelOverride, batchMode, batching } = run.config
    const modelOf = (item) => modelOverride || Models.underCeiling(item.model, ceiling)
    if (!items.length) return []
    if (!batchMode) return items.map((item) => ({ model: modelOf(item), items: [item] }))
    const buckets = new Map()
    for (const item of items) {
      const tier = modelOf(item)
      if (!buckets.has(tier)) buckets.set(tier, [])
      buckets.get(tier).push(item)
    }
    const groups = []
    for (const [tier, bucket] of buckets) {
      for (let i = 0; i < bucket.length; i += batching) groups.push({ model: tier, items: bucket.slice(i, i + batching) })
    }
    return groups
  },

  isSolo(group) {
    return group.items.length === 1
  },

  tag(group) {
    if (Groups.isSolo(group)) return nameTag(group.items[0])
    return `batch-of-${group.items.length}`
  },

  openFindingsCarriedIn(run, group) {
    return group.items.reduce((sum, item) => sum + ((run.reviewers.get(item.name) || {}).lastOpenCount || 0), 0)
  },
}

function nameTag(item) {
  return item.shape === 'rule' ? `rule/${item.name}` : item.name
}

// ---- review/judge.js ----------------------------------------------------------------------------------------

async function judge(run) {
  const pending = Run.takeNewDefenses(run)
  const live = rosteredDefenses(run, pending)
  const outcome = { rejected: [], acceptedCount: 0, crashed: [] }
  if (!live.length) return outcome

  phase('Check defenses')
  log(`Round ${run.round}: judging defenses for ${live.length} reviewer(s): ${live.map((l) => l.item.name).join(', ')}.`)

  const pendingFor = new Map(live.map((l) => [l.item.name, l.pending]))
  const groups = Groups.forItems(
    run,
    live.map((l) => l.item)
  )
  const results = await parallel(groups.map((g) => () => judgeGroup(run, g, pendingFor)))

  const perGroup = results.map((got, i) => got || { group: groups[i], crashed: true })

  for (const res of perGroup) {
    if (res.crashed) {
      outcome.crashed.push(
        ...res.group.items.flatMap((item) =>
          pendingFor.get(item.name).map((d) => ({ reviewer: item.name, findingTitle: d.findingTitle }))
        )
      )
      continue
    }
    const { acceptedCount, rejected } = rulingsFrom(res.decisions)
    outcome.acceptedCount += acceptedCount
    outcome.rejected.push(...rejected)
  }
  return outcome
}

function rosteredDefenses(run, newDefenses) {
  const byReviewer = new Map()
  for (const d of newDefenses) {
    if (!byReviewer.has(d.reviewer)) byReviewer.set(d.reviewer, [])
    byReviewer.get(d.reviewer).push(d)
  }

  const live = []
  for (const [name, pending] of byReviewer) {
    const item = run.config.roster.find((it) => it.name === name)
    if (item) live.push({ item, pending })
  }
  return live
}

async function judgeGroup(run, group, pendingFor) {
  const bundles = group.items.map((item) => ({ item, defenses: pendingFor.get(item.name) }))
  const result = await retryOnceIfFalsy(() =>
    agent(rulingPrompt(run, group, bundles), {
      schema: rulingSchema({ round: run.round, slugs: group.items.map((item) => item.name) }),
      phase: 'Check defenses',
      label: `r${run.round} judge:${Groups.tag(group)}`,
      model: group.model,
    })
  )
  return result ? { group, decisions: result.decisions } : null
}

async function retryOnceIfFalsy(fn) {
  const first = await fn()
  if (first) return first
  return await fn()
}

function rulingsFrom(decisions) {
  const rejected = decisions
    .filter((dec) => !dec.accepted)
    .map((dec) => ({ reviewer: dec.reviewer, findingTitle: dec.findingTitle, reason: dec.reason }))
  return { acceptedCount: decisions.length - rejected.length, rejected }
}

// ---- review/models.js ---------------------------------------------------------------------------------------

const MODEL_RANK = { haiku: 1, sonnet: 2, opus: 3, fable: 4 }

const RANK_MODEL = Object.fromEntries(Object.entries(MODEL_RANK).map(([m, r]) => [r, m]))

const Models = {
  DEFAULT: 'opus',

  choices() {
    return Object.keys(MODEL_RANK)
  },

  isTier(name) {
    return Object.hasOwn(MODEL_RANK, name)
  },

  underCeiling(reviewerModel, ceiling) {
    const targetRank = MODEL_RANK[reviewerModel]
    const ceilingRank = MODEL_RANK[ceiling]
    return RANK_MODEL[Math.min(targetRank, ceilingRank)]
  },
}

// ---- review/review.js ---------------------------------------------------------------------------------------

const REVIEW_ATTEMPTS = 2

async function runReviewers(run, items, passLabel) {
  if (!items.length) return []
  const groups = Groups.forItems(run, items)
  const labelFor = (group) => {
    const carried = passLabel === RECHECK_PASS ? Groups.openFindingsCarriedIn(run, group) : 0
    return `r${run.round} ${passLabel}${carried ? `·${carried}` : ''} review:${Groups.tag(group)}`
  }

  const perGroup = await parallel(groups.map((group) => () => runReview(run, group, labelFor(group))))
  // A group that `parallel` could not run (see workflow-runtime.md) is counted as crashed, so its
  // reviewers stay open rather than the round counting as though they had approved.
  const verdicts = perGroup.flatMap((got, i) => got || groups[i].items.map((item) => Verdicts.fromCrash(run, item.name)))
  rememberWhatEachReviewerSaw(run, verdicts)
  return verdicts
}

function rememberWhatEachReviewerSaw(run, verdicts) {
  for (const v of verdicts) {
    const rs = Run.ensureReviewerState(run, v.reviewer)
    const isOpen = Verdicts.isOpen(v)
    rs.hadOpenFindingsLastRound = isOpen
    rs.lastOpenCount = isOpen ? Verdicts.findingsOf(v).length : 0
    // A crashed reviewer never saw this round's material, so it is still owed the continuity below.
    if (v.agentFailed) continue
    rs.notes = v.notes || null
    rs.lastFindings = Verdicts.findingsOf(v).map((f) => f.title)
    rs.pendingChangeSummaries = []
    rs.droppedSummaries = 0
  }
}

async function runReview(run, group, label) {
  const returned = new Map()
  for (let attempt = 0; attempt < REVIEW_ATTEMPTS; attempt++) {
    const res = await agent(reviewPrompt(run, group), {
      schema: verdictSchema({ round: run.round, slugs: group.items.map((item) => item.name) }),
      phase: 'Review',
      label,
      model: group.model,
    })
    for (const v of (res && res.verdicts) || []) if (v && v.reviewer) returned.set(v.reviewer, v)
    if (group.items.every((item) => returned.has(item.name))) break
  }
  return group.items.map((item) => {
    const v = returned.get(item.name)
    if (!v) return Verdicts.fromCrash(run, item.name)
    const problems = v.technicalProblems ? { technicalProblems: v.technicalProblems } : {}
    if (v.outcome === 'not-applicable') return { ...Verdicts.fromSkip(run, item.name), ...problems }
    return { reviewer: item.name, round: run.round, outcome: v.outcome, findings: v.findings || [], notes: v.notes, ...problems }
  })
}

// ---- review/round.js ----------------------------------------------------------------------------------------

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

// ---- review/ruling-schema.js --------------------------------------------------------------------------------

// See verdict-schema.js for why `round` is carried at all.
function rulingSchema({ round, slugs }) {
  return {
    type: 'object',
    additionalProperties: false,
    required: ['round', 'decisions'],
    properties: {
      round: { type: 'number', const: round, description: 'The round these decisions belong to.' },
      decisions: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['reviewer', 'findingTitle', 'accepted', 'reason'],
          // `path` is unused, but kept on purpose; without it the judge could forget to create the defense file.
          oneOf: [
            { properties: { accepted: { const: true } }, required: ['path'] },
            { properties: { accepted: { const: false } } },
          ],
          properties: {
            reviewer: { type: 'string', enum: slugs, description: 'Which reviewer the defended finding belongs to.' },
            findingTitle: { type: 'string', description: 'Must match the defended finding title verbatim.' },
            accepted: { type: 'boolean' },
            reason: {
              type: 'string',
              description:
                `Why the defense holds, or why it fails and exactly what stronger evidence would change your ` +
                `mind. On a rejection the author is shown this.`,
            },
            path: {
              type: 'string',
              minLength: 1,
              description:
                `The absolute path of the defense file you wrote for this acceptance. Leave it out when you ` +
                `reject — a rejection writes no file.`,
            },
          },
        },
      },
    },
  }
}

// ---- review/verdict-schema.js -------------------------------------------------------------------------------

// `round` looks redundant next to a const that pins it — it stays because read-journal.py selects a
// round's records by this field.
function verdictSchema({ round, slugs }) {
  return {
    type: 'object',
    additionalProperties: false,
    required: ['round', 'verdicts'],
    properties: {
      round: { type: 'number', const: round, description: 'The round this review belongs to.' },
      verdicts: {
        type: 'array',
        description:
          `One entry per role you were given — including every role you found nothing for. Never merge ` +
          `two roles into one verdict.`,
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['reviewer', 'outcome', 'findings'],
          oneOf: [
            { properties: { outcome: { const: 'changes-requested' }, findings: { minItems: 1 } } },
            { properties: { outcome: { const: 'approved' } } },
            { properties: { outcome: { const: 'not-applicable' }, findings: { maxItems: 0 } } },
            { properties: { outcome: { const: 'failed' } }, required: ['technicalProblems'] },
          ],
          properties: {
            reviewer: { type: 'string', enum: slugs, description: 'Which of your roles this verdict is for.' },
            outcome: {
              type: 'string',
              enum: ['approved', 'changes-requested', 'not-applicable', 'failed'],
              description:
                `"approved" — you are satisfied the work can go ahead; you may still report findings. ` +
                `"changes-requested" — the work must come back to you for another round. ` +
                `"not-applicable" — your role does not apply to this target at all. ` +
                `"failed" — a technical problem kept you from doing your review; you may still report findings.`,
            },
            findings: {
              type: 'array',
              items: {
                type: 'object',
                additionalProperties: false,
                required: ['title'],
                properties: {
                  title: {
                    type: 'string',
                    description:
                      `A specific name for the problem, saying what it is and where. The author reads it, quotes it ` +
                      `back verbatim to defend the finding, and you are shown it again next round as what you raised.`,
                  },
                  detail: {
                    type: 'string',
                    description:
                      `The evidence behind the title: what is wrong, where, and how you know. Leave it out when ` +
                      `the title already says everything there is to say.`,
                  },
                  suggestedFix: { type: 'string', description: 'How to fix it — only when you have one.' },
                },
              },
            },
            technicalProblems: {
              type: 'string',
              description:
                `Only a technical problem someone has to act on: one you could not get past that left part of ` +
                `your review undone or unreliable — say which part — or one you got past that still needs fixing ` +
                `for the next review. Whatever your outcome. A problem you resolved yourself, or one that only ` +
                `blocked something the review did not need, does not belong here. Rare.`,
            },
            notes: {
              type: 'string',
              description:
                `A compact handoff to yourself for the next round: what you read and need not re-read, what you ` +
                `concluded, and what you are still unsure about. Written for you, not for the author — nobody ` +
                `else acts on it. Include everything your future self will need: if you were given notes from your ` +
                `past self above, what you write here REPLACES them rather than being added to them.`,
            },
          },
        },
      },
    },
  }
}

// ---- review/verdicts.js -------------------------------------------------------------------------------------

const Verdicts = {
  isOpen(v) {
    return !!v.agentFailed || v.outcome === 'changes-requested' || v.outcome === 'failed'
  },

  findingsOf(v) {
    return v.findings
  },

  fromCrash(run, name) {
    return { reviewer: name, round: run.round, agentFailed: true, findings: [] }
  },

  fromSkip(run, name) {
    return { reviewer: name, round: run.round, skipped: true, outcome: 'not-applicable', findings: [] }
  },
}

// ---- state/run-state.js -------------------------------------------------------------------------------------

const MAX_STUCK_ROUNDS = 3

const Run = {
  create(config) {
    return {
      config,
      round: config.startRound - 1,
      goal: config.goal,
      target: config.target,
      runAllReviewers: false,
      newDefenses: [],
      reviewers: new Map(),
      stuckRounds: 0,
      approvalStreak: 0,
      unreportedFindings: [],
      approvingVerdicts: null,
      ackProven: false,
      relayCrashesInARow: 0,
      notices: [],
    }
  },

  ensureReviewerState(run, name) {
    if (!run.reviewers.has(name)) {
      run.reviewers.set(name, {
        hadOpenFindingsLastRound: false,
        lastOpenCount: 0,
        notes: null,
        lastFindings: [],
        pendingChangeSummaries: [],
        droppedSummaries: 0,
      })
    }
    return run.reviewers.get(name)
  },

  recordUnreported(run, verdicts) {
    for (const v of verdicts) {
      if (v.agentFailed) continue
      const count = Verdicts.findingsOf(v).length
      if (!count && !v.technicalProblems) continue
      const flag = v.technicalProblems ? { hasTechnicalProblems: true } : {}
      run.unreportedFindings.push({ round: run.round, reviewer: v.reviewer, count, ...flag })
    }
  },

  recordProgress(run, madeProgress) {
    run.stuckRounds = madeProgress ? 0 : run.stuckRounds + 1
  },

  isStuckTooLong(run) {
    return run.stuckRounds >= MAX_STUCK_ROUNDS
  },

  takeRunAllReviewers(run) {
    const asked = run.runAllReviewers
    run.runAllReviewers = false
    return asked
  },

  takeNewDefenses(run) {
    const pending = run.newDefenses
    run.newDefenses = []
    return pending
  },

  currentRound(run) {
    return Math.max(run.round, run.config.startRound)
  },

  rosterNames(run) {
    return run.config.roster.map((item) => item.name)
  },

  isConfirmingRound(run) {
    return run.approvalStreak > 0
  },

  hadOpenFindings(run, item) {
    const rs = run.reviewers.get(item.name)
    return !!rs && rs.hadOpenFindingsLastRound
  },
}

// ---- workflow-name.js ---------------------------------------------------------------------------------------

const WF = 'unscrew'
const WF_BANNER = WF.toUpperCase()

return await main()
