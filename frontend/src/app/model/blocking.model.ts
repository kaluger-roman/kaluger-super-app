import { combine, createStore, sample } from "effector";
import { createGate } from "effector-react";
import { debounce } from "patronum";

import { callHistoryModel, lessonCallsModel } from "@entities/callRecord";
import { lessonModel } from "@entities/lesson";
import { articleModel, newsModel, newsReadModel } from "@entities/news";
import {
  newsDeviceModel,
  notificationSettingsModel,
  notificationsModel,
} from "@entities/notifications";
import { studentModel } from "@entities/student";
import { studentUserModel } from "@entities/studentUser";
import { taxRatePeriodModel } from "@entities/taxRatePeriod";
import {
  adminAlertsModel,
  adminAuthModel,
  adminDataModel,
  adminSettingsModel,
} from "@features/admin";
import { callNotificationsModel } from "@features/callNotifications";
import { changeEmailModel } from "@features/changeEmail";
import { changePasswordModel } from "@features/changePassword";
import { forgotPasswordModel } from "@features/forgotPassword";
import {
  lessonCancellationModel,
  lessonFormReceiptModel,
  lessonsModel,
  paymentCandidatesModel,
  paymentReceiptsModel,
  paymentRefundsModel,
  refundDraftModel,
  refundDetailsModel,
  receiptLessonNavigationModel,
} from "@features/lessons";
import { sessionCleanupModel } from "@features/logoutConfirmation";
import { resetPasswordModel } from "@features/resetPassword";
import {
  studentEmailVerificationModel,
  studentInviteModel,
  studentLoginModel,
} from "@features/studentAuth";
import { studentTaxRuleModel } from "@features/students";
import { studentScheduleModel } from "@features/studentSchedule";
import { taxRatePeriodsModalModel } from "@features/taxRatePeriods";
import { tutorStudentInvitationModel } from "@features/tutorStudentInvitation";
import { financesModel, profileModel } from "@pages/profile";
import { incomeHistoryModel, incomeHistoryReloadModel, statisticsModel } from "@pages/ReportsPage";

import { BLOCKING_OVERLAY_DELAY_MS } from "./blocking.constants";

// Mounted by the Suspense route fallback, so a lazy-chunk load goes through
// the same single overlay as API requests — a second Backdrop instance would
// stack its dim layer on top of this one.
export const RouteChunkGate = createGate();

