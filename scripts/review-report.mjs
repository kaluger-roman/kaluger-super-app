#!/usr/bin/env node
// Mechanical review bookkeeping. The orchestrator still decides which raw
// findings share a root cause and checks the evidence of reviewers and scorers.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync, renameSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { loadSnapshot, verifySnapshot } from "./review-context.mjs";

export const REVIEW_ROLES = [
  "claude-md", "shallow-bug", "deep-logic", "security", "type-safety-cross-file",
  "removed-behavior", "wrapper-proxy", "hacks",
];
const categories = ["bug", "claude-md", "convention", "logic", "security", "type", "hack"];
const scores = [0, 25, 50, 75, 100];
const reviewerFailures = ["failed", "unavailable"];
const scorerFailures = ["timeout", "failed", "unavailable"];
const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const hasText = (value) => typeof value === "string" && value.trim().length > 0;
const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));
const json = (value) => JSON.stringify(value, null, 2) + "\n";
const hash = (value) => createHash("sha256").update(json(value)).digest("hex");
const requireValue = (condition, message) => {
  if (!condition) throw new Error(message);
};
const atomicJson = (path, value) => {
  const tmp = path + "." + process.pid + ".tmp";
  writeFileSync(tmp, json(value), { mode: 0o600, flag: "wx" });
  renameSync(tmp, path);
};

const pathsFor = (snapshot) => {
  const { path, manifest } = loadSnapshot(snapshot);
  const dir = dirname(path);
  return {
    manifest, dir,
    assignments: join(dir, "assignments.json"),
    candidates: join(dir, "candidates.json"),
    groups: join(dir, "groups.json"),
    packets: join(dir, "scoring"),
    reviewers: join(dir, "reviewers"),
    scorers: join(dir, "scorers"),
  };
};
const reviewerPath = (paths, role) => {
  requireValue(REVIEW_ROLES.includes(role), "Unknown reviewer role");
  return join(paths.reviewers, role + ".json");
};
const scorerPath = (paths, id) => {
  requireValue(/^f[1-9]\d*$/.test(id ?? ""), "Invalid finding ID");
  return join(paths.scorers, id + ".json");
};
const readAssignments = (paths) => {
  const value = readJson(paths.assignments);
  requireValue(value.snapshot_sha256 === paths.manifest.snapshot_sha256 &&
    isObject(value.reviewers) && isObject(value.scorers), "Invalid assignments or snapshot mismatch");
  requireValue(Object.keys(value.reviewers).every((role) => REVIEW_ROLES.includes(role)), "Assignment contains an unknown reviewer role");
  return value;
};
const workerMetadata = (assignment) => ({
  ...(hasText(assignment?.worker_id) ? { worker_id: assignment.worker_id } : {}),
  ...(hasText(assignment?.model) ? { model: assignment.model } : {}),
  ...(hasText(assignment?.effort) ? { effort: assignment.effort } : {}),
});

export const requiredTestPaths = (manifest) => manifest.files.filter((file) =>
  (file.kind === "test" && file.status !== "A") ||
  /(?:^|\/)(?:jest|vitest|playwright)\.config\.[^/]+$/.test(file.path) ||
  /^(?:frontend|backend)\/package\.json$/.test(file.path),
).map((file) => file.path);

export const initReview = (snapshot) => {
  const paths = pathsFor(snapshot);
  verifySnapshot(snapshot);
  for (const dir of [paths.reviewers, paths.scorers, paths.packets]) mkdirSync(dir, { recursive: true, mode: 0o700 });
  if (!existsSync(paths.assignments)) {
    writeFileSync(paths.assignments, json({ snapshot_sha256: paths.manifest.snapshot_sha256, reviewers: {}, scorers: {} }),
      { flag: "wx", mode: 0o600 });
  }
  readAssignments(paths);
  const testScope = join(paths.dir, "required-test-paths.json");
  atomicJson(testScope, requiredTestPaths(paths.manifest));
  return { assignments: paths.assignments, reviewers: paths.reviewers, scorers: paths.scorers, scoring: paths.packets,
    required_test_paths: testScope };
};

