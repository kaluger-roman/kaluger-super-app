import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  acquireGlobalTestLock,
  GLOBAL_TEST_LOCK,
  GLOBAL_TEST_LOCK_TIMEOUT_MS,
} from "../../../__tests__/helpers";
import { prisma } from "../../../lib/prisma";
import { findActiveAlert, runAlertChecks } from "../../adminAlerts";
import { ALERT_DEFINITIONS } from "../../alertRegistry";
import { TURN_CAPACITY_ALERT } from "../definitions";

const NOW = new Date("2026-12-06T12:00:00.000Z");
const TYPE = TURN_CAPACITY_ALERT.type;

describe("turn_capacity alert", () => {
  const originalPath = process.env.TURN_STATUS_FILE;
  let releaseLock: () => Promise<void>;
  let directory: string;
  let path: string;

  const check = () => TURN_CAPACITY_ALERT.check!({ now: NOW, activeAlert: null });
  const writeStatus = (overrides: Record<string, unknown> = {}) =>
    writeFile(
      path,
      JSON.stringify({
        version: 1,
        collectedAt: NOW.toISOString(),
        activeAllocations: 0,
        totalQuota: 16,
        maxBps: 1_048_576,
        bpsCapacity: 8_388_608,
        rejectedAllocations486: 0,
        ...overrides,
      })
    );

  beforeAll(async () => {
    releaseLock = await acquireGlobalTestLock(GLOBAL_TEST_LOCK.ADMIN_ALERTS);
  }, GLOBAL_TEST_LOCK_TIMEOUT_MS);

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "turn-capacity-alert-"));
    path = join(directory, "status.json");
    process.env.TURN_STATUS_FILE = path;
  });

  afterEach(async () => {
    if (originalPath === undefined) delete process.env.TURN_STATUS_FILE;
    else process.env.TURN_STATUS_FILE = originalPath;
    await rm(directory, { recursive: true, force: true });
    await prisma.adminAlert.deleteMany({ where: { type: TYPE } });
  });

  afterAll(async () => {
    await releaseLock();
  });

  it("should be registered and remain inactive at zero or exactly 70% usage", async () => {
    expect(ALERT_DEFINITIONS).toContain(TURN_CAPACITY_ALERT);
    await writeStatus();
    expect(await check()).toEqual({ active: false });
    await writeStatus({ activeAllocations: 63, totalQuota: 90, bpsCapacity: 94_371_840 });
    expect(await check()).toEqual({ active: false });
  });

  it.each([
    ["bandwidth reservations", { activeAllocations: 6 }, "резерву полосы (6 из 8)"],
    [
      "bandwidth reservations above the rounded boundary",
      { activeAllocations: 64, totalQuota: 0, bpsCapacity: 94_371_840 },
      "резерву полосы (64 из 90)",
    ],
    ["total quota", { activeAllocations: 64, totalQuota: 90, bpsCapacity: 0 }, "общей квоты"],
    ["confirmed rejections", { activeAllocations: null, rejectedAllocations486: 2 }, "код 486"],
  ] as const)("should warn on %s", async (_, overrides, reason) => {
    await writeStatus(overrides);
    expect(await check()).toEqual({ active: true, description: expect.stringContaining(reason) });
  });

  it("should keep an open alert until fresh, complete status confirms recovery", async () => {
    await writeStatus({ rejectedAllocations486: 1 });
    await runAlertChecks([TURN_CAPACITY_ALERT], NOW);
    const alert = await findActiveAlert(TYPE);
    expect(alert).toMatchObject({ activeType: TYPE, severity: "warning" });

    await writeStatus({ collectedAt: new Date(NOW.getTime() - 181_000).toISOString() });
    expect(await check()).toBeNull();
    await rm(path);
    expect(await check()).toBeNull();
    await writeStatus({ rejectedAllocations486: null });
    await runAlertChecks([TURN_CAPACITY_ALERT], NOW);
    expect(await findActiveAlert(TYPE)).toMatchObject({ id: alert?.id, resolvedAt: null });

    await writeStatus();
    await runAlertChecks([TURN_CAPACITY_ALERT], NOW);
    expect(await findActiveAlert(TYPE)).toBeNull();
  });

  it("should return unknown for invalid, oversized, and future snapshots", async () => {
    await writeFile(path, "broken JSON");
    expect(await check()).toBeNull();
    await writeStatus({ padding: "x".repeat(4_096) });
    expect(await check()).toBeNull();
    await writeStatus({ collectedAt: new Date(NOW.getTime() + 6_000).toISOString() });
    expect(await check()).toBeNull();
  });
});
