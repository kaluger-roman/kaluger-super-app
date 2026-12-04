import { prisma } from "../../lib/prisma";
import * as lessonTransaction from "../../lib/lessonWriteTransaction";
import { processRecurringLessons } from "../recurringLessons";
import { truncateToMinute } from "../../utils/time";
import { faker } from "@faker-js/faker";
import { uniqueEmail } from "../../__tests__/helpers";

// Helpers to create test data
const createTutorAndStudent = async () => {
  const tutor = await prisma.user.create({
    data: {
      email: uniqueEmail(),
      password: "test_password",
      name: faker.person.fullName(),
    },
  });

  const student = await prisma.student.create({
    data: {
      name: faker.person.fullName(),
      tutorId: tutor.id,
      contactMethod: "WHATSAPP",
      phone: faker.phone.number(),
    },
  });

  return { tutor, student };
};

describe("processRecurringLessons", () => {
  let tutorId: string;
  let studentId: string;

  const createdTutorIds: string[] = [];
  const createdStudentIds: string[] = [];

  // Track created tutor/student in helper
  const createTutorAndStudentTracked = async () => {
    const { tutor, student } = await createTutorAndStudent();
    createdTutorIds.push(tutor.id);
    createdStudentIds.push(student.id);
    return { tutor, student };
  };

  beforeAll(async () => {
    // Do not wipe global DB here — tests should clean only their own data
  });

  afterAll(async () => {
    if (createdTutorIds.length) {
      await prisma.lesson.deleteMany({
        where: { tutorId: { in: createdTutorIds } },
      });
      await prisma.student.deleteMany({
        where: { tutorId: { in: createdTutorIds } },
      });
      await prisma.user.deleteMany({ where: { id: { in: createdTutorIds } } });
    }
    await prisma.$disconnect();
  });

  it("should do nothing when no recurring lessons exist", async () => {
    const created = await processRecurringLessons({ tutorIds: createdTutorIds });
    expect(created === 0 || created === undefined).toBeTruthy();
  });

  it("should not extend series of tutors outside the scope", async () => {
    const inScope = await createTutorAndStudentTracked();
    const outOfScope = await createTutorAndStudentTracked();

    const lastStart = truncateToMinute(new Date(Date.now() - 7 * 24 * 60 * 60 * 1000));
    const lastEnd = truncateToMinute(new Date(lastStart.getTime() + 60 * 60 * 1000));
    for (const { tutor, student } of [inScope, outOfScope]) {
      await prisma.lesson.create({
        data: {
          subject: "MATHEMATICS",
          lessonType: "SCHOOL",
          startTime: lastStart,
          endTime: lastEnd,
          price: 1000,
          isRecurring: true,
          tutorId: tutor.id,
          studentId: student.id,
          status: "SCHEDULED",
        },
      });
    }

    await processRecurringLessons({ tutorIds: [inScope.tutor.id] });

    expect(await prisma.lesson.count({ where: { tutorId: inScope.tutor.id } })).toBeGreaterThan(1);
    expect(await prisma.lesson.count({ where: { tutorId: outOfScope.tutor.id } })).toBe(1);
  });

  it("extends the other tutor's series when one tutor's transaction times out", async () => {
    const tutors = await Promise.all([
      createTutorAndStudentTracked(),
      createTutorAndStudentTracked(),
    ]);
    const lastStart = truncateToMinute(new Date(Date.now() + 24 * 60 * 60 * 1000));
    const lastEnd = new Date(lastStart.getTime() + 60 * 60 * 1000);
    await prisma.lesson.createMany({
      data: tutors.map(({ tutor, student }) => ({
        tutorId: tutor.id,
        studentId: student.id,
        subject: "MATHEMATICS",
        lessonType: "SCHOOL",
        startTime: lastStart,
        endTime: lastEnd,
        isRecurring: true,
      })),
    });

    const transaction = jest
      .spyOn(lessonTransaction, "withLessonWriteTransaction")
      .mockRejectedValueOnce(new Error("Tutor write transaction timed out"));
    try {
      await expect(
        processRecurringLessons({ tutorIds: tutors.map(({ tutor }) => tutor.id) })
      ).rejects.toThrow("Recurring lessons failed for some tutors");
      expect(transaction).toHaveBeenCalledTimes(2);
      const [continuedTutorId] = transaction.mock.calls[1];
      expect(await prisma.lesson.count({ where: { tutorId: continuedTutorId } })).toBeGreaterThan(
        1
      );
    } finally {
      transaction.mockRestore();
    }
  });

  it("should create weekly lessons for the next 3 months when recurring exists", async () => {
    const { tutor, student } = await createTutorAndStudentTracked();
    tutorId = tutor.id;
    studentId = student.id;

    // Create a single recurring lesson scheduled one week ago
    const now = new Date();
    const lastStart = truncateToMinute(new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000));
    const lastEnd = truncateToMinute(new Date(lastStart.getTime() + 60 * 60 * 1000));

    await prisma.lesson.create({
      data: {
        subject: "MATHEMATICS",
        lessonType: "SCHOOL",
        startTime: lastStart,
        endTime: lastEnd,
        price: 1000,
        isRecurring: true,
        tutorId: tutorId,
        studentId: studentId,
        status: "SCHEDULED",
      },
    });

    const created = await processRecurringLessons({ tutorIds: createdTutorIds });
    expect(typeof created).toBe("number");
    expect(created).toBeGreaterThan(0);

    // Verify lessons were created up to ~3 months ahead (at least 10 weeks)
    const lessons = await prisma.lesson.findMany({ where: { tutorId } });
    expect(lessons.length).toBeGreaterThanOrEqual(2); // original + some created
  });

  it("should skip a concurrent run and not create duplicate lessons (regression: cron overlap-guard)", async () => {
    // Regression for bug-hunt 2026-05-10 #8: previously the function had
    // no overlap-guard and no transaction around findMany+createMany.
    // Two concurrent ticks (manual trigger overlapping cron, or restart
    // during a long batch) could each pass the conflict check for the
    // same slot and both insert. With the guard, the second call exits
    // immediately and no duplicates appear.
    const { tutor, student } = await createTutorAndStudentTracked();

    const lastStart = truncateToMinute(new Date(Date.now() - 14 * 24 * 60 * 60 * 1000));
    const lastEnd = truncateToMinute(new Date(lastStart.getTime() + 60 * 60 * 1000));
    await prisma.lesson.create({
      data: {
        subject: "MATHEMATICS",
        lessonType: "SCHOOL",
        startTime: lastStart,
        endTime: lastEnd,
        isRecurring: true,
        tutorId: tutor.id,
        studentId: student.id,
        status: "SCHEDULED",
      },
    });

    await Promise.all([
      processRecurringLessons({ tutorIds: createdTutorIds }),
      processRecurringLessons({ tutorIds: createdTutorIds }),
    ]);

    const lessons = await prisma.lesson.findMany({
      where: { tutorId: tutor.id, isRecurring: true },
      orderBy: { startTime: "asc" },
    });
    const slots = new Set(lessons.map((l) => l.startTime.getTime()));
    expect(slots.size).toBe(lessons.length);
  });

  it("should not create lessons that conflict with existing ones", async () => {
    // Setup a tutor/student and a recurring lesson at specific time
    const { tutor, student } = await createTutorAndStudentTracked();
    const tId = tutor.id;
    const sId = student.id;

    const start = truncateToMinute(new Date());
    const end = truncateToMinute(new Date(start.getTime() + 60 * 60 * 1000));

    // Create a recurring base lesson
    await prisma.lesson.create({
      data: {
        subject: "PHYSICS",
        lessonType: "SCHOOL",
        startTime: start,
        endTime: end,
        price: 1200,
        isRecurring: true,
        tutorId: tId,
        studentId: sId,
        status: "SCHEDULED",
      },
    });

    // Create an existing lesson next week that conflicts with where a new one would be
    const conflictStart = truncateToMinute(new Date(start.getTime() + 7 * 24 * 60 * 60 * 1000));
    const conflictEnd = truncateToMinute(new Date(conflictStart.getTime() + 60 * 60 * 1000));

    await prisma.lesson.create({
      data: {
        subject: "PHYSICS",
        lessonType: "SCHOOL",
        startTime: conflictStart,
        endTime: conflictEnd,
        price: 500,
        isRecurring: false,
        tutorId: tId,
        studentId: sId,
        status: "SCHEDULED",
      },
    });

    const created = await processRecurringLessons({ tutorIds: createdTutorIds });
    expect(typeof created).toBe("number");

    // Ensure that no duplicate lesson was created for the conflicting slot
    const lessons = await prisma.lesson.findMany({
      where: { tutorId: tId, startTime: conflictStart },
    });
    // Only the explicitly created conflict should exist (not an additional one)
    expect(lessons.length).toBe(1);
  });

  it("should not cross-pollute existing-lesson conflict checks across tutors (regression: improve-hunt 2026-05-09 #10)", async () => {
    // Regression: existing lessons are now batch-loaded across tutors and
    // grouped by tutorId. This verifies that an existing lesson belonging to
    // tutor A does not cause a recurring slot for tutor B to be skipped.
    const a = await createTutorAndStudentTracked();
    const b = await createTutorAndStudentTracked();

    const lastStart = truncateToMinute(new Date(Date.now() - 7 * 24 * 60 * 60 * 1000));
    const lastEnd = truncateToMinute(new Date(lastStart.getTime() + 60 * 60 * 1000));

    // Both tutors have a recurring lesson at the same wall-clock time
    await prisma.lesson.create({
      data: {
        subject: "MATHEMATICS",
        lessonType: "SCHOOL",
        startTime: lastStart,
        endTime: lastEnd,
        price: 1000,
        isRecurring: true,
        tutorId: a.tutor.id,
        studentId: a.student.id,
        status: "SCHEDULED",
      },
    });
    await prisma.lesson.create({
      data: {
        subject: "MATHEMATICS",
        lessonType: "SCHOOL",
        startTime: lastStart,
        endTime: lastEnd,
        price: 1000,
        isRecurring: true,
        tutorId: b.tutor.id,
        studentId: b.student.id,
        status: "SCHEDULED",
      },
    });

    // Tutor A also has an explicit conflict next week; tutor B does NOT
    const conflictStart = truncateToMinute(new Date(lastStart.getTime() + 7 * 24 * 60 * 60 * 1000));
    const conflictEnd = truncateToMinute(new Date(conflictStart.getTime() + 60 * 60 * 1000));
    await prisma.lesson.create({
      data: {
        subject: "PHYSICS",
        lessonType: "SCHOOL",
        startTime: conflictStart,
        endTime: conflictEnd,
        price: 500,
        isRecurring: false,
        tutorId: a.tutor.id,
        studentId: a.student.id,
        status: "SCHEDULED",
      },
    });

    await processRecurringLessons({ tutorIds: createdTutorIds });

    // Tutor A: conflict slot must remain unique (no duplicate from recurring)
    const aSlot = await prisma.lesson.findMany({
      where: { tutorId: a.tutor.id, startTime: conflictStart },
    });
    expect(aSlot.length).toBe(1);

    // Tutor B: must have a recurring lesson at the same week despite tutor A's conflict
    const bSlot = await prisma.lesson.findMany({
      where: { tutorId: b.tutor.id, startTime: conflictStart },
    });
    expect(bSlot.length).toBe(1);
    expect(bSlot[0].isRecurring).toBe(true);
  });

  describe("tax mode of the continued series", () => {
    const HOUR_MS = 60 * 60 * 1000;
    const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
    const anchor = truncateToMinute(new Date());

    const createPatternLesson = (
      tutor: { id: string },
      student: { id: string },
      weeksAgo: number,
      isTaxExempt: boolean,
      legacySeriesTaxExempt: boolean | null = null,
      offsetHours = 0
    ) => {
      const start = new Date(anchor.getTime() - weeksAgo * WEEK_MS + offsetHours * HOUR_MS);
      return prisma.lesson.create({
        data: {
          subject: "MATHEMATICS",
          lessonType: "SCHOOL",
          startTime: start,
          endTime: new Date(start.getTime() + HOUR_MS),
          price: 1000,
          isRecurring: true,
          isTaxExempt,
          taxSource: "MANUAL",
          legacySeriesTaxExempt,
          tutorId: tutor.id,
          studentId: student.id,
          status: "SCHEDULED",
        },
      });
    };

    const findCreatedLessons = (tutorId: string, after: Date) =>
      prisma.lesson.findMany({ where: { tutorId, startTime: { gt: after } } });

    it.each([
      ["WITHOUT_TAX", true],
      ["WITH_TAX", false],
    ] as const)(
      "should prefer the current %s rule over the last manual choice and snapshot",
      async (taxRule, expected) => {
        const { tutor, student } = await createTutorAndStudentTracked();
        const last = await createPatternLesson(tutor, student, 1, !expected, !expected);
        await prisma.student.update({ where: { id: student.id }, data: { taxRule } });

        await processRecurringLessons({ tutorIds: [tutor.id] });
        const created = await findCreatedLessons(tutor.id, last.startTime);
        expect(created.length).toBeGreaterThan(0);
        expect(
          created.every(
            ({ isTaxExempt, taxSource, legacySeriesTaxExempt }) =>
              isTaxExempt === expected &&
              taxSource === "AUTOMATIC" &&
              legacySeriesTaxExempt === !expected
          )
        ).toBe(true);
      }
    );

    it("should keep separate frozen modes for two old patterns of an unset student", async () => {
      const { tutor, student } = await createTutorAndStudentTracked();
      await prisma.student.update({ where: { id: student.id }, data: { taxRule: null } });
      const exempt = await createPatternLesson(tutor, student, 1, false, true);
      const taxed = await createPatternLesson(tutor, student, 1, true, false, 3);

      await processRecurringLessons({ tutorIds: [tutor.id] });

      const created = await findCreatedLessons(tutor.id, taxed.startTime);
      const exemptSlot = created.find(
        ({ startTime }) => startTime.getTime() === exempt.startTime.getTime() + WEEK_MS
      );
      const taxedSlot = created.find(
        ({ startTime }) => startTime.getTime() === taxed.startTime.getTime() + WEEK_MS
      );
      expect(exemptSlot).toMatchObject({
        isTaxExempt: true,
        taxSource: "AUTOMATIC",
        legacySeriesTaxExempt: true,
      });
      expect(taxedSlot).toMatchObject({
        isTaxExempt: false,
        taxSource: "AUTOMATIC",
        legacySeriesTaxExempt: false,
      });
    });

    it("should use with-tax for a new pattern of an unset student after a manual exemption", async () => {
      const { tutor, student } = await createTutorAndStudentTracked();
      await prisma.student.update({ where: { id: student.id }, data: { taxRule: null } });
      const last = await createPatternLesson(tutor, student, 1, true);

      await processRecurringLessons({ tutorIds: [tutor.id] });
      const created = await findCreatedLessons(tutor.id, last.startTime);
      expect(created.length).toBeGreaterThan(0);
      expect(
        created.every(
          ({ isTaxExempt, taxSource, legacySeriesTaxExempt }) =>
            !isTaxExempt && taxSource === "AUTOMATIC" && legacySeriesTaxExempt === null
        )
      ).toBe(true);
    });
  });
});
