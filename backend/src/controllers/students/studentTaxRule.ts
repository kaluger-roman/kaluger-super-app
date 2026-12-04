import type { Response } from "express";
import type { AuthRequest } from "../../middleware/auth";
import { applyStudentTaxRule, loadStudentTaxRulePreview } from "../../services/studentTaxRule";
import { StudentTaxRuleError } from "../../utils";
import { parseConfirmTaxRuleRequest } from "./studentTaxRule.validators";

const sendTaxRuleError = (res: Response, error: unknown) => {
  if (error instanceof StudentTaxRuleError) {
    return res.status(error.statusCode).json({
      error: error.message,
      ...(error.statusCode === 409 && { code: "STUDENT_TAX_RULE_CONFLICT" }),
    });
  }
  console.error("Student tax rule error:", error);
  return res.status(500).json({ error: "Внутренняя ошибка сервера" });
};

export const getStudentTaxRulePreview = async (req: AuthRequest, res: Response) => {
  try {
    return res.json(await loadStudentTaxRulePreview(req.user!.userId, req.params.id));
  } catch (error) {
    return sendTaxRuleError(res, error);
  }
};

export const confirmStudentTaxRule = async (req: AuthRequest, res: Response) => {
  try {
    const command = parseConfirmTaxRuleRequest(req.body);
    return res.json(await applyStudentTaxRule(req.user!.userId, req.params.id, command));
  } catch (error) {
    return sendTaxRuleError(res, error);
  }
};
