#!/usr/bin/env node
// Freeze and index the net task diff without modifying the checkout or Git index.
// The manifest is machine-readable. Reviewers use the compact file list and exact
// per-file patch slices; the full manifest and binary patch are still available.
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  appendFileSync, closeSync, existsSync, lstatSync, mkdtempSync, openSync,
  readFileSync, readlinkSync, readSync, realpathSync, rmSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const gitOptions = (cwd) => ({
  cwd,
  env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" },
  maxBuffer: 128 * 1024 * 1024,
});
const git = (cwd, ...args) =>
  execFileSync("git", ["--literal-pathspecs", ...args], gitOptions(cwd));
const gitText = (cwd, ...args) => git(cwd, ...args).toString("utf8").trimEnd();
const gitPaths = (cwd, ...args) => git(cwd, ...args).toString("utf8").split("\0").filter(Boolean);
const gitWithIndex = (cwd, indexPath, ...args) => {
  const options = gitOptions(cwd);
  options.env.GIT_INDEX_FILE = indexPath;
  return execFileSync("git", ["-c", "core.fsmonitor=false", "-c", "core.ignoreStat=false", "--literal-pathspecs", ...args], options);
};
const digest = (content) => createHash("sha256").update(content).digest("hex");
const json = (value) => JSON.stringify(value, null, 2) + "\n";

const reportDirectories = [
  "docs/code-reviews/", "docs/manual-qa-reports/", "docs/qa-roam-reports/",
  "docs/bug-reports/", "docs/improvement-reports/", "docs/e2e-coverage/",
];
const generatedReport = (path) =>
  reportDirectories.some((prefix) => path.startsWith(prefix)) ||
  /^docs\/bug-fixes\/[^/]+\/screenshots\//.test(path);

// Ignored files already stay out. Exclude recognizable private untracked
// material as well; tracked changes remain visible to the security reviewer.
const privateUntracked = (path) => {
  const name = path.split("/").at(-1);
  return (/^\.env(?:\..*)?$/i.test(name) && !/\.(?:example|sample|template)$/i.test(name)) ||
    /^(?:id_(?:rsa|dsa|ecdsa|ed25519)|credentials\.json|auth\.json)$/i.test(name) ||
    /\.(?:pem|p12|pfx|key|kdbx)$/i.test(name);
};

const safePath = (path) => {
  if (!path || path.startsWith("/") || path.includes("\0") ||
      path.split("/").some((part) => part === ".." || part === "." || part === "")) {
    throw new Error("Expected a repository-relative path: " + JSON.stringify(path));
  }
  return path;
};

const classify = (path) => {
  if (path.startsWith("specs/")) return "spec";
  if (/(?:^|\/)(?:__tests__|e2e)(?:\/|$)|\.(?:test|spec)\.[^/]+$/.test(path)) return "test";
  if (path.startsWith("docs/") || /\.md$/.test(path)) return "docs";
  return "source";
};

const trackedChanges = (cwd, ref, indexPath) => {
  // A new temporary base index has no assume-unchanged/skip-worktree flags
  // or cached stat entries from the user's index.
  gitWithIndex(cwd, indexPath, "read-tree", ref);
  const fields = gitWithIndex(cwd, indexPath, "diff", "--name-status", "--no-renames", "-z", ref, "--")
    .toString("utf8").split("\0").filter(Boolean);
  if (fields.length % 2 !== 0) throw new Error("Unexpected Git name-status format");
  const entries = [];
  for (let i = 0; i < fields.length; i += 2) {
    entries.push({ status: fields[i], path: safePath(fields[i + 1]), tracked: true, from_base: true });
  }
  return entries;
};

const inventory = (cwd, mergeBase, excludedUntracked, includedUntracked, indexPath) => {
  if (gitPaths(cwd, "ls-files", "--unmerged", "-z").length > 0) throw new Error("Unmerged Git entries; resolve before review");
  const basePaths = new Set(gitPaths(cwd, "ls-tree", "-r", "--name-only", "-z", mergeBase));
  const tracked = new Set(gitPaths(cwd, "ls-files", "--cached", "-z"));
  const entries = trackedChanges(cwd, mergeBase, indexPath);
  const newPaths = new Set([...tracked, ...gitPaths(cwd, "ls-files", "--others", "--exclude-standard", "-z")]);
  for (const rawPath of newPaths) {
    const path = safePath(rawPath);
    if (basePaths.has(path)) continue;
    entries.push({ status: "A", path, tracked: tracked.has(path), from_base: false });
  }
  const included = [];
  const excluded = [];
  for (const entry of entries) {
    let reason;
    if (generatedReport(entry.path)) reason = "generated-report";
    else if (!entry.tracked && excludedUntracked.has(entry.path)) reason = "explicit-untracked";
    else if (!entry.tracked && privateUntracked(entry.path) && !includedUntracked.has(entry.path)) reason = "private-untracked";
    if (reason) {
      excluded.push({ path: entry.path, reason, tracked: entry.tracked });
    } else {
      const identity = readIdentity(cwd, entry.path);
      if (!entry.from_base && (identity.kind === "missing" || identity.kind === "directory")) continue;
      included.push({ ...entry, identity });
    }
  }
  return {
    files: included.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0),
    excluded,
  };
};

