#!/usr/bin/env python3
"""Summarize local Codex usage for a single auto-feature/auto-bug-fix run.

Only local usage and turn metadata for registered threads are consumed. Account
meter observations are account-wide, never attributed as a worker's usage.
No prompts or message contents are copied into reports.
"""

import argparse
from collections import defaultdict
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import re
import sqlite3
import subprocess
import tempfile


FIELDS = ("input_tokens", "cached_input_tokens", "output_tokens", "reasoning_output_tokens")
LONG_CONTEXT_INPUT_THRESHOLD = 272000
THREAD_ID = re.compile(r"[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}")


def instant(value):
    if not isinstance(value, str):
        raise ValueError("Missing timestamp")
    parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    if parsed.tzinfo is None:
        raise ValueError("Timestamp must have a timezone")
    return parsed.timestamp()


def zero():
    return {**dict.fromkeys(FIELDS, 0), "uncached_input_tokens": 0, "requests": 0,
            "requests_above_272k": 0, "max_input_tokens": 0}


def add_usage(target, values):
    for key in target:
        if key == "max_input_tokens":
            target[key] = max(target[key], values[key])
        else:
            target[key] += values[key]


def parse_usage(payload):
    usage = payload.get("usage")
    if not isinstance(usage, dict):
        raise ValueError("Missing per-response usage")
    result = {}
    for key in FIELDS:
        value = usage.get(key)
        if type(value) is not int or value < 0:
            raise ValueError("Invalid usage field")
        result[key] = value
    result["uncached_input_tokens"] = result["input_tokens"] - result["cached_input_tokens"]
    if result["uncached_input_tokens"] < 0 or result["reasoning_output_tokens"] > result["output_tokens"]:
        raise ValueError("Inconsistent usage counters")
    result["requests"] = 1
    result["requests_above_272k"] = int(result["input_tokens"] > LONG_CONTEXT_INPUT_THRESHOLD)
    result["max_input_tokens"] = result["input_tokens"]
    return result


def load_json(path):
    with path.open(encoding="utf-8") as file:
        return json.load(file)


def open_store(codex_dir):
    path = codex_dir / "state_5.sqlite"
    if not path.is_file():
        return None
    try:
        return sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True, timeout=1)
    except sqlite3.Error:
        return None


def rollout_path(store, codex_dir, thread_id):
    if store is not None:
        try:
            row = store.execute("SELECT rollout_path FROM threads WHERE id = ?", (thread_id,)).fetchone()
            if row and Path(row[0]).is_file():
                return Path(row[0])
        except sqlite3.Error:
            pass
    for directory in ("sessions", "archived_sessions"):
        root = codex_dir / directory
        if root.is_dir():
            candidates = list(root.rglob("*-" + thread_id + ".jsonl"))
            candidates.extend(root.rglob("*-" + thread_id + ".jsonl.zst"))
            if len(candidates) == 1:
                return candidates[0]
            if len(candidates) > 1:
                # The state DB was unable to disambiguate these files.
                return None
    return None


def children_in_run(store, roots, started, ended):
    if store is None:
        return [], False
    found = set(roots)
    pending = list(roots)
    children = []
    try:
        while pending:
            parent = pending.pop()
            rows = store.execute(
                "SELECT t.id, t.created_at FROM thread_spawn_edges e "
                "JOIN threads t ON t.id=e.child_thread_id WHERE e.parent_thread_id=?",
                (parent,),
            ).fetchall()
            for thread_id, created in rows:
                if thread_id in found or not (started <= created + 1 and created <= ended):
                    continue
                found.add(thread_id)
                pending.append(thread_id)
                children.append(thread_id)
    except sqlite3.Error:
        return children, False
    return children, True


