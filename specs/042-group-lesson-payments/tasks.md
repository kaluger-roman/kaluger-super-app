# Tasks: Оплата нескольких уроков одним переводом

Основания. [Спецификация](spec.md) · [План](plan.md) · [Контракт](contracts/README.md) · [Проверка](quickstart.md)

`[P]` означает параллельную работу после выполнения указанных зависимостей. `[USn]` связывает задачу с пользовательской историей.

## Phase 1 — Setup

- [X] T001 Проверить checkout, сохранённый diff утверждённых макетов, изоляцию Node/Prisma и тестовой БД, зафиксировать исходные результаты команд из `docs/dev-stack.md`.
- [X] T002 Сверить общий wire-контракт и распределить файлы между владельцами записи, денежного чтения, общего UI и отчётов по `specs/042-group-lesson-payments/plan.md`.

## Phase 2 — Foundational

- [X] T003 Добавить таблицы поступлений, долей и журнала команд в `backend/prisma/schema.prisma` и `backend/prisma/migrations/`; записать nullable unique связь с уроком и индекс владельца по дате, сгенерировать локальный Prisma Client.
- [X] T004 [P] Добавить DTO, `paymentReceiptsApi` и общие клиентские экспорты в `frontend/src/shared/api/paymentReceipts.ts`, `frontend/src/shared/types/incomeHistory.ts`, `frontend/src/shared/types/lesson.ts`; расширить `frontend/src/shared/api/lessons.ts` для составного PUT.
- [X] T005 Ввести общую для записи урока и поступления блокировку по репетитору, проверку версий и replay по ключу запроса в `backend/src/services/paymentReceipts/` и `backend/src/services/lessonUpdate/lessonUpdate.ts`. Проверки текущего состояния выполняются под блокировкой.
- [X] T006 [P] Описать различимые типы legacy-строки и записи поступления с долями в `backend/src/types/incomeHistory.ts`, сохранив текущие типы дня, пагинации и итогов.
- [X] T007 Подключить общую Effector-модель платежей и её первичные запросы/запись к overlay в `frontend/src/features/lessons/models/paymentReceipts.model.ts` и `frontend/src/app/model/blocking.model.ts`. Повтор той же операции сохраняет ключ, отмена сбрасывает черновик.

## Phase 3 — User Story 1 (P1) — Запись поступления

**Проверяется отдельно** Из пустых отчётов или урока сохранить один перевод за несколько уроков. В форме закрытие до сохранения ничего не записывает, простая отметка работает по прежнему сценарию. FR-001, FR-002, FR-012, FR-014–FR-016.

- [X] T008 [P] Добавить тесты контракта записи и подбора для двух репетиторов в `backend/src/controllers/paymentReceipts/__tests__/paymentReceipts.test.ts`: копейка, повтор запроса, смена урока в другом сеансе, десять вариантов, месяц и продолжение.
- [X] T009 [P] Добавить тест Effector/RTL для одновременного выбора с разных страниц, смены ученика, отмены и ошибки расхождения в `frontend/src/features/lessons/ui/LessonPaymentDialog/__tests__/LessonPaymentDialog.test.tsx`.
- [X] T010 Подключить tutor-роуты, точную валидацию и запрос подходящих уроков с курсором в `backend/src/routes/paymentReceipts.ts`, `backend/src/controllers/paymentReceipts/`, `backend/src/services/paymentReceipts/` и `backend/src/index.ts`.
- [X] T011 Реализовать POST записи и вложенное `paymentReceipt` для PUT в `backend/src/services/paymentReceipts/`, `backend/src/controllers/lessons/updateLesson.ts` и `backend/src/services/lessonUpdate/lessonUpdate.ts`. Учитывать атомарно правку урока и серии, версии всех выбранных уроков проверить перед собственными изменениями.
- [X] T012 Перевести утверждённые `frontend/src/features/lessons/ui/LessonPaymentDialog/`, `frontend/src/features/lessons/ui/PaymentLessonPicker/` и `frontend/src/features/lessons/ui/PaymentDistribution/` на реальные страницы API и черновик. Закрепить исходный урок, поддержать ближайший прошлый/следующий, месяц, неизменный набор выбора и значения долей.
- [X] T013 Подключить один положительный диалог из `frontend/src/features/lessons/ui/LessonStatusIcons/LessonStatusIcons.tsx`, `frontend/src/features/lessons/ui/PaymentStatus/PaymentStatus.tsx` и `frontend/src/features/lessons/models/lessonForm.model.ts`. В форме хранить черновик до сохранения, при смене ученика проверить актуальность выбора. Сохранить обработку обычной отметки и Enter.
- [X] T014 Подключить «Записать поступление» к общему мастеру в `frontend/src/pages/ReportsPage/components/IncomeHistory/IncomeHistory.tsx`, в том числе при нулевом периоде, с существующим поиском учеников.

