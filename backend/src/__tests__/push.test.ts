import request from "supertest";
import { faker } from "@faker-js/faker";
import { app } from "../index";
import { prisma } from "../lib/prisma";
import { PUSH_BINDING_EPOCH_WINDOW_MS } from "../lib/pushBindingEpoch";
import { MAX_PUSH_SUBSCRIPTIONS_PER_OWNER } from "../services";
import { generateToken } from "../utils/auth";
import {
  acquireGlobalTestLock,
  deletePushEpochsForTest,
  GLOBAL_TEST_LOCK,
  GLOBAL_TEST_LOCK_TIMEOUT_MS,
  uniqueEmail,
  useVapidEnv,
} from "./helpers";

describe("push subscription integration tests", () => {
  let authToken: string;
  let userId: string;

  useVapidEnv();

  beforeAll(async () => {
    const user = await prisma.user.create({
      data: {
        email: uniqueEmail(),
        password: "hashed",
        name: faker.person.fullName(),
      },
    });

    userId = user.id;
    authToken = generateToken({ userId: user.id, email: user.email });
  });

  beforeEach(async () => {
    await prisma.pushSubscription.deleteMany({ where: { userId } });
  });

  afterAll(async () => {
    await prisma.pushSubscription.deleteMany({ where: { userId } });
    await prisma.user.delete({ where: { id: userId } });
    await prisma.$disconnect();
  });

  describe("GET /api/push/vapid-key", () => {
    it("should return VAPID public key", async () => {
      const res = await request(app).get("/api/push/vapid-key").expect(200);

      expect(res.body).toHaveProperty("vapidPublicKey");
      expect(typeof res.body.vapidPublicKey).toBe("string");
      expect(res.body.vapidPublicKey.length).toBeGreaterThan(0);
      expect(res.body.configured).toBe(true);
    });

    it("should return 200 with null when VAPID is not configured", async () => {
      delete process.env.VAPID_PUBLIC_KEY;

      const res = await request(app).get("/api/push/vapid-key").expect(200);

      expect(res.body.vapidPublicKey).toBeNull();
      expect(res.body.configured).toBe(false);
    });
  });

  describe("POST /api/push/subscribe", () => {
    it("should create subscription with valid data and return 201", async () => {
      const endpoint = `https://fcm.googleapis.com/fcm/send/${faker.string.alphanumeric(20)}`;

      const res = await request(app)
        .post("/api/push/subscribe")
        .set("Authorization", `Bearer ${authToken}`)
        .send({
          subscription: {
            endpoint,
            keys: {
              p256dh: faker.string.alphanumeric(50),
              auth: faker.string.alphanumeric(20),
            },
          },
          deviceName: "Test Device",
        })
        .expect(201);

      expect(res.body).toHaveProperty("id");
      expect(res.body.endpoint).toBe(endpoint);
      expect(res.body.deviceName).toBe("Test Device");
      expect(res.body).toHaveProperty("createdAt");
    });

    it("should upsert existing subscription and return 200", async () => {
      const endpoint = `https://fcm.googleapis.com/fcm/send/${faker.string.alphanumeric(20)}`;
      const subscriptionData = {
        subscription: {
          endpoint,
          keys: {
            p256dh: faker.string.alphanumeric(50),
            auth: faker.string.alphanumeric(20),
          },
        },
        deviceName: "Device 1",
      };

      const firstRes = await request(app)
        .post("/api/push/subscribe")
        .set("Authorization", `Bearer ${authToken}`)
        .send(subscriptionData)
        .expect(201);

      const secondRes = await request(app)
        .post("/api/push/subscribe")
        .set("Authorization", `Bearer ${authToken}`)
        .send({ ...subscriptionData, deviceName: "Device 2" })
        .expect(200);

      expect(secondRes.body.id).toBe(firstRes.body.id);

      const count = await prisma.pushSubscription.count({
        where: { endpoint },
      });
      expect(count).toBe(1);
    });

    it("should reject subscribe when endpoint belongs to another user", async () => {
      const otherUser = await prisma.user.create({
        data: {
          email: uniqueEmail(),
          password: "hashed",
          name: faker.person.fullName(),
        },
      });

      const endpoint = `https://fcm.googleapis.com/fcm/send/${faker.string.alphanumeric(20)}`;

      // Create subscription owned by other user
      await prisma.pushSubscription.create({
        data: {
          endpoint,
          p256dh: "key",
          auth: "auth",
          userId: otherUser.id,
        },
      });

      const res = await request(app)
        .post("/api/push/subscribe")
        .set("Authorization", `Bearer ${authToken}`)
        .send({
          subscription: {
            endpoint,
            keys: { p256dh: "new-key", auth: "new-auth" },
          },
        })
        .expect(403);

      expect(res.body.error).toBe("Подписка принадлежит другому пользователю");

      // Cleanup
      await prisma.pushSubscription.deleteMany({ where: { userId: otherUser.id } });
      await prisma.user.delete({ where: { id: otherUser.id } });
    });

    it("should reject subscribe when endpoint belongs to a student", async () => {
      const student = await prisma.student.create({ data: { name: "Иван", tutorId: userId } });
      const studentUser = await prisma.studentUser.create({
        data: { email: uniqueEmail(), password: "hashed", name: "Иван", studentId: student.id },
      });
      const endpoint = `https://fcm.googleapis.com/fcm/send/${faker.string.alphanumeric(20)}`;
      await prisma.pushSubscription.create({
        data: { endpoint, p256dh: "key", auth: "auth", studentUserId: studentUser.id },
      });

      try {
        const res = await request(app)
          .post("/api/push/subscribe")
          .set("Authorization", `Bearer ${authToken}`)
          .send({ subscription: { endpoint, keys: { p256dh: "new-key", auth: "new-auth" } } })
          .expect(403);

        expect(res.body.error).toBe("Подписка принадлежит другому пользователю");
        const stored = await prisma.pushSubscription.findUniqueOrThrow({ where: { endpoint } });
        expect(stored.studentUserId).toBe(studentUser.id);
        expect(stored.userId).toBeNull();
      } finally {
        await prisma.studentUser.delete({ where: { id: studentUser.id } });
        await prisma.student.delete({ where: { id: student.id } });
      }
    });

    it("should move a student's subscription to the tutor whose browser holds it", async () => {
      const student = await prisma.student.create({ data: { name: "Иван", tutorId: userId } });
      const studentUser = await prisma.studentUser.create({
        data: { email: uniqueEmail(), password: "hashed", name: "Иван", studentId: student.id },
      });
      const endpoint = `https://fcm.googleapis.com/fcm/send/${faker.string.alphanumeric(20)}`;
      const seeded = await prisma.pushSubscription.create({
        data: { endpoint, p256dh: "key", auth: "auth", studentUserId: studentUser.id },
      });

      try {
        const res = await request(app)
          .post("/api/push/subscribe")
          .set("Authorization", `Bearer ${authToken}`)
          .send({ subscription: { endpoint, keys: { p256dh: "key", auth: "auth" } } })
          .expect(200);

        expect(res.body).toMatchObject({ id: seeded.id, endpoint });
        const rows = await prisma.pushSubscription.findMany({ where: { endpoint } });
        expect(rows).toHaveLength(1);
        expect(rows[0]).toMatchObject({ userId, studentUserId: null, channel: "WEB_PUSH" });
      } finally {
        await prisma.studentUser.delete({ where: { id: studentUser.id } });
        await prisma.student.delete({ where: { id: student.id } });
      }
    });

    it("should move another tutor's subscription to the tutor whose browser holds it", async () => {
      const otherUser = await prisma.user.create({
        data: { email: uniqueEmail(), password: "hashed", name: faker.person.fullName() },
      });
      const endpoint = `https://fcm.googleapis.com/fcm/send/${faker.string.alphanumeric(20)}`;
      await prisma.pushSubscription.create({
        data: { endpoint, p256dh: "key", auth: "auth", userId: otherUser.id },
      });

      try {
        await request(app)
          .post("/api/push/subscribe")
          .set("Authorization", `Bearer ${authToken}`)
          .send({ subscription: { endpoint, keys: { p256dh: "key", auth: "auth" } } })
          .expect(200);

        const stored = await prisma.pushSubscription.findUniqueOrThrow({ where: { endpoint } });
        expect(stored.userId).toBe(userId);
        expect(await prisma.pushSubscription.count({ where: { userId: otherUser.id } })).toBe(0);
      } finally {
        await prisma.pushSubscription.deleteMany({ where: { userId: otherUser.id } });
        await prisma.user.delete({ where: { id: otherUser.id } });
      }
    });

    it("should keep another owner's subscription when only one of the keys matches", async () => {
      const otherUser = await prisma.user.create({
        data: { email: uniqueEmail(), password: "hashed", name: faker.person.fullName() },
      });
      const endpoint = `https://fcm.googleapis.com/fcm/send/${faker.string.alphanumeric(20)}`;
      await prisma.pushSubscription.create({
        data: { endpoint, p256dh: "key", auth: "auth", userId: otherUser.id },
      });

      try {
        await request(app)
          .post("/api/push/subscribe")
          .set("Authorization", `Bearer ${authToken}`)
          .send({ subscription: { endpoint, keys: { p256dh: "key", auth: "other" } } })
          .expect(403);

        const stored = await prisma.pushSubscription.findUniqueOrThrow({ where: { endpoint } });
        expect(stored.userId).toBe(otherUser.id);
      } finally {
        await prisma.pushSubscription.deleteMany({ where: { userId: otherUser.id } });
        await prisma.user.delete({ where: { id: otherUser.id } });
      }
    });

    it("should create one subscription and update it on parallel registrations", async () => {
      const endpoint = `https://fcm.googleapis.com/fcm/send/${faker.string.alphanumeric(20)}`;
      const body = {
        subscription: {
          endpoint,
          keys: {
            p256dh: faker.string.alphanumeric(50),
            auth: faker.string.alphanumeric(20),
          },
        },
      };

      const responses = await Promise.all([
        request(app)
          .post("/api/push/subscribe")
          .set("Authorization", `Bearer ${authToken}`)
          .send(body),
        request(app)
          .post("/api/push/subscribe")
          .set("Authorization", `Bearer ${authToken}`)
          .send(body),
      ]);

      expect(responses.map(({ status }) => status).sort()).toEqual([200, 201]);

      const count = await prisma.pushSubscription.count({ where: { endpoint } });
      expect(count).toBe(1);
    });

    it("should drop the tutor's device registered longest ago beyond the per-owner cap", async () => {
      const seeded = await Promise.all(
        Array.from({ length: MAX_PUSH_SUBSCRIPTIONS_PER_OWNER }, (_, index) =>
          prisma.pushSubscription.create({
            data: {
              endpoint: `https://fcm.googleapis.com/fcm/send/${faker.string.alphanumeric(20)}`,
              p256dh: "key",
              auth: "auth",
              userId,
              createdAt: new Date(Date.now() - (MAX_PUSH_SUBSCRIPTIONS_PER_OWNER - index) * 60_000),
            },
          })
        )
      );
      const endpoint = `https://fcm.googleapis.com/fcm/send/${faker.string.alphanumeric(20)}`;

      await request(app)
        .post("/api/push/subscribe")
        .set("Authorization", `Bearer ${authToken}`)
        .send({ subscription: { endpoint, keys: { p256dh: "key", auth: "auth" } } })
        .expect(201);

      const endpoints = (await prisma.pushSubscription.findMany({ where: { userId } })).map(
        (row) => row.endpoint
      );
      expect(endpoints).toHaveLength(MAX_PUSH_SUBSCRIPTIONS_PER_OWNER);
      expect(endpoints).toContain(endpoint);
      expect(endpoints).not.toContain(seeded[0].endpoint);
    });

    it("should return 400 when subscription data is invalid", async () => {
      const res = await request(app)
        .post("/api/push/subscribe")
        .set("Authorization", `Bearer ${authToken}`)
        .send({
          subscription: {
            endpoint: "",
            keys: { p256dh: "", auth: "" },
          },
        })
        .expect(400);

      expect(res.body.error).toBe("Некорректные данные подписки");
    });

    it("should return 400 when endpoint is not a valid URL", async () => {
      const res = await request(app)
        .post("/api/push/subscribe")
        .set("Authorization", `Bearer ${authToken}`)
        .send({
          subscription: {
            endpoint: "not-a-url",
            keys: { p256dh: "key", auth: "auth" },
          },
        })
        .expect(400);

      expect(res.body.error).toBe("Некорректные данные подписки");
    });

    it("should return 401 without auth token", async () => {
      await request(app)
        .post("/api/push/subscribe")
        .send({
          subscription: {
            endpoint: "https://example.com",
            keys: { p256dh: "key", auth: "auth" },
          },
        })
        .expect(401);
    });
  });

  describe("DELETE /api/push/unsubscribe", () => {
    it("should delete subscription and return 200", async () => {
      const endpoint = `https://fcm.googleapis.com/fcm/send/${faker.string.alphanumeric(20)}`;

      await prisma.pushSubscription.create({
        data: {
          endpoint,
          p256dh: "key",
          auth: "auth",
          userId,
        },
      });

      const res = await request(app)
        .delete("/api/push/unsubscribe")
        .set("Authorization", `Bearer ${authToken}`)
        .send({ endpoint })
        .expect(200);

      expect(res.body.message).toBe("Подписка удалена");

      const count = await prisma.pushSubscription.count({
        where: { endpoint },
      });
      expect(count).toBe(0);
    });

    it("should return 404 when subscription not found", async () => {
      const res = await request(app)
        .delete("/api/push/unsubscribe")
        .set("Authorization", `Bearer ${authToken}`)
        .send({ endpoint: "https://nonexistent.example.com" })
        .expect(404);

      expect(res.body.error).toBe("Подписка не найдена");
    });

    it("should return 400 when endpoint is missing", async () => {
      const res = await request(app)
        .delete("/api/push/unsubscribe")
        .set("Authorization", `Bearer ${authToken}`)
        .send({})
        .expect(400);

      expect(res.body.error).toBe("Некорректные данные подписки");
    });
  });

  describe("news-compatible devices", () => {
    let unlock: () => Promise<void>;
    const endpoints = new Set<string>();
    beforeAll(async () => {
      unlock = await acquireGlobalTestLock(GLOBAL_TEST_LOCK.NEWS);
    }, GLOBAL_TEST_LOCK_TIMEOUT_MS);
    afterEach(async () => {
      await deletePushEpochsForTest(endpoints);
      endpoints.clear();
    });
    afterAll(async () => unlock?.());

    it("keeps a device for an active category and permits logout from both old and new SPA versions", async () => {
      const endpoint =
        "https://fcm.googleapis.com/fcm/send/news-guard-" + faker.string.alphanumeric(20);
      endpoints.add(endpoint);
      await prisma.pushSubscription.create({
        data: {
          endpoint,
          p256dh: "key",
          auth: "auth",
          userId,
          newsProtocol: 1,
          bindingEpoch: new Date(),
        },
      });
      await prisma.reminderSettings.create({
        data: {
          userId,
          enabled: false,
          callNotificationsEnabled: true,
          newsNotificationsEnabled: false,
        },
      });
      const remove = (reason?: string) =>
        request(app)
          .delete("/api/push/unsubscribe")
          .set("Authorization", `Bearer ${authToken}`)
          .send({ endpoint, reason });
      try {
        expect((await remove("inactive").expect(200)).body).toMatchObject({ removed: false });
        await prisma.reminderSettings.update({
          where: { userId },
          data: { callNotificationsEnabled: false, newsNotificationsEnabled: true },
        });
        expect((await remove("inactive").expect(200)).body).toMatchObject({ removed: false });
        expect(await prisma.pushSubscription.count({ where: { endpoint } })).toBe(1);
        // An old SPA may be logging out after another tab proved the new worker.
        // The server association must disappear even if native unsubscribe fails.
        await remove().expect(200);
        expect(await prisma.pushSubscription.count({ where: { endpoint } })).toBe(0);
        expect(
          await prisma.reminderSettings.findUniqueOrThrow({ where: { userId } })
        ).toMatchObject({
          newsNotificationsEnabled: true,
        });
        await prisma.pushSubscription.create({
          data: {
            endpoint,
            p256dh: "key",
            auth: "auth",
            userId,
            newsProtocol: 1,
            bindingEpoch: new Date(),
          },
        });
        await prisma.reminderSettings.update({
          where: { userId },
          data: { newsNotificationsEnabled: false },
        });
        expect((await remove("inactive").expect(200)).body).toMatchObject({ removed: true });
        expect(await prisma.pushSubscription.count({ where: { endpoint } })).toBe(0);
        await prisma.pushSubscription.create({
          data: { endpoint, p256dh: "key", auth: "auth", userId },
        });
        await prisma.reminderSettings.update({
          where: { userId },
          data: { newsNotificationsEnabled: true },
        });
        // The previous SPA's unmarked logout remains available to a legacy worker.
        await remove().expect(200);
        expect(await prisma.pushSubscription.count({ where: { endpoint } })).toBe(0);
        await prisma.pushSubscription.create({
          data: { endpoint, p256dh: "key", auth: "auth", userId },
        });
        await remove("logout").expect(200);
        expect(await prisma.pushSubscription.count({ where: { endpoint } })).toBe(0);
      } finally {
        await prisma.reminderSettings.deleteMany({ where: { userId } });
      }
    });

    it("updates support only from the active worker protocol and retains it on a legacy refresh", async () => {
      const endpoint =
        "https://fcm.googleapis.com/fcm/send/news-protocol-" + faker.string.alphanumeric(20);
      endpoints.add(endpoint);
      let epoch = Date.now();
      const subscribe = (newsProtocol?: number, bindingEpoch?: number) =>
        request(app)
          .post("/api/push/subscribe")
          .set("Authorization", `Bearer ${authToken}`)
          .send({
            subscription: { endpoint, keys: { p256dh: "key", auth: "auth" } },
            newsProtocol,
            bindingEpoch,
          });
      const protocol = async () =>
        (await prisma.pushSubscription.findUniqueOrThrow({ where: { endpoint } })).newsProtocol;
      await subscribe().expect(201);
      expect(await protocol()).toBe(0);
      await subscribe(1, ++epoch).expect(200);
      expect(await protocol()).toBe(1);
      await subscribe().expect(200);
      expect(await protocol()).toBe(1);
      await subscribe(0, ++epoch).expect(200);
      expect(await protocol()).toBe(1);
      await request(app)
        .post("/api/push/subscribe")
        .set("Authorization", `Bearer ${authToken}`)
        .send({
          subscription: { endpoint, keys: { p256dh: "new-key", auth: "new-auth" } },
          newsProtocol: 0,
          bindingEpoch: ++epoch,
        })
        .expect(200);
      expect(await protocol()).toBe(0);
      const earlier = ++epoch;
      const later = ++epoch;
      await subscribe(1, later).expect(200);
      await subscribe(0, earlier).expect(200);
      expect(await protocol()).toBe(1);
      await subscribe(2, ++epoch).expect(400);
      await subscribe(1, Date.now() - PUSH_BINDING_EPOCH_WINDOW_MS - 60_000).expect(400);
      await subscribe(1, Date.now() + PUSH_BINDING_EPOCH_WINDOW_MS + 60_000).expect(400);
    });
  });

  describe("GET /api/push/subscriptions", () => {
    it("should return all subscriptions for authenticated user", async () => {
      const endpoint1 = `https://fcm.googleapis.com/fcm/send/${faker.string.alphanumeric(20)}`;
      const endpoint2 = `https://fcm.googleapis.com/fcm/send/${faker.string.alphanumeric(20)}`;

      await prisma.pushSubscription.createMany({
        data: [
          { endpoint: endpoint1, p256dh: "key1", auth: "auth1", userId, deviceName: "Device 1" },
          { endpoint: endpoint2, p256dh: "key2", auth: "auth2", userId, deviceName: "Device 2" },
        ],
      });

      const res = await request(app)
        .get("/api/push/subscriptions")
        .set("Authorization", `Bearer ${authToken}`)
        .expect(200);

      expect(res.body.subscriptions).toHaveLength(2);
      expect(res.body.subscriptions[0]).toHaveProperty("id");
      expect(res.body.subscriptions[0]).toHaveProperty("endpoint");
      expect(res.body.subscriptions[0]).toHaveProperty("deviceName");
      expect(res.body.subscriptions[0]).toHaveProperty("createdAt");
    });

    it("should return only current user subscriptions", async () => {
      const otherUser = await prisma.user.create({
        data: {
          email: uniqueEmail(),
          password: "hashed",
          name: faker.person.fullName(),
        },
      });

      await prisma.pushSubscription.create({
        data: {
          endpoint: `https://other.example.com/${faker.string.alphanumeric(10)}`,
          p256dh: "key",
          auth: "auth",
          userId: otherUser.id,
        },
      });

      await prisma.pushSubscription.create({
        data: {
          endpoint: `https://my.example.com/${faker.string.alphanumeric(10)}`,
          p256dh: "key",
          auth: "auth",
          userId,
        },
      });

      const res = await request(app)
        .get("/api/push/subscriptions")
        .set("Authorization", `Bearer ${authToken}`)
        .expect(200);

      expect(res.body.subscriptions).toHaveLength(1);
      expect(res.body.subscriptions[0].endpoint).toContain("my.example.com");

      // Cleanup other user
      await prisma.pushSubscription.deleteMany({ where: { userId: otherUser.id } });
      await prisma.user.delete({ where: { id: otherUser.id } });
    });

    it("should return empty array when no subscriptions exist", async () => {
      const res = await request(app)
        .get("/api/push/subscriptions")
        .set("Authorization", `Bearer ${authToken}`)
        .expect(200);

      expect(res.body.subscriptions).toEqual([]);
    });
  });
});
