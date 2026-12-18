#!/usr/bin/env python3
"""Contract test for reference/make-workflow.py — the only way a review starts or continues.

`launch` is covered end to end by test/cases/generated-wrapper.test.mjs, which runs its output
through the real workflow; what is asserted here is the scan itself against directories built on
disk, plus the refusals that stop a bad launch before it costs a workflow.

`resume` fixtures mirror a dead run's durable artifacts: the `<replyBase>.launch.json` sidecar its
launch wrote, a journal carrying verdicts and ruling decisions, the reply files the caller
wrote each round, and the defenses directory its judges filled. Asserts that the caller is
asked for nothing those already say — the dials, the round to continue at, who is still open — that
each resume copies the concessions forward into a directory of its own, and that prose embeds as
valid JS. Run standalone or via workflow/verify.mjs.
"""

import json
import os
import re
import runpy
import subprocess
import sys
import tempfile

CAPTURE = {"capture_output": True, "text": True}
os.environ.pop("UNSCREW_PLUGIN_ROOTS", None)
os.environ.pop("CLAUDE_CODE_SESSION_ID", None)

HERE = os.path.dirname(os.path.abspath(__file__))
SCRIPT = os.path.join(HERE, "..", "..", "skills", "this", "reference", "make-workflow.py")

# Prose that has broken naive embedding before: a raw newline and a quote end the JS string literal,
# a backslash escapes the next char, and U+2028 is legal in JSON but was a line terminator in JS.
NASTY = 'line one\nline "two" with a \\ backslash\u2028and a U+2028'

JOURNAL = [
    {
        "type": "result",
        "agentId": "a1",
        "result": {"round": 1, "verdicts": [{"reviewer": "A", "outcome": "changes-requested", "findings": [{"title": "M1"}]}]},
    },
    # A/M1 was argued and REJECTED — the caller was meant to fix it, so it must not come back.
    {
        "type": "result",
        "agentId": "a2",
        "result": {
            "round": 2,
            "decisions": [
                {
                    "reviewer": "A",
                    "findingTitle": "M1",
                    "accepted": False,
                    "reason": "vague",
                }
            ],
        },
    },
    # A/M2 was ACCEPTED — the concession outlives the run as a file in the defenses directory.
    {
        "type": "result",
        "agentId": "a3",
        "result": {
            "round": 4,
            "decisions": [
                {
                    "reviewer": "A",
                    "findingTitle": "M2",
                    "accepted": True,
                    "reason": "fair",
                }
            ],
        },
    },
    # Where the roster stood when it died: A still asking for changes, B satisfied, C out of scope.
    {
        "type": "result",
        "agentId": "a4",
        "result": {
            "round": 5,
            "verdicts": [
                {"reviewer": "A", "outcome": "changes-requested", "findings": [{"title": "M3"}]},
                {"reviewer": "B", "outcome": "approved", "findings": []},
                {"reviewer": "C", "outcome": "not-applicable", "findings": []},
            ],
        },
    },
    # tolerance: junk lines must not take the run down
    None,
    [1, 2, 3],
]

# The caller repointed the target twice. Round 10 is numerically later but sorts BEFORE round 3 as a
# string, so a plain sort would resume against the target the caller had already moved off.
REPLIES = {
    1: {"action": "continue", "newDefenses": []},
    3: {"action": "continue", "newDefenses": [], "target": "the OLD target"},
    10: {"action": "continue", "newDefenses": [], "target": "the NEW target"},
}

SIDECAR = {
    "goal": "the goal",
    "target": "the target",
    "kind": "changes",
    "model": "opus",
    "modelOverride": "some-model",
    "approvalGuidance": NASTY,
    "instructions": "read it as tooling",
    "batching": 2,
    "confirmingRounds": 3,
    "roots": [{"key": "plugin", "root": "/plug", "exists": True, "kinds": 1, "specs": 2}],
    "script": "/plugin/workflow/unscrew.js",
}


def config_roots(tmp):
    """A plugin root and a project root on disk, as the generator will find them.

    The project root overrides B and adds a rule, so a scan that merged or deduplicated the roots
    would show up as a missing entry rather than as an equally plausible one.
    """
    plug, proj = os.path.join(tmp, "plug"), os.path.join(tmp, "proj")
    for path, body in (
        (f"{plug}/review-kinds/changes.json", json.dumps({"description": "d", "reviewers": ["A", "B"]})),
        (f"{plug}/review-kinds/plan.json", json.dumps({"description": "d", "reviewers": ["A"]})),
        (f"{plug}/reviewers/A.md", "# A"),
        (f"{plug}/reviewers/B.md", "# B"),
        (f"{proj}/review-kinds/changes.json", json.dumps({"reviewers": ["C"]})),
        (f"{proj}/reviewers/B.md", "---\nmodel: sonnet\ndescription: B for list\n---\n# B again"),
        (f"{proj}/rules/C.reviewable.md", "# C"),
        (f"{proj}/rules/not-a-rule.md", "# skipped: only *.reviewable.md is a rule spec"),
    ):
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "w") as f:
            f.write(body)
    return plug, proj


WORKFLOW_SOURCE = "// the workflow script\n"


def workflow_script(tmp):
    path = os.path.join(tmp, "shipped", "unscrew.js")
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w") as f:
        f.write(WORKFLOW_SOURCE)
    return path


def launch(tmp, extra=None, kind="changes"):
    plug, proj = config_roots(tmp)
    out = os.path.join(tmp, "launch.js")
    argv = [
        sys.executable,
        SCRIPT,
        "launch",
        "--goal",
        "the goal",
        "--target",
        "the target",
        "--script",
        workflow_script(tmp),
        "--plugin-root",
        plug,
        "--project-root",
        proj,
        "--no-user-root",
        "--work-dir",
        os.path.join(tmp, "work"),
        "--out",
        out,
    ]
    return subprocess.run(argv + (["--kind", kind] if kind else []) + (extra or []), **CAPTURE), out


def dead_run(tmp, journal=JOURNAL, replies=REPLIES, sidecar=SIDECAR):
    """A dead run's artifacts on disk: its journal, its reply files, the sidecar its launch wrote, and the
    defenses directory holding what it conceded — which is the only record of that."""
    journal_path = os.path.join(tmp, "journal.jsonl")
    with open(journal_path, "w") as f:
        for rec in journal:
            f.write(json.dumps(rec) + "\n")
        f.write("{partial line still being appended")
    base = os.path.join(tmp, "review-abc123")
    # An int key is that round's first reply file; a string key is the whole suffix after `<base>.r`,
    # which is how a correction retry ("1.json.retry1") gets written.
    for n, body in replies.items():
        path = f"{base}.r{n}.json" if isinstance(n, int) else f"{base}.r{n}"
        with open(path, "w") as f:
            f.write(body) if isinstance(body, str) else json.dump(body, f)
    if sidecar is not None:
        sidecar = {**sidecar, "defensesPath": write_dead_defenses(tmp)}
        with open(f"{base}.launch.json", "w") as f:
            json.dump(sidecar, f)
    return journal_path, base


