import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import type { Prisma } from "@prisma/client";
import request from "supertest";
import { app } from "../../../index";
import { prisma } from "../../../lib/prisma";
import { withLessonWriteTransaction } from "../../../lib/lessonWriteTransaction";
import type { ConfirmTaxRuleRequest, TaxRulePreview } from "../../../types";
import { generateToken } from "../../../utils/auth";
import { generateStudentToken } from "../../../utils/studentAuth";
import { uniqueEmail } from "../../../__tests__/helpers";

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const RULE_CONFLICT = "STUDENT_TAX_RULE_CONFLICT";
const dateAt = (offset: number) => new Date(Date.now() + offset * DAY_MS);

const waitForTutorWriteQueue = async (tutorId: string) => {
  const deadline = Date.now() + 2000;
  while (Date.now() < deadline) {
    const [result] = await prisma.$queryRaw<{ queued: boolean }[]>`
      SELECT EXISTS (
        SELECT 1 FROM pg_locks
        WHERE locktype = 'advisory' AND classid = 1001::oid
          AND objid = hashtext(${tutorId})::oid AND NOT granted
      ) AS queued
    `;
    if (result.queued) return;
    await delay(10);
  }
  throw new Error("The lesson create did not wait for the tutor lock");
};

describe("student tax rule confirmation", () => {
  let tutorId: string;
  let studentId: string;
  let token: string;
  const testTutors: string[] = [];

  const createTutor = async () => {
    const tutor = await prisma.user.create({
      data: { email: uniqueEmail(), password: "x", name: "Репетитор" },
    });
    testTutors.push(tutor.id);
    return { tutor, token: generateToken({ userId: tutor.id, email: tutor.email }) };
  };

  const baseUrl = () => `/api/students/${studentId}/tax-rule`;
  const getPreview = (bearer = token) =>
    request(app).get(`${baseUrl()}/preview`).set("Authorization", `Bearer ${bearer}`);
  const putRule = (body: object, bearer = token) =>
    request(app).put(baseUrl()).set("Authorization", `Bearer ${bearer}`).send(body);

  const preview = async () => (await getPreview().expect(200)).body as TaxRulePreview;
  const command = (overrides: Partial<ConfirmTaxRuleRequest> = {}): ConfirmTaxRuleRequest => ({
    taxRule: "withoutTax",
    expectedRuleRevision: 0,
    includePaid: false,
    resetExceptions: false,
    lessons: [],
    expectedChangedLessonCount: 0,
    expectedAffectedPaymentCount: 0,
    ...overrides,
  });
  const selected = (snapshot: TaxRulePreview, ids: string[]) =>
    snapshot.lessons
      .filter(({ id }) => ids.includes(id))
      .map(({ id, revision }) => ({ id, revision }));

  const createLesson = (
    days: number,
    overrides: Partial<Prisma.LessonUncheckedCreateInput> = {}
  ) => {
    const startTime = dateAt(days);
    return prisma.lesson.create({
      data: {
        tutorId,
        studentId,
        startTime,
        endTime: new Date(startTime.getTime() + HOUR_MS),
        status: days < 0 ? "COMPLETED" : "SCHEDULED",
        price: 1000,
        ...overrides,
      },
    });
  };

  const readStudent = () =>
    prisma.student.findUniqueOrThrow({
      where: { id: studentId },
      select: { taxRule: true, taxRuleRevision: true },
    });
  const readLessons = () =>
    prisma.lesson.findMany({
      where: { tutorId, studentId },
      orderBy: { startTime: "asc" },
    });

  beforeEach(async () => {
    const owner = await createTutor();
    tutorId = owner.tutor.id;
    token = owner.token;
    const student = await prisma.student.create({
      data: { name: "Ученик", contactMethod: "WHATSAPP", tutorId, taxRule: null },
    });
    studentId = student.id;
  });

  afterEach(async () => {
    await prisma.studentUser.deleteMany({ where: { student: { tutorId: { in: testTutors } } } });
    await prisma.user.deleteMany({ where: { id: { in: testTutors } } });
    testTutors.length = 0;
  });

  afterAll(() => prisma.$disconnect());

  it("returns all dates and statuses and commits exactly the reviewed selection", async () => {
    const past = await Promise.all(
      Array.from({ length: 15 }, (_, index) =>
        createLesson(index - 15, index === 0 ? { status: "CANCELLED", taxSource: "LEGACY" } : {})
      )
    );
    const upcoming = await createLesson(3, { status: "RESCHEDULED" });
    const retained = await createLesson(4);
    const snapshot = await preview();
    expect(snapshot).toMatchObject({ studentId, taxRule: "unset", taxRuleRevision: 0 });
    expect(snapshot.lessons.map(({ id }) => id)).toEqual([
      ...past.map(({ id }) => id),
      upcoming.id,
      retained.id,
    ]);
    expect(snapshot.lessons[0]).toMatchObject({
      status: "CANCELLED",
      tax: { mode: "withTax", source: "legacy" },
      payment: { kind: "unpaid" },
    });
    expect(snapshot.lessons[0].revision).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(Date.parse(snapshot.asOf)).toBeGreaterThan(Date.parse(snapshot.lessons[0].startTime));
    const added = await createLesson(-2.5);
    const chosen = selected(snapshot, [...past.map(({ id }) => id), upcoming.id]);
    const input = command({ lessons: chosen, expectedChangedLessonCount: 16 });
    const response = await putRule(input).expect(200);
    expect(response.body).toEqual({
      studentId,
      taxRule: "withoutTax",
      taxRuleRevision: 1,
      changedLessonIds: chosen.map(({ id }) => id).sort(),
      changedLessonsUpdatedAt: expect.any(String),
      affectedPaymentCount: 0,
    });
    const saved = await readLessons();
    expect(saved.find(({ id }) => id === added.id)).toMatchObject({ isTaxExempt: false });
    expect(saved.find(({ id }) => id === retained.id)).toMatchObject({ isTaxExempt: false });
    expect(saved.filter(({ isTaxExempt }) => isTaxExempt)).toHaveLength(16);
    expect(
      new Set(
        saved
          .filter(({ isTaxExempt }) => isTaxExempt)
          .map(({ updatedAt }) => updatedAt.toISOString())
      )
    ).toEqual(new Set([response.body.changedLessonsUpdatedAt]));
    expect(saved[0]).toMatchObject({ status: "CANCELLED", taxSource: "AUTOMATIC" });

    expect((await putRule(input).expect(409)).body.code).toBe(RULE_CONFLICT);
    expect(await readLessons()).toEqual(saved);
    expect(await readStudent()).toEqual({ taxRule: "WITHOUT_TAX", taxRuleRevision: 1 });
  });

  it("advances every selected lesson past the newest existing revision with one reported timestamp", async () => {
    const first = await createLesson(-2);
    const second = await createLesson(2);
    const newerRevision = new Date(Date.now() + 60_000);
    await prisma.lesson.update({ where: { id: first.id }, data: { updatedAt: newerRevision } });
    const chosen = selected(await preview(), [first.id, second.id]);
    const response = await putRule(
      command({ lessons: chosen, expectedChangedLessonCount: 2 })
    ).expect(200);
    const updated = (await readLessons()).filter(({ id }) => id === first.id || id === second.id);
    expect(new Set(updated.map(({ updatedAt }) => updatedAt.toISOString()))).toEqual(
      new Set([response.body.changedLessonsUpdatedAt])
    );
    expect(Date.parse(response.body.changedLessonsUpdatedAt)).toBeGreaterThan(
      newerRevision.getTime()
    );
  });

  it("requires both opt-ins for a paid manual exception and checks expected counts", async () => {
    const amount = await createLesson(-2, { isPaid: true, receivedAmount: 1800 });
    const zero = await createLesson(1, { isPaid: true, receivedAmount: 0 });
    const manual = await createLesson(2, { taxSource: "MANUAL" });
    const matching = await createLesson(3, {
      isPaid: true,
      receivedAmount: 1500,
      isTaxExempt: true,
      taxSource: "MANUAL",
    });
    const chosen = selected(await preview(), [amount.id, zero.id, manual.id, matching.id]);
    const confirm = command({
      lessons: chosen,
      expectedChangedLessonCount: 4,
      expectedAffectedPaymentCount: 1,
      includePaid: true,
      resetExceptions: true,
    });
    const unchanged = await readLessons();
    for (const corrections of [
      { includePaid: false },
      { resetExceptions: false },
      { expectedChangedLessonCount: 3 },
      { expectedAffectedPaymentCount: 2 },
    ]) {
      expect((await putRule({ ...confirm, ...corrections }).expect(409)).body.code).toBe(
        RULE_CONFLICT
      );
    }
    expect(await readLessons()).toEqual(unchanged);
    expect(await readStudent()).toEqual({ taxRule: null, taxRuleRevision: 0 });
    const { body } = await putRule(confirm).expect(200);
    expect(body.changedLessonIds).toHaveLength(4);
    expect(body.affectedPaymentCount).toBe(1);
    expect((await readLessons()).find(({ id }) => id === zero.id)).toMatchObject({
      receivedAmount: zero.receivedAmount,
      taxSource: "AUTOMATIC",
      isTaxExempt: true,
    });
  });

  it("rejects all writes when a selected row changes or disappears", async () => {
    const first = await createLesson(-1);
    const second = await createLesson(1);
    const snapshot = await preview();
    const confirmation = command({
      lessons: selected(snapshot, [first.id, second.id]),
      expectedChangedLessonCount: 2,
    });
    await prisma.lesson.update({ where: { id: second.id }, data: { status: "CANCELLED" } });
    expect((await putRule(confirmation).expect(409)).body.code).toBe(RULE_CONFLICT);
    await prisma.lesson.delete({ where: { id: second.id } });
    expect((await putRule(confirmation).expect(409)).body.code).toBe(RULE_CONFLICT);
    expect(await readStudent()).toEqual({ taxRule: null, taxRuleRevision: 0 });
    expect(await readLessons()).toEqual([first]);
  });

  it("rejects a selected row of another student and invalid input", async () => {
    const other = await prisma.student.create({
      data: { name: "Другой ученик", contactMethod: "WHATSAPP", tutorId },
    });
    const foreign = await createLesson(-1, { studentId: other.id });
    const own = await createLesson(1);
    const snapshot = await preview();
    const [existing] = selected(snapshot, [own.id]);
    const input = command({ lessons: [existing], expectedChangedLessonCount: 1 });

    expect(
      (await putRule({ ...input, lessons: [{ ...existing, id: foreign.id }] }).expect(409)).body
        .code
    ).toBe(RULE_CONFLICT);
    await putRule({ ...input, lessons: [existing, existing] }).expect(400);
    await putRule({ ...input, lessons: [{ ...existing, revision: "invalid" }] }).expect(400);
    await putRule({ ...input, expectedRuleRevision: -1 }).expect(400);
    await putRule({ ...input, unrelated: true }).expect(400);
    expect(await readStudent()).toEqual({ taxRule: null, taxRuleRevision: 0 });
  });

  it("updates only the rule for an empty selection and retains the revision on ordinary edits", async () => {
    const lesson = await createLesson(1, { taxSource: "LEGACY" });
    await putRule(command()).expect(200);
    const edited = await request(app)
      .put(`/api/students/${studentId}`)
      .set("Authorization", `Bearer ${token}`)
      .send({ notes: "Учится в 9 классе" })
      .expect(200);
    expect(edited.body.student).toMatchObject({ taxRule: "withoutTax", taxRuleRevision: 1 });
    await putRule(command({ expectedRuleRevision: 1 })).expect(400);
    await putRule(command({ taxRule: "withTax", expectedRuleRevision: 1 })).expect(200);
    expect((await putRule(command()).expect(409)).body.code).toBe(RULE_CONFLICT);
    expect(await readStudent()).toEqual({ taxRule: "WITH_TAX", taxRuleRevision: 2 });
    expect(await readLessons()).toEqual([lesson]);
  });

  it("requires the owning tutor including when a student JWT is presented", async () => {
    const other = await createTutor();
    const account = await prisma.studentUser.create({
      data: { email: uniqueEmail(), password: "x", name: "Ученик", studentId },
    });
    const studentToken = generateStudentToken({
      studentUserId: account.id,
      email: account.email,
      isStudent: true,
      tokenVersion: account.tokenVersion,
    });
    await getPreview(other.token).expect(404);
    await putRule(command(), other.token).expect(404);
    await getPreview(studentToken).expect(401);
    await putRule(command(), studentToken).expect(401);
  });

  it("serializes competing confirmations with the same rule revision", async () => {
    const [one, two] = await Promise.all([
      putRule(command()),
      putRule(command({ taxRule: "withTax" })),
    ]);
    expect([one.status, two.status].sort()).toEqual([200, 409]);
    const success = one.status === 200 ? one : two;
    expect(await readStudent()).toEqual({
      taxRule: success.body.taxRule === "withoutTax" ? "WITHOUT_TAX" : "WITH_TAX",
      taxRuleRevision: 1,
    });
  });

  it("rejects the stale side of concurrent confirmation and a payment merge", async () => {
    const first = await createLesson(-2, { isPaid: true, receivedAmount: 1000 });
    const second = await createLesson(-1, { isPaid: true, receivedAmount: 1000 });
    const { lessons } = await preview();
    const [confirmation, merge] = await Promise.all([
      putRule(
        command({
          lessons: lessons.map(({ id, revision }) => ({ id, revision })),
          includePaid: true,
          expectedChangedLessonCount: 2,
          expectedAffectedPaymentCount: 2,
        })
      ),
      request(app)
        .post("/api/payment-receipts/merge")
        .set("Authorization", `Bearer ${token}`)
        .send({
          requestId: randomUUID(),
          date: dateAt(0).toISOString().slice(0, 10),
          amountKopecks: 200000,
          sources: [first, second].map(({ id, updatedAt }) => ({
            kind: "single",
            id,
            revision: updatedAt.toISOString(),
            amountKopecks: 100000,
          })),
        }),
    ]);
    expect([confirmation.status, merge.status].sort()).toEqual([200, 409]);
    const applied = confirmation.status === 200;
    expect((await readStudent()).taxRule).toBe(applied ? "WITHOUT_TAX" : null);
    expect((await readLessons()).every(({ isTaxExempt }) => isTaxExempt === applied)).toBe(true);
    expect(await prisma.paymentReceipt.count({ where: { tutorId } })).toBe(applied ? 0 : 1);
  });

  it("resolves inheritance after a rule write that holds the tutor lock", async () => {
    let ruleWritten!: () => void;
    const waitingForRule = new Promise<void>((resolve) => {
      ruleWritten = resolve;
    });
    let finishWrite!: () => void;
    const waitingToCommit = new Promise<void>((resolve) => {
      finishWrite = resolve;
    });
    const write = withLessonWriteTransaction(tutorId, async (tx) => {
      await tx.student.update({
        where: { id: studentId },
        data: { taxRule: "WITHOUT_TAX", taxRuleRevision: 1 },
      });
      ruleWritten();
      await waitingToCommit;
    });

    await Promise.race([waitingForRule, write]);
    const start = dateAt(1);
    const creating = request(app)
      .post("/api/lessons")
      .set("Authorization", `Bearer ${token}`)
      .send({
        studentId,
        subject: "MATHEMATICS",
        lessonType: "SCHOOL",
        startTime: start,
        endTime: new Date(start.getTime() + HOUR_MS),
      })
      .then((response) => response);
    try {
      await waitForTutorWriteQueue(tutorId);
    } finally {
      finishWrite();
      await write;
    }
    const lesson = await creating;
    expect(lesson.status).toBe(201);
    expect(lesson.body.lesson.tax).toEqual({ mode: "withoutTax", source: "automatic" });
  });
});