export const $isBlocking = combine(
  {
    routeChunkLoading: RouteChunkGate.status,
    loadNews: newsModel.$isNewsLoading,
    loadNewsArticle: articleModel.$isArticleLoading,
    saveNewsRead: newsReadModel.$saving,
    checkNewsRead: newsReadModel.checkUnreadManualFx.pending,
    reloadNotificationSettings: notificationSettingsModel.manualLoadSettingsFx.pending,
    loadCompletedLessons: lessonModel.loadCompletedLessonsFx.pending,
    loadCancelledLessons: lessonModel.loadCancelledLessonsFx.pending,
    loadAllLessons: lessonModel.loadAllLessonsFx.pending,
    loadLesson: lessonModel.loadLessonFx.pending,
    loadUpcomingLessons: lessonModel.loadUpcomingLessonsFx.pending,
    addLesson: lessonModel.addLessonFx.pending,
    updateLesson: lessonModel.updateLessonFx.pending,
    removeLesson: lessonModel.removeLessonFx.pending,
    cancellationInfo: lessonCancellationModel.getCancellationInfoFx.pending,
    loadStudents: studentModel.$isStudentsLoading,
    loadStudent: studentModel.loadStudentFx.pending,
    loadTaxRulePreview: studentTaxRuleModel.loadTaxRulePreviewFx.pending,
    confirmTaxRule: studentTaxRuleModel.confirmTaxRuleFx.pending,
    addStudent: studentModel.addStudentFx.pending,
    updateStudent: studentModel.updateStudentFx.pending,
    removeStudent: studentModel.removeStudentFx.pending,
    loadStatistics: statisticsModel.loadStatisticsFx.pending,
    // The «Показать ещё» page (loadNextPageFx) shows progress on its button only (FR-013c).
    loadIncomeHistory: incomeHistoryModel.loadIncomeHistoryFx.pending,
    openIncomeHistoryLesson: incomeHistoryReloadModel.openLessonFx.pending,
    loadPaymentCandidates: paymentCandidatesModel.loadCandidatesFx.pending,
    refreshReceiptLesson: lessonsModel.refreshPaidLessonFx.pending,
    loadReceipt: paymentReceiptsModel.loadReceiptFx.pending,
    loadRefundSource: paymentRefundsModel.loadRefundSourceFx.pending,
    createRefund: refundDraftModel.createRefundFx.pending,
    voidRefund: refundDetailsModel.voidRefundFx.pending,
    openReceiptLesson: receiptLessonNavigationModel.loadReceiptLessonFx.pending,
    createReceipt: paymentReceiptsModel.createReceiptFx.pending,
    saveLessonWithReceipt: lessonFormReceiptModel.saveLessonWithReceiptFx.pending,
    mergeReceipts: paymentReceiptsModel.mergeReceiptsFx.pending,
    updateReceipt: paymentReceiptsModel.updateReceiptFx.pending,
    splitReceipt: paymentReceiptsModel.splitReceiptFx.pending,
    voidReceipt: paymentReceiptsModel.voidReceiptFx.pending,
    updateProfile: profileModel.updateProfileFx.pending,
    subscribePush: notificationsModel.subscribePushFx.pending,
    unsubscribePush: notificationsModel.unsubscribePushFx.pending,
    updateSettings: notificationsModel.updateSettingsFx.pending,
    checkNewsDevice: newsDeviceModel.checkNewsDeviceManualFx.pending,
    changePassword: changePasswordModel.changePasswordFx.pending,
    changeEmail: changeEmailModel.changeEmailFx.pending,
    verifyEmailChange: changeEmailModel.verifyEmailChangeFx.pending,
    resendEmailChangeCode: changeEmailModel.resendEmailChangeCodeFx.pending,
    forgotPassword: forgotPasswordModel.forgotPasswordFx.pending,
    verifyResetToken: resetPasswordModel.verifyResetTokenFx.pending,
    resetPassword: resetPasswordModel.resetPasswordFx.pending,
    adminLogin: adminAuthModel.loginFx.pending,
    adminOverview: adminDataModel.getOverviewFx.pending,
    adminBackupSettings: adminDataModel.getBackupSettingsFx.pending,
    adminUpdateBackup: adminDataModel.updateBackupSettingsFx.pending,
    adminCreateBackup: adminDataModel.createBackupFx.pending,
    adminLoadAlerts: adminAlertsModel.getAlertsFx.pending,
    adminMarkAlertRead: adminAlertsModel.markAlertReadFx.pending,
    adminMarkAllAlertsRead: adminAlertsModel.markAllAlertsReadFx.pending,
    adminLoadSettings: adminSettingsModel.getAdminSettingsFx.pending,
    adminUpdateSettings: adminSettingsModel.updateAdminSettingsFx.pending,
    adminSendTestEmail: adminSettingsModel.sendTestEmailFx.pending,
    loadTaxRatePeriods: taxRatePeriodModel.loadPeriodsFx.pending,
    saveTaxRatePeriods: taxRatePeriodsModalModel.savePeriodsFx.pending,
    setTaxEnabled: financesModel.setTaxEnabledFx.pending,
    studentLogin: studentLoginModel.studentLoginFx.pending,
    studentLogout: studentUserModel.studentLogoutFx.pending,
    studentGetCurrent: studentUserModel.getCurrentStudentFx.pending,
    studentVerifyEmail: studentEmailVerificationModel.verifyEmailFx.pending,
    studentResendVerification: studentEmailVerificationModel.resendVerificationFx.pending,
    studentValidateInvitation: studentInviteModel.validateInvitationTokenFx.pending,
    studentRegister: studentInviteModel.registerStudentByInviteFx.pending,
    studentLoadLessons: studentScheduleModel.loadLessonsFx.pending,
    tutorInvitationLoadStatus: tutorStudentInvitationModel.loadStatusFx.pending,
    tutorInvitationIssue: tutorStudentInvitationModel.issueInvitationFx.pending,
    tutorInvitationRevoke: tutorStudentInvitationModel.revokeInvitationFx.pending,
    loadCallHistory: callHistoryModel.loadCallHistoryFx.pending,
    loadLessonCalls: lessonCallsModel.loadLessonCallsFx.pending,
    enableCallNotifications: callNotificationsModel.enableFx.pending,
    disableCallNotifications: callNotificationsModel.disableFx.pending,
    logoutCleanup: sessionCleanupModel.cleanupFx.pending,
  },
  (pending) => Boolean(Object.values(pending).some(Boolean))
);

// Overlay shows only when blocking stays continuously on past the threshold —
// requests faster than this must not flash a full-screen spinner. `debounce`
// (not `delay`): its timer resets on every $isBlocking change, so a timer
// scheduled by a finished fast request can never reveal the overlay early
// for the next one.
export const $isBlockingVisible = createStore(false);

const blockingSettled = debounce({
  source: $isBlocking.updates,
  timeout: BLOCKING_OVERLAY_DELAY_MS,
});

sample({
  clock: blockingSettled,
  filter: Boolean,
  target: $isBlockingVisible,
});

sample({
  clock: $isBlocking.updates,
  filter: (isBlocking) => !isBlocking,
  target: $isBlockingVisible,
});