const readIdentity = (cwd, path) => {
  const absolute = join(cwd, path);
  let info;
  try {
    info = lstatSync(absolute);
  } catch (error) {
    if (error.code === "ENOENT" || error.code === "ENOTDIR") return { kind: "missing", sha256: null };
    throw error;
  }
  // Do not traverse symlinked parent directories or unrelated worktrees.
  const parent = relative(cwd, realpathSync(dirname(absolute)));
  if (parent === ".." || parent.startsWith(".." + sep) || parent.startsWith(sep)) {
    throw new Error("Path escapes checkout: " + path);
  }
  if (info.isSymbolicLink()) return { kind: "symlink", sha256: digest(readlinkSync(absolute, { encoding: "buffer" })) };
  if (info.isFile()) return { kind: "file", mode: info.mode & 0o777, sha256: digest(readFileSync(absolute)) };
  // A tracked file can be replaced by a working-tree directory whose new
  // children are separate inventory paths.
  if (info.isDirectory() && !existsSync(join(absolute, ".git"))) return { kind: "directory", sha256: null };
  throw new Error("Unsupported changed path (e.g. submodule): " + path);
};

const diffFlags = [
  "--no-ext-diff", "--no-textconv", "--no-color", "--no-renames", "--binary",
  "--full-index", "--src-prefix=a/", "--dst-prefix=b/",
];
const noIndexDiff = (cwd, before, after) => {
  const result = spawnSync("git", ["--literal-pathspecs", "diff", "--no-index", ...diffFlags, "--", before, after], gitOptions(cwd));
  if (result.error) throw result.error;
  if (![0, 1].includes(result.status)) throw new Error("git diff --no-index failed for " + after);
  return result.stdout;
};

const readPatch = (cwd, mergeBase, entry, indexPath) =>
  entry.from_base
    ? gitWithIndex(cwd, indexPath, "diff", ...diffFlags, mergeBase, "--", entry.path)
    : noIndexDiff(cwd, "/dev/null", entry.path);

export const indexPatch = (patch) => {
  const hunks = [];
  let insertions = 0;
  let deletions = 0;
  let binary = false;
  let current = null;
  let offset = 0;
  while (offset < patch.length) {
    const newline = patch.indexOf(10, offset);
    const end = newline < 0 ? patch.length : newline + 1;
    const line = patch.subarray(offset, end).toString("utf8").trimEnd();
    const match = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line);
    if (match || line.startsWith("diff --git ")) {
      if (current) current.end = offset;
      current = null;
    }
    if (match) {
      current = {
        old_start: Number(match[1]), old_count: Number(match[2] ?? 1),
        new_start: Number(match[3]), new_count: Number(match[4] ?? 1),
        start: offset, end: patch.length,
      };
      hunks.push(current);
    } else if (line === "GIT binary patch" || line.startsWith("Binary files ")) {
      binary = true;
    } else if (current) {
      if (patch[offset] === 43) insertions += 1;
      if (patch[offset] === 45) deletions += 1;
    }
    offset = end;
  }
  return { hunks, insertions, deletions, binary };
};

const revision = (cwd, baseRef) => {
  const base = gitText(cwd, "rev-parse", "--verify", "--end-of-options", baseRef + "^{commit}");
  const head = gitText(cwd, "rev-parse", "--verify", "HEAD");
  const mergeBase = gitText(cwd, "merge-base", base, head);
  const branch = gitText(cwd, "rev-parse", "--abbrev-ref", "HEAD");
  return { base, head, merge_base: mergeBase, branch };
};

const scopeState = (cwd, baseRef, excludedUntracked, includedUntracked, indexPath) => {
  const rev = revision(cwd, baseRef);
  const { files, excluded } = inventory(cwd, rev.merge_base, excludedUntracked, includedUntracked, indexPath);
  return { ...rev, excluded, files };
};

