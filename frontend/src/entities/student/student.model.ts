import { createStore, createEvent, createEffect, sample, combine } from "effector";

import type { Student, CreateStudentDto, UpdateStudentDto, ArchiveReason } from "@shared";
import { studentsApi } from "@shared";

import { keepLatestStudentTaxRule, keepLatestStudentsTaxRules } from "./studentTaxRule.helpers";

// Events
export const loadStudents = createEvent();
export const loadStudent = createEvent<string>();
export const addStudent = createEvent<CreateStudentDto>();
export const updateStudent = createEvent<{
  id: string;
  data: UpdateStudentDto;
}>();
export const removeStudent = createEvent<string>();
export const archiveStudent = createEvent<{
  id: string;
  archiveReason?: ArchiveReason;
  archiveComment?: string;
}>();
export const unarchiveStudent = createEvent<string>();

// События для управления попапами
export const closeStudentDialog = createEvent();

export const loadActiveStudentsFx = createEffect(async () => {
  return await studentsApi.getAll(false);
});

export const loadArchivedStudentsFx = createEffect(async () => {
  return await studentsApi.getAll(true);
});

export const loadStudentFx = createEffect(async (id: string) => {
  return await studentsApi.getById(id);
});

export const addStudentFx = createEffect(async (studentData: CreateStudentDto) => {
  return await studentsApi.create(studentData);
});

export const updateStudentFx = createEffect(
  async ({ id, data }: { id: string; data: UpdateStudentDto }) => {
    return await studentsApi.update(id, data);
  }
);

export const removeStudentFx = createEffect(async (id: string) => {
  await studentsApi.delete(id);
  return id;
});

export const archiveStudentFx = createEffect(
  async (data: { id: string; archiveReason?: ArchiveReason; archiveComment?: string }) => {
    return await studentsApi.archive(data.id, {
      archiveReason: data.archiveReason,
      archiveComment: data.archiveComment,
    });
  }
);

export const unarchiveStudentFx = createEffect(async (id: string) => {
  return await studentsApi.unarchive(id);
});

// Stores
export const $students = createStore<Student[]>([]);
export const $archivedStudents = createStore<Student[]>([]);

export const $currentStudent = createStore<Student | null>(null);

// Gates every extra commission-driven refetch: a tutor who never sets a
// commission must not pay a single request for the feature.
export const $hasCommissionStudents = combine(
  $students,
  $archivedStudents,
  (students, archivedStudents) =>
    [...students, ...archivedStudents].some((student) => (student.commissionAmount ?? 0) > 0)
);

export const $isLoadStudent = loadStudentFx.pending;
export const $isAddStudent = addStudentFx.pending;
export const $isUpdateStudent = updateStudentFx.pending;
export const $isRemoveStudent = removeStudentFx.pending;
export const $isArchiveStudent = archiveStudentFx.pending;
export const $isUnarchiveStudent = unarchiveStudentFx.pending;

export const $isStudentsLoading = combine(
  archiveStudentFx.pending,
  unarchiveStudentFx.pending,
  loadActiveStudentsFx.pending,
  loadArchivedStudentsFx.pending,
  (isArchiving, isUnarchiving, isLoadingActive, isLoadingArchived) =>
    isArchiving || isUnarchiving || isLoadingActive || isLoadingArchived
);

sample({
  clock: loadStudents,
  target: [loadArchivedStudentsFx, loadActiveStudentsFx],
});

sample({
  clock: loadStudent,
  target: loadStudentFx,
});

sample({
  clock: addStudent,
  target: addStudentFx,
});

sample({
  clock: updateStudent,
  target: updateStudentFx,
});

sample({
  clock: removeStudent,
  target: removeStudentFx,
});

sample({
  clock: archiveStudent,
  target: archiveStudentFx,
});

sample({
  clock: unarchiveStudent,
  target: unarchiveStudentFx,
});

// Update stores
sample({
  clock: loadActiveStudentsFx.doneData,
  source: $students,
  fn: (known, incoming) => keepLatestStudentsTaxRules(incoming, known),
  target: $students,
});

sample({
  clock: loadArchivedStudentsFx.doneData,
  source: $archivedStudents,
  fn: (known, incoming) => keepLatestStudentsTaxRules(incoming, known),
  target: $archivedStudents,
});

sample({
  clock: addStudentFx.doneData,
  source: $students,
  fn: (students, newStudent) => [...students, newStudent],
  target: $students,
});

sample({
  clock: updateStudentFx.doneData,
  source: $students,
  fn: (students, updatedStudent) =>
    students.map((student) =>
      student.id === updatedStudent.id ? keepLatestStudentTaxRule(updatedStudent, student) : student
    ),
  target: $students,
});

// An archived student stays editable, so the archive list has to pick the
// update up too — otherwise its card keeps the stale commission.
sample({
  clock: updateStudentFx.doneData,
  source: $archivedStudents,
  fn: (students, updatedStudent) =>
    students.map((student) =>
      student.id === updatedStudent.id ? keepLatestStudentTaxRule(updatedStudent, student) : student
    ),
  target: $archivedStudents,
});

sample({
  clock: removeStudentFx.doneData,
  source: $students,
  fn: (students, removedId) => students.filter((student) => student.id !== removedId),
  target: $students,
});

sample({
  clock: loadStudentFx.doneData,
  source: $currentStudent,
  fn: (current, incoming) => keepLatestStudentTaxRule(incoming, current ?? undefined),
  target: $currentStudent,
});

sample({
  clock: updateStudentFx.doneData,
  source: $currentStudent,
  fn: (current, updated) =>
    current?.id === updated.id ? keepLatestStudentTaxRule(updated, current) : current,
  target: $currentStudent,
});

sample({
  clock: removeStudentFx.doneData,
  fn: () => null,
  target: $currentStudent,
});

sample({
  clock: archiveStudentFx.doneData,
  source: $students,
  fn: (students, archivedStudent) =>
    students.filter((student) => student.id !== archivedStudent.id),
  target: $students,
});

sample({
  clock: archiveStudentFx.doneData,
  source: $archivedStudents,
  fn: (archivedStudents, archivedStudent) => [...archivedStudents, archivedStudent],
  target: $archivedStudents,
});

sample({
  clock: unarchiveStudentFx.doneData,
  source: $students,
  fn: (students, unarchivedStudent) => [...students, unarchivedStudent],
  target: $students,
});

sample({
  clock: unarchiveStudentFx.doneData,
  source: $archivedStudents,
  fn: (archivedStudents, unarchivedStudent) =>
    archivedStudents.filter((student) => student.id !== unarchivedStudent.id),
  target: $archivedStudents,
});
