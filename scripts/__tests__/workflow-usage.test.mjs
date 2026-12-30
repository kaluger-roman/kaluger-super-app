import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("../workflow-usage.py", import.meta.url));
const rootId = "00000000-0000-0000-0000-000000000001";
const reviewerId = "00000000-0000-0000-0000-000000000002";
const qaId = "00000000-0000-0000-0000-000000000003";
const timestamp = (seconds) => new Date(Date.UTC(2026, 0, 1, 0, 0, seconds)).toISOString();
const record = (thread, response, seconds, input, cached, output, model = "gpt-6.2-sol") => ({
  timestamp: timestamp(seconds), type: "token_usage_record", payload: {
    thread_id: thread, response_id: response, turn_id: response, model,
    usage: { input_tokens: input, cached_input_tokens: cached, output_tokens: output, reasoning_output_tokens: 1 },
  },
});
const turn = (seconds, id, model, effort) => ({
  timestamp: timestamp(seconds), type: "turn_context", payload: { turn_id: id, model, effort },
});
const compacted = (seconds, id) => ({
  timestamp: timestamp(seconds), type: "compacted", payload: { window_id: id, message: "PRIVATE SUMMARY" },
});
const meter = (seconds, percent, resetsAt = 1767830400) => ({
  timestamp: timestamp(seconds), type: "event_msg", payload: { type: "token_count", info: { model_context_window: 828400 }, rate_limits: {
    limit_id: "codex", primary: { window_minutes: 10080, used_percent: percent, resets_at: resetsAt },
  } },
});