const scopeFingerprint = ({ base, head, merge_base, branch, files }) => digest(json({
  base, head, merge_base, branch,
  files: files.map(({ path, status, tracked, from_base, identity }) => ({ path, status, tracked, from_base, identity })),
}));

const headerFor = (manifest, path) => ({
  snapshot: path,
  patch: join(dirname(path), "diff.patch"),
  checkout: manifest.checkout,
  branch: manifest.branch,
  base_ref: manifest.base_ref,
  merge_base: manifest.merge_base,
  head: manifest.head,
  snapshot_sha256: manifest.snapshot_sha256,
  review_mode: manifest.review_mode,
  diff_stats: manifest.diff_stats,
  excluded_counts: manifest.excluded.reduce((counts, { reason }) => {
    counts[reason] = (counts[reason] ?? 0) + 1;
    return counts;
  }, {}),
});

export const prepareSnapshot = ({
  worktree = process.cwd(), baseRef = "origin/main", excludeUntracked = [], includeUntracked = [], tempRoot = tmpdir(),
} = {}) => {
  const cwd = realpathSync(gitText(worktree, "rev-parse", "--show-toplevel"));
  const exclusions = new Set(excludeUntracked.map(safePath));
  const inclusions = new Set(includeUntracked.map(safePath));
  const dir = mkdtempSync(join(tempRoot, "super-app-review-"));
  const patchPath = join(dir, "diff.patch");
  const manifestPath = join(dir, "manifest.json");
  try {
    const beforeIndex = join(dir, "base.index");
    const before = scopeState(cwd, baseRef, exclusions, inclusions, beforeIndex);
    const scopeHash = scopeFingerprint(before);
    writeFileSync(patchPath, "", { mode: 0o600, flag: "wx" });
    const fullHash = createHash("sha256");
    const files = [];
    let offset = 0;
    let insertions = 0;
    let deletions = 0;
    for (const entry of before.files) {
      const patch = readPatch(cwd, before.merge_base, entry, beforeIndex);
      if (!patch.length) continue;
      const index = indexPatch(patch);
      if (json(entry.identity) !== json(readIdentity(cwd, entry.path))) {
        throw new Error("Changed while preparing review: " + entry.path);
      }
      appendFileSync(patchPath, patch);
      fullHash.update(patch);
      files.push({
        ...entry, kind: classify(entry.path), start: offset, end: offset + patch.length,
        patch_sha256: digest(patch), ...index,
      });
      offset += patch.length;
      insertions += index.insertions;
      deletions += index.deletions;
    }
    const after = scopeState(cwd, baseRef, exclusions, inclusions, join(dir, "verify.index"));
    if (scopeHash !== scopeFingerprint(after)) throw new Error("Checkout changed while preparing review; retry");
    // Scope includes paths that disappeared from the staged/unstaged net
    // patch. Keep the whole fingerprint for the verification step.
    const working = inventory(cwd, before.head, exclusions, inclusions, join(dir, "head.index")).files.length > 0;
    const committed = gitPaths(cwd, "diff", "--name-only", "--no-renames", "-z", before.merge_base, before.head, "--")
      .some((path) => !generatedReport(path));
    const manifest = {
      version: 1, checkout: cwd, base_ref: baseRef, base: before.base,
      head: before.head, merge_base: before.merge_base, branch: before.branch,
      review_mode: working ? committed ? "mixed" : "working-tree" : "committed",
      scope_sha256: scopeHash, snapshot_sha256: fullHash.digest("hex"),
      diff_stats: { files_changed: files.length, insertions, deletions },
      excluded_untracked: [...exclusions], included_untracked: [...inclusions], excluded: before.excluded, files,
    };
    writeFileSync(manifestPath, json(manifest), { mode: 0o600, flag: "wx" });
    for (const name of ["base.index", "verify.index", "head.index"]) rmSync(join(dir, name), { force: true });
    return headerFor(manifest, manifestPath);
  } catch (error) {
    rmSync(dir, { recursive: true, force: true });
    throw error;
  }
};

export const loadSnapshot = (snapshot) => {
  const path = resolve(snapshot);
  const manifest = JSON.parse(readFileSync(path, "utf8"));
  if (manifest.version !== 1 || !Array.isArray(manifest.files) ||
      !Array.isArray(manifest.excluded_untracked) || !Array.isArray(manifest.excluded)) {
    throw new Error("Invalid review snapshot");
  }
  return { path, manifest, patchPath: join(dirname(path), "diff.patch") };
};

