import { ok, suite } from '../harness/assert.mjs'
import { runCompiledScript } from '../harness/run-workflow.mjs'
import { LAUNCH, clean, cont, crash, blocks, stubGlobals, stop, WAITING } from '../harness/stubs.mjs'

export const name = 'states no reply can move'

const reDefend = '{"action":"continue","newDefenses":[{"reviewer":"A","findingTitle":"M","finding":"f","defense":"d"}]}'
const defend = { replyJson: reDefend }

export default suite({
  'a permanently crashing judge bails out instead of running forever': async () => {
    const r = await runCompiledScript(
      stubGlobals({
        args: LAUNCH,
        reviewersSay: { 1: { A: blocks('M'), B: clean }, default: { A: blocks('M'), B: clean } },
        replies: [WAITING],
        faults: { judgeCrashes: true, callerRepeatsForever: reDefend },
      })
    )
    ok(r.status === 'failed' && /judges crashed with no progress/.test(r.reason || ''))
    ok(!/model override/.test(r.action || ''), 'no override, so no model is blamed')
  },

  'with a modelOverride, permanently crashing judges are blamed on that model too': async () => {
    const r = await runCompiledScript(
      stubGlobals({
        args: { ...LAUNCH, modelOverride: 'zz-not-a-model' },
        reviewersSay: { 1: { A: blocks('M'), B: clean }, default: { A: blocks('M'), B: clean } },
        replies: [WAITING],
        faults: { judgeCrashes: true, callerRepeatsForever: reDefend },
      })
    )
    ok(r.status === 'failed' && /judges crashed with no progress/.test(r.reason || ''))
    ok(/model override `zz-not-a-model`/.test(r.action || ''), `action: ${r.action}`)
  },

  'a defense rejected every round with nothing accepted bails out rather than stalling forever': async () => {
    const r = await runCompiledScript(
      stubGlobals({
        args: LAUNCH,
        reviewersSay: { 1: { A: blocks('M'), B: clean }, default: { A: blocks('M'), B: clean } },
        replies: [WAITING],
        faults: { rejectEveryDefense: true, callerRepeatsForever: reDefend },
      })
    )
    ok(r.status === 'failed' && /rejected with nothing accepted/.test(r.reason || ''))
  },

  'a permanently crashing reviewer bails to a failed envelope whose recovery action names the crasher as a likely broken spec':
    async () => {
      const r = await runCompiledScript(stubGlobals({ args: LAUNCH, reviewersSay: { default: { A: crash, B: clean } } }))
      ok(r.status === 'failed' && /crashed with no progress/.test(r.reason || ''))
      ok(/broken reviewer spec/.test(r.action || '') && /\bA\b/.test(r.action || ''))
      ok((r.stuck || []).includes('A'), 'and `stuck` names it too, so the caller need not parse the prose to know who')
      ok(!/model override/.test(r.action || ''), 'no override, so no model is blamed')
    },

  'with a modelOverride, the repeated-crash action names that model as the likely cause': async () => {
    const r = await runCompiledScript(
      stubGlobals({ args: { ...LAUNCH, modelOverride: 'zz-not-a-model' }, reviewersSay: { default: { A: crash, B: crash } } })
    )
    ok(r.status === 'failed' && /crashed with no progress/.test(r.reason || ''))
    ok(/model override `zz-not-a-model`/.test(r.action || ''), `action: ${r.action}`)
  },

  'gate rounds separated by a real review round do not bail, and the interspersed rounds actually reviewed': async () => {
    const alt = { reviewRounds: [] }
    const r = await runCompiledScript(
      stubGlobals({
        args: LAUNCH,
        reviewersSay: { default: { A: blocks('M'), B: clean } },
        replies: [WAITING, defend, cont, defend, cont, defend, cont, stop],
        probe: alt,
        faults: { rejectEveryDefense: true },
      })
    )
    ok(r.status === 'stopped')
    ok(alt.reviewRounds.some((c) => c.round === 3 && c.names.includes('A')))
  },

  'a priority reviewer clearing alongside a crash counts as progress, so the run does not bail before it can finish':
    async () => {
      const r = await runCompiledScript(
        stubGlobals({
          args: LAUNCH,
          reviewersSay: {
            1: { A: crash, B: clean },
            2: { A: clean, B: crash },
            3: { A: crash, B: clean },
            4: { A: clean, B: crash },
            default: { A: clean, B: clean },
          },
        })
      )
      ok(r.status === 'approved')
    },

  'a review group whose thunk throws is counted as crashed, never as a silent approval': async () => {
    const probe = { logs: [] }
    const r = await runCompiledScript(
      stubGlobals({
        args: LAUNCH,
        reviewersSay: { default: { A: clean, B: clean } },
        replies: [WAITING],
        faults: { agentThrowsIn: 'Review' },
        probe,
      })
    )
    ok(r.status !== 'approved', `a round in which no reviewer answered must not approve (got ${r.status})`)
    ok(
      probe.logs.some((m) => /crashed/i.test(m)),
      'the vanished reviewers are reported as crashed rather than passing unmentioned'
    )
  },

  'an unexpected throw outside the review fan-out is caught by main() and returned as a resumable failed envelope': async () => {
    const r = await runCompiledScript(
      stubGlobals({
        args: LAUNCH,
        reviewersSay: { default: { A: blocks('M'), B: clean } },
        replies: [WAITING],
        faults: { agentThrowsIn: 'Wait for fixes' },
      })
    )
    ok(r.status === 'failed' && /uncaught error in the review:/.test(r.reason || ''))
  },

  'accepting a defense counts as progress even when the only open verdict is a crash': async () => {
    const r = await runCompiledScript(
      stubGlobals({
        args: LAUNCH,
        reviewersSay: {
          1: { A: blocks('M'), B: clean },
          2: { A: crash, B: clean },
          3: { A: crash, B: clean },
          4: { A: crash, B: clean },
          default: { A: clean, B: clean },
        },
        replies: [WAITING, defend],
      })
    )
    ok(r.status === 'approved')
  },
})
