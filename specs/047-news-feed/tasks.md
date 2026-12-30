# Tasks: Лента новостей и push-уведомления

**Входные данные** — [спецификация](spec.md), [план](plan.md), [исследование](research.md), [данные](data-model.md), [HTTP](contracts/openapi.yaml), [редакция и доставка](contracts/publication.md), [проверки](quickstart.md), [макеты](../../docs/mockups/047-news-feed/index.md).

Все задачи относятся к выбранной рабочей копии. `[P]` обозначает независимую работу в пределах готового этапа. Сначала добавить проверки нового поведения, затем реализацию. Сохранять существующие гарантии при переносе тестов и сверять изменения с требованиями.

## Phase 1 — Setup

- [X] T001 Проверить checkout и окружение по `scripts/dev-stack.sh`, прежние миграции и все 27 JSON в `backend/prisma/news/`. Зафиксировать исходные поля, версии, прежние вызовы и утверждённые состояния из `docs/mockups/047-news-feed/index.md` для дальнейшего сравнения.
- [X] T002 Подготовить изоляцию интеграционных тестов общей ленты через `backend/src/__tests__/helpers/globalTestLock.ts` и `backend/src/controllers/news/__tests__/news.test.ts`. Использовать блокировку во всех новых наборах с общей лентой, ограничивать обработку тестовой кампанией и очищать только свои данные.

## Phase 2 — Foundational

- [X] T003 [P] Описать проверку обновления непустой БД в `backend/src/__tests__/newsMigration.test.ts` на временной схеме. Покрыть прежние даты чтения, MP4, null-версии, дубликат версии и прежних подписчиков с настройками и без них, отсутствие подписки и ученика.
- [X] T004 [P] Определить серверные DTO для ленты, статьи, медиа, редакции, настроек и результатов доставки в `backend/src/types/news.ts`, `backend/src/types/push.ts` и `backend/src/types/index.ts`. Сохранить публичные типы старых потребителей.
- [X] T005 [P] Расширить типы запросов и ответов в `frontend/src/shared/types/news.ts`, `frontend/src/shared/types/index.ts`, `frontend/src/shared/api/notifications.types.ts` и `frontend/src/entities/notifications/notifications.types.ts` по OpenAPI, включая состояние чтения и независимую категорию.
- [X] T006 В `backend/prisma/schema.prisma` и `backend/prisma/migrations/20261230090000_news_feed/migration.sql` описать связи, индексы, ограничения и перенос из `specs/047-news-feed/data-model.md`. Сохранить прежние поля и CHECK владельца. Проверить конфликт версий до изменений. Сгенерировать клиент и проверить T003 на изолированной БД.

**Готовность** — типы и схема согласованы, контрольный архив и история сохранены. Публикаций и заданий при миграции нет.

## Phase 3 — US1. Лента и навигация (P1)

**Цель и независимая проверка.** FR-001–FR-004, SC-001. На 27 записях пройти 12/12/3, обновить адрес и проверить возврат к карточке. До US2 переход проверяется по URL и истории, затем с полной статьёй.