const validateFinding = (finding, index) => {
  const label = "finding " + index;
  requireValue(isObject(finding), label + " must be an object");
  for (const key of ["title", "file", "snippet", "rationale", "fix_hint"]) {
    requireValue(hasText(finding[key]), label + " requires " + key);
  }
  requireValue(categories.includes(finding.category), label + " has unknown category");
  requireValue(Number.isInteger(finding.line_start) && finding.line_start >= 1 &&
    Number.isInteger(finding.line_end) && finding.line_end >= finding.line_start, label + " has invalid line range");
  requireValue(!finding.file.startsWith("/") && !finding.file.split("/").includes(".."), label + " must use a repo-relative file");
  // IDs, scores and authors are assigned by this script.
  for (const key of ["id", "agent", "score", "severity", "verification_note", "related_findings", "reason"]) {
    requireValue(!Object.hasOwn(finding, key), label + " must not supply " + key);
  }
};

export const validateTestChanges = (value) => {
  requireValue(Array.isArray(value), "test_changes must be an array, even when empty");
  for (const [index, item] of value.entries()) {
    requireValue(isObject(item), "test_changes[" + index + "] must be an object");
    for (const key of ["target", "before", "after", "basis", "regression"]) {
      requireValue(hasText(item[key]), "test_changes[" + index + "] requires " + key);
    }
    requireValue(["justified", "unjustified", "unverified"].includes(item.verdict), "Invalid test verdict");
  }
  return value;
};

const validateTestScope = (value, expectedPaths) => {
  requireValue(Array.isArray(value), "hacks requires test_scope, even when empty");
  const seen = new Set();
  for (const item of value) {
    requireValue(isObject(item) && hasText(item.path) && hasText(item.note) &&
      ["assessed", "no-existing-check-changed", "unverified"].includes(item.status),
    "Invalid test_scope entry");
    requireValue(!seen.has(item.path), "Repeated test_scope path: " + item.path);
    seen.add(item.path);
  }
  requireValue(expectedPaths.every((path) => seen.has(path)), "test_scope omits existing test/config paths");
  return value;
};

export const validateReviewer = (value, { role, snapshotHash, expectedTestPaths = [] }) => {
  requireValue(REVIEW_ROLES.includes(role), "Unknown reviewer role");
  requireValue(isObject(value) && value.agent === role && value.snapshot_sha256 === snapshotHash, "Wrong reviewer role or snapshot hash");
  requireValue(typeof value.complete === "boolean" && Array.isArray(value.findings), "Reviewer requires complete and findings");
  if (!value.complete || value.not_applicable) requireValue(hasText(value.note), "Incomplete/not-applicable reviewer must explain scope");
  if (value.not_applicable) {
    requireValue(value.not_applicable === true && value.complete && value.findings.length === 0,
      "Not-applicable must be a completed review with no findings");
  }
  value.findings.forEach(validateFinding);
  if (role === "hacks") {
    validateTestChanges(value.test_changes);
    validateTestScope(value.test_scope, expectedTestPaths);
    if (value.test_scope.some((item) => item.status === "assessed")) {
      requireValue(value.test_changes.length > 0, "Assessed changes require test_changes evidence");
    }
    if (value.complete) {
      requireValue(!value.test_scope.some((item) => item.status === "unverified") &&
        !value.test_changes.some((item) => item.verdict === "unverified"), "Unverified test coverage requires complete=false");
    }
    if (value.test_changes.some((item) => item.verdict === "unjustified")) {
      requireValue(value.findings.some((item) => item.category === "hack"), "Unjustified test changes need a corresponding hack finding");
    }
  }
  return value;
};

const validateReviewerFile = (paths, role) =>
  validateReviewer(readJson(reviewerPath(paths, role)), {
    role, snapshotHash: paths.manifest.snapshot_sha256, expectedTestPaths: requiredTestPaths(paths.manifest),
  });

