import { suite } from '../harness/assert.mjs'
import { launchIsRefused } from '../harness/stubs.mjs'

export const name = 'launch args'

export default suite({
  'a dial set to nothing is refused rather than read as unset': () =>
    // The generator omits a dial it was passed nothing for, so a blank one reaching the workflow means a
    // hand-edited wrapper — and "" is not a model, a review kind or approval guidance.
    launchIsRefused({ model: '' }, /`model` must be one of.*got a blank string/),

  'a blank modelOverride is refused rather than read as unset': () =>
    launchIsRefused({ modelOverride: ' ' }, /`modelOverride` must be a non-empty string/),

  'a bad model ceiling is rejected, not silently downgraded': () =>
    launchIsRefused({ model: 'sonnett' }, /`model` must be one of "haiku", "sonnet", "opus", "fable", got a string/),

  'a model ceiling in the wrong case is rejected rather than quietly accepted': () =>
    launchIsRefused({ model: 'Opus' }, /`model` must be one of "haiku", "sonnet", "opus", "fable"/),

  'an unknown launch arg is rejected': () =>
    launchIsRefused({ newDefenses: [] }, /unknown field\(s\) `newDefenses` in the launch args/),

  'an unknown resume field is rejected': () =>
    launchIsRefused(
      { resume: { fromRound: 2, newDefenses: [] } },
      /unknown field\(s\) `newDefenses` in the launch args → `resume`/
    ),

  'launch args given as a non-JSON string are rejected': () => launchIsRefused('not json at all', /not valid JSON/),

  'a launch with no roots at all is rejected rather than reviewed against an empty roster': () =>
    launchIsRefused({ discovery: { roots: [] } }, /no review kind named "changes"/),

  'resume given as an array is rejected': () => launchIsRefused({ resume: [] }, /`resume` must be a JSON object/),

  'resume.fromRound below 1 is rejected': () => launchIsRefused({ resume: { fromRound: 0 } }, /`fromRound` must be >= 1/),

  'a non-numeric resume.fromRound is rejected': () =>
    launchIsRefused({ resume: { fromRound: 'two' } }, /`fromRound` must be a whole number/),

  'openFindingReviewers given as a string is rejected': () =>
    launchIsRefused({ resume: { fromRound: 2, openFindingReviewers: 'A' } }, /`openFindingReviewers` must be a JSON array/),

  'a non-string openFindingReviewers element is rejected, and the report says which one': () =>
    launchIsRefused(
      { resume: { fromRound: 2, openFindingReviewers: ['A', 5] } },
      /`openFindingReviewers` entry 2 must be a non-empty string/
    ),

  'maxWaitMinutes is not a dial, so passing one is rejected as unknown': () =>
    launchIsRefused({ maxWaitMinutes: 18 }, /unknown field\(s\) `maxWaitMinutes` in the launch args/),

  'a callerAgent SendMessage would not accept is rejected': () =>
    // It is interpolated into the relay prompt as the `to`, and a name outside this set is one no
    // SendMessage can reach — the review would ping nobody for as long as it took to be called dead.
    launchIsRefused({ callerAgent: 'not a name' }, /`callerAgent` must match/),

  'a callerAgent leading with a dash is rejected': () => launchIsRefused({ callerAgent: '-lead' }, /`callerAgent` must match/),

  'a blank callerAgent is rejected rather than read as `main`': () =>
    launchIsRefused({ callerAgent: '  ' }, /`callerAgent` must be a non-empty string/),

  'a relative replyPath is rejected': () => launchIsRefused({ replyPath: 'relative/path.json' }, /`replyPath` must match/),

  'a replyPath carrying a glob character is rejected': () =>
    launchIsRefused({ replyPath: '/tmp/tr/a*.json' }, /`replyPath` must match/),

  'a replyPath carrying a quote is still rejected': () =>
    launchIsRefused({ replyPath: '/tmp/tr/a".json' }, /`replyPath` must match/),

  'a replyPath containing a dollar sign is rejected': () =>
    launchIsRefused({ replyPath: '/tmp/a$b.json' }, /`replyPath` must match/),

  'a replyPath containing a backtick is rejected': () =>
    launchIsRefused({ replyPath: '/tmp/a`b.json' }, /`replyPath` must match/),

  'a replyPath containing a backslash is rejected': () =>
    launchIsRefused({ replyPath: '/tmp/a\\b.json' }, /`replyPath` must match/),

  'a replyPath containing a newline is rejected': () =>
    launchIsRefused({ replyPath: '/tmp/a\nb.json' }, /`replyPath` must match/),

  'a resume field the generator never writes is refused, so a wrapper from an older generator fails loudly': () =>
    launchIsRefused({ resume: { fromRound: 2, defenses: [] } }, /unknown field\(s\) `defenses` in the launch args → `resume`/),

  // Without it every reviewer would be sent to `undefined/<slug>` and read nothing, so the run would
  // silently re-raise everything the review has already conceded.
  'omitting defensesPath is rejected': () => launchIsRefused({ defensesPath: undefined }, /`defensesPath` is required/),

  'a relative defensesPath is rejected': () => launchIsRefused({ defensesPath: 'tmp/defenses' }, /`defensesPath` must match/),

  'a defensesPath containing a glob character is rejected': () =>
    launchIsRefused({ defensesPath: '/tmp/def*enses' }, /`defensesPath` must match/),

  'a defensesPath containing a double quote is rejected': () =>
    launchIsRefused({ defensesPath: '/tmp/def"enses' }, /`defensesPath` must match/),

  'omitting goal is rejected at launch, naming the arg that is missing': () =>
    launchIsRefused({ goal: undefined }, /`goal` is required/),

  'omitting target is rejected at launch, naming the arg that is missing': () =>
    launchIsRefused({ target: undefined }, /`target` is required/),

  'omitting replyPath is rejected at launch, naming the arg that is missing': () =>
    launchIsRefused({ replyPath: undefined }, /`replyPath` is required/),
})
