import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { test } from "node:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

import { listSnapshotFiles, listSnapshotHunks, prepareSnapshot, readSnapshotFile, verifySnapshot } from "../review-context.mjs";
import { REVIEW_ROLES, makeGroups, validateLateAudit, validateReviewer } from "../review-report.mjs";

const reportScript = fileURLToPath(new URL("../review-report.mjs", import.meta.url));
const git = (root, ...args) => execFileSync("git", args, {
  cwd: root, encoding: "utf8", env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" },
}).trim();
const put = (root, path, value) => {
  const file = join(root, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, value);
};
const save = (path, value) => writeFileSync(path, JSON.stringify(value, null, 2));
const read = (path) => JSON.parse(readFileSync(path, "utf8"));
const runReport = (command, snapshot, ...args) => JSON.parse(execFileSync(process.execPath,
  [reportScript, command, "--snapshot", snapshot, ...args], { encoding: "utf8" }));

const repository = (t) => {
  const root = mkdtempSync(join(tmpdir(), "super-app-review-test-"));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  git(root, "init", "-q");
  git(root, "config", "user.name", "Review Test");
  git(root, "config", "user.email", "review-test@example.invalid");
  put(root, "frontend/src/a.ts", "export const a = 1;\n");
  put(root, "frontend/src/__tests__/a.test.ts", "expect(a).toBe(1);\n");
  put(root, "docs/code-reviews/base/iter-1.json", "{}\n");
  put(root, "specs/task/spec.md", "# Expected behavior\n");
  put(root, "frontend/e2e/visual/expected.png", Buffer.from([0, 1, 2]));
  git(root, "add", ".");
  git(root, "commit", "-qm", "base");
  git(root, "branch", "review-base");
  return root;
};
const snapshot = (t, root, extra = {}) => {
  const result = prepareSnapshot({ worktree: root, baseRef: "review-base", ...extra });
  t.after(() => rmSync(dirname(result.snapshot), { force: true, recursive: true }));
  return result;
};

test("review snapshot retains the exact net source, requirements, tests and binaries and excludes generated reports", (t) => {
  const root = repository(t);
  put(root, "frontend/src/a.ts", "export const a = 2;\n");
  put(root, "docs/code-reviews/base/iter-1.json", "{\"generated\":true}\n");
  git(root, "add", ".");
  git(root, "commit", "-qm", "committed fix and report");
  put(root, "frontend/src/a.ts", "export const a = 3;\n");
  git(root, "add", "frontend/src/a.ts");
  put(root, "frontend/src/a.ts", "export const a = 4;\n");
  put(root, "frontend/src/__tests__/a.test.ts", "expect(a).toBe(4);\n");
  put(root, "specs/task/plan.md", "# Plan\n");
  put(root, "specs/task/spec.md", "# Expected behavior\nChanged requirement\n");
  put(root, "docs/mockups/task/screenshot.png", Buffer.from([0, 9, 8]));
  put(root, "frontend/e2e/visual/expected.png", Buffer.from([0, 3, 4]));
  put(root, "docs/manual-qa-reports/task.md", "generated\n");
  put(root, ".env.private", "fixture-private\n");
  put(root, "frontend/src/new file.ts", "export const b = 1;\n");
  const status = git(root, "status", "--short");
  const oldIndex = readFileSync(join(root, git(root, "rev-parse", "--git-path", "index")));

  const result = snapshot(t, root);
  assert.equal(result.review_mode, "mixed");
  const files = listSnapshotFiles(result.snapshot);
  assert.deepEqual(files.map((item) => item.path), [
    "docs/mockups/task/screenshot.png", "frontend/e2e/visual/expected.png",
    "frontend/src/__tests__/a.test.ts", "frontend/src/a.ts", "frontend/src/new file.ts",
    "specs/task/plan.md", "specs/task/spec.md",
  ]);
  assert.equal(result.excluded_counts["generated-report"], 2);
  assert.equal(result.excluded_counts["private-untracked"], 1);
  const patch = readSnapshotFile(result.snapshot, "frontend/src/a.ts").toString();
  assert.match(patch, /-export const a = 1;/);
  assert.match(patch, /\+export const a = 4;/);
  assert.doesNotMatch(patch, /a = [23];/);
  assert.deepEqual(listSnapshotHunks(result.snapshot, "frontend/src/a.ts"),
    [{ hunk: 1, old_start: 1, old_count: 1, new_start: 1, new_count: 1 }]);
  assert.match(readSnapshotFile(result.snapshot, "frontend/src/a.ts", { hunk: 1 }).toString(), /^@@/);
  assert.equal(JSON.parse(readSnapshotFile(result.snapshot, "frontend/e2e/visual/expected.png")).binary, true);
  assert.match(readSnapshotFile(result.snapshot, "frontend/e2e/visual/expected.png", { binary: true }).toString(), /GIT binary patch/);
  assert.throws(() => readSnapshotFile(result.snapshot, "../secret"), /repository-relative/);
  assert.equal(readFileSync(join(root, git(root, "rev-parse", "--git-path", "index"))).equals(oldIndex), true);
  assert.equal(git(root, "status", "--short"), status);
  assert.equal(verifySnapshot(result.snapshot).status, "current");
  put(root, "docs/manual-qa-reports/task.md", "updated generated report\n");
  assert.equal(verifySnapshot(result.snapshot).status, "current");
  put(root, "specs/task/plan.md", "Changed plan\n");
  assert.throws(() => verifySnapshot(result.snapshot), /stale/);
});

