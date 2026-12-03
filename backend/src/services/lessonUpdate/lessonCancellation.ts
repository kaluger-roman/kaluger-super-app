import type { Lesson, Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma";

export const findNextUnpaidLesson = (
  tutorId: string,
  cancelledLesson: Lesson,
  client: Prisma.TransactionClient = prisma
) =>
  client.lesson.findFirst({
    where: {
      id: { not: cancelledLesson.id },
      tutorId,
      studentId: cancelledLesson.studentId,
      status: { in: ["SCHEDULED", "RESCHEDULED"] },
      isPaid: false,
      paymentAllocation: { is: null },
      price: { equals: cancelledLesson.price },
      startTime: { gt: new Date() },
    },
    orderBy: [{ startTime: "asc" }, { id: "asc" }],
    include: { student: { select: { name: true } } },
  });
