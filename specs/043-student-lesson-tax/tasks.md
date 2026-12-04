# Tasks: Налог для новых уроков ученика

[Спецификация](spec.md) · [План](plan.md) · [Модель](data-model.md) · [Контракт](contracts/student-lesson-tax.openapi.yaml) · [Локальная проверка](quickstart.md)

`[P]` обозначает работу в отдельных файлах после выполнения её предпосылок. Относительные пути приведены от корня репозитория.

## Phase 1: Setup

- [x] T001 Проверить checkout и локальный слот через `scripts/dev-stack.sh`. Для этого worktree передать `FRONTEND_URL=http://localhost:3090` в запуск backend-тестов. Сохранить утверждённые компоненты и кадры из `docs/mockups/043-student-lesson-tax/index.md`.
- [x] T002 [P] Сверить общие имена, поля и русские подписи с `specs/043-student-lesson-tax/contracts/student-lesson-tax.openapi.yaml` и `frontend/src/shared/types/lessonTax.ts`. Соблюдать `backend/AGENTS.md`, `frontend/AGENTS.md` и конвенции тестов.

## Phase 2: Foundational

- [x] T003 [P] Добавить `StudentTaxRuleMode`, `LessonTaxSource`, `Student.taxRule`, `Student.taxRuleRevision`, `Lesson.taxSource` и `Lesson.legacySeriesTaxExempt` с указанными default и nullable в `backend/prisma/schema.prisma`. После обновления схемы сгенерировать Prisma Client в локальном checkout.
- [x] T004 [P] Определить серверные wire-типы в `backend/src/types/lessonTax.ts` и экспортировать их через `backend/src/types/index.ts`. В `backend/src/services/lessonTax/lessonTax.ts` и его barrel реализовать единый чистый выбор режима и адаптацию значений Prisma для репетиторских DTO.
- [x] T005 [P] Обновить типы `frontend/src/shared/types/{lessonTax,lesson,student}.ts` и API `frontend/src/shared/api/{students,lessons}.ts` по контракту. Сохранить существующий формат там, где он публично используется, и передать модели уроков результат о пропущенной дате.

## Phase 3: User Story 1 - Правило ученика и отдельный урок (Priority: P1)

**Goal** Задать правило в карточке, создать урок по нему и явно изменить режим одного урока без затрагивания его соседей.

**Independent Test** Установить каждому из двух учеников противоположные правила. Создать обычный урок и исключение каждого направления. Проверить фактическую отметку, подпись, форму просмотра и сохранение других полей.

- [x] T006 [P] [US1] Расширить `backend/src/controllers/lessons/__tests__/lessonTaxExempt.test.ts` проверками обоих режимов, совпадающего явного выбора, legacy boolean, отсутствующего выбора и привязки пробного урока. Проверить, что связанная оплата и отправка домашнего задания по-прежнему сохраняются штатно.
- [x] T007 [P] [US1] Покрыть выбор, прозрачный сохранённый результат, подпись «Режим урока выбран вручную», отсутствие лишнего `taxChoice` и дат в запросе в `frontend/src/features/lessons/models/__tests__/lessonForm.helpers.test.ts`, `frontend/src/features/lessons/ui/LessonForm/__tests__/LessonForm.test.tsx` и `frontend/src/features/students/ui/StudentViewDialog/__tests__/StudentViewDialog.test.tsx`.
- [x] T008 [US1] Добавить tutor-маршрут смены только правила через `backend/src/routes/students.ts`, `backend/src/controllers/students/studentTaxRule.ts` и `backend/src/services/studentTaxRule/studentTaxRule.ts`. Проверять текущую ревизию и увеличивать её только в результате успешной смены. Добавить налоговые поля в репетиторские представления `backend/src/controllers/students/{getStudents,createStudent,updateStudent,archiveStudent}.ts`, сохранив общий allowlist и изоляцию кабинета ученика.
- [x] T009 [US1] Подключить разовое создание и PATCH-семантику поля выбора к существующему PUT в `backend/src/controllers/lessons/{createLesson,updateLesson}.ts`, `backend/src/services/lessonCreation/lessonCreation.ts`, `backend/src/services/lessonUpdate/lessonUpdate.ts` и `backend/src/services/lessonsQuery/lessonPaymentView.ts`. Читать ученика и правило после получения `withLessonWriteTransaction`. Сохранять `isTaxExempt` и `taxSource` вместе. У одного оплаченного урока с долей менять только налоговые данные. Проверить, что общие репетиторские ответы не выдают служебный снимок серии, а DTO кабинета ученика сохраняют текущую форму.
- [x] T010 [US1] Подключить поле карточки и смену только правила к реальным данным в `frontend/src/features/students/ui/StudentViewDialog/StudentViewDialog.tsx`, `frontend/src/features/students/models/students.model.ts` и `frontend/src/features/students/models/studentTaxRule.model.ts`. Поведение при скрытом учёте налога, отмене окна и «Не задано» сверить с утверждённым видом.
- [x] T011 [US1] Встроить `LessonTaxModeField` в `frontend/src/features/lessons/ui/LessonForm/components/LessonFormContent.tsx` и подключить модель в `frontend/src/features/lessons/models/{lessonForm,lessonFormDraft,lessonFormReceipt}.model.ts` и `lessonForm.helpers.ts` там же. Один новый `taxChoice` обслуживает оба пути сохранения, пустой сохранённый выбор отсутствует в DTO, start/end отправляются только при реальном изменении каждого поля. Сохранить статус, «Открыть поступление» и пробный урок. Для быстрой ручной смены использовать `frontend/src/features/lessons/models/lessonActions.model.ts`.

