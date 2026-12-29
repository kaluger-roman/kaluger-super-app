# Задачи реализации. «Картинка в картинке» и управление видеозвонком

**Входные артефакты**: [spec.md](spec.md), [plan.md](plan.md), [research.md](research.md), [data-model.md](data-model.md), [контракт](contracts/picture-in-picture.md), [quickstart.md](quickstart.md), [утверждённые макеты](../../docs/mockups/045-call-pip-controls/index.md).

**Формат**: `TNNN [P?] [USn?]`, где `[P]` означает независимые задачи в разных файлах, `[USn]` — пользовательскую историю. Пути указаны относительно корня checkout. Для новых веток логики и регрессий обязательны тесты поведения. Статус checkbox соответствует выполнению реализации.

## Phase 1. Setup

- [x] T001 Проверить checkout, зависимости, порты и mockup inventory по `AGENTS.md`, `frontend/AGENTS.md`, `docs/dev-stack.md`, `docs/mockups/045-call-pip-controls/index.md`; сохранить утверждённые скриншоты/галерею, отметить исходные результаты проверок затронутых компонентов.
- [x] T002 Объявить существующий `@emotion/cache` 11.14.0 прямой зависимостью в `frontend/package.json` и `frontend/package-lock.json` с сохранением текущей версии дерева пакетов.

## Phase 2. Foundational

**Цель**: Один владелец, типизированный API, трансляция состояния и безопасная обработка источников. Прежняя поддержка native PiP сохраняется при переходе к единому владельцу.

- [x] T003 [P] Добавить тесты выбора режима, активации, браузерных ошибок и закрытия конкретного document/native handle в `frontend/src/features/videoCall/model/__tests__/callPictureInPictureBrowser.helpers.test.ts`; перенести применимые сценарии `enablePeerPictureInPicture` из `frontend/src/features/videoCall/ui/VideoTile/__tests__/VideoTile.helpers.test.ts`.
- [x] T004 [P] Добавить fork-тесты модели на один запрос, завершение во время pending open, закрытие/возврат без hangup, старый callback и новый звонок, scope isolation и запрет для `idle/incoming/outgoing` в `frontend/src/features/videoCall/model/__tests__/callPictureInPicture.model.test.ts`.
- [x] T005 [P] Добавить тесты проекции поздних/заменённых и прерванных media tracks, выбранных и фактических состояний, подключения и прекращения подписок в `frontend/src/features/videoCall/model/__tests__/callPictureInPictureMedia.model.test.ts` и `frontend/src/features/videoCall/model/__tests__/callPictureInPictureMedia.helpers.test.ts`.
- [x] T006 [P] Реализовать узкие DOM types, detection и операции синхронного запроса/закрытия окна для DocumentPiP, standard native и доступного WebKit в `frontend/src/features/videoCall/model/callPictureInPicture.types.ts` и `frontend/src/features/videoCall/model/callPictureInPictureBrowser.helpers.ts`; безопасные ошибки и проверка identity, без повторного запроса без активации (T003).
- [x] T007 [P] Реализовать снапшот/синхронизацию источников и scoped подписки в `frontend/src/features/videoCall/model/callPictureInPictureMedia.model.ts`, `frontend/src/features/videoCall/model/callPictureInPictureMedia.helpers.ts`, `frontend/src/features/videoCall/model/callPictureInPictureMedia.types.ts`. Использовать текущие `$localTileStream`, `$screenStream`, `$remoteStream`, `$self/peerMediaState`, `$selfPresence`, peer view/banner, existing track events и уведомить проекцию о новой камере из `frontend/src/features/videoCall/model/mediaControls.model.ts`. Выбранное состояние отдельно от фактического, актуальная дорожка при неизменной identity исходного stream, обработка `mute/unmute/ended` и cleanup, ролевые статусы (T005).
- [x] T008 Реализовать единый Effector lifecycle в `frontend/src/features/videoCall/model/callPictureInPicture.model.ts` и экспорт владельца и проекции через `frontend/src/features/videoCall/model/index.ts`: текущий call owner/generation, фактическое `opening/open/closing/closed`, guarded open/return/close/actions, idempotent cleanup по `callTerminated`, смене id, unmount и позднему handle. Перенести прежнюю регистрацию native auto/enter handler в единый browser owner и сохранить legacy-поведение, использовав `frontend/src/features/videoCall/model/callPictureInPictureMediaSession.helpers.ts` (T004, T006–007).
- [x] T009 Обновить переиспользуемый `useCallVideoPlayback` и `resumePlayback` в `frontend/src/features/videoCall/ui/VideoTile/VideoTile.hooks.ts`, `VideoTile.helpers.ts`, `index.ts` и `__tests__/CallVideo.test.tsx` для `ownerDocument`, смены источника, очистки `srcObject` и устаревших `play()` promises/cross-realm ошибок. Удалить per-tile `usePeerPictureInPicture`/action owner, зарегистрировать настоящий peer `<video>` в едином владельце из `CallVideo.tsx`; сохранить `muted`, `playsInline`, повторное проигрывание и fullscreen/zoom. (T003, T007–008)

