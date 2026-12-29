# Manual QA Report — codex/fix-partial-lesson-payments — 2026-12-29

**Feature** 046-partial-lesson-payments — Частичная оплата уроков и доплаты

**Spec** [Сценарии](../../specs/046-partial-lesson-payments/spec.md)

**Base URL** http://localhost:53961 (локальный изолированный Docker QA-стек)

**Revision** `63d8a87a390ed216404855fa7881539279dd342c`, сборка рабочего дерева после исправлений ревью. Frontend assets: `/static/js/main.5f1e161d.js`

**Прогон выполнен** 2026-12-29T13:24:46.805Z — 2026-12-29T13:25:24.044Z

**Автофикс** выключен. Проверка Chromium с мобильной шириной 390 × 844 и касанием через Playwright.

## Резюме

Фронтенд собран оптимизированной нативной CRA production-сборкой с отключёнными source maps. ESLint проверен отдельно. После отмены зависшей Docker-сборки готовые файлы установлены в nginx QA-стека. Контрольная сумма asset-manifest SHA256 `2b2263c8dfbbf8f5aad0da25c38de90b8eae2e282faa9339c8cdaae76d36e5c5` совпала на хосте и в контейнере. Backend image `sha256:0e8f7ee14b3fa37cc06ee9e773e9209648258a2977ffef1bd1fa3e0799490fb6`.

Пройдено 8 из 8 сценариев запущенного прогона. Найдено 0 подтверждённых проблем, список непроверенных сценариев указан отдельно.

## Оценка готовности

- Статус `yellow`
- Покрытие обязательных сценариев R1–R5 отражено ниже.
- Critical 0 / High 0 / Medium 0 / Low 0

## Покрытие сценариев

| # | Сценарий | Приоритет | Результат | Заметки |
|---|---|---|---|---|
| R1 | Повтор бага: частичная доля в фильтре «Только неоплаченные» и видимая сумма в мобильной карточке | P1 | pass | Вход тестового репетитора по UI успешен При сумме 2200 и исходных долях 3000 сохранение недоступно Из истории записано фактическое поступление 2200 ₽, три доли 1000/1000/200 ₽ без налога На ширине 390 px видимая сумма зачёта, подсказка фильтра не переключает его; в фильтре 1 из 3 уроков. Касание суммы открывает пояснение без открытия урока. В понедельном списке также виден зачёт 200 ₽ API-проверка после UI: зачтено 200 ₽, дата доли 2026-12-27T00:00:00.000Z |
| R2 | Повтор бага: отдельная доплата с другим налоговым признаком | P1 | pass | После добавления 800 ₽: две доли разных дат, отдельный налоговый признак, зачтено 1000 ₽ После доплаты фильтр пуст, история 2 200 и 800 ₽, сумма 3 000 ₽, налог 48 ₽. |
| R3 | Соседний сценарий: снижение стоимости урока до фактической суммы | P1 | pass | Вход тестового репетитора по UI успешен Записано 200 ₽ через обычную отметку; фильтр включает до снижения цены и скрывает после. Цена и зачёт сохранены по 200 ₽. |
| R4 | Соседний сценарий: возврат по конкретному поступлению и повторный отбор | P1 | pass | Лимит возврата 800 ₽ соблюдён. Возврат 100 ₽ отнесён только к облагаемой доле, зачёт 900 ₽, налог 42 ₽. После исключения зачёт 1000 ₽, налог 48 ₽, урок исчез. |
| R5 | Соседний сценарий: доплата в редакторе и ожидание оставшейся суммы | P1 | pass | Исходные 700 ₽, подготовленные 100 ₽, прогноз 800/200. Цена 700 ₽ блокирует сохранение с предупреждением и не удаляет черновик. Восстановление цены возвращает прогноз. После явного отключения ожидания зачтено 800 ₽, два поступления, фильтр сохраняет урок. |
| R6 | Smoke авторизации отчётов | P2 | pass | Без авторизации отчёты перенаправляют на экран входа. |
| R7 | Отбор уроков по каждой из отдельных дат поступления | P1 | pass | Фильтр по дате первого поступления включает все три урока. Фильтр по дате доплаты показывает только урок с двумя поступлениями. |
| R8 | Коррекция налоговой отметки одного из двух поступлений независима | P1 | pass | Отдельная коррекция налоговой отметки доплаты 800 ₽ меняет налог 48 → 0 → 48 ₽. Доля 200 ₽ и итог оплаты сохранены. |