def dead_defenses_path(tmp):
    return os.path.join(tmp, "dead-defenses")


def write_dead_defenses(tmp, body=NASTY):
    """The one concession the dead run made, where its judge put it."""
    root = dead_defenses_path(tmp)
    os.makedirs(os.path.join(root, "A"), exist_ok=True)
    with open(os.path.join(root, "A", "m2.md"), "w", encoding="utf-8") as f:
        f.write(body)
    return root


def resume_argv(tmp, journal_path, base, out, extra=None):
    plug, proj = config_roots(tmp)
    return [
        sys.executable,
        SCRIPT,
        "resume",
        "--journal",
        journal_path,
        "--reply-base",
        base,
        "--script",
        workflow_script(tmp),
        "--plugin-root",
        plug,
        "--project-root",
        proj,
        "--no-user-root",
        "--work-dir",
        os.path.join(tmp, "work"),
        "--out",
        out,
    ] + (extra or [])


def resume(tmp, extra=None, **over):
    journal_path, base = dead_run(tmp, **over)
    out = os.path.join(tmp, "resume.js")
    p = subprocess.run(resume_argv(tmp, journal_path, base, out, extra), **CAPTURE)
    return p, out


def bare_launch(tmp, extra, env=None):
    """A launch with nothing but the flags under test — every other value left to its default."""
    argv = [sys.executable, SCRIPT, "launch", "--goal", "g", "--target", "t"] + extra
    return subprocess.run(argv, **CAPTURE, env=env)


def journal_of_a_run_that_conceded_nothing(tmp, name):
    """A dead run's journal with no records in it, so a resume of it inherits nothing."""
    path = os.path.join(tmp, name)
    with open(path, "w") as f:
        f.write("\n")
    return path


def emitted_args(path):
    """The args literal runs from the workflow() call to the end of the file, indented across lines."""
    text = open(path, encoding="utf-8").read()
    assert text.count("await workflow(") == 1, "expected exactly one workflow() call"
    match = re.search(r"await workflow\(\{[^\n]*\}, (\{.*\})\)\s*$", text, re.S)
    assert match, f"could not find the args literal in: {text[-300:]}"
    return json.loads(match.group(1)), text


def launched_copy_beside(out):
    """The text of the script the wrapper at `out` launches, which has to sit beside that wrapper."""
    match = re.search(r"await workflow\((\{[^\n]*\}), ", open(out, encoding="utf-8").read())
    assert match, f"could not find the script reference in {out}"
    path = json.loads(match.group(1))["scriptPath"]
    assert os.path.dirname(path) == os.path.dirname(out), f"{path} is not beside the wrapper {out}"
    return open(path, encoding="utf-8").read()


def a_resume_wrapper_calls_the_script_and_returns_its_envelope_directly():
    with tempfile.TemporaryDirectory() as tmp:
        p, out = resume(tmp)
        assert p.returncode == 0, f"generator exited {p.returncode}: {p.stderr}"
        summary = json.loads(p.stdout)
        assert summary["out"] == out, summary
        assert summary["fromRound"] == 6, summary
        assert summary["plugins"] == [{"name": "plug", "root": os.path.join(tmp, "plug")}], summary
        assert summary["masked"] == [], summary
        _, text = emitted_args(out)
        assert launched_copy_beside(out) == WORKFLOW_SOURCE, "the wrapper launches a copy of the workflow script"
        assert re.search(r"^return await workflow\(", text, re.M), "the child's envelope is returned directly, never wrapped"


def a_resume_carries_the_goal_and_every_dial_from_the_dead_runs_sidecar():
    with tempfile.TemporaryDirectory() as tmp:
        p, out = resume(tmp)
        assert p.returncode == 0, p.stderr
        args, _ = emitted_args(out)
        assert args["goal"] == "the goal", args
        assert args["kind"] == "changes" and args["model"] == "opus", args
        assert args["modelOverride"] == "some-model", args
        assert args["batching"] == 2 and args["confirmingRounds"] == 3, args
        assert args["approvalGuidance"] == NASTY and args["instructions"] == "read it as tooling", args


def a_resume_takes_where_the_run_got_to_from_the_journal():
    with tempfile.TemporaryDirectory() as tmp:
        p, out = resume(tmp)
        assert p.returncode == 0, p.stderr
        args, _ = emitted_args(out)
        assert args["resume"]["fromRound"] == 6, args
        assert args["resume"]["openFindingReviewers"] == ["A"], args


def a_resume_rescans_the_roots_rather_than_replaying_them():
    """A reviewer added since the run died belongs in the resumed roster."""
    with tempfile.TemporaryDirectory() as tmp:
        p, out = resume(tmp)
        assert p.returncode == 0, p.stderr
        args, _ = emitted_args(out)
        keys = [r["key"] for r in args["discovery"]["roots"]]
        assert keys == ["plugin", "project"], args["discovery"]
        assert all(r["exists"] for r in args["discovery"]["roots"]), args["discovery"]


def a_resume_mints_a_reply_path_of_its_own():
    """A wrong death-diagnosis must not race the dead run for one file."""
    with tempfile.TemporaryDirectory() as tmp:
        p, out = resume(tmp)
        assert p.returncode == 0, p.stderr
        args, _ = emitted_args(out)
        summary = json.loads(p.stdout)
        assert args["replyPath"].startswith("/") and args["replyPath"].endswith(".json"), args
        assert "review-abc123.json" not in args["replyPath"], args
        assert summary["replyPath"] == args["replyPath"], summary


def a_resume_copies_the_concessions_into_a_directory_of_its_own():
    with tempfile.TemporaryDirectory() as tmp:
        p, out = resume(tmp)
        assert p.returncode == 0, p.stderr
        args, text = emitted_args(out)
        summary = json.loads(p.stdout)
        inherited = args["defensesPath"]
        assert inherited != dead_defenses_path(tmp), args
        assert summary["defensesPath"] == inherited, summary
        with open(os.path.join(inherited, "A", "m2.md"), encoding="utf-8") as f:
            assert f.read() == NASTY, "the concession must survive the copy byte-for-byte"
        assert "M1" not in text and "M1" not in p.stdout and "M1" not in p.stderr, (
            "no finding title travels through the generator"
        )
        assert "M2" not in text and "M2" not in p.stdout


