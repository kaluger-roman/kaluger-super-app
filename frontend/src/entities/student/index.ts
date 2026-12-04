import * as studentBaseModel from "./student.model";
import * as studentsRefreshModel from "./studentsRefresh.model";
import { applyStudentTaxRule } from "./studentTaxRule.helpers";
import * as studentTaxRuleSyncModel from "./studentTaxRuleSync.model";

export const studentModel = {
  ...studentBaseModel,
  ...studentsRefreshModel,
  ...studentTaxRuleSyncModel,
  applyStudentTaxRule,
};
