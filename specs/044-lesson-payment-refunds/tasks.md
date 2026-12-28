# Задачи по возвратам оплаты уроков

Основание — [спецификация](spec.md), [план](plan.md), [исследование](research.md), [модель](data-model.md), [контракт](contracts/openapi.yaml), [сценарии проверки](quickstart.md).

Пути указаны от корня проекта. Владелец A отвечает за операции и Prisma, B за отчёты API, C за интерфейс. Метка `[P]` допускает параллельную работу с независимыми файлами внутри готового этапа. Отмечать выполнение только после проверки результата.

## Этап 1. Подготовка

- [X] T001 Проверить ветку, состояние рабочей копии, `AGENTS.md`, `backend/AGENTS.md`, `frontend/AGENTS.md` и относящиеся правила в `docs/conventions/`. Зафиксировать исходные 19 маркеров макета в `frontend/src/` и сохранить существующие изменения.
- [X] T002 Проверить локальные зависимости, Docker и порты текущего checkout через `scripts/dev-stack.sh`, согласовать распределение файлов и DTO по `specs/044-lesson-payment-refunds/contracts/openapi.yaml`.

## Этап 2. Основа

- [X] T003 [P] A — добавить таблицы, ключи, каскады, индексы, проверки положительных сумм, `refundRevision` и `isStandalone` в `backend/prisma/schema.prisma` и новую миграцию в `backend/prisma/migrations/`. Сгенерировать местный клиент, проверить применение без потери старых оплат.
- [X] T004 [P] B — типизировать движения, активные возвраты в поступлении и показатели отчётов в `backend/src/types/incomeHistory.ts` и `backend/src/services/statistics/statistics.types.ts`. Оставить типы платежей для выбора при объединении.
- [X] T005 [P] C — описать команды, ответы, признаки урока и типы отчётов в `frontend/src/shared/types/paymentReceipt.ts`, `frontend/src/shared/types/lesson.ts`, `frontend/src/shared/types/incomeHistory.ts` и `frontend/src/shared/types/statistics.ts`. Вывести их через `frontend/src/shared/types/index.ts`.
- [X] T006 A — после T003 и T004 добавить команды в `backend/src/types/paymentReceipts.ts`, общие экспорты в `backend/src/types/index.ts`, включить счётчик возвратов в `backend/src/services/paymentReceipts/paymentReceiptsRevision.ts` и согласовать с B выборку версии.

## Этап 3. US1 — Оформить возврат (P1)

**Цель.** FR-001, FR-002, FR-003, FR-004, FR-005, FR-012, FR-013, FR-014, FR-015. Одна форма из урока и истории с распределением одной суммы.

**Независимая проверка.** SC-001, SC-004, SC-006, SC-007. Вернуть 300 ₽ из 1 000 ₽, повторить запрос, проверить остаток 700 ₽. Испытать два распределения 500 ₽ по долям 1 200 + 800 ₽, в том числе с удалённым уроком.