## Phase 4: User Story 2 - Создание и продление регулярной серии (Priority: P1)

**Goal** Правило ученика действует на обычные даты; исключение адресовано одной дате, старый снимок применяется при «Не задано».

**Independent Test** Создать новую серию и изменить её последнюю дату. Продлить серию затем проверить старый снимок до и после переноса расписания.

- [x] T012 [P] [US2] Подготовить кейсы совместимого старого boolean, занятого первого слота с новым исключением, старой серии при `unset`, двух старых паттернов и записи после смены правила в `backend/src/services/__tests__/{recurringLessons,lessonCreation,recurringHelpers}.test.ts`. Заменить устаревшие ожидания копирования фактического флага с последней строки.
- [x] T013 [US2] В `backend/src/services/lessonCreation/lessonCreation.ts` разрешать актуальный режим под блокировкой репетитора для нового набора слотов. В `backend/src/controllers/lessons/createLesson.ts` вернуть `firstTaxExceptionSkipped` для пропущенной конфликтной даты. Сохранить совместимое первичное создание серии через один старый boolean.
- [x] T014 [US2] В `backend/src/services/recurringLessons.ts` перечитать актуальные уроки, правила и занятые слоты после общей блокировки по одному репетитору. Продлевать по правилу или снимку. В `backend/src/services/{recurringHelpers.ts,lessonUpdate/lessonUpdate.helpers.ts}` сохранить прежнюю группировку и перенос снимка с расписанием, очищать снимок при смене ученика или прекращении регулярности.
- [x] T015 [US2] Отобразить уведомление о пропущенном исключении из результата API в `frontend/src/entities/lesson/lesson.model.ts` и `frontend/src/features/lessons/models/lessonForm.model.ts`, сохранив текущие события подгрузки. Уведомление проверить в `frontend/src/features/lessons/models/__tests__/lessonForm.model.test.ts`.

## Phase 5: User Story 3 - Подтверждение и массовое применение (Priority: P1)

**Goal** В одном окне выбрать существующие уроки по периоду, проверить охват и изменения денежных записей и сохранить один согласованный результат.

**Independent Test** Выбрать все 15 прошедших при 10 видимых, добавить предстоящий и сверить 16 различных IDs. Проверить две опции, пустой выбор, повтор, отказ после изменения связи с поступлением и отсутствие новых строк в ранее подтверждённой группе.

