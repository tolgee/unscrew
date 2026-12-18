# Kinds and reviewers

A review kind, or kind for short, answers the question the review system cannot answer for itself:
**which reviewers run** for a sort of work. It also describes that sort of work to the caller, may
tell reviewers how to read it, and may set default approval guidance. It is a JSON file, not code —
adding one needs no change to the workflow.

## Where they live

Each config root may hold `review-kinds/<slug>.json`, `reviewers/<slug>.md` and
`rules/<slug>.reviewable.md`. Roots are read lowest precedence first: every reviewer plugin, then
the user's `~/.claude`, then the repo's `.claude`. A reviewer plugin's SessionStart hook adds its
root to `$UNSCREW_PLUGIN_ROOTS` each time it runs, and one session can run it more than once, so
roots of older versions stay in the list. Roots there with the same plugin name (from
`.claude-plugin/plugin.json`, else the directory name) are copies of one plugin, and only the one
listed last is read. `--plugin-root`, repeatable, replaces that list and reads every root it names.
A `--plugin-root` that does not exist is refused; any other root that does not exist is skipped.

Kinds **merge** across roots: their reviewer lists are **unioned**, and each prose field is taken
from the last root that sets it. Two plugins setting the same prose field of one kind refuse the
launch; a user or repo root may override either.

Reviewers **override**: a spec in a later root replaces the same slug from an earlier one, and
inherits whatever of `categories` and `model` it does not set itself. The same slug in two plugins
refuses the launch. A spec with an empty body, with or without frontmatter, **masks** its slug: it
never runs, which is how a user or repo drops a plugin's reviewer for good.

## The kind file

```json
{
  "description": "Code changes, committed or uncommitted, reviewed as a diff against a base.",
  "instructions": "A set of code changes — committed, uncommitted, or both — read as a diff against a stated base.",
  "approvalGuidance": "Withhold approval only when something is actually wrong.",
  "reviewers": ["code", "licensing-reviewer"]
}
```

| Field              | What it is                                                                                                                                                                                                                                                                                             |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `description`      | For the caller choosing a kind: what work this kind is for, and when another kind fits better. Reviewers never see it. Required of the merged kind.                                                                                                                                                    |
| `instructions`     | For reviewers: what they need to know about this sort of work and how to read it. Reviewers see it verbatim. The `--instructions` launch flag overrides it. Omit it and reviewers are told only the `target`. Keep it short — **how to obtain** the work belongs to the `target` launch arg, not here. |
| `approvalGuidance` | The default for this sort of work, telling reviewers when to approve. The `--approval-guidance` launch flag overrides it. Omit it and reviewers decide from their own roles.                                                                                                                           |
| `reviewers`        | Reviewer or rule slugs and category names, as strings. `"*"` is every reviewer and rule in every root, the user's `~/.claude/reviewers/` included — prefer an explicit list.                                                                                                                           |

A file that only adds reviewers to a kind another root defines carries `reviewers` alone; a prose
field there would replace the other root's rather than add to it. A file carrying only prose fields
retunes a kind another root enrols.

## The reviewers that run

The kind's entries plus `--include`, each expanded (a category to its reviewers, `"*"` to all),
minus everything `--ignore` expands to, minus masked reviewers. Ignore always wins.

A reviewer without a category runs only when a kind lists it or `--include` names it. That is the
way to keep a very specific reviewer out of every bundle: `make-workflow.py list` shows it under
`uncategorised`, and a caller names it with `--include` when its `description` matches what the work
touches. That description is all the caller selects on, so it says which work calls for the
reviewer. `unusedIgnores` lists the `--ignore` names that matched no selected reviewer.

## Reviewers vs rules

Both take the same optional frontmatter:

```markdown
---
description: One short line saying what this reviewer checks.
model: fable
categories: [code, plan]
---
```

- `description` — one line for the caller choosing reviewers.
- `model` — `haiku`, `sonnet`, `opus` (the default) or `fable`, capped by the launch's `--model`,
  and ignored when the launch passes `--model-override`. Any other value refuses.
- `categories` — an inline list of names. A category carries no prose: it is only a name a kind,
  `--include` or `--ignore` can select by.

The two shapes:

- **A reviewer** — `reviewers/<slug>.md`. Its body is the reviewer's full role.
- **A rule** — `rules/<slug>.reviewable.md`. A rule is a _single_ project rule the reviewer checks
  nothing else against ("Report ONLY violations of this one rule"). Its **body is the rule text**.
  Optional `paths:` frontmatter scopes it to matching files; when nothing under review falls in that
  scope the role simply finds nothing:

  ```markdown
  ---
  paths:
    - "**/db/changelog/**/*.xml"
  ---

  # <the one rule, stated so a reviewer can check the work against it>
  ```