test("review includes changed working-tree content hidden by assume-unchanged without altering index flags", (t) => {
  const root = repository(t);
  git(root, "update-index", "--assume-unchanged", "frontend/src/a.ts");
  put(root, "frontend/src/a.ts", "export const a = 8;\n");
  assert.equal(git(root, "status", "--short"), "");
  const index = readFileSync(join(root, git(root, "rev-parse", "--git-path", "index")));
  const result = snapshot(t, root);
  assert.deepEqual(result.diff_stats, { files_changed: 1, insertions: 1, deletions: 1 });
  assert.match(readSnapshotFile(result.snapshot, "frontend/src/a.ts").toString(), /\+export const a = 8;/);
  assert.equal(readFileSync(join(root, git(root, "rev-parse", "--git-path", "index"))).equals(index), true);
  put(root, "frontend/src/a.ts", "export const a = 9;\n");
  assert.throws(() => verifySnapshot(result.snapshot), /stale/);
});

test("staged deletion with a recreated untracked file is a single net patch and preserves the user's index", (t) => {
  const root = repository(t);
  git(root, "rm", "--cached", "-q", "frontend/src/a.ts");
  put(root, "frontend/src/a.ts", "export const a = 9;\n");
  const index = readFileSync(join(root, git(root, "rev-parse", "--git-path", "index")));
  const result = snapshot(t, root);
  assert.deepEqual(result.diff_stats, { files_changed: 1, insertions: 1, deletions: 1 });
  const patch = readSnapshotFile(result.snapshot, "frontend/src/a.ts").toString();
  assert.equal((patch.match(/^diff --git /gm) ?? []).length, 1);
  assert.match(patch, /-export const a = 1;/);
  assert.match(patch, /\+export const a = 9;/);
  assert.equal(readFileSync(join(root, git(root, "rev-parse", "--git-path", "index"))).equals(index), true);
  put(root, "frontend/src/untracked.ts", "export {};\n");
  assert.throws(() => verifySnapshot(result.snapshot), /stale/);
});

const finding = (title, category = "bug") => ({
  title, category, file: "frontend/src/a.ts", line_start: 1, line_end: 1,
  snippet: "export const a = 4;", rationale: "Observed changed result", fix_hint: "Fix the calculation",
});
const audit = {
  target: "a.test.ts preserves expected result", before: "a is 1", after: "a is 4",
  basis: "Approved spec", regression: "An incorrect value still fails", verdict: "justified",
};

