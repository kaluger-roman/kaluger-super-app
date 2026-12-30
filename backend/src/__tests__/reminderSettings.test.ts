import request from "supertest";
import { faker } from "@faker-js/faker";
import {
  cancelAllPendingReminders,
  recalculateRemindersForUser,
} from "../services/reminderScheduler";
import { app } from "../index";
import { prisma } from "../lib/prisma";
import { generateToken } from "../utils/auth";
import { uniqueEmail } from "./helpers";

jest.mock("../services/reminderScheduler", () => ({
  recalculateRemindersForUser: jest.fn(),
  cancelAllPendingReminders: jest.fn(),
}));

describe("reminder settings integration tests", () => {
  let authToken: string;
  let userId: string;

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
    jest.clearAllMocks();
    await prisma.reminderSettings.deleteMany({ where: { userId } });
  });

  afterAll(async () => {
    await prisma.reminderSettings.deleteMany({ where: { userId } });
    await prisma.user.delete({ where: { id: userId } });
    await prisma.$disconnect();
  });

  describe("GET /api/reminder-settings", () => {
    it("should lazy-create default settings on first call", async () => {
      const res = await request(app)
        .get("/api/reminder-settings")
        .set("Authorization", `Bearer ${authToken}`)
        .expect(200);

      expect(res.body).toEqual({
        enabled: false,
        intervals: [],
        muteWhenInLesson: false,
        callNotificationsEnabled: true,
        newsNotificationsEnabled: false,
      });

      // Verify record was created in DB
      const settings = await prisma.reminderSettings.findUnique({
        where: { userId },
      });
      expect(settings).not.toBeNull();
    });

    it("should return existing settings", async () => {
      await prisma.reminderSettings.create({
        data: {
          userId,
          enabled: true,
          intervals: [5, 30],
          muteWhenInLesson: true,
        },
      });

      const res = await request(app)
        .get("/api/reminder-settings")
        .set("Authorization", `Bearer ${authToken}`)
        .expect(200);

      expect(res.body).toEqual({
        enabled: true,
        intervals: [5, 30],
        muteWhenInLesson: true,
        callNotificationsEnabled: true,
        newsNotificationsEnabled: false,
      });
    });

    it("should return 401 without auth token", async () => {
      await request(app).get("/api/reminder-settings").expect(401);
    });

    it("should not 500 when two parallel first-requests race for lazy-create", async () => {
      // Regression for bug-hunt 2026-05-09 #3: findUnique+create raced on
      // P2002 unique constraint and surfaced as 500 to one of the requests.
      const responses = await Promise.all([
        request(app).get("/api/reminder-settings").set("Authorization", `Bearer ${authToken}`),
        request(app).get("/api/reminder-settings").set("Authorization", `Bearer ${authToken}`),
        request(app).get("/api/reminder-settings").set("Authorization", `Bearer ${authToken}`),
      ]);

      for (const res of responses) {
        expect(res.status).toBe(200);
        expect(res.body).toEqual({
          enabled: false,
          intervals: [],
          muteWhenInLesson: false,
          callNotificationsEnabled: true,
          newsNotificationsEnabled: false,
        });
      }

      const rows = await prisma.reminderSettings.findMany({
        where: { userId },
      });
      expect(rows).toHaveLength(1);
    });
  });

  describe("PUT /api/reminder-settings", () => {
    const update = (patch: Record<string, unknown>) =>
      request(app)
        .put("/api/reminder-settings")
        .set("Authorization", `Bearer ${authToken}`)
        .send(patch);

    it("creates a single row across parallel reads and partial writes", async () => {
      await Promise.all([
        request(app)
          .get("/api/reminder-settings")
          .set("Authorization", `Bearer ${authToken}`)
          .expect(200),
        update({ newsNotificationsEnabled: true }).expect(200),
        update({ callNotificationsEnabled: false }).expect(200),
        update({ enabled: true, intervals: [5, 15] }).expect(200),
      ]);
      const rows = await prisma.reminderSettings.findMany({ where: { userId } });
      expect(rows).toEqual([
        expect.objectContaining({
          enabled: true,
          intervals: [5, 15],
          callNotificationsEnabled: false,
          newsNotificationsEnabled: true,
        }),
      ]);
    });

    it.each([{ intervals: [] }, { intervals: [5, 15] }])(
      "changes only news, preserving even legacy reminder intervals %j",
      async ({ intervals }) => {
        await prisma.reminderSettings.create({
          data: {
            userId,
            enabled: true,
            intervals,
            muteWhenInLesson: true,
            callNotificationsEnabled: false,
          },
        });
        const response = await update({
          newsNotificationsEnabled: true,
          newsConsentVersion: 100,
        }).expect(200);
        const expected = {
          enabled: true,
          intervals,
          muteWhenInLesson: true,
          callNotificationsEnabled: false,
          newsNotificationsEnabled: true,
        };
        expect(response.body).toEqual(expected);
        const loaded = await request(app)
          .get("/api/reminder-settings")
          .set("Authorization", `Bearer ${authToken}`)
          .expect(200);
        expect(loaded.body).toEqual(expected);
        expect(recalculateRemindersForUser).not.toHaveBeenCalled();
        expect(cancelAllPendingReminders).not.toHaveBeenCalled();
        expect(
          await prisma.reminderSettings.findUniqueOrThrow({ where: { userId } })
        ).toMatchObject({ newsConsentVersion: 0 });
      }
    );

    it("preserves nullable intervals from the original SQL schema on news-only updates", async () => {
      await prisma.reminderSettings.create({ data: { userId, enabled: true } });
      await prisma.$executeRaw`UPDATE "reminder_settings" SET "intervals" = NULL WHERE "userId" = ${userId}`;
      const response = await update({ newsNotificationsEnabled: true }).expect(200);
      expect(response.body).toMatchObject({ intervals: [], newsNotificationsEnabled: true });
      const [row] = await prisma.$queryRaw<
        { intervals: number[] | null }[]
      >`SELECT "intervals" FROM "reminder_settings" WHERE "userId" = ${userId}`;
      expect(row.intervals).toBeNull();
      expect(recalculateRemindersForUser).not.toHaveBeenCalled();
    });

    it("restores the original default reminder interval when editing an enabled legacy reminder option", async () => {
      await prisma.reminderSettings.create({ data: { userId, enabled: true, intervals: [] } });
      const response = await update({ muteWhenInLesson: true }).expect(200);
      expect(response.body).toMatchObject({
        enabled: true,
        intervals: [30],
        muteWhenInLesson: true,
      });
      expect(recalculateRemindersForUser).toHaveBeenCalledTimes(1);
    });

    it("increments consent once per actual revocation and preserves the version across other changes", async () => {
      await update({ newsNotificationsEnabled: true }).expect(200);
      await Promise.all([
        update({ newsNotificationsEnabled: false }).expect(200),
        update({ newsNotificationsEnabled: false }).expect(200),
      ]);
      await update({ newsNotificationsEnabled: true }).expect(200);
      const enabled = await update({ enabled: true }).expect(200);
      expect(enabled.body).toMatchObject({ newsNotificationsEnabled: true, intervals: [30] });
      expect(recalculateRemindersForUser).toHaveBeenCalledTimes(1);
      expect(await prisma.reminderSettings.findUniqueOrThrow({ where: { userId } })).toMatchObject({
        newsConsentVersion: 1,
      });
      await update({ newsNotificationsEnabled: false, enabled: false }).expect(200);
      expect(cancelAllPendingReminders).toHaveBeenCalledTimes(1);
      expect(await prisma.reminderSettings.findUniqueOrThrow({ where: { userId } })).toMatchObject({
        newsConsentVersion: 2,
      });
    });

    it.each([
      { newsNotificationsEnabled: null },
      { newsNotificationsEnabled: "false" },
      { newsNotificationsEnabled: 1 },
      { enabled: 0 },
      { muteWhenInLesson: [] },
    ])("rejects malformed booleans %j", async (patch) => {
      const res = await update(patch).expect(400);
      expect(res.body.error).toMatch(/Некорректное значение/);
      expect(await prisma.reminderSettings.count({ where: { userId } })).toBe(0);
    });

    it("should update settings with valid data", async () => {
      await prisma.reminderSettings.create({
        data: {
          userId,
          enabled: false,
          intervals: [],
          muteWhenInLesson: false,
        },
      });

      const res = await request(app)
        .put("/api/reminder-settings")
        .set("Authorization", `Bearer ${authToken}`)
        .send({
          enabled: true,
          intervals: [5, 15, 30],
          muteWhenInLesson: true,
        })
        .expect(200);

      expect(res.body).toEqual({
        enabled: true,
        intervals: [5, 15, 30],
        muteWhenInLesson: true,
        callNotificationsEnabled: true,
        newsNotificationsEnabled: false,
      });
    });

    it("should auto-set intervals to [30] when enabling with empty intervals", async () => {
      await prisma.reminderSettings.create({
        data: {
          userId,
          enabled: false,
          intervals: [],
          muteWhenInLesson: false,
        },
      });

      const res = await request(app)
        .put("/api/reminder-settings")
        .set("Authorization", `Bearer ${authToken}`)
        .send({ enabled: true })
        .expect(200);

      expect(res.body.enabled).toBe(true);
      expect(res.body.intervals).toEqual([30]);
    });

    it("should return 400 for invalid interval values", async () => {
      await prisma.reminderSettings.create({
        data: {
          userId,
          enabled: false,
          intervals: [],
          muteWhenInLesson: false,
        },
      });

      const res = await request(app)
        .put("/api/reminder-settings")
        .set("Authorization", `Bearer ${authToken}`)
        .send({ intervals: [5, 20] })
        .expect(400);

      expect(res.body.error).toBe(
        "Недопустимый интервал напоминания. Допустимые значения: 5, 10, 15, 30, 60 минут"
      );
    });

    it("should return 400 for duplicate intervals", async () => {
      await prisma.reminderSettings.create({
        data: {
          userId,
          enabled: false,
          intervals: [],
          muteWhenInLesson: false,
        },
      });

      const res = await request(app)
        .put("/api/reminder-settings")
        .set("Authorization", `Bearer ${authToken}`)
        .send({ intervals: [5, 5, 30] })
        .expect(400);

      expect(res.body.error).toBe("Такой интервал уже добавлен");
    });

    it("should allow partial update", async () => {
      await prisma.reminderSettings.create({
        data: {
          userId,
          enabled: true,
          intervals: [5, 30],
          muteWhenInLesson: false,
        },
      });

      const res = await request(app)
        .put("/api/reminder-settings")
        .set("Authorization", `Bearer ${authToken}`)
        .send({ muteWhenInLesson: true })
        .expect(200);

      expect(res.body.enabled).toBe(true);
      expect(res.body.intervals).toEqual([5, 30]);
      expect(res.body.muteWhenInLesson).toBe(true);
    });

    it("should lazy-create settings if not exists", async () => {
      const res = await request(app)
        .put("/api/reminder-settings")
        .set("Authorization", `Bearer ${authToken}`)
        .send({ enabled: true, intervals: [15] })
        .expect(200);

      expect(res.body.enabled).toBe(true);
      expect(res.body.intervals).toEqual([15]);
    });

    it("should turn call notifications off without touching reminders", async () => {
      await prisma.reminderSettings.create({
        data: { userId, enabled: true, intervals: [5, 30], muteWhenInLesson: false },
      });

      const res = await request(app)
        .put("/api/reminder-settings")
        .set("Authorization", `Bearer ${authToken}`)
        .send({ callNotificationsEnabled: false })
        .expect(200);

      expect(res.body).toEqual({
        enabled: true,
        intervals: [5, 30],
        muteWhenInLesson: false,
        callNotificationsEnabled: false,
        newsNotificationsEnabled: false,
      });
      const stored = await prisma.reminderSettings.findUniqueOrThrow({ where: { userId } });
      expect(stored.callNotificationsEnabled).toBe(false);
      expect(stored.enabled).toBe(true);
    });

    it("should keep call notifications unchanged when the field is omitted", async () => {
      await prisma.reminderSettings.create({
        data: { userId, enabled: false, intervals: [], callNotificationsEnabled: false },
      });

      const res = await request(app)
        .put("/api/reminder-settings")
        .set("Authorization", `Bearer ${authToken}`)
        .send({ muteWhenInLesson: true })
        .expect(200);

      expect(res.body.callNotificationsEnabled).toBe(false);
    });

    it.each([["true"], [1], [null]])(
      "should return 400 when callNotificationsEnabled is %p",
      async (value) => {
        const res = await request(app)
          .put("/api/reminder-settings")
          .set("Authorization", `Bearer ${authToken}`)
          .send({ callNotificationsEnabled: value })
          .expect(400);

        expect(res.body.error).toBe("Некорректное значение настройки уведомлений о звонках");
      }
    );
  });
});
