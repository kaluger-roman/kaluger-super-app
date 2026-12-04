import type { Student, StudentTaxRuleSnapshot } from "@shared";

export const applyStudentTaxRule = (student: Student, snapshot: StudentTaxRuleSnapshot): Student =>
  student.id === snapshot.studentId && (student.taxRuleRevision ?? -1) < snapshot.taxRuleRevision
    ? { ...student, taxRule: snapshot.taxRule, taxRuleRevision: snapshot.taxRuleRevision }
    : student;

export const keepLatestStudentTaxRule = (student: Student, known?: Student): Student => {
  if (known?.taxRule === undefined || known.taxRuleRevision === undefined) return student;
  return applyStudentTaxRule(student, {
    studentId: known.id,
    taxRule: known.taxRule,
    taxRuleRevision: known.taxRuleRevision,
  });
};

export const keepLatestStudentsTaxRules = (incoming: Student[], known: Student[]): Student[] => {
  const previous = new Map(known.map((student) => [student.id, student]));
  return incoming.map((student) => keepLatestStudentTaxRule(student, previous.get(student.id)));
};