## Phase 4 — User Story 2 (P1) — История и сводка

**Проверяется отдельно** Заполнить БД смешанными записями. Сверить одну строку на поступление, сумму и количество, налог/комиссию, переход к уроку и полные итоги за пределом загруженной порции. FR-003–FR-005, FR-013.

- [X] T015 [P] Добавить сценарии смешанного учёта, периода и округления по долям в `backend/src/controllers/statistics/__tests__/incomeHistory.test.ts` и соответствующий сценарий сводки в `backend/src/controllers/statistics/__tests__/`.
- [X] T016 Использовать общее чтение денежных записей в `backend/src/services/incomeHistory/incomeHistory.ts` и `backend/src/services/statistics/statistics.ts`. Собирать оба типа строк согласованно, исключить дублирование зачисленных уроков, считать итоги по всему периоду, затем страницы целыми днями.
- [X] T017 Подключить налог, необлагаемую сумму и фактическую комиссию по долям в `backend/src/services/incomeHistory/incomeHistory.helpers.ts`, `backend/src/services/statistics/statistics.helpers.ts` и `backend/src/services/commission/`. Сохранить действующее округление, фильтр, открытие деталей по `GET /payment-receipts/:id` и старые показатели по урокам.
- [X] T018 Подключить утверждённые `frontend/src/pages/ReportsPage/components/PaymentHistoryEntry/`, `frontend/src/pages/ReportsPage/components/PaymentReceiptBreakdown/` к действующим `frontend/src/pages/ReportsPage/components/IncomeHistory/components/IncomeHistoryDay/` и `frontend/src/pages/ReportsPage/model/incomeHistoryReload.model.ts`. Показать суммы и число поступлений, сохранить `LessonDialogs`, диапазон, глубину и позицию.
- [X] T019 [P] Проверить компоненты legacy/receipt, раскрытие и счётчик порций в `frontend/src/pages/ReportsPage/components/IncomeHistory/__tests__/IncomeHistory.test.tsx` и `frontend/src/pages/ReportsPage/model/__tests__/incomeHistoryReload.model.test.ts`.

## Phase 5 — User Story 3 (P2) — Объединение и разделение

**Проверяется отдельно** Объединить оплаты одного ученика с разными датами и затем разделить. Сверить 2 → 1 → 2 записи, общую сумму с копейками и перенос между периодами. FR-006, FR-007, FR-012, FR-013.

- [X] T020 [P] Покрыть объединение и разделение с разными датами, исправлением копейки, старой оплатой без даты и чужим источником в `backend/src/controllers/paymentReceipts/__tests__/paymentReceiptCorrections.test.ts`.
- [X] T021 Реализовать merge/split в `backend/src/controllers/paymentReceipts/` и `backend/src/services/paymentReceipts/`: исходные версии, явно уточнённые суммы, одна дата на общее поступление, затем отдельные даты по долям, сохранение ссылок и снимков удалённых уроков.
- [X] T022 Подключить выбор самостоятельных строк и `frontend/src/pages/ReportsPage/components/PaymentMergeDialog/` к реальной истории. Подключить `frontend/src/pages/ReportsPage/components/PaymentSplitDialog/` к общему действию над поступлением так, чтобы разделение работало и при входе из урока.
- [X] T023 Проверить сохранение выбора между днями и страницами, исходные и изменённые суммы, сброс при отмене и UI обновления после merge/split в `frontend/src/pages/ReportsPage/components/IncomeHistory/__tests__/IncomeHistoryPayments.test.tsx`.

## Phase 6 — User Story 4 (P2) — Исправление и жизненный цикл урока

**Проверяется отдельно** Из подготовленного поступления изменить сумму, снять отметку перераспределением, отменить и удалить связанный урок, отдельно исправить ошибочный перевод. Суммы отчётов и проекции уроков соответствуют каждому действию. FR-008–FR-013.