- [x] T016 [P] [US3] В `backend/src/controllers/students/__tests__/studentTaxRule.test.ts` проверить GET и PUT с обычными, старыми, отменёнными и оплаченными уроками, 0 ₽, допуск по одной и обеим опциям, обе ревизии, актуальные счётчики, чужого репетитора, student JWT, исчезнувшую строку, повтор и конкурентные смену правила, платёж и старт создания. Проверить, что любой отказ сохраняет весь предыдущий результат.
- [x] T017 [P] [US3] Написать сценарии Effector и RTL в `frontend/src/features/students/models/__tests__/studentTaxRule.model.test.ts` и `frontend/src/features/students/ui/StudentTaxRuleDialog/__tests__/StudentTaxRuleDialog.test.tsx`. Проверить выбор из 15 при 10 показанных, пересечение месяца, отключение опций, счётчики, отмену, 409 и ответы предыдущего поколения.
- [x] T018 [US3] Реализовать GET из одного `RepeatableRead`-снимка в `backend/src/services/studentTaxRule/studentTaxRulePreview.ts` и `backend/src/controllers/students/studentTaxRule.ts`. Зафиксировать `asOf`, полный компактный список уроков и детерминированную ревизию с привязкой к оплате, включая ID доли и поступления. Зарегистрировать endpoint в `backend/src/routes/students.ts`.
- [x] T019 [US3] Реализовать атомарный выбранный набор в `backend/src/services/studentTaxRule/studentTaxRule.ts` и валидацию тела в `backend/src/controllers/students/studentTaxRule.validators.ts`. Сначала общая блокировка репетитора, затем `lockLessons` и повторное чтение с проверкой принадлежности и содержательной ревизии. Перепроверить отображённые счётчики и закрепить только выбранные IDs. Записать правило, источник, факт и новую ревизию одной транзакцией. Сопоставить конфликты с 409 и вернуть только действительно изменённые IDs.
- [x] T020 [US3] Собрать черновик, локальные порции, объединение выбора, снятие недоступных отметок и три счётчика в `frontend/src/features/students/models/studentTaxRule.model.ts` и `studentTaxRule.helpers.ts` там же. Обрабатывать GET и PUT через договорённый API, сравнить ревизию правила в карточке и предотвратить замену открытого выбора запоздалым ответом.
- [x] T021 [US3] При успехе объединить правило по ID в `frontend/src/entities/student/{student,studentsRefresh}.model.ts` и `frontend/src/features/students/models/students.model.ts`. Подать выбранные изменённые IDs через существующие события подгрузки `frontend/src/features/lessons/models/{lessonsReload,lessonActions}.model.ts` для списка, календаря и открытой формы. Защитить открытые окна и результаты от ответа старой загрузки.
- [x] T022 [US3] Подключить реальные строки, причины, отмену, подтверждение и сообщение о конфликте к `frontend/src/features/students/ui/StudentTaxRuleDialog/StudentTaxRuleDialog.tsx` и `frontend/src/features/students/ui/LessonTaxApplyList/LessonTaxApplyList.tsx`. Первичное чтение и запись подключить к `frontend/src/app/model/blocking.model.ts`. Сверить клавиатуру, корректный фокус и адаптивные кнопки с макетами.

## Phase 6: User Story 4 - Однократный переход (Priority: P1)

**Goal** Сохранить согласованные правила и исходные снимки по одному окну. Повтор после сбоя использует тот же снимок, повтор после успеха сохраняет ручные решения.

**Independent Test** На отдельной тестовой схеме подготовить три ветки миграции, запустить обе транзакции с проверкой отката и повторить после ручных правок.

- [x] T023 [P] [US4] Создать `backend/src/__tests__/studentLessonTaxMigration.test.ts` с одноразовой PostgreSQL-схемой исходной версии. Проверить три исхода, UTC-границы, одиночную без даты и отметку 0 ₽, смешанные и удалённые доли, предоплаты, снимок двух серий, откат второй фазы, повтор после успеха и сохранение более поздних решений. Запускать фактический SQL миграций в test-окружении.
- [x] T024 [US4] Реализовать `backend/prisma/migrations/20261204090000_freeze_student_lesson_tax/migration.sql`. Атомарно добавить данные схемы, зафиксировать `T`, решения и принадлежность исходных IDs. Проставить исходные снимки старых UTC-паттернов до применения классификации. Добавить nullable-колонку без default для старых строк, затем задать `WITH_TAX` для последующих вставок.
- [x] T025 [US4] Реализовать `backend/prisma/migrations/20261204090100_apply_student_lesson_tax/migration.sql`. Применить решения из снимка для всё ещё подходящих учеников и уроков, повысить ревизию изменённого правила и удалить служебные таблицы в той же транзакции. Проверить отсутствие схемного drift и безопасный пустой повтор.

## Phase 7: User Story 5 - Налог по долям и сверка (Priority: P1)

**Goal** Ручная или подтверждённая массовая правка влияет на налог по затронутым урокам. Суммы, даты, число переводов, зачёт комиссии и удалённые снимки доступны по прежним правилам.

**Independent Test** Изменить налог обеих живых долей одного перевода, сохранив одну запись и прежнюю сумму. Удалить урок и проверить расчёт по его снимку.

- [x] T026 [P] [US5] Расширить `backend/src/controllers/statistics/__tests__/{incomeHistory,taxExemptStatistics}.test.ts` проверками единицы поступления, правки одной и обеих положительных долей, обычной оплаты, 0 ₽, удаления после правки и результата полного выбора при уже удалённой доле. Проверить текущие функции `backend/src/services/{incomeHistory/incomeHistory.helpers.ts,statistics/statistics.ts,paymentReceipts/paymentReceiptsLifecycle.ts}`.
- [x] T027 [US5] Подключить успешный результат подтверждения к действующему `frontend/src/pages/ReportsPage/model/incomeHistoryReload.model.ts` и событиям деталей поступления. Сохранить выбранный период, глубину списка и состояние открытого урока. Расширить `frontend/src/pages/ReportsPage/model/__tests__/incomeHistoryReload.model.test.ts` проверкой обеих вкладок и актуальных деталей.

