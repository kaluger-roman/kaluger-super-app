import type { PaymentAllocation, Prisma } from "@prisma/client";
import type {
  CreatePaymentReceipt,
  EditPaymentReceipt,
  MergePaymentReceipts,
  SplitPaymentReceipt,
  SplitPaymentReceiptResult,
  VoidPaymentReceipt,
} from "../../types";
import { PaymentReceiptError, toDateKeyInTimezone } from "../../utils";
import type { ReceiptForMutation } from "./paymentReceipts.types";
import { PAYMENT_CONFLICT } from "./paymentReceipts.constants";
import { requireOwnedStudent } from "./paymentReceiptsCandidates";
import { receiptInstant, sourceDateOnUnchangedDay } from "./paymentReceiptsDates";
import {
  capDeletedCredit,
  fromKopecks,
  lessonPaymentSnapshot,
  liveLessonIds,
  loadNewAllocations,
  loadOwnedLessonsForPayment,
  loadVersionedReceipt,
  refundedKopecks,
  requireMatchingAllocationSum,
} from "./paymentReceipts.helpers";
import { makePaymentOperationIdentity, runPaymentOperation } from "./paymentReceiptsOperation";
import {
  prepareExistingPaymentsForTopup,
  projectLessonPayments,
} from "./paymentReceiptsProjection";

type PaymentAction =
  | { kind: "create"; payload: CreatePaymentReceipt }
  | { kind: "merge"; payload: MergePaymentReceipts }
  | { kind: "edit"; id: string; payload: EditPaymentReceipt }
  | { kind: "split"; id: string; payload: SplitPaymentReceipt }
  | { kind: "void"; id: string; payload: VoidPaymentReceipt };

const createReceiptHeader = (
  tx: Prisma.TransactionClient,
  tutorId: string,
  studentId: string | null,
  receivedAt: Date,
  amount: Prisma.Decimal,
  isStandalone = false,
  prospectName: string | null = null
) =>
  tx.paymentReceipt.create({
    data: { tutorId, studentId, receivedAt, amount, isStandalone, prospectName },
  });

const reviseAllocationDate = (
  day: string,
  timezone: string,
  receiptDate: Date,
  allocation: Pick<PaymentAllocation, "sourcePaymentDate" | "hasPaymentDate">,
  confirmDate = false
) => {
  const sameDay = toDateKeyInTimezone(receiptDate, timezone) === day;
  return {
    sourcePaymentDate: sameDay ? allocation.sourcePaymentDate : null,
    hasPaymentDate: confirmDate || !sameDay || allocation.hasPaymentDate,
  };
};

export const stageReceiptCreation = async (
  tx: Prisma.TransactionClient,
  tutorId: string,
  command: CreatePaymentReceipt,
  anchorLessonId?: string
) => {
  if (anchorLessonId && !command.allocations.some(({ lessonId }) => lessonId === anchorLessonId)) {
    throw new PaymentReceiptError(400, "Добавьте редактируемый урок в распределение поступления");
  }
  if ((command.standalone || command.studentId === null) && command.allocations.length !== 1) {
    throw new PaymentReceiptError(
      400,
      "Самостоятельное поступление должно относиться к одному уроку"
    );
  }
  if (command.studentId) await requireOwnedStudent(tx, tutorId, command.studentId);
  return loadNewAllocations(tx, tutorId, command.studentId, command.allocations, {
    editingLessonId: anchorLessonId,
  });
};

export const insertNewReceipt = async (
  tx: Prisma.TransactionClient,
  tutorId: string,
  timezone: string,
  command: CreatePaymentReceipt,
  allocations: Awaited<ReturnType<typeof stageReceiptCreation>>,
  remainderOverride?: { lessonId: string; expected: boolean }
): Promise<SplitPaymentReceiptResult> => {
  requireMatchingAllocationSum(
    command.amountKopecks,
    allocations.map(({ amount }) => amount.times(100).toNumber())
  );
  const lessonIds = liveLessonIds(allocations);
  await prepareExistingPaymentsForTopup(tx, tutorId, lessonIds);
  const prospect =
    command.studentId === null
      ? await tx.lesson.findUniqueOrThrow({
          where: { id: allocations[0].lessonId, tutorId },
          select: { prospectName: true },
        })
      : null;
  const receipt = await createReceiptHeader(
    tx,
    tutorId,
    command.studentId,
    receiptInstant(command.date, timezone),
    fromKopecks(command.amountKopecks),
    command.standalone === true || command.studentId === null,
    prospect?.prospectName
  );

  await tx.paymentAllocation.createMany({
    data: allocations.map((share) => ({ ...share, receiptId: receipt.id })),
  });
  await projectLessonPayments(tx, tutorId, lessonIds, { remainderOverride });

  return { receiptIds: [receipt.id], affectedLessonIds: lessonIds };
};