**Готовность**: Модель изолированно проверена, только один браузерный владелец, обычный peer fallback и единственное аудио сохраняются, снапшот отражает реальные дорожки.

## Phase 3. User Story 1 — Видеть обоих участников в плавающем окне (P1)

**Цель**: Полноценное окно с живыми двумя плитками, адаптацией и заглушками (FR-001–004).  
**Независимая проверка**: Двусторонний звонок, вход реальным кликом, обе плитки читаемы, источники актуальны; выключение каждой камеры и resize сохраняют равные габариты, имя и порядок.

- [x] T010 [P] [US1] Добавить RTL-тесты портала, scope, обеих плиток с потоками/заглушками, подключения и освобождения при закрытии в `frontend/src/features/videoCall/ui/CallPictureInPictureHost/__tests__/CallPictureInPictureHost.test.tsx`, `frontend/src/features/videoCall/ui/CallPictureInPicture/__tests__/CallPictureInPicture.test.tsx`.
- [x] T011 [US1] Реализовать один `CallPictureInPictureHost` в `frontend/src/features/videoCall/ui/CallPictureInPictureHost/CallPictureInPictureHost.tsx`, `.hooks.ts`, `.styled.ts`, `index.ts`; `createPortal`, отдельный Emotion cache, CssBaseline и 100% viewport в документе PiP. Подключить host рядом с `ActiveCallScreen` в `frontend/src/features/videoCall/ui/CallOverlay/CallOverlay.tsx` и обновить `__tests__/CallOverlay.test.tsx`.
- [x] T012 [US1] Подключить `CallPictureInPicture` и `CallPictureInPictureTile` к действующим store/actions, реальным muted video и playback (действующие `CallPictureInPicture.tsx`, `.types.ts`, `.styled.ts`, `CallPictureInPictureTile.tsx`, `.styled.ts`, их `index.ts` в `frontend/src/features/videoCall/ui/`). Сохранить принятую сетку, состояния подключения/камер/приостановки, поведение при длинных именах, отдельный caption, русские подписи и текущие tooltip/focus во втором документе. При переходе на живые компоненты убрать временный импорт/маршрут из `frontend/src/index.tsx`, fixture `frontend/src/app/components/CallPipMockup/` и `frontend/public/__mockups/045-call-pip-controls/`, оставив согласованные визуальные материалы.
- [x] T013 [US1] Подключить единый доступный вход в `frontend/src/features/videoCall/ui/PictureInPictureToggleButton/PictureInPictureToggleButton.tsx`, `ActiveCallScreen/ActiveCallScreen.tsx`, `FullscreenControls/FullscreenTopBar.tsx` и `FullscreenControls/FullscreenControls.tsx`; удалить mock-only onOpen, восстановить единственный `<PeerAudio />`, проверить кнопку в normal/fullscreen и сохранение жестов в `ActiveCallScreen/__tests__/ActiveCallScreen.test.tsx`, `FullscreenControls/__tests__/FullscreenControls.test.tsx`.
- [x] T014 [US1] Добавить новый `frontend/e2e/students/video-call-pip.spec.ts` (`@regression`, `@students`) с двусторонним вызовом через `frontend/e2e/helpers/call.ts`: вход реальным нажатием, два живых видеопотока в браузерном окне, плитки/имена и состояния обеих камер. Зафиксировать измерения SC-001 в доступных размерах окна (стандартные и фактические). Дальнейшие истории дополняют тот же journey.

