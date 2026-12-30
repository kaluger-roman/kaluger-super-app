import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { createECDH, randomBytes, randomUUID } from "crypto";
import type { Request, Response } from "express";
import { Router } from "express";
import { findLatestMailFor, clearTestMailbox } from "../lib/testMailbox";
import { clearTestPushSink, listTestPushes } from "../lib/testPushSink";
import { prisma } from "../lib/prisma";
import { prepareMaterial, approvalDigest, publicationDigest } from "../services/newsEditorial";
import { publishNews } from "../services/newsPublication";
import { notifyIncomingCall } from "../services/callNotification";
import { sendPushToUser } from "../services/pushNotification";
import { getWebSocketManager } from "../lib/wsManager";
import { generateAdminToken } from "../utils/auth";
import { generateStudentToken } from "../utils/studentAuth";
import { generateVerificationCode, getVerificationCodeExpiry } from "../utils/verification";
import { hashPassword, generateToken, normalizeEmail } from "../utils";
import {
  ALERT_DEFINITIONS,
  BACKUP_FILE_EXTENSION,
  OFFSITE_LAST_PULL_FILE,
  OFFSITE_STORAGE_FILE,
  RESTORE_CHECK_FILE,
  getBackupDir,
  runAlertChecks,
} from "../services";

export const testRouter = Router();

testRouter.post("/reset", async (_req: Request, res: Response) => {
  await prisma.scheduledReminder.deleteMany();
  await prisma.pushSubscription.deleteMany();
  await prisma.pushEndpointEpoch.deleteMany();
  await prisma.reminderSettings.deleteMany();
  await prisma.callRecord.deleteMany();
  await prisma.lesson.deleteMany();
  await prisma.studentInvitation.deleteMany();
  await prisma.studentUser.deleteMany();
  await prisma.student.deleteMany();
  await prisma.taxRatePeriod.deleteMany();
  await prisma.passwordResetToken.deleteMany();
  await prisma.newsReadStatus.deleteMany();
  await prisma.newsItem.deleteMany();
  await prisma.user.deleteMany();
  await prisma.backupSettings.deleteMany();
  await prisma.adminAlert.deleteMany();
  await prisma.adminSettings.deleteMany();
  clearTestMailbox();
  clearTestPushSink();
  res.status(204).end();
});

testRouter.get("/mailbox/:email", (req: Request, res: Response) => {
  const entry = findLatestMailFor(req.params.email);
  if (!entry) {
    return res.status(404).json({ error: "Письмо не найдено" });
  }
  return res.json(entry);
});

testRouter.delete("/mailbox", (_req: Request, res: Response) => {
  clearTestMailbox();
  res.status(204).end();
});

testRouter.post("/users", async (req: Request, res: Response) => {
  const { email: rawEmail, password, name, taxEnabled } = req.body;
  const email = normalizeEmail(rawEmail);
  const hashed = await hashPassword(password);
  const user = await prisma.user.create({
    data: {
      email,
      password: hashed,
      name,
      isEmailVerified: true,
      taxEnabled: Boolean(taxEnabled),
    },
  });
  const token = generateToken({
    userId: user.id,
    email: user.email,
    tokenVersion: user.tokenVersion,
  });
  res.status(201).json({
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      isEmailVerified: user.isEmailVerified,
      taxEnabled: user.taxEnabled,
    },
    token,
  });
});

testRouter.post("/users/:userId/tax-periods", async (req: Request, res: Response) => {
  const { userId } = req.params;
  const periods: Array<{ startDate: string; rate: number }> = req.body.periods;
  await prisma.taxRatePeriod.deleteMany({ where: { userId } });
  if (periods.length > 0) {
    await prisma.taxRatePeriod.createMany({
      data: periods.map((p) => ({
        userId,
        startDate: new Date(p.startDate),
        rate: p.rate,
      })),
    });
  }
  await prisma.user.update({
    where: { id: userId },
    data: { taxEnabled: req.body.taxEnabled ?? true },
  });
  const stored = await prisma.taxRatePeriod.findMany({
    where: { userId },
    orderBy: { startDate: "asc" },
  });
  res.json({ periods: stored });
});