def nasty_prose_embeds_in_the_generated_file_without_breaking_it():
    with tempfile.TemporaryDirectory() as tmp:
        p, out = resume(tmp)
        assert p.returncode == 0, p.stderr
        _, text = emitted_args(out)
        assert "\u2028" not in text, "raw U+2028 in the generated file breaks it as a JS literal"
        assert "\\u2028" in text, "U+2028 must survive as an escape, not be dropped"
        assert "\\n" in text and '\\"' in text, "newline and quote must embed escaped, not raw"


def an_explicit_reply_path_is_honoured_and_the_sidecar_follows_it():
    with tempfile.TemporaryDirectory() as tmp:
        chosen = os.path.join(tmp, "chosen.json")
        p, out = resume(tmp, extra=["--reply-path", chosen])
        assert p.returncode == 0, p.stderr
        assert emitted_args(out)[0]["replyPath"] == chosen
        assert os.path.exists(os.path.join(tmp, "chosen.launch.json")), "the resumed run gets a sidecar of its own"


def the_target_the_caller_last_repointed_to_wins_over_the_launched_one():
    """Mid-run overrides live only in the reply files, and the round-10 one supersedes the round-3 one."""
    with tempfile.TemporaryDirectory() as tmp:
        p, out = resume(tmp)
        assert p.returncode == 0, p.stderr
        assert emitted_args(out)[0]["target"] == "the NEW target", emitted_args(out)[0]

        # and a caller who genuinely wants a different one says so, over both
        p2, out2 = resume(tmp, extra=["--target", "somewhere else"])
        assert p2.returncode == 0, p2.stderr
        assert emitted_args(out2)[0]["target"] == "somewhere else"


def a_target_given_on_one_resume_is_not_undone_by_the_next():
    """The override is the caller's answer to "what is being reviewed now", not a one-run detour: a
    resume that reached back into an older run's reply files would silently revert it on the next death.
    """
    with tempfile.TemporaryDirectory() as tmp:
        journal_path, base = dead_run(tmp)
        out = os.path.join(tmp, "resume1.js")
        p = subprocess.run(resume_argv(tmp, journal_path, base, out, ["--target", "what we review now"]), **CAPTURE)
        assert p.returncode == 0, p.stderr
        assert emitted_args(out)[0]["target"] == "what we review now"

        second_base = json.loads(p.stdout)["replyPath"][: -len(".json")]
        journal2 = journal_of_a_run_that_conceded_nothing(tmp, "journal2.jsonl")
        out2 = os.path.join(tmp, "resume2.js")
        p2 = subprocess.run(resume_argv(tmp, journal2, second_base, out2), **CAPTURE)
        assert p2.returncode == 0, p2.stderr
        assert emitted_args(out2)[0]["target"] == "what we review now", "and the first run's mid-run repoint does not win"


def a_correction_retry_supersedes_the_reply_the_run_rejected():
    """The run acted on the retry, so its override is the live one — and an unreadable reply file is
    skipped rather than taking the resume down with it.
    """
    with tempfile.TemporaryDirectory() as tmp:
        p, out = resume(
            tmp,
            replies={
                1: {"action": "continue", "newDefenses": [], "target": "the REJECTED reply's target"},
                "1.json.retry1": {"action": "continue", "newDefenses": [], "target": "the CORRECTED target"},
                2: "{not json at all",
            },
        )
        assert p.returncode == 0, p.stderr
        assert emitted_args(out)[0]["target"] == "the CORRECTED target"


def a_field_the_correction_dropped_is_not_harvested_from_the_rejected_reply():
    """A rejected reply changed NOTHING — the workflow re-asks and applies none of it. Reading a
    field out of one would resume against a target the dead run never reviewed.
    """
    with tempfile.TemporaryDirectory() as tmp:
        p, out = resume(
            tmp,
            replies={
                1: {"action": "continue", "newDefenses": [], "target": "the target the run REFUSED"},
                "1.json.retry1": {"action": "continue", "newDefenses": []},
            },
        )
        assert p.returncode == 0, p.stderr
        assert emitted_args(out)[0]["target"] == "the target", "the launched target stands"


def a_stop_reply_repoints_nothing():
    """`stop` skips the field checks and is never applied, so its fields describe a round that never ran."""
    with tempfile.TemporaryDirectory() as tmp:
        p, out = resume(tmp, replies={1: {"action": "stop", "target": "never reviewed"}})
        assert p.returncode == 0, p.stderr
        assert emitted_args(out)[0]["target"] == "the target"


def a_run_with_no_reply_files_at_all_still_resumes():
    """A caller that died before replying overrode nothing, so the launch values simply stand."""
    with tempfile.TemporaryDirectory() as tmp:
        p, out = resume(tmp, replies={})
        assert p.returncode == 0, p.stderr
        assert emitted_args(out)[0]["target"] == "the target"


def a_resume_with_no_sidecar_is_refused():
    """Without the sidecar there is no goal, no target and no dial — a resume that guessed them would
    review different work under the same name.
    """
    with tempfile.TemporaryDirectory() as tmp:
        p, _ = resume(tmp, sidecar=None)
        assert p.returncode != 0, "a resume with no launch sidecar must be refused"
        assert "launch sidecar" in p.stderr, p.stderr


def each_resume_copies_the_previous_runs_defenses_forward():
    """A review that dies three times. Every resume copies what the run before it held, so the newest
    directory carries every concession the review has ever made and no older run is ever read.
    """
    with tempfile.TemporaryDirectory() as tmp:
        journal_path, base = dead_run(tmp)
        first_base = base
        for hop in (1, 2):
            out = os.path.join(tmp, f"resume{hop}.js")
            p = subprocess.run(resume_argv(tmp, journal_path, base, out), **CAPTURE)
            assert p.returncode == 0, p.stderr
            summary = json.loads(p.stdout)
            base = summary["replyPath"][: -len(".json")]
            journal_path = journal_of_a_run_that_conceded_nothing(tmp, f"journal{hop}.jsonl")

        os.remove(f"{first_base}.launch.json")

        out = os.path.join(tmp, "resume3.js")
        p = subprocess.run(resume_argv(tmp, journal_path, base, out), **CAPTURE)
        assert p.returncode == 0, p.stderr
        args = emitted_args(out)[0]
        with open(os.path.join(args["defensesPath"], "A", "m2.md"), encoding="utf-8") as f:
            assert f.read() == NASTY, "three hops later, the concession is still there"
        assert args["goal"] == "the goal", "and the goal still comes from the run being resumed"
        # Two runs in a row died before journaling a round, so only the sidecar still knows what was
        # reached; without that fallback the numbering restarts at 1.
        assert args["resume"]["fromRound"] == 6, args["resume"]


