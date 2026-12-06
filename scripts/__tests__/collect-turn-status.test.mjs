import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, readdir, rm, stat, utimes, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const collect = promisify(execFile);
const script = fileURLToPath(new URL("../production/collect-turn-status.py", import.meta.url));
const gauge = "# TYPE turn_total_allocations gauge\n";
const config = [
  "verbose",
  "total-quota=16",
  "max-bps=1048576",
  "bps-capacity=8388608",
  "static-auth-secret=fixture-secret",
].join("\n");

const logLine = (minutesAgo, message) => {
  const timestamp = new Date(Date.now() - minutesAgo * 60_000).toISOString();
  return `${timestamp} ${message}\n`;
};

const rejected = (reason = "Allocation Quota Reached") =>
  `INFO realm <local> user <fixture-user>: incoming packet ALLOCATE processed, error 486: ${reason} (session 123)`;

const setup = async (testContext, metrics) => {
  const directory = await mkdtemp(join(tmpdir(), "turn-status-"));
  const configPath = join(directory, "turnserver.conf");
  const logPath = join(directory, "coturn.log");
  const output = join(directory, "status.json");
  const server = createServer((request, response) => {
    if (request.url !== "/metrics") {
      response.writeHead(404).end();
      return;
    }
    response.end(metrics);
  });
  testContext.after(async () => {
    if (server.listening) await new Promise((resolve) => server.close(resolve));
    await rm(directory, { recursive: true, force: true });
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const { port } = server.address();
  const configure = async (contents) => {
    const configuredAt = new Date(Date.now() - 30 * 60_000);
    await writeFile(configPath, contents);
    await utimes(configPath, configuredAt, configuredAt);
  };
  await configure(config);

  const run = async (startedAt = new Date(Date.now() - 25 * 60_000)) => {
    await collect("python3", [
      script,
      "--metrics-port",
      String(port),
      "--config",
      configPath,
      "--log-file",
      logPath,
      "--coturn-started-at",
      startedAt.toISOString(),
      "--output",
      output,
    ]);
    return JSON.parse(await readFile(output, "utf8"));
  };
  return { directory, output, configPath, logPath, configure, run };
};

test("idle coturn gauge and a full healthy log window produce zeroes", async (t) => {
  const fixture = await setup(t, gauge);
  await writeFile(fixture.logPath, logLine(21, rejected()));

  const status = await fixture.run();

  assert.deepEqual(status, {
    version: 1,
    collectedAt: status.collectedAt,
    activeAllocations: 0,
    totalQuota: 16,
    maxBps: 1_048_576,
    bpsCapacity: 8_388_608,
    rejectedAllocations486: 0,
  });
  assert.ok(Math.abs(Date.now() - Date.parse(status.collectedAt)) < 60_000);
  assert.equal((await stat(fixture.output)).mode & 0o777, 0o640);
  assert.deepEqual((await readdir(fixture.directory)).sort(), [
    "coturn.log",
    "status.json",
    "turnserver.conf",
  ]);
});

test("a fresh 486 from either quota is confirmed after startup or rotation", async (t) => {
  const fixture = await setup(
    t,
    [
      gauge.trim(),
      'turn_total_allocations{type="UDP",protocol="udp",family="ipv4"} 2',
      'turn_total_allocations{type="TLS",protocol="tcp",family="ipv6"} 3',
      "turn_total_allocations_other 37",
    ].join("\n")
  );
  await writeFile(
    fixture.logPath,
    [
      logLine(2, rejected()).replace("Z ", "123456Z "),
      logLine(1, rejected("Allocation Bandwidth Quota Reached")).replace("Z ", "+0000 "),
      logLine(1, "INFO status 486 for a different operation"),
    ].join("")
  );

  const status = await fixture.run(new Date(Date.now() - 3 * 60_000));

  assert.equal(status.activeAllocations, 5);
  assert.equal(status.rejectedAllocations486, 2);
  assert.doesNotMatch(JSON.stringify(status), /fixture-secret|fixture-user|session 123/);
});

test("log lines before verbose startup cannot confirm a quiet window", async (t) => {
  const fixture = await setup(t, gauge);
  const startedAt = new Date(Date.now() - 5 * 60_000);
  await writeFile(fixture.logPath, logLine(21, "INFO old run") + logLine(5, "INFO started"));

  assert.equal((await fixture.run(startedAt)).rejectedAllocations486, null);
});

test("pending configuration changes do not replace the running limits or confirm a quiet window", async (t) => {
  const fixture = await setup(t, gauge);
  await writeFile(fixture.configPath, config);
  await writeFile(fixture.logPath, logLine(21, "INFO old run"));

  const status = await fixture.run();
  assert.equal(status.totalQuota, null);
  assert.equal(status.rejectedAllocations486, null);

  await writeFile(fixture.logPath, logLine(1, rejected()));
  assert.equal((await fixture.run()).rejectedAllocations486, 1);
});

test("coturn's extended Verbose mode can confirm a quiet window", async (t) => {
  const fixture = await setup(t, gauge);
  await fixture.configure(config.replace("verbose", "Verbose\nverbose=false"));
  await writeFile(fixture.logPath, logLine(21, "INFO old entry"));

  assert.equal((await fixture.run()).rejectedAllocations486, 0);
});

test("missing and partial logs and an unavailable gauge publish unknowns", async (t) => {
  const fixture = await setup(t, "# TYPE other_metric gauge\n");
  assert.equal((await fixture.run()).activeAllocations, null);
  assert.equal((await fixture.run()).rejectedAllocations486, null);

  await writeFile(fixture.logPath, logLine(1, "INFO log after rotation"));
  assert.equal((await fixture.run()).rejectedAllocations486, null);

  await writeFile(fixture.logPath, logLine(21, rejected()));
  const staleSnapshot = new Date(Date.now() - 181_000);
  await utimes(fixture.logPath, staleSnapshot, staleSnapshot);
  assert.equal((await fixture.run()).rejectedAllocations486, null);

  await writeFile(fixture.logPath, logLine(21, "INFO startup") + logLine(1, "INFO check"));
  await fixture.configure(config.replace("verbose", "verbose=false"));
  assert.equal((await fixture.run()).rejectedAllocations486, null);
});

test("the bounded log tail keeps a complete first line at the byte boundary", async (t) => {
  const fixture = await setup(t, gauge);
  const denial = logLine(1, rejected());
  const padding = "x".repeat(2 * 1024 * 1024 - Buffer.byteLength(denial) - 1) + "\n";
  await writeFile(fixture.logPath, logLine(21, "INFO older entry") + denial + padding);

  assert.equal((await fixture.run()).rejectedAllocations486, 1);
});

test("a readable coturn configuration supplies zero defaults for omitted limits", async (t) => {
  const fixture = await setup(t, gauge);
  await fixture.configure("verbose\nmax-bps=invalid\n");

  const status = await fixture.run();
  assert.equal(status.totalQuota, 0);
  assert.equal(status.maxBps, null);
  assert.equal(status.bpsCapacity, 0);

  await rm(fixture.configPath);
  assert.equal((await fixture.run()).totalQuota, null);
});

test("coturn limits support spaces, tabs and quoted values", async (t) => {
  const fixture = await setup(t, gauge);
  await fixture.configure(
    'verbose\n  total-quota 16\nmax-bps = "1048576"\nbps-capacity\t8388608\n'
  );
  const status = await fixture.run();

  assert.equal(status.totalQuota, 16);
  assert.equal(status.maxBps, 1_048_576);
  assert.equal(status.bpsCapacity, 8_388_608);
});
