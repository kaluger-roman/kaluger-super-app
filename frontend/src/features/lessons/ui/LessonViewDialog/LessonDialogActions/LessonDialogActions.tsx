import type { FC, Ref } from "react";

import {
  Edit as EditIcon,
  Cancel as CancelIcon,
  Restore as RestoreIcon,
  Delete as DeleteIcon,
  Schedule as RescheduleIcon,
} from "@mui/icons-material";
import { Button } from "@mui/material";
import { useUnit } from "effector-react";

import type { Lesson } from "@shared";

import * as Styled from "./LessonDialogActions.styled";
import { CallButton } from "../../../../videoCall";
import { hasCallableStudent, lessonCallModel, lessonsModel } from "../../../models";

type LessonDialogActionsProps = {
  lesson: Lesson;
  isMobile: boolean;
  closeButtonRef?: Ref<HTMLButtonElement>;
};

export const LessonDialogActions: FC<LessonDialogActionsProps> = ({
  lesson,
  isMobile,
  closeButtonRef,
}) => {
  const actions = useUnit({
    openCancelConfirmForLesson: lessonsModel.openCancelConfirmForLesson,
    openRestoreConfirmForLesson: lessonsModel.openRestoreConfirmForLesson,
    openDeleteConfirmForLesson: lessonsModel.openDeleteConfirmForLesson,
    editFromViewRequested: lessonsModel.editFromViewRequested,
    viewDialogClosed: lessonsModel.viewDialogClosed,
    rescheduleDialogOpened: lessonsModel.rescheduleDialogOpened,
    lessonCallRequested: lessonCallModel.lessonCallRequested,
  });

  const isCancelled = lesson.status === "CANCELLED";
  const canCall = hasCallableStudent(lesson);

  const primaryActions = (
    <Styled.ActionsGroup key="primary" $isMobile={isMobile}>
      {!isMobile && (
        <Button
          ref={closeButtonRef}
          onClick={actions.viewDialogClosed}
          variant="outlined"
          fullWidth
        >
          Закрыть
        </Button>
      )}
      <Button
        onClick={actions.editFromViewRequested}
        variant="contained"
        startIcon={<EditIcon />}
        fullWidth
      >
        Редактировать
      </Button>
    </Styled.ActionsGroup>
  );

  const managementActions = (
    <Styled.ActionsGroup key="management" $isMobile={isMobile} $management>
      {!isCancelled && (
        <Button
          onClick={() => actions.rescheduleDialogOpened(lesson)}
          variant="outlined"
          color="info"
          size="small"
          startIcon={<RescheduleIcon />}
          fullWidth
        >
          Перенести
        </Button>
      )}
      {isCancelled ? (
        <Button
          onClick={() => actions.openRestoreConfirmForLesson(lesson)}
          variant="outlined"
          color="success"
          size="small"
          startIcon={<RestoreIcon />}
          fullWidth
        >
          Восстановить
        </Button>
      ) : (
        <Button
          onClick={() => actions.openCancelConfirmForLesson(lesson)}
          variant="outlined"
          color="warning"
          size="small"
          startIcon={<CancelIcon />}
          fullWidth
        >
          Отменить
        </Button>
      )}
      <Button
        onClick={() => actions.openDeleteConfirmForLesson(lesson)}
        variant="outlined"
        color="error"
        size="small"
        startIcon={<DeleteIcon />}
        fullWidth
      >
        Удалить
      </Button>
    </Styled.ActionsGroup>
  );

  return (
    <Styled.Root $isMobile={isMobile} $hasCall={canCall}>
      {canCall && (
        <Styled.CallAction $isMobile={isMobile}>
          <CallButton
            label="Позвонить"
            color="success"
            fullWidth
            onClick={() => actions.lessonCallRequested()}
          />
        </Styled.CallAction>
      )}

      {isMobile ? [primaryActions, managementActions] : [managementActions, primaryActions]}
    </Styled.Root>
  );
};