def weekly_meter_sample(payload, when):
    limits = payload.get("rate_limits")
    if not isinstance(limits, dict) or limits.get("limit_id") not in (None, "codex"):
        return None
    for window in (limits.get("primary"), limits.get("secondary")):
        if not isinstance(window, dict) or window.get("window_minutes") != 10080:
            continue
        percent, reset = window.get("used_percent"), window.get("resets_at")
        if type(percent) in (int, float) and 0 <= percent <= 100 and type(reset) in (int, float):
            return (when, percent, reset)
    return None


def weekly_meter_summary(samples):
    if not samples:
        return None
    samples = sorted(samples)
    first, last = samples[0], samples[-1]
    resets = [sample[2] for sample in samples]
    continuous = (len(samples) >= 2 and max(resets) - min(resets) <= 1
                  and all(a[1] <= b[1] for a, b in zip(samples, samples[1:])))
    return {
        "first_at": datetime.fromtimestamp(first[0], timezone.utc).isoformat(),
        "last_at": datetime.fromtimestamp(last[0], timezone.utc).isoformat(),
        "first_used_percent": first[1], "last_used_percent": last[1],
        "first_reset_at": first[2], "last_reset_at": last[2],
        "observed_delta_pp": round(last[1] - first[1], 6) if continuous else None,
    }


def token_records(path, thread_id, started, ended, read_account_meter=False):
    seen = set()
    seen_compactions = set()
    turn_metadata = {}
    errors = 0
    result = []
    compactions = []
    meters = []
    context_windows = set()
    compressed = path.suffix == ".zst"
    process = None
    try:
        if compressed:
            process = subprocess.Popen(["zstd", "-q", "-dc", str(path)], stdout=subprocess.PIPE,
                                       stderr=subprocess.DEVNULL)
            stream = process.stdout
        else:
            stream = path.open("rb")
        with stream:
            for line in stream:
                if not any(marker in line for marker in (b'"token_usage_record"', b'"turn_context"', b'"compacted"', b'"token_count"')):
                    continue
                # A partially written last line may appear in a live rollout.
                try:
                    entry = json.loads(line)
                    kind = entry.get("type")
                    payload = entry.get("payload") or {}
                    if kind == "turn_context":
                        turn_id = payload.get("turn_id")
                        if isinstance(turn_id, str):
                            turn_metadata[turn_id] = (payload.get("model"), payload.get("effort"))
                        continue
                    if kind not in ("token_usage_record", "compacted", "event_msg"):
                        continue
                    when = instant(entry["timestamp"])
                    if not started <= when <= ended:
                        continue
                    if kind == "compacted":
                        identifier = payload.get("window_id") or payload.get("compaction_response_id") or f"{thread_id}:{entry['timestamp']}"
                        if isinstance(identifier, str) and identifier not in seen_compactions:
                            seen_compactions.add(identifier)
                            compactions.append((when, identifier))
                        continue
                    if kind == "event_msg":
                        if payload.get("type") == "token_count":
                            info = payload.get("info") or {}
                            window = info.get("model_context_window")
                            if type(window) is int and window > 0:
                                context_windows.add(window)
                            if read_account_meter:
                                sample = weekly_meter_sample(payload, when)
                                if sample is not None:
                                    meters.append(sample)
                        continue
                    if payload.get("thread_id") != thread_id:
                        continue
                    response_id = payload.get("response_id")
                    if not isinstance(response_id, str) or not response_id:
                        raise ValueError("Missing response ID")
                    if response_id in seen:
                        continue
                    usage = parse_usage(payload)
                    seen.add(response_id)
                    model = payload.get("model")
                    turn_model, effort = turn_metadata.get(payload.get("turn_id"), (None, None))
                    actual_effort = effort if (isinstance(effort, str) and turn_model == model) else None
                    result.append((when, model if isinstance(model, str) else None, actual_effort, usage))
                except (KeyError, TypeError, ValueError):
                    errors += 1
    except OSError:
        errors += 1
    finally:
        if process is not None and process.wait() != 0:
            errors += 1
    return result, errors, compactions, meters, sorted(context_windows)


