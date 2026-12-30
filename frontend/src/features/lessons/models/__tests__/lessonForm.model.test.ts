import { allSettled, fork } from "effector";
import { describe, it, expect, vi, beforeEach } from "vitest";

import { studentModel } from "@entities";
import { lessonsApi, notificationsModel } from "@shared";
import type { CreatePaymentReceiptDto, Lesson } from "@shared";

import {
  $canSubmit,
  $errors,
  $receivedAmountError,
  $confirmDialog,
  dateChanged,
  formSubmitted,
  confirmDialogOpened,
  confirmDialogClosed,
} from "../lessonForm.model";
import { $editingLesson, $formData, fieldChanged, formOpened } from "../lessonFormDraft.model";
import * as lessonFormReceiptModel from "../lessonFormReceipt.model";
import * as lessonsEditDialogModel from "../lessonsEditDialog.model";
import "../lessonsNotifications.model";
import * as paymentReceiptsModel from "../paymentReceipts.model";
import * as paymentWizardModel from "../paymentWizard.model";
import * as paymentWizardSubmitModel from "../paymentWizardSubmit.model";

vi.mock("@shared", async () => {
  const actual = await vi.importActual("@shared");
  return {
    ...actual,
    lessonsApi: {
      getAll: vi.fn(),
      getById: vi.fn(),
      getUpcoming: vi.fn(),
      getByWeek: vi.fn(),
      getByDateRange: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      updateWithReceipt: vi.fn(),
      delete: vi.fn(),
    },
  };
});

const createMockLesson = (overrides: Partial<Lesson> = {}): Lesson => ({
  id: "lesson-1",
  subject: "PHYSICS",
  lessonType: "EGE",
  startTime: "2026-01-15T10:00:00.000Z",
  endTime: "2026-01-15T11:00:00.000Z",
  status: "SCHEDULED",
  isPaid: false,
  studentId: "student-1",
  price: 1500,
  description: "Test description",
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  ...overrides,
});

