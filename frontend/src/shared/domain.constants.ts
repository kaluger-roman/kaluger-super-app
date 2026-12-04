import type { ContactMethod, Subject, LessonType, StudentTaxRule, LessonTaxSource } from "./types";

export const CONTACT_METHOD_LABELS: Record<ContactMethod, string> = {
  WHATSAPP: "WhatsApp",
  TELEGRAM: "Telegram",
  MAX: "MAX",
};

export const SUBJECT_LABELS: Record<Subject, string> = {
  MATHEMATICS: "Математика",
  PHYSICS: "Физика",
};

export const LESSON_TYPE_LABELS: Record<LessonType, string> = {
  EGE: "ЕГЭ",
  OGE: "ОГЭ",
  OLYMPICS: "Олимпиады",
  SCHOOL: "Школа",
};

export const EMAIL_VERIFICATION_CODE_LENGTH = 6;

export const STUDENT_TAX_RULE_LABELS: Record<StudentTaxRule, string> = {
  withTax: "С налогом",
  withoutTax: "Без налога",
  unset: "Не задано",
};

export const LESSON_TAX_SOURCE_LABELS: Record<LessonTaxSource, string> = {
  automatic: "По настройке ученика",
  manual: "Режим урока выбран вручную",
  legacy: "Происхождение неизвестно",
};