## Phase 4. User Story 2 — Управлять звонком из плавающего окна (P1)

**Цель**: Четыре действующих синхронных команды, готовность и ошибки медиа (FR-005–007, FR-013).  
**Независимая проверка**: На двух клиентах отключить и восстановить звук/видео кнопками, увидеть реакцию у собеседника и в основном интерфейсе, вернуться; завершение PiP закрывает оба экрана.

- [x] T015 [P] [US2] Добавить RTL-тесты четырёх доступных действий, клавиатуры, disabled до готовности, ошибки камеры и `ContinueCall` в `frontend/src/features/videoCall/ui/CallPictureInPictureControls/__tests__/CallPictureInPictureControls.test.tsx` и `frontend/src/features/videoCall/ui/CallPictureInPictureTile/__tests__/CallPictureInPictureTile.test.tsx`; добавить проверку stale action в тест модели `frontend/src/features/videoCall/model/__tests__/callPictureInPicture.model.test.ts`.
- [x] T016 [US2] Подключить реальные guarded mic, camera, hangup, return к `callModel` в `frontend/src/features/videoCall/model/callPictureInPicture.model.ts`, `frontend/src/features/videoCall/ui/CallPictureInPictureControls/CallPictureInPictureControls.tsx`, `.styled.ts`, `CallPictureInPicture/CallPictureInPicture.tsx`. Сохранить постоянно видимые 4 действия и отражение выбранного состояния, включая доступные return/hangup во время подключения.
- [x] T017 [US2] Проецировать связанные с текущим звонком ошибки `mediaControls.model.ts` и `trackRecovery.model.ts` в `frontend/src/features/videoCall/model/callPictureInPictureMedia.model.ts`, `CallPictureInPicture/CallPictureInPicture.tsx`; показать фактическое прерывание отдельно от ручного выключения, очистить сообщение при восстановлении/смене попытки и завершении, сохранить штатные уведомления. Проверить denied/busy/recovery в `frontend/src/features/videoCall/model/__tests__/callPictureInPictureMedia.model.test.ts`, `mediaControls.model.test.ts`, `mediaRecovery.model.test.ts`.
- [x] T018 [US2] Обеспечить продолжение по `peerAudioModel.continueCallClicked` при заблокированном playback в `frontend/src/features/videoCall/ui/CallPictureInPictureTile/CallPictureInPictureTile.tsx` и `__tests__/CallPictureInPictureTile.test.tsx`; один `<PeerAudio>` и muted videos, доступный возврат при невозможности продолжения.
- [x] T019 [US2] Дополнить `frontend/e2e/students/video-call-pip.spec.ts` десятью последовательными переключениями с готовыми устройствами, проверками фактического звука и видео у другой стороны в 2 с на действие, синхронизацией main/PiP, возвратом и завершением через PiP; использовать `frontend/e2e/helpers/media.ts`, `helpers/call.ts` и проверку единственного звука (SC-002–003, SC-005).

## Phase 5. User Story 3 — Видеть себя как в зеркале (P1)

**Цель**: Локальная камера отражена правильно, фронтальная, задняя, неопределённая и демонстрация различаются (FR-009).  
**Независимая проверка**: Асимметричная надпись у обоих участников читается у собеседника и отражена локально; у задней камеры и демонстрации исходная ориентация.

