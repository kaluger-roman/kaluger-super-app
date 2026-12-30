import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { test } from "node:test";
import {
  chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

import { staticFingerprint, reuseStaticChecks } from "../static-check-cache.mjs";
import { parseArgs } from "../check.mjs";

const scripts = dirname(dirname(fileURLToPath(import.meta.url)));
const temp = (t) => {
  const root = mkdtempSync(join(tmpdir(), "workflow-efficiency-"));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  return root;
};
const put = (root, path, data) => {
  const file = join(root, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, data);
  return file;
};

test("iteration check flags preserve normal/full tests and permit reuse only for static-only", () => {
  assert.deepEqual(parseArgs(["--static-only", "--reuse-static"]), {
    full: false, all: false, base: "origin/main", backendTests: null, staticOnly: true, reuseStatic: true,
  });
  assert.throws(() => parseArgs(["--full", "--static-only"]), /complete checks/);
  assert.throws(() => parseArgs(["--full", "--reuse-static"]), /static-only/);
});

test("static fingerprint detects content, installed dependency and environment changes", (t) => {
  const root = temp(t);
  execFileSync("git", ["init", "-q"], { cwd: root });
  put(root, ".gitignore", "node_modules\n");
  put(root, "frontend/src/a.ts", "const a = 1;\n");
  put(root, "frontend/node_modules/.bin/tsc", "tsc fixture");
  put(root, "frontend/node_modules/.bin/eslint", "eslint fixture");
  put(root, "frontend/node_modules/package/types.d.ts", "type A = 1;");
  const env = { PATH: process.env.PATH, CI: "1" };
  const before = staticFingerprint(root, ["frontend"], env);
  assert.equal(staticFingerprint(root, ["frontend"], env), before);
  put(root, "frontend/node_modules/.cache/eslint/cache", "check output");
  assert.equal(staticFingerprint(root, ["frontend"], env), before);
  put(root, "frontend/node_modules/package/types.d.ts", "type A = 2;");
  const updated = staticFingerprint(root, ["frontend"], env);
  assert.notEqual(updated, before);
  assert.notEqual(staticFingerprint(root, ["frontend"], { ...env, CI: "0" }), updated);
  put(root, "frontend/tsconfig.json", "{}");
  assert.notEqual(staticFingerprint(root, ["frontend"], env), updated);
});

test("only successful deterministic results are reused and concurrent changes rerun hits", async (t) => {
  const root = temp(t);
  const checks = [
    { name: "frontend:tsc", cwd: "frontend", cmd: "test", args: [] },
    { name: "frontend:eslint", cwd: "frontend", cmd: "test", args: [] },
    { name: "frontend:prettier", cwd: "frontend", cmd: "test", args: [] },
    { name: "frontend:tests (related)", cwd: "frontend", cmd: "test", args: [] },
  ];
  let fingerprint = "first";
  let failEslint = true;
  const executed = [];
  const run = async (requested) => {
    executed.push(requested.map((check) => check.name));
    return requested.map((check) => ({
      name: check.name, ok: !(failEslint && check.name === "frontend:eslint"), ms: 1,
    }));
  };
  const options = { root, run, fingerprint: () => fingerprint };
  await reuseStaticChecks(checks, options);
  assert.equal(executed[0].length, 4);
  failEslint = false;
  const second = await reuseStaticChecks(checks, options);
  assert.deepEqual(executed[1], ["frontend:eslint", "frontend:prettier", "frontend:tests (related)"]);
  assert.equal(second.find((item) => item.name === "frontend:tsc").cached, true);
  await reuseStaticChecks(checks, options);
  assert.deepEqual(executed[2], ["frontend:prettier", "frontend:tests (related)"]);

  let calls = 0;
  await reuseStaticChecks(checks, {
    ...options, fingerprint: () => calls++ === 0 ? fingerprint : "changed",
  });
  assert.deepEqual(executed[3], ["frontend:prettier", "frontend:tests (related)"]);
  assert.equal(executed[4].length, 4);
  fingerprint = "new-snapshot";
  await reuseStaticChecks(checks, options);
  assert.equal(executed.at(-1).length, 4);
});

test("browser preflight observes capability/device categories without capture or device identifiers", async () => {
  const source = execFileSync(process.execPath, [join(scripts, "qa-browser-preflight.mjs"), "--expression"], { encoding: "utf8" });
  let captures = 0;
  const mediaDevices = {
    getUserMedia: () => { captures += 1; },
    getDisplayMedia: () => { captures += 1; },
    enumerateDevices: async () => [
      { kind: "videoinput", label: "PRIVATE LABEL", deviceId: "PRIVATE ID" },
      { kind: "audioinput" },
    ],
  };
  const context = {
    navigator: { mediaDevices, maxTouchPoints: 0 },
    window: { isSecureContext: true, innerWidth: 375, innerHeight: 812 },
    document: { visibilityState: "visible", pictureInPictureEnabled: false },
    HTMLVideoElement: class {},
    setTimeout, clearTimeout,
  };
  const result = JSON.parse(JSON.stringify(await vm.runInNewContext(source, context)));
  assert.equal(result.secure_context, true);
  assert.deepEqual(result.media.devices_listed, { videoinput: 1, audioinput: 1, audiooutput: 0 });
  assert.equal(result.media.user_media_api, true);
  assert.equal(result.media.video_pip_enabled, false);
  assert.equal(captures, 0);
  assert.doesNotMatch(JSON.stringify(result), /PRIVATE/);
  mediaDevices.enumerateDevices = async () => { throw new Error("Permission denied"); };
  const denied = await vm.runInNewContext(source, context);
  assert.equal(denied.media.enumeration, "failed");
  assert.equal(denied.media.devices_listed, null);
});

test("QA prepare builds the checkout stack and seeds only on explicit request", (t) => {
  const root = temp(t);
  mkdirSync(join(root, "scripts"));
  for (const name of ["qa-stack.sh", "stack-context.mjs"]) copyFileSync(join(scripts, name), join(root, "scripts", name));
  put(root, "docker-compose.qa.yml", "services: {}\n");
  execFileSync("git", ["init", "-q"], { cwd: root });
  const calls = join(root, "docker-calls");
  const docker = put(root, "bin/docker", '#!/bin/sh\nprintf "%s\\n" "$*" >> "$QA_TEST_CALLS"\n' +
    'case "$*" in *" port web 80"*) echo "127.0.0.1:45678";; *"exec -T backend"*) echo \'{"students":3,"lessons":5}\';; esac\n');
  const curl = put(root, "bin/curl", "#!/bin/sh\nexit 0\n");
  chmodSync(docker, 0o755);
  chmodSync(curl, 0o755);
  const env = { ...process.env, PATH: join(root, "bin") + ":" + process.env.PATH, QA_TEST_CALLS: calls };
  const run = (...args) => spawnSync("bash", [join(root, "scripts", "qa-stack.sh"), "prepare", ...args],
    { cwd: root, env, encoding: "utf8" });
  const first = run();
  assert.equal(first.status, 0, first.stderr);
  assert.equal(JSON.parse(first.stdout).url, "http://localhost:45678");
  assert.doesNotMatch(readFileSync(calls, "utf8"), /db:seed/);
  const seeded = run("--seed");
  assert.equal(seeded.status, 0, seeded.stderr);
  assert.deepEqual(JSON.parse(seeded.stdout).seed, { students: 3, lessons: 5 });
  assert.equal((readFileSync(calls, "utf8").match(/db:seed/g) ?? []).length, 1);
  assert.equal(run("--typo").status, 2);
});