- [X] T007 [P] [US1] В `backend/src/controllers/news/__tests__/news.test.ts` заменить прежнее ожидание лимита 20 на 12 по FR-003. Сохранить проверки явного лимита, формата и прав. Проверить равное время, 0/12/27 записей, границы, ошибочный номер, крупное число, анонсы и исходный архив.
- [X] T008 [P] [US1] В `frontend/src/entities/news/__tests__/news.model.test.ts` и `frontend/src/features/news/ui/NewsList/__tests__/NewsList.test.tsx` заменить накопление и «Загрузить ещё» проверками замены, текущего номера, загрузки, повтора, запоздалых ответов и клавиатуры. Сохранить пустое состояние и проверку каждой карточки.
- [X] T009 [P] [US1] В `frontend/e2e/news/news-pagination.spec.ts` заменить сценарий 20+5 на 12/12/3 с проверкой отсутствия пропусков и дублей, крайних направлений, обновления, истории и возврата со второй страницы. Сохранить проверку появления последней записи.
- [X] T010 [US1] Реализовать согласованную выборку страницы, счётчик, статус чтения и извлечение анонса в `backend/src/services/news/index.ts` и `backend/src/controllers/news/getNews.ts`. Сортировать по двум полям, нормализовать номер до вычисления смещения, сохранить старые поля ответа.
- [X] T011 [US1] В `frontend/src/shared/api/news.ts` и `frontend/src/entities/news/news.model.ts` реализовать явный запрос 12 карточек по Gate и изменению URL, защиту по сессии и номеру запроса, замену страницы и повтор после сбоя. Убрать автоматическую отметку на входе. Подключить загрузку к `frontend/src/app/model/blocking.model.ts`.
- [X] T012 [US1] Собрать `frontend/src/pages/news/NewsPage.tsx`, `frontend/src/features/news/ui/NewsList/NewsList.tsx` и `frontend/src/features/news/ui/NewsCard/NewsCard.tsx` с утверждёнными стилями из `frontend/src/pages/news/NewsPage.styled.ts`, реальными данными, ссылками, признаком видео без плеера, состояниями и пагинацией. Выделять только свежую новость первой страницы. Восстанавливать фокус и прокрутку по источнику перехода. В `frontend/src/features/news/ui/NewsCard/__tests__/NewsCard.test.tsx` проверить анонс, дату, медиа и доступный переход, перенести гарантии полного текста и плеера в T014.

## Phase 4 — US2. Статья и медиа (P1)

**Цель и независимая проверка.** FR-001, FR-004–FR-008, SC-002–SC-003. Открыть прежнюю запись и статью с двумя вставками и MP4 по прямой ссылке. Проверить вход, отсутствие доступа ученику, управление медиа, недоступное вложение и 404.

- [X] T013 [P] [US2] В `backend/src/controllers/news/__tests__/news.test.ts` и `backend/src/__tests__/crossRoleSecurity.test.ts` проверить получение статьи, 401 для ученика, 404, MIME, Range/206 и 416, отсутствующие, посторонние, неподходящие файлы, симлинки и обход пути. Для проверки формата заменить фиктивные байты ролика валидной тестовой записью с проверкой точного диапазона.
- [X] T014 [P] [US2] В `frontend/src/pages/news/__tests__/NewsArticle.test.tsx` перенести из NewsCard проверки выделения, абзацев, списков, пустых строк, наличия и отсутствия MP4, URL, controls и отсутствия autoplay. Добавить безопасный текст, обложку, порядок, подписи, увеличение, фокус, отсутствие предзагрузки, сбои и повтор.
- [X] T015 [P] [US2] Добавить `frontend/e2e/news/news-article.spec.ts` для открытия из ленты, прямой ссылки через вход, возврата, недоступного адреса и клавиатурного просмотра иллюстраций. Расширить фикстуры `frontend/e2e/helpers/db.ts` и `backend/src/routes/testSupport.ts` строго в тестовой среде без произвольного доступа к файловой системе.
- [X] T016 [US2] В `backend/src/utils/newsVideo.ts` и `backend/src/services/newsMedia/index.ts` переиспользовать проверку безопасного имени, существующего каталога, читаемости, формата и типа JPEG/PNG/WebP/MP4. Разделить чистые проверки и файловые операции. Добавить привязку к опубликованной статье и безопасную выдачу с Range через `backend/src/controllers/news/getNewsVideo.ts` и `backend/src/controllers/news/getNewsImage.ts`.
- [X] T017 [US2] Реализовать ответ по ID с иллюстрациями через `backend/src/services/news/index.ts`, `backend/src/controllers/news/getNewsArticle.ts` и `backend/src/routes/news.ts`. Защитить данные токеном репетитора, сохранить приоритет статических путей, не менять чтение при GET.
- [X] T018 [US2] Подключить `frontend/src/shared/api/news.ts`, `frontend/src/entities/news/article.model.ts`, `frontend/src/app/model/blocking.model.ts` и `frontend/src/app/components/AppRoutes/AppRoutes.tsx`. Разделить состояния загрузки, ошибки с повтором, отсутствия и актуальной статьи. Исключить устаревшие ответы и утечки при смене сессии.
- [X] T019 [US2] В `frontend/src/pages/news/NewsArticle.tsx` и `frontend/src/pages/news/NewsImageViewer.tsx` заменить макетные данные, сохранить визуальные решения, выделить компоненты по правилам FSD. Рендерить текст узлами React, изображения по позициям, доступное увеличение и плеер с повтором. Удалить демонстрационные данные из `frontend/src/pages/news/news.constants.ts` и использование сырого HTML.
- [X] T020 [US2] В `frontend/src/app/components/ProtectedRoute/ProtectedRoute.tsx`, `frontend/src/app/components/AuthRoute/AuthRoute.tsx`, `frontend/src/features/auth/models/loginForm.model.ts`, `frontend/src/app/model/authBoot.model.ts` и `frontend/src/shared/api/sessionClient.ts` согласовать проверенный одноразовый возврат к новости через вход, 401 и подтверждение email. Покрыть попытку внешнего перехода, смену роли, очистку при выходе и обычный вход в `frontend/src/app/model/__tests__/newsNavigation.test.ts`.

