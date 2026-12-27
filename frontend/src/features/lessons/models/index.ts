import "./commissionReload.model";
import "./lessonsReload.model";
import "./lessonsNotifications.model";
import "./lessonsPageLoader.model";
import "./lessonsPaginationClamp.model";

import * as lessonActionsModel from "./lessonActions.model";
import * as lessonCancellationModel from "./lessonCancellation.model";
import * as lessonFormActionsModel from "./lessonForm.model";
import * as lessonFormDraftModel from "./lessonFormDraft.model";
import * as lessonsMainModel from "./lessons.model";
import * as lessonsConfirmDialogModel from "./lessonsConfirmDialog.model";
import * as lessonsDeleteDialogModel from "./lessonsDeleteDialog.model";
import * as lessonsEditDialogModel from "./lessonsEditDialog.model";
import * as lessonsFiltersModel from "./lessonsFilters.model";
import * as lessonsTabsConstants from "./lessonsTabs.constants";
import * as lessonTabsModel from "./lessonsTabs.model";
import * as lessonsViewDialogModel from "./lessonsViewDialog.model";
import * as lessonsViewModeModel from "./lessonsViewMode.model";
import * as paymentWizardFlowModel from "./paymentWizard.model";
import * as paymentWizardStateModel from "./paymentWizardState.model";

export const lessonsModel = {
  ...lessonTabsModel,
  ...lessonsTabsConstants,
  ...lessonsEditDialogModel,
  ...lessonsViewDialogModel,
  ...lessonsDeleteDialogModel,
  ...lessonsConfirmDialogModel,
  ...lessonsMainModel,
  ...lessonActionsModel,
  ...lessonsFiltersModel,
  ...lessonsViewModeModel,
};

export const lessonFormModel = { ...lessonFormDraftModel, ...lessonFormActionsModel };
export { isStudentChangeRestrictedByPayment } from "./lessonForm.helpers";
export * as lessonCallModel from "./lessonCall.model";
export { lessonCancellationModel };
export { hasCallableStudent } from "./lessonCall.helpers";
export {
  parseReceivedAmount,
  toReceivedAmountInput,
  validateReceivedAmount,
} from "./receivedAmount.helpers";
export { PaymentDialogsGate } from "./paymentDialogsLifecycle.model";
export * as paymentReceiptsModel from "./paymentReceipts.model";
export * as paymentStudentsModel from "./paymentStudents.model";
export * as paymentCandidatesModel from "./paymentCandidates.model";
export const paymentWizardModel = { ...paymentWizardStateModel, ...paymentWizardFlowModel };
export * as paymentWizardSubmitModel from "./paymentWizardSubmit.model";
export * as lessonFormReceiptModel from "./lessonFormReceipt.model";
export * as paymentReceiptEditorModel from "./paymentReceiptEditor.model";
export * as paymentReceiptEditorSubmitModel from "./paymentReceiptEditorSubmit.model";
export * as receiptLessonNavigationModel from "./receiptLessonNavigation.model";
export * as paymentRefundsModel from "./paymentRefunds.model";
export * as refundDraftModel from "./refundDraft.model";
export * as refundDetailsModel from "./refundDetails.model";
export {
  lessonBalance,
  getRefundBalance,
  historyPayment,
  refundDay,
  lessonTitle,
} from "./paymentRefunds.helpers";
export type { RefundPart, RefundShare, RefundShareChange } from "./paymentRefunds.types";
