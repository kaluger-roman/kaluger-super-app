import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { PrismaClient } from "@prisma/client";
import { prisma } from "../lib/prisma";

const schemaPath = resolve(__dirname, "../../prisma/schema.prisma");
const migrationDir = resolve(schemaPath, "../migrations");
const freezeMigration = "20261204090000_freeze_student_lesson_tax";
const applyMigration = "20261204090100_apply_student_lesson_tax";
const recurringMoveMigration = "20261204090200_track_individual_recurring_moves";
const unknownRecurringSlotsMigration = "20261204090300_clear_unknown_recurring_tax_snapshots";
const recurringTemplateMigration = "20261204090400_preserve_recurring_template_on_move";
const partialPaymentMigration = "20261229090000_allow_partial_lesson_payments";
const readMigration = (migration: string) =>
  readFileSync(resolve(migrationDir, migration, "migration.sql"), "utf8");

const currentUtc = "date_trunc('milliseconds', CURRENT_TIMESTAMP AT TIME ZONE 'UTC')";
const relativeToCutover = (offset: string) => `(${currentUtc} + INTERVAL '${offset}')`;

type LessonFixture = {
  id: string;
  student: string;
  start: string;
  payment?: string;
  amount?: number;
  exempt?: boolean;
  recurring?: boolean;
  status?: "COMPLETED" | "CANCELLED" | "RESCHEDULED";
};

const lessons: LessonFixture[] = [
  {
    id: "exempt-lower",
    student: "exempt",
    start: "3 days",
    payment: "-720 hours",
    amount: 100,
    exempt: true,
  },
  {
    id: "exempt-last",
    student: "exempt",
    start: "4 days",
    payment: "-1 millisecond",
    amount: 50,
    exempt: true,
  },
  {
    id: "at-lower-boundary",
    student: "lower-boundary",
    start: "3 days",
    payment: "-720 hours",
    amount: 100,
    exempt: true,
  },
  {
    id: "paid-before-window",
    student: "exempt",
    start: "5 days",
    payment: "-720 hours -1 millisecond",
    amount: 10,
  },
  { id: "paid-zero", student: "exempt", start: "-1 day", payment: "-2 days", amount: 0 },
  { id: "unpaid-past", student: "exempt", start: "-1 day", status: "COMPLETED" },
  { id: "unpaid-future", student: "exempt", start: "1 day" },
  { id: "unpaid-cancelled", student: "exempt", start: "2 days", status: "CANCELLED" },
  { id: "unpaid-rescheduled", student: "exempt", start: "3 days", status: "RESCHEDULED" },
  {
    id: "zero-only",
    student: "empty",
    start: "-2 days",
    payment: "-1 day",
    amount: 0,
    exempt: true,
  },
  { id: "unpaid-no-evidence", student: "empty", start: "1 day" },
  {
    id: "too-early",
    student: "early",
    start: "5 days",
    payment: "-720 hours -1 millisecond",
    amount: 100,
    exempt: true,
  },
  {
    id: "cutover",
    student: "at-cutover",
    start: "5 days",
    payment: "0 seconds",
    amount: 100,
    exempt: true,
  },
  {
    id: "too-late",
    student: "later",
    start: "5 days",
    payment: "1 millisecond",
    amount: 100,
    exempt: true,
  },
  { id: "fallback-lower", student: "fallback", start: "-720 hours", amount: 100, exempt: true },
  {
    id: "fallback-too-early",
    student: "fallback-early",
    start: "-720 hours -1 millisecond",
    amount: 100,
    exempt: true,
  },
  {
    id: "fallback-cutover",
    student: "fallback-at-cutover",
    start: "0 seconds",
    amount: 100,
    exempt: true,
  },
  {
    id: "at-cutover-false-flag",
    student: "exempt",
    start: "5 days",
    payment: "0 seconds",
    amount: 100,
  },
  { id: "taxable-single", student: "taxable", start: "-1 day", payment: "-1 day", amount: 100 },
  {
    id: "current-live-taxable",
    student: "mixed",
    start: "2 days",
    payment: "-2 days",
    amount: 100,
  },
  {
    id: "current-live-exempt",
    student: "mixed",
    start: "3 days",
    payment: "-2 days",
    amount: 100,
    exempt: true,
  },
  {
    id: "another-exempt",
    student: "deleted-taxable",
    start: "-1 day",
    payment: "-1 day",
    amount: 100,
    exempt: true,
  },
  { id: "linked-without-paid-flag", student: "group-exempt", start: "2 days", exempt: true },
  {
    id: "outside-receipt-projection",
    student: "group-outside",
    start: "3 days",
    payment: "-1 day",
    amount: 100,
    exempt: true,
  },
  { id: "series-a-early", student: "exempt", start: "-6 days", recurring: true, exempt: true },
  { id: "series-a-last", student: "exempt", start: "8 days", recurring: true },
  {
    id: "series-a-cancelled",
    student: "exempt",
    start: "15 days",
    recurring: true,
    exempt: true,
    status: "CANCELLED",
  },
  { id: "series-b-early", student: "exempt", start: "2 days", recurring: true },
  { id: "series-b-last-a", student: "exempt", start: "9 days", recurring: true },
  { id: "series-b-last-b", student: "exempt", start: "9 days", recurring: true, exempt: true },
  {
    id: "series-b-moved",
    student: "exempt",
    start: "16 days",
    payment: "-1440 hours",
    amount: 10,
    recurring: true,
    status: "RESCHEDULED",
  },
  { id: "noncontinued", student: "exempt", start: "4 days", recurring: true, status: "COMPLETED" },
];