- [X] T024 [P] Добавить проверки PATCH/void, статусов, удаления отдельных уроков, серии и архивации ученика в `backend/src/controllers/paymentReceipts/__tests__/paymentReceiptLifecycle.test.ts`.
- [X] T025 Реализовать полное перераспределение и исправление ошибочной записи в `backend/src/services/paymentReceipts/` и `backend/src/controllers/paymentReceipts/`. Провести в одной транзакции изменения долей и платёжных полей, проверить подтверждение отсутствия денег.
- [X] T026 Защитить связанную оплату и ученика от прямой перезаписи в `backend/src/controllers/lessons/updateLesson.ts` и `backend/src/services/lessonUpdate/`. Переносить долю по действующим правилам отмены. Сохранять сведения о долях и фактические зачёты перед удалением в `backend/src/controllers/lessons/deleteLesson.ts`, `backend/src/controllers/students/archiveStudent.ts` и `backend/src/controllers/students/deleteStudent.ts`.
- [X] T027 Сделать общую форму деталей и правки доступной из отчётов и связанного урока, перенести при необходимости `frontend/src/pages/ReportsPage/components/PaymentReceiptDialog/` в `frontend/src/features/lessons/ui/PaymentReceiptDialog/`. Настроить поля только для чтения и переход к поступлению в `frontend/src/features/lessons/ui/LessonForm/components/PaidDetailsFields/`.
- [X] T028 Проверить состояния ошибки, исключение доли, защиту денежного поля и явное подтверждение ошибочного поступления в `frontend/src/features/lessons/ui/PaymentReceiptDialog/__tests__/PaymentReceiptDialog.test.tsx` и `frontend/src/features/lessons/models/__tests__/lessonForm.model.test.ts`.
- [X] T029 Связать успех операций с одним обновлением видимого списка, открытого затронутого урока, комиссий и обоих отчётов через `frontend/src/features/lessons/models/lessonActions.model.ts` и `frontend/src/pages/ReportsPage/model/incomeHistoryReload.model.ts`. Затем проверить поведение ожидания и отбрасывание устаревших ответов.

## Phase 7 — Polish & Cross-Cutting Concerns

- [X] T030 Добавить основные end-to-end маршруты создания из отчётов и урока, сверки, объединения и исправления в `frontend/e2e/reports/group-lesson-payments.spec.ts`.
- [X] T031 Убрать синтетический маршрут и черновики `frontend/src/app/components/GroupLessonPaymentsPreview/`, `frontend/src/index.tsx`; сохранить рабочие компоненты, ссылки на утверждённые снимки и обычную навигацию.
- [X] T032 Пройти целевые проверки, полные проверки пакетов, линт, циклы импортов, Playwright и browser QA на изолированной production-сборке по `specs/042-group-lesson-payments/quickstart.md`. [Отчёт production QA](../../docs/manual-qa-reports/2026-12-03-codex-042-group-lesson-payments-iter-3.md).
- [X] T033 После review/QA обновить `CHANGELOG.md`, зафиксировать проверенный diff в draft PR и CI по `docs/codex-workflow.md`. [PR #211](https://github.com/kaluger-roman/kaluger-super-app/pull/211).

## Dependencies & Execution Order

- T001–T002 задают основу. T003 и T004 выполняются параллельно, T005 использует сгенерированный Prisma Client, T007 использует T004. T006 готовит формы чтения для историй 1 и 2.
- История 1 требует T003–T007. Подбор и серверная запись в T010–T011 допускают параллельную работу с UI T012 по согласованному DTO. T013–T014 используют готовый мастер.
- История 2 опирается на схему T003, типы T004/T006 и подготовленные тестовые записи. Денежное чтение T016–T017 и интерфейс T018–T019 независимы после согласования полей. Модель обновления T029 подключается после обоих UI-входов.
- История 3 использует исходные строки истории 2 и общую транзакцию. T021 и T022 можно делать параллельно после согласования результатов merge/split.
- История 4 использует общую запись, расчёт и DTO. T026 выполняет владелец backend-записи, T027 — владелец общего UI. T029 связывает результаты. При пересечении файлов изменения делает назначенный владелец.
- Завершающие T030–T033 проверяют четыре истории на фактической сборке. Review, QA и доставка следуют фазам auto-feature.

## Parallel Example — User Stories 1–4

| История | Независимые части после готовности основы |
| --- | --- |
| 1 | Кандидаты, атомарный сервис записи и реальные компоненты выбора по wire-контракту. |
| 2 | Расчёт периода и отображение истории на согласованных данных. |
| 3 | Транзакции исправления и интерфейс предпросмотра, тесты исходных и новых данных. |
| 4 | Перенос/удаление и общий диалог деталей, тесты конфликтов и архивных долей. |

## Implementation Strategy

Первый демонстрируемый шаг — новая оплата из урока или отчётов с одной записью в обеих вкладках. Затем добавить исправления прежних записей и пройти изменения связанных уроков. Согласованный объём выпуска включает все четыре истории.
