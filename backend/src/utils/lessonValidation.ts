import type { ContactMethod, LessonTaxMode } from "../types";

export const CONTACT_METHODS: ContactMethod[] = ["WHATSAPP", "TELEGRAM", "MAX"];

export const TAX_EXEMPT_INVALID_ERROR = "Некорректное значение признака «Не облагается налогом»";

export const TAX_INHERITANCE_REQUIRES_STUDENT = "Для выбора режима по настройке укажите ученика";

export const isLessonTaxMode = (value: unknown): value is LessonTaxMode =>
  value === "withTax" || value === "withoutTax";

export const getLessonTaxInputError = (isTaxExempt: unknown, taxChoice: unknown): string | null => {
  if (isTaxExempt !== undefined && typeof isTaxExempt !== "boolean") {
    return TAX_EXEMPT_INVALID_ERROR;
  }
  if (taxChoice === undefined) return null;
  if (isTaxExempt !== undefined) return "Укажите только одно поле налогового режима";
  if (taxChoice !== "inherited" && !isLessonTaxMode(taxChoice))
    return "Некорректный налоговый режим";
  return null;
};

export const MAX_RECEIVED_AMOUNT = 99_999_999.99;

export const RECEIVED_AMOUNT_INVALID_ERROR =
  "Полученная сумма должна быть неотрицательным числом не больше 99 999 999,99 ₽ с точностью до копеек";

export const RECEIVED_AMOUNT_UNPAID_ERROR =
  "Полученную сумму можно указать только у оплаченного урока";
