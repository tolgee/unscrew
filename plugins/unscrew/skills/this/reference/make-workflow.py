#!/usr/bin/env python3
"""Generate the wrapper workflow that launches — or resumes — an unscrew review.

The workflow script itself has no filesystem: the runtime injects `args`, `agent`, `parallel`,
`pipeline`, `phase` and `log`, and nothing else. Everything it needs about the config roots — which
review kinds exist, what they say, which reviewer specs are on disk — therefore has to arrive in
its args.

A workflow script may call `workflow()` on another script, so both modes write a wrapper file with
the args as literals and hand you a path to launch. `resume` additionally reconstructs where the
dead run got to from its own durable artifacts.

Usage:
  make-workflow.py launch --goal G --target T [--kind K] [--include A,B] [--ignore C] --project-root J

  make-workflow.py list --project-root J

  make-workflow.py resume --journal JOURNAL.jsonl --reply-base BASE [--add-reviewers A,B] [--drop-reviewers C] --project-root J

Everything else has a default. The workflow script is derived from this file's own location; the
plugin roots from `$UNSCREW_PLUGIN_ROOTS`, where reviewer plugins register themselves; the user
root from `~/.claude`; and the work directory holding the reply, wrapper and notes files from the
session's scratchpad, unless `--work-dir` names another place. The workflow script is copied beside
the wrapper, which launches the copy. To review the plugin with itself, drop `--project-root` and
add `--no-user-root`, so only the plugin roots' reviewers take part. See --help for the rest.

A resume asks the caller for nothing it can read itself. Every launch writes its args to
`<replyBase>.launch.json` beside the run, and a resume reads that sidecar for launch params and the
defenses directory to inherit, the journal for the round to continue at and which reviewers still
have open findings, and the reply files for any `goal`/`target` the caller overrode mid-run.
`--goal`/`--target` are overrides for a caller that wants to change them, not questions. So is
`--caller-agent`, which a resume driven from a different agent than the launch has to pass.
`--add-reviewers`/`--drop-reviewers` change the launch's include and ignore lists for the resumed
run.

Prints one JSON line: {out, replyPath, notesPath, defensesPath, roots, plugins, masked, …} — plus
{fromRound} on a resume. `list` prints {kinds, categories, uncategorised, masked, plugins} instead.
"""

import argparse
import glob
import json
import os
import re
import secrets
import shutil
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))  # <plugin>/skills/this/reference
PLUGIN_ROOT = os.path.normpath(os.path.join(HERE, "..", "..", ".."))
DEFAULT_SCRIPT = os.path.join(PLUGIN_ROOT, "workflow", "unscrew.js")
DEFAULT_USER_ROOT = os.path.expanduser("~/.claude")


def main():
    parser = argparse.ArgumentParser(add_help=True)
    modes = parser.add_subparsers(dest="mode", required=True)

    launch = modes.add_parser("launch", help="scan the config roots and write a wrapper that starts a fresh review")
    add_common(launch)
    launch.add_argument("--goal", required=True)
    launch.add_argument("--target", required=True)
    launch.add_argument("--kind")
    launch.add_argument("--include", action="append", default=[], help="comma-separated reviewers or categories to add")
    launch.add_argument("--ignore", action="append", default=[], help="comma-separated reviewers or categories to remove")
    launch.add_argument("--model")
    launch.add_argument("--model-override")
    launch.add_argument("--approval-guidance")
    launch.add_argument("--instructions")
    launch.add_argument("--confirming-rounds", type=int)
    launch.add_argument("--batching", type=int)

    resume = modes.add_parser(
        "resume", help="rebuild a dead run's args from its own artifacts and write a wrapper that continues it"
    )
    add_common(resume)
    resume.add_argument("--journal", required=True, help="the journal of the run being resumed")
    resume.add_argument("--reply-base", required=True, help="that run's replyPath without the .json suffix")
    resume.add_argument("--goal", help="override the goal the run was launched with")
    resume.add_argument("--target", help="override the target the run was launched with")
    resume.add_argument(
        "--add-reviewers", action="append", default=[], help="comma-separated reviewers or categories to run from now on"
    )
    resume.add_argument(
        "--drop-reviewers", action="append", default=[], help="comma-separated reviewers or categories to stop running"
    )

    add_roots(modes.add_parser("list", help="print the review kinds, categories and masked reviewers the roots define"))

    opts = parser.parse_args()
    if opts.no_user_root:
        opts.user_root = None
    print(json.dumps({"launch": do_launch, "resume": do_resume, "list": do_list}[opts.mode](opts)))