const requireNoRefunds = (receipt: ReceiptForMutation) => {
  if (receipt.allocations.some((item) => item.refundAllocations.length > 0)) {
    throw new PaymentReceiptError(
      409,
      "У поступления есть действующие возвраты. Проверьте их в деталях поступления"
    );
  }
};

const mergeReceipts = async (
  tx: Prisma.TransactionClient,
  tutorId: string,
  timezone: string,
  command: MergePaymentReceipts
): Promise<SplitPaymentReceiptResult> => {
  requireMatchingAllocationSum(
    command.amountKopecks,
    command.sources.map(({ amountKopecks }) => amountKopecks)
  );
  const newShares: (Awaited<ReturnType<typeof loadNewAllocations>>[number] & {
    sourcePaymentDate: Date | null;
  })[] = [];
  const storedShares: Array<{
    receiptId: string;
    id: string;
    lessonId: string | null;
    amount: Prisma.Decimal;
    sourcePaymentDate: Date | null;
    hasPaymentDate: boolean;
    deletedCommissionCredit: Prisma.Decimal | null;
  }> = [];
  const studentIds = new Set<string | null>();
  const sourceDates: Date[] = [];
  const legacy = command.sources.filter((source) => source.kind === "single");
  const lessons = await loadOwnedLessonsForPayment(
    tx,
    tutorId,
    legacy.map(({ id }) => id)
  );

  for (const [index, lesson] of lessons.entries()) {
    if (
      lesson.updatedAt.toISOString() !== legacy[index].revision ||
      lesson.paymentAllocations.length > 0 ||
      !lesson.isPaid ||
      !lesson.receivedAmount?.gt(0)
    ) {
      throw new PaymentReceiptError(409, PAYMENT_CONFLICT);
    }
    studentIds.add(lesson.studentId);
    const paidAt = lesson.paymentDate ?? lesson.startTime;
    sourceDates.push(paidAt);
    newShares.push({
      lessonId: lesson.id,
      amount: fromKopecks(legacy[index].amountKopecks),
      sourcePaymentDate: sourceDateOnUnchangedDay(command.date, timezone, paidAt, paidAt),
      ...lessonPaymentSnapshot(lesson),
    });
  }

  for (const { kind, id, revision, amountKopecks } of command.sources) {
    if (kind === "single") continue;
    const source = await loadVersionedReceipt(tx, tutorId, id, revision);
    requireNoRefunds(source);
    if (source.allocations.length !== 1) {
      throw new PaymentReceiptError(409, "Выберите самостоятельные оплаты одного ученика");
    }
    const [share] = source.allocations;
    const amount = fromKopecks(amountKopecks);
    studentIds.add(source.studentId);
    sourceDates.push(source.receivedAt);
    storedShares.push({
      receiptId: source.id,
      id: share.id,
      lessonId: share.lessonId,
      amount,
      ...reviseAllocationDate(command.date, timezone, source.receivedAt, {
        ...share,
        hasPaymentDate: share.hasPaymentDate || share.lessonId !== null,
        sourcePaymentDate: share.sourcePaymentDate ?? source.receivedAt,
      }),
      deletedCommissionCredit: capDeletedCredit(share.deletedCommissionCredit, amount),
    });
  }

  const [studentId] = studentIds;
  if (studentIds.size !== 1 || !studentId) {
    throw new PaymentReceiptError(409, "Объединить можно только оплаты одного ученика");
  }

  const sources = [...newShares, ...storedShares];
  const lessonIds = liveLessonIds(sources);
  if (sources.filter((share) => share.lessonId !== null).length !== lessonIds.length) {
    throw new PaymentReceiptError(
      409,
      "Нельзя объединить поступления с оплатой одного и того же урока"
    );
  }

  const receipt = await createReceiptHeader(
    tx,
    tutorId,
    studentId,
    receiptInstant(command.date, timezone, sourceDates),
    fromKopecks(command.amountKopecks)
  );
  for (const {
    id,
    amount,
    sourcePaymentDate,
    hasPaymentDate,
    deletedCommissionCredit,
  } of storedShares) {
    await tx.paymentAllocation.update({
      where: { id },
      data: {
        receiptId: receipt.id,
        amount,
        sourcePaymentDate,
        hasPaymentDate,
        deletedCommissionCredit,
      },
    });
  }
  if (newShares.length > 0) {
    await tx.paymentAllocation.createMany({
      data: newShares.map((share) => ({ ...share, receiptId: receipt.id })),
    });
  }
  if (storedShares.length > 0) {
    await tx.paymentReceipt.deleteMany({
      where: { id: { in: storedShares.map(({ receiptId }) => receiptId) }, tutorId },
    });
  }
  await projectLessonPayments(tx, tutorId, lessonIds);
  return {
    receiptIds: [receipt.id],
    affectedLessonIds: lessonIds,
  };
};