def a_relative_reply_path_is_refused_by_the_generator():
    """a relative --reply-path is refused here rather than at workflow launch"""
    with tempfile.TemporaryDirectory() as tmp:
        p5, _ = resume(tmp, extra=["--reply-path", "relative.json"])
        assert p5.returncode != 0 and "absolute" in p5.stderr, p5.stderr


def the_launch_scan_is_the_roster_so_it_carries_every_root_verbatim():
    """The scan IS the roster: nothing in the workflow can read a directory, so anything this misses
    is a role that silently never runs.
    """
    with tempfile.TemporaryDirectory() as tmp:
        p, out = launch(tmp)
        assert p.returncode == 0, p.stderr
        args, text = emitted_args(out)
        summary = json.loads(p.stdout)

        assert args["goal"] == "the goal" and args["target"] == "the target"
        assert args["kind"] == "changes", args
        assert "model" not in args and "confirmingRounds" not in args and "batching" not in args, (
            f"a dial the caller did not pass must be absent so the workflow's default decides it: {args}"
        )

        plug, proj = [r for r in args["discovery"]["roots"]]
        assert [plug["key"], proj["key"]] == ["plugin", "project"], args["discovery"]
        assert plug["root"].endswith("/plug") and plug["root"].startswith("/"), plug
        assert plug["exists"] and proj["exists"]

        assert sorted(t["slug"] for t in plug["kindFiles"]) == ["changes", "plan"], (
            f"every kind in the root, not just this run's — a refusal lists every kind: {plug['kindFiles']}"
        )
        assert json.loads(next(t["text"] for t in plug["kindFiles"] if t["slug"] == "changes"))["reviewers"] == [
            "A",
            "B",
        ], "kind file text is carried verbatim — the workflow owns every rule about what it means"
        assert [os.path.basename(f["path"]) for f in plug["files"]] == ["A.md", "B.md"], plug["files"]
        assert [os.path.basename(f["path"]) for f in proj["files"]] == ["B.md", "C.reviewable.md"], (
            f"rules count as specs, but only *.reviewable.md: {proj['files']}"
        )
        assert proj["files"][0]["model"] == "sonnet" and "description" not in proj["files"][0], proj["files"]
        assert "# B again" not in text, "only frontmatter travels — a reviewer reads its own spec when it runs"

        assert summary["replyPath"] == args["replyPath"] and summary["out"] == out
        assert [r["specs"] for r in summary["roots"]] == [2, 2], summary
        assert summary["plugins"] == [{"name": "plug", "root": plug["root"]}] and summary["masked"] == [], summary


def a_dial_passed_as_nothing_is_a_dial_nobody_set():
    """Writing it anyway would hand the workflow a value it has to read as "unset" — and the workflow
    refuses a blank dial rather than guessing which of the two the caller meant."""
    with tempfile.TemporaryDirectory() as tmp:
        p, out = launch(tmp, extra=["--model", "", "--approval-guidance", ""])
        assert p.returncode == 0, p.stderr
        args, _ = emitted_args(out)
        assert "model" not in args and "approvalGuidance" not in args, args


def the_launch_leaves_the_sidecar_a_later_resume_reads():
    """Written at launch or the run is unresumable, so it is worth a death now rather than after one."""
    with tempfile.TemporaryDirectory() as tmp:
        p, _ = launch(tmp, extra=["--confirming-rounds", "3"])
        assert p.returncode == 0, p.stderr
        reply_base = json.loads(p.stdout)["replyPath"][: -len(".json")]
        with open(f"{reply_base}.launch.json", encoding="utf-8") as f:
            sidecar = json.load(f)
        assert sidecar["goal"] == "the goal" and sidecar["target"] == "the target", sidecar
        assert sidecar["kind"] == "changes" and sidecar["confirmingRounds"] == 3, sidecar
        assert "fromRound" not in sidecar, "a fresh launch has reached no round yet"
        assert sidecar["defensesPath"] == json.loads(p.stdout)["defensesPath"], sidecar
        assert sidecar["roots"] == json.loads(p.stdout)["roots"], sidecar
        assert sidecar["script"] == os.path.join(tmp, "shipped", "unscrew.js"), sidecar


def dials_the_caller_passed_are_carried_into_the_args():
    """dials asked for are passed through, and the workflow validates their ranges"""
    with tempfile.TemporaryDirectory() as tmp:
        p, out = launch(
            tmp,
            extra=[
                "--model",
                "sonnet",
                "--model-override",
                "some-model",
                "--confirming-rounds",
                "3",
                "--batching",
                "2",
                "--approval-guidance",
                "only block on breakage",
                "--instructions",
                "read it as tooling",
            ],
        )
        assert p.returncode == 0, p.stderr
        args = emitted_args(out)[0]
        assert args["model"] == "sonnet" and args["confirmingRounds"] == 3 and args["batching"] == 2, args
        assert args["modelOverride"] == "some-model", args
        assert args["approvalGuidance"] == "only block on breakage", args
        assert args["instructions"] == "read it as tooling", args


def a_launch_without_a_kind_writes_none_and_include_ignore_split_on_commas():
    with tempfile.TemporaryDirectory() as tmp:
        p, out = launch(tmp, kind=None, extra=["--include", "a,b", "--include", "c", "--ignore", "d"])
        assert p.returncode == 0, p.stderr
        args = emitted_args(out)[0]
        assert "kind" not in args, args
        assert args["include"] == ["a", "b", "c"] and args["ignore"] == ["d"], args
        reply_base = args["replyPath"][: -len(".json")]
        with open(f"{reply_base}.launch.json", encoding="utf-8") as f:
            sidecar = json.load(f)
        assert sidecar["include"] == ["a", "b", "c"] and sidecar["ignore"] == ["d"], sidecar


def a_resume_keeps_the_selection_of_a_launch_that_named_no_kind():
    with tempfile.TemporaryDirectory() as tmp:
        sidecar = {key: value for key, value in SIDECAR.items() if key != "kind"}
        p, out = resume(tmp, sidecar={**sidecar, "include": ["code"], "ignore": ["x"]})
        assert p.returncode == 0, p.stderr
        args = emitted_args(out)[0]
        assert "kind" not in args and args["include"] == ["code"] and args["ignore"] == ["x"], args