## Доказательства в браузере

### R1 — Повтор бага: частичная доля в фильтре «Только неоплаченные» и видимая сумма в мобильной карточке

![group-distribution](./2026-12-29-codex-fix-partial-lesson-payments-3/screenshots/01-group-distribution.png)

![mobile-list-partial](./2026-12-29-codex-fix-partial-lesson-payments-3/screenshots/02-mobile-list-partial.png)

![mobile-filter-info](./2026-12-29-codex-fix-partial-lesson-payments-3/screenshots/03-mobile-filter-info.png)

![mobile-only-unpaid](./2026-12-29-codex-fix-partial-lesson-payments-3/screenshots/04-mobile-only-unpaid.png)

![mobile-amount-tooltip](./2026-12-29-codex-fix-partial-lesson-payments-3/screenshots/05-mobile-amount-tooltip.png)

![mobile-weekly-partial](./2026-12-29-codex-fix-partial-lesson-payments-3/screenshots/06-mobile-weekly-partial.png)

### R2 — Повтор бага: отдельная доплата с другим налоговым признаком

![topup-independent-tax](./2026-12-29-codex-fix-partial-lesson-payments-3/screenshots/07-topup-independent-tax.png)

![two-payments-lesson](./2026-12-29-codex-fix-partial-lesson-payments-3/screenshots/08-two-payments-lesson.png)

![receipt-2200](./2026-12-29-codex-fix-partial-lesson-payments-3/screenshots/09-receipt-2200.png)

![receipt-800](./2026-12-29-codex-fix-partial-lesson-payments-3/screenshots/10-receipt-800.png)

![reports-tax-48](./2026-12-29-codex-fix-partial-lesson-payments-3/screenshots/11-reports-tax-48.png)

![history-two-receipts](./2026-12-29-codex-fix-partial-lesson-payments-3/screenshots/12-history-two-receipts.png)

![reports-tax-48-visible](./2026-12-29-codex-fix-partial-lesson-payments-3/screenshots/27-reports-tax-48-visible.png)

### R3 — Соседний сценарий: снижение стоимости урока до фактической суммы

![price-before-lowering](./2026-12-29-codex-fix-partial-lesson-payments-3/screenshots/13-price-before-lowering.png)

![lower-price-to-200](./2026-12-29-codex-fix-partial-lesson-payments-3/screenshots/14-lower-price-to-200.png)

![after-lowering-filter](./2026-12-29-codex-fix-partial-lesson-payments-3/screenshots/15-after-lowering-filter.png)

### R4 — Соседний сценарий: возврат по конкретному поступлению и повторный отбор

![targeted-refund-100](./2026-12-29-codex-fix-partial-lesson-payments-3/screenshots/16-targeted-refund-100.png)

![lesson-after-refund](./2026-12-29-codex-fix-partial-lesson-payments-3/screenshots/17-lesson-after-refund.png)

![reports-tax-after-refund](./2026-12-29-codex-fix-partial-lesson-payments-3/screenshots/18-reports-tax-after-refund.png)

![refund-excluded-filter](./2026-12-29-codex-fix-partial-lesson-payments-3/screenshots/19-refund-excluded-filter.png)

### R5 — Соседний сценарий: доплата в редакторе и ожидание оставшейся суммы

![staged-preview](./2026-12-29-codex-fix-partial-lesson-payments-3/screenshots/20-staged-preview.png)