- [x] T020 [P] [US3] Добавить тесты правила ориентации, `facingMode` front/environment/неизвестен, peer/display и смены track в `frontend/src/features/videoCall/__tests__/videoCall.helpers.test.ts`, `frontend/src/features/videoCall/ui/VideoTile/__tests__/CallVideo.test.tsx`.
- [x] T021 [US3] Реализовать общее `shouldMirrorCamera` в `frontend/src/features/videoCall/videoCall.helpers.ts`; применить к собственному видеокадру в `frontend/src/features/videoCall/ui/VideoTile/TileContent.tsx`, `CallVideo.tsx`, `VideoTile.styled.ts` и `CallPictureInPictureTile/CallPictureInPictureTile.tsx`, `.styled.ts`, на актуальной identity камеры (T007). Убрать mock `PreviewImage`/previewImage и сохранить исходные кадры для передачи, подписи, экран, peer и fullscreen zoom.
- [x] T022 [US3] Дополнить `frontend/e2e/students/video-call-pip.spec.ts` или соответствующую реальную проверку из `specs/045-call-pip-controls/quickstart.md` асимметричным synthetic источником на обеих сторонах: ориентация normal/PiP, получаемое у собеседника видео, кадр и подписи. Отдельно проверить известную rear camera в доступной среде или отметить отсутствие физической проверки (SC-004).

## Phase 6. User Story 4 — Переключаться между звонком и другими задачами (P2)

**Цель**: Автоматический вход/возврат, системное закрытие и повторный вход, устойчивость при потерях и окончании звонка (FR-007–008, FR-012–014, FR-017).  
**Независимая проверка**: Не менее трёх циклов открытия/закрытия/возврата, прежний fullscreen и один звук/звонок; восстановление связи и завершение старого окна.

- [x] T023 [US4] Дополнить `frontend/src/features/videoCall/model/__tests__/callPictureInPicture.model.test.ts` тестами browser auto callback, ручного закрытия до нового hidden transition, initial visible vs настоящий возврат, окончания при открытом/открывающемся окне, смены старого video element и поздних callback/promise, reconnect и logout/timeout. Проверить снятие предыдущих native listeners и сохранение нового владельца.
- [x] T024 [US4] Завершить auto/return/close переходы в `frontend/src/features/videoCall/model/callPictureInPicture.model.ts`, `callPictureInPictureBrowser.helpers.ts`, `callPictureInPictureMediaSession.helpers.ts`: штатные browser callbacks, новое состояние ухода из видимого opener, guard авто-повтора, проверенные pagehide/leave/visibility/focus, применение к конкретному текущему владельцу. Сохранить `$isFullscreen`/`$zoom`, медиа и ready state при возврате/закрытии.
- [x] T025 [US4] Проверить интеграцию host и полный lifecycle при call termination, unmount и смене экрана в `frontend/src/features/videoCall/ui/CallOverlay/__tests__/CallOverlay.test.tsx`, `frontend/src/features/videoCall/ui/CallPictureInPictureHost/__tests__/CallPictureInPictureHost.test.tsx`, `frontend/src/features/videoCall/model/__tests__/callLifecycle.model.test.ts`; реакции существующих `callPresence`, `callResume`, fullscreen/zoom и `peerAudio` сохранить.
- [x] T026 [US4] Дополнить `frontend/e2e/students/video-call-pip.spec.ts` проверками повторных циклов с действующим звуком, ручного и доступного автоматического режима, возврата из fullscreen, временной потери связи (`dropSocket` из `frontend/e2e/helpers/call.ts`), удалённого окончания, нового звонка и одной записи истории. Проверить отсутствующее окно до принятия, освобождение устройств и сходимость состояний за 2 с при завершении (SC-005–006). Фактическое системное сворачивание проверить отдельно от `emulateVisibility`.

## Phase 7. User Story 5 — Видеть демонстрацию экрана (P2)

**Цель**: Целый кадр и площадь демонстрации любой стороны, корректный возврат к камере (FR-010–011).  
**Независимая проверка**: Обе стороны по очереди показывают экран с угловыми метками и ABC, сторона с демонстрацией занимает большую площадь, остановка возвращает равные плитки, камера соответствует выбранному состоянию.