## Phase 8: Polish & Cross-Cutting Concerns

- [x] T028 [P] После подключения реальных входов убрать ветки демонстрации из `frontend/src/index.tsx`, `frontend/src/app/StudentLessonTaxMockup/index.ts`, `frontend/src/pages/{students/StudentTaxMockup,lessons/LessonTaxMockup}` и временных адаптеров `frontend/src/features/lessons/ui/LessonForm/LessonTaxFormMockup.tsx` и `frontend/src/features/students/ui/StudentViewDialog/StudentTaxCardMockup.tsx`. Сохранить согласованные функциональные компоненты и кадры в `docs/mockups/043-student-lesson-tax/index.md`.
- [x] T029 [P] Main добавляет реальный браузерный маршрут в `frontend/e2e/students/student-lesson-tax.spec.ts` и приводит `frontend/e2e/lessons/tax-exempt-lesson.spec.ts` к новому селектору. Проверить отчёты через сценарии `frontend/e2e/reports/{group-lesson-payments,tax-exempt-statistics}.spec.ts`. Целевые автоматизированные проверки используют реальные маршруты и изолированные данные.
- [x] T030 Проверить результат миграции на одноразовой схеме и совместное поведение пакетов выбранными командами из `specs/043-student-lesson-tax/quickstart.md`. Сравнить с исходными 98 проверками и отдельно сохранить результаты проверок миграции, конкурентных изменений, API и Effector.
- [x] T031 Запустить полный `npm run check -- --full` из корня (`package.json`), проверить циклы через `frontend/package.json` и затронутые Playwright-сценарии через `scripts/dev-stack.sh`. Сверить формат и фактические результаты без обхода hooks.
- [x] T032 Провести браузерную проверку production-сборки по `specs/043-student-lesson-tax/quickstart.md` на телефоне и компьютере, зафиксировать фактический результат и недоступные проверки.
- [x] T033 Сверить дифф со [спецификацией](spec.md), `docs/codex-workflow.md` и [контрактом](contracts/student-lesson-tax.openapi.yaml) перед этапами review и draft PR. Проверить совместимость, отсутствие браузерных макетов в рабочем маршруте и сохранение прежних сумм и счётчиков. Issue #222 ведётся отдельно.

## Dependencies & Execution Order

| Область | Задачи и порядок |
| --- | --- |
| Общий вход | T001–T002. Параллельная работа строится на зафиксированном контракте. |
| Схема и миграция | T003 и T023–T025 в отдельной области файлов. Порядок SQL — T024 → T025, тесты можно готовить параллельно. Prisma Client генерируется после схемы. Обе SQL-миграции нужны перед общим `migrate` и Jest. |
| Backend runtime | T004, T006, T008–T009, T012–T014, T016, T018–T019, T026. Сначала DTO и правило, затем разрешение при записи и чтение предпросмотра, затем подтверждение выбранных строк. Общий helper транзакций уже существует. |
| Frontend wiring | T005, T007, T010–T011, T015, T017, T020–T022, T027–T028. Можно начинать по контракту и MSW одновременно с backend. Регрессии чтения, конфликтов и обновлений проверяются после подключения основных моделей. |
| E2E и интеграция | T029 ведёт Main. Подготовку можно вести по контракту параллельно. Запуск T030–T033 следует за готовыми миграциями, API и маршрутом интерфейса. |

### Parallel Examples by Story

- US1. Серверный T006 и клиентский T007 используют контракт независимо. T010 можно проверить через MSW до окончания T008.
- US2. Серверные проверки T012 можно готовить параллельно с уведомлением T015. Реальное сообщение проверяется после T013.
- US3. T016 и T017 независимы. GET и PUT находятся в серверной области, выбор и отображение — в клиентской.
- US4. T023 проверяет результат изолированной схемы и готовится параллельно с T024. Выполнить фактический прогон после T025.
- US5. Серверные отчётные проверки T026 и клиентские реакции T027 находятся в разных модулях и сходятся на результате подтверждения T019.

## Implementation Strategy

После фиксации DTO независимо подготовить SQL, серверные записи и Effector. Первый сквозной проход охватывает правило ученика и оба исключения на разовом уроке. Затем добавить исходные и продлённые даты серии, полный выбор и счётчики, проверить переход старой базы и результат в отчётах. Все истории входят в один draft PR. До публикации пройти интеграцию, review и QA по Auto-feature. На этом этапе у задач сохраняются открытые отметки, результаты добавляются после наблюдаемой проверки.
