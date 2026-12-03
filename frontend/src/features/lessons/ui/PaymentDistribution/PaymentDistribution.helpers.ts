import { formatCurrency } from "@shared";

import type { PaymentLesson } from "../../models/paymentDistribution.types";
export const formatPaymentMoney = (rubles: number): string =>
  formatCurrency(rubles, { withKopecks: true });

export const formatPaymentLessonTime = (
  { date, time }: PaymentLesson,
  showYear = Number(date.slice(0, 4)) !== new Date().getFullYear()
): string =>
  `${new Date(`${date}T00:00:00`).toLocaleDateString("ru-RU", {
    day: "numeric",
    month: "long",
    year: showYear ? "numeric" : undefined,
  })} · ${time}`;