def add_common(parser):
    add_roots(parser)
    parser.add_argument(
        "--caller-agent",
        help="the agent the round pings are sent to: what you would pass as SendMessage's `to` to message "
        "yourself. The top-level agent is `main` (the default), not the session's display name",
    )
    parser.add_argument(
        "--work-dir",
        help="where the run's reply, wrapper, script copy, notes and defenses files go (default: the session's scratchpad)",
    )
    parser.add_argument("--script", default=DEFAULT_SCRIPT, help="absolute path to workflow/unscrew.js")
    parser.add_argument("--reply-path", help="defaults to a freshly minted path in the work directory")
    parser.add_argument("--out", help="where to write the wrapper; defaults beside the reply path")


def add_roots(parser):
    parser.add_argument("--project-root", help="the repository's .claude directory, where its reviewers and kinds are read from")
    parser.add_argument("--user-root", default=DEFAULT_USER_ROOT if os.path.isdir(DEFAULT_USER_ROOT) else None)
    parser.add_argument("--no-user-root", action="store_true", help="skip ~/.claude even though it exists")
    parser.add_argument(
        "--plugin-root", action="append", help="repeatable; replaces the roots registered in $UNSCREW_PLUGIN_ROOTS"
    )


def do_launch(opts):
    roots = scan_roots(opts)
    opts.kind = (opts.kind or "").strip().lower()

    for label, value in (("--goal", opts.goal), ("--target", opts.target)):
        if not value.strip():
            die(f"{label} must not be empty — reviewers are told nothing about the work otherwise")

    paths = mint_paths(opts, opts.goal, opts.kind or "review")
    args = {
        "goal": opts.goal,
        "target": opts.target,
        "replyPath": paths["replyPath"],
        "defensesPath": make_defenses_dir(paths["defensesPath"]),
        "systemRoot": PLUGIN_ROOT,
        "discovery": discovery_arg(roots),
    }
    for key, value in (
        ("kind", opts.kind),
        ("include", names_in(opts.include)),
        ("ignore", names_in(opts.ignore)),
        ("callerAgent", check_caller_agent(opts.caller_agent)),
        ("model", opts.model),
        ("modelOverride", opts.model_override),
        ("approvalGuidance", opts.approval_guidance),
        ("instructions", opts.instructions),
        ("confirmingRounds", opts.confirming_rounds),
        ("batching", opts.batching),
    ):
        if value not in (None, "", []):
            args[key] = value

    write_wrapper(opts, paths["out"], args, "unscrew-launch", f"Launch an unscrew review — {GENERATED}")
    write_sidecar(args["replyPath"], sidecar_for(opts, args, roots, paths["notesPath"]))
    return {
        "out": paths["out"],
        "replyPath": args["replyPath"],
        "notesPath": paths["notesPath"],
        "defensesPath": args["defensesPath"],
        **({"kind": opts.kind} if opts.kind else {}),
        **root_report(roots),
    }


def do_list(opts):
    """Repeats roster.js's kind-merge rule: a change to one side must be made on the other."""
    roots = scan_roots(opts)
    kinds = {}
    for entry in roots:
        for file in entry.get("kindFiles", []):
            try:
                parsed = json.loads(file["text"])
            except ValueError as err:
                die(f"the review kind {file['slug']!r} in {entry['root']} is not valid JSON: {err}")
            kind = kinds.setdefault(file["slug"], {"slug": file["slug"], "description": "", "reviewers": []})
            kind["description"] = parsed.get("description") or kind["description"]
            kind["reviewers"] += [name for name in parsed.get("reviewers", []) if name not in kind["reviewers"]]
    categories, uncategorised = {}, []
    for slug, file in sorted(winning_specs(roots).items()):
        if file["masked"]:
            continue
        described = {"slug": slug, "description": file.get("description", "")}
        for category in file["categories"]:
            categories.setdefault(category, []).append(described)
        if not file["categories"]:
            uncategorised.append(described)
    return {
        "kinds": [kinds[slug] for slug in sorted(kinds)],
        "categories": dict(sorted(categories.items())),
        "uncategorised": uncategorised,
        "masked": masked_slugs(roots),
        "plugins": plugin_summary(roots),
    }