export const verifySnapshot = (snapshot) => {
  const { path, manifest, patchPath } = loadSnapshot(snapshot);
  const temporary = mkdtempSync(join(tmpdir(), "super-app-review-verify-"));
  try {
    const now = scopeState(manifest.checkout, manifest.base_ref, new Set(manifest.excluded_untracked),
      new Set(manifest.included_untracked ?? []), join(temporary, "base.index"));
    if (scopeFingerprint(now) !== manifest.scope_sha256) {
      throw new Error("Review snapshot is stale: relevant paths, contents or Git revision changed");
    }
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
  if (!existsSync(patchPath) || digest(readFileSync(patchPath)) !== manifest.snapshot_sha256) {
    throw new Error("Review patch was changed or removed");
  }
  return { ...headerFor(manifest, path), status: "current" };
};

export const listSnapshotFiles = (snapshot) => loadSnapshot(snapshot).manifest.files.map((file) => ({
  path: file.path, status: file.status, kind: file.kind, tracked: file.tracked,
  insertions: file.insertions, deletions: file.deletions, binary: file.binary, hunks: file.hunks.length,
}));

export const listSnapshotHunks = (snapshot, path) => {
  const file = loadSnapshot(snapshot).manifest.files.find((entry) => entry.path === safePath(path));
  if (!file) throw new Error("Path is not included in snapshot: " + path);
  return file.hunks.map(({ old_start, old_count, new_start, new_count }, index) => ({
    hunk: index + 1, old_start, old_count, new_start, new_count,
  }));
};

export const readSnapshotFile = (snapshot, path, { hunk, binary = false } = {}) => {
  const loaded = loadSnapshot(snapshot);
  const file = loaded.manifest.files.find((entry) => entry.path === safePath(path));
  if (!file) throw new Error("Path is not included in snapshot: " + path);
  if (file.binary && !binary) {
    return Buffer.from(json({ path, binary: true, status: file.status, base: loaded.manifest.merge_base,
      current_sha256: file.identity.sha256, message: "Inspect actual base/current binary contents; use --binary for the raw patch." }));
  }
  const buffer = Buffer.alloc(file.end - file.start);
  const fd = openSync(loaded.patchPath, "r");
  try {
    if (readSync(fd, buffer, 0, buffer.length, file.start) !== buffer.length || digest(buffer) !== file.patch_sha256) {
      throw new Error("Review patch slice is missing or changed");
    }
  } finally {
    closeSync(fd);
  }
  if (hunk === undefined) return buffer;
  const range = file.hunks[hunk - 1];
  if (!Number.isInteger(hunk) || !range) throw new Error("Hunk must be between 1 and " + file.hunks.length);
  return buffer.subarray(range.start, range.end);
};

const main = () => {
  const [command, ...args] = process.argv.slice(2);
  const { values } = parseArgs({ args, options: {
    worktree: { type: "string" }, "base-ref": { type: "string" },
    "exclude-untracked": { type: "string", multiple: true }, "include-untracked": { type: "string", multiple: true },
    snapshot: { type: "string" }, path: { type: "string" }, hunk: { type: "string" },
    binary: { type: "boolean" },
  } });
  if (command === "prepare") {
    console.log(JSON.stringify(prepareSnapshot({ worktree: values.worktree, baseRef: values["base-ref"],
      excludeUntracked: values["exclude-untracked"], includeUntracked: values["include-untracked"] })));
    return;
  }
  if (!values.snapshot) throw new Error("--snapshot is required");
  if (command === "files") {
    for (const entry of listSnapshotFiles(values.snapshot)) console.log(JSON.stringify(entry));
  } else if (command === "hunks") {
    if (!values.path) throw new Error("--path is required");
    console.log(JSON.stringify(listSnapshotHunks(values.snapshot, values.path)));
  } else if (command === "file") {
    if (!values.path) throw new Error("--path is required");
    process.stdout.write(readSnapshotFile(values.snapshot, values.path, { hunk: values.hunk === undefined ? undefined : Number(values.hunk), binary: values.binary }));
  } else if (command === "verify") {
    console.log(JSON.stringify(verifySnapshot(values.snapshot)));
  } else {
    throw new Error("Use prepare | files | hunks | file | verify");
  }
};

if (process.argv[1] && existsSync(process.argv[1]) && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(); } catch (error) { console.error(error.message); process.exitCode = 1; }
}
