import type { FC } from "react";

import type { Lesson } from "@shared";

import { applyPaymentChange, getPaymentDialogPrice } from "./LessonStatusSection.helpers";
import * as Styled from "./LessonStatusSection.styled";
import { canStageLessonReceipt, getEditorPaymentTerms, hasLinkedPayment } from "../../../../models";
import { HomeworkSentStatus } from "../../../HomeworkSentStatus";
import { PaymentStatus } from "../../../PaymentStatus";
import type { LessonFormData } from "../../LessonForm.types";

type LessonStatusSectionProps = {
  lesson?: Lesson;
  formData: LessonFormData;
  setFormData: (updater: (prev: LessonFormData) => LessonFormData) => void;
  newPaymentTaxExempt?: boolean;
};

export const LessonStatusSection: FC<LessonStatusSectionProps> = ({
  lesson,
  formData,
  setFormData,
  newPaymentTaxExempt,
}) => {
  const canRecord = Boolean(lesson && !lesson.isPaid && canStageLessonReceipt(lesson, formData));
  return (
    <Styled.CheckboxContainer>
      {lesson && !hasLinkedPayment(lesson) && (
        <PaymentStatus
          lesson={{
            ...lesson,
            price: getPaymentDialogPrice(formData.price, lesson.price),
            isPaid: formData.isPaid,
            paymentDate: formData.paymentDate,
            isTaxExempt: newPaymentTaxExempt ?? lesson.isTaxExempt,
          }}
          receiptAvailable={canRecord}
          editorTerms={getEditorPaymentTerms(
            lesson,
            getPaymentDialogPrice(formData.price, lesson.price),
            formData.taxChoice
          )}
          groupAvailable={canRecord && !formData.withoutStudent}
          onPaymentChange={(_lessonId, isPaid, paymentDate, receivedAmount) =>
            setFormData((prev) => applyPaymentChange(prev, isPaid, paymentDate, receivedAmount))
          }
        />
      )}
      {lesson && (
        <HomeworkSentStatus
          lesson={{
            ...lesson,
            isHomeworkSentByTeacher: formData.isHomeworkSentByTeacher,
          }}
          onHomeworkSentChange={(_lessonId: string, isSent: boolean) =>
            setFormData((prev) => ({
              ...prev,
              isHomeworkSentByTeacher: isSent,
            }))
          }
        />
      )}
    </Styled.CheckboxContainer>
  );
};