## Phase 5 — US3. Черновик и решение владельца (P1)

**Цель и независимая проверка.** FR-006–FR-013, SC-005. На вымышленном релизе проверить локальное представление текста и файлов, оба решения, изменение согласованного материала, повтор и отсутствие записей в БД.

- [X] T021 [P] [US3] В `backend/src/scripts/__tests__/generateNews.test.ts` проверить прежние аргументы и структурированный ввод, границы длины, опасные версии и конфликт файлов, отсутствие вложений и ошибки формата, порядок, предпросмотр, замену байтов, адреса и push после согласования.
- [X] T022 [P] [US3] Обновить `.agents/skills/news/SKILL.md` и `.agents/skills/news/references/workflow.md` по `specs/047-news-feed/contracts/publication.md`. Проверить на временном смешанном и техническом changelog выбор версии, пользу, анонс, точные материалы и уведомление, явный выбор, необязательный ролик, дубликат и остановку без публикации.
- [X] T023 [US3] В `backend/src/scripts/generateNews.ts` и `backend/src/services/newsEditorial/index.ts` реализовать создание черновика вне сканируемого каталога, отказ от перезаписи, проверку данных и исходных материалов через T016. Исключить файлы черновиков из Git и образов через `.gitignore` и `backend/.dockerignore`.
- [X] T024 [US3] Реализовать preview и подтверждение через `backend/src/scripts/previewNews.ts`, `backend/src/scripts/approveNews.ts` и `backend/package.json`. Показывать реальные файлы и точный адрес. Отдельно проверять отпечаток решения по push и формировать актуальный пакет с отпечатком выпуска. Не перезаписывать решение без команды владельца.

## Phase 6 — US4. Первая публикация и доставка (P1)

**Цель и независимая проверка.** FR-011–FR-017, SC-005–SC-008. На тестовой БД и приёмнике подтвердить две передачи двум подходящим устройствам, отсутствие для остальных, повторный запуск, частичный отказ и точный переход. До US6 подготовить настройки получателей через фикстуры.