const editReceipt = async (
  tx: Prisma.TransactionClient,
  tutorId: string,
  timezone: string,
  id: string,
  command: EditPaymentReceipt
): Promise<SplitPaymentReceiptResult> => {
  requireMatchingAllocationSum(
    command.amountKopecks,
    command.allocations.map(({ amountKopecks }) => amountKopecks)
  );
  const receipt = await loadVersionedReceipt(tx, tutorId, id, command.expectedRevision);
  const retained = new Map(
    command.allocations.flatMap((item) =>
      "allocationId" in item ? [[item.allocationId, item] as const] : []
    )
  );
  const priorById = new Map(receipt.allocations.map((item) => [item.id, item]));
  if ([...retained.keys()].some((allocationId) => !priorById.has(allocationId))) {
    throw new PaymentReceiptError(409, PAYMENT_CONFLICT);
  }

  for (const share of receipt.allocations) {
    if (!share.refundAllocations.length) continue;
    if ((retained.get(share.id)?.amountKopecks ?? 0) < refundedKopecks(share.refundAllocations)) {
      throw new PaymentReceiptError(
        409,
        "Нельзя удалить долю с возвратами или уменьшить её ниже возвращённой суммы"
      );
    }
    if (
      share.refundAllocations.some(
        ({ refund }) => command.date > toDateKeyInTimezone(refund.refundedAt, timezone)
      )
    ) {
      throw new PaymentReceiptError(409, "Дата поступления не может быть позже даты возврата");
    }
  }

  const additions = command.allocations.flatMap((item) => ("lessonId" in item ? [item] : []));
  if (additions.length > 0 && !receipt.studentId) {
    throw new PaymentReceiptError(409, "Нельзя добавить уроки к поступлению удалённого ученика");
  }
  const newShares = receipt.studentId
    ? await loadNewAllocations(tx, tutorId, receipt.studentId, additions, { receiptId: id })
    : [];
  const removed = receipt.allocations.filter((item) => !retained.has(item.id));
  // The chosen local day can contain a refund before the preferred UTC instant.
  const refundDates = receipt.allocations.flatMap(({ refundAllocations }) =>
    refundAllocations.map(({ refund }) => refund.refundedAt)
  );
  const date = refundDates.reduce(
    (instant, refundedAt) => (refundedAt < instant ? refundedAt : instant),
    receiptInstant(command.date, timezone, [receipt.receivedAt])
  );

  if (command.amountKopecks === 0) {
    const [item] = receipt.allocations;
    if (
      !receipt.isStandalone ||
      receipt.allocations.length !== 1 ||
      !item.lessonId ||
      command.allocations.length !== 1 ||
      retained.get(item.id)?.amountKopecks !== 0
    ) {
      throw new PaymentReceiptError(
        400,
        "Нулевая сумма допустима только для отдельной оплаты урока"
      );
    }
    requireNoRefunds(receipt);
    const revised = reviseAllocationDate(
      command.date,
      timezone,
      receipt.receivedAt,
      item,
      command.confirmDate
    );
    // A paid lesson can have receivedAmount=0; a receipt must represent positive cash.
    await tx.paymentReceipt.delete({ where: { id, tutorId } });
    await projectLessonPayments(tx, tutorId, [item.lessonId], {
      zeroPaymentDate: revised.hasPaymentDate ? date : null,
    });
    return { receiptIds: [id], affectedLessonIds: [item.lessonId] };
  }

  await tx.paymentReceipt.update({
    where: { id, tutorId },
    data: {
      amount: fromKopecks(command.amountKopecks),
      receivedAt: date,
      isStandalone: receipt.isStandalone && !newShares.length,
    },
  });
  if (removed.length > 0) {
    await tx.paymentAllocation.deleteMany({
      where: { receiptId: id, id: { in: removed.map((item) => item.id) } },
    });
  }

  for (const item of receipt.allocations) {
    const correction = retained.get(item.id);
    if (!correction) continue;
    const amount = fromKopecks(correction.amountKopecks);
    const revised = reviseAllocationDate(
      command.date,
      timezone,
      receipt.receivedAt,
      item,
      command.confirmDate
    );
    await tx.paymentAllocation.update({
      where: { id: item.id },
      data: {
        amount,
        ...revised,
        deletedCommissionCredit: capDeletedCredit(item.deletedCommissionCredit, amount),
        ...(correction.isTaxExempt !== undefined && {
          isTaxExempt: correction.isTaxExempt,
          taxIndependent: true,
        }),
      },
    });
  }

  if (newShares.length > 0) {
    await prepareExistingPaymentsForTopup(tx, tutorId, liveLessonIds(newShares));
    await tx.paymentAllocation.createMany({
      data: newShares.map((item) => ({ ...item, receiptId: id })),
    });
  }

  const lessonIds = liveLessonIds([...receipt.allocations, ...newShares]);
  await projectLessonPayments(tx, tutorId, lessonIds);
  return {
    receiptIds: [id],
    affectedLessonIds: lessonIds,
  };
};