def a_resume_adds_and_drops_reviewers_on_top_of_the_launch_selection():
    with tempfile.TemporaryDirectory() as tmp:
        sidecar = {**SIDECAR, "include": ["code", "docs"], "ignore": ["x", "y"]}
        p, out = resume(tmp, extra=["--add-reviewers", "x,new", "--drop-reviewers", "docs,slow"], sidecar=sidecar)
        assert p.returncode == 0, p.stderr
        args = emitted_args(out)[0]
        assert args["include"] == ["code", "docs", "x", "new"] and args["ignore"] == ["y", "docs", "slow"], args
        resumed_sidecar = json.load(open(os.path.splitext(args["replyPath"])[0] + ".launch.json"))
        assert resumed_sidecar["include"] == args["include"] and resumed_sidecar["ignore"] == args["ignore"]


def list_shows_kinds_categories_and_masked_slugs_by_winning_file():
    with tempfile.TemporaryDirectory() as tmp:
        plug, proj = os.path.join(tmp, "plug"), os.path.join(tmp, "proj")
        kind = {"description": "plug d", "instructions": "plug i", "approvalGuidance": "plug bar", "reviewers": ["code", "u"]}
        write(f"{plug}/review-kinds/k.json", json.dumps(kind))
        write(f"{proj}/review-kinds/k.json", json.dumps({"description": "proj d", "reviewers": ["p"]}))
        write(f"{plug}/reviewers/a.md", "---\ndescription: plugin a\ncategories: [code]\n---\n# A\n")
        write(f"{plug}/reviewers/m.md", "---\ndescription: m\ncategories: [code]\n---\n# M\n")
        write(f"{plug}/reviewers/u.md", "---\ndescription: plain u\n---\n# U\n")
        write(f"{proj}/reviewers/a.md", "---\ndescription: project a\n---\n# A here\n")
        write(f"{proj}/reviewers/m.md", "---\n---\n")
        argv = [sys.executable, SCRIPT, "list", "--plugin-root", plug, "--project-root", proj, "--no-user-root"]
        p = subprocess.run(argv, **CAPTURE)
        assert p.returncode == 0, p.stderr
        assert json.loads(p.stdout) == {
            "kinds": [{"slug": "k", "description": "proj d", "reviewers": ["code", "u", "p"]}],
            "categories": {"code": [{"slug": "a", "description": "project a"}]},
            "uncategorised": [{"slug": "u", "description": "plain u"}],
            "masked": ["m"],
            "plugins": [{"name": "plug", "root": plug}],
        }, p.stdout


def the_caller_agent_is_carried_and_left_out_when_nobody_named_one():
    """The workflow defaults it to `main`, so a launch from `main` writes no dial at all."""
    with tempfile.TemporaryDirectory() as tmp:
        p, out = launch(tmp, extra=["--caller-agent", "reviewer-driver"])
        assert p.returncode == 0, p.stderr
        assert emitted_args(out)[0]["callerAgent"] == "reviewer-driver", emitted_args(out)[0]

        p, out = launch(tmp)
        assert p.returncode == 0, p.stderr
        assert "callerAgent" not in emitted_args(out)[0], emitted_args(out)[0]


def a_caller_agent_sendmessage_could_not_reach_is_refused():
    """It becomes the relay's `to`, so a name outside SendMessage's set pings nobody for a whole run."""
    with tempfile.TemporaryDirectory() as tmp:
        for bad in ("not a name", "-lead", "a" * 65, "back`tick"):
            p, _ = launch(tmp, extra=["--caller-agent", bad])
            assert p.returncode != 0 and "--caller-agent" in p.stderr, (bad, p.stderr)


def the_agent_resuming_takes_over_the_pings_from_the_one_that_launched():
    """Whoever resumes is whoever must answer, so this overrides the sidecar instead of being carried."""
    with tempfile.TemporaryDirectory() as tmp:
        sidecar = {**SIDECAR, "callerAgent": "who-launched"}
        p, out = resume(tmp, extra=["--caller-agent", "who-resumed"], sidecar=sidecar)
        assert p.returncode == 0, p.stderr
        assert emitted_args(out)[0]["callerAgent"] == "who-resumed", emitted_args(out)[0]

        p, out = resume(tmp, sidecar=sidecar)
        assert p.returncode == 0, p.stderr
        assert emitted_args(out)[0]["callerAgent"] == "who-launched", emitted_args(out)[0]


def two_plugin_roots(tmp):
    """`one` names itself in its manifest; `two-dir` has none, so its directory name is its name."""
    one, two = os.path.join(tmp, "one-dir"), os.path.join(tmp, "two-dir")
    write(f"{one}/.claude-plugin/plugin.json", json.dumps({"name": "zeta"}))
    write(f"{one}/reviewers/A.md", "# A")
    write(f"{two}/reviewers/B.md", "---\n---\n")
    return one, two


def plugin_entries(stdout):
    args, _ = emitted_args(json.loads(stdout)["out"])
    return [(r["name"], r["root"]) for r in args["discovery"]["roots"] if r["key"] == "plugin"]


def each_plugin_root_flag_is_a_plugin_entry_named_by_its_manifest_or_directory():
    with tempfile.TemporaryDirectory() as tmp:
        one, two = two_plugin_roots(tmp)
        p = bare_launch(tmp, ["--plugin-root", one, "--plugin-root", two, "--work-dir", tmp, "--no-user-root"])
        assert p.returncode == 0, p.stderr
        assert plugin_entries(p.stdout) == [("zeta", one), ("two-dir", two)], p.stdout
        summary = json.loads(p.stdout)
        assert summary["plugins"] == [{"name": "zeta", "root": one}, {"name": "two-dir", "root": two}], summary
        assert summary["masked"] == ["B"], summary


def registered_roots_come_from_the_environment_sorted_by_plugin_name():
    with tempfile.TemporaryDirectory() as tmp:
        one, two = two_plugin_roots(tmp)
        env = {**os.environ, "UNSCREW_PLUGIN_ROOTS": f"{one}:{two}"}
        p = subprocess.run(
            [sys.executable, SCRIPT, "launch", "--goal", "g", "--target", "t", "--work-dir", tmp, "--no-user-root"],
            **CAPTURE,
            env=env,
        )
        assert p.returncode == 0, p.stderr
        assert plugin_entries(p.stdout) == [("two-dir", two), ("zeta", one)], p.stdout