// On a failed/incomplete worker, retain individually valid evidence from its
// own snapshot. Coverage still stays failed until the entire contract passes.
const salvageReviewer = (paths, role) => {
  try {
    const raw = readJson(reviewerPath(paths, role));
    if (raw.agent !== role || raw.snapshot_sha256 !== paths.manifest.snapshot_sha256) return null;
    const findings = Array.isArray(raw.findings) ? raw.findings.filter((finding, index) => {
      try { validateFinding(finding, index); return true; } catch { return false; }
    }) : [];
    let testChanges = [];
    let testScope = [];
    if (role === "hacks") {
      try { testChanges = validateTestChanges(raw.test_changes); } catch { /* Coverage is failed. */ }
      try { testScope = validateTestScope(raw.test_scope, []); } catch { /* Coverage is failed. */ }
    }
    return { findings, testChanges, testScope };
  } catch {
    return null;
  }
};

export const collectReview = (snapshot) => {
  const paths = pathsFor(snapshot);
  verifySnapshot(snapshot);
  const assignments = readAssignments(paths);
  const candidates = [];
  const reviewers = [];
  let testChanges = [];
  let testScope = [];
  const workers = new Set();
  const errors = [];
  const roles = paths.manifest.diff_stats.files_changed === 0 ? [] : REVIEW_ROLES;
  const appendEvidence = (role, findings, audit, scope) => {
    for (const finding of findings) candidates.push({ ...finding, agent: role, id: "f" + (candidates.length + 1) });
    if (role === "hacks" && audit) {
      testChanges = audit;
      testScope = scope;
    }
  };
  for (const role of roles) {
    const assignment = assignments.reviewers[role];
    if (reviewerFailures.includes(assignment?.status)) {
      reviewers.push({ role, status: assignment.status, note: assignment.note || assignment.status, ...workerMetadata(assignment) });
      if (hasText(assignment.worker_id)) {
        const partial = salvageReviewer(paths, role);
        if (partial) appendEvidence(role, partial.findings, partial.testChanges, partial.testScope);
      }
      continue;
    }
    try {
      requireValue(assignment?.status === "completed" && hasText(assignment.worker_id), "Missing completed worker assignment");
      requireValue(!workers.has(assignment.worker_id), "Reviewer worker was reused across roles");
      workers.add(assignment.worker_id);
      const result = validateReviewerFile(paths, role);
      reviewers.push({ role, ...workerMetadata(assignment),
        status: result.not_applicable ? "not-applicable" : result.complete ? "completed" : "failed",
        note: result.note ?? null });
      appendEvidence(role, result.findings, result.test_changes, result.test_scope);
    } catch (error) {
      errors.push({ role, error: error.message });
      reviewers.push({ role, status: "failed", note: error.message, ...workerMetadata(assignment) });
      if (hasText(assignment?.worker_id)) {
        const partial = salvageReviewer(paths, role);
        if (partial) appendEvidence(role, partial.findings, partial.testChanges, partial.testScope);
      }
    }
  }
  const collected = {
    snapshot_sha256: paths.manifest.snapshot_sha256, reviewer_assignments_sha256: hash(assignments.reviewers),
    reviewers, candidates, test_changes: testChanges, test_scope: testScope,
  };
  atomicJson(paths.candidates, collected);
  return { candidates: paths.candidates, raw_findings: candidates.length, reviewer_errors: errors,
    incomplete_roles: reviewers.filter((entry) => reviewerFailures.includes(entry.status)).map((entry) => entry.role) };
};

const loadCandidates = (paths) => {
  const value = readJson(paths.candidates);
  requireValue(value.snapshot_sha256 === paths.manifest.snapshot_sha256, "Candidate snapshot mismatch");
  const roles = paths.manifest.diff_stats.files_changed === 0 ? [] : REVIEW_ROLES;
  requireValue(Array.isArray(value.reviewers) && value.reviewers.length === roles.length &&
    roles.every((role, index) => value.reviewers[index].role === role), "Candidate report has missing reviewer coverage");
  requireValue(Array.isArray(value.candidates) && value.candidates.every((candidate, index) =>
    candidate.id === "f" + (index + 1) && roles.includes(candidate.agent)), "Invalid candidate IDs or authors");
  validateTestChanges(value.test_changes);
  const hacks = value.reviewers.find((entry) => entry.role === "hacks");
  validateTestScope(value.test_scope, ["completed", "not-applicable"].includes(hacks?.status) ? requiredTestPaths(paths.manifest) : []);
  return value;
};