test("review CLI validates role outputs, groups all IDs before scoring, preserves provenance and reports gaps", (t) => {
  const root = repository(t);
  put(root, "frontend/src/a.ts", "export const a = 4;\n");
  put(root, "frontend/src/__tests__/a.test.ts", "expect(a).toBe(4);\n");
  const snap = snapshot(t, root);
  const paths = runReport("init", snap.snapshot);
  assert.deepEqual(read(paths.required_test_paths), ["frontend/src/__tests__/a.test.ts"]);
  const assignments = read(paths.assignments);
  for (const role of REVIEW_ROLES) {
    assignments.reviewers[role] = { worker_id: "worker-" + role, model: "gpt-6.2-sol",
      effort: ["claude-md", "wrapper-proxy"].includes(role) ? "high" : "max", status: "completed" };
    const findings = role === "claude-md" ? [finding("First evidence")] :
      role === "deep-logic" ? [finding("Same cause")] : role === "security" ? [finding("Other cause", "security")] : [];
    save(join(paths.reviewers, role + ".json"), {
      agent: role, snapshot_sha256: snap.snapshot_sha256, complete: true, findings,
      ...(role === "hacks" ? { test_changes: [audit], test_scope: [
        { path: "frontend/src/__tests__/a.test.ts", status: "assessed", note: "Covered by audit" },
      ] } : {}),
    });
    assert.equal(runReport("validate-reviewer", snap.snapshot, "--role", role).valid, true);
  }
  save(paths.assignments, assignments);
  const collected = runReport("collect", snap.snapshot);
  assert.deepEqual(collected.reviewer_errors, []);
  assert.equal(collected.raw_findings, 3);
  const raw = read(collected.candidates);
  assert.throws(() => makeGroups(raw, [{ id: "f1", members: ["f1"] }]), /omit/);
  assert.throws(() => makeGroups(raw, [{ id: "f1", members: ["f1", "f1"] }]), /repeated/);
  const groupFile = join(dirname(snap.snapshot), "groups-input.json");
  save(groupFile, [{ id: "f2", members: ["f2", "f1"] }, { id: "f3", members: ["f3"] }]);
  const grouped = runReport("groups", snap.snapshot, "--groups", groupFile);
  assert.equal(grouped.groups.length, 2);
  for (const group of grouped.groups) {
    const packet = read(join(paths.scoring, group.id + ".json"));
    assignments.scorers[group.id] = { worker_id: "scorer-" + group.id, model: "gpt-6.2-sol", effort: "high",
      status: group.id === "f3" ? "timeout" : "completed" };
    save(join(paths.scorers, group.id + ".json"), {
      finding_id: group.id, snapshot_sha256: packet.snapshot_sha256, group_sha256: packet.group_sha256,
      score: 75, verification_note: "Confirmed",
    });
    assert.equal(runReport("validate-scorer", snap.snapshot, "--id", group.id).valid, true);
  }
  save(paths.assignments, assignments);
  const output = runReport("assemble", snap.snapshot, "--iter", "1", "--threshold", "0", "--feature", "task");
  const report = read(output.json_path);
  assert.equal(report.summary.raw_findings, 3);
  assert.equal(report.summary.after_dedup, 2);
  assert.equal(report.findings.length, 1);
  assert.equal(report.findings[0].id, "f2");
  assert.equal(report.findings[0].related_findings[0].id, "f1");
  assert.deepEqual(report.coverage.test_changes, [audit]);
  assert.equal(report.filtered_out[0].score, null);
  assert.equal(report.filtered_out[0].reason, "timeout");
  assert.equal(report.coverage.complete, false);
  assert.equal(report.coverage.scorers.length, 2);
  assert.equal(report.coverage.reviewers.find((entry) => entry.role === "wrapper-proxy").model, "gpt-6.2-sol");
  assert.equal(report.coverage.reviewers.find((entry) => entry.role === "deep-logic").effort, "max");
  assert.ok(report.coverage.scorers.every((entry) => entry.model === "gpt-6.2-sol" && entry.effort === "high"));
  assert.throws(() => runReport("assemble", snap.snapshot, "--iter", "1", "--feature", "task"), /EEXIST/);

  assignments.scorers.f2.worker_id = assignments.reviewers["deep-logic"].worker_id;
  assignments.scorers.f3.status = "completed";
  save(paths.assignments, assignments);
  const independent = read(runReport("assemble", snap.snapshot, "--iter", "2", "--feature", "task").json_path);
  assert.equal(independent.coverage.scorers[0].status, "failed");
  assert.match(independent.coverage.scorers[0].verification_note, /independent/);
  assert.equal(independent.findings[0].id, "f3");
  assert.equal(independent.coverage.complete, false);

  assignments.scorers.f2.worker_id = "scorer-f2";
  save(paths.assignments, assignments);
  const lowerScore = read(join(paths.scorers, "f3.json"));
  lowerScore.score = 25;
  save(join(paths.scorers, "f3.json"), lowerScore);
  const cleanCoverage = read(runReport("assemble", snap.snapshot, "--iter", "3", "--threshold", "50", "--feature", "task").json_path);
  assert.equal(cleanCoverage.coverage.complete, true);
  assert.deepEqual(cleanCoverage.findings.map((item) => item.id), ["f2"]);
  assert.equal(cleanCoverage.filtered_out[0].score, 25);
  assert.equal(cleanCoverage.filtered_out[0].reason, "below threshold");
});