def duplicate_registered_roots_are_deduped():
    with tempfile.TemporaryDirectory() as tmp:
        one, _ = two_plugin_roots(tmp)
        env = {**os.environ, "UNSCREW_PLUGIN_ROOTS": f"{one}:{one}"}
        p = subprocess.run(
            [sys.executable, SCRIPT, "launch", "--goal", "g", "--target", "t", "--work-dir", tmp, "--no-user-root"],
            **CAPTURE,
            env=env,
        )
        assert p.returncode == 0, p.stderr
        assert plugin_entries(p.stdout) == [("zeta", one)], p.stdout


def registered_launch(tmp, roots):
    env = {**os.environ, "UNSCREW_PLUGIN_ROOTS": ":".join(roots)}
    p = bare_launch(tmp, ["--work-dir", tmp, "--no-user-root"], env=env)
    assert p.returncode == 0, p.stderr
    return plugin_entries(p.stdout)


def of_two_registered_copies_of_one_plugin_the_last_listed_is_its_root():
    """A reload or an update appends the plugin's root again, so the variable keeps the older ones."""
    with tempfile.TemporaryDirectory() as tmp:
        old, new = os.path.join(tmp, "v1"), os.path.join(tmp, "v2")
        for root in (old, new):
            write(f"{root}/.claude-plugin/plugin.json", json.dumps({"name": "zeta"}))
            write(f"{root}/reviewers/A.md", "# A")
        assert registered_launch(tmp, [old, new]) == [("zeta", new)]
        assert registered_launch(tmp, [new, old]) == [("zeta", old)]
        assert registered_launch(tmp, [new, old, new]) == [("zeta", new)]
        assert registered_launch(tmp, [old, new, old, old]) == [("zeta", old)]


def registered_plugins_of_different_names_all_stay_roots():
    with tempfile.TemporaryDirectory() as tmp:
        one, two = two_plugin_roots(tmp)
        newer_one = os.path.join(tmp, "one-v2")
        write(f"{newer_one}/.claude-plugin/plugin.json", json.dumps({"name": "zeta"}))
        assert registered_launch(tmp, [one, two, newer_one, two]) == [("two-dir", two), ("zeta", newer_one)]


def a_plugin_root_flag_overrides_the_registered_roots():
    with tempfile.TemporaryDirectory() as tmp:
        one, two = two_plugin_roots(tmp)
        env = {**os.environ, "UNSCREW_PLUGIN_ROOTS": one}
        p = subprocess.run(
            [sys.executable, SCRIPT, "launch", "--goal", "g", "--target", "t", "--plugin-root", two]
            + ["--work-dir", tmp, "--no-user-root"],
            **CAPTURE,
            env=env,
        )
        assert p.returncode == 0, p.stderr
        assert plugin_entries(p.stdout) == [("two-dir", two)], p.stdout


def with_no_plugin_root_a_project_only_kind_still_launches():
    with tempfile.TemporaryDirectory() as tmp:
        proj = os.path.join(tmp, ".claude")
        write(f"{proj}/review-kinds/mine.json", json.dumps({"description": "d", "reviewers": ["P"]}))
        write(f"{proj}/reviewers/P.md", "# P")
        p = bare_launch(tmp, ["--project-root", proj, "--kind", "mine", "--no-user-root", "--work-dir", tmp])
        assert p.returncode == 0, p.stderr
        summary = json.loads(p.stdout)
        assert summary["plugins"] == [] and [r["key"] for r in summary["roots"]] == ["project"], summary


def an_empty_goal_reaches_reviewers_as_no_goal_at_all():
    """an empty goal reaches reviewers as no goal at all"""
    with tempfile.TemporaryDirectory() as tmp:
        p, _ = launch(tmp, extra=["--goal", "   "])
        assert p.returncode != 0 and "--goal" in p.stderr, p.stderr


def an_unexpanded_root_path_is_refused():
    """a root given unexpanded would be scanned as a literal directory named `${...}`"""
    with tempfile.TemporaryDirectory() as tmp:
        p = bare_launch(tmp, ["--plugin-root", "/opt/${PLUGIN}/unscrew", "--work-dir", tmp, "--no-user-root"])
        assert p.returncode != 0 and "fully expanded" in p.stderr, p.stderr


def a_plugin_root_flag_that_is_not_a_directory_is_refused():
    with tempfile.TemporaryDirectory() as tmp:
        missing = os.path.join(tmp, "unscrew-opinionated-reviewers")
        for p in (
            bare_launch(tmp, ["--plugin-root", missing, "--work-dir", tmp, "--no-user-root"]),
            subprocess.run([sys.executable, SCRIPT, "list", "--plugin-root", missing, "--no-user-root"], **CAPTURE),
        ):
            assert p.returncode != 0 and "plugin directory" in p.stderr and missing in p.stderr, p.stderr


def a_registered_root_that_is_not_a_directory_is_scanned_as_absent():
    with tempfile.TemporaryDirectory() as tmp:
        missing = os.path.join(tmp, "gone")
        env = {**os.environ, "UNSCREW_PLUGIN_ROOTS": missing}
        p = subprocess.run(
            [sys.executable, SCRIPT, "launch", "--goal", "g", "--target", "t", "--work-dir", tmp, "--no-user-root"],
            **CAPTURE,
            env=env,
        )
        assert p.returncode == 0, p.stderr
        assert [r["exists"] for r in json.loads(p.stdout)["roots"]] == [False], p.stdout


def the_plugin_it_lives_in_is_the_plugin_it_launches():
    """The workflow script and the system root come from where this file sits, so a caller who copied
    a stale path out of their notes cannot point the run at a plugin that has since moved."""
    with tempfile.TemporaryDirectory() as tmp:
        p = bare_launch(tmp, ["--work-dir", tmp, "--no-user-root"])
        assert p.returncode == 0, p.stderr
        summary = json.loads(p.stdout)
        args, _ = emitted_args(summary["out"])

        assert args["systemRoot"] == os.path.normpath(os.path.join(HERE, "..", "..")), args
        assert args["discovery"]["roots"] == [], "the core plugin is not a config root"
        shipped = os.path.join(HERE, "..", "unscrew.js")
        assert launched_copy_beside(summary["out"]) == open(shipped, encoding="utf-8").read()

        journal_path = journal_of_a_run_that_conceded_nothing(tmp, "journal.jsonl")
        base = summary["replyPath"][: -len(".json")]
        argv = [sys.executable, SCRIPT, "resume", "--journal", journal_path, "--reply-base", base, "--work-dir", tmp]
        resumed = subprocess.run(argv + ["--no-user-root"], **CAPTURE)
        assert resumed.returncode == 0, resumed.stderr
        assert emitted_args(json.loads(resumed.stdout)["out"])[0]["systemRoot"] == args["systemRoot"]