const lessonRow = ({
  id,
  student,
  start,
  payment,
  amount,
  exempt,
  recurring,
  status,
}: LessonFixture) =>
  `('${id}', '${student}', 'tutor', ${relativeToCutover(start)},
    ${relativeToCutover(start)} + INTERVAL '1 hour', ${amount !== undefined},
    ${payment ? relativeToCutover(payment) : "NULL"}, ${amount ?? "NULL"},
    ${exempt ?? false}, ${recurring ?? false}, '${status ?? "SCHEDULED"}', ${currentUtc})`;

const fixtureSql = () => {
  const studentIds = [
    ...new Set([...lessons.map(({ student }) => student), "only-deleted-exempt"]),
  ];
  return `
    INSERT INTO "users" ("id", "email", "name", "password", "updatedAt", "taxEnabled")
    VALUES ('tutor', 'tax-cutover@example.test', 'Tutor', 'hash', ${currentUtc}, false);

    INSERT INTO "students" ("id", "name", "tutorId", "updatedAt", "archived")
    VALUES ${studentIds.map((id) => `('${id}', '${id}', 'tutor', ${currentUtc}, ${id === "exempt"})`).join(", ")};

    INSERT INTO "lessons" ("id", "studentId", "tutorId", "startTime", "endTime", "isPaid",
      "paymentDate", "receivedAmount", "isTaxExempt", "isRecurring", "status", "updatedAt")
    VALUES ${lessons.map(lessonRow).join(", ")};

    INSERT INTO "payment_receipts" ("id", "tutorId", "studentId", "receivedAt", "amount", "updatedAt")
    VALUES
      ('mixed-receipt', 'tutor', 'mixed', ${relativeToCutover("-2 days")}, 200, ${currentUtc}),
      ('deleted-taxable-receipt', 'tutor', 'deleted-taxable', ${relativeToCutover("-1 day")}, 100, ${currentUtc}),
      ('deleted-only-receipt', 'tutor', 'only-deleted-exempt', ${relativeToCutover("-720 hours")}, 100, ${currentUtc}),
      ('group-in-receipt', 'tutor', 'group-exempt', ${relativeToCutover("-1 day")}, 100, ${currentUtc}),
      ('group-out-receipt', 'tutor', 'group-outside', ${relativeToCutover("-720 hours -1 millisecond")}, 100, ${currentUtc}),
      ('no-student-receipt', 'tutor', NULL, ${relativeToCutover("-1 day")}, 100, ${currentUtc});

    INSERT INTO "payment_allocations" ("id", "receiptId", "lessonId", "amount", "subject", "lessonType",
      "startTime", "endTime", "status", "isTaxExempt", "sourcePaymentDate", "deletedCommissionCredit")
    SELECT id, receipt, lesson, 100, 'MATHEMATICS', 'SCHOOL', ${currentUtc}, ${currentUtc},
      'SCHEDULED', exempt, source_date, credit
    FROM (VALUES
      ('live-taxable', 'mixed-receipt', 'current-live-taxable', true, ${relativeToCutover("-31 days")}, NULL),
      ('live-exempt', 'mixed-receipt', 'current-live-exempt', true, ${relativeToCutover("-31 days")}, NULL),
      ('deleted-taxable', 'deleted-taxable-receipt', NULL, false, ${relativeToCutover("-31 days")}, 25),
      ('deleted-only', 'deleted-only-receipt', NULL, true, ${relativeToCutover("-31 days")}, 10),
      ('group-in', 'group-in-receipt', 'linked-without-paid-flag', false, ${relativeToCutover("-31 days")}, NULL),
      ('group-out', 'group-out-receipt', 'outside-receipt-projection', true, ${relativeToCutover("-1 day")}, NULL),
      ('no-student', 'no-student-receipt', NULL, true, ${relativeToCutover("-1 day")}, 10)
    ) AS shares (id, receipt, lesson, exempt, source_date, credit);
  `;
};

