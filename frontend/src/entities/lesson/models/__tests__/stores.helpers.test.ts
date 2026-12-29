import { describe, it, expect } from "vitest";

import type { Lesson } from "@shared";

import {
  groupLessonsByDay,
  keepLatestLessonsTax,
  mergeScheduleLessons,
  addLessonToSchedule,
  updateLessonInSchedule,
  removeLessonFromSchedule,
} from "../stores.helpers";

const createMockLesson = (overrides: Partial<Lesson> = {}): Lesson => ({
  id: "lesson-1",
  subject: "PHYSICS",
  lessonType: "EGE",
  startTime: "2026-01-15T10:00:00.000Z",
  endTime: "2026-01-15T11:00:00.000Z",
  status: "SCHEDULED",
  isPaid: false,
  studentId: "student-1",
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  ...overrides,
});

describe("keepLatestLessonsTax", () => {
  it("keeps the tax through two older lists without changing the saved payment revision", () => {
    const automatic = { mode: "withoutTax", source: "automatic" } as const;
    const stale = createMockLesson({
      isTaxExempt: false,
      tax: { mode: "withTax", source: "legacy" },
    });
    const saved = createMockLesson({
      isTaxExempt: true,
      tax: automatic,
      taxUpdatedAt: "2026-01-03T00:00:00.000Z",
    });
    const first = keepLatestLessonsTax([stale], [saved]);
    const second = keepLatestLessonsTax(
      [{ ...stale, updatedAt: "2026-01-02T00:00:00.000Z" }],
      first
    );
    expect(second[0]).toMatchObject({
      isTaxExempt: true,
      tax: automatic,
      taxUpdatedAt: "2026-01-03T00:00:00.000Z",
      updatedAt: "2026-01-02T00:00:00.000Z",
    });
    const manual = createMockLesson({
      tax: { mode: "withTax", source: "manual" },
      updatedAt: "2026-01-04T00:00:00.000Z",
    });
    expect(keepLatestLessonsTax([manual], second)).toEqual([manual]);
  });
});

describe("refund revision on a lesson", () => {
  it("does not replace a refund revision of one receipt with an older allocation", () => {
    const part = {
      allocationId: "a",
      receiptId: "r1",
      amount: 200,
      refundedAmount: 0,
      paymentDate: null,
      isTaxExempt: true,
      taxIndependent: true,
      isStandalone: false,
      refundRevision: 2,
    };
    const latest = createMockLesson({
      isPaid: true,
      receivedAmount: 1000,
      refundedAmount: 100,
      paymentReceiptId: null,
      paymentAllocations: [
        part,
        {
          ...part,
          allocationId: "b",
          receiptId: "r2",
          amount: 800,
          refundedAmount: 100,
          refundRevision: 1,
        },
      ],
    });
    const stale = {
      ...latest,
      refundedAmount: 0,
      paymentAllocations: [
        part,
        {
          ...part,
          allocationId: "b",
          receiptId: "r2",
          amount: 800,
          refundedAmount: 0,
          refundRevision: 0,
        },
      ],
    };
    expect(keepLatestLessonsTax([stale], [latest])).toEqual([latest]);
    expect(keepLatestLessonsTax([latest], [stale])).toEqual([latest]);
  });

  it("preserves the latest balance through stale lists at the same lesson timestamp", () => {
    const single = createMockLesson({ isPaid: true, receivedAmount: 1000, refundRevision: 0 });
    const full = {
      ...single,
      paymentReceiptId: "receipt-1",
      refundedAmount: 1000,
      refundRevision: 1,
    };
    const excluded = { ...full, refundedAmount: 0, refundRevision: 2 };
    expect(keepLatestLessonsTax([single], [full])).toEqual([full]);
    expect(keepLatestLessonsTax([excluded], [full])).toEqual([excluded]);
    expect(keepLatestLessonsTax([full], [excluded])).toEqual([excluded]);
    const removed = { ...single, isPaid: false, updatedAt: "2026-01-02T00:00:00.000Z" };
    expect(keepLatestLessonsTax([removed], [excluded])).toEqual([removed]);
  });
});