// The groups file is the orchestrator's semantic decision. Require a strict
// partition of the collected IDs so no evidence silently disappears.
export const makeGroups = (collected, groups) => {
  requireValue(Array.isArray(groups), "Groups must be an array");
  const byId = new Map(collected.candidates.map((item) => [item.id, item]));
  const covered = new Set();
  const output = [];
  for (const group of groups) {
    requireValue(isObject(group) && Array.isArray(group.members) && group.members.includes(group.id), "Group must include its canonical ID");
    const original = byId.get(group.id);
    const members = [];
    for (const id of group.members) {
      requireValue(byId.has(id) && !covered.has(id), "Unknown or repeated candidate ID: " + id);
      covered.add(id);
      if (id !== group.id) members.push(byId.get(id));
    }
    const finding = { ...original, related_findings: members };
    if (hasText(group.note)) finding.group_note = group.note;
    const packet = { snapshot_sha256: collected.snapshot_sha256, finding };
    output.push({ ...packet, group_sha256: hash(packet) });
  }
  requireValue(covered.size === byId.size, "Groups omit candidates");
  return output;
};

const prepareGroups = (snapshot, groupPath) => {
  const paths = pathsFor(snapshot);
  const collected = loadCandidates(paths);
  const groups = readJson(groupPath);
  const packets = makeGroups(collected, groups);
  // Keep the original grouping decision and exact packet hashes for assembly.
  atomicJson(paths.groups, { snapshot_sha256: collected.snapshot_sha256, groups });
  for (const packet of packets) atomicJson(join(paths.packets, packet.finding.id + ".json"), packet);
  return { scoring: paths.packets, groups: packets.map((packet) => ({
    id: packet.finding.id, group_sha256: packet.group_sha256,
    authors: [packet.finding.agent, ...packet.finding.related_findings.map((item) => item.agent)],
  })) };
};

export const validateScorer = (value, packet) => {
  requireValue(isObject(value) && value.finding_id === packet.finding.id &&
    value.snapshot_sha256 === packet.snapshot_sha256 && value.group_sha256 === packet.group_sha256,
  "Scorer result belongs to a different finding or snapshot");
  requireValue(scores.includes(value.score) && hasText(value.verification_note), "Scorer requires a rubric score and verification note");
  return value;
};

const validateScorerFile = (paths, packet) =>
  validateScorer(readJson(scorerPath(paths, packet.finding.id)), packet);

export const validateLateAudit = (value, snapshotHash) => {
  requireValue(isObject(value) && value.snapshot_sha256 === snapshotHash &&
    typeof value.complete === "boolean" && Array.isArray(value.findings), "Invalid late audit or snapshot mismatch");
  if (!value.complete) requireValue(hasText(value.note), "Incomplete late audit needs a scope note");
  value.findings.forEach(validateFinding);
  validateTestChanges(value.test_changes);
  if (value.complete) requireValue(!value.test_changes.some((item) => item.verdict === "unverified"), "Unverified late audit cannot be complete");
  if (value.test_changes.some((item) => item.verdict === "unjustified")) {
    requireValue(value.findings.some((item) => item.category === "hack"), "Unjustified late changes need a corresponding hack finding");
  }
  return value;
};

const severity = (score) => score === 100 ? "critical" : score >= 75 ? "high" : score >= 50 ? "medium" : "low";
const countsBy = (items, key) => {
  const counts = {};
  for (const item of items) counts[item[key]] = (counts[item[key]] ?? 0) + 1;
  return counts;
};