- [X] T007 [P] [US1] A — проверить POST возврата в `backend/src/controllers/paymentReceipts/__tests__/paymentRefunds.test.ts` на реальной БД. Покрыть одиночную и общую оплату, пробный и удалённый урок, удалённого ученика, старую оплату без даты, полное распределение, 0,01 ₽, недопустимые даты, дробные копейки, повторы долей и чужие идентификаторы.
- [X] T008 [P] [US1] A — проверить гонку двух команд, повтор после сбоя, разные подтверждения одной суммы, подмену содержимого с тем же ключом и старую форму после переноса в `backend/src/controllers/paymentReceipts/__tests__/paymentRefundConflicts.test.ts`. Проверить атомарность, недоступность для другого репетитора и ученика.
- [X] T009 [P] [US1] B — проверить чтение деталей и истории после первого возврата, принадлежность, суммы всех действующих возвратов вне периода и отсутствие двойного счёта в `backend/src/controllers/statistics/__tests__/refundReceiptDetails.test.ts`.
- [X] T010 [P] [US1] C — покрыть исходные суммы по точкам входа, перераспределение, неверный ввод, отмену, ожидание, повтор с тем же ключом и обновление после конфликта в `frontend/src/features/lessons/models/__tests__/paymentRefunds.model.test.ts` с fork и изолированными обработчиками.
- [X] T011 [P] [US1] C — проверить доступность кнопки, клавиатуру, подсказку без открытия урока, недоплату, переплату, нулевой остаток, отсутствующую дату и подтверждение в `frontend/src/features/lessons/ui/PaymentRefund/__tests__/PaymentRefund.test.tsx`.
- [X] T012 [US1] A — разобрать дату, ключ, версию, якорь урока, сумму и уникальные доли с нулевыми значениями в `backend/src/controllers/paymentReceipts/paymentRefunds.validators.ts`. Повторно использовать ограничения сумм и валидаторы дат.
- [X] T013 [US1] A — реализовать проверку под блокировкой, преобразование `single`, сохранение действующих долей, версию и повтор через журнал в `backend/src/services/paymentRefunds/index.ts` и `backend/src/services/paymentReceipts/paymentReceiptsOperation.ts`. Исключить изменение валовых проекций.
- [X] T014 [US1] A — подключить POST `/api/payment-receipts/refunds` в `backend/src/routes/paymentReceipts.ts` и `backend/src/controllers/paymentReceipts/paymentRefunds.ts`. Отдавать сумму возвратов текущей доли в списках, просмотре и после изменения через `backend/src/services/lessonsQuery/lessonPaymentView.ts`.
- [X] T015 [US1] B — выбрать `refundRevision`, `isStandalone` и все активные возвраты поступлений с распределением в `backend/src/services/paymentLedger/paymentLedger.constants.ts`. В `backend/src/services/incomeHistory/incomeHistory.helpers.ts` отдать единый DTO истории и GET поступления с `refundedAmount` у каждой доли.
- [X] T016 [US1] C — подключить клиент записи в `frontend/src/shared/api/paymentReceipts.ts`, модели источника, черновика, валидации, ключа и повторного чтения в `frontend/src/features/lessons/models/paymentRefunds.model.ts`. Подключить новые эффекты в `frontend/src/app/model/blocking.model.ts`.
- [X] T017 [US1] C — заменить макетные данные, React-контекст и клиентскую имитацию записи в `frontend/src/features/lessons/ui/PaymentRefund/PaymentRefund.helpers.ts`, `RefundPreviewProvider/`, `RefundForm/RefundForm.hooks.ts`, `RefundForm/RefundForm.tsx` и `RefundAction/RefundAction.tsx` внутри этого каталога на модели. Удалить ненужный провайдер и его включение в `frontend/src/pages/lessons/LessonsPage.tsx`.
- [X] T018 [US1] C — подключить форму и возврат к исходному экрану в `frontend/src/features/lessons/ui/LessonViewDialog/LessonViewDialog.tsx`, `frontend/src/features/lessons/ui/PaymentReceiptDialog/PaymentReceiptDetails.tsx` и `frontend/src/pages/ReportsPage/components/IncomeHistory/components/IncomeHistoryRow/IncomeHistoryRow.tsx`. Сохранить открытие живого урока по строке отдельной оплаты после первого возврата.
- [X] T019 [US1] C — рассчитать зачисленную сумму и признак расхождения в `frontend/src/features/lessons/ui/LessonsList/components/LessonCard/LessonCard.tsx` и `frontend/src/features/lessons/ui/PaymentStatus/PaymentStatus.tsx`. Обновлять открытый урок, текущий список и поступление через `frontend/src/features/lessons/models/paymentReceipts.model.ts`, сохраняя страницу, неделю, фильтры и позицию.

## Этап 4. US2 — Сверить движения и заработок (P1)

**Цель.** FR-006, FR-007, FR-015, FR-017, FR-018, FR-019, FR-020. Отдельно показать денежные движения, заработок, предоплату и средний урок.