def two_launches_of_one_review_get_their_own_files():
    """Two reviews of the same work must never read each other's replies."""
    with tempfile.TemporaryDirectory() as tmp:
        first, second = [json.loads(bare_launch(tmp, ["--work-dir", tmp, "--no-user-root"]).stdout) for _ in range(2)]
        assert first["replyPath"] != second["replyPath"], first
        assert first["out"] != second["out"], first
        assert first["notesPath"] == second["notesPath"], first
        assert os.path.basename(first["notesPath"]) == "g-review-notes.md", first
        assert all(path.startswith(tmp + os.sep) for path in (first["replyPath"], first["out"], first["notesPath"]))


def a_resume_keeps_the_notes_file_even_when_the_goal_was_repointed():
    """The notes file is the identity of the REVIEW, and the review survives a change of goal.

    Minting it again from the goal would hand the caller a fresh, empty file and lose every defense
    and decision the review has recorded so far, which is the one thing the notes exist to hold.
    """
    with tempfile.TemporaryDirectory() as tmp:
        launched = json.loads(bare_launch(tmp, ["--goal", "the original goal", "--work-dir", tmp, "--no-user-root"]).stdout)
        base = launched["replyPath"][: -len(".json")]
        with open(f"{base}.r1.json", "w") as f:
            json.dump({"action": "continue", "newDefenses": [], "goal": "a wholly different goal"}, f)
        journal_path = os.path.join(tmp, "journal.jsonl")
        open(journal_path, "w").close()

        argv = [sys.executable, SCRIPT, "resume", "--journal", journal_path, "--reply-base", base]
        first = json.loads(subprocess.run(argv + ["--work-dir", tmp, "--no-user-root"], **CAPTURE).stdout)
        assert first["notesPath"] == launched["notesPath"], first

        # And again from the resumed run, whose own sidecar records the repointed goal.
        argv[argv.index(base)] = first["replyPath"][: -len(".json")]
        second = json.loads(subprocess.run(argv + ["--work-dir", tmp, "--no-user-root"], **CAPTURE).stdout)
        assert second["notesPath"] == launched["notesPath"], second


def the_user_root_is_scanned_when_it_exists_and_left_out_when_it_does_not():
    """`~/.claude` is a default, so nothing in the command line records which way it went."""
    with tempfile.TemporaryDirectory() as tmp:
        home, plug = os.path.join(tmp, "home"), config_roots(tmp)[0]
        os.makedirs(os.path.join(home, ".claude", "reviewers"))
        with open(os.path.join(home, ".claude", "reviewers", "X.md"), "w") as f:
            f.write("# X")
        argv = [sys.executable, SCRIPT, "launch", "--goal", "g", "--target", "t", "--plugin-root", plug, "--work-dir", tmp]

        with_home = subprocess.run(argv, **CAPTURE, env={**os.environ, "HOME": home})
        assert with_home.returncode == 0, with_home.stderr
        roots = json.loads(with_home.stdout)["roots"]
        assert [r["key"] for r in roots] == ["plugin", "user"], roots
        assert roots[1]["specs"] == 1, "the reviewer it holds is enrolled, not merely counted as a root"

        without = subprocess.run(argv, **CAPTURE, env={**os.environ, "HOME": os.path.join(tmp, "nothing-here")})
        assert without.returncode == 0, without.stderr
        assert [r["key"] for r in json.loads(without.stdout)["roots"]] == ["plugin"], without.stdout


def a_work_dir_the_reply_sweep_would_misread_is_refused():
    """Every minted path inherits the work directory, and the wait script sweeps `"$replyFile"*`.

    A glob character anywhere in it would widen that delete over another run's files, so it is
    refused here rather than by the workflow one launch later.
    """
    with tempfile.TemporaryDirectory() as tmp:
        p = bare_launch(tmp, ["--work-dir", os.path.join(tmp, "wor[k]"), "--no-user-root"])
        assert p.returncode != 0 and "glob characters" in p.stderr, p.stderr


def in_a_session(tmp, session="0570720b-010f-4049-86f9-c4b59e0fd600"):
    """The environment of a Claude Code session whose scratchpad root is under `tmp`, and that root."""
    home = os.path.join(tmp, f"claude-{os.getuid()}", "-some-project", session)
    os.makedirs(home)
    return {**os.environ, "TMPDIR": tmp, "CLAUDE_CODE_SESSION_ID": session}, os.path.realpath(home)


def the_work_dir_defaults_to_the_session_scratchpad():
    with tempfile.TemporaryDirectory() as tmp:
        env, home = in_a_session(tmp)
        p = bare_launch(tmp, ["--project-root", os.path.join(tmp, ".claude"), "--no-user-root"], env)
        assert p.returncode == 0, p.stderr
        assert os.path.dirname(json.loads(p.stdout)["replyPath"]) == os.path.join(home, "scratchpad", "unscrew"), p.stdout
        assert not os.path.exists(os.path.join(tmp, "tmp")), "nothing may be written beside the project root"


def an_explicit_work_dir_wins_over_the_scratchpad():
    with tempfile.TemporaryDirectory() as tmp:
        env, _ = in_a_session(tmp)
        work = os.path.join(tmp, "work")
        p = bare_launch(tmp, ["--work-dir", work, "--no-user-root"], env)
        assert p.returncode == 0, p.stderr
        assert os.path.dirname(json.loads(p.stdout)["replyPath"]) == work, p.stdout


def a_launch_that_finds_no_scratchpad_is_refused_and_says_what_to_pass():
    with tempfile.TemporaryDirectory() as tmp:
        outside = bare_launch(tmp, ["--project-root", os.path.join(tmp, ".claude"), "--no-user-root"])
        assert outside.returncode != 0 and "--work-dir" in outside.stderr, outside.stderr
        env = {**os.environ, "TMPDIR": tmp, "CLAUDE_CODE_SESSION_ID": "no-such-session"}
        unknown = bare_launch(tmp, ["--no-user-root"], env)
        assert unknown.returncode != 0 and "--work-dir" in unknown.stderr, unknown.stderr


def generator():
    return runpy.run_path(SCRIPT)


def write(path, body):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        f.write(body)


def metadata_of(body):
    with tempfile.TemporaryDirectory() as tmp:
        write(os.path.join(tmp, "reviewers", "x.md"), body)
        return generator()["read_spec_metadata"](os.path.join(tmp, "reviewers", "x.md"))


