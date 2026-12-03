import type { ElsewhereReason } from "../../model";

export const ELSEWHERE_TEXT: Record<ElsewhereReason, { title: string; description: string }> = {
  tab: {
    title: "Приложение открыто в другой вкладке или на другом устройстве",
    description: "Звонки и обновления приходят туда.",
  },
  call: {
    title: "В другой вкладке или на другом устройстве идёт звонок",
    description: "Здесь можно продолжить после его завершения.",
  },
};
