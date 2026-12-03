import type { FC } from "react";

import { Alert, Autocomplete, Button, TextField } from "@mui/material";
import { useUnit } from "effector-react";

import { paymentStudentsModel, paymentWizardModel } from "../../../models";

export const PaymentStudentPicker: FC = () => {
  const { students, selected, loading, error, retry, select } = useUnit({
    students: paymentStudentsModel.$students,
    selected: paymentWizardModel.$selectedStudent,
    loading: paymentStudentsModel.$loading,
    error: paymentStudentsModel.$error,
    retry: paymentStudentsModel.retryRequested,
    select: paymentWizardModel.studentChosen,
  });

  return (
    <>
      <Autocomplete
        options={students}
        size="small"
        value={selected}
        loading={loading}
        loadingText="Загрузка учеников…"
        onChange={(_event, student) => select(student?.id ?? null)}
        getOptionLabel={(student) => student.name}
        getOptionKey={(student) => student.id}
        isOptionEqualToValue={(option, student) => option.id === student.id}
        openOnFocus
        noOptionsText="Ученики не найдены"
        openText="Показать учеников"
        closeText="Скрыть список учеников"
        clearText="Очистить выбор"
        renderInput={(params) => (
          <TextField {...params} margin="normal" label="Ученик" placeholder="Поиск по имени" />
        )}
      />
      {error && (
        <Alert severity="error" action={<Button onClick={retry}>Повторить</Button>}>
          {error}
        </Alert>
      )}
    </>
  );
};
