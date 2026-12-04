import { InfoOutlined as InfoOutlinedIcon } from "@mui/icons-material";
import { Box, ClickAwayListener, IconButton, MenuItem, TextField, Tooltip } from "@mui/material";
import { useUnit } from "effector-react";

import { useIsTaxEnabled } from "@entities";
import { STUDENT_TAX_RULE_LABELS, useTooltipTrigger } from "@shared";
import type { Student } from "@shared";

import { studentTaxRuleModel } from "../../../models";
import { StudentTaxRuleDialog } from "../../StudentTaxRuleDialog";

type StudentTaxRuleFieldProps = {
  student: Student;
  isMobile: boolean;
};

export const StudentTaxRuleField = ({ student, isMobile }: StudentTaxRuleFieldProps) => {
  const isTaxEnabled = useIsTaxEnabled();
  const requestChange = useUnit(studentTaxRuleModel.ruleChangeRequested);
  const tooltip = useTooltipTrigger();
  if (!isTaxEnabled) return null;
  const rule = student.taxRule ?? "unset";

  return (
    <>
      <Box display="flex" alignItems="center" gap={1.5}>
        <TextField
          select
          fullWidth
          label="Налоговый режим"
          value={rule}
          size={isMobile ? "small" : "medium"}
          onChange={({ target }) => {
            if (target.value === "withTax" || target.value === "withoutTax") {
              requestChange({ student, newRule: target.value });
            }
          }}
        >
          {rule === "unset" && (
            <MenuItem value="unset" disabled>
              {STUDENT_TAX_RULE_LABELS.unset}
            </MenuItem>
          )}
          <MenuItem value="withTax">{STUDENT_TAX_RULE_LABELS.withTax}</MenuItem>
          <MenuItem value="withoutTax">{STUDENT_TAX_RULE_LABELS.withoutTax}</MenuItem>
        </TextField>
        {rule === "unset" && (
          <ClickAwayListener onClickAway={tooltip.close}>
            <Tooltip
              title="Новые разовые уроки и новые серии по умолчанию создаются с налогом."
              placement="bottom-end"
              open={tooltip.isOpen}
              onOpen={tooltip.open}
              onClose={tooltip.close}
              disableHoverListener
              disableTouchListener
              describeChild
              arrow
            >
              <IconButton
                size="small"
                aria-label="Что означает «Не задано»"
                onBlur={tooltip.close}
                onClick={tooltip.handleClick}
                onPointerEnter={tooltip.handlePointerEnter}
                onPointerLeave={tooltip.handlePointerLeave}
              >
                <InfoOutlinedIcon fontSize="small" />
              </IconButton>
            </Tooltip>
          </ClickAwayListener>
        )}
      </Box>
      <StudentTaxRuleDialog studentId={student.id} />
    </>
  );
};
