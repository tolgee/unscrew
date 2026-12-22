---
name: code-layout
description: How code is laid out — units grown too long or bundling unrelated responsibilities, and files that do not read top-down.
categories: [code]
---

# Code Layout

Flag units of code that have grown too large to read comfortably, units that bundle work that would
read better split apart — independent of any size limit — and files that do not read from the top
down.

## Soft limits (guidance, not gates)

Treat these as the point where a reader starts to struggle, not as hard failures. A unit over the
limit is a prompt to look closely, not an automatic finding; a unit under it can still be worth
splitting (see below).

| Unit                      | Soft limit | Look hard past |
| ------------------------- | ---------- | -------------- |
| Function / method / block | 40 lines   | 60 lines       |
| Class / React component   | 200 lines  | 300 lines      |
| File / module             | 300 lines  | 500 lines      |
| Function parameters       | 3          | 5              |
| Nesting depth             | 2 levels   | 3 levels       |

Lines mean logical lines of code, not counting imports, blank lines, comments, or license headers. A
data-heavy file (constants, generated code, large literal tables, test fixtures) that is long only
because it holds a flat list is **not** a finding — length there carries no reading cost. Judge by
how hard the unit is to hold in your head, not by the raw number.

## The real check: what could be split off

Do not stop at the numbers. For each substantial function, class, or file in the changeset, ask what
distinct responsibilities it holds and whether pulling one out would make both halves clearer. Flag
these **even when no limit is broken**:

- A function that does several named phases in sequence (validate → transform → persist → notify)
  where each phase is a natural helper.
- A block that could be given a name — a semantic chunk you'd describe with a comment header is
  usually a function waiting to be extracted.
- A class holding two unrelated groups of methods/fields that don't touch each other's state — two
  objects wearing one name.
- A file mixing layers that this codebase keeps apart elsewhere (e.g. HTTP handling next to business
  rules next to persistence).
- Repeated shape across branches of a `when`/`switch`/`if` chain that a table or polymorphism would
  collapse.

Conversely, do **not** invent splits that hurt: extracting a helper used exactly once, called with
eight arguments, that only makes sense read inline is worse than leaving it. A split must leave each
piece independently understandable. When you propose one, name the concrete lines to lift out and
the unit they'd become.

## Rules

- Each finding cites the unit (`path:line`), its approximate size where size is the concern, and
  either the specific limit exceeded or — for a cohesion split — the distinct responsibility to lift
  out. "This is long" alone is not a finding; name what to do about it.
- Prefer the cohesion argument over the raw count. A 40-line function doing three unrelated things
  is a better finding than a 55-line function doing one thing linearly.
- Judge against how this codebase already sizes and structures similar units — match its norms, not
  an abstract ideal.
- Findings are suggestions, not defects, unless a unit is so large it's a genuine maintenance
  hazard. Accept a declined split when the author's reason is sound (cohesive despite length,
  splitting would scatter tightly-coupled logic, established pattern here).

## Generic code inside a feature directory

Flag a module that sits in a feature directory but has no dependency on that feature. If it imports
nothing feature-specific, and its name describes a general capability rather than the feature's
subject, it belongs in shared code where the next caller will find it.

```
// Flag: neither knows anything about onboarding
src/features/onboarding/confetti.ts
src/features/onboarding/countryFlag.tsx

// Fix
src/shared/confetti.ts
src/shared/form/countryFlag.tsx
```

Check the imports before flagging: a module that pulls in the feature's types or constants is
feature code however general its name sounds.

## Top-down ordering

A file reads from the top down: a function appears _before_ the lower-level functions it calls, so a
reader descends through the file like prose — high-level intent first, details below — without
scrolling up to find a definition.

- Within a file, are callers placed above the functions they call? For every function the work adds,
  moves, or gives a new caller, list its callers in the same file. It belongs below **all** of them.
  Being below the first caller is not enough, and neither is sitting next to a sibling of the same
  kind: a new function that calls the sibling above it is in the wrong place.
- Test files and fixtures follow the same order: the tests first, the helpers they call below them.
  Setup and teardown hooks may stay on top.
- Is the primary function of the file — the entry point, the thing a reader opens the file to
  understand — at the top? Flag a primary function placed last with its private helpers stacked
  above it.
- Is the ordering consistent across the changeset, not mixed file-to-file?

A UI component file may keep the component near the **bottom**, after the styled pieces and small
subcomponents it composes, where the codebase already orders its component files this way. The
exception is for component files only: a logic module that sits next to them (a parser, a builder, a
state machine, a hook) still puts its primary function first.

Properties, constants and constructors stay where the language's convention puts them; the rule is
about functions. Report a broken order as a finding even when it is small, and approve if nothing
else is wrong. Cite the specific function and the definition it should sit above (or below, for a
component file) in each finding.