- [x] T027 [P] [US5] Добавить тесты собственного/peer screen source, системной остановки/замены track, выключения камеры во время демонстрации и восстановления компоновки в `frontend/src/features/videoCall/model/__tests__/callPictureInPictureMedia.model.test.ts`, `frontend/src/features/videoCall/ui/CallPictureInPicture/__tests__/CallPictureInPicture.test.tsx`. Сохранить регрессии `frontend/src/features/videoCall/model/__tests__/screenShare.model.test.ts`.
- [x] T028 [US5] Использовать текущий `$screenStream` и `$localTileStream` в `frontend/src/features/videoCall/model/callPictureInPictureMedia.model.ts`, `callPictureInPictureMedia.helpers.ts`; у обеих сторон корректно переключать active source, содержимое и фактический статус, при собственной демонстрации оценивать screen track, сохраняя выбор камеры отдельно.
- [x] T029 [US5] Завершить компоновку и ориентацию демонстрации в `frontend/src/features/videoCall/ui/CallPictureInPicture/CallPictureInPicture.styled.ts`, `CallPictureInPictureTile/CallPictureInPictureTile.tsx`, `.styled.ts`, `VideoTile/TileContent.tsx`, `VideoTile/VideoTile.helpers.ts`: contain, целый кадр в исходном масштабе, 2:1 для обеих сторон в horizontal/vertical, подпись и PiP-команды за пределами кадра, равные плитки после остановки. Существующие кнопки screen-share и полноэкранный zoom работают по прежним правилам.
- [x] T030 [US5] Дополнить `frontend/e2e/students/video-call-pip.spec.ts` двумя последовательными screen-share journeys с контролируемым источником, проверкой всех угловых меток, `ABC`, >50% площади соответствующей плитки, выбранной камеры и прекращением демонстрации. Проверить tall/compact и возврат к равным плиткам (SC-001, SC-004).

## Phase 8. User Story 6 — Продолжать разговор на устройстве с ограниченной поддержкой (P2)

**Цель**: Best available video PiP, доступные системные команды, сохранение звонка при запрете/остановке медиа (FR-001, FR-015–016).  
**Независимая проверка**: При отсутствии DocumentPiP проверить видео собеседника, системные действия и прекращение устаревшего кадра; при отказе в запросе или отсутствии API продолжить звонок в основном интерфейсе.

- [x] T031 [US6] Добавить тесты standard video PiP, доступного legacy WebKit, отказа, unsupported API, фактической недоступности peer video, повторного нативного входа, системных действий и ни одного stale callback в `frontend/src/features/videoCall/model/__tests__/callPictureInPictureBrowser.helpers.test.ts`, `callPictureInPicture.model.test.ts`, `callPictureInPictureMediaSession.helpers.test.ts`.
- [x] T032 [US6] Завершить native/degraded lifecycle и обработку реального кадра в `frontend/src/features/videoCall/model/callPictureInPictureBrowser.helpers.ts`, `callPictureInPicture.model.ts`, `frontend/src/features/videoCall/ui/VideoTile/CallVideo.tsx`: актуальный peer source, readiness, native/legacy enter/leave events, закрытие при недоступности живого изображения, safe unsupported behavior и русское объяснение отклонённого ручного действия. Сохранить явную проверку поддержки и владения перед каждым действием.
- [x] T033 [US6] Завершить системные Media Session callbacks и синхронизацию индикаторов в `frontend/src/features/videoCall/model/callPictureInPictureMediaSession.helpers.ts`, `callPictureInPicture.model.ts` для доступных `togglemicrophone`, `togglecamera`, `hangup`, `enterpictureinpicture` и browser return. Отдельная регистрация/cleanup каждого действия, scope и owner check; корректный отказ неподдерживаемой команды. Подключить сообщение ручного входа к `frontend/src/features/videoCall/ui/ActiveCallScreen/ActiveCallScreen.tsx`/`FullscreenControls/FullscreenControls.tsx` через штатное отображение текущего звонка.
- [x] T034 [US6] Проверить native peer fallback, отсутствие поддержки и отказ в `frontend/e2e/students/video-call-pip.spec.ts` и по `specs/045-call-pip-controls/quickstart.md`. Актуальный видеоисточник/его потеря, доступное возвращение, сохранение вызова, toggle и hangup. Для предполагаемого составного режима FR-015 применить только подтверждённое двухстороннее доказательство стабильности в реальном фоне; при текущей границе исследования оставить рабочий peer fallback (SC-006–007). Проверить ролевые регрессии через `frontend/e2e/students/video-call-background.spec.ts`.