def do_resume(opts):
    launch = load_json(sidecar_path(opts.reply_base), "launch sidecar")
    if not isinstance(launch, dict):
        die(f"launch sidecar {sidecar_path(opts.reply_base)!r} must contain a JSON object")

    # Rescanned, never replayed from the sidecar: reviewers may have been added or edited since the
    # run died, and a resume that reviewed against the dead run's roster would silently miss them.
    roots = scan_roots(opts)

    work = work_under_review(launch, opts, opts.reply_base)
    paths = mint_paths(opts, work.get("goal", "review"), launch.get("kind", "review"))
    notes_path = launch.get("notesPath") or paths["notesPath"]
    # Whoever resumes is whoever the pings must now go to, so this one overrides the sidecar rather than
    # being carried from it: a resume driven from a different agent than the launch is the normal case.
    resumed_by = {"callerAgent": check_caller_agent(opts.caller_agent)} if opts.caller_agent else {}
    args = {
        **{key: launch[key] for key in DIALS_CARRIED_ACROSS_RUNS if key in launch},
        **work,
        **resumed_by,
        **changed_selection(launch, names_in(opts.add_reviewers), names_in(opts.drop_reviewers)),
        "replyPath": paths["replyPath"],
        "defensesPath": inherit_defenses(launch["defensesPath"], paths["defensesPath"]),
        "systemRoot": PLUGIN_ROOT,
        "discovery": discovery_arg(roots),
        "resume": {
            "fromRound": from_round(opts.journal, launch),
            "openFindingReviewers": open_reviewers(opts.journal, launch),
        },
    }

    write_wrapper(opts, paths["out"], args, "unscrew-resume", f"Resume an unscrew review — {GENERATED}")
    # Both ride along so a resume of THIS run knows where it got to even if it dies before journaling.
    carried = {key: args["resume"][key] for key in ("fromRound", "openFindingReviewers")}
    write_sidecar(paths["replyPath"], {**sidecar_for(opts, args, roots, notes_path), **carried})

    return {
        "out": paths["out"],
        "replyPath": paths["replyPath"],
        "notesPath": notes_path,
        "defensesPath": args["defensesPath"],
        "fromRound": args["resume"]["fromRound"],
        **root_report(roots),
    }


def changed_selection(launch, added, dropped):
    if not added and not dropped:
        return {}
    ignore = [name for name in launch.get("ignore", []) if name not in added]
    return {"include": launch.get("include", []) + added, "ignore": ignore + dropped}


def names_in(flags):
    return [name.strip() for flag in flags for name in flag.split(",") if name.strip()]


def discovery_arg(roots):
    stripped = []
    for entry in roots:
        if entry["exists"]:
            files = [{key: value for key, value in f.items() if key != "description"} for f in entry["files"]]
            entry = {**entry, "files": files}
        stripped.append(entry)
    return {"roots": stripped}


def root_report(roots):
    return {"roots": root_summary(roots), "plugins": plugin_summary(roots), "masked": masked_slugs(roots)}


def plugin_summary(roots):
    return [{"name": e["name"], "root": e["root"]} for e in roots if e["key"] == "plugin"]


def masked_slugs(roots):
    return sorted(slug for slug, file in winning_specs(roots).items() if file["masked"])


def winning_specs(roots):
    """Repeats roster.js's override rule: a change to one side must be made on the other."""
    return {spec_slug(file["path"]): file for entry in roots for file in entry.get("files", [])}


def scan_roots(opts):
    """One entry per config root, lowest precedence first: every plugin root, then the user and
    project roots the caller named."""
    roots = [{**scan_root("plugin", root), "name": name} for name, root in plugin_roots(opts)]
    for key in ("user", "project"):
        raw = getattr(opts, f"{key}_root", None)
        if raw is not None:
            roots.append(scan_root(key, absolute_root(raw, f"--{key}-root")))
    inherit_metadata(roots)
    return roots


def plugin_roots(opts):
    if opts.plugin_root:
        return [pair_with_plugin_name(plugin_dir(raw)) for raw in opts.plugin_root]
    registered = os.environ.get("UNSCREW_PLUGIN_ROOTS", "").split(":")
    # A plugin's SessionStart hook appends its root each time it runs, so roots of older copies stay in the list.
    last_root_by_name = dict(pair_with_plugin_name(absolute_root(raw, "UNSCREW_PLUGIN_ROOTS")) for raw in registered if raw)
    return sorted(last_root_by_name.items())