**Независимая проверка.** SC-002 и SC-008. По заранее подготовленной ноябрьской оплате и декабрьскому возврату сверить три периода, месяц только с возвратами и смешанный день. С дополнительным декабрьским уроком за 800 ₽ заработок 500 ₽, среднее 800 ₽.

- [X] T020 [P] [US2] B — проверить GET истории в `backend/src/controllers/statistics/__tests__/refundHistory.test.ts` с несколькими долями, удалёнными уроками, границей месяца, разными часовыми поясами, смешанным днём, только возвратами на следующей странице, `before` и `through`.
- [X] T021 [P] [US2] B — проверить GET сводки в `backend/src/controllers/statistics/__tests__/refundStatistics.test.ts` по месяцам и совместно. Покрыть возврат до занятия, в день занятия и позже, нулевой знаменатель, исключённые доли, отменённый и удалённый урок, переплату, предоплату, долг и комиссию.
- [X] T022 [P] [US2] C — проверить отрицательные суммы, расчёт числа оплат, детали вне периода, запрет выбора возврата для объединения, загрузку следующих дней и сохранение глубины в `frontend/src/pages/ReportsPage/components/IncomeHistory/__tests__/RefundHistory.test.tsx`.
- [X] T023 [US2] B — в `backend/src/services/paymentLedger/paymentLedger.ts` добавить отдельную выборку движений за период с краткими данными источника. Применить общий `RepeatableRead` для всех выборок внутри каждого запроса, избежать запросов на каждую запись.
- [X] T024 [US2] B — в `backend/src/services/incomeHistory/incomeHistory.ts` и `backend/src/services/incomeHistory/incomeHistory.helpers.ts` объединить движения, считать итоги до разбиения по целым дням, разделить валовые показатели, итог после возвратов и счётчик незагруженных строк.
- [X] T025 [US2] B — в `backend/src/services/statistics/statistics.ts` и `backend/src/services/statistics/statistics.helpers.ts` вычислить суммы и число возвратов, чистый итог, базу среднего, заработок и предоплату по `data-model.md`. Сохранить прочие агрегаты.
- [X] T026 [US2] C — подключить строки, детали по GET поступления, итог дня, пустое состояние и пагинацию в `frontend/src/pages/ReportsPage/components/IncomeHistory/IncomeHistory.tsx` и его `components/IncomeHistoryDay/IncomeHistoryDay.tsx`, `components/RefundHistoryRow/RefundHistoryRow.tsx`, `components/IncomeHistorySummary/IncomeHistorySummary.tsx`. Сузить выбор до оплат в `frontend/src/pages/ReportsPage/model/incomeHistoryPayments.helpers.ts`.
- [X] T027 [US2] C — подключить показатели API и отображение копеек в `frontend/src/pages/ReportsPage/components/FinancialStatistics/FinancialStatistics.tsx` и `frontend/src/pages/ReportsPage/components/FinancialStatistics/IncomeCards/IncomeCards.tsx`. Обновлять оба отчёта через `frontend/src/pages/ReportsPage/model/incomeHistoryReload.model.ts` с защитой от устаревших ответов.

## Этап 5. US3 — Оценить налог (P2)

**Цель.** FR-008 и FR-009. Учесть все действующие возвраты в исходном периоде оплаты и сохранить правила выбора ставки.

**Независимая проверка.** SC-003. Два возврата по 10 ₽ из облагаемой оплаты 100 ₽ дают оценку 3 ₽ при 4%. После возврата 300 ₽ из облагаемых 1 200 ₽ и 800 ₽ из необлагаемых 800 ₽ оценка равна 36 ₽, валовая необлагаемая сумма 800 ₽.