describe("groupLessonsByDay", () => {
  it("should group lessons by date key", () => {
    const lessons: Lesson[] = [
      createMockLesson({ id: "1", startTime: "2026-01-15T10:00:00.000Z" }),
      createMockLesson({ id: "2", startTime: "2026-01-15T14:00:00.000Z" }),
      createMockLesson({ id: "3", startTime: "2026-01-16T10:00:00.000Z" }),
    ];

    const result = groupLessonsByDay({}, lessons);

    expect(result["2026-01-15"]).toHaveLength(2);
    expect(result["2026-01-16"]).toHaveLength(1);
    expect(result["2026-01-15"][0].id).toBe("1");
    expect(result["2026-01-15"][1].id).toBe("2");
    expect(result["2026-01-16"][0].id).toBe("3");
  });

  it("should merge with existing state", () => {
    const existingState = {
      "2026-01-15": [createMockLesson({ id: "existing" })],
    };
    const lessons: Lesson[] = [
      createMockLesson({ id: "new", startTime: "2026-01-16T10:00:00.000Z" }),
    ];

    const result = groupLessonsByDay(existingState, lessons);

    expect(result["2026-01-15"]).toBeDefined();
    expect(result["2026-01-16"]).toBeDefined();
    expect(result["2026-01-16"][0].id).toBe("new");
  });

  it("should handle empty lessons array", () => {
    const existingState = {
      "2026-01-15": [createMockLesson()],
    };

    const result = groupLessonsByDay(existingState, []);

    expect(result).toEqual(existingState);
  });
});

describe("addLessonToSchedule", () => {
  it("should add lesson to existing day", () => {
    const state = {
      "2026-01-15": [createMockLesson({ id: "1" })],
    };
    const newLesson = createMockLesson({ id: "2", startTime: "2026-01-15T14:00:00.000Z" });

    const result = addLessonToSchedule(state, newLesson);

    expect(result["2026-01-15"]).toHaveLength(2);
    expect(result["2026-01-15"][1].id).toBe("2");
  });

  it("should add lesson to new day", () => {
    const state = {
      "2026-01-15": [createMockLesson({ id: "1" })],
    };
    const newLesson = createMockLesson({ id: "2", startTime: "2026-01-16T10:00:00.000Z" });

    const result = addLessonToSchedule(state, newLesson);

    expect(result["2026-01-15"]).toHaveLength(1);
    expect(result["2026-01-16"]).toHaveLength(1);
    expect(result["2026-01-16"][0].id).toBe("2");
  });

  it("should add lesson when state is empty", () => {
    const newLesson = createMockLesson({ startTime: "2026-01-15T10:00:00.000Z" });

    const result = addLessonToSchedule({}, newLesson);

    expect(result["2026-01-15"]).toHaveLength(1);
    expect(result["2026-01-15"][0]).toEqual(newLesson);
  });
});

