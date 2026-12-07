import type { FC } from "react";

import {
  Close as CloseIcon,
  Edit as EditIcon,
  Delete as DeleteIcon,
  Archive as ArchiveIcon,
  Unarchive as UnarchiveIcon,
} from "@mui/icons-material";
import { Box, Button, Divider, useMediaQuery, useTheme } from "@mui/material";
import { useUnit } from "effector-react";

import type { Student } from "@shared";
import { CompactDialogActions, StudentDeleteDialog, useDialogCloseFocus } from "@shared";

import { StudentContacts } from "./StudentContacts";
import { StudentInfo } from "./StudentInfo";
import { StudentMeta } from "./StudentMeta";
import { StudentNotes } from "./StudentNotes";
import { StudentTaxRuleField } from "./StudentTaxRuleField";
import * as studentViewDialogModel from "./StudentViewDialog.model";
import * as Styled from "./StudentViewDialog.styled";
import { InvitationManager } from "../../../tutorStudentInvitation";
import { CallButton } from "../../../videoCall";
import { studentsModel, studentsArchiveModel } from "../../models";

type StudentViewDialogProps = {
  open: boolean;
  student?: Student;
};

export const StudentViewDialog: FC<StudentViewDialogProps> = ({ open, student }) => {
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down("sm"));
  const deleteDialogOpen = useUnit(studentViewDialogModel.$deleteDialogOpen);
  const closeButtonRef = useDialogCloseFocus(open);

  const actions = useUnit({
    viewDialogClosed: studentsModel.viewDialogClosed,
    editFromViewRequested: studentsModel.editFromViewRequested,
    deleteFromViewConfirmed: studentsModel.deleteFromViewConfirmed,
    archiveRequested: studentsArchiveModel.archiveRequested,
    unarchiveRequested: studentsArchiveModel.unarchiveRequested,
    callRequested: studentViewDialogModel.callRequested,
  });

  if (!student) return null;

  const handleDelete = () => {
    studentViewDialogModel.deleteDialogOpened();
  };

  const handleDeleteConfirm = () => {
    actions.deleteFromViewConfirmed();
    studentViewDialogModel.deleteDialogClosed();
  };

  const hasContacts = student.contactMethod || student.phone || student.parentPhone;

  const hasCall = Boolean(student.studentUser);
  const primaryActions = (
    <Styled.ActionsGroup key="primary" $area="primary">
      {!isMobile && (
        <Button ref={closeButtonRef} onClick={actions.viewDialogClosed} variant="outlined">
          Закрыть
        </Button>
      )}
      <Button onClick={actions.editFromViewRequested} variant="contained" startIcon={<EditIcon />}>
        Редактировать
      </Button>
    </Styled.ActionsGroup>
  );
  const toggleArchive = student.archived ? actions.unarchiveRequested : actions.archiveRequested;
  const managementActions = (
    <Styled.ActionsGroup key="management" $area="management">
      <Button
        onClick={() => toggleArchive(student)}
        variant="outlined"
        color={student.archived ? "primary" : "warning"}
        size="small"
        startIcon={student.archived ? <UnarchiveIcon /> : <ArchiveIcon />}
      >
        {student.archived ? "Из архива" : "В архив"}
      </Button>
      <Button
        onClick={handleDelete}
        variant="outlined"
        color="error"
        size="small"
        startIcon={<DeleteIcon />}
      >
        Удалить
      </Button>
    </Styled.ActionsGroup>
  );

  return (
    <>
      <Styled.StyledDialog
        open={open}
        onClose={actions.viewDialogClosed}
        maxWidth="sm"
        fullWidth
        fullScreen={isMobile}
        $isMobile={isMobile}
      >
        <Styled.Title>Ученик</Styled.Title>
        {isMobile && (
          <CompactDialogActions.CloseButton
            ref={closeButtonRef}
            aria-label="Закрыть"
            onClick={actions.viewDialogClosed}
          >
            <CloseIcon fontSize="small" />
          </CompactDialogActions.CloseButton>
        )}

        <Styled.Content dividers>
          <Box display="flex" flexDirection="column" gap={3}>
            <StudentInfo student={student} />
            {open && <StudentTaxRuleField student={student} isMobile={isMobile} />}

            {hasContacts && <Divider />}
            {hasContacts && <StudentContacts student={student} />}

            {student.notes && <Divider />}
            {student.notes && <StudentNotes notes={student.notes} />}

            <Divider />
            <InvitationManager studentId={student.id} studentArchived={student.archived} />

            <Divider />
            <StudentMeta
              createdAt={student.createdAt}
              updatedAt={student.updatedAt}
              archived={student.archived}
              archivedAt={student.archivedAt}
              archiveReason={student.archiveReason}
              archiveComment={student.archiveComment}
            />
          </Box>
        </Styled.Content>

        <Styled.ActionsContainer $hasCall={hasCall} disableSpacing>
          {hasCall && (
            <Styled.ActionsGroup $area="call">
              <CallButton onClick={() => actions.callRequested(student)} />
            </Styled.ActionsGroup>
          )}
          {isMobile ? [primaryActions, managementActions] : [managementActions, primaryActions]}
        </Styled.ActionsContainer>
      </Styled.StyledDialog>

      <StudentDeleteDialog
        open={deleteDialogOpen}
        onClose={studentViewDialogModel.deleteDialogClosed}
        onConfirm={handleDeleteConfirm}
        student={student}
      />
    </>
  );
};
