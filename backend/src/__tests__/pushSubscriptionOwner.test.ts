import { setTimeout as delay } from "node:timers/promises";
import { prisma } from "../lib/prisma";
import {
  bindPushSubscription,
  removeStudentSubscription,
  removeTutorSubscription,
} from "../services/pushSubscription";
import { deletePushEpochsForTest, uniqueEmail } from "./helpers";

const testEndpoints = new Set<string>();
const credentialClaims: { endpoint: string; keys: { p256dh: string; auth: string } }[] = [];

const uniqueEndpoint = (): string => {
  const endpoint = `https://push.example.org/send/${Date.now()}-${Math.random().toString(36).slice(2)}`;
  testEndpoints.add(endpoint);
  return endpoint;
};

describe("push_subscriptions single owner", () => {
  let tutorId: string;
  let studentId: string;
  let studentUserId: string;

  beforeAll(async () => {
    const tutor = await prisma.user.create({
      data: { email: uniqueEmail(), password: "hash", name: "Анна" },
    });
    tutorId = tutor.id;
    const student = await prisma.student.create({ data: { name: "Иван", tutorId } });
    studentId = student.id;
    const studentUser = await prisma.studentUser.create({
      data: { email: uniqueEmail(), password: "hash", name: "Иван", studentId },
    });
    studentUserId = studentUser.id;
  });

  afterEach(async () => {
    await prisma.pushSubscription.deleteMany({
      where: { OR: [{ userId: tutorId }, { studentUserId }] },
    });
    await deletePushEpochsForTest(testEndpoints, credentialClaims);
    testEndpoints.clear();
    credentialClaims.length = 0;
  });

  afterAll(async () => {
    await prisma.studentUser.deleteMany({ where: { id: studentUserId } });
    await prisma.student.deleteMany({ where: { id: studentId } });
    await prisma.user.deleteMany({ where: { id: tutorId } });
  });

  it("changes the binding version only on a key or owner change, including a round trip", async () => {
    const endpoint = uniqueEndpoint();
    const tutor = { kind: "tutor" as const, id: tutorId };
    const student = { kind: "student" as const, id: studentUserId };
    const bind = async (owner: typeof tutor | typeof student, auth: string) => {
      const result = await bindPushSubscription(owner, {
        subscription: { endpoint, keys: { auth, p256dh: "key" } },
      });
      if (!("subscription" in result)) throw new Error("Unexpected ownership failure");
      return result.subscription;
    };
    const first = await bind(tutor, "secret");
    expect(await bind(tutor, "secret")).toMatchObject({ id: first.id, bindingVersion: 0 });
    expect(await bind(tutor, "changed")).toMatchObject({ id: first.id, bindingVersion: 1 });
    expect(await bind(student, "changed")).toMatchObject({ id: first.id, bindingVersion: 2 });
    expect(await bind(tutor, "changed")).toMatchObject({ id: first.id, bindingVersion: 3 });
  });

  it("does not reclaim a device when an earlier refresh loses a CAS to a new owner", async () => {
    const endpoint = uniqueEndpoint();
    const original = await prisma.pushSubscription.create({
      data: { endpoint, p256dh: "key", auth: "auth", userId: tutorId, newsProtocol: 1 },
    });
    let stale: ReturnType<typeof bindPushSubscription> | undefined;
    try {
      await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM push_subscriptions WHERE id = ${original.id} FOR UPDATE`;
        stale = bindPushSubscription(
          { kind: "tutor", id: tutorId },
          { subscription: { endpoint, keys: { p256dh: "key", auth: "auth" } }, newsProtocol: 1 }
        );
        const deadline = Date.now() + 2000;
        let blocked = false;
        while (Date.now() < deadline) {
          const [row] = await tx.$queryRaw<
            { blocked: boolean }[]
          >`SELECT EXISTS (SELECT 1 FROM pg_locks WHERE NOT granted AND pg_backend_pid() = ANY(pg_blocking_pids(pid))) AS blocked`;
          if (row.blocked) {
            blocked = true;
            break;
          }
          await delay(10);
        }
        expect(blocked).toBe(true);
        await tx.pushSubscription.update({
          where: { id: original.id },
          data: { userId: null, studentUserId, bindingVersion: { increment: 1 }, newsProtocol: 0 },
        });
      });
      expect(await stale).toEqual({ outcome: "conflict" });
      expect(
        await prisma.pushSubscription.findUniqueOrThrow({ where: { id: original.id } })
      ).toMatchObject({ userId: null, studentUserId, bindingVersion: 1 });
    } finally {
      await stale?.catch(() => undefined);
    }
  });

  it("normalizes equivalent endpoint spellings on binding and removal across both roles", async () => {
    const path = uniqueEndpoint().split(".org/")[1];
    const canonical = "https://push.example.org/" + path;
    const olderSpelling = "https://PUSH.EXAMPLE.ORG:443/" + path + "?#";
    const prior = await prisma.pushSubscription.create({
      data: { endpoint: olderSpelling, p256dh: "key", auth: "auth", userId: tutorId },
    });
    const epoch = Date.now();
    expect(
      await bindPushSubscription(
        { kind: "tutor", id: tutorId },
        {
          subscription: { endpoint: canonical, keys: { p256dh: "key", auth: "auth" } },
          newsProtocol: 1,
          bindingEpoch: epoch,
        }
      )
    ).toMatchObject({ outcome: "updated", subscription: { id: prior.id, endpoint: canonical } });
    expect(
      await bindPushSubscription(
        { kind: "student", id: studentUserId },
        {
          subscription: { endpoint: olderSpelling, keys: { p256dh: "key", auth: "auth" } },
          bindingEpoch: epoch + 1,
        }
      )
    ).toMatchObject({
      outcome: "updated",
      subscription: { id: prior.id, endpoint: canonical, userId: null, studentUserId },
    });
    expect(
      await prisma.pushSubscription.count({
        where: { endpoint: { in: [canonical, olderSpelling] } },
      })
    ).toBe(1);
    expect(
      (
        await removeStudentSubscription(studentUserId, {
          endpoint: olderSpelling,
          bindingEpoch: epoch + 2,
        })
      ).count
    ).toBe(1);
    expect(await prisma.pushSubscription.count({ where: { endpoint: canonical } })).toBe(0);
  });

  it("reconciles multiple legacy records only after a browser proves ownership of their canonical endpoint", async () => {
    const path = uniqueEndpoint().split(".org/")[1];
    const canonical = "https://push.example.org/" + path;
    const alias = "https://PUSH.EXAMPLE.ORG:443/" + path;
    const canonicalRow = await prisma.pushSubscription.create({
      data: { endpoint: canonical, p256dh: "key", auth: "auth", studentUserId },
    });
    await prisma.pushSubscription.create({
      data: { endpoint: alias, p256dh: "key", auth: "auth", userId: tutorId },
    });
    const epoch = Date.now();
    await expect(
      bindPushSubscription(
        { kind: "tutor", id: tutorId },
        {
          subscription: { endpoint: alias, keys: { p256dh: "different", auth: "different" } },
          bindingEpoch: epoch,
        }
      )
    ).resolves.toEqual({ outcome: "forbidden" });
    expect(
      await prisma.pushSubscription.count({ where: { endpoint: { in: [canonical, alias] } } })
    ).toBe(2);
    expect(
      await bindPushSubscription(
        { kind: "tutor", id: tutorId },
        {
          subscription: { endpoint: alias, keys: { p256dh: "key", auth: "auth" } },
          newsProtocol: 1,
          bindingEpoch: epoch + 1,
        }
      )
    ).toMatchObject({
      outcome: "updated",
      subscription: {
        id: canonicalRow.id,
        endpoint: canonical,
        userId: tutorId,
        studentUserId: null,
      },
    });
    expect(
      await prisma.pushSubscription.count({ where: { endpoint: { in: [canonical, alias] } } })
    ).toBe(1);
  });

  it("preserves both legacy records when their owners and keys disagree", async () => {
    const canonical = uniqueEndpoint();
    const alias = canonical.replace("https://push.example.org", "https://PUSH.EXAMPLE.ORG:443");
    const keys = { p256dh: "actual", auth: "holder" };
    const canonicalRow = await prisma.pushSubscription.create({
      data: { endpoint: canonical, p256dh: "different", auth: "other", studentUserId },
    });
    const aliasRow = await prisma.pushSubscription.create({
      data: { endpoint: alias, ...keys, userId: tutorId },
    });

    expect(
      await bindPushSubscription(
        { kind: "tutor", id: tutorId },
        { subscription: { endpoint: alias, keys }, bindingEpoch: Date.now(), newsProtocol: 1 }
      )
    ).toEqual({ outcome: "ambiguous" });

    const currentCanonical = await prisma.pushSubscription.findUniqueOrThrow({
      where: { id: canonicalRow.id },
    });
    const currentAlias = await prisma.pushSubscription.findUniqueOrThrow({
      where: { id: aliasRow.id },
    });
    expect(currentCanonical).toMatchObject({ studentUserId, p256dh: "different", auth: "other" });
    expect(currentAlias).toMatchObject({ userId: tutorId, ...keys, newsProtocol: 0 });
    expect(currentCanonical.endpointIdentity).toMatch(/^[a-f0-9]{64}$/);
    expect(currentAlias.endpointIdentity).toBe(currentCanonical.endpointIdentity);
  });

  it("removes a previous account's device only with holder proof and remembers later revocations", async () => {
    const nextTutor = await prisma.user.create({
      data: { email: uniqueEmail(), password: "hash", name: "Ольга" },
    });
    const endpoint = uniqueEndpoint();
    const keys = { p256dh: "device-key", auth: "device-auth" };
    const subscription = { endpoint, keys };
    const first = { kind: "tutor" as const, id: tutorId };
    const next = { kind: "tutor" as const, id: nextTutor.id };
    const epoch = Date.now();
    const bound = await bindPushSubscription(first, {
      subscription,
      bindingEpoch: epoch,
      newsProtocol: 1,
    });
    if (!("subscription" in bound)) throw new Error("Initial registration failed");
    try {
      await prisma.reminderSettings.create({
        data: {
          userId: next.id,
          enabled: false,
          callNotificationsEnabled: false,
          newsNotificationsEnabled: false,
        },
      });
      const cleanup = { endpoint, reason: "inactive" as const, bindingEpoch: epoch + 2 };
      credentialClaims.push({ endpoint, keys: { ...keys, auth: "wrong" } });
      expect(
        await removeTutorSubscription(next.id, { ...cleanup, keys: { ...keys, auth: "wrong" } })
      ).toBe("missing");
      expect(
        await prisma.pushSubscription.findUniqueOrThrow({ where: { endpoint } })
      ).toMatchObject({ userId: first.id });
      expect(await removeTutorSubscription(next.id, { ...cleanup, keys })).toBe("removed");
      expect(
        await bindPushSubscription(first, {
          subscription,
          bindingEpoch: epoch + 1,
          newsProtocol: 1,
        })
      ).toEqual({ outcome: "conflict" });
      expect(await prisma.pushSubscription.findUnique({ where: { endpoint } })).toBeNull();

      expect(
        await bindPushSubscription(next, { subscription, bindingEpoch: epoch + 3, newsProtocol: 1 })
      ).toMatchObject({ outcome: "created" });
      expect(
        await removeTutorSubscription(first.id, {
          endpoint,
          keys,
          bindingEpoch: epoch + 2,
          reason: "logout",
        })
      ).toBe("kept");
      expect(
        await prisma.pushSubscription.findUniqueOrThrow({ where: { endpoint } })
      ).toMatchObject({ userId: next.id });
      expect(
        await removeTutorSubscription(next.id, {
          endpoint,
          keys,
          bindingEpoch: epoch + 5,
          reason: "inactive",
        })
      ).toBe("removed");
      expect(
        await bindPushSubscription(first, {
          subscription,
          bindingEpoch: epoch + 4,
          newsProtocol: 1,
        })
      ).toEqual({ outcome: "conflict" });
      expect(await prisma.pushSubscription.findUnique({ where: { endpoint } })).toBeNull();
    } finally {
      await prisma.user.delete({ where: { id: next.id } });
    }
  });

  it("fences an already removed native subscription before its first POST and does not affect other keys", async () => {
    const endpoint = uniqueEndpoint();
    const keys = { p256dh: "native-key", auth: "native-auth" };
    const epoch = Date.now();
    const dto = { subscription: { endpoint, keys }, bindingEpoch: epoch, newsProtocol: 1 as const };
    const tutor = { kind: "tutor" as const, id: tutorId };
    credentialClaims.push({ endpoint, keys });
    expect(
      await removeStudentSubscription(studentUserId, { endpoint, keys, bindingEpoch: epoch + 2 })
    ).toEqual({ outcome: "missing", count: 0 });
    expect(await bindPushSubscription(tutor, dto)).toEqual({ outcome: "conflict" });
    expect(await prisma.pushSubscription.findUnique({ where: { endpoint } })).toBeNull();
    expect(
      await bindPushSubscription(tutor, {
        ...dto,
        subscription: { endpoint, keys: { ...keys, auth: "different-browser" } },
      })
    ).toMatchObject({ outcome: "created" });

    const unrelated = uniqueEndpoint();
    expect(
      await removeStudentSubscription(studentUserId, {
        endpoint: unrelated,
        bindingEpoch: epoch + 2,
      })
    ).toEqual({ outcome: "missing", count: 0 });
    expect(
      await bindPushSubscription(tutor, {
        ...dto,
        subscription: { endpoint: unrelated, keys },
      })
    ).toMatchObject({ outcome: "created" });
  });

  it("rejects an older session request first received after a newer account binding", async () => {
    const endpoint = uniqueEndpoint();
    const data = { subscription: { endpoint, keys: { p256dh: "key", auth: "auth" } } };
    const epoch = Date.now();
    await bindPushSubscription(
      { kind: "tutor", id: tutorId },
      { ...data, bindingEpoch: epoch, newsProtocol: 1 }
    );
    await bindPushSubscription(
      { kind: "student", id: studentUserId },
      { ...data, bindingEpoch: epoch + 2 }
    );
    expect(
      await bindPushSubscription(
        { kind: "tutor", id: tutorId },
        { ...data, bindingEpoch: epoch + 1, newsProtocol: 1 }
      )
    ).toEqual({ outcome: "conflict" });
    expect(await prisma.pushSubscription.findUniqueOrThrow({ where: { endpoint } })).toMatchObject({
      userId: null,
      studentUserId,
      newsProtocol: 0,
    });
  });

  it("should reject a subscription without an owner", async () => {
    await expect(
      prisma.pushSubscription.create({
        data: { endpoint: uniqueEndpoint(), p256dh: "key", auth: "auth" },
      })
    ).rejects.toThrow(/push_subscriptions_single_owner/);
  });

  it("should reject a subscription owned by a tutor and a student at once", async () => {
    await expect(
      prisma.pushSubscription.create({
        data: {
          endpoint: uniqueEndpoint(),
          p256dh: "key",
          auth: "auth",
          userId: tutorId,
          studentUserId,
        },
      })
    ).rejects.toThrow(/push_subscriptions_single_owner/);
  });

  it("should store a student-owned subscription on the web push channel by default", async () => {
    const subscription = await prisma.pushSubscription.create({
      data: { endpoint: uniqueEndpoint(), p256dh: "key", auth: "auth", studentUserId },
    });

    expect(subscription.channel).toBe("WEB_PUSH");
    expect(subscription.userId).toBeNull();
    expect(subscription.studentUserId).toBe(studentUserId);
  });

  it("should keep tutor-owned subscriptions as before", async () => {
    const subscription = await prisma.pushSubscription.create({
      data: { endpoint: uniqueEndpoint(), p256dh: "key", auth: "auth", userId: tutorId },
    });

    expect(subscription.channel).toBe("WEB_PUSH");
    expect(subscription.studentUserId).toBeNull();
  });

  it("should delete the student's subscriptions together with the student account", async () => {
    const email = uniqueEmail();
    const otherStudent = await prisma.student.create({ data: { name: "Пётр", tutorId } });
    const otherUser = await prisma.studentUser.create({
      data: { email, password: "hash", name: "Пётр", studentId: otherStudent.id },
    });
    await prisma.pushSubscription.create({
      data: {
        endpoint: uniqueEndpoint(),
        p256dh: "key",
        auth: "auth",
        studentUserId: otherUser.id,
      },
    });

    await prisma.studentUser.delete({ where: { id: otherUser.id } });
    await prisma.student.delete({ where: { id: otherStudent.id } });

    expect(await prisma.pushSubscription.count({ where: { studentUserId: otherUser.id } })).toBe(0);
  });
});