test("usage report counts distinct responses for the run, attributes phases/workers and preserves unknown coverage", (t) => {
  const root = mkdtempSync(join(tmpdir(), "workflow-usage-test-"));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const codex = join(root, "codex");
  const sessions = join(codex, "sessions");
  mkdirSync(sessions, { recursive: true });
  const rootPath = join(sessions, "rollout-fixture-" + rootId + ".jsonl");
  const reviewerPath = join(sessions, "rollout-fixture-" + reviewerId + ".jsonl");
  const qaPath = join(sessions, "rollout-fixture-" + qaId + ".jsonl");
  const rootRecord = record(rootId, "main-1", 1, 100, 50, 10);
  const saveRecords = (path, records) => writeFileSync(path, records.map(JSON.stringify).join("\n") + "\n");
  const rootRecords = [
    turn(0, "main-1", "gpt-6.2-sol", "max"), rootRecord, rootRecord,
    meter(1, 10), compacted(4, "main-window"), compacted(4, "main-window"), meter(4, 12),
    turn(6, "main-2", "gpt-6.3-astra", "high"), record(rootId, "main-2", 7, 200, 125, 20, "gpt-6.3-astra"),
    meter(7, 12), meter(11, 13),
    record(rootId, "later-unrelated", 25, 10000, 0, 100),
    { type: "response_item", payload: { type: "message", text: "PRIVATE PROMPT" } },
  ];
  saveRecords(rootPath, rootRecords);
  saveRecords(reviewerPath, [record(reviewerId, "rev-1", 3, 70, 50, 7)]);
  saveRecords(qaPath, [
    turn(8, "qa-1", "gpt-6.1-terra", "high"), record(qaId, "qa-1", 9, 272010, 270000, 6, "gpt-6.1-terra"),
    compacted(4, "main-window"), compacted(10, "qa-window"), meter(10, 13),
  ]);
  const database = join(codex, "state_5.sqlite");
  execFileSync("python3", ["-c", [
    "import sqlite3,sys",
    "db=sqlite3.connect(sys.argv[1])",
    "db.execute('create table threads(id text, rollout_path text, created_at int)')",
    "db.execute('create table thread_spawn_edges(parent_thread_id text, child_thread_id text)')",
    "for i in range(2,8,2): db.execute('insert into threads values (?, ?, ?)', (sys.argv[i], sys.argv[i+1], 1767225600))",
    "db.executemany('insert into thread_spawn_edges values (?,?)', [(sys.argv[2],sys.argv[4]), (sys.argv[2],sys.argv[6])])",
    "db.commit()",
  ].join("\n"), database, rootId, rootPath, reviewerId, reviewerPath, qaId, qaPath]);

  const statePath = join(root, "state.json");
  const reportPath = join(root, "iter-1.json");
  writeFileSync(reportPath, JSON.stringify({
    summary: { raw_findings: 2, after_dedup: 1, after_score_filter: 1 },
    findings: [{ agent: "deep-logic", related_findings: [{ agent: "security" }, { agent: "deep-logic" }],
      sources: [{ role: "security" }] }],
    coverage: { complete: true, reviewers: [{ worker_id: reviewerId, role: "deep-logic", model: "gpt-6.2-sol", effort: "max" }], scorers: [] },
  }));
  const state = {
    worktree_path: root, started_at: timestamp(0), updated_at: timestamp(12),
    usage_tracking: {
      main_threads: [rootId], ended_at: timestamp(12),
      phase_windows: [
        { thread_id: rootId, phase: "review", started_at: timestamp(0), ended_at: timestamp(5) },
        { thread_id: rootId, phase: "qa", started_at: timestamp(5), ended_at: timestamp(12) },
      ],
      workers: [{ thread_id: qaId, phase: "qa", role: "browser-qa", model: "gpt-6.1-terra", effort: "high" }],
    },
    review_iterations: [{ iter: 1, json_path: reportPath }],
    qa_iterations: [],
  };
  writeFileSync(statePath, JSON.stringify(state));
  const run = () => {
    const output = JSON.parse(execFileSync("python3", [script, "--state", statePath, "--codex-dir", codex], { encoding: "utf8" }));
    return JSON.parse(readFileSync(output.usage_path, "utf8"));
  };
  const usage = run();
  assert.equal(usage.complete, true);
  assert.equal(usage.totals.requests, 4);
  assert.equal(usage.totals.input_tokens, 272380);
  assert.equal(usage.totals.cached_input_tokens, 270225);
  assert.equal(usage.totals.uncached_input_tokens, 2155);
  assert.equal(usage.totals.output_tokens, 43);
  assert.equal(usage.totals.requests_above_272k, 1);
  assert.equal(usage.totals.max_input_tokens, 272010);
  assert.equal(usage.totals.compaction_events, 2);
  assert.deepEqual(usage.phase_roles.map((item) => [item.phase, item.role, item.requests]),
    [["qa", "browser-qa", 1], ["qa", "main", 1], ["review", "deep-logic", 1], ["review", "main", 1]]);
  assert.deepEqual(usage.phase_roles.map((item) => item.compaction_events), [1, 0, 0, 1]);
  assert.deepEqual(usage.phase_model_efforts.map((item) => [item.phase, item.role, item.model, item.effort, item.effort_source]), [
    ["qa", "browser-qa", "gpt-6.1-terra", "high", "turn_context"],
    ["qa", "main", "gpt-6.3-astra", "high", "turn_context"],
    ["review", "deep-logic", "gpt-6.2-sol", "max", "assignment"],
    ["review", "main", "gpt-6.2-sol", "max", "turn_context"],
  ]);
  assert.equal(usage.threads.find((item) => item.thread_id === qaId).requested_model, "gpt-6.1-terra");
  assert.deepEqual(usage.threads.find((item) => item.thread_id === qaId).observed_context_windows, [828400]);
  assert.equal(usage.account_weekly_meter.scope, "account-wide");
  assert.equal(usage.account_weekly_meter.run.observed_delta_pp, 3);
  assert.deepEqual(usage.account_weekly_meter.phase_windows.map((item) => item.meter.observed_delta_pp), [2, 1]);
  assert.equal(usage.outcomes.review[0].unique_findings, 1);
  assert.deepEqual(usage.outcomes.review[0].confirmed_findings_by_role, { "deep-logic": 1, security: 1 });
  assert.doesNotMatch(JSON.stringify(usage), /PRIVATE (PROMPT|SUMMARY)/);

  state.usage_tracking.workers = [];
  saveRecords(rootPath, [...rootRecords, meter(11, 0, 1768435200)]);
  writeFileSync(statePath, JSON.stringify(state));
  const incomplete = run();
  assert.equal(incomplete.complete, false);
  assert.deepEqual(incomplete.coverage.unregistered_workers, [qaId]);
  // The unregistered worker still contributes its observed usage.
  assert.equal(incomplete.totals.requests, 4);
  assert.equal(incomplete.account_weekly_meter.run.observed_delta_pp, null);
  assert.equal(JSON.parse(readFileSync(join(root, "usage-last-complete.json"), "utf8")).complete, true);
});
