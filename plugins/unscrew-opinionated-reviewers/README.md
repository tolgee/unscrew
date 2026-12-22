# unscrew-opinionated-reviewers

The reviewers we use ourselves, for code, architecture, documentation and agent files, and the
review kinds that pick them. They are opinionated on purpose. If they don't fit the way you work,
[write your own](../unscrew/README.md#your-own-reviewers); these make a good starting point.

Needs the [`unscrew`](../unscrew/README.md) plugin. Restart Claude Code after installing: the
reviewers register with unscrew when a session starts.

```
/plugin install unscrew-opinionated-reviewers --marketplace tolgee/claude-plugins
```

## Review kinds

A review kind is a ready-made set of reviewers for one sort of work. Your agent picks the one that
fits, or you name it.

| Kind              | For                                                                   | Runs                                                         |
| ----------------- | --------------------------------------------------------------------- | ------------------------------------------------------------ |
| `changes`         | Code changes, read as a diff against a base                           | `code`, `hardening`                                          |
| `tooling-changes` | Scripts, generators, test harnesses and other developer tooling       | `code`                                                       |
| `wiring-changes`  | The top-level wiring layer of a project split into independent blocks | `code`, `hardening`, `high-level-only`                       |
| `agentic`         | Changes where everything is agent-facing: rules, skills, agent specs  | `agentic`, `devils-advocate`                                 |
| `documentation`   | Changes where everything is human-facing documentation                | `devils-advocate`, `follow-the-docs`, `prose-matches-source` |

`code`, `hardening`, `agentic`, `docs` and `plan` are categories: a kind that names a category runs
every reviewer in it. The `plan` kind lives in [`unscrew-planning`](../unscrew-planning/README.md).

`tooling-changes` holds the work to a different bar than `changes`: it should do exactly its job and
stay simple, so its reviewers do not ask for hardening against cases nobody has hit.

## Reviewers

| Reviewer                       | Looks at                                                                                                   | Categories          |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------- | ------------------- |
| `accessibility`                | Interactive UI: whatever a mouse can do or reveal also works with a keyboard and has a name                | `frontend`          |
| `agent-file-reviewer`          | Correctness, unambiguity and reachability of files written for an agent to act on                          | `agentic`           |
| `architecture-devils-advocate` | The design decisions themselves, not the code; pushes for the refactor when the shape is wrong             | `hardening`, `plan` |
| `architecture-guardian`        | Consistency with how the codebase is already built: duplication, broken patterns, inconsistent APIs        | `code`, `plan`      |
| `boy-scout`                    | Small, safe, leave-it-cleaner improvements to the touched code                                             | `code`              |
| `code-layout`                  | Units grown too long or bundling unrelated responsibilities, and files that do not read top-down           | `code`              |
| `code-reviewer`                | Correctness, readability and maintainability                                                               | `code`              |
| `comments`                     | Comments that say nothing a reader needs, or that the code could carry instead                             | `code`              |
| `comprehension-gap`            | Has two fresh models explain the touched code cold, and turns every divergence into a finding              | `code`              |
| `context-creep`                | Agent-facing files that rot by accretion: unrealistic guards, misplaced detail, blown budgets              | `agentic`           |
| `dependency-auditor`           | An added or updated dependency: version currency, authenticity, maturity, malicious code, CVEs             | none                |
| `devils-advocate`              | Holes, unchallenged assumptions, edge cases and simpler alternatives                                       | `hardening`, `plan` |
| `follow-the-docs`              | A documented procedure: carries out every step exactly as written and reports each one that fails          | `docs`              |
| `high-level-only`              | A codebase that only wires building blocks together: finds code that is not wiring                         | none                |
| `integration-checker`          | Builds the project and runs tests, lint and typecheck; reports concrete errors only                        | `code`              |
| `licensing-reviewer`           | An added dependency, vendored file or asset: licenses pulled in, compatibility, obligations                | none                |
| `performance-reviewer`         | Cost that grows with data or traffic, slow hot paths, wasted I/O, optimizations the change removes         | `hardening`         |
| `prose-matches-source`         | Every claim that docs, READMEs, docstrings and comments make about the code                                | `code`, `docs`      |
| `reads-as-a-story`             | Whether each function reads as its own story: a name stating the act, one job, lines followable in place   | `code`              |
| `reinvented-wheel`             | Code a standard library or trusted dependency already provides                                             | `code`, `plan`      |
| `security-reviewer`            | What an attacker can reach through the work: missing access checks, injection, leaks, weakened protections | `hardening`         |
| `test-advocate`                | Test coverage and test quality                                                                             | `code`, `plan`      |

A reviewer with no category runs only when a kind lists it or you ask for it by name, for example
"review the dependency bump, and include the licensing reviewer". No kind here lists
`frontend` either: ask for it when the work changes UI, or add it to a kind of your own.

To leave a reviewer out of one review, say so when you start it. To replace one for good, add a file
with the same name to your own `.claude/reviewers/`; an empty file turns it off.