def plugin_dir(raw):
    root = absolute_root(raw, "--plugin-root")
    if not os.path.isdir(root):
        die(f"--plugin-root takes the path of a plugin directory, and {root!r} is not a directory")
    return root


def pair_with_plugin_name(root):
    manifest = os.path.join(root, ".claude-plugin", "plugin.json")
    name = os.path.isfile(manifest) and load_json(manifest, "plugin manifest").get("name")
    return name or os.path.basename(root), root


def absolute_root(raw, label):
    return os.path.abspath(os.path.expanduser(check_root(raw, label)))


def scan_root(key, root):
    entry = {"key": key, "root": root, "exists": os.path.isdir(root)}
    if entry["exists"]:
        entry["kindFiles"] = read_kinds(root)
        entry["files"] = read_specs(root)
    return entry


def read_kinds(root):
    """Every review-kinds/*.json in this root, byte for byte."""
    found = []
    for path in sorted(glob.glob(os.path.join(root, "review-kinds", "*.json"))):
        if not os.path.isfile(path):
            continue
        try:
            with open(path, encoding="utf-8") as f:
                text = f.read()
        except OSError as err:
            die(f"could not read the review kind {path!r}: {err}")
        except ValueError as err:
            die(f"the review kind {path!r} is not valid UTF-8: {err}")
        found.append({"slug": os.path.basename(path)[: -len(".json")], "text": text})
    return found


def read_specs(root):
    """Every reviewer and reviewable-rule spec in this root, whether or not a kind lists it, with
    its frontmatter metadata."""
    paths = sorted(glob.glob(os.path.join(root, "reviewers", "*.md"))) + sorted(
        glob.glob(os.path.join(root, "rules", "*.reviewable.md"))
    )
    return [{"path": p, **read_spec_metadata(p)} for p in paths if os.path.isfile(p)]


# The workflow's MODEL_RANK; model-tiers.test.mjs holds the two in step.
MODELS = ("haiku", "sonnet", "opus", "fable")


def read_spec_metadata(path):
    """{masked} plus whichever of `categories` / `model` / `description` the file's frontmatter sets.

    A key the file does not set is left out rather than defaulted, so `inherit_metadata` can tell it
    from one set to empty.
    """
    try:
        with open(path, encoding="utf-8") as f:
            lines = f.read().splitlines()
    except (OSError, ValueError) as err:
        die(f"could not read the reviewer spec {path!r}: {err}")
    end = next((i for i, line in enumerate(lines) if i and line.strip() == "---"), None)
    if not lines or lines[0].strip() != "---" or end is None:
        return {"masked": not "".join(lines).strip()}
    meta = {"masked": not "".join(lines[end + 1 :]).strip()}
    for line in lines[1:end]:
        key, _, value = line.partition(":")
        value = value.strip()
        if key == "model":
            if value not in MODELS:
                die(f"{path}: `model` must be one of {', '.join(MODELS)}, got {value!r}")
            meta["model"] = value
        elif key == "categories":
            if not (value.startswith("[") and value.endswith("]")):
                die(f"{path}: `categories` must be an inline list like [a, b], got {value!r}")
            meta["categories"] = [c.strip().strip("\"'") for c in value[1:-1].split(",") if c.strip()]
        elif key == "description":
            meta["description"] = value
    return meta


def spec_slug(path):
    """Repeats `describeReviewerFile` in roster.js: a change to one side must be made on the other."""
    name = os.path.basename(path)
    if os.path.basename(os.path.dirname(path)) == "rules":
        return name.removesuffix(".reviewable.md")
    return name.removesuffix(".md")


def inherit_metadata(roots):
    winner = {}
    for entry in roots:
        for file in entry.get("files", []):
            earlier = winner.get(spec_slug(file["path"]), {})
            for key in ("categories", "model"):
                if key not in file and key in earlier:
                    file[key] = earlier[key]
            file.setdefault("categories", [])
            winner[spec_slug(file["path"])] = file


def root_summary(roots):
    return [
        {
            "key": e["key"],
            "root": e["root"],
            "exists": e["exists"],
            "kinds": len(e.get("kindFiles", [])),
            "specs": len(e.get("files", [])),
        }
        for e in roots
    ]