- [X] T028 [P] [US3] B — проверить обе выдачи, смешанные доли, сохранённый признак удалённого урока, смену ставки, первый период, отсутствие явной даты, отключение налога, округление на остатке и отсутствие дрейфа копеек в `backend/src/controllers/statistics/__tests__/refundTax.test.ts`.
- [X] T029 [P] [US3] C — проверить согласованность подписей, валовую необлагаемую сумму и скрытие налоговых данных в `frontend/src/pages/ReportsPage/components/FinancialStatistics/__tests__/RefundTax.test.tsx`.
- [X] T030 [US3] B — использовать единый остаток по доле при вызове `resolveLessonTax` в `backend/src/services/incomeHistory/incomeHistory.helpers.ts` и построении разбивки в `backend/src/services/statistics/statistics.helpers.ts`. Суммировать с точностью до копейки в `backend/src/services/taxRate.ts`. Сохранить дату ставки, валовые необлагаемые суммы и отключение учёта.
- [X] T031 [US3] C — вывести оценку с остатка и явно подписать валовые необлагаемые поступления в `frontend/src/features/taxRatePeriods/ui/TaxRateInfoTooltip/TaxRateInfoTooltip.tsx` и `frontend/src/pages/ReportsPage/components/IncomeHistory/components/IncomeHistorySummary/IncomeHistorySummary.tsx`.

## Этап 6. US4 — Исключить возврат и отменить урок (P2)

**Цель.** FR-010, FR-011, FR-012, FR-015, FR-016 и FR-021. Сохранить оставшиеся движения и привязать доступный остаток к одному уроку.

**Независимая проверка.** SC-005 и SC-009. Исключить 200 ₽ из пары возвратов 300 + 200 ₽. Сравнить оставление и перенос 700 ₽. Изменить остаток или получателя перед подтверждением и проверить отсутствие частичной отмены.

- [X] T032 [P] [US4] A — проверить исключение, повтор запроса, чужие записи, запрет объединения, разделения, исключения оплаты и снятия отметки, допустимые правки и восстановление прежних действий в `backend/src/controllers/paymentReceipts/__tests__/refundCorrections.test.ts`.
- [X] T033 [P] [US4] A — проверить GET предложения и PUT отмены, полный и частичный возвраты, обе альтернативы, отсутствие получателя, гонку и повтор в `backend/src/controllers/paymentReceipts/__tests__/refundCancellation.test.ts`. Проверить валовые фильтры, общую оплату, удаление и исключение после переноса.
- [X] T034 [P] [US4] C — проверить закрытие без записи, подтверждение исключения, запреты исправлений и три точки входа отмены, отказ при устаревшем получателе и повторный запрос в `frontend/src/features/lessons/models/__tests__/refundCancellation.model.test.ts` и `frontend/src/features/lessons/ui/PaymentRefund/__tests__/RefundDetails.test.tsx`.
- [X] T035 [US4] A — реализовать подтверждённое исключение в `backend/src/services/paymentRefunds/index.ts` и `backend/src/controllers/paymentReceipts/paymentRefunds.ts`, подключить маршрут в `backend/src/routes/paymentReceipts.ts`. Пересчитать актуальную версию и вернуть идентификаторы текущих уроков.
- [X] T036 [US4] A — защитить правки дат, сумм и идентификаторов долей, merge, split и void в `backend/src/services/paymentReceipts/paymentReceiptsWrite.ts`. Сохранить отсутствие явной даты при исправлении суммы в `backend/src/services/paymentReceipts/paymentReceipts.helpers.ts`. Проверить удаление через `backend/src/services/paymentReceipts/paymentReceiptsDeletion.ts`.
- [X] T037 [US4] A — реализовать общее предложение отмены с версией текущей доли и получателя в `backend/src/services/lessonUpdate/lessonCancellation.ts` и `backend/src/controllers/lessons/getCancellationInfo.ts`. При полном возврате и без кандидата предложить только оставление.
- [X] T038 [US4] A — разобрать `refundCancellation` в `backend/src/controllers/lessons/updateLesson.ts` отдельно от полей Prisma, атомарно перепроверить выбор, заблокировать цель и перенести прежнюю долю в `backend/src/services/lessonUpdate/lessonUpdate.ts`. Сохранить прежнее поведение без возвратов и исключить повторный перенос.
- [X] T039 [US4] C — подключить исключение, просмотр связанных записей и подтверждение с датой и суммой в `frontend/src/features/lessons/ui/PaymentRefund/RefundDetails/RefundDetails.tsx`. Подключить объяснения запретов у `frontend/src/features/lessons/ui/LessonStatusIcons/LessonStatusIcons.tsx`, редакторов урока и поступления. После исключения обновить уроки и отчёты.
- [X] T040 [US4] C — объединить отмену из списка, просмотра и редактирования в `frontend/src/features/lessons/models/lessonCancellation.model.ts` и `frontend/src/features/lessons/models/lessonsViewDialog.model.ts`, подключить `frontend/src/shared/api/lessons.ts`, `frontend/src/features/lessons/ui/LessonDialogs/LessonDialogs.tsx` и `frontend/src/features/lessons/ui/PaymentRefund/RefundCancellation/RefundCancellation.tsx`. Использовать текущую долю, сбрасывать устаревший выбор и защищаться от запоздалых ответов.