def phase_windows(state, roots, ended):
    tracking = state.get("usage_tracking", {})
    windows = tracking.get("phase_windows", [])
    # Legacy runs can still use their phase timestamps, with less precision
    # across retries or resumptions.
    explicit = bool(windows)
    if not windows:
        windows = [
            {"thread_id": root, "phase": item.get("name"), "started_at": item.get("started_at"),
             "ended_at": item.get("completed_at")}
            for root in roots for item in state.get("phases", []) if item.get("started_at")
        ]
    parsed = []
    for window in windows:
        if window.get("thread_id") not in roots or not isinstance(window.get("phase"), str):
            continue
        start = instant(window["started_at"])
        stop = instant(window["ended_at"]) if window.get("ended_at") else ended
        if stop < start:
            raise ValueError("Invalid usage phase window")
        parsed.append((window["thread_id"], window["phase"], start, stop))
    return parsed, explicit


def main_phase(windows, thread_id, when):
    matches = [phase for root, phase, start, stop in windows if root == thread_id and start <= when < stop]
    return matches[0] if len(matches) == 1 else "orchestration" if not matches else "unattributed"


def report_path(checkout, path):
    if not isinstance(path, str) or not path:
        return None
    path = Path(path)
    candidate = (path if path.is_absolute() else checkout / path).resolve()
    return candidate if candidate.is_relative_to(checkout) and candidate.is_file() else None


def outcomes(state, checkout):
    review = []
    qa = []
    for item in state.get("review_iterations", []):
        path = report_path(checkout, item.get("json_path"))
        row = {"iteration": item.get("iter"), "report_available": False}
        if path:
            try:
                result = load_json(path)
                summary = result["summary"]
                coverage = result.get("coverage", {})
                confirmed_by_role = defaultdict(int)
                for finding in result.get("findings", []):
                    if not isinstance(finding, dict):
                        continue
                    roles = set()
                    if isinstance(finding.get("agent"), str):
                        roles.add(finding["agent"])
                    for source in [*(finding.get("sources") or []), *(finding.get("related_findings") or [])]:
                        if isinstance(source, dict):
                            role = source.get("role") or source.get("agent")
                            if isinstance(role, str):
                                roles.add(role)
                    for role in roles:
                        confirmed_by_role[role] += 1
                row.update({
                    "report_available": True, "raw_findings": summary.get("raw_findings"),
                    "unique_findings": summary.get("after_dedup"),
                    "confirmed_findings": summary.get("after_score_filter"),
                    "confirmed_findings_by_role": dict(sorted(confirmed_by_role.items())),
                    "coverage_complete": coverage.get("complete"),
                })
            except (OSError, ValueError, KeyError, TypeError):
                pass
        review.append(row)
    for item in state.get("qa_iterations", []):
        path = report_path(checkout, item.get("json_path"))
        row = {"iteration": item.get("iter"), "report_available": False}
        if path:
            try:
                result = load_json(path)
                coverage = result.get("coverage", {})
                untested = coverage.get("untested")
                row.update({
                    "report_available": True, "readiness": result.get("readiness"),
                    "scenarios": coverage.get("total"), "passed": coverage.get("passed"),
                    "untested": len(untested) if isinstance(untested, list) else None,
                })
            except (OSError, ValueError, TypeError):
                pass
        qa.append(row)
    return {"review": review, "qa": qa}


