import { Prisma } from "@prisma/client";
import { prisma } from "./prisma";

const LESSON_LOCK_NAMESPACE = 1001;
const MAX_ATTEMPTS = 3;

// The same tutor lock coordinates schedule edits, transfers and payment writes.
// Two-key advisory locks do not collide with the single-key locks elsewhere.
export const withLessonWriteTransaction = async <T>(
  tutorId: string,
  work: (tx: Prisma.TransactionClient) => Promise<T>
): Promise<T> => {
  for (let attempt = 1; ; attempt++) {
    try {
      return await prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(${LESSON_LOCK_NAMESPACE}::int4, hashtext(${tutorId}))`;
        return work(tx);
      });
    } catch (error) {
      if (
        !(error instanceof Prisma.PrismaClientKnownRequestError) ||
        error.code !== "P2034" ||
        attempt >= MAX_ATTEMPTS
      ) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, 10 * attempt + Math.random() * 20));
    }
  }
};

// The scheduler writes statuses independently of the tutor lock.
export const lockLessons = async (
  tx: Prisma.TransactionClient,
  tutorId: string,
  lessonIds: string[]
) => {
  if (lessonIds.length > 0) {
    await tx.$queryRaw`
      SELECT "id" FROM "lessons"
      WHERE "tutorId" = ${tutorId} AND "id" IN (${Prisma.join(lessonIds)})
      ORDER BY "id" FOR UPDATE
    `;
  }
};