## Phase 9. Polish и сквозные проверки

- [x] T035 Убрать оставшиеся mock-only props, типы и TODO из `frontend/src/features/videoCall/ui/ActiveCallScreen/ActiveCallScreen.types.ts`, `CallControlBar/CallControlBar.tsx`, `CallControlBar/CallControlBar.types.ts`, `CallControlBar/index.ts`, `FullscreenControls/FullscreenBottomBar.tsx`, `FullscreenControls/FullscreenControls.tsx`, `VideoTile/VideoTile.tsx`, `VideoTile/TileContent.tsx`, остальных затронутых `frontend/src/features/videoCall/ui/` и barrel exports. Проверить `frontend/src/index.tsx`, `frontend/public/__mockups/` и поиск `TODO(auto-feature)`/mockup routes в `frontend/src/`.
- [x] T036 Проверить регрессии и форматирование изменений в `frontend/src/features/videoCall/model/__tests__/` и `frontend/src/features/videoCall/ui/` (включая CallVideo, VideoTile, ActiveCallScreen, CallControlBar, CallOverlay, FullscreenControls, ZoomControls, peerAudio, presence/mediaControls, screenShare, mediaRecovery), `frontend/e2e/students/video-call*.spec.ts`; выполнить проверки по `specs/045-call-pip-controls/quickstart.md`, lint/types/format, `find-cycle` при доступном установленном инструменте и `npm run check -- --full` до итогового коммита.
  - На актуальной базе прошли TypeScript, ESLint, Prettier и полная матрица Vitest из 354 файлов (4 025 тестов). При параллельном запуске прежние UI-тесты выходили за лимит времени. Все файлы повторно покрыты по проектам Vitest, один тест налогового диалога прошёл при отдельном повторе. Madge локально не установлен.
- [x] T037 Прогнать затронутые Playwright-сценарии на локальном dev-stack из `frontend/e2e/students/video-call-pip.spec.ts`, `video-call.spec.ts`, `video-call-background.spec.ts`, с фактическим запросом DocumentPiP в доступном Chromium. Добавить проверку полноты изменённых journeys по `docs/conventions/e2e-testing.md`. Зафиксировать наблюдённые результаты и конкретные ограничения.
- [x] T038 Пройти ручной QA production-сборки из изолированного `scripts/qa-stack.sh` по `specs/045-call-pip-controls/quickstart.md`, собрать фактическую матрицу SC-007. Проверить применимые 19 утверждённых состояний и 44 изображения, размеры, статусы, подсказки, работу controls, узкую/широкую компоновку, ориентацию, реальную фоновую работу и восстановление. Недоступные физические платформы пометить «Не проверено».
  - Отчёты [QA 1](../../docs/manual-qa-reports/2026-12-28-codex-045-call-pip-controls.md), [QA 2](../../docs/manual-qa-reports/2026-12-28-codex-045-call-pip-controls-2.md). Одно замечание исправлено и физически перепроверено. Девять оставшихся проверок отмечены в итоговом QA-индексе.
- [x] T039 Обновить `docs/mockups/045-call-pip-controls/index.md` с фактами об итоговом интерфейсе и ограничениях; сохранить ранее утверждённые PNG и интерактивную галерею. Обновить `CHANGELOG.md` в фазе implementation, приложить результаты проверок к дальнейшему review/QA workflow.

## Зависимости и порядок выполнения

Setup → Foundational → US1 → US2 → US3 → US4 → US5 → US6 → Polish.