describe("lessonForm.model", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("formSubmitted (double-submit guard)", () => {
    it("должен вызвать API один раз даже при двух последовательных formSubmitted, пока первый запрос в полёте", async () => {
      const scope = fork({
        values: new Map([
          [
            $formData,
            {
              subject: "PHYSICS",
              lessonType: "EGE",
              description: "",
              startTime: new Date("2026-01-15T10:00:00.000Z"),
              endTime: new Date("2026-01-15T11:00:00.000Z"),
              price: "1500",
              studentId: "student-1",
              homework: "",
              notes: "",
              isRecurring: false,
              isPaid: false,
              isHomeworkSentByTeacher: false,
              paymentDate: undefined,
            },
          ],
        ]),
      });

      let resolveFirst: (lesson: Lesson) => void = () => undefined;
      const firstResponse = new Promise<Lesson>((resolve) => {
        resolveFirst = resolve;
      });

      vi.mocked(lessonsApi.create).mockReturnValueOnce(firstResponse);

      const firstSubmit = allSettled(formSubmitted, { scope });
      const secondSubmit = allSettled(formSubmitted, { scope });

      resolveFirst(createMockLesson({ id: "lesson-created" }));
      await Promise.all([firstSubmit, secondSubmit]);

      expect(lessonsApi.create).toHaveBeenCalledTimes(1);
    });
  });

  describe("formOpened", () => {
    it("should initialize form with lesson data", async () => {
      const scope = fork();
      const lesson = createMockLesson();

      await allSettled(formOpened, { scope, params: { lesson, open: true } });

      const formData = scope.getState($formData);
      expect(formData.subject).toBe("PHYSICS");
      expect(formData.lessonType).toBe("EGE");
      expect(formData.studentId).toBe("student-1");
      expect(formData.price).toBe("1500");
    });

    it("should initialize form with default data when no lesson", async () => {
      const scope = fork();

      await allSettled(formOpened, { scope, params: { lesson: undefined, open: true } });

      const formData = scope.getState($formData);
      expect(formData.subject).toBe("PHYSICS");
      expect(formData.lessonType).toBe("EGE");
      expect(formData.studentId).toBe("");
      expect(formData.price).toBe("");
    });

    it("should set editing lesson when lesson provided", async () => {
      const scope = fork();
      const lesson = createMockLesson();

      await allSettled(formOpened, { scope, params: { lesson, open: true } });

      const editingLesson = scope.getState($editingLesson);
      expect(editingLesson).toEqual(lesson);
    });

    it("should clear editing lesson when no lesson provided", async () => {
      const scope = fork();

      await allSettled(formOpened, { scope, params: { lesson: undefined, open: true } });

      const editingLesson = scope.getState($editingLesson);
      expect(editingLesson).toBeUndefined();
    });

    it("should clear errors when form opened", async () => {
      const scope = fork({
        values: new Map([[$errors, { studentId: "Error" }]]),
      });

      await allSettled(formOpened, { scope, params: { lesson: undefined, open: true } });

      const errors = scope.getState($errors);
      expect(Object.keys(errors)).toHaveLength(0);
    });

    it("should not update when dialog is closed", async () => {
      const scope = fork();
      const lesson = createMockLesson();

      await allSettled(formOpened, { scope, params: { lesson, open: false } });

      const formData = scope.getState($formData);
      expect(formData.studentId).toBe("");
    });
  });

  describe("fieldChanged", () => {
    it("should update form field", async () => {
      const scope = fork();

      await allSettled(fieldChanged, { scope, params: { field: "subject", value: "MATHEMATICS" } });

      const formData = scope.getState($formData);
      expect(formData.subject).toBe("MATHEMATICS");
    });

    it("should clear field error when field changed", async () => {
      const scope = fork({
        values: new Map([[$errors, { studentId: "Error", price: "Another error" }]]),
      });

      await allSettled(fieldChanged, { scope, params: { field: "studentId", value: "student-1" } });

      const errors = scope.getState($errors);
      expect(errors.studentId).toBeUndefined();
      expect(errors.price).toBe("Another error");
    });

    it("should update boolean field", async () => {
      const scope = fork();

      await allSettled(fieldChanged, { scope, params: { field: "isPaid", value: true } });

      const formData = scope.getState($formData);
      expect(formData.isPaid).toBe(true);
    });

    it("should update string field", async () => {
      const scope = fork();

      await allSettled(fieldChanged, {
        scope,
        params: { field: "description", value: "New description" },
      });

      const formData = scope.getState($formData);
      expect(formData.description).toBe("New description");
    });
  });

  describe("dateChanged", () => {
    it("should update start time and adjust end time", async () => {
      const scope = fork();
      const originalData = scope.getState($formData);
      const originalDuration = originalData.endTime.getTime() - originalData.startTime.getTime();
      const newStartTime = new Date("2026-01-15T14:00:00.000Z");

      await allSettled(dateChanged, {
        scope,
        params: { field: "startTime", value: newStartTime },
      });

      const formData = scope.getState($formData);
      expect(formData.startTime).toEqual(newStartTime);
      const newDuration = formData.endTime.getTime() - formData.startTime.getTime();
      expect(newDuration).toBe(originalDuration);
    });

    it("should update end time without affecting start time", async () => {
      const scope = fork();
      const originalData = scope.getState($formData);
      const newEndTime = new Date("2026-01-15T13:00:00.000Z");

      await allSettled(dateChanged, { scope, params: { field: "endTime", value: newEndTime } });

      const formData = scope.getState($formData);
      expect(formData.endTime).toEqual(newEndTime);
      expect(formData.startTime).toEqual(originalData.startTime);
    });

    it("should not update when value is null", async () => {
      const scope = fork();
      const originalData = scope.getState($formData);

      await allSettled(dateChanged, { scope, params: { field: "startTime", value: null } });

      const formData = scope.getState($formData);
      expect(formData.startTime).toEqual(originalData.startTime);
    });
  });

  describe("confirmDialog", () => {
    it("should open confirm dialog", async () => {
      const scope = fork();
      const dialogData = {
        open: true,
        title: "Confirm",
        message: "Are you sure?",
        action: () => undefined,
      };

      await allSettled(confirmDialogOpened, { scope, params: dialogData });

      const confirmDialog = scope.getState($confirmDialog);
      expect(confirmDialog.open).toBe(true);
      expect(confirmDialog.title).toBe("Confirm");
      expect(confirmDialog.message).toBe("Are you sure?");
    });

    it("should close confirm dialog", async () => {
      const scope = fork({
        values: new Map([
          [
            $confirmDialog,
            {
              open: true,
              title: "Confirm",
              message: "Are you sure?",
              action: () => undefined,
            },
          ],
        ]),
      });

      await allSettled(confirmDialogClosed, { scope });

      const confirmDialog = scope.getState($confirmDialog);
      expect(confirmDialog.open).toBe(false);
    });
  });

  describe("withoutStudent toggle", () => {
    it("should clear studentId, disable recurring and set price 0 when toggled on", async () => {
      const scope = fork();
      await allSettled(formOpened, { scope, params: { lesson: undefined, open: true } });
      await allSettled(fieldChanged, { scope, params: { field: "studentId", value: "student-1" } });
      await allSettled(fieldChanged, { scope, params: { field: "isRecurring", value: true } });
      await allSettled(fieldChanged, { scope, params: { field: "withoutStudent", value: true } });

      const formData = scope.getState($formData);
      expect(formData.withoutStudent).toBe(true);
      expect(formData.studentId).toBe("");
      expect(formData.isRecurring).toBe(false);
      expect(formData.price).toBe("0");
    });

    it("should clear prospect fields when toggled off", async () => {
      const scope = fork();
      await allSettled(formOpened, { scope, params: { lesson: undefined, open: true } });
      await allSettled(fieldChanged, { scope, params: { field: "withoutStudent", value: true } });
      await allSettled(fieldChanged, { scope, params: { field: "prospectName", value: "Пётр" } });
      await allSettled(fieldChanged, {
        scope,
        params: { field: "prospectContactMethod", value: "MAX" },
      });
      await allSettled(fieldChanged, { scope, params: { field: "withoutStudent", value: false } });

      const formData = scope.getState($formData);
      expect(formData.prospectName).toBe("");
      expect(formData.prospectPhone).toBe("");
      expect(formData.prospectContactMethod).toBe("");
      expect(formData.price).toBe("");
    });
  });

  describe("prospect lesson submit", () => {
    it("should create lesson with prospect fields and without studentId", async () => {
      const scope = fork();
      vi.mocked(lessonsApi.create).mockResolvedValueOnce(
        createMockLesson({ id: "lesson-prospect", studentId: null })
      );

      await allSettled(formOpened, { scope, params: { lesson: undefined, open: true } });
      await allSettled(fieldChanged, { scope, params: { field: "withoutStudent", value: true } });
      await allSettled(fieldChanged, {
        scope,
        params: { field: "prospectName", value: "Пётр (пробный)" },
      });
      await allSettled(formSubmitted, { scope });

      expect(lessonsApi.create).toHaveBeenCalledTimes(1);
      const payload = vi.mocked(lessonsApi.create).mock.calls[0][0];
      expect(payload.prospectName).toBe("Пётр (пробный)");
      expect(payload.studentId).toBeUndefined();
      expect(payload.isRecurring).toBeUndefined();
      expect(payload.price).toBe(0);
    });

    it("should show error and skip API call when prospect name is blank", async () => {
      const scope = fork();

      await allSettled(formOpened, { scope, params: { lesson: undefined, open: true } });
      await allSettled(fieldChanged, { scope, params: { field: "withoutStudent", value: true } });
      await allSettled(fieldChanged, { scope, params: { field: "prospectName", value: "   " } });
      await allSettled(formSubmitted, { scope });

      expect(lessonsApi.create).not.toHaveBeenCalled();
      expect(scope.getState($errors).prospectName).toBe("Укажите имя ученика");
    });
  });

  describe("linking prospect lesson to student", () => {
    it("should update lesson with studentId and without prospect fields after toggle off", async () => {
      const prospectLesson = createMockLesson({
        id: "lesson-prospect",
        studentId: null,
        student: undefined,
        prospectName: "Пётр (пробный)",
        prospectPhone: "+79990000000",
        prospectContactMethod: "MAX",
        price: 0,
      });
      const scope = fork();
      vi.mocked(lessonsApi.update).mockResolvedValueOnce(
        createMockLesson({ id: "lesson-prospect", studentId: "student-1" })
      );

      await allSettled(formOpened, { scope, params: { lesson: prospectLesson, open: true } });
      await allSettled(fieldChanged, { scope, params: { field: "withoutStudent", value: false } });
      await allSettled(fieldChanged, { scope, params: { field: "studentId", value: "student-1" } });
      await allSettled(formSubmitted, { scope });

      expect(lessonsApi.update).toHaveBeenCalledTimes(1);
      const [id, payload] = vi.mocked(lessonsApi.update).mock.calls[0];
      expect(id).toBe("lesson-prospect");
      expect(payload.studentId).toBe("student-1");
      expect(payload.prospectName).toBeUndefined();
      expect(payload.prospectPhone).toBeUndefined();
      expect(payload.prospectContactMethod).toBeUndefined();
      // Регрессия mqa 2026-08-09 #1: цена 0 не должна подменяться ставкой ученика
      expect(payload.price).toBe(0);
    });
  });

  describe("tax choice", () => {
    it("stores an explicit choice in the draft", async () => {
      const scope = fork();

      await allSettled(formOpened, { scope, params: { lesson: undefined, open: true } });
      expect(scope.getState($formData).taxChoice).toBeUndefined();

      await allSettled(fieldChanged, {
        scope,
        params: { field: "taxChoice", value: "withoutTax" },
      });

      expect(scope.getState($formData).taxChoice).toBe("withoutTax");
    });

    it("sends the explicit choice when creating a lesson", async () => {
      const scope = fork();
      vi.mocked(lessonsApi.create).mockResolvedValueOnce(createMockLesson({ isTaxExempt: true }));

      await allSettled(formOpened, { scope, params: { lesson: undefined, open: true } });
      await allSettled(fieldChanged, { scope, params: { field: "studentId", value: "student-1" } });
      await allSettled(fieldChanged, {
        scope,
        params: { field: "taxChoice", value: "withoutTax" },
      });
      await allSettled(formSubmitted, { scope });

      expect(lessonsApi.create).toHaveBeenCalledTimes(1);
      expect(vi.mocked(lessonsApi.create).mock.calls[0][0].taxChoice).toBe("withoutTax");
    });

    it("sends the explicit tax mode without resending dates or applying the hourly rate", async () => {
      const lesson = createMockLesson({ isTaxExempt: true, price: undefined });
      const scope = fork({
        values: [
          [
            studentModel.$students,
            [
              {
                id: "student-1",
                name: "Иван",
                archived: false,
                hourlyRate: 1500,
                createdAt: lesson.createdAt,
                updatedAt: lesson.updatedAt,
              },
            ],
          ],
        ],
      });
      vi.mocked(lessonsApi.update).mockResolvedValueOnce({ ...lesson, isTaxExempt: false });

      await allSettled(formOpened, { scope, params: { lesson, open: true } });
      await allSettled(fieldChanged, { scope, params: { field: "taxChoice", value: "withTax" } });
      expect(scope.getState($formData).price).toBe("");
      await allSettled(formSubmitted, { scope });

      expect(lessonsApi.update).toHaveBeenCalledTimes(1);
      const [id, payload] = vi.mocked(lessonsApi.update).mock.calls[0];
      expect(id).toBe(lesson.id);
      expect(payload).toHaveProperty("taxChoice", "withTax");
      expect(payload).not.toHaveProperty("isTaxExempt");
      expect(payload).not.toHaveProperty("startTime");
      expect(payload).not.toHaveProperty("endTime");
      expect(payload).not.toHaveProperty("price");
    });

    it("warns when a conflict skips the date with the explicit exception", async () => {
      const scope = fork();
      vi.mocked(lessonsApi.create).mockResolvedValueOnce({
        ...createMockLesson(),
        firstTaxExceptionSkipped: true,
      });
      await allSettled(formOpened, { scope, params: { open: true } });
      await allSettled(fieldChanged, { scope, params: { field: "studentId", value: "student-1" } });
      await allSettled(fieldChanged, { scope, params: { field: "isRecurring", value: true } });
      await allSettled(fieldChanged, {
        scope,
        params: { field: "taxChoice", value: "withoutTax" },
      });
      await allSettled(formSubmitted, { scope });

      expect(scope.getState(notificationsModel.$notification)).toMatchObject({
        type: "warning",
        message: expect.stringContaining("Урок с ручным налоговым режимом не создан"),
      });
    });

    it("should send nothing when the form is closed without saving", async () => {
      const lesson = createMockLesson({ isTaxExempt: false });
      const scope = fork();

      await allSettled(formOpened, { scope, params: { lesson, open: true } });
      await allSettled(fieldChanged, {
        scope,
        params: { field: "taxChoice", value: "withoutTax" },
      });
      await allSettled(formOpened, { scope, params: { lesson, open: false } });
      await allSettled(formOpened, { scope, params: { lesson, open: true } });

      expect(lessonsApi.create).not.toHaveBeenCalled();
      expect(lessonsApi.update).not.toHaveBeenCalled();
      expect(scope.getState($formData).taxChoice).toBeUndefined();
    });
  });

  describe("received amount", () => {
    const paidLesson = createMockLesson({
      isPaid: true,
      paymentDate: "2026-01-10T00:00:00.000Z",
      receivedAmount: 1800,
    });

    it("should take the received amount of a paid lesson into the form", async () => {
      const scope = fork();

      await allSettled(formOpened, { scope, params: { lesson: paidLesson, open: true } });

      expect(scope.getState($formData).receivedAmount).toBe("1800");
      expect(scope.getState($receivedAmountError)).toBeNull();
      expect(scope.getState($canSubmit)).toBe(true);
    });

    it("should report an error and block saving when the amount is cleared", async () => {
      const scope = fork();
      await allSettled(formOpened, { scope, params: { lesson: paidLesson, open: true } });

      await allSettled(fieldChanged, { scope, params: { field: "receivedAmount", value: "" } });

      expect(scope.getState($receivedAmountError)).toBe("Укажите полученную сумму");
      expect(scope.getState($canSubmit)).toBe(false);

      await allSettled(formSubmitted, { scope });
      expect(lessonsApi.update).not.toHaveBeenCalled();
      expect(scope.getState($errors)).toEqual({ receivedAmount: "Укажите полученную сумму" });
    });

    it("should not report an error for an unpaid lesson", async () => {
      const scope = fork();

      await allSettled(formOpened, { scope, params: { lesson: createMockLesson(), open: true } });

      expect(scope.getState($formData).receivedAmount).toBe("");
      expect(scope.getState($receivedAmountError)).toBeNull();
    });

    it("should send the edited amount when a paid lesson is saved", async () => {
      const scope = fork();
      vi.mocked(lessonsApi.update).mockResolvedValueOnce(paidLesson);

      await allSettled(formOpened, { scope, params: { lesson: paidLesson, open: true } });
      await allSettled(fieldChanged, { scope, params: { field: "receivedAmount", value: "2500" } });
      await allSettled(formSubmitted, { scope });

      expect(lessonsApi.update).toHaveBeenCalledTimes(1);
      const [id, payload] = vi.mocked(lessonsApi.update).mock.calls[0];
      expect(id).toBe(paidLesson.id);
      expect(payload).toMatchObject({ isPaid: true, receivedAmount: 2500 });
    });

    it("should not send an amount when the payment is removed in the form", async () => {
      const scope = fork();
      vi.mocked(lessonsApi.update).mockResolvedValueOnce(createMockLesson());

      await allSettled(formOpened, { scope, params: { lesson: paidLesson, open: true } });
      await allSettled(fieldChanged, { scope, params: { field: "isPaid", value: false } });
      await allSettled(fieldChanged, { scope, params: { field: "receivedAmount", value: "" } });
      await allSettled(formSubmitted, { scope });

      const [, payload] = vi.mocked(lessonsApi.update).mock.calls[0];
      expect(payload).toHaveProperty("isPaid", false);
      expect(payload).not.toHaveProperty("receivedAmount");
    });
  });
});