const scoreGroups = (paths, packets, assignments, collected) => {
  const reviewers = new Set(collected.reviewers.map((entry) => entry.worker_id).filter(hasText));
  // Include all dispatched review workers, even ones that failed.
  for (const entry of Object.values(assignments.reviewers)) {
    if (hasText(entry?.worker_id)) reviewers.add(entry.worker_id);
  }
  const workerCounts = new Map();
  for (const assignment of Object.values(assignments.scorers)) {
    if (hasText(assignment?.worker_id)) workerCounts.set(assignment.worker_id, (workerCounts.get(assignment.worker_id) ?? 0) + 1);
  }
  return packets.map((packet) => {
    const id = packet.finding.id;
    const assignment = assignments.scorers[id];
    const entry = { finding_id: id, status: "failed", score: null, verification_note: "unverified",
      effort: "high", ...workerMetadata(assignment) };
    if (scorerFailures.includes(assignment?.status)) {
      entry.status = assignment.status;
      entry.verification_note = assignment.status === "timeout" ? "timeout" : assignment.note || assignment.status;
      return entry;
    }
    try {
      requireValue(assignment?.status === "completed" && hasText(assignment.worker_id), "Missing completed scorer assignment");
      requireValue(!reviewers.has(assignment.worker_id) && workerCounts.get(assignment.worker_id) === 1,
        "Scorer must be an independent worker for this group");
      const result = validateScorerFile(paths, packet);
      return { ...entry, status: "completed", score: result.score, verification_note: result.verification_note };
    } catch (error) {
      return { ...entry, verification_note: error.message };
    }
  });
};

const finalAudit = (collected, auditPath) => {
  if (!auditPath) return collected.test_changes;
  const revised = validateTestChanges(readJson(auditPath));
  const targets = new Map();
  for (const item of revised) targets.set(item.target, (targets.get(item.target) ?? 0) + 1);
  for (const item of collected.test_changes) {
    const remaining = targets.get(item.target) ?? 0;
    requireValue(remaining > 0, "Final audit omits original test changes");
    targets.set(item.target, remaining - 1);
  }
  return revised;
};

export const assembleReview = (snapshot, { threshold = 50, iteration, feature, auditPath } = {}) => {
  requireValue(Number.isInteger(threshold) && threshold >= 0 && threshold <= 100, "Invalid threshold");
  requireValue(Number.isInteger(iteration) && iteration >= 1, "Invalid iteration");
  const paths = pathsFor(snapshot);
  const manifest = paths.manifest;
  verifySnapshot(snapshot);
  const collected = loadCandidates(paths);
  const grouped = readJson(paths.groups);
  requireValue(grouped.snapshot_sha256 === manifest.snapshot_sha256, "Group snapshot mismatch");
  const packets = makeGroups(collected, grouped.groups);
  const assignments = readAssignments(paths);
  requireValue(collected.reviewer_assignments_sha256 === hash(assignments.reviewers), "Reviewer assignments changed; collect again");
  requireValue(Object.keys(assignments.scorers).every((id) => packets.some((packet) => packet.finding.id === id)), "Scorer assignment has no unique group");
  const coverageScorers = scoreGroups(paths, packets, assignments, collected);
  const findings = [];
  const filteredOut = [];
  for (const [index, packet] of packets.entries()) {
    const scored = coverageScorers[index];
    const finding = { ...packet.finding, score: scored.score, verification_note: scored.verification_note };
    if (scored.score !== null) finding.severity = severity(scored.score);
    if (scored.status !== "completed") filteredOut.push({ ...finding, reason: scored.status === "timeout" ? "timeout" : "unverified" });
    else if (scored.score < threshold) filteredOut.push({ ...finding, reason: "below threshold" });
    else findings.push(finding);
  }
  findings.sort((a, b) => b.score - a.score || (a.file < b.file ? -1 : a.file > b.file ? 1 : 0));
  const testChanges = finalAudit(collected, auditPath);
  const missingAuditFinding = testChanges.some((item) => item.verdict === "unjustified") &&
    !collected.candidates.some((item) => item.category === "hack");
  const agentsFailed = collected.reviewers.filter((entry) => reviewerFailures.includes(entry.status)).map((entry) => entry.role);
  const scorersFailed = coverageScorers.filter((entry) => entry.status !== "completed").map((entry) => entry.finding_id);
  const report = {
    schema_version: 1, branch: manifest.branch, base_ref: manifest.base_ref,
    merge_base: manifest.merge_base, snapshot_head: manifest.head, mode: manifest.review_mode,
    snapshot_sha256: manifest.snapshot_sha256, threshold, iteration, timestamp: new Date().toISOString(),
    diff_stats: manifest.diff_stats,
    summary: {
      raw_findings: collected.candidates.length, after_dedup: packets.length, after_score_filter: findings.length,
      by_severity: countsBy(findings, "severity"), by_category: countsBy(findings, "category"),
      agents_failed: agentsFailed, scorers_failed: scorersFailed,
    },
    coverage: {
      complete: agentsFailed.length === 0 && scorersFailed.length === 0 && !missingAuditFinding &&
        testChanges.every((item) => item.verdict !== "unverified"),
      scoring_order: "dedup-first", reviewers: collected.reviewers, scorers: coverageScorers,
      test_changes: testChanges, test_scope: collected.test_scope,
      ...(missingAuditFinding ? { test_audit_error: "Unjustified test changes need independent scoring" } : {}),
    },
    findings, filtered_out: filteredOut,
  };
  const slug = feature ?? manifest.branch.replaceAll("/", "-");
  requireValue(hasText(slug) && slug !== "." && slug !== ".." && !/[\/\\\x00-\x1f]/.test(slug), "Invalid report slug");
  let outputDir = manifest.checkout;
  for (const segment of ["docs", "code-reviews", slug]) {
    outputDir = join(outputDir, segment);
    if (!existsSync(outputDir)) mkdirSync(outputDir);
    const inside = relative(manifest.checkout, realpathSync(outputDir));
    requireValue(inside !== ".." && !inside.startsWith(".." + sep) && !inside.startsWith(sep), "Report directory escapes checkout");
  }
  const output = join(outputDir, "iter-" + iteration + ".json");
  writeFileSync(output, json(report), { flag: "wx" });
  return { json_path: output, coverage_complete: report.coverage.complete, summary: report.summary };
};