def report_workers(state, checkout):
    """New review reports already record the actual reviewer/scorer IDs."""
    for iteration in state.get("review_iterations", []):
        path = report_path(checkout, iteration.get("json_path"))
        if not path:
            continue
        try:
            result = load_json(path)
            coverage = result.get("coverage", {}) if isinstance(result, dict) else {}
        except (OSError, ValueError, TypeError):
            continue
        if not isinstance(coverage, dict):
            continue
        for key in ("reviewers", "scorers"):
            entries = coverage.get(key)
            for entry in entries if isinstance(entries, list) else []:
                if not isinstance(entry, dict):
                    continue
                thread_id = entry.get("worker_id")
                if isinstance(thread_id, str) and THREAD_ID.fullmatch(thread_id):
                    role = entry.get("role") if key == "reviewers" else "review-scorer"
                    if not isinstance(role, str):
                        continue
                    yield {
                        "thread_id": thread_id, "phase": "review",
                        "role": role, "effort": entry.get("effort", "high" if key == "scorers" else None),
                        "model": entry.get("model"),
                        "iteration": iteration.get("iter"),
                    }


def summarize(state, codex_dir, root_thread):
    started = instant(state["started_at"])
    now = datetime.now(timezone.utc)
    tracking = state.get("usage_tracking", {})
    checkout = Path(state["worktree_path"]).resolve()
    ended = min(now.timestamp(), instant(tracking["ended_at"])) if tracking.get("ended_at") else now.timestamp()
    if ended < started:
        raise ValueError("Invalid run end timestamp")
    roots = set(tracking.get("main_threads", []))
    if root_thread:
        roots.add(root_thread)
    if not roots or any(not isinstance(root, str) or not THREAD_ID.fullmatch(root) for root in roots):
        raise ValueError("Record the Codex main thread ID in usage_tracking or supply --root-thread")
    registered = {}
    for worker in tracking.get("workers", []):
        thread_id = worker.get("thread_id")
        if not isinstance(thread_id, str) or not THREAD_ID.fullmatch(thread_id) or thread_id in roots:
            raise ValueError("Invalid usage worker thread ID")
        if not isinstance(worker.get("phase"), str) or not isinstance(worker.get("role"), str):
            raise ValueError("A usage worker requires a phase and role")
        if thread_id in registered and worker != registered[thread_id]:
            raise ValueError("A usage worker is assigned to multiple roles/phases")
        registered[thread_id] = worker
    for worker in report_workers(state, checkout):
        if worker["thread_id"] not in roots:
            registered.setdefault(worker["thread_id"], worker)
    windows, explicit = phase_windows(state, roots, ended)
    store = open_store(codex_dir)
    missing = []
    unregistered = []
    invalid_records = 0
    total = zero()
    by_phase_role = defaultdict(zero)
    phase_threads = defaultdict(set)
    by_phase_model_effort = defaultdict(zero)
    phase_model_threads = defaultdict(set)
    compactions_by_phase_role = defaultdict(int)
    seen_compactions = set()
    root_meters = {}
    threads = []
    try:
        discovered, discovery_complete = children_in_run(store, roots | set(registered), started, ended)
        unregistered = sorted(set(discovered) - set(registered))
        for thread_id in sorted(roots | set(registered) | set(unregistered)):
            path = rollout_path(store, codex_dir, thread_id)
            if path is None:
                missing.append(thread_id)
                continue
            records, errors, compactions, meters, context_windows = token_records(
                path, thread_id, started, ended, read_account_meter=thread_id in roots)
            invalid_records += errors
            distinct_compactions = []
            for when, identifier in compactions:
                if identifier not in seen_compactions:
                    seen_compactions.add(identifier)
                    distinct_compactions.append(when)
            worker = registered.get(thread_id, {})
            is_root = thread_id in roots
            role = "main" if is_root else worker.get("role", "unregistered-worker")
            if is_root:
                root_meters[thread_id] = meters
            if not records:
                missing.append(thread_id)
                if not distinct_compactions:
                    continue
            model_set = set()
            usage = zero()
            for when, model, actual_effort, values in records:
                phase = main_phase(windows, thread_id, when) if is_root else worker.get("phase", "unattributed")
                add_usage(by_phase_role[(phase, role)], values)
                phase_threads[(phase, role)].add(thread_id)
                effort = actual_effort or worker.get("effort")
                source = "turn_context" if actual_effort else "assignment" if effort else "unknown"
                key = (phase, role, model or "unknown", effort or "unknown", source)
                add_usage(by_phase_model_effort[key], values)
                phase_model_threads[key].add(thread_id)
                add_usage(usage, values)
                add_usage(total, values)
                if model:
                    model_set.add(model)
            for when in distinct_compactions:
                phase = main_phase(windows, thread_id, when) if is_root else worker.get("phase", "unattributed")
                compactions_by_phase_role[(phase, role)] += 1
                phase_threads[(phase, role)].add(thread_id)
            threads.append({"thread_id": thread_id, "role": role, "phase": worker.get("phase"),
                            "effort": worker.get("effort"), "requested_model": worker.get("model"),
                            "models": sorted(model_set), "observed_context_windows": context_windows,
                            "compaction_events": len(distinct_compactions), **usage})
    finally:
        if store is not None:
            store.close()
    return {
        "version": 1, "captured_at": now.isoformat(), "started_at": state["started_at"],
        "complete": not missing and not unregistered and invalid_records == 0 and discovery_complete and explicit
        and not any(phase == "unattributed" for phase, _ in phase_threads),
        "coverage": {"missing_rollouts_or_records": missing, "unregistered_workers": unregistered,
                     "invalid_records": invalid_records, "worker_discovery_complete": discovery_complete,
                     "explicit_phase_windows": explicit},
        "totals": {**total, "compaction_events": sum(compactions_by_phase_role.values())},
        "phase_roles": [{"phase": phase, "role": role, "threads": len(phase_threads[(phase, role)]),
                         "compaction_events": compactions_by_phase_role[(phase, role)], **by_phase_role[(phase, role)]}
                        for phase, role in sorted(phase_threads)],
        "phase_model_efforts": [
            {"phase": phase, "role": role, "model": model, "effort": effort, "effort_source": source,
             "threads": len(phase_model_threads[(phase, role, model, effort, source)]), **usage}
            for (phase, role, model, effort, source), usage in sorted(by_phase_model_effort.items())
        ],
        "account_weekly_meter": {
            "scope": "account-wide",
            "run": weekly_meter_summary([sample for samples in root_meters.values() for sample in samples]),
            "phase_windows": [
                {"thread_id": root, "phase": phase,
                 "meter": weekly_meter_summary([sample for sample in root_meters.get(root, []) if start <= sample[0] <= stop])}
                for root, phase, start, stop in windows
            ],
        },
        "threads": threads,
        "outcomes": outcomes(state, checkout),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--state", type=Path, required=True)
    parser.add_argument("--root-thread")
    parser.add_argument("--codex-dir", type=Path, default=Path(os.environ.get("CODEX_HOME") or Path.home() / ".codex"))
    args = parser.parse_args()
    state = load_json(args.state)
    root = args.root_thread
    if not root and not state.get("usage_tracking", {}).get("main_threads"):
        root = os.environ.get("CODEX_THREAD_ID")
    result = summarize(state, args.codex_dir, root)
    output = args.state.parent / "usage.json"
    # Preserve the last complete report if log availability later regresses.
    if output.exists():
        try:
            previous = load_json(output)
            if previous.get("complete") and not result["complete"]:
                backup = output.with_name("usage-last-complete.json")
                if not backup.exists():
                    backup.write_text(json.dumps(previous, indent=2) + "\n", encoding="utf-8")
                    backup.chmod(0o600)
        except (OSError, ValueError):
            pass
    with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=output.parent, delete=False) as file:
        temporary = Path(file.name)
        json.dump(result, file, indent=2)
        file.write("\n")
    temporary.replace(output)
    print(json.dumps({"usage_path": str(output), "complete": result["complete"], **result["totals"]}))


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, KeyError, TypeError) as error:
        raise SystemExit("workflow usage: " + str(error))