def mint_paths(opts, goal, kind):
    """Where this run's reply, wrapper, notes and defenses files go.

    One token per run, so two reviews of the same work never read each other's replies, and no token
    on the notes so they still share one record of it. A resume takes its notes path from the sidecar
    instead — `sidecar_for` says why. The defenses directory is tokened like the reply: a resume
    copies the dead run's concessions into a fresh one rather than writing into the same directory a
    run that may not be dead is still using. Nothing here is named by the target, so no reviewer
    reads a path and finds the caller's own notes.
    """
    work = ensure_work_dir(opts)
    stem = f"{slugify(goal)[:32].strip('-')}-{slugify(kind)}"
    token = secrets.token_hex(3)
    minted = {
        "replyPath": os.path.join(work, f"{stem}-{token}.json"),
        "out": os.path.join(work, f"{stem}-{token}.js"),
        "notesPath": os.path.join(work, f"{stem}-notes.md"),
        "defensesPath": os.path.join(work, f"{stem}-{token}-defenses"),
    }
    for key, flag, override in (("replyPath", "--reply-path", opts.reply_path), ("out", "--out", opts.out)):
        if override:
            minted[key] = check_path(override, flag)
    return minted


def slugify(text):
    return re.sub(r"-{2,}", "-", re.sub(r"[^a-z0-9]+", "-", text.lower())).strip("-") or "review"


def ensure_work_dir(opts):
    """The directory the run's reply, wrapper, script copy, notes and defenses files go in, on disk and safe to
    interpolate, or a death."""
    if opts.work_dir:
        work = os.path.abspath(os.path.expanduser(check_root(opts.work_dir, "--work-dir")))
    else:
        work = session_scratchpad()
        if not work:
            die(
                "could not find this session's scratchpad directory, so pass --work-dir: a directory inside the "
                "working directory, or one the session has added, where the run's files may go"
            )
    check_path(work, "the work directory")
    try:
        os.makedirs(work, exist_ok=True)
    except OSError as err:
        die(f"could not create the work directory {work!r}: {err}")
    return work


def session_scratchpad():
    """Where the run's files go by default: inside the scratchpad Claude Code keeps for this session, at
    <temp>/claude-<uid>/<project>/<session id>/scratchpad. It is the one place outside the working directory
    the Workflow tool loads a `scriptPath` from: see skills/internals/reference/workflow-runtime.md."""
    session = os.environ.get("CLAUDE_CODE_SESSION_ID")
    if not session or not hasattr(os, "getuid"):
        return None
    for base in dict.fromkeys((tempfile.gettempdir(), "/tmp")):
        root = os.path.join(base, f"claude-{os.getuid()}")
        for home in glob.glob(os.path.join(glob.escape(root), "*", glob.escape(session))):
            return os.path.join(os.path.realpath(home), "scratchpad", "unscrew")
    return None


def make_defenses_dir(path):
    """The root the judge writes accepted defenses under.

    Only the root: the per-reviewer subdirectories are the judge's to create, because the
    roster is resolved inside the workflow.
    """
    try:
        os.makedirs(path, exist_ok=True)
    except OSError as err:
        die(f"could not create the defenses directory {path!r}: {err}")
    return path


GENERATED = "generated by make-workflow.py; do not edit."

WRAPPER = """export const meta = {{
  name: '{name}',
  description: '{description}',
}}

return await workflow({script}, {args})
"""


def write_wrapper(opts, out, args, name, description):
    launched = copy_script_beside(opts.script, out)
    # ensure_ascii escapes U+2028/U+2029, which are legal in JSON strings but were line terminators
    # in JS string literals. indent keeps every line under the 4,096 characters the Workflow
    # approval dialog can render; past that it withholds approval and only offers "No".
    body = WRAPPER.format(
        name=name,
        description=description,
        script=json.dumps({"scriptPath": launched}, ensure_ascii=True),
        args=json.dumps(args, ensure_ascii=True, indent=2),
    )
    try:
        with open(out, "w", encoding="utf-8") as f:
            f.write(body)
    except OSError as err:
        die(f"could not write {out!r}: {err}")


def copy_script_beside(script, out):
    """The Workflow tool refuses a `scriptPath` outside the session's directories, which the plugin
    rarely is inside and the work directory normally is: see skills/internals/reference/workflow-runtime.md."""
    copy = f"{os.path.splitext(out)[0]}.unscrew.js"
    try:
        shutil.copyfile(check_path(script, "--script"), copy)
    except OSError as err:
        die(f"could not copy the workflow script {script!r} to {copy!r}: {err}")
    return copy


