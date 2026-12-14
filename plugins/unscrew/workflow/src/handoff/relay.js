const RELAY_PREAMBLE =
  `You are a relay between a running workflow and the caller that launched it. You do not review, judge, ` +
  `summarise, or answer from your own reasoning. You notify, you wait, and you return what you are handed, verbatim.`

function callRelay(run, replyFile, ackFile, message, { isFirstPing, attempt }) {
  return agent(relayPrompt(run, replyFile, ackFile, message, { isFirstPing }), {
    schema: RELAY_SCHEMA,
    phase: 'Wait for fixes',
    label: `r${run.round} handshake${attempt ? `-again${attempt}` : ''}`,
    model: Models.pinned('sonnet', run.config.ceiling),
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