def refusal_of(body):
    with tempfile.TemporaryDirectory() as tmp:
        path = os.path.join(tmp, "reviewers", "x.md")
        write(path, body)
        try:
            generator()["read_spec_metadata"](path)
        except SystemExit as exit:
            return str(exit.code), path
        raise AssertionError(f"{body!r} was accepted")


def frontmatter_categories_and_model_are_read():
    meta = metadata_of("---\nname: x\ncategories: [a, b]\nmodel: sonnet\n---\n# X\n")
    assert meta == {"categories": ["a", "b"], "model": "sonnet", "masked": False}, meta


def block_list_keys_are_skipped():
    meta = metadata_of('---\npaths:\n  - "**/*.kt"\n---\n# X\n')
    assert meta == {"masked": False}, f"a key the file does not set stays unset so it can inherit: {meta}"


def an_empty_body_masks():
    assert metadata_of("---\nname: x\n---\n\n  \n")["masked"] is True
    assert metadata_of("")["masked"] is True
    assert metadata_of("\n  \n")["masked"] is True
    assert metadata_of("# no frontmatter\n")["masked"] is False


def an_unknown_model_or_a_non_list_categories_refuses():
    for body, field in (("---\nmodel: gpt\n---\n# X\n", "model"), ("---\ncategories: a\n---\n# X\n", "categories")):
        message, path = refusal_of(body)
        assert path in message and field in message, message
    message, _ = refusal_of("---\nmodel: gpt\n---\n# X\n")
    assert all(model in message for model in ("haiku", "sonnet", "opus", "fable")), message


def a_spec_slug_drops_reviewable_only_under_rules():
    slug = generator()["spec_slug"]
    assert (slug("/r/rules/x.reviewable.md"), slug("/r/reviewers/x.reviewable.md")) == ("x", "x.reviewable")


def an_override_inherits_what_it_does_not_set():
    with tempfile.TemporaryDirectory() as tmp:
        plug, proj, empty = (os.path.join(tmp, name) for name in ("plug", "proj", "empty"))
        write(f"{plug}/reviewers/x.md", "---\ncategories: [code]\nmodel: fable\n---\n# X\n")
        write(f"{plug}/rules/y.reviewable.md", "---\ncategories: [code]\n---\n# Y\n")
        write(f"{proj}/reviewers/x.md", "---\nname: x\n---\n# X here\n")
        write(f"{proj}/rules/y.reviewable.md", "---\ncategories: []\n---\n# Y here\n")
        write(f"{empty}/reviewers/z.md", "# Z\n")
        opts = type("Opts", (), {"plugin_root": [plug], "user_root": empty, "project_root": proj})
        roots = generator()["scan_roots"](opts)
        x, y = roots[2]["files"]
        assert x["categories"] == ["code"] and x["model"] == "fable", x
        assert y["categories"] == [] and "model" not in y, y
        assert roots[1]["files"][0] == {"path": f"{empty}/reviewers/z.md", "categories": [], "masked": False}, roots[1]


def main():
    frontmatter_categories_and_model_are_read()
    block_list_keys_are_skipped()
    an_empty_body_masks()
    an_unknown_model_or_a_non_list_categories_refuses()
    a_spec_slug_drops_reviewable_only_under_rules()
    an_override_inherits_what_it_does_not_set()
    a_resume_wrapper_calls_the_script_and_returns_its_envelope_directly()
    a_resume_carries_the_goal_and_every_dial_from_the_dead_runs_sidecar()
    a_resume_takes_where_the_run_got_to_from_the_journal()
    a_resume_rescans_the_roots_rather_than_replaying_them()
    a_resume_mints_a_reply_path_of_its_own()
    a_resume_copies_the_concessions_into_a_directory_of_its_own()
    nasty_prose_embeds_in_the_generated_file_without_breaking_it()
    an_explicit_reply_path_is_honoured_and_the_sidecar_follows_it()
    the_target_the_caller_last_repointed_to_wins_over_the_launched_one()
    a_target_given_on_one_resume_is_not_undone_by_the_next()
    a_correction_retry_supersedes_the_reply_the_run_rejected()
    a_field_the_correction_dropped_is_not_harvested_from_the_rejected_reply()
    a_stop_reply_repoints_nothing()
    a_run_with_no_reply_files_at_all_still_resumes()
    a_resume_with_no_sidecar_is_refused()
    each_resume_copies_the_previous_runs_defenses_forward()
    a_relative_reply_path_is_refused_by_the_generator()
    the_launch_scan_is_the_roster_so_it_carries_every_root_verbatim()
    a_dial_passed_as_nothing_is_a_dial_nobody_set()
    the_launch_leaves_the_sidecar_a_later_resume_reads()
    dials_the_caller_passed_are_carried_into_the_args()
    a_launch_without_a_kind_writes_none_and_include_ignore_split_on_commas()
    a_resume_keeps_the_selection_of_a_launch_that_named_no_kind()
    a_resume_adds_and_drops_reviewers_on_top_of_the_launch_selection()
    list_shows_kinds_categories_and_masked_slugs_by_winning_file()
    the_caller_agent_is_carried_and_left_out_when_nobody_named_one()
    a_caller_agent_sendmessage_could_not_reach_is_refused()
    the_agent_resuming_takes_over_the_pings_from_the_one_that_launched()
    each_plugin_root_flag_is_a_plugin_entry_named_by_its_manifest_or_directory()
    registered_roots_come_from_the_environment_sorted_by_plugin_name()
    duplicate_registered_roots_are_deduped()
    of_two_registered_copies_of_one_plugin_the_last_listed_is_its_root()
    registered_plugins_of_different_names_all_stay_roots()
    a_plugin_root_flag_overrides_the_registered_roots()
    with_no_plugin_root_a_project_only_kind_still_launches()
    an_empty_goal_reaches_reviewers_as_no_goal_at_all()
    an_unexpanded_root_path_is_refused()
    a_plugin_root_flag_that_is_not_a_directory_is_refused()
    a_registered_root_that_is_not_a_directory_is_scanned_as_absent()
    the_plugin_it_lives_in_is_the_plugin_it_launches()
    two_launches_of_one_review_get_their_own_files()
    a_resume_keeps_the_notes_file_even_when_the_goal_was_repointed()
    the_user_root_is_scanned_when_it_exists_and_left_out_when_it_does_not()
    a_work_dir_the_reply_sweep_would_misread_is_refused()
    the_work_dir_defaults_to_the_session_scratchpad()
    an_explicit_work_dir_wins_over_the_scratchpad()
    a_launch_that_finds_no_scratchpad_is_refused_and_says_what_to_pass()
    print("make-workflow.test.py: ok")


main()