![staged-incompatible-price](./2026-12-29-codex-fix-partial-lesson-payments-3/screenshots/21-staged-incompatible-price.png)

![staged-expectation-off](./2026-12-29-codex-fix-partial-lesson-payments-3/screenshots/22-staged-expectation-off.png)

![staged-saved-two-payments](./2026-12-29-codex-fix-partial-lesson-payments-3/screenshots/23-staged-saved-two-payments.png)

### R6 — Smoke авторизации отчётов

### R7 — Отбор уроков по каждой из отдельных дат поступления

![payment-date-filter-second](./2026-12-29-codex-fix-partial-lesson-payments-3/screenshots/24-payment-date-filter-second.png)

### R8 — Коррекция налоговой отметки одного из двух поступлений независима

![edit-topup-tax-off](./2026-12-29-codex-fix-partial-lesson-payments-3/screenshots/25-edit-topup-tax-off.png)

![edit-topup-tax-on](./2026-12-29-codex-fix-partial-lesson-payments-3/screenshots/26-edit-topup-tax-on.png)

## Непроверенные сценарии

- S4.2 Перенос оплаченных долей и возвратов при отмене урока. В ручном круге проверен возврат, перенос не был отдельным браузерным сценарием.
- S5.2 Комиссия в нескольких периодах и удаление урока. Проверены налог, отдельные даты и сумма по периодам; эти дополнительные UI-сценарии не прогонялись вручную.
- S6.2 Пограничные суммы, бесплатные/null уроки, переплата, копейки и ограничения доступа к чужим урокам. Основной ручной круг покрывает прежнюю одиночную оплату, новую доплату и превышение лимита возврата. Остальные перечисленные варианты не прогонялись в браузере.

## Артефакты прогона

- Тестовые аккаунты в изолированной QA-БД помечены `mqa-258-1798550684561`.
- Группа: `mqa-258-1798550684561-group@qa.local`. Сценарии R3, R5: `mqa-258-1798550684561-legacy@qa.local`.
- Снимки экрана: `docs/manual-qa-reports/2026-12-29-codex-fix-partial-lesson-payments-3/screenshots/`.

## Консоль и сеть

R7: при посимвольном наборе года конечной даты поле временно содержало годы 0002, 0020, 0202. Запросы к GET /api/lessons с начальной датой 26.12.2026 21:00 UTC и такими промежуточными конечными датами получили HTTP 400 с текстом «Дата начала оплаты не может быть позже даты окончания». После завершения ввода 2026 валидный диапазон отобразил требуемые уроки, уведомлений об ошибке после завершения нет. Поведение промежуточной валидации существовало: проверка диапазона в getLessons.ts, обработчики onChange обоих полей в LessonsFilters.tsx и модели lessonsFilters/lessonsPageLoader в текущем diff не менялись. Подтверждённое нарушение конечного пользовательского действия не наблюдается.

На двух предварительных попытках QA-скрипт останавливался из-за слишком строгого локатора Email и дополнительного авторизованного GET, использовавшего устаревший ключ authToken вместо appSession. После коррекции локального скрипта и создания нового одноразового набора все восемь сценариев прошли. UI-запросы POST и PUT ранее также возвращали 200.

- R7 network GET /api/lessons 400
- R7 console    Failed to load resource: the server responded with a status of 400 (Bad Request)
- R7 network GET /api/lessons 400
- R7 console    Failed to load resource: the server responded with a status of 400 (Bad Request)
- R7 network GET /api/lessons 400
- R7 console    Failed to load resource: the server responded with a status of 400 (Bad Request)
- R7 network GET /api/lessons 400
- R7 console    Failed to load resource: the server responded with a status of 400 (Bad Request)
- R7 network GET /api/lessons 400
- R7 console    Failed to load resource: the server responded with a status of 400 (Bad Request)
- R7 network GET /api/lessons 400
- R7 console    Failed to load resource: the server responded with a status of 400 (Bad Request)

## Находки

Подтверждённых дефектов в пройденных сценариях нет.
