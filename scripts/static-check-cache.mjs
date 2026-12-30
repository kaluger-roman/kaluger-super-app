// Opt-in local reuse of successful deterministic checks. Hash the checkout
// inputs, installed dependencies, tool/runtime and environment. If any input
// cannot be accounted for, execute the original checks.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, readlinkSync,
  realpathSync, renameSync, writeFileSync,
} from "node:fs";
import { join, relative, resolve, sep } from "node:path";

const hash = (value) => createHash("sha256").update(value).digest("hex");
const cacheable = (check) => /^(?:frontend|backend):(?:tsc|eslint)$/.test(check.name);
const within = (root, path) => {
  const inside = relative(root, path);
  return inside !== ".." && !inside.startsWith(".." + sep) && !inside.startsWith(sep);
};
const checkOutputs = [
  "frontend/build", "frontend/test-results", "frontend/playwright-report", "frontend/playwright/.cache",
  "backend/dist", "backend/backups", "backend/backups-test", "backend/backups-e2e", "backend/.swc",
  "frontend/coverage", "backend/coverage",
];
const ignoredOutput = (path) =>
  checkOutputs.some((prefix) => path === prefix || path.startsWith(prefix + "/")) ||
  /(?:^|\/)node_modules\/\.cache(?:\/|$)/.test(path);

export const staticFingerprint = (root, parts, env = process.env) => {
  root = realpathSync(root);
  if (env.NODE_PATH || /(?:^|\s)(?:--require|--import|--loader|-r)(?:=|\s)/.test(env.NODE_OPTIONS ?? "")) {
    throw new Error("External Node loading configuration cannot be fingerprinted");
  }
  for (const part of parts) {
    for (const tool of ["tsc", "eslint"]) {
      if (!existsSync(join(root, part, "node_modules", ".bin", tool))) {
        throw new Error("Local " + part + " " + tool + " is unavailable");
      }
    }
  }
  const fingerprint = createHash("sha256");
  const seen = new Set();
  const add = (value) => {
    const data = Buffer.isBuffer(value) ? value : Buffer.from(String(value));
    fingerprint.update(String(data.length) + ":");
    fingerprint.update(data);
  };
  const visit = (path) => {
    if (seen.has(path) || ignoredOutput(path)) return;
    seen.add(path);
    const absolute = join(root, path);
    let stat;
    try { stat = lstatSync(absolute); }
    catch (error) {
      if (error.code === "ENOENT" || error.code === "ENOTDIR") {
        add(path); add("missing");
        return;
      }
      throw error;
    }
    // Include symlink identity and all in-checkout targets via their normal
    // paths. External or dangling links disable reuse.
    if (!within(root, realpathSync(absolute))) throw new Error("External input symlink");
    add(path);
    add(stat.mode);
    if (stat.isSymbolicLink()) {
      add(readlinkSync(absolute, { encoding: "buffer" }));
      visit(relative(root, realpathSync(absolute)).split(sep).join("/"));
    } else if (stat.isDirectory()) {
      for (const entry of readdirSync(absolute).sort()) visit(path + "/" + entry);
    } else if (stat.isFile()) {
      add(readFileSync(absolute));
    } else {
      throw new Error("Unsupported static check input");
    }
  };
  add(process.version);
  add(process.execPath);
  add(readFileSync(process.execPath));
  // Only the digest persists. Environment values are never written to logs.
  add(JSON.stringify(Object.entries(env).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)));
  const files = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "-z"], {
    cwd: root, env: { ...env, GIT_OPTIONAL_LOCKS: "0" }, maxBuffer: 32 * 1024 * 1024,
  }).toString("utf8").split("\0").filter(Boolean);
  for (const file of [...new Set(files)].sort()) visit(file);
  // Include ignored sources and configuration inside affected packages
  // (notably generated Prisma types), plus the entire local dependency tree.
  for (const path of [...parts].sort()) visit(path);
  if (existsSync(join(root, "node_modules"))) visit("node_modules");
  for (const path of readdirSync(root).sort().filter((file) => /^\.env(?:\.|$)/.test(file))) visit(path);
  return fingerprint.digest("hex");
};

const readHit = (path, key, name) => {
  try {
    const value = JSON.parse(readFileSync(path, "utf8"));
    return value.key === key && value.name === name && value.ok === true && typeof value.observed_at === "string"
      ? { name, ok: true, ms: 0, cached: true, observed_at: value.observed_at } : null;
  } catch {
    return null;
  }
};

export const reuseStaticChecks = async (checks, {
  root, run, fingerprint = staticFingerprint, onCached = () => undefined, onDisabled = () => undefined,
}) => {
  const eligible = checks.filter(cacheable);
  if (eligible.length === 0) return run(checks);
  const parts = [...new Set(eligible.map((check) => check.cwd))].sort();
  let before;
  try { before = fingerprint(root, parts); }
  catch { onDisabled("Static check inputs could not be fully fingerprinted"); return run(checks); }
  if (!before) return run(checks);
  const cacheDir = resolve(root, ".codex", "workflow", "static-checks");
  const keys = new Map(eligible.map((check) => [check.name, hash(JSON.stringify({ before, check }))]));
  const hits = new Map();
  for (const check of eligible) {
    const key = keys.get(check.name);
    const hit = readHit(join(cacheDir, key + ".json"), key, check.name);
    if (hit) hits.set(check.name, hit);
  }
  const results = await run(checks.filter((check) => !hits.has(check.name)));
  let after;
  try { after = fingerprint(root, parts); } catch { after = null; }
  if (before !== after) {
    // A concurrent edit or generated input change invalidates reused results.
    // Re-run the original checks and don't cache this changing snapshot.
    if (hits.size > 0) {
      onDisabled("Static check inputs changed during reuse; running all checks");
      return run(checks);
    }
    return results;
  }
  try {
    mkdirSync(cacheDir, { recursive: true, mode: 0o700 });
    for (const result of results) {
      const key = keys.get(result.name);
      if (!key || !result.ok) continue;
      const path = join(cacheDir, key + ".json");
      const temporary = path + "." + process.pid + ".tmp";
      writeFileSync(temporary, JSON.stringify({
        key, name: result.name, ok: true, observed_at: new Date().toISOString(),
      }), { mode: 0o600, flag: "wx" });
      renameSync(temporary, path);
    }
  } catch {
    onDisabled("Static check cache could not be written");
  }
  for (const result of hits.values()) onCached(result);
  return [...results, ...hits.values()];
};