describe("lesson form and receipt", () => {
  const receipt: CreatePaymentReceiptDto = {
    requestId: "draft-1",
    studentId: "student-1",
    date: "2026-01-15",
    amountKopecks: 250000,
    allocations: [
      {
        lessonId: "lesson-1",
        expectedUpdatedAt: "2026-01-01T00:00:00.000Z",
        amountKopecks: 150000,
      },
      {
        lessonId: "lesson-2",
        expectedUpdatedAt: "2026-01-01T00:00:00.000Z",
        amountKopecks: 100000,
      },
    ],
  };

  beforeEach(() => {
    vi.mocked(lessonsApi.update).mockReset();
    vi.mocked(lessonsApi.updateWithReceipt).mockReset();
    vi.mocked(lessonsApi.getById).mockReset();
  });

  const setUpEditor = async () => {
    const lesson = createMockLesson();
    const scope = fork();
    await allSettled(lessonsEditDialogModel.dialogOpened, { scope, params: lesson });
    await allSettled(formOpened, { scope, params: { lesson, open: true } });
    await allSettled(paymentWizardSubmitModel.receiptDraftStaged, {
      scope,
      params: { lessonId: lesson.id, paymentReceipt: receipt },
    });
    return { lesson, scope };
  };

  it("сохраняет отдельную доплату за пробный урок только при сохранении его редактора", async () => {
    const lesson = createMockLesson({
      studentId: null,
      prospectName: "Аня",
      isPaid: true,
      price: 1000,
      receivedAmount: 200,
      paymentRemainderExpected: true,
    });
    const create = vi.fn();
    const scope = fork({ handlers: [[paymentReceiptsModel.createReceiptFx, create]] });
    await allSettled(lessonsEditDialogModel.dialogOpened, { scope, params: lesson });
    await allSettled(formOpened, { scope, params: { lesson, open: true } });
    await allSettled(paymentWizardModel.lessonPaymentOpened, {
      scope,
      params: { kind: "lesson", lesson, groupStudentId: null, deferReceipt: true },
    });
    await allSettled(paymentWizardSubmitModel.singlePaymentSubmitted, { scope, params: "topup" });
    expect(create).not.toHaveBeenCalled();
    expect(lessonsApi.updateWithReceipt).not.toHaveBeenCalled();
    expect(scope.getState(lessonFormReceiptModel.$pendingReceipt)).toMatchObject({
      studentId: null,
      standalone: true,
      amountKopecks: 80000,
    });
    vi.mocked(lessonsApi.updateWithReceipt).mockResolvedValue({
      message: "",
      lesson: { ...lesson, paymentReceiptId: null, receivedAmount: 1000 },
      paymentReceipt: { receiptId: "topup", affectedLessonIds: [] },
    });
    await allSettled(formSubmitted, { scope });
    expect(lessonsApi.update).not.toHaveBeenCalled();
    expect(lessonsApi.updateWithReceipt).toHaveBeenCalledOnce();
    const [, data, receiptInput] = vi.mocked(lessonsApi.updateWithReceipt).mock.calls[0];
    expect(data).not.toHaveProperty("isPaid");
    expect(data).not.toHaveProperty("receivedAmount");
    expect(receiptInput).toMatchObject({
      studentId: null,
      standalone: true,
      amountKopecks: 80000,
      allocations: [{ lessonId: lesson.id, amountKopecks: 80000 }],
    });
  });

  it("уточняет ожидание остатка нескольких долей без изменения фактической оплаты", async () => {
    const allocation = {
      allocationId: "a",
      receiptId: "r1",
      amount: 200,
      refundedAmount: 0,
      paymentDate: null,
      isTaxExempt: false,
      taxIndependent: true,
      isStandalone: true,
      refundRevision: 0,
    };
    const lesson = createMockLesson({
      isPaid: true,
      price: 1000,
      receivedAmount: 500,
      paymentReceiptId: null,
      paymentRemainderExpected: true,
      paymentAllocations: [
        allocation,
        { ...allocation, allocationId: "b", receiptId: "r2", amount: 300 },
      ],
    });
    const scope = fork();
    await allSettled(formOpened, { scope, params: { lesson, open: true } });
    await allSettled(fieldChanged, {
      scope,
      params: { field: "paymentRemainderExpected", value: false },
    });
    vi.mocked(lessonsApi.update).mockResolvedValue({ ...lesson, paymentRemainderExpected: false });
    await allSettled(formSubmitted, { scope });
    const [, data] = vi.mocked(lessonsApi.update).mock.calls[0];
    expect(data).toMatchObject({
      paymentRemainderExpected: false,
      expectedPaymentUpdatedAt: lesson.updatedAt,
    });
    expect(data).not.toHaveProperty("isPaid");
    expect(data).not.toHaveProperty("receivedAmount");
  });

  it("retains a staged top-up while a price edit temporarily closes the remainder", async () => {
    const lesson = createMockLesson({ isPaid: true, price: 1000, receivedAmount: 700 });
    const scope = fork();
    await allSettled(lessonsEditDialogModel.dialogOpened, { scope, params: lesson });
    await allSettled(formOpened, { scope, params: { lesson, open: true } });
    const topup = {
      ...receipt,
      amountKopecks: 10000,
      standalone: true,
      allocations: [
        { lessonId: lesson.id, expectedUpdatedAt: lesson.updatedAt, amountKopecks: 10000 },
      ],
    };
    await allSettled(paymentWizardSubmitModel.receiptDraftStaged, {
      scope,
      params: { lessonId: lesson.id, paymentReceipt: topup },
    });
    for (const price of ["0", "700"]) {
      await allSettled(fieldChanged, { scope, params: { field: "price", value: price } });
      expect(scope.getState($canSubmit)).toBe(false);
      expect(scope.getState(lessonFormReceiptModel.$pendingReceipt)).toEqual(topup);
      await allSettled(formSubmitted, { scope });
      expect(lessonsApi.updateWithReceipt).not.toHaveBeenCalled();
      expect(lessonsApi.update).not.toHaveBeenCalled();
    }
    await allSettled(fieldChanged, { scope, params: { field: "price", value: "900" } });
    expect(scope.getState($canSubmit)).toBe(true);
    expect(scope.getState(lessonFormReceiptModel.$pendingReceipt)).toEqual(topup);
    vi.mocked(lessonsApi.updateWithReceipt).mockResolvedValue({
      message: "",
      lesson: { ...lesson, price: 900, receivedAmount: 800 },
      paymentReceipt: { receiptId: "topup", affectedLessonIds: [] },
    });
    await allSettled(formSubmitted, { scope });
    expect(lessonsApi.updateWithReceipt).toHaveBeenCalledWith(
      lesson.id,
      expect.objectContaining({ price: 900 }),
      topup
    );
  });

  it("отправляет изменения урока и распределение одним запросом только по сохранению", async () => {
    const { lesson, scope } = await setUpEditor();
    expect(lessonsApi.updateWithReceipt).not.toHaveBeenCalled();
    await allSettled(fieldChanged, {
      scope,
      params: { field: "description", value: "План урока" },
    });
    await allSettled(fieldChanged, { scope, params: { field: "taxChoice", value: "withoutTax" } });
    vi.mocked(lessonsApi.updateWithReceipt).mockResolvedValue({
      message: "",
      lesson: { ...lesson, paymentReceiptId: "receipt-1" },
      paymentReceipt: { receiptId: "receipt-1", affectedLessonIds: [] },
    });
    await allSettled(formSubmitted, { scope });

    expect(lessonsApi.update).not.toHaveBeenCalled();
    expect(lessonsApi.updateWithReceipt).toHaveBeenCalledOnce();
    expect(lessonsApi.updateWithReceipt).toHaveBeenCalledWith(
      lesson.id,
      expect.objectContaining({ description: "План урока", taxChoice: "withoutTax" }),
      receipt
    );
    const [, data] = vi.mocked(lessonsApi.updateWithReceipt).mock.calls[0];
    expect(data).not.toHaveProperty("isPaid");
    expect(data).not.toHaveProperty("startTime");
    expect(data).not.toHaveProperty("endTime");
    expect(data).not.toHaveProperty("isTaxExempt");
  });

  it("сохраняет правки формы, если урок уже вошёл в другое поступление", async () => {
    const { lesson, scope } = await setUpEditor();
    const paid = { ...lesson, price: 1550, isPaid: true, paymentReceiptId: "another-receipt" };
    await allSettled(fieldChanged, {
      scope,
      params: { field: "description", value: "План урока" },
    });
    vi.mocked(lessonsApi.updateWithReceipt).mockRejectedValue({
      isAxiosError: true,
      response: { status: 409, data: { code: "PAYMENT_RECEIPT_CONFLICT" } },
    });
    vi.mocked(lessonsApi.getById).mockResolvedValue(paid);
    vi.mocked(lessonsApi.update).mockResolvedValue(paid);

    await allSettled(formSubmitted, { scope });
    expect(scope.getState(lessonFormReceiptModel.$pendingReceipt)).toBeNull();
    expect(scope.getState($formData)).toMatchObject({ description: "План урока", price: "1550" });
    expect(scope.getState($editingLesson)?.paymentReceiptId).toBe("another-receipt");
    await allSettled(formSubmitted, { scope });
    expect(lessonsApi.updateWithReceipt).toHaveBeenCalledOnce();
    expect(lessonsApi.update).toHaveBeenCalledWith(
      lesson.id,
      expect.objectContaining({ description: "План урока" })
    );
    expect(vi.mocked(lessonsApi.update).mock.calls[0][1]).not.toHaveProperty("price");
  });

  it("принимает новый черновик после смены ученика в другом сеансе", async () => {
    const { lesson, scope } = await setUpEditor();
    const changed = { ...lesson, studentId: "student-2", updatedAt: "2026-12-03T11:00:00.000Z" };
    await allSettled(paymentReceiptsModel.receiptLessonRefreshed, { scope, params: changed });
    expect(scope.getState(lessonFormReceiptModel.$pendingReceipt)).toBeNull();

    const newPayment = { ...receipt, requestId: "new-draft", studentId: "student-2" };
    await allSettled(paymentWizardSubmitModel.receiptDraftStaged, {
      scope,
      params: { lessonId: lesson.id, paymentReceipt: newPayment },
    });

    expect(scope.getState(lessonFormReceiptModel.$pendingReceipt)).toEqual(newPayment);
  });

  it("rejects a receipt staged after the local payment was changed", async () => {
    const { lesson, scope } = await setUpEditor();
    await allSettled(fieldChanged, { scope, params: { field: "isPaid", value: true } });
    await allSettled(paymentWizardSubmitModel.receiptDraftStaged, {
      scope,
      params: { lessonId: lesson.id, paymentReceipt: receipt },
    });
    expect(scope.getState(lessonFormReceiptModel.$pendingReceipt)).toBeNull();
    expect(scope.getState(lessonFormReceiptModel.$error)).toContain("Добавьте оплату ещё раз");
  });

  it("показывает конфликт расписания без повторного подбора уроков", async () => {
    const { scope } = await setUpEditor();
    vi.mocked(lessonsApi.updateWithReceipt).mockRejectedValue({
      isAxiosError: true,
      response: { status: 409, data: { error: "Урок пересекается с другим уроком" } },
    });

    await allSettled(formSubmitted, { scope });
    expect(lessonsApi.getById).not.toHaveBeenCalled();
    expect(scope.getState(lessonFormReceiptModel.$pendingReceipt)).toEqual(receipt);
    expect(scope.getState(lessonFormReceiptModel.$error)).toBe("Урок пересекается с другим уроком");
  });

  it("отбрасывает распределение при закрытии формы", async () => {
    const { lesson, scope } = await setUpEditor();
    await allSettled(lessonsEditDialogModel.dialogClosed, { scope });
    await allSettled(lessonsEditDialogModel.dialogOpened, { scope, params: lesson });
    await allSettled(formOpened, { scope, params: { lesson, open: true } });
    vi.mocked(lessonsApi.update).mockResolvedValue(lesson);
    await allSettled(formSubmitted, { scope });

    expect(lessonsApi.updateWithReceipt).not.toHaveBeenCalled();
    expect(lessonsApi.update).toHaveBeenCalledOnce();
  });

  it("сохраняет новую цену связанного урока без прямой правки платежа", async () => {
    const lesson = createMockLesson({
      isPaid: true,
      receivedAmount: 1200,
      paymentReceiptId: "receipt-1",
    });
    const scope = fork();
    await allSettled(formOpened, { scope, params: { lesson, open: true } });
    await allSettled(fieldChanged, { scope, params: { field: "price", value: "1400" } });
    vi.mocked(lessonsApi.update).mockResolvedValue(lesson);
    await allSettled(formSubmitted, { scope });
    const payload = vi.mocked(lessonsApi.update).mock.calls[0][1];
    expect(payload).toHaveProperty("price", 1400);
    expect(payload).not.toHaveProperty("isPaid");
    expect(payload).not.toHaveProperty("receivedAmount");
    expect(payload).not.toHaveProperty("paymentDate");
  });
});