- [X] T025 [P] [US4] В `backend/src/scripts/__tests__/publishNews.test.ts` проверить разные отпечатки выпуска и согласования, отказ при устаревшем пакете или плохом файле, успешную разрешённую статью без push при изменении согласованного содержания, отсутствии решения и skip. Проверить конкурентный запуск, откат, позднее согласование, редактирование, прикрепление MP4 и двукратный импорт 27 записей без повторных отправок.
- [X] T026 [P] [US4] В `backend/src/services/newsDelivery/__tests__/newsDelivery.test.ts` и `backend/src/lib/__tests__/webPush.test.ts` покрыть снимок аудитории, гонки исполнителей, смену владельца и ключей, отзыв и возврат согласия, сбой процесса, отсутствие VAPID, все переходы, лимиты и итоговые счётчики. Подменять только внешнюю отправку.
- [X] T027 [P] [US4] В `frontend/src/__tests__/pushSw.test.ts` проверить показ без вибрации и захвата фокуса, клик, безопасный URL, открытый и закрытый клиент, резервный путь и прежние вызовы и напоминания. В `frontend/e2e/news/news-push.spec.ts` связать тестовую публикацию, приёмник и прямой переход при активном и истёкшем сеансе.
- [X] T028 [US4] В `backend/src/services/pushSubscription/pushSubscription.ts` и `backend/src/controllers/push/unsubscribe.ts` обеспечить смену версии привязки только при смене владельца или ключей и условное удаление, включая вытеснение лишних устройств. Проверить старого и нового владельца в `backend/src/__tests__/pushSubscriptionOwner.test.ts`.
- [X] T029 [US4] В `backend/src/lib/webPush.ts` добавить подробный ответ, безопасную классификацию, Retry-After и условную очистку 404/410. Сохранить прежний интерфейс звонков и напоминаний, поведение `backend/src/lib/testPushSink.ts` и отсутствие реальной сети в тестах новостей.
- [X] T030 [US4] В `backend/src/services/newsPublication/index.ts` реализовать адресную проверку пакета, атомарное создание статьи, изображений и единственной кампании со снимком подходящих подписок. Отдельно фиксировать причину исключения push. Не запрашивать нового подтверждения для разрешённой публикации без актуального согласования рассылки.
- [X] T031 [US4] В `backend/src/scripts/syncNews.ts` сохранить импорт без запуска рассылок, уникальность версий и обновление прежнего videoFile. В `backend/src/scripts/publishNews.ts` предусмотреть явное исправление опубликованной версии и архивный экспорт с фактической датой, ID и без полномочий отправки.
- [X] T032 [US4] Реализовать ограниченную обработку в `backend/src/services/newsDelivery/index.ts` с атомарным захватом одной попытки, повторной проверкой получателя, окончательной записью по токену, восстановлением UNKNOWN и разрешёнными повторами по `specs/047-news-feed/data-model.md`.
- [X] T033 [US4] В `backend/src/index.ts`, `backend/src/scripts/publishNews.ts`, `backend/src/scripts/newsStatus.ts` и `backend/package.json` связать запуск после commit, минутный обработчик, отчёт владельцу и восстановление из старого SQL-снимка. В `backend/src/routes/testSupport.ts` дать E2E только тестовый запуск для локальных адресатов приёмника. Исключить запуск внешней доставки в тестовом режиме.
- [X] T034 [US4] В `frontend/public/push-sw.js` и `frontend/src/app/model/appInit.model.ts` реализовать отдельный тип news, проверку адреса и открытие нужной статьи без перезагрузки активного звонка. Проверить подтверждение обработки, резервное окно и сохранение остальных типов.
- [X] T035 [US4] Обновить `docs/news-videos.md` и `docs/skills.md` с локальным примером, доверенной передачей пакета и адресной командой при разрешённом выпуске, безопасным импортом, добавлением медиа, просмотром статуса и порядком восстановления до включения обработчика. Не менять рабочую инфраструктуру.

## Phase 7 — US5. Индивидуальное прочтение (P2)

**Цель и независимая проверка.** FR-018–FR-019, SC-004. Два пользователя и два устройства. Вход в раздел сохраняет статус, успешная статья снимает один признак, массовое действие действует на текущий снимок.

