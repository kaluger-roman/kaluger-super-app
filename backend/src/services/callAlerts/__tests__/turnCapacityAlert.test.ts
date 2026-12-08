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
import { TURN_CAPACITY_ALERT, TURN_LINK_LOAD_ALERT } from "../definitions";

const NOW = new Date("2026-12-06T12:00:00.000Z");
const TYPE = TURN_CAPACITY_ALERT.type;
const LINK_LOAD = TURN_LINK_LOAD_ALERT.type;
const CALL_ALERTS = [TURN_CAPACITY_ALERT, TURN_LINK_LOAD_ALERT];
const NORMAL_LINK_TRAFFIC = {
  rxBps: 1_100_000,
  txBps: 1_200_000,
  rxCapacityBps: 5_000_000,
  txCapacityBps: 7_000_000,
  windowSeconds: 180,
};

describe("TURN alert checks", () => {
  const originalPath = process.env.TURN_STATUS_FILE;
  let releaseLock: () => Promise<void>;
  let directory: string;
  let path: string;

  const check = () => TURN_CAPACITY_ALERT.check!({ now: NOW, activeAlert: null });
  const checkLink = () => TURN_LINK_LOAD_ALERT.check!({ now: NOW, activeAlert: null });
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
    await prisma.adminAlert.deleteMany({ where: { type: { in: [TYPE, LINK_LOAD] } } });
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
    ["total quota", { activeAllocations: 64, totalQuota: 90, bpsCapacity: 0 }, "общей квоты"],
    ["confirmed rejections", { activeAllocations: null, rejectedAllocations486: 2 }, "код 486"],
  ] as const)("should warn on %s", async (_, overrides, reason) => {
    await writeStatus(overrides);
    expect(await check()).toEqual({ active: true, description: expect.stringContaining(reason) });
  });

  it("should keep an ordinary call quiet at nine allocations and normal link traffic", async () => {
    await writeStatus({ activeAllocations: 9, linkTraffic: NORMAL_LINK_TRAFFIC });
    await runAlertChecks(CALL_ALERTS, NOW);
    expect(await findActiveAlert(TYPE)).toBeNull();
    expect(await findActiveAlert(LINK_LOAD)).toBeNull();
  });

  it("should open and resolve a link warning independently of TURN quota data", async () => {
    expect(ALERT_DEFINITIONS).toContain(TURN_LINK_LOAD_ALERT);
    await writeStatus({
      activeAllocations: null,
      totalQuota: null,
      rejectedAllocations486: null,
      linkTraffic: { ...NORMAL_LINK_TRAFFIC, rxBps: 4_000_000, txBps: 5_300_000 },
    });
    await runAlertChecks(CALL_ALERTS, NOW);
    const alert = await findActiveAlert(LINK_LOAD);
    expect(alert).toMatchObject({
      activeType: LINK_LOAD,
      description: expect.stringContaining("Входящий трафик: 4 из 5 Мбит/с."),
    });
    expect(alert?.description).toContain("Исходящий трафик: 5,3 из 7 Мбит/с.");
    expect(await findActiveAlert(TYPE)).toBeNull();

    await writeStatus({ linkTraffic: { ...NORMAL_LINK_TRAFFIC, windowSeconds: 60 } });
    await runAlertChecks(CALL_ALERTS, NOW);
    expect(await findActiveAlert(LINK_LOAD)).toMatchObject({ id: alert?.id, resolvedAt: null });

    await writeStatus({ linkTraffic: { ...NORMAL_LINK_TRAFFIC, rxBps: 3_500_000 } });
    await runAlertChecks(CALL_ALERTS, NOW);
    expect(await findActiveAlert(LINK_LOAD)).toBeNull();
  });

  it.each([{ txCapacityBps: 0 }, { rxBps: -1 }, { windowSeconds: 241 }])(
    "should skip malformed link telemetry while reporting quota refusals (%j)",
    async (invalid) => {
      await writeStatus({
        rejectedAllocations486: 1,
        linkTraffic: { ...NORMAL_LINK_TRAFFIC, ...invalid },
      });
      expect(await checkLink()).toBeNull();
      expect(await check()).toMatchObject({
        active: true,
        description: expect.stringContaining("486"),
      });
    }
  );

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
