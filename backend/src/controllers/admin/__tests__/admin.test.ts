import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import request from "supertest";
import { faker } from "@faker-js/faker";
import { app } from "../../../index";
import { prisma } from "../../../lib/prisma";
import { generateAdminToken, generateToken, hashPassword } from "../../../utils/auth";
import { uniqueEmail } from "../../../__tests__/helpers";

jest.mock("node-cron", () => ({ schedule: jest.fn() }));

describe("admin integration tests", () => {
  const adminEmail = "admin@test.com";
  const adminPassword = "TestAdmin123";
  let adminToken: string;

  beforeAll(async () => {
    process.env.ADMIN_EMAIL = adminEmail;
    process.env.ADMIN_PASSWORD_HASH = await hashPassword(adminPassword);
    adminToken = generateAdminToken({ email: adminEmail, isAdmin: true });
  });

  afterAll(() => {
    delete process.env.ADMIN_EMAIL;
    delete process.env.ADMIN_PASSWORD_HASH;
  });

  describe("POST /api/admin/login", () => {
    it("should return token with valid credentials", async () => {
      const res = await request(app)
        .post("/api/admin/login")
        .send({ email: adminEmail, password: adminPassword })
        .expect(200);

      expect(res.body.token).toBeDefined();
      expect(typeof res.body.token).toBe("string");
    });

    it("should return 401 with wrong password", async () => {
      const res = await request(app)
        .post("/api/admin/login")
        .send({ email: adminEmail, password: "wrongPassword123" })
        .expect(401);

      expect(res.body.error).toBe("Неверный email или пароль");
    });

    it("should return 401 when password equals stored hash literally (regression: plain compare removed)", async () => {
      const res = await request(app)
        .post("/api/admin/login")
        .send({
          email: adminEmail,
          password: process.env.ADMIN_PASSWORD_HASH,
        })
        .expect(401);

      expect(res.body.error).toBe("Неверный email или пароль");
    });

    it("should accept email with different letter case (regression: email normalization)", async () => {
      const res = await request(app)
        .post("/api/admin/login")
        .send({ email: adminEmail.toUpperCase(), password: adminPassword })
        .expect(200);

      expect(res.body.token).toBeDefined();
    });

    it("should return 401 with wrong email", async () => {
      const res = await request(app)
        .post("/api/admin/login")
        .send({ email: "wrong@test.com", password: adminPassword })
        .expect(401);

      expect(res.body.error).toBe("Неверный email или пароль");
    });

    it("should return 400 when email is missing", async () => {
      await request(app).post("/api/admin/login").send({ password: adminPassword }).expect(400);
    });

    it("should return 400 when password is missing", async () => {
      await request(app).post("/api/admin/login").send({ email: adminEmail }).expect(400);
    });

    it("should return 400 with invalid email format", async () => {
      await request(app)
        .post("/api/admin/login")
        .send({ email: "not-an-email", password: adminPassword })
        .expect(400);
    });
  });

  describe("GET /api/admin/overview", () => {
    let userId: string;
    let studentId: string;

    beforeAll(async () => {
      const user = await prisma.user.create({
        data: {
          email: uniqueEmail(),
          password: "hashed",
          name: faker.person.fullName(),
        },
      });
      userId = user.id;
      const student = await prisma.student.create({ data: { name: "Ученик", tutorId: userId } });
      studentId = student.id;
    });

    afterAll(async () => {
      await prisma.user.delete({ where: { id: userId } });
    });

    it("should return system overview with admin token", async () => {
      const res = await request(app)
        .get("/api/admin/overview")
        .set("Authorization", `Bearer ${adminToken}`)
        .expect(200);

      expect(res.body).toHaveProperty("usersCount");
      expect(res.body).toHaveProperty("studentsCount");
      expect(res.body).toHaveProperty("lessonsCount");
      expect(res.body).toHaveProperty("serverUptime");
      expect(typeof res.body.usersCount).toBe("number");
      expect(typeof res.body.serverUptime).toBe("number");
      expect(res.body.usersCount).toBeGreaterThanOrEqual(1);
    });

    it("should return 401 without token", async () => {
      await request(app).get("/api/admin/overview").expect(401);
    });

    it("should show seven-day call coverage, weighted relay bitrate, and fresh coturn status", async () => {
      const now = new Date("2047-01-08T12:00:00.000Z");
      const clock = jest.spyOn(Date, "now").mockReturnValue(now.getTime());
      const originalPath = process.env.TURN_STATUS_FILE;
      const directory = await mkdtemp(join(tmpdir(), "admin-turn-status-"));
      const path = join(directory, "status.json");
      process.env.TURN_STATUS_FILE = path;
      const recent = new Date("2047-01-07T12:00:00.000Z");
      const cutoff = new Date("2047-01-01T12:00:00.000Z");
      const old = new Date(cutoff.getTime() - 1);
      const record = {
        tutorId: userId,
        studentId,
        callerKind: "TUTOR",
        status: "COMPLETED",
        startedAt: recent,
        endedAt: recent,
      } as const;
      const countUsers = prisma.user.count.bind(prisma.user);
      const countUsersSpy = jest.spyOn(prisma.user, "count");
      try {
        await prisma.callRecord.createMany({
          data: [
            record,
            { ...record, mediaRoute: "DIRECT", startedAt: cutoff, endedAt: cutoff },
            { ...record, mediaRoute: "RELAY" },
            {
              ...record,
              mediaRoute: "RELAY",
              relayProtocols: 3,
              relayMeasuredMs: 1_000n,
              relayBytesSent: 125_000n,
              relayBytesReceived: 250_000n,
              relayPeakSendBps: 1_000_000,
              relayPeakReceiveBps: 2_000_000,
            },
            {
              ...record,
              mediaRoute: "RELAY",
              relayProtocols: 5,
              relayMeasuredMs: 3_000n,
              relayBytesSent: 750_000n,
              relayBytesReceived: 150_000n,
              relayPeakSendBps: 2_000_000,
              relayPeakReceiveBps: 400_000,
            },
            { ...record, mediaRoute: "RELAY", startedAt: old, endedAt: old },
            { ...record, status: "FAILED", mediaRoute: "RELAY" },
          ],
        });
        await writeFile(
          path,
          JSON.stringify({
            version: 1,
            collectedAt: now.toISOString(),
            activeAllocations: 0,
            totalQuota: 16,
            maxBps: 1_048_576,
            bpsCapacity: 8_388_608,
            rejectedAllocations486: null,
          })
        );
        const token = generateAdminToken({ email: adminEmail, isAdmin: true });
        countUsersSpy.mockImplementationOnce((args) => {
          clock.mockReturnValue(now.getTime() + 30_000);
          return countUsers(args);
        });

        const res = await request(app)
          .get("/api/admin/overview")
          .set("Authorization", `Bearer ${token}`)
          .expect(200);

        expect(res.body.callTransport).toEqual({
          completedCalls: 5,
          knownRouteCalls: 4,
          relayCalls: 3,
          routeCoverage: 0.8,
          relayShare: 0.75,
          relayProtocolCalls: { udp: 2, tcp: 1, tls: 1 },
          relayBitrate: {
            measuredCalls: 2,
            averageSendBps: 1_750_000,
            averageReceiveBps: 800_000,
            peakSendBps: 2_000_000,
            peakReceiveBps: 2_000_000,
          },
        });
        expect(res.body.turnStatus).toEqual({
          collectedAt: now.toISOString(),
          validForMs: 180_000,
          activeAllocations: 0,
          totalQuota: 16,
          maxBps: 1_048_576,
          bpsCapacity: 8_388_608,
          reservedAllocationCapacity: 8,
          rejectedAllocations486: null,
        });
      } finally {
        countUsersSpy.mockRestore();
        clock.mockRestore();
        if (originalPath === undefined) delete process.env.TURN_STATUS_FILE;
        else process.env.TURN_STATUS_FILE = originalPath;
        await rm(directory, { recursive: true, force: true });
        await prisma.callRecord.deleteMany({ where: { tutorId: userId } });
      }
    });

    it("should reject regular user token", async () => {
      const userToken = generateToken({
        userId: "test",
        email: "user@test.com",
      });

      await request(app)
        .get("/api/admin/overview")
        .set("Authorization", `Bearer ${userToken}`)
        .expect(403);
    });
  });
});