DIALS_CARRIED_ACROSS_RUNS = (
    "goal",
    "target",
    "kind",
    "include",
    "ignore",
    "callerAgent",
    "model",
    "modelOverride",
    "approvalGuidance",
    "instructions",
    "batching",
    "confirmingRounds",
)


def sidecar_for(opts, args, roots, notes_path):
    """What a resume of this run needs, plus what a human reading the file needs to recognise it.

    `notesPath` is carried rather than re-derived because it is the identity of the *review*, not of
    the run: minting it again from the goal would hand a caller who repointed the goal mid-run a
    fresh, empty notes file and lose every defense and decision recorded in the old one.

    `defensesPath` is this run's own, not the review's: it is what a resume of this run copies its
    inherited concessions FROM, which is the only reason it is recorded.

    `roots` and `script` are the human's half: a resume rescans the roots it is given rather than
    replaying these, because a reviewer added since the run died belongs in the resumed roster.
    """
    return {
        **{key: args[key] for key in DIALS_CARRIED_ACROSS_RUNS if key in args},
        "notesPath": notes_path,
        "defensesPath": args["defensesPath"],
        "roots": root_summary(roots),
        "script": opts.script,
    }


def write_sidecar(reply_path, payload):
    """Record what a run was launched with, beside the run.

    Fatal: without this file the run cannot be resumed at all, and the caller should learn that now
    rather than after a death.
    """
    try:
        with open(sidecar_path(reply_base_of(reply_path)), "w", encoding="utf-8") as f:
            json.dump(payload, f)
    except OSError as err:
        die(f"could not write the launch sidecar for {reply_path!r}: {err}")


def sidecar_path(reply_base):
    return f"{reply_base}.launch.json"


def reply_base_of(reply_path):
    return reply_path[: -len(".json")] if reply_path.endswith(".json") else reply_path


def work_under_review(launch, opts, reply_base):
    """What the resumed run reviews, in precedence order.

    What the run was launched with, then what the caller repointed it to during that run, then what
    it is asking for on this resume.
    """
    resolved = {key: launch[key] for key in ("goal", "target") if key in launch}
    resolved.update(overrides_from(reply_base))
    resolved.update({key: value for key, value in (("goal", opts.goal), ("target", opts.target)) if value})
    return resolved


def overrides_from(reply_base):
    """{goal, target} as the caller repointed them DURING the run being resumed.

    Only that run: every sidecar records the values its own run started with, so an override made
    before an earlier death is already baked into the sidecar this resume reads.

    The caller is never asked to restate these: asking is a chance to get them wrong, and its own
    reply files already hold whatever it changed them to.
    """
    found = {}
    for _round_no, path in last_reply_of_each_round(reply_base):
        reply = read_reply(path)
        # A `stop` reply is never applied, so its fields describe a round that never ran; harvesting
        # one would resume against work the dead run never actually reviewed.
        if not isinstance(reply, dict) or reply.get("action") != "continue":
            continue
        for key in ("goal", "target"):
            value = reply.get(key)
            if isinstance(value, str) and value.strip():
                found[key] = value
    return found


def last_reply_of_each_round(reply_base):
    """The file each round ended on, oldest round first.

    A reply the run rejected is re-asked at `<reply>.retry<N>`, so every attempt but the last is one
    the run refused and applied nothing from. Only a round that exhausted its retries ends on a file
    that was itself rejected, and then there is nothing better on disk to read.
    """
    ended_on = {}
    for round_no, path in reply_files(reply_base):
        ended_on[round_no] = path
    return sorted(ended_on.items())


def reply_files(base):
    """(round, path) for each of the caller's replies, oldest first.

    Ordered numerically: a plain sort puts r10 before r3, which silently loses a late override to
    the earlier value it replaced. A round can hold several files: the workflow rejects a reply
    carrying a malformed field and re-asks at `<reply>.retry<N>`, so the base file may be one the
    run discarded and only the last retry is what it acted on.
    """
    found = []
    for path in glob.glob(f"{base}.r*.json*"):
        match = re.fullmatch(re.escape(base) + r"\.r(\d+)\.json(?:\.retry(\d+))?", path)
        if match:
            found.append((int(match.group(1)), int(match.group(2) or 0), path))
    return [(round_no, path) for round_no, _attempt, path in sorted(found)]


def read_reply(path):
    """A reply file, or None if it is unreadable — the run rejected such a file and re-asked, so dying on
    one here would block the resume over a file the dead run itself ignored."""
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError) as err:
        warn(f"skipping unreadable reply file {path!r}: {err}")
        return None