- [X] T036 [P] [US5] В `backend/src/controllers/news/__tests__/news.test.ts` заменить проверку обновления единой даты проверками прежней границы, явной массовой отметки, отсутствия эффекта старого вызова, идемпотентности, двух аккаунтов и параллельной публикации. Сохранить проверку русского ответа и индикатора.
- [X] T037 [P] [US5] В `frontend/src/entities/news/__tests__/news.model.test.ts` и `frontend/e2e/news/news-feed.spec.ts` заменить сброс при входе сценарием сохранения признака, чтения точной статьи, повтора при сбое, явного действия для всех страниц и повторной проверки с другого устройства.
- [X] T038 [US5] В `backend/src/services/news/index.ts`, `backend/src/controllers/news/markNewsRead.ts`, `backend/src/controllers/news/hasUnreadNews.ts` и `backend/src/routes/news.ts` реализовать обе операции и согласованное вычисление индикатора с T010. Защитить массовую отметку от прежнего автоматического запроса.
- [X] T039 [US5] В `frontend/src/shared/api/news.ts`, `frontend/src/entities/news/newsRead.model.ts`, `frontend/src/pages/news/NewsArticle.tsx` и `frontend/src/pages/news/NewsPage.tsx` подключить отметку только показанной статьи, массовое действие и повтор ошибки без оптимистического скрытия. При возврате и смене сессии согласовать карточки и меню через `frontend/src/app/model/appInit.model.ts` и `frontend/src/widgets/sidebar/Sidebar.tsx`.

## Phase 8 — US6. Настройки и устройства (P2)

**Цель и независимая проверка.** FR-014–FR-016, FR-020–FR-021, SC-008. На двух устройствах оставить по очереди каждую из трёх категорий, отключить последнюю с повтором после сбоя, переподключить и проверить смену аккаунта.

- [X] T040 [P] [US6] В `backend/src/__tests__/reminderSettings.test.ts` проверить GET, частичный PUT, типы, параллельное создание настроек, смену версии согласия, независимость расписания напоминаний и настройки вызовов. Повторить проверки T026 с реальным отключением и повторным включением.
- [X] T041 [P] [US6] В `frontend/src/entities/notifications/__tests__/notificationsToggle.model.test.ts`, `frontend/src/entities/notifications/__tests__/callNotificationsToggle.model.test.ts` и `frontend/src/entities/notifications/__tests__/notifications.helpers.test.ts` проверить все порядки переключения, запрет, автопривязку при выданном разрешении, ошибки, повтор и запоздалый результат чужой сессии.
- [X] T042 [P] [US6] Расширить `frontend/e2e/pwa/push-subscribe.spec.ts` и `frontend/e2e/news/news-push.spec.ts` проверками профиля, двух устройств, смены репетитора и ученика, отказа, последней категории и восстановления. Сохранить проверку реального создания расписания и подключения к приёмнику.
- [X] T043 [US6] В `backend/src/controllers/reminderSettings/getReminderSettings.ts`, `backend/src/controllers/reminderSettings/updateReminderSettings.ts`, `backend/src/controllers/reminderSettings/validators.ts` и `backend/src/services/reminderSettings/index.ts` реализовать GET и частичное обновление, атомарный отзыв согласия и сохранение прочих полей без побочного пересчёта.
- [X] T044 [US6] В `frontend/src/entities/notifications/notifications.constants.ts`, `frontend/src/entities/notifications/notifications.model.ts`, `frontend/src/entities/notifications/notifications.helpers.ts` и `frontend/src/entities/notifications/notificationsSubscription.model.ts` отделить выбор аккаунта от состояния устройства. Учесть три категории при восстановлении, автообновлении и проверке разрешения. Подтверждать привязку в текущей сессии.
- [X] T045 [US6] Согласовать изменения в `frontend/src/entities/notifications/notificationsToggle.model.ts`, `frontend/src/entities/notifications/callNotificationsToggle.model.ts` и `frontend/src/entities/notifications/newsNotificationsToggle.model.ts`. Сохранять только затронутую настройку, снимать подписку последней активной категории и давать повтор при ошибке. Проверить очистку при смене сессии через `frontend/src/features/logoutConfirmation/models/sessionCleanup.helpers.ts`.
- [X] T046 [US6] В `frontend/src/features/notificationSettings/ui/NewsNotificationSettings/NewsNotificationSettings.tsx` и `frontend/src/pages/profile/ProfilePage.tsx` заменить макетные данные на управляемый переключатель, доступный при отказе устройства, статус, явное подключение и повтор. Покрыть компонент в `frontend/src/features/notificationSettings/ui/NewsNotificationSettings/__tests__/NewsNotificationSettings.test.tsx`.