## Этап 7. Общие проверки

- [X] T041 [P] Добавить сквозной сценарий возврата и сверки в `frontend/e2e/reports/lesson-payment-refunds.spec.ts` с `@regression` и тегами областей. Проверить смежные сценарии `frontend/e2e/reports/group-lesson-payments.spec.ts` и `frontend/e2e/lessons/cancel-with-payment-shift.spec.ts`, сохранить их исходные проверки.
- [X] T042 [P] Сверить `frontend/src/` с 19 маркерами из T001. Удалить все `TODO(auto-feature)`, `refundPreview`, тестовые данные и временные ветви макета. Проверить очистку состояния после выхода и отсутствие циклических зависимостей.
- [X] T043 Проверить затронутые тесты, линт, сборку, типы, формат и сквозные сценарии по `specs/044-lesson-payment-refunds/quickstart.md` через `scripts/dev-stack.sh`. Запустить `npm run check -- --full`. Разделить реальные результаты и оставшиеся пробелы.
- [X] T044 При изменении существующих тестов в `backend/src/`, `frontend/src/` или `frontend/e2e/` сопоставить каждую правку с прежним ожиданием и требованием. Передать эти изменения для независимой проверки с отдельной фиксацией результата в допустимый момент процесса. При отсутствии правок подтвердить это по diff.
- [X] T045 Обновить `CHANGELOG.md` по фактически реализованному поведению. Сверить изменения с `specs/044-lesson-payment-refunds/spec.md`, отметить выполненные задачи в `specs/044-lesson-payment-refunds/tasks.md` и остановиться перед этапом ревью.

## Зависимости и стратегия реализации

- Подготовка → основа → US1 и US2 → US3 и US4 → общие проверки. Обе истории P1 объединяются после проверки контрактов. Для US2 и US3 допустимы собственные фикстуры. Проверку итогов после исключения проводить при готовности US4.
- **US1.** T007–T011 независимы. A выполняет T012–T014, B выполняет T015, C выполняет T016–T019. Проверить минимальный сценарий от формы до сохранённой операции прежде, чем подключать остальные сценарии.
- **US2.** T020–T022 параллельны. B выполняет T023–T025, C выполняет T026–T027 на MSW, затем сверяет настоящий ответ API.
- **US3.** T028 и T029 параллельны. T030 и T031 связаны только договорённостями по суммам. Сверить оба отчёта для одного набора оплат.
- **US4.** T032–T034 параллельны. A выполняет T035–T038, C выполняет T039–T040. Прогнать совместно после подключения обеих команд.
- Реализация завершается после проверки всех четырёх историй. Тесты изменений старого поведения должны доказывать соответствие согласованным требованиям. Ограничение на запуск ревью имеет приоритет, отложенная независимая проверка остаётся открытой до разрешения.