def from_round(journal, launch):
    """The round to continue at: one past the highest the resumed run reached.

    Round numbers are only an index into the journal — a resumed run writes its own — so
    highest-plus-one is always safe and always monotonic. A run that died before journaling anything
    reached no round of its own, and then the round it was itself resumed at still stands.
    """
    return max((at for at, _ in journal_results(journal)), default=launch.get("fromRound", 1) - 1) + 1


def open_reviewers(journal, launch):
    """Reviewers whose most recent verdict was neither `approved` nor `not-applicable`.

    A reviewer that crashed in the dying round wrote no verdict, so it falls back to its last
    successful one and may not be among the reviewers the resumed run runs first. It still runs with
    the other reviewers once those approve, so nothing is skipped — the round is only ordered
    differently than the dead run would have ordered it. A run that died before journaling a verdict
    knows nothing of its own, and then what it was itself resumed with still stands — the same
    fallback `from_round` takes.
    """
    latest = {}
    for at, result in journal_results(journal):
        for verdict in result.get("verdicts") or []:
            if not (isinstance(verdict, dict) and isinstance(verdict.get("reviewer"), str)):
                continue
            name = verdict["reviewer"]
            if name not in latest or at >= latest[name][0]:
                latest[name] = (at, verdict.get("outcome"))
    if not latest:
        return launch.get("openFindingReviewers", [])
    return sorted(name for name, (_, outcome) in latest.items() if outcome not in ("approved", "not-applicable"))


def journal_results(journal):
    """Every round-stamped agent result the resumed run recorded, as (round, result)."""
    try:
        handle = open(journal, encoding="utf-8")
    except OSError as err:
        die(f"could not read journal {journal!r}: {err}")
    with handle as f:
        for line in f:
            try:
                parsed = json.loads(line)
            except ValueError:
                # a partial final line from a journal still being appended costs one line, not the run
                continue
            result = parsed.get("result") if isinstance(parsed, dict) else None
            if isinstance(result, dict) and isinstance(result.get("round"), int):
                yield result["round"], result


def inherit_defenses(source, into):
    """Copy the resumed run's accepted defenses into this run's own directory.

    Each resume copies forward, so the run being resumed already holds every concession made before it
    and no older run is ever read. A source that is not there crashes, deliberately: the concessions are
    gone, nothing here can conjure them back, and a resume that quietly starts empty would hand the reviewers
    a review it thinks has conceded nothing.
    """
    shutil.copytree(source, into)
    return into


def check_path(value, label):
    if not isinstance(value, str) or not value.startswith("/"):
        die(f"{label} must be an absolute path, got {value!r}")
    # Why these characters: see SAFE_PATH in workflow/src/config/launch-args.js. The two are held in
    # step by workflow/test/cases/path-vocabulary-sync.test.mjs.
    if re.search(r'["$`\\*?\[\]\x00-\x1f]', value):
        die(
            f"{label} must not contain a double quote, $, backtick, backslash, glob characters or control "
            f"characters, got {value!r}"
        )
    return value


# The set SendMessage accepts as a `to`; SAFE_CALLER_AGENT in launch-args.js is the other half.
CALLER_AGENT = re.compile(r"[A-Za-z0-9][A-Za-z0-9_-]{0,63}")


def check_caller_agent(value):
    if value is None:
        return None
    if not CALLER_AGENT.fullmatch(value):
        die(
            f"--caller-agent must be a name SendMessage accepts as `to` (letters, digits, underscore, dash; "
            f"64 chars max), got {value!r} — a session display name is not one. The top-level agent is `main`"
        )
    return value


def check_root(value, label):
    if not isinstance(value, str) or not (value.startswith("/") or value.startswith("~/")):
        die(f"{label} must be an absolute path or start with '~/', got {value!r}")
    if "${" in value or "\n" in value or "\r" in value:
        die(f"{label} must be a fully expanded single-line path, got {value!r}")
    return value


def load_json(path, what):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except OSError as err:
        die(f"could not read {what} {path!r}: {err}")
    except ValueError as err:
        die(f"{what} {path!r} is not valid JSON: {err}")


def die(message):
    sys.exit(f"make-workflow: {message}")


def warn(message):
    print(f"make-workflow: {message}", file=sys.stderr)


if __name__ == "__main__":
    main()
