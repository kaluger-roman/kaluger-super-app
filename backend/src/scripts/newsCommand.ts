import { NewsInputError } from "../utils";

export const reportNewsError = (error: unknown) => {
  if (error instanceof NewsInputError) console.error(error.message);
  else if (error instanceof SyntaxError) console.error("Не удалось прочитать JSON новости");
  else
    console.error(
      "Не удалось завершить команду. Проверьте параметры, доступ к файлам и БД. Для проверки выпуска используйте news:status"
    );
  process.exitCode = 1;
};