Foundation разделяется на браузерные операции, владение и проекцию. После T003–005 браузерный adapter T006 и media projection T007 могут выполняться независимо, T008 объединяет их через barrel и владельца. US1 использует их для портала и визуального интерфейса. US2 использует тот же экземпляр, добавляет реальные действия и ошибки. Правило ориентации US3 можно отдельно реализовать после готового медиаснимка и общего playback hook, в том числе проверять его в основном экране. US4 дополняет общую модель авто-входом/возвратом. US5 использует projection и PiP-компоновку US1, ориентацию US3. US6 завершает browser fallback на том же владельце и действующих действиях US2/US4. Реализация общих файлов модели последовательна. Ролевые 039, screen share и fullscreen/zoom остаются регрессиями в каждом затронутом increment.

Независимые тесты [P] можно готовить параллельно при соблюдении текущих контрактов. Примеры после Foundation:

| История | Независимая работа / интеграция |
| --- | --- |
| US1 | RTL проверка host и плиток T010, затем общий host T011 и вход T013 в той же модели. |
| US2 | RTL контролов T015, затем wiring T016 и проекция ошибок T017. |
| US3 | Тест helper T020 и основного видео на текущих track snapshots; затем общий mirror T021. |
| US4 | Lifecycle fork-тест T023 и проверка host/fullscreen T025 на отдельных файлах после T024. |
| US5 | Проекция/компоновка T027, затем source T028 и layout T029. |
| US6 | Сценарии native/Media Session T031 перед последовательным завершением adapter/model T032–033. |

Не запускать одновременно задачи, меняющие один `*.model.ts`, компонент или общий `video-call-pip.spec.ts`. Каждый story E2E дополняет один реальный пользовательский journey.

## Прослеживаемость

| Требования | Истории и задачи |
| --- | --- |
| FR-001 | US1/US4/US6, T004, T006–008, T013–014, T023–024, T032–034 |
| FR-002 | US1, T007, T010–014 |
| FR-003 | US1/US2/US5, T010–014, T015–016, T027–030, T038 |
| FR-004 | US1/US2/US6, T005, T007–009, T012, T017–018, T032 |
| FR-005 | US2, T015–019 |
| FR-006 | US2, T007–008, T015–019, T033 |
| FR-007 | US2/US4, T004, T008, T016, T019, T023–026 |
| FR-008 | US4, T004, T008, T023–026 |
| FR-009 | US3, T020–022 |
| FR-010 | US5/US6, T027–030, T034 |
| FR-011 | US5, T027–030 |
| FR-012 | US4/US6, T008, T023–026, T031–034 |
| FR-013 | US2/US4, T004, T008, T019, T023–026 |
| FR-014 | US4, T003–009, T018, T023–026 |
| FR-015 | US6, T003, T006, T031–034, T038 |
| FR-016 | US6, T031–034, T038 |
| FR-017 | US4/US5, T013, T023–026, T029–030 |
| SC-001 | T014, T027–030, T038 |
| SC-002 | T019, T038 |
| SC-003 | T013–019, T038 |
| SC-004 | T020–022, T030, T038 |
| SC-005 | T019, T023–026, T038 |
| SC-006 | T023–026, T031–034, T038 |
| SC-007 | T031–034, T037–038 |

## Проверки фазы implementation (27.12.2026)