test("missing mandatory test audit cannot pass reviewer validation; valid partial evidence is retained", (t) => {
  const root = repository(t);
  put(root, "frontend/src/__tests__/a.test.ts", "expect(a).toBeDefined();\n");
  const snap = snapshot(t, root);
  const paths = runReport("init", snap.snapshot);
  const partial = { agent: "hacks", snapshot_sha256: snap.snapshot_sha256, complete: true,
    findings: [finding("Weakened check", "hack")] };
  assert.throws(() => validateReviewer(partial, { role: "hacks", snapshotHash: snap.snapshot_sha256 }), /test_changes/);
  assert.throws(() => validateReviewer({ ...partial, test_changes: [], test_scope: [] }, {
    role: "hacks", snapshotHash: snap.snapshot_sha256, expectedTestPaths: ["frontend/src/__tests__/a.test.ts"],
  }), /omits/);
  save(join(paths.reviewers, "hacks.json"), partial);
  const assignments = read(paths.assignments);
  assignments.reviewers.hacks = { worker_id: "hacks-worker", status: "completed" };
  save(paths.assignments, assignments);
  const result = runReport("collect", snap.snapshot);
  assert.equal(result.raw_findings, 1);
  assert.equal(result.incomplete_roles.length, REVIEW_ROLES.length);
  assert.equal(read(result.candidates).candidates[0].agent, "hacks");
});

test("late test audit validation binds results to the snapshot and requires independent evidence for lost checks", () => {
  const base = { snapshot_sha256: "snapshot", complete: true, findings: [], test_changes: [audit] };
  assert.equal(validateLateAudit(base, "snapshot").complete, true);
  assert.throws(() => validateLateAudit(base, "another"), /snapshot mismatch/);
  assert.throws(() => validateLateAudit({ ...base, test_changes: [{ ...audit, verdict: "unverified" }] }, "snapshot"), /cannot be complete/);
  assert.throws(() => validateLateAudit({ ...base, test_changes: [{ ...audit, verdict: "unjustified" }] }, "snapshot"), /hack finding/);
});

test("empty net diff creates an empty complete report without reviewer or score jobs", (t) => {
  const root = repository(t);
  put(root, "docs/code-reviews/base/iter-1.json", "updated generated only\n");
  const snap = snapshot(t, root);
  assert.equal(snap.diff_stats.files_changed, 0);
  runReport("init", snap.snapshot);
  assert.equal(runReport("collect", snap.snapshot).raw_findings, 0);
  const groups = join(dirname(snap.snapshot), "groups-input.json");
  save(groups, []);
  runReport("groups", snap.snapshot, "--groups", groups);
  const report = read(runReport("assemble", snap.snapshot, "--iter", "1", "--feature", "empty").json_path);
  assert.equal(report.coverage.complete, true);
  assert.deepEqual(report.coverage.reviewers, []);
  assert.deepEqual(report.findings, []);
});