type StudentRow = {
  id: string;
  taxRule: "WITH_TAX" | "WITHOUT_TAX" | null;
  taxRuleRevision: number;
};
type LessonRow = {
  id: string;
  isTaxExempt: boolean;
  taxSource: "AUTOMATIC" | "LEGACY" | "MANUAL";
  legacySeriesTaxExempt: boolean | null;
};

// The suite creates fresh PostgreSQL schemas and runs the migration SQL verbatim.
jest.setTimeout(60_000);

describe("student lesson tax migrations", () => {
  let schema: string;
  let url: string;
  let source: PrismaClient;

  const runPrisma = (args: string[], input?: string) =>
    execFileSync(process.execPath, [require.resolve("prisma/build/index.js"), ...args], {
      input,
      env: { ...process.env, DATABASE_URL: url },
      encoding: "utf8",
      stdio: "pipe",
    });

  const execute = (sql: string) => {
    const input = `SET search_path TO "${schema}";
      SET TIME ZONE 'America/New_York';
      ${sql}`;
    const database = new URL(url);
    try {
      execFileSync("psql", ["-X", "--quiet", "--no-password", "--set=ON_ERROR_STOP=1"], {
        env: {
          ...process.env,
          PGHOST: database.hostname,
          PGPORT: database.port || "5432",
          PGDATABASE: decodeURIComponent(database.pathname.slice(1)),
          PGUSER: decodeURIComponent(database.username),
          PGPASSWORD: decodeURIComponent(database.password),
          PGSSLMODE: database.searchParams.get("sslmode") ?? "prefer",
        },
        input,
        encoding: "utf8",
        stdio: "pipe",
      });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      runPrisma(["db", "execute", "--schema", schemaPath, "--stdin"], input);
    }
  };

  const studentRows = async () =>
    new Map(
      (
        await source.$queryRaw<
          StudentRow[]
        >`SELECT "id", "taxRule", "taxRuleRevision" FROM "students"`
      ).map((row) => [row.id, row])
    );

  const lessonRows = async () =>
    new Map(
      (
        await source.$queryRaw<
          LessonRow[]
        >`SELECT "id", "isTaxExempt", "taxSource", "legacySeriesTaxExempt" FROM "lessons"`
      ).map((row) => [row.id, row])
    );

  const cutoverTime = async () =>
    (
      await source.$queryRaw<
        { startedAt: Date }[]
      >`SELECT "startedAt" FROM "student_lesson_tax_cutover"`
    )[0].startedAt;

  const snapshot = () =>
    source.$queryRaw<
      { lessonId: string }[]
    >`SELECT "lessonId" FROM "student_lesson_tax_cutover_lessons" ORDER BY "lessonId"`;

  const financialRows = () => source.$queryRaw`
    SELECT
      (SELECT jsonb_agg(to_jsonb(receipt) ORDER BY "id") FROM "payment_receipts" AS receipt) AS receipts,
      (SELECT jsonb_agg(to_jsonb(share) ORDER BY "id") FROM "payment_allocations" AS share) AS shares,
      (SELECT jsonb_agg(jsonb_build_array("id", "receivedAmount", "paymentDate") ORDER BY "id")
        FROM "lessons" WHERE "isPaid") AS "standaloneAndProjected"
  `;

  const schemaMigrationSql = (include: (name: string) => boolean) =>
    readdirSync(migrationDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && include(entry.name))
      .map(({ name }) => name)
      .sort()
      .map(
        (migration) =>
          `BEGIN;\n${readMigration(migration).replaceAll('"public".', `"${schema}".`)}\nCOMMIT;`
      )
      .join("\n");

  beforeEach(() => {
    schema = `tax_migration_${randomUUID().replaceAll("-", "")}`;
    const databaseUrl = new URL(process.env.DATABASE_URL!);
    databaseUrl.searchParams.set("schema", schema);
    url = databaseUrl.toString();
    source = new PrismaClient({ datasourceUrl: url });
    // Sharing a transaction clock lets the fixtures meet both boundaries exactly.
    execute(`CREATE SCHEMA IF NOT EXISTS "${schema}";
      ${schemaMigrationSql((name) => name < freezeMigration)}
      BEGIN;
      ${fixtureSql()}
      ${readMigration(freezeMigration)}`);
  });

  afterEach(async () => {
    await source.$disconnect();
    await prisma.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
  });

  it("classifies legacy receipts in the exact UTC window and preserves the paid facts", async () => {
    const [tutor] = await source.$queryRaw<{ updatedAt: Date }[]>`SELECT "updatedAt" FROM "users"`;
    expect(await cutoverTime()).toEqual(tutor.updatedAt);
    const before = await financialRows();
    execute(`
      ${readMigration(applyMigration)}
      ${readMigration(recurringMoveMigration)}
      ${readMigration(unknownRecurringSlotsMigration)}
      ${readMigration(recurringTemplateMigration)}
      INSERT INTO "students" ("id", "name", "tutorId", "updatedAt")
      VALUES ('new', 'New student', 'tutor', ${currentUtc});
      INSERT INTO "lessons" ("id", "tutorId", "studentId", "startTime", "endTime", "updatedAt")
      VALUES ('new', 'tutor', 'new', ${currentUtc}, ${currentUtc}, ${currentUtc});
    `);

    const students = await studentRows();
    const eligible = [
      "exempt",
      "fallback",
      "group-exempt",
      "lower-boundary",
      "only-deleted-exempt",
    ];
    expect(
      [...students.values()]
        .filter((item) => item.taxRule === "WITHOUT_TAX")
        .map(({ id }) => id)
        .sort()
    ).toEqual(eligible);
    for (const student of students.values()) {
      if (student.id === "new") continue;
      expect(student).toMatchObject(
        eligible.includes(student.id)
          ? { taxRule: "WITHOUT_TAX", taxRuleRevision: 1 }
          : { taxRule: null, taxRuleRevision: 0 }
      );
    }

    const updated = await lessonRows();
    for (const id of ["unpaid-past", "unpaid-future", "unpaid-cancelled", "unpaid-rescheduled"]) {
      expect(updated.get(id)).toMatchObject({ isTaxExempt: true, taxSource: "AUTOMATIC" });
    }
    for (const { id, exempt } of lessons.filter(({ amount }) => amount !== undefined)) {
      expect(updated.get(id)).toMatchObject({ isTaxExempt: exempt ?? false, taxSource: "LEGACY" });
    }
    expect(updated.get("linked-without-paid-flag")).toMatchObject({
      isTaxExempt: true,
      taxSource: "LEGACY",
    });
    expect(updated.get("unpaid-no-evidence")).toMatchObject({
      isTaxExempt: false,
      taxSource: "LEGACY",
    });
    for (const id of ["series-a-early", "series-a-last", "series-a-cancelled"]) {
      expect(updated.get(id)).toMatchObject({ isTaxExempt: true, legacySeriesTaxExempt: false });
    }
    for (const id of ["series-b-early", "series-b-last-a", "series-b-last-b"]) {
      expect(updated.get(id)).toMatchObject({ isTaxExempt: true, legacySeriesTaxExempt: true });
    }
    expect(updated.get("series-b-moved")).toMatchObject({
      isTaxExempt: false,
      taxSource: "LEGACY",
      legacySeriesTaxExempt: null,
    });
    expect(
      await source.lesson.findUnique({
        where: { id: "series-b-moved" },
        select: { recurringOriginalUnknown: true, recurringOriginalStartTime: true },
      })
    ).toEqual({ recurringOriginalUnknown: true, recurringOriginalStartTime: null });
    expect(updated.get("noncontinued")?.legacySeriesTaxExempt).toBeNull();
    expect(await financialRows()).toEqual(before);

    expect(students.get("new")).toMatchObject({
      taxRule: "WITH_TAX",
      taxRuleRevision: 0,
    });
    expect(updated.get("new")).toMatchObject({
      taxSource: "AUTOMATIC",
      legacySeriesTaxExempt: null,
    });
    execute(schemaMigrationSql((name) => name > recurringTemplateMigration));
    expect(
      runPrisma([
        "migrate",
        "diff",
        "--from-schema-datasource",
        schemaPath,
        "--to-schema-datamodel",
        schemaPath,
        "--exit-code",
      ])
    ).toContain("No difference detected");
  });

  it("preserves legacy paid shortfalls and tax facts while allowing distinct receipts for one lesson", async () => {
    execute(`
      ${readMigration(applyMigration)}
      ${readMigration(recurringMoveMigration)}
      ${readMigration(unknownRecurringSlotsMigration)}
      ${readMigration(recurringTemplateMigration)}
      ${schemaMigrationSql((name) => name > recurringTemplateMigration && name < partialPaymentMigration)}
      UPDATE "lessons" SET "price" = 300, "status" = 'COMPLETED'
      WHERE "id" = 'current-live-taxable';
      INSERT INTO "payment_receipts" ("id", "tutorId", "studentId", "receivedAt", "amount", "updatedAt")
      VALUES ('partial-topup', 'tutor', 'mixed', ${currentUtc}, 200, ${currentUtc});
    `);

    const paidFacts = () => source.$queryRaw`
      SELECT "isPaid", "receivedAmount"::float8 AS "receivedAmount", "price"::float8 AS "price", "paymentDate"
      FROM "lessons" WHERE "id" = 'current-live-taxable'
    `;
    const allocationFacts = () => source.$queryRaw`
      SELECT "id", "receiptId", "lessonId", "amount"::text, "sourcePaymentDate", "hasPaymentDate",
             "deletedCommissionCredit"::text
      FROM "payment_allocations" ORDER BY "id"
    `;
    const insertTopupShare = (id: string) => `
      INSERT INTO "payment_allocations" ("id", "receiptId", "lessonId", "amount", "subject", "lessonType",
        "startTime", "endTime", "status", "isTaxExempt")
      SELECT '${id}', 'partial-topup', "lessonId", 200, "subject", "lessonType",
        "startTime", "endTime", "status", false FROM "payment_allocations" WHERE "id" = 'live-taxable';
    `;

    const before = await paidFacts();
    expect(before).toMatchObject([
      { isPaid: true, receivedAmount: 100, price: 300, paymentDate: expect.any(Date) },
    ]);
    expect(
      await source.$queryRaw`
      SELECT "id", "isTaxExempt" FROM "payment_allocations"
      WHERE "id" IN ('group-in', 'live-taxable') ORDER BY "id"
    `
    ).toEqual([
      { id: "group-in", isTaxExempt: false },
      { id: "live-taxable", isTaxExempt: true },
    ]);
    expect((await lessonRows()).get("current-live-taxable")?.isTaxExempt).toBe(false);
    expect((await lessonRows()).get("linked-without-paid-flag")?.isTaxExempt).toBe(true);
    const originalAllocations = await allocationFacts();
    expect(() => execute(insertTopupShare("partial-share"))).toThrow(
      /payment_allocations_lessonId_key/
    );

    execute(schemaMigrationSql((name) => name === partialPaymentMigration));

    expect(await paidFacts()).toEqual(before);
    expect(await allocationFacts()).toEqual(originalAllocations);
    expect(
      await source.lesson.findUniqueOrThrow({
        where: { id: "current-live-taxable" },
        select: { paymentRemainderExpected: true },
      })
    ).toEqual({ paymentRemainderExpected: false });
    expect(
      await source.paymentAllocation.findMany({
        where: { id: { in: ["live-taxable", "group-in", "deleted-only", "deleted-taxable"] } },
        orderBy: { id: "asc" },
        select: { id: true, isTaxExempt: true, taxIndependent: true },
      })
    ).toEqual([
      { id: "deleted-only", isTaxExempt: true, taxIndependent: false },
      { id: "deleted-taxable", isTaxExempt: false, taxIndependent: false },
      { id: "group-in", isTaxExempt: true, taxIndependent: false },
      { id: "live-taxable", isTaxExempt: false, taxIndependent: false },
    ]);

    execute(insertTopupShare("partial-share"));
    expect(() => execute(insertTopupShare("duplicate-share"))).toThrow(
      /payment_allocations_receiptId_lessonId_key/
    );
    expect(
      await source.paymentAllocation.findMany({
        where: { lessonId: "current-live-taxable" },
        orderBy: { id: "asc" },
        select: { id: true, receiptId: true },
      })
    ).toEqual([
      { id: "live-taxable", receiptId: "mixed-receipt" },
      { id: "partial-share", receiptId: "partial-topup" },
    ]);
  });

  it("rolls back a failed application, reuses the captured data and leaves later edits intact", async () => {
    const startedAt = await cutoverTime();
    const baseIds = await snapshot();

    expect(() =>
      execute(`
      BEGIN;
      ALTER TABLE "lessons" ADD CONSTRAINT "temporary_apply_failure"
        CHECK ("id" <> 'unpaid-future' OR NOT "isTaxExempt");
      COMMIT;
      ${readMigration(applyMigration)}
    `)
    ).toThrow(/temporary_apply_failure/);
    expect((await studentRows()).get("exempt")).toMatchObject({
      taxRule: null,
      taxRuleRevision: 0,
    });
    expect((await lessonRows()).get("unpaid-future")).toMatchObject({
      isTaxExempt: false,
      taxSource: "LEGACY",
    });
    expect(await cutoverTime()).toEqual(startedAt);
    expect(await snapshot()).toEqual(baseIds);

    execute(`
      BEGIN;
      ALTER TABLE "lessons" DROP CONSTRAINT "temporary_apply_failure";
      UPDATE "lessons" SET "isTaxExempt" = false WHERE "id" = 'exempt-last';
      UPDATE "lessons" SET "taxSource" = 'MANUAL' WHERE "id" = 'unpaid-cancelled';
      UPDATE "lessons" SET "isPaid" = true, "receivedAmount" = 0 WHERE "id" = 'unpaid-future';
      UPDATE "lessons" SET "studentId" = 'empty' WHERE "id" = 'unpaid-rescheduled';
      UPDATE "students" SET "taxRule" = 'WITH_TAX', "taxRuleRevision" = 1 WHERE "id" = 'fallback';
      INSERT INTO "lessons" ("id", "tutorId", "studentId", "startTime", "endTime", "updatedAt", "taxSource")
      VALUES ('new-after-freeze', 'tutor', 'exempt', ${currentUtc}, ${currentUtc}, ${currentUtc}, 'LEGACY');
      COMMIT;
      ${readMigration(applyMigration)}
    `);

    const afterRetry = await lessonRows();
    const students = await studentRows();
    expect(students.get("exempt")).toMatchObject({ taxRule: "WITHOUT_TAX", taxRuleRevision: 1 });
    expect(students.get("fallback")).toMatchObject({ taxRule: "WITH_TAX", taxRuleRevision: 1 });
    expect(afterRetry.get("unpaid-past")).toMatchObject({
      isTaxExempt: true,
      taxSource: "AUTOMATIC",
    });
    expect(afterRetry.get("unpaid-cancelled")).toMatchObject({
      isTaxExempt: false,
      taxSource: "MANUAL",
    });
    for (const id of ["unpaid-future", "unpaid-rescheduled", "new-after-freeze"]) {
      expect(afterRetry.get(id)).toMatchObject({ isTaxExempt: false, taxSource: "LEGACY" });
    }

    execute(`
      UPDATE "students" SET "taxRule" = 'WITH_TAX', "taxRuleRevision" = 2 WHERE "id" = 'exempt';
      UPDATE "lessons" SET "isTaxExempt" = false, "taxSource" = 'MANUAL' WHERE "id" = 'series-b-last-b';
    `);
    const beforeReplay = { students: await studentRows(), lessons: await lessonRows() };
    execute(readMigration(applyMigration));
    expect({ students: await studentRows(), lessons: await lessonRows() }).toEqual(beforeReplay);
    expect((await lessonRows()).get("series-b-last-b")).toMatchObject({
      taxSource: "MANUAL",
      legacySeriesTaxExempt: true,
    });
  });
});
