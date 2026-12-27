import type { Response } from "express";
import type { AuthRequest } from "../../middleware/auth";
import { collectLessonStatistics } from "../../services";
import { paymentTimezone } from "../../services/paymentReceipts";
import { truncateToMinute } from "../../utils/time";
import { buildStatisticsWhere, getDateRange, getLastMonthRange } from "./utils";
import { validateStatisticsPeriod } from "./getIncomeHistory.validators";

export const getStatistics = async (req: AuthRequest, res: Response) => {
  try {
    const error = validateStatisticsPeriod(req.query);
    if (error) {
      res.status(400).json({ error });
      return;
    }
    const userId = req.user!.userId;
    const { startDate, endDate } = req.query;
    const timezone = paymentTimezone(req.headers["x-timezone"]);

    const statistics = await collectLessonStatistics({
      userId,
      where: buildStatisticsWhere(userId, startDate as string, endDate as string, timezone),
      paymentDateRange: getDateRange(startDate as string, endDate as string, timezone),
      lastMonthRange: getLastMonthRange(timezone),
      now: truncateToMinute(new Date()),
    });

    res.json(statistics);
  } catch (error) {
    console.error("Get statistics error:", error);
    res.status(500).json({ error: "Внутренняя ошибка сервера" });
  }
};