const main = () => {
  const [command, ...args] = process.argv.slice(2);
  const { values } = parseArgs({ args, options: {
    snapshot: { type: "string" }, role: { type: "string" }, id: { type: "string" },
    groups: { type: "string" }, threshold: { type: "string" }, iter: { type: "string" },
    feature: { type: "string" }, "test-audit": { type: "string" }, input: { type: "string" },
  } });
  requireValue(values.snapshot, "--snapshot is required");
  let result;
  if (command === "init") result = initReview(values.snapshot);
  else if (command === "validate-reviewer") {
    const worker = validateReviewerFile(pathsFor(values.snapshot), values.role);
    result = { valid: true, role: worker.agent, findings: worker.findings.length };
  } else if (command === "collect") result = collectReview(values.snapshot);
  else if (command === "groups") {
    requireValue(values.groups, "--groups is required");
    result = prepareGroups(values.snapshot, resolve(values.groups));
  } else if (command === "validate-scorer") {
    const paths = pathsFor(values.snapshot);
    scorerPath(paths, values.id); // Validate ID before constructing a packet path.
    const packet = readJson(join(paths.packets, values.id + ".json"));
    requireValue(packet.snapshot_sha256 === paths.manifest.snapshot_sha256, "Scorer packet snapshot mismatch");
    validateScorerFile(paths, packet);
    result = { valid: true, finding_id: values.id };
  } else if (command === "validate-test-audit") {
    requireValue(values.input, "--input is required");
    verifySnapshot(values.snapshot);
    const audit = validateLateAudit(readJson(resolve(values.input)), pathsFor(values.snapshot).manifest.snapshot_sha256);
    result = { valid: true, complete: audit.complete, findings: audit.findings.length, test_changes: audit.test_changes.length };
  } else if (command === "assemble") result = assembleReview(values.snapshot, {
    threshold: values.threshold === undefined ? 50 : Number(values.threshold), iteration: Number(values.iter),
    feature: values.feature, auditPath: values["test-audit"],
  });
  else throw new Error("Use init | validate-reviewer | collect | groups | validate-scorer | validate-test-audit | assemble");
  console.log(JSON.stringify(result));
};

if (process.argv[1] && existsSync(process.argv[1]) && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(); } catch (error) { console.error(error.message); process.exitCode = 1; }
}