const splitReceipt = async (
  tx: Prisma.TransactionClient,
  tutorId: string,
  timezone: string,
  id: string,
  command: SplitPaymentReceipt
): Promise<SplitPaymentReceiptResult> => {
  const receipt = await loadVersionedReceipt(tx, tutorId, id, command.expectedRevision);
  requireNoRefunds(receipt);
  const days = new Map(command.dates.map(({ allocationId, date }) => [allocationId, date]));
  if (
    receipt.allocations.length !== days.size ||
    receipt.allocations.some((item) => !days.has(item.id))
  ) {
    throw new PaymentReceiptError(409, PAYMENT_CONFLICT);
  }

  const dates = new Map<string, Date>();
  for (const day of new Set(days.values())) {
    dates.set(day, receiptInstant(day, timezone, [receipt.receivedAt]));
  }

  const receiptIds: string[] = [];
  for (const item of receipt.allocations) {
    const day = days.get(item.id)!;
    const date = dates.get(day)!;
    const revised = reviseAllocationDate(day, timezone, receipt.receivedAt, item);
    const next = await createReceiptHeader(tx, tutorId, receipt.studentId, date, item.amount);
    await tx.paymentAllocation.update({
      where: { id: item.id },
      data: {
        receiptId: next.id,
        ...revised,
        hasPaymentDate: revised.hasPaymentDate || item.lessonId !== null,
      },
    });
    receiptIds.push(next.id);
  }
  await tx.paymentReceipt.delete({ where: { id, tutorId } });
  const lessonIds = liveLessonIds(receipt.allocations);
  await projectLessonPayments(tx, tutorId, lessonIds);
  return { receiptIds, affectedLessonIds: lessonIds };
};

const executePayment = async (
  tx: Prisma.TransactionClient,
  tutorId: string,
  timezone: string,
  action: PaymentAction
): Promise<SplitPaymentReceiptResult> => {
  switch (action.kind) {
    case "create": {
      const allocations = await stageReceiptCreation(tx, tutorId, action.payload);
      return insertNewReceipt(tx, tutorId, timezone, action.payload, allocations);
    }
    case "merge":
      return mergeReceipts(tx, tutorId, timezone, action.payload);
    case "edit":
      return editReceipt(tx, tutorId, timezone, action.id, action.payload);
    case "split":
      return splitReceipt(tx, tutorId, timezone, action.id, action.payload);
    case "void": {
      const receipt = await loadVersionedReceipt(
        tx,
        tutorId,
        action.id,
        action.payload.expectedRevision
      );
      requireNoRefunds(receipt);
      const lessonIds = liveLessonIds(receipt.allocations);
      await tx.paymentReceipt.delete({ where: { id: receipt.id, tutorId } });
      await projectLessonPayments(tx, tutorId, lessonIds);
      return { receiptIds: [receipt.id], affectedLessonIds: lessonIds };
    }
  }
};

export const runPaymentReceiptOperation = (
  tutorId: string,
  timezone: string,
  action: PaymentAction
) =>
  runPaymentOperation(
    makePaymentOperationIdentity(tutorId, action.payload.requestId, action, timezone),
    (tx) => executePayment(tx, tutorId, timezone, action)
  );
