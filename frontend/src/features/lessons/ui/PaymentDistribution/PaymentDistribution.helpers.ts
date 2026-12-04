import { formatCurrency } from "@shared";

export { formatPaymentLessonTime } from "@shared";
export const formatPaymentMoney = (rubles: number): string =>
  formatCurrency(rubles, { withKopecks: true });