testRouter.post("/users/:userId/students", async (req: Request, res: Response) => {
  const { userId } = req.params;
  const data = req.body;
  const student = await prisma.student.create({
    data: {
      tutorId: userId,
      name: data.name,
      contactMethod: data.contactMethod ?? "WHATSAPP",
      hourlyRate: data.hourlyRate ?? null,
      commissionAmount: data.commissionAmount ?? 0,
      grade: data.grade ?? null,
      phone: data.phone ?? null,
      notes: data.notes ?? null,
      archived: Boolean(data.archived),
      archivedAt: data.archived ? new Date() : null,
      archiveReason: data.archived ? (data.archiveReason ?? "COMPLETED_STUDIES") : null,
    },
  });
  res.status(201).json({ student });
});

testRouter.post("/lessons", async (req: Request, res: Response) => {
  const data = req.body;
  const lesson = await prisma.lesson.create({
    data: {
      tutorId: data.tutorId,
      studentId: data.studentId,
      subject: data.subject ?? "MATHEMATICS",
      lessonType: data.lessonType ?? "SCHOOL",
      startTime: new Date(data.startTime),
      endTime: new Date(data.endTime),
      price: data.price ?? null,
      status: data.status ?? "SCHEDULED",
      isPaid: Boolean(data.isPaid),
      paymentDate: data.paymentDate ? new Date(data.paymentDate) : null,
      receivedAmount: data.isPaid ? (data.receivedAmount ?? data.price ?? 0) : null,
      isRecurring: Boolean(data.isRecurring),
      isTaxExempt: Boolean(data.isTaxExempt),
    },
  });
  res.status(201).json({ lesson });
});

testRouter.patch("/lessons/:id", async (req: Request, res: Response) => {
  const { id } = req.params;
  const data: Record<string, unknown> = {};
  if (req.body.startTime !== undefined) data.startTime = new Date(req.body.startTime);
  if (req.body.endTime !== undefined) data.endTime = new Date(req.body.endTime);
  if (req.body.status !== undefined) data.status = req.body.status;
  if (req.body.isPaid === true) {
    const current = await prisma.lesson.findUniqueOrThrow({
      where: { id },
      select: { price: true },
    });
    data.isPaid = true;
    data.receivedAmount = req.body.receivedAmount ?? current.price ?? 0;
  } else if (req.body.isPaid === false) {
    data.isPaid = false;
    data.receivedAmount = null;
  } else if (req.body.receivedAmount !== undefined) {
    data.receivedAmount = req.body.receivedAmount;
  }
  if (req.body.paymentDate !== undefined) {
    data.paymentDate = req.body.paymentDate ? new Date(req.body.paymentDate) : null;
  }
  const lesson = await prisma.lesson.update({ where: { id }, data });
  res.json({ lesson });
});

testRouter.get("/lessons", async (req: Request, res: Response) => {
  const tutorId = req.query.tutorId as string | undefined;
  const lessons = await prisma.lesson.findMany({
    where: tutorId ? { tutorId } : undefined,
    orderBy: { startTime: "asc" },
  });
  res.json({ lessons });
});

testRouter.get("/users/:userId/students", async (req: Request, res: Response) => {
  const { userId } = req.params;
  const archived = req.query.archived === "true";
  const students = await prisma.student.findMany({
    where: { tutorId: userId, archived },
  });
  res.json({ students });
});

testRouter.post("/news", async (req: Request, res: Response) => {
  const items = (req.body.items ?? []) as Array<{
    title: string;
    content: string;
    publishedAt?: string;
    version?: string;
    summary?: string;
    illustrated?: boolean;
  }>;
  const fixture = "e2e-news.png";
  if (items.some((item) => item.illustrated)) {
    const directory = resolve(process.env.NEWS_VIDEO_DIR || "news-videos");
    await mkdir(directory, { recursive: true });
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAACXBIWXMAAAABAAAAAQBPJcTWAAAAGUlEQVR4nGNkYPjPQApgIUn1qIZRDUNKAwBsIAE94xryDgAAAABJRU5ErkJggg==",
      "base64"
    );
    await writeFile(resolve(directory, fixture), png, { flag: "wx" }).catch(
      (error: NodeJS.ErrnoException) => {
        if (error.code !== "EEXIST") throw error;
      }
    );
  }
  await prisma.$transaction(
    items.map((item, idx) =>
      prisma.newsItem.create({
        data: {
          id: randomUUID(),
          summary: item.summary,
          images: item.illustrated
            ? {
                create: [
                  {
                    position: 1,
                    file: fixture,
                    alt: "Первый пример",
                    caption: "Первая иллюстрация",
                    afterBlock: 1,
                  },
                  {
                    position: 2,
                    file: fixture,
                    alt: "Второй пример",
                    caption: "Вторая иллюстрация",
                  },
                ],
              }
            : undefined,
          title: item.title,
          content: item.content,
          version: item.version ?? null,
          publishedAt: item.publishedAt
            ? new Date(item.publishedAt)
            : new Date(Date.now() - idx * 60_000),
        },
      })
    )
  );
  const stored = await prisma.newsItem.findMany({
    orderBy: [{ publishedAt: "desc" }, { id: "desc" }],
  });
  res.json({ items: stored });
});