- Checkout `codex/045-call-pip-controls` от `origin/main`, локальные порты UI/API 3280/3281. Checklist требований 16/16, 44 утверждённых PNG и интерактивная галерея сохранены. TypeScript и целевой ESLint на этапе макетов прошли. Отдельная исходная проверка полного набора unit-тестов звонка до реализации не проводилась.
- Browser/Media Session adapter: 25 тестов прошли. Медиапроекция, ошибки и правило отражения камеры: 31 целевой и 133 существующих регрессионных теста прошли.
- `video-call-pip.spec.ts` — 3/3 в Chromium 143 headless, локальное приложение с Vite и изолированным E2E backend. Реальный запрос Document PiP, две живые видеоплитки, асимметричные кадры, адаптивная раскладка, 10 действий микрофона/камеры с проверкой медиа, восстановление после потери сокета, возврат, fullscreen, повторный вход, hangup и история. Демонстрация экрана обеими сторонами и режим native peer с реальным запросом окна подтверждены. Ветку полностью неподдерживаемой платформы проверяли подстановкой browser capabilities. Плитки сравнивались с допуском 1 CSS px при исходном размере окна и эмуляции viewport 240×320 и 480×270. Все действия микрофона, камеры и hangup уложились в лимит ожидания 2 с на действие. Абсолютные времена и физический размер окна не фиксировались.
- Регрессии Playwright: `video-call.spec.ts`, `video-call-background.spec.ts` и `admin-call-monitoring.spec.ts` (использует изменённый helper) — 10/10 по основному прогону и повторной проверке. Единственный исходный сбой iPhone-сценария был в подготовке второго ученика. В тестовом setup теперь удаляется прежний canonical `appSession` после окончания первого звонка, так как авторизация отдаёт ему приоритет над legacy-токеном второго ученика. Сохранены localStorage-подсказка устройства, две разные учётные записи и все поведенческие assertions. Для холодной загрузки Vite увеличен общий timeout прогона до 120 с.
- Lifecycle модели — 13/13, включая авто-вход через браузерные callbacks, закрытие до позднего результата, смену звонка, native-регистрацию, stale callbacks, возврат, таймаут. Logout — 24/24 в `sessionLogout.model.test.ts`. Host во втором документе — 2/2, CallOverlay — 10/10, FullscreenControls — 18/18, ActiveCallScreen — 37/37 и 1/1 дополнительная проверка отказа PiP вместе со статусом подключения, CallVideo — 32/32, VideoTile helpers — 20/20, ScreenShare — 6/6, VideoTile — 14/14, CallLifecycle — 8/8, PiP Tile — 2/2, PiP Controls — 2/2, PiP Content — 3/3 (включая реальный camera denial/retry на fake media adapter).
- Автоматический вход подтверждается сценариями браузерных callbacks в тестах модели. Реальное переключение приложений ОС, физические задние камеры, Safari, Firefox, Android, iOS/iPadOS и PWA остаются в матрице ручной проверки. Составной native PiP не реализован: исследование не подтвердило обновление составного кадра в реальном фоне.
- Целевые проверки unit/RTL: 201 сценарий прошёл по повторным запускам, дополнительный сценарий отказа PiP при соединении — 1/1. Тест медиапроекции после технического сокращения модели повторно прошёл 11/11. Корректировки тестовых fixtures учитывают отсутствующую реализацию `MediaStream.getTracks()` в Happy DOM. В двух насыщенных UI-тестах увеличен общий timeout до 15 с, предметные assertions сохранены.
- Финальный frontend `tsc --noEmit` прошёл. Полный frontend lint показал ошибку лимита строк в новой модели медиапроекции и 147 warnings в неизменённых файлах. Ошибка исправлена, модель 198 строк без пустых строк и комментариев. Повторный целевой ESLint модели, последних изменений UI/fixtures и изменённых E2E-файлов прошёл без ошибок. Исходное число предупреждений полного lint до реализации отдельно не сравнивалось. Backend build прошёл, отдельный backend unit-прогон не требовался для frontend-изменения.
- Production QA и общий `npm run check -- --full` относятся к последующим фазам. Madge не установлен в локальных зависимостях.

## Стратегия реализации

Сначала единый владелец, живые плитки и ручной вход (US1) в реальном DocumentPiP. Затем действия и ориентация (US2–US3) завершают P1. После этого авто-вход и возвращение, демонстрация и доступная деградация закрывают P2. Каждый этап проверять на двустороннем звонке, включая ограничения платформы. Для итоговой фичи необходимы все истории и сквозные проверки. Макеты служат согласованным визуальным основанием, `quickstart.md` — сценариями проверки реализованной фичи. Применяется последующий review, UX QA и отдельный Git/CI этап принятого авто-feature workflow.