describe("updateLessonInSchedule", () => {
  it("keeps the saved schedule and student tax rule when a stale event arrives", () => {
    const known = createMockLesson({
      updatedAt: "2026-01-03T00:00:00.000Z",
      inheritedTaxMode: "withoutTax",
      inheritedTaxRuleRevision: 2,
    });
    const stale = createMockLesson({
      startTime: "2026-01-11T13:00:00.000Z",
      inheritedTaxMode: "withTax",
      inheritedTaxRuleRevision: 1,
    });
    const state = { "2026-01-15": [known] };
    expect(updateLessonInSchedule(state, stale)).toEqual(state);
    expect(
      updateLessonInSchedule(state, {
        ...known,
        inheritedTaxMode: "withTax",
        inheritedTaxRuleRevision: 1,
      })
    ).toEqual(state);
  });

  it("should update lesson on the same day", () => {
    const state = {
      "2026-01-15": [
        createMockLesson({ id: "1", price: 1000 }),
        createMockLesson({ id: "2", price: 2000 }),
      ],
    };
    const updatedLesson = createMockLesson({
      id: "1",
      startTime: "2026-01-15T10:00:00.000Z",
      price: 1500,
    });

    const result = updateLessonInSchedule(state, updatedLesson);

    expect(result["2026-01-15"]).toHaveLength(2);
    expect(result["2026-01-15"].find((l) => l.id === "1")?.price).toBe(1500);
    expect(result["2026-01-15"].find((l) => l.id === "2")?.price).toBe(2000);
  });

  it("should move lesson to new day when rescheduled", () => {
    const state = {
      "2026-01-15": [
        createMockLesson({ id: "1", startTime: "2026-01-15T10:00:00.000Z" }),
        createMockLesson({ id: "2", startTime: "2026-01-15T14:00:00.000Z" }),
      ],
      "2026-01-16": [createMockLesson({ id: "3", startTime: "2026-01-16T10:00:00.000Z" })],
    };
    const updatedLesson = createMockLesson({
      id: "1",
      startTime: "2026-01-16T12:00:00.000Z",
      endTime: "2026-01-16T13:00:00.000Z",
      status: "RESCHEDULED",
    });

    const result = updateLessonInSchedule(state, updatedLesson);

    expect(result["2026-01-15"]).toHaveLength(1);
    expect(result["2026-01-15"][0].id).toBe("2");
    expect(result["2026-01-16"]).toHaveLength(2);
    expect(result["2026-01-16"].find((l) => l.id === "1")?.status).toBe("RESCHEDULED");
    expect(result["2026-01-16"].find((l) => l.id === "3")).toBeDefined();
  });

  it("should remove old day key when last lesson is moved away", () => {
    const state = {
      "2026-01-15": [createMockLesson({ id: "1", startTime: "2026-01-15T10:00:00.000Z" })],
    };
    const updatedLesson = createMockLesson({
      id: "1",
      startTime: "2026-01-16T10:00:00.000Z",
      endTime: "2026-01-16T11:00:00.000Z",
      status: "RESCHEDULED",
    });

    const result = updateLessonInSchedule(state, updatedLesson);

    expect(result["2026-01-15"]).toBeUndefined();
    expect(result["2026-01-16"]).toHaveLength(1);
    expect(result["2026-01-16"][0].id).toBe("1");
  });

  it("should add lesson to new day when not present in state", () => {
    const state = {
      "2026-01-16": [createMockLesson({ id: "2" })],
    };
    const updatedLesson = createMockLesson({
      id: "1",
      startTime: "2026-01-15T10:00:00.000Z",
    });

    const result = updateLessonInSchedule(state, updatedLesson);

    expect(result["2026-01-15"]).toHaveLength(1);
    expect(result["2026-01-15"][0].id).toBe("1");
    expect(result["2026-01-16"]).toHaveLength(1);
  });
});

it("keeps all lessons in the new day when an older schedule response arrives", () => {
  const stale = createMockLesson();
  const moved = createMockLesson({
    startTime: "2026-01-17T10:00:00.000Z",
    updatedAt: "2026-01-03T00:00:00.000Z",
  });
  const neighbour = createMockLesson({ ...moved, id: "another-lesson" });
  const state = { "2026-01-17": [moved, neighbour] };

  expect(mergeScheduleLessons(state, [stale])).toEqual(state);
  expect(mergeScheduleLessons(state, [stale, neighbour])).toEqual(state);
});

describe("removeLessonFromSchedule", () => {
  it("should remove lesson from schedule", () => {
    const state = {
      "2026-01-15": [
        createMockLesson({ id: "1" }),
        createMockLesson({ id: "2", startTime: "2026-01-15T14:00:00.000Z" }),
      ],
      "2026-01-16": [createMockLesson({ id: "3", startTime: "2026-01-16T10:00:00.000Z" })],
    };

    const result = removeLessonFromSchedule(state, "1");

    expect(result["2026-01-15"]).toHaveLength(1);
    expect(result["2026-01-15"][0].id).toBe("2");
    expect(result["2026-01-16"]).toHaveLength(1);
  });

  it("should remove day key when no lessons left", () => {
    const state = {
      "2026-01-15": [createMockLesson({ id: "1" })],
      "2026-01-16": [createMockLesson({ id: "2", startTime: "2026-01-16T10:00:00.000Z" })],
    };

    const result = removeLessonFromSchedule(state, "1");

    expect(result["2026-01-15"]).toBeUndefined();
    expect(result["2026-01-16"]).toHaveLength(1);
  });

  it("should handle lesson not found", () => {
    const state = {
      "2026-01-15": [createMockLesson({ id: "1" })],
    };

    const result = removeLessonFromSchedule(state, "non-existent");

    expect(result["2026-01-15"]).toHaveLength(1);
    expect(result["2026-01-15"][0].id).toBe("1");
  });

  it("should handle empty state", () => {
    const result = removeLessonFromSchedule({}, "1");

    expect(result).toEqual({});
  });
});