testRouter.post("/news/publish", async (_req: Request, res: Response) => {
  if (process.env.NODE_ENV !== "test" || process.env.E2E !== "1") return res.sendStatus(404);
  try {
    const title = "Новый обзор расписания";
    const body = "Откройте расписание на неделю.";
    const version = "e2e-" + randomUUID();
    const material = await prepareMaterial({
      version,
      releaseDate: new Date().toISOString().slice(0, 10),
      title,
      content: body,
      summary: body,
      push: { title, body },
    });
    const testPackage = {
      ...material,
      approval: {
        decision: "send" as const,
        approvedAt: new Date().toISOString(),
        digest: approvalDigest(material, "send"),
      },
    };
    const { id } = await publishNews(testPackage, version, publicationDigest(testPackage));
    return res.json({ id, title, url: material.url, body });
  } catch {
    return res.status(500).json({ error: "Не удалось подготовить тестовую новость" });
  }
});

testRouter.post("/users/:userId/check-push", async (req: Request, res: Response) => {
  if (process.env.NODE_ENV !== "test" || process.env.E2E !== "1") return res.sendStatus(404);
  const { userId } = req.params;
  const kind = req.body.kind;
  try {
    if (kind === "incoming_call") {
      const sent = await notifyIncomingCall(
        { kind: "tutor", id: userId },
        { kind, callId: randomUUID(), callerName: "Тест", recipientKind: "tutor" }
      );
      return res.json({ sent });
    }
    if (kind !== "lesson_reminder") return res.sendStatus(400);
    const settings = await prisma.reminderSettings.findUnique({ where: { userId } });
    if (!settings?.enabled) return res.json({ sent: 0 });
    return res.json(
      await sendPushToUser(userId, {
        title: "Тест",
        body: "Проверка напоминания",
        tag: "test-lesson",
        data: { type: kind, lessonId: randomUUID(), url: "/schedule" },
      })
    );
  } catch {
    return res.status(500).json({ error: "Не удалось проверить уведомление" });
  }
});

testRouter.post("/run-lesson-status-tick", async (_req: Request, res: Response) => {
  const { updateLessonStatuses } = await import("../services/lessonStatusUpdater");
  await updateLessonStatuses();
  res.status(204).end();
});

testRouter.post("/run-recurring-lessons-tick", async (_req: Request, res: Response) => {
  const { processRecurringLessons } = await import("../services/recurringLessons");
  await processRecurringLessons();
  res.status(204).end();
});

testRouter.get("/users/:userId/scheduled-reminders", async (req: Request, res: Response) => {
  const { userId } = req.params;
  const reminders = await prisma.scheduledReminder.findMany({
    where: { userId },
    orderBy: { scheduledAt: "asc" },
  });
  res.json({ reminders });
});

testRouter.get("/users/:userId/push-subscriptions", async (req: Request, res: Response) => {
  const { userId } = req.params;
  const subscriptions = await prisma.pushSubscription.findMany({
    where: { userId },
  });
  res.json({ subscriptions });
});

testRouter.post("/students/:studentId/student-user", async (req: Request, res: Response) => {
  const { studentId } = req.params;
  const { name, email, password, isEmailVerified, withCode } = req.body;
  const hashed = await hashPassword(password);
  const code = withCode ? generateVerificationCode() : null;
  const studentUser = await prisma.studentUser.create({
    data: {
      email: normalizeEmail(email),
      password: hashed,
      name,
      studentId,
      isEmailVerified: Boolean(isEmailVerified),
      verificationCode: code,
      verificationCodeExpiry: code ? getVerificationCodeExpiry() : null,
      verificationCodeSentAt: code ? new Date() : null,
    },
  });
  const token = generateStudentToken({
    studentUserId: studentUser.id,
    email: studentUser.email,
    isStudent: true,
    tokenVersion: studentUser.tokenVersion,
  });
  res.status(201).json({
    studentUser: {
      id: studentUser.id,
      email: studentUser.email,
      name: studentUser.name,
      isEmailVerified: studentUser.isEmailVerified,
    },
    token,
    verificationCode: code,
  });
});