## Phase 9 — Проверка результата

- [X] T047 [P] Сверить реализацию с `specs/047-news-feed/contracts/openapi.yaml` и `specs/047-news-feed/contracts/publication.md`, проверить отсутствие mock-параметров и временных материалов, доступность, обработку отказов и совместимость прежних потребителей. Описать изменения старых тестов по `docs/codex-workflow.md`.
- [X] T048 Выполнить полные проверки, затронутые E2E и браузерные сценарии SC-001–SC-008 по `specs/047-news-feed/quickstart.md`. Зафиксировать четыре серии времени и различить реальные и смоделированные результаты, пропуски и причины. Не запускать одновременно Jest и E2E на одной БД.
- [X] T049 Пройти штатные этапы ревью и QA по `docs/codex-workflow.md`, повторить затронутые проверки и обновить `CHANGELOG.md` по фактическому поведению. Не создавать продуктовую новость, не выпускать материалы и не проводить реальную рассылку.

## Зависимости и стратегия

- T001–T006 предшествуют всем историям. Первая проверяемая часть — US1 с реальным API. Для полного пути чтения добавить US2. Дальше подключить редакцию, выпуск, чтение и профиль без промежуточного релиза.
- US1 → US2 → US3 (проверки файлов T016) → US4 (маршрут T020 и пакет T024). US5 зависит от US1 и US2. US6 использует T028, T029 и T033 для сквозной проверки. Финальная проверка использует все истории.
- В каждой истории параллельно готовить разные проверки. US1 — T007, T008 и T009. US2 — T013, T014 и T015. US3 — T021 и T022. US4 — T025, T026 и T027. US5 — T036 и T037. US6 — T040, T041 и T042. Реализацию общего файла и изменения его контрактов согласовывать последовательно.
- Изоляцию тестов, подмену только внешнего транспорта и проверку реальных пользовательских действий сохранить на всех этапах. Отдельные истории допускают локальную проверку с подготовленными данными до сборки полного потока.

### Итоговая проверка

- Полный серверный набор 171 suite и 2021 тест прошёл последовательно. Полный фронтенд-набор 4179 тестов выполнен, два таймаута прежних диалогов при совместном прогоне отдельно перепроверены (20/20). TypeScript, ESLint, Prettier — обе части прошли.
- Заключительные 39 Playwright E2E прошли одним запуском. Ручной production-build QA описан в [отчёте](../../docs/manual-qa-reports/2026-12-30-codex-047-news-feed.md) и [покрытии](../../docs/manual-qa-reports/2026-12-30-codex-047-news-feed.findings.json). 20 измерений SC-003 в пределах 863–1080 мс, 4 комплексных сценария полностью и 7 частично, обнаруженных дефектов нет. Физическая доставка и прочие непроверенные вручную варианты перечислены в отчёте; тестовая доставка проверена изолированным sink.
- Пять кругов ревью до установленного лимита, подтверждённые находки исправлены. Поздний независимый аудит тестов и повторная проверка очистки тестовых данных завершены в [отчёте](../../docs/code-reviews/047-news-feed/late-test-audit-2.json). Продуктовый выпуск и внешняя рассылка оставлены до отдельного разрешения.