// Lets e2e wait until a student's socket is registered before the tutor calls them.
testRouter.get("/ws/students/:studentUserId", (req: Request, res: Response) => {
  const socket = getWebSocketManager()?.getConnection("student", req.params.studentUserId);
  res.json({ connected: socket !== undefined });
});

testRouter.get("/ws/tutors/:userId", (req: Request, res: Response) => {
  const socket = getWebSocketManager()?.getConnection("tutor", req.params.userId);
  res.json({ connected: socket !== undefined });
});

// Drops a registered socket without a close handshake, like a phone losing the network.
testRouter.post("/ws/students/:studentUserId/drop", (req: Request, res: Response) => {
  const socket = getWebSocketManager()?.getConnection("student", req.params.studentUserId);
  socket?.terminate();
  res.json({ dropped: socket !== undefined });
});

testRouter.post("/ws/tutors/:userId/drop", (req: Request, res: Response) => {
  const socket = getWebSocketManager()?.getConnection("tutor", req.params.userId);
  socket?.terminate();
  res.json({ dropped: socket !== undefined });
});

// Seeds a device subscription of a student (`studentUserId`) or a tutor (`userId`). The keys are
// a real P-256 pair, so the backend can encrypt pushes to it like to a browser.
testRouter.post("/push-subscriptions", async (req: Request, res: Response) => {
  const { endpoint, userId, studentUserId, newsProtocol } = req.body;
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  const subscription = await prisma.pushSubscription.create({
    data: {
      endpoint,
      p256dh: ecdh.getPublicKey().toString("base64url"),
      auth: randomBytes(16).toString("base64url"),
      userId: userId ?? null,
      studentUserId: studentUserId ?? null,
      newsProtocol: userId && newsProtocol === 1 ? 1 : 0,
      bindingEpoch: userId && newsProtocol === 1 ? new Date() : null,
    },
  });
  res.status(201).json({ id: subscription.id, endpoint: subscription.endpoint });
});

// A seeded subscription's endpoint points here; lib/webPush hands such pushes to the sink.
testRouter.get("/push-sink/:key", (req: Request, res: Response) => {
  res.json({ pushes: listTestPushes(req.params.key) });
});

testRouter.post("/call-records", async (req: Request, res: Response) => {
  const { tutorId, studentId, lessonId, callerKind, status, startedAt, durationSeconds } = req.body;
  const started = startedAt ? new Date(startedAt) : new Date();
  const record = await prisma.callRecord.create({
    data: {
      tutorId,
      studentId,
      lessonId: lessonId ?? null,
      callerKind: callerKind ?? "TUTOR",
      status: status ?? "COMPLETED",
      startedAt: started,
      endedAt: durationSeconds ? new Date(started.getTime() + durationSeconds * 1000) : null,
      durationSeconds: durationSeconds ?? null,
    },
  });
  res.status(201).json({ record });
});

testRouter.post("/admin/token", (_req: Request, res: Response) => {
  const email = process.env.ADMIN_EMAIL || "admin@e2e.local";
  const token = generateAdminToken({ email, isAdmin: true });
  res.status(201).json({ token });
});

testRouter.delete("/backup/files", async (_req: Request, res: Response) => {
  const fs = await import("fs");
  const path = await import("path");
  const dir = getBackupDir();
  const offsiteStatusFiles = [OFFSITE_LAST_PULL_FILE, RESTORE_CHECK_FILE, OFFSITE_STORAGE_FILE];
  for (const file of fs.readdirSync(dir)) {
    if (file.endsWith(BACKUP_FILE_EXTENSION) || offsiteStatusFiles.includes(file)) {
      fs.unlinkSync(path.join(dir, file));
    }
  }
  res.status(204).end();
});

// `types` narrows the run: checks backed by the host (disk space) are not deterministic in e2e.
testRouter.post("/admin/run-alert-checks", async (req: Request, res: Response) => {
  const { types } = (req.body ?? {}) as { types?: unknown };
  const requested = Array.isArray(types)
    ? types.filter((type): type is string => typeof type === "string")
    : null;
  const definitions = requested
    ? ALERT_DEFINITIONS.filter(({ type }) => requested.includes(type))
    : ALERT_DEFINITIONS;
  await runAlertChecks(definitions, new Date());
  res.json({ ok: true });
});

testRouter.delete("/admin/alerts", async (_req: Request, res: Response) => {
  await prisma.adminAlert.deleteMany();
  await prisma.adminSettings.deleteMany();
  res.json({ ok: true });
});
