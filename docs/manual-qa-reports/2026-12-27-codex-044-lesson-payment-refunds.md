# Manual QA Report — codex/044-lesson-payment-refunds — 2026-12-27

**Feature** 044-lesson-payment-refunds — Возврат денег по оплате уроков
**Спецификация** [spec.md](../../specs/044-lesson-payment-refunds/spec.md)
**Проверочный список** [quickstart.md](../../specs/044-lesson-payment-refunds/quickstart.md)
**Контекст круга** 1, обязательные R5.1–R5.4
**Base URL** [http://localhost:61923](http://localhost:61923) — изолированный production-build QA-стек `qa-super-app-712ceae51961`
**Revision** `3a5d439f517738f2f6b05f5a235964a94dbc8f0f` + итоговые незакоммиченные правки раунда 5
**SHA-256 снимка** `c08231748451040261c1de05fa61e84cd2bb1304b4a1283ef7f660e7e2386994`
**SHA-256 файла post-round-context.json** `8f1dc0612d05455053ae368f0afa8bfba1a77e991493c639dfa4ae83f1b8c9d7`
**Сверка снимка после QA** 242 файлов, 0 расхождений
**Прогон** 27 декабря 2026 г., 13:50–14:52 МСК
**Автофикс** выключен. QA-стек оставлен запущенным.

## Резюме

Пройдено 49 сценариев в реальном Chromium 143.0.7499.4 на production-сборке, из них 32 P1 (включая четыре обязательных проверки контекста) и 17 P2. Проверены оба входа, полные и частичные возвраты, распределение между уроками, удалённые доли, точность до копейки, конфликтующие действия разных окон, потеря ответа после сохранения, роли и изоляция. В отчётах совпадают платежи, возвраты, заработок, предоплата и налог по датам. При отмене доступны оставление и перенос остатка, исключение ошибочного возврата восстанавливает сумму у текущего получателя. Найденных дефектов нет.

## Оценка готовности

- 🟢 **Обязательные сценарии пройдены** — 49/49 выполненных сценариев прошли.
- Находки — Critical 0 / High 0 / Medium 0 / Low 0.
- Скриншоты ключевых состояний — 246 PNG. В разделах сценариев находятся ссылки на снятые кадры.
- Повторных проверок прежних QA-находок в контексте этого круга нет.

### Границы проверки

- Chromium 143.0.7499.4 на macOS; размеры 1280×900, 320×667, touch-контекст 375×812. Физический телефон и другие браузерные движки не использовались.
- В P2.6 завершение будущего урока-получателя смоделировано штатной правкой даты и времени. Дополнительный возврат 200 ₽ проведён после завершения в тот же календарный день. Расчёты возвратов в отдельные календарные дни проверены независимо в R5.4, P1.17 и P1.19.
- В конкурентных сценариях использованы независимые браузерные контексты с реально полученной авторизацией. Проверялись актуальные сведения и отказ при устаревшем подтверждении, восстановление после ошибки и обновления в текущем сеансе. Отдельная доставка push-уведомлений не относится к возвратам в согласованной спецификации.
- Прямые запросы для защиты по владельцу, роли и связям, повторов и устаревших команд выполнены дополнительно через браузерный HTTP-контекст на том же QA-backend. В E11 намеренно потеряна доставка уже полученного ответа сервера, исходный запрос выполнялся реально.

## Обязательные сценарии контекста пятого раунда

| ID | Результат | Основные кадры |
|---|---|---|
| R5.1 | ✅ Оформление ошибки в сумме возврата и редактирования | [03](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/03-refund-invalid-focus.png) · [04](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/04-refund-invalid-blur.png) · [05](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/05-refund-invalid-hover.png) · [08](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/08-receipt-edit-invalid-focus.png) · [09](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/09-receipt-edit-invalid-blur.png) · [10](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/10-receipt-edit-invalid-hover.png) |
| R5.2 | ✅ Налоговый режим ученика после возврата отдельной оплаты | [15](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/15-tax-preview-three-lessons.png) |
| R5.3 | ✅ Действия и распределение в окнах возврата на телефоне | [16](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/16-group-entire-balance-desktop.png) · [17](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/17-group-entire-balance-mobile.png) · [19](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/19-mobile-paid-lesson-actions.png) · [22](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/22-mobile-cancel-choice.png) |
| R5.4 | ✅ Суммы отдельных финансовых карточек по датам движения | [26](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/26-november-summary.png) · [27](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/27-december-summary.png) · [28](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/28-combined-summary.png) · [30](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/30-advance-prepaid-november.png) · [31](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/31-advance-prepaid-december.png) |

![Рамка ошибки в распределении](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/03-refund-invalid-focus.png)

![Форма возврата на 320×667](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/17-group-entire-balance-mobile.png)

![Выбор при отмене с остатком 700 ₽](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/22-mobile-cancel-choice.png)

## Покрытие сценариев

| ID | Сценарий | Приоритет | Результат |
|---|---|---|---|
| R5.1 | Оформление ошибки в сумме возврата и редактирования | P1 | ✅ pass |
| R5.2 | Налоговый режим ученика после возврата отдельной оплаты | P1 | ✅ pass |
| R5.3 | Действия и распределение в окнах возврата на телефоне | P1 | ✅ pass |
| R5.4 | Суммы отдельных финансовых карточек по датам движения | P1 | ✅ pass |
| P1.1 | Полный возврат отдельной оплаты из истории на телефоне | P1 | ✅ pass |
| P1.8 | Возврат из просмотра урока в двух режимах списка (US1.8–9) | P1 | ✅ pass |
| P1.2 | Два частичных возврата с копейками и предел остатка | P1 | ✅ pass |
| P1.6 | Неверные суммы, даты, предел доли и минимальная копейка | P1 | ✅ pass |
| P1.11 | Доступность возврата в зависимости от остатка, цены, статуса, даты | P1 | ✅ pass |
| P1.12 | Подсказки о фактически зачтённых суммах на карточке урока | P1 | ✅ pass |
| P1.10 | Полный возврат второй доли и исключение ошибочного возврата | P1 | ✅ pass |
| P1.13 | Перераспределение частичного возврата из окна первого урока | P1 | ✅ pass |
| P1.14 | Повторный возврат из истории с ограничением второй доли | P1 | ✅ pass |
| P1.3 | Возврат общей оплаты с удалённой долей и денежная сводка (US1.3, US2.8) | P1 | ✅ pass |
| P1.4 | Полные возвраты за удалённый урок, полностью удалённую группу и ученика | P1 | ✅ pass |
| P1.5 | Конкурентные возвраты, устаревшие данные и повтор подтверждения | P1 | ✅ pass |
| P1.7 | Изоляция чужих поступлений и роли преподавателя/ученика | P1 | ✅ pass |
| P1.15 | Декабрьская история, открытие исходной оплаты вне периода и мобильная читаемость (US2.1–2) | P1 | ✅ pass |
| P1.17 | Полный возврат остатка проведённого урока и пересчёт трёх периодов (US2.7) | P1 | ✅ pass |
| P1.16 | Возврат аванса, предоплата и фильтр валовых оплат (US2.5–6) | P1 | ✅ pass |
| P1.18 | Смешанный день и средний урок при возврате за прошлый месяц (US2.3, US2.9) | P1 | ✅ pass |
| P1.19 | Возврат аванса до проведённого урока (разные месяцы) | P1 | ✅ pass |
| P1.20 | Возврат в последний календарный день месяца | P1 | ✅ pass |
| P1.21 | Пагинация периода только с возвратами и сохранение глубины загрузки | P1 | ✅ pass |
| P2.5 | Отмена будущего урока с оставлением остатка | P2 | ✅ pass |
| P2.6 | Отмена будущего урока с переносом остатка и дальнейший заработок | P2 | ✅ pass |
| P2.7 | Отмена без получателя и после полного возврата | P2 | ✅ pass |
| P2.9 | Изменение остатка и кандидата между выбором и подтверждением отмены | P2 | ✅ pass |
| E1 | Старая оплата без даты после переноса и пробный урок без ученика | P1 | ✅ pass |
| P2.10 | Автоматический перенос оплаты без возвратов и устаревшая форма возврата | P2 | ✅ pass |
| T1 | Возврат всей оплаты по прежней налоговой ставке (US3.1) | P2 | ✅ pass |
| P2.1 | Исключение только ошибочного возврата и пересчёт истории, заработка, налога | P2 | ✅ pass |
| P2.2 | Исправление оплаты при действующих возвратах | P2 | ✅ pass |
| T2 | Налог по облагаемой и необлагаемой долям при возврате в следующем месяце | P2 | ✅ pass |
| T3 | Округление налога с остатка и стабильность налога при пагинации | P2 | ✅ pass |
| T4 | Возвраты без применимой ставки и при выключенном налоге | P2 | ✅ pass |
| P2.3 | Запрет снять оплату и сохранение движений после редактирования и удаления урока | P2 | ✅ pass |
| P2.4 | Ограничения объединения, разделения, исключения и удаления возвращённой доли | P2 | ✅ pass |
| P2.8 | Исключение ошибочного возврата после переноса доли общей оплаты (US4.8) | P2 | ✅ pass |
| E2 | Отмена из редактора и обычная отмена без получателя | P2 | ✅ pass |
| E3 | Устаревшая форма после исправления даты и суммы источника | P1 | ✅ pass |
| E4 | Отклонение распределения возврата на долю другого поступления | P1 | ✅ pass |
| E5 | Повтор уже выполненной команды переноса | P1 | ✅ pass |
| E6 | Клавиатурное и сенсорное открытие формы из окна урока | P1 | ✅ pass |
| E7 | Ненулевой зачёт комиссии при записи и исключении полного возврата | P2 | ✅ pass |
| E8 | Уточнение отсутствующей даты оплаты и нулевое исправление после исключения возврата | P2 | ✅ pass |
| E9 | Восстановление исходных отчётов после исключения последнего возврата (SC-008) | P1 | ✅ pass |
| E10 | Блокировка суммы распределения при двух допустимых по отдельности долях | P1 | ✅ pass |
| E11 | Повтор сохранения после потерянного HTTP-ответа от реально выполненной операции | P1 | ✅ pass |

## Соответствие приёмочным историям и границам

| Спецификация | Проверки |
|---|---|
| US1.1–4 | P1.1, P1.2, P1.3, P1.4 |
| US1.5–7 | P1.5, P1.6, E10, E11, P1.7, E4 |
| US1.8–9 | P1.8, R5.3, E6 |
| US1.10–14 | P1.10, P1.11, P1.12, P1.13, P1.14 |
| US2.1–2 | R5.4, P1.15 |
| US2.3–4 | P1.18, P1.20, P1.21 |
| US2.5–7 | R5.4, P1.16, P1.17, E9 |
| US2.8–10 | P1.3, P1.18, P1.19 |
| US3.1–4 | T1, T2, T3, T4, R5.2 |
| US4.1–4 | P2.1, P2.2, P2.3, P2.4, E7, E8 |
| US4.5–10 | P2.5, P2.6, P2.7, P2.8, P2.9, P2.10, E2, E5 |
| Edge cases | P1.6, P1.11, E1, P1.1, P1.3, E4, P1.14, P1.5, E11, E3, P2.9, E5, P1.4 |

## Результаты отдельных проверок

### R5.1 — Оформление ошибки в сумме возврата и редактирования

**Шаги**

1. Создать поступление 2 000 ₽ за уроки 20 и 22 декабря (1 200/800) из истории.
2. Открыть возврат, ввести 1 200,01 ₽ в первую долю, проверить фокус, потерю фокуса и hover, исправить на 100+400 при общей сумме 500.
3. Вернуть 300 ₽ из отдельной оплаты 1 000 ₽ за 24 декабря, открыть редактирование исходной оплаты, ввести 1000,001, проверить три состояния, вернуть 1000, сохранить.

**Ожидание.** Красная рамка сохраняется, предупреждение конкретно, сохранение блокируется и восстанавливается после исправления.

**Реальность.** Обе рамки rgb(211,47,47) и aria-invalid=true в фокусе, вне фокуса и hover. Тексты предупреждений корректны, исправление возвращает обычную рамку и активную кнопку. Групповое поступление и отдельный возврат успешно сохранены UI.

**Network.** POST /api/payment-receipts → 200 (×1) · POST /api/payment-receipts/refunds → 200 (×1) · PATCH /api/payment-receipts/:id → 200 (×1).

**Кадры**

[01-group-record-before.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/01-group-record-before.png) · [02-group-recorded.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/02-group-recorded.png) · [03-refund-invalid-focus.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/03-refund-invalid-focus.png) · [04-refund-invalid-blur.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/04-refund-invalid-blur.png) · [05-refund-invalid-hover.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/05-refund-invalid-hover.png) · [06-refund-invalid-corrected.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/06-refund-invalid-corrected.png) · [07-standalone-refund-confirmed.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/07-standalone-refund-confirmed.png) · [08-receipt-edit-invalid-focus.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/08-receipt-edit-invalid-focus.png) · [09-receipt-edit-invalid-blur.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/09-receipt-edit-invalid-blur.png) · [10-receipt-edit-invalid-hover.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/10-receipt-edit-invalid-hover.png) · [11-receipt-edit-corrected.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/11-receipt-edit-corrected.png)

### R5.2 — Налоговый режим ученика после возврата отдельной оплаты

**Шаги**

1. У Галины Групповой после записей R5.1 открыть карточку ученика, выбрать Без налога.
2. Включить применение к существующим и оплаченным урокам, вкладка Прошедшие.
3. Навести на три суммы, отметить Все даты.

**Ожидание.** Подсказка отдельной оплаты Уже оплачен, общей оплаты Доля общего перевода, затронуты 2 поступления.

**Реальность.** В DOM на наведённых суммах 1 000, 1 200 и 800 ₽ атрибуты title соответственно Уже оплачен, Доля общего перевода, Доля общего перевода. Итог 3 выбрано, 3 изменятся, 2 затронутых поступления. Изменение правила отменено.

**Кадры**

[12-tax-preview-1000.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/12-tax-preview-1000.png) · [13-tax-preview-1200.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/13-tax-preview-1200.png) · [14-tax-preview-800.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/14-tax-preview-800.png) · [15-tax-preview-three-lessons.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/15-tax-preview-three-lessons.png)

### R5.3 — Действия и распределение в окнах возврата на телефоне

**Шаги**

1. Открыть возврат общей оплаты 2 000 ₽ в истории на 1280×900, изменить сумму и доли, нажать Весь остаток.
2. Повторить на 320×667, открыть возврат из первого урока и распределение.
3. Открыть будущий оплаченный урок ученицы с кабинетом, вернуть 300 ₽, открыть детали и отмену, выбрать Оставить 700 ₽, вернуться Назад.

**Ожидание.** Компактный Весь остаток, заполнение всех долей, доступные действия и отсутствие горизонтальной прокрутки.

**Реальность.** В обоих размерах полная сумма 2 000, доли 1 200/800. Ширина/scrollWidth формы 520/520 и 296/296; распределение из урока и отмена 296/296. Видны и кликабельны шесть действий урока, детали и оба варианта отмены, снимки визуально подтверждают отсутствие горизонтального обрезания. Остаток 700 ₽, получатель 03.01.2027 в 12:00. Отмена урока не подтверждалась.

**Network.** POST /api/payment-receipts/refunds → 200 (×1).

**Кадры**

[16-group-entire-balance-desktop.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/16-group-entire-balance-desktop.png) · [17-group-entire-balance-mobile.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/17-group-entire-balance-mobile.png) · [18-group-lesson-distribution-mobile.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/18-group-lesson-distribution-mobile.png) · [19-mobile-paid-lesson-actions.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/19-mobile-paid-lesson-actions.png) · [20-mobile-paid-lesson-refund.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/20-mobile-paid-lesson-refund.png) · [21-mobile-payment-details.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/21-mobile-payment-details.png) · [22-mobile-cancel-choice.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/22-mobile-cancel-choice.png) · [23-mobile-cancel-choice-selected.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/23-mobile-cancel-choice-selected.png)

### R5.4 — Суммы отдельных финансовых карточек по датам движения

**Шаги**

1. У отдельного репетитора с единственным проведённым уроком 25 ноября за 1 000 ₽ открыть ноябрьскую историю, записать возврат 300 ₽ от 5 декабря.
2. Сравнить Сводку ноября, декабря, обоих месяцев.
3. На отдельном авансе за будущий урок 4 января записать возврат 300 ₽ от 5 декабря и переключить месяцы.

**Ожидание.** Поступления, возвраты, после возвратов, заработок, средний урок и потенциальный доход соответствуют FR-007, FR-019, FR-020, SC-008. Предоплата независима от периода.

**Реальность.** В порядке Поступления/Возвраты/После возвратов/Заработок/Средний урок/Потенциальный доход: ноябрь 1000/0/1000/1000/1000/1000 ₽, декабрь 0/300/−300/−300/0/−300 ₽, оба 1000/300/700/700/700/700 ₽. Возврат записан через UI, ноябрьская история сохраняет период, налог 28 ₽ вместо 40 ₽. Во втором аккаунте Предоплата 700 ₽ и Заработок 0 ₽ в декабре, Предоплата 700 ₽ в ноябре.

**Network.** POST /api/payment-receipts/refunds → 200 (×2).

**Кадры**

[24-november-refund-december-date.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/24-november-refund-december-date.png) · [25-november-history-after-refund.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/25-november-history-after-refund.png) · [26-november-summary.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/26-november-summary.png) · [27-december-summary.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/27-december-summary.png) · [28-combined-summary.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/28-combined-summary.png) · [29-advance-november-refund-outside-period.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/29-advance-november-refund-outside-period.png) · [30-advance-prepaid-november.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/30-advance-prepaid-november.png) · [31-advance-prepaid-december.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/31-advance-prepaid-december.png)

### P1.1 — Полный возврат отдельной оплаты из истории на телефоне

**Шаги**

1. Выбрать декабрьскую историю у репетитора single на 375×812.
2. Открыть Возврат у оплаты 1 000 ₽ Фаины Полной от 15 декабря.
3. Подтвердить 1 000 ₽, открыть строку исходной оплаты.

**Ожидание.** Исходная сумма/дата сохраняются, отдельная строка −1 000 ₽ за 27 декабря, остаток 0 ₽, нет нового действия, исходная строка открывает урок.

**Реальность.** В истории исходная оплата +1 000 ₽, Возвращено 1 000 ₽ и Остаток 0 ₽, отдельная строка −1 000 ₽ в дне возврата. Карточка строки открыла завершённый урок с остатком 0 ₽, кнопки Возврат нет. Строка возврата при прокрутке занимает x=45..330 при ширине 375.

**Network.** POST /api/payment-receipts/refunds → 200 (×1).

**Кадры**

[32-full-refund-from-history-mobile.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/32-full-refund-from-history-mobile.png) · [33-full-refund-history-mobile.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/33-full-refund-history-mobile.png) · [34-full-refund-lesson-zero-balance.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/34-full-refund-lesson-zero-balance.png) · [35-negative-row-full-refund.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/35-negative-row-full-refund.png)

### P1.8 — Возврат из просмотра урока в двух режимах списка (US1.8–9)

**Шаги**

1. В режиме Постранично открыть урок Павла Частичного от 16 декабря, открыть возврат на 1000, закрыть без сохранения.
2. Открыть снова, записать 300 ₽, проверить уведомление, остаток и повторное предложение 700 ₽, закрыть урок.
3. В режиме Понедельно перейти на неделю 14–20 декабря, открыть тот же урок и возврат, закрыть оба окна.

**Ожидание.** На карточке нет кнопки возврата; в просмотре предложен остаток, после закрытия без сохранения деньги не меняются, подтверждение при записи, список и неделя сохраняются.

**Реальность.** В обоих режимах Возврат открывается только из Урока, сначала 1000, после записи 700 ₽. Подтверждение Записан возврат 300 ₽ от 27.12.2026 и остаток 700. После закрытия desktop scrollY=1417 до и после. Клавиатурный фокус знака ! показал 700, не открыл окно. Неделя 14–20 декабря после закрытия сохранена.

**Network.** POST /api/payment-receipts/refunds → 200 (×1).

**Кадры**

[36-partial-refund-from-lesson.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/36-partial-refund-from-lesson.png) · [37-lesson-hint-keyboard.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/37-lesson-hint-keyboard.png) · [38-weekly-lesson-refund.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/38-weekly-lesson-refund.png) · [39-weekly-position-restored.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/39-weekly-position-restored.png)

### P1.2 — Два частичных возврата с копейками и предел остатка

**Шаги**

1. После возврата Павла Частичного 300 ₽ открыть его оплату 1 000 ₽ в истории.
2. Записать ещё 200,01 ₽, открыть новый возврат и ввести 500 ₽.

**Ожидание.** Две записи, остаток 499,99 ₽, возврат 500 ₽ отклонён.

**Реальность.** На исходной оплате две записи −300 и −200,01, Возвращено 500,01 ₽, Остаток 499,99 ₽. Новая форма предложила 499,99, при вводе 500 показано Максимум 499,99 ₽, сохранение недоступно.

**Network.** POST /api/payment-receipts/refunds → 200 (×1).

**Кадры**

[40-partial-refund-two-movements.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/40-partial-refund-two-movements.png) · [41-refund-over-balance.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/41-refund-over-balance.png)

### P1.6 — Неверные суммы, даты, предел доли и минимальная копейка

**Шаги**

1. У Павла с остатком 499,99 ₽ вводить 0, −1, 1,001 и 500 ₽; затем 0,01 ₽ с датами 28 и 15 декабря.
2. Указать дату поступления 16 декабря и сохранить 0,01 ₽.
3. Проверки распределения с превышением доли и несовпадающей суммой выполнены в R5.1.

**Ожидание.** Недопустимые поля блокируют сохранение с конкретным пояснением, минимальный возврат 0,01 ₽ в день оплаты допустим.

**Реальность.** Первые шесть комбинаций заблокированы; подсказки Укажите сумму от 0,01 ₽ с точностью до копейки, Максимум 499,99 ₽, С 16.12.2026 по сегодня. С даты 16 декабря зарегистрировано −0,01 ₽, остаток 499,98 ₽. R5.1 подтверждает ошибку распределения и восстановление сохранения при равенстве суммы.

**Network.** POST /api/payment-receipts/refunds → 200 (×1).

**Кадры**

[42-invalid-amount-0.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/42-invalid-amount-0.png) · [43-invalid-amount-1-negative.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/43-invalid-amount-1-negative.png) · [44-invalid-amount-1001.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/44-invalid-amount-1001.png) · [45-invalid-amount-500.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/45-invalid-amount-500.png) · [46-invalid-refund-date-2026-12-28.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/46-invalid-refund-date-2026-12-28.png) · [47-invalid-refund-date-2026-12-15.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/47-invalid-refund-date-2026-12-15.png) · [48-minimum-kopeck-refund.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/48-minimum-kopeck-refund.png)

### P1.11 — Доступность возврата в зависимости от остатка, цены, статуса, даты

**Шаги**

1. Открыть по очереди завершённый урок с нулевой полученной суммой, неоплаченный, полностью возвращённый, недоплату и переплату, старую оплату без даты.
2. На вкладке Отмененные открыть бесплатный урок с остатком 500 ₽; на Запланированные старую оплату без даты с будущим днём.

**Ожидание.** Кнопка только при положительном остатке; цена 0 и отмена не блокируют; старая оплата показывает день из истории; будущая требует уточнения.

**Реальность.** В первых трёх уроках 0 кнопок, у недо/переплаты и старой оплаты 1. Старая оплата предложила 1000 и день 21.12, указала отсутствие даты. Отменённый урок с ценой 0 предложил 500 ₽. Будущий без даты предложил 1000, день 02.01.2027, предупреждение Сначала уточните дату оплаты, Сохранить недоступно. Будущий с явной датой успешно возвращён в R5.3.

**Кадры**

[49-refund-availability-zero.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/49-refund-availability-zero.png) · [50-refund-availability-unpaid.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/50-refund-availability-unpaid.png) · [51-refund-availability-full.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/51-refund-availability-full.png) · [52-refund-availability-under.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/52-refund-availability-under.png) · [53-refund-availability-over.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/53-refund-availability-over.png) · [54-refund-availability-obsolete.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/54-refund-availability-obsolete.png) · [55-refund-available-obsolete.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/55-refund-available-obsolete.png) · [56-refund-zero-price-cancelled.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/56-refund-zero-price-cancelled.png) · [57-future-legacy-date-requires-correction.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/57-future-legacy-date-requires-correction.png)

### P1.12 — Подсказки о фактически зачтённых суммах на карточке урока

**Шаги**

1. В режиме Постранично на desktop навести знак ! у недоплаты 700, переплаты 1200 и полностью возвращённой оплаты 0, проверить отсутствие открытого окна.
2. Вернуть 200 ₽ из переплаты 1200, сверить карточку с зачётом ровно 1000 и неоплаченную карточку.
3. В touch-контексте 375×812 коснуться ! у недоплаты.

**Ожидание.** Подсказки точны, не открывают урок и не меняют оплату; при точном зачёте и неоплаченном уроке знак отсутствует.

**Реальность.** В подсказках по hover 700, 1200 и 0 ₽; фокус с клавиатуры 700 ₽ проверен в P1.8. После возврата 200 ₽ урок с ценой 1000 показал остаток 1000 и знак исчез; у неоплаченного знака нет. Касание показало Стоимость урока 1000 / Получено 700, открытых диалогов 0. На мобильном отдельно появился прежний tooltip Оплачено, без изменения статуса.

**Network.** POST /api/payment-receipts/refunds → 200 (×1).

**Кадры**

[58-hint-hover-under.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/58-hint-hover-under.png) · [59-hint-hover-over.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/59-hint-hover-over.png) · [60-hint-hover-full.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/60-hint-hover-full.png) · [61-hint-exact-after-refund.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/61-hint-exact-after-refund.png) · [62-hint-touch-under.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/62-hint-touch-under.png)

### P1.10 — Полный возврат второй доли и исключение ошибочного возврата

**Шаги**

1. Открыть физику от 22 декабря у общей оплаты 2 000, вернуть предложенные 800 ₽.
2. В истории открыть строку −800, проверить остаток 1 200, выбрать Исключить запись и подтвердить.
3. Открыть второй урок заново и возврат.

**Ожидание.** Второй урок больше не может возвращать, первый сохраняет 1200; исключение восстанавливает вторую долю.

**Реальность.** В уроке физики получено 800, возвращено 800, Осталось 0 ₽, кнопки Возврат нет. Детали одного движения −800 показывают Можно вернуть 1200, подтверждение исключения предупреждает о пересчёте, после успеха Можно вернуть 2000. Форма второго урока снова предлагает 800 ₽.

**Network.** POST /api/payment-receipts/refunds → 200 (×1) · POST /api/payment-receipts/:id/refunds/:id/void → 200 (×1).

**Кадры**

[63-second-share-returned.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/63-second-share-returned.png) · [64-group-other-share-remains.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/64-group-other-share-remains.png) · [65-refund-exclusion-confirmation.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/65-refund-exclusion-confirmation.png) · [66-refund-excluded.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/66-refund-excluded.png) · [67-second-share-restored.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/67-second-share-restored.png)

### P1.13 — Перераспределение частичного возврата из окна первого урока

**Шаги**

1. Открыть математику 20 декабря с долей 1 200 ₽, ввести 500 ₽, нажать Распределить по урокам.
2. Проверить 500+0, изменить на 100+400, сохранить.
3. Вернуться в историю, открыть детали исходного поступления.

**Ожидание.** Предварительные остатки 700/800, затем 1100/400; одно движение −500, исходные доли 1200/800 сохранены.

**Реальность.** В форме значения 500/0 и остатки 700/800; после перераспределения 100/400, остатки 1100/400, ровно 500. В уроке подтверждение 500 ₽, за этот урок 100 ₽, Осталось 1100. Детали поступления 2000, исходные доли 1200/800, Возвращено 500, Остаток 1500 и одна запись −500.

**Network.** POST /api/payment-receipts/refunds → 200 (×1).

**Кадры**

[68-group-lesson-default-allocation.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/68-group-lesson-default-allocation.png) · [69-group-lesson-redistributed.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/69-group-lesson-redistributed.png) · [70-group-lesson-redistribution-saved.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/70-group-lesson-redistribution-saved.png) · [71-group-receipt-original-shares.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/71-group-receipt-original-shares.png)

### P1.14 — Повторный возврат из истории с ограничением второй доли

**Шаги**

1. Из деталей той же оплаты с предыдущим возвратом 500 ₽ открыть Возврат.
2. Ввести общую сумму 500, распределить 0+500, затем 500+0, сохранить.

**Ожидание.** Начальное предложение 1500, доли 1100/400; превысить 400 второй доли нельзя; сохраняются остатки 600/400 и предыдущий возврат.

**Реальность.** В форме предложено 1500, поля 1100 и 400. Распределение 0+500 заблокировано конкретным предупреждением. При 500+0 остатки 600/400, кнопка доступна. Подтверждение второго возврата 500 ₽, детали содержат две отдельные записи −500 за 27 декабря, общая оплата 2000 и доли 1200/800 неизменны, остаток 1000 ₽.

**Network.** POST /api/payment-receipts/refunds → 200 (×1).

**Кадры**

[72-group-history-second-share-invalid.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/72-group-history-second-share-invalid.png) · [73-group-history-second-return-valid.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/73-group-history-second-return-valid.png) · [74-group-history-two-refunds.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/74-group-history-two-refunds.png)

### P1.3 — Возврат общей оплаты с удалённой долей и денежная сводка (US1.3, US2.8)

**Шаги**

1. У отдельного репетитора открыть подготовленное поступление 2 000 ₽ от 12 декабря, доли 1 200 живой урок 11 декабря и 800 удалённый 10 декабря.
2. В форме задать 1100, распределить 800 удалённой доле и 300 живой, сохранить.
3. Открыть историю, детали возврата и Сводку; снова форму возврата.

**Ожидание.** Одно движение −1100, детали обеих долей и пометка удаления, остатки 900/0, удалённая доля больше не допускает возврат; сводка Возвраты 1100, Заработок/Средний/Потенциальный 900.

**Реальность.** В форме видно Урок удалён и доступно 800, после распределения останется 0/900. Детали одного возврата −1 100 ₽ содержат удалённую долю 800 и живую 300, исходное 2 000, Можно вернуть 900. Сводка 2000 поступления, 1100 возвраты, 900 после, заработок, средний и потенциал 900 ₽, проведён 1 урок. При повторном возврате поле удалённой доли disabled=0, живое 900.

**Network.** POST /api/payment-receipts/refunds → 200 (×1).

**Кадры**

[75-deleted-share-distribution.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/75-deleted-share-distribution.png) · [76-deleted-share-refund-details.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/76-deleted-share-refund-details.png) · [77-deleted-share-summary.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/77-deleted-share-summary.png) · [78-deleted-share-zero-disabled.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/78-deleted-share-zero-disabled.png)

### P1.4 — Полные возвраты за удалённый урок, полностью удалённую группу и ученика

**Шаги**

1. У подготовленных трёх поступлений 1000, 2000, 500 ₽ открыть детали из истории.
2. Подтвердить по одному полному возврату, в групповой форме оставить предложенные 1200+800.
3. Открыть три отрицательные строки и проверить исходные оплаты.

**Ожидание.** Три самостоятельных движения, даты и суммы источников сохранены, остатки нулевые, у группы подтверждение сразу за все доли.

**Реальность.** В форме отдельного удалённого урока 1000, группы оба Урок удалён и 1200+800, удалённого ученика 500. В деталях возвратов дата источника 05.12/06.12/08.12 и сумма 1000/2000/500, остаток 0; группа содержит обе удалённые доли. Итог истории 3 поступления 3500, 3 возврата 3500, После возвратов 0 ₽.

**Network.** POST /api/payment-receipts/refunds → 200 (×3).

**Кадры**

[79-all-deleted-single-form.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/79-all-deleted-single-form.png) · [80-all-deleted-group-form.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/80-all-deleted-group-form.png) · [81-all-deleted-student-form.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/81-all-deleted-student-form.png) · [82-deleted-origin-1000.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/82-deleted-origin-1000.png) · [83-deleted-origin-2000.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/83-deleted-origin-2000.png) · [84-deleted-origin-500.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/84-deleted-origin-500.png)

### P1.5 — Конкурентные возвраты, устаревшие данные и повтор подтверждения

**Шаги**

1. Для отдельной оплаты 1000 с подготовленным возвратом 500 открыть форму из урока и из истории в двух контекстах с одной авторизацией.
2. В обоих ввести 300 ₽, почти одновременно нажать Сохранить.
3. Во второй форме с обновлённым остатком выбрать 1 ₽, дважды нажать; дополнительно повторить точное тело и ключ успешного запроса через браузерный HTTP-контекст, открыть историю.

**Ожидание.** Только один из двух возвратов 300, отказ объяснён и остаток 200; повтор успешного подтверждения идемпотентен.

**Реальность.** В форме урока подтверждён 300 ₽ и остаток 200; во второй форме предупреждение Данные об оплате изменились. Обновите данные и повторите действие, Можно вернуть 200 и поле 200. Новый возврат 1 ₽ и его HTTP replay вернули 200, история содержит исходные 500, одну запись 300 и одну 1, всего 801 ₽, остаток 199. Контексты независимые, авторизация скопирована из реально выполненного логина.

**Network.** POST /api/payment-receipts/refunds → 200 (×2) · POST /api/payment-receipts/refunds → 409 (×1).

**Кадры**

[85-race-before-lesson.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/85-race-before-lesson.png) · [86-race-before-history.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/86-race-before-history.png) · [87-race-result-lesson.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/87-race-result-lesson.png) · [88-race-result-history.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/88-race-result-history.png) · [89-race-replayed-one-record.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/89-race-replayed-one-record.png)

### P1.7 — Изоляция чужих поступлений и роли преподавателя/ученика

**Шаги**

1. Во втором репетиторе stats открыть свою историю, запросить чужое поступление и повторить чужую команду возврата по ID из P1.5 через его браузерный HTTP-контекст.
2. В анонимном контексте открыть /reports, проверить GET и POST.
3. Войти учеником Марины Мобильной, открыть /reports, проверить GET и POST с токеном ученического сеанса.

**Ожидание.** Чужой репетитор не видит и не меняет чужую оплату, аноним и ученик не получают доступ к отчётам и возврату.

**Реальность.** В истории другого репетитора только свои данные. GET и POST чужого поступления 404 Поступление не найдено. Аноним /reports → /login, GET/POST 401 Токен доступа обязателен. Ученик вошёл в Кабинет ученика / Расписание, /reports → /login без вкладки истории; GET/POST 401 Недействительный или истекший токен. Проверки HTTP дополняют реальные входы и переходы; токены не сохранялись в отчёте.

**Кадры**

[90-other-tutor-own-history.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/90-other-tutor-own-history.png) · [91-anonymous-reports-blocked.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/91-anonymous-reports-blocked.png) · [92-student-cabinet.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/92-student-cabinet.png) · [93-student-reports-blocked.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/93-student-reports-blocked.png) · [94-student-cabinet-loaded.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/94-student-cabinet-loaded.png)

### P1.15 — Декабрьская история, открытие исходной оплаты вне периода и мобильная читаемость (US2.1–2)

**Шаги**

1. Выбрать только декабрь у stats (единственная оплата в ноябре, возврат 300 от 5 декабря), уменьшить экран до 375×812.
2. Открыть отрицательную строку, затем исходное поступление, закрыть.
3. Сравнить общий период с ноябрём из R5.4 и сводкой.

**Ожидание.** Месяц с одними возвратами не пуст; строка −300 и назначение помещаются, исходная дата/сумма, период и позиция сохранены, итоги истории и сводки одинаковы.

**Реальность.** В декабре 0 поступлений и 1 возврат 300, После возвратов −300, строка x45..330 при ширине375. Детали 05.12 −300, исходное 25.11 1000, остаток 700. После закрытия scrollY 187 до/после и декабрьский итог прежний. Общий период 1000/300/700, налог28; ноябрь 1000/0/1000 по R5.4. Карточка Заработок декабря поясняет минус от прошлых уроков.

**Кадры**

[95-december-only-refund-mobile.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/95-december-only-refund-mobile.png) · [96-cross-month-refund-mobile.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/96-cross-month-refund-mobile.png) · [97-cross-month-source-mobile.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/97-cross-month-source-mobile.png) · [98-combined-history-mobile.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/98-combined-history-mobile.png)

### P1.17 — Полный возврат остатка проведённого урока и пересчёт трёх периодов (US2.7)

**Шаги**

1. У stats в истории обоих месяцев открыть ноябрьскую оплату 1000, вернуть предложенные оставшиеся 700 ₽ текущей декабрьской датой.
2. Проверить сводку обоих месяцев, декабря, ноября.

**Ожидание.** В декабре возвраты1000, после−1000, заработок−1000; в ноябре заработок1000; за оба после0, заработок0. Исходный урок остаётся проведённым.

**Реальность.** В истории за оба месяца 1 поступление 1000, 2 возврата 1000, после0, налог0. В Сводке ноябрь 1000/0/1000/1000, декабрь 0/1000/−1000/−1000, оба 1000/1000/0/0 (Поступления/Возвраты/После/Заработок). Средний и потенциальный 1000/1000, 0/−1000, 0/0 соответственно.

**Network.** POST /api/payment-receipts/refunds → 200 (×1).

**Кадры**

[99-completed-lesson-full-refund-history.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/99-completed-lesson-full-refund-history.png) · [100-full-refund-combined-summary.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/100-full-refund-combined-summary.png) · [101-full-refund-december-summary.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/101-full-refund-december-summary.png) · [102-full-refund-november-summary.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/102-full-refund-november-summary.png)

### P1.16 — Возврат аванса, предоплата и фильтр валовых оплат (US2.5–6)

**Шаги**

1. В отдельном аккаунте advance использовать частичный возврат 300 ₽ от 5 декабря из ноябрьского аванса за будущий урок 4 января (R5.4).
2. Вернуть оставшиеся 700 ₽, проверить Предоплату, исключить последний возврат.
3. Открыть список уроков, в фильтре Оплата выбрать Пр. месяц.

**Ожидание.** Ноябрьская история показывает возврат у источника, но Возвращено за ноябрь 0; предоплата700 для любого периода, после полного0, после исключения700; заработок авансом не уменьшается; фильтр показывает валовые1000 и 1 урок.

**Реальность.** В R5.4 подтверждение от 05.12, ноябрьская история 1000/0/1000, у источника Возвращено 300, предоплата 700 в ноябре и декабре, Заработок декабря 0. После возврата остатка Предоплата 0, после исключения 700 ₽. Фильтр оплаты 01–30.11 показывает Оплачено за период 1 000 ₽, 1 уроков и карточку будущего урока с датой оплаты 25.11.

**Network.** POST /api/payment-receipts/refunds → 200 (×1) · POST /api/payment-receipts/:id/refunds/:id/void → 200 (×1).

**Кадры**

[103-advance-full-refund.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/103-advance-full-refund.png) · [104-refund-exclusion-confirmation.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/104-refund-exclusion-confirmation.png) · [105-refund-excluded.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/105-refund-excluded.png) · [106-advance-prepaid-restored.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/106-advance-prepaid-restored.png) · [107-advance-payment-date-filter-gross.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/107-advance-payment-date-filter-gross.png)

### P1.18 — Смешанный день и средний урок при возврате за прошлый месяц (US2.3, US2.9)

**Шаги**

1. У mixedStats открыть декабрьскую историю с поступлением 800 ₽ за декабрьский урок и возвратом 300 за ноябрьский урок в тот же день 05.12.
2. Открыть Сводку.

**Ожидание.** Два движения со знаками, итог дня 500, счётчик одного поступления; заработок и потенциальный доход 500, средний урок 800.

**Реальность.** В истории 5 декабря видно +800, −300, итог 500 ₽; 1 поступление и 1 возврат. В сводке Поступления 800, Возвраты 300, После возвратов, Заработок и Потенциальный доход по 500 ₽, Средний урок 800 ₽. Для смешанного дня использованы числа US2.9 (800/300 вместо 700/200), итог и счётчики соответствуют US2.3.

**Кадры**

[108-mixed-day-net-history.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/108-mixed-day-net-history.png) · [109-mixed-month-average-and-earnings.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/109-mixed-month-average-and-earnings.png)

### P1.19 — Возврат аванса до проведённого урока (разные месяцы)

**Шаги**

1. У advanceBefore подготовлены оплата 1000 от 10 ноября, возврат 300 от 20 ноября, урок проведён 10 декабря.
2. Открыть Сводку ноября, декабря, обоих месяцев.

**Ожидание.** Ноябрь денежный итог700, заработок0; декабрь денежный итог0, заработок700; оба итога700.

**Реальность.** В ноябре Поступления1000, Возвраты300, После700, Заработок0; в декабре 0/0/0/700; оба 1000/300/700/700. Средний урок декабря и обоих периодов 700 ₽. Все суммы считаны из карточек живой Сводки.

**Кадры**

[110-refund-before-lesson-november.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/110-refund-before-lesson-november.png) · [111-refund-before-lesson-december.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/111-refund-before-lesson-december.png) · [112-refund-before-lesson-combined.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/112-refund-before-lesson-combined.png)

### P1.20 — Возврат в последний календарный день месяца

**Шаги**

1. У advanceBefore открыть ноябрьскую оплату и записать 1 ₽ с датой 30.11.2026 в часовом поясе отчёта Europe/Moscow.
2. Проверить ноябрь, затем декабрь.

**Ожидание.** Возврат за последний день входит только в первый месяц, при отсутствии движений соседний месяц пуст.

**Реальность.** В ноябре отдельный день 30 ноября и одно движение −1 ₽, суммарные возвраты 301 и после699. Декабрьская история показывает За этот период нет оплат и возвратов, повторной строки нет.

**Network.** POST /api/payment-receipts/refunds → 200 (×1).

**Кадры**

[113-last-day-november-refund.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/113-last-day-november-refund.png) · [114-next-month-no-boundary-refund.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/114-next-month-no-boundary-refund.png)

### P1.21 — Пагинация периода только с возвратами и сохранение глубины загрузки

**Шаги**

1. Подготовлено отдельное октябрьское поступление 3000 ₽ с 53 возвратами по 20 ₽ в декабре, открыть декабрьскую историю.
2. Нажать Показать ещё (осталось 4), прокрутить к последней строке, открыть детали и исходную оплату за другой месяц, закрыть.

**Ожидание.** Итог включает все53 до загрузки; кнопка загружает оставшиеся только возвраты; источник доступен, глубина и прокрутка сохранены.

**Реальность.** До загрузки видны49 строк целых дней, итог 0 поступлений/53 возврата 1060/после−1060, Показать ещё осталось4. После клика 53 строки, кнопки больше нет, итог прежний. Из последней строки открыт источник 01.10.2026 3000 ₽; после закрытия 53 строки, scrollY=5508 до и после. Налоговые показатели скрыты у аккаунта с выключенным налогом.

**Кадры**

[115-refund-only-page-one.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/115-refund-only-page-one.png) · [116-refund-only-page-more.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/116-refund-only-page-more.png) · [117-refund-only-page-last.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/117-refund-only-page-last.png) · [118-paging-outside-period-source.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/118-paging-outside-period-source.png)

### P2.5 — Отмена будущего урока с оставлением остатка

**Шаги**

1. У cancelstay оплату1000 от 21 декабря за урок 29 декабря частично вернуть на 300 ₽.
2. В окне урока нажать Отменить, выбрать Оставить 700 за этим уроком, подтвердить.
3. Открыть отменённый и будущий урок-получатель, проверить сводку и историю.

**Ожидание.** До подтверждения сумма700 и получатель 03.01.2027 12:00; остаток остаётся у отменённого, следующий неоплачен, предоплата0 и два исходных денежных движения.

**Реальность.** В форме доступны оба варианта, без выбора Отменить урок disabled. После оставления урок Отменен, Осталось за урок 700 и Возврат доступен; следующий 3 января Не оплачено, Возврат нет. Предоплата0, история +1000 от21.12, −300 от27.12, остаток700 и действие Возврат. Дат и сумм движения не изменилось.

**Network.** POST /api/payment-receipts/refunds → 200 (×1) · PUT /api/lessons/:id → 200 (×1).

**Кадры**

[119-cancelstay-choice.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/119-cancelstay-choice.png) · [120-cancelstay-after-cancel.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/120-cancelstay-after-cancel.png) · [121-cancelstay-original-cancelled.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/121-cancelstay-original-cancelled.png) · [122-cancelstay-candidate-lesson.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/122-cancelstay-candidate-lesson.png) · [123-cancelstay-prepaid.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/123-cancelstay-prepaid.png) · [124-cancelstay-history.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/124-cancelstay-history.png)

### P2.6 — Отмена будущего урока с переносом остатка и дальнейший заработок

**Шаги**

1. У canceltransfer вернуть 300 из 1000, при отмене урока 29 декабря выбрать Перенести 700 на 3 января.
2. Открыть отменённый и получателя, проверить историю и предоплату.
3. Через обычное Редактировать урок изменить время получателя на уже прошедшее 27.12 12–13, подтвердить автоматический статус Завершён; проверить заработок, затем записать ещё 200 ₽ и повторить сводку.

**Ожидание.** Исходный урок без возврата, получатель оплачен с остатком 700, Предоплата700, история +1000 и −300 без новых движений; после проведения заработок700, после ещё 200 —500.

**Реальность.** В отменённом уроке Возврат отсутствует и отметка снята, в получателе Получено1000 / Возвращено300 / Осталось700 и действие доступно. История сохранила +1000 от21.12, −300 от27.12, источник открывает получателя; Предоплата700. Для продолжения использован обычный пользовательский редактор даты, предупреждение будущего статуса Завершён подтверждено; после обновления заработок700, средний700, предоплата0. Дополнительный возврат 200 через историю в тот же календарный день уменьшил заработок до500. Естественное наступление даты 03.01 и отдельный более поздний календарный день возврата после переноса не моделировались.

**Network.** POST /api/payment-receipts/refunds → 200 (×2) · PUT /api/lessons/:id → 200 (×2).

**Кадры**

[125-canceltransfer-choice.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/125-canceltransfer-choice.png) · [126-canceltransfer-after-cancel.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/126-canceltransfer-after-cancel.png) · [127-canceltransfer-original-cancelled.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/127-canceltransfer-original-cancelled.png) · [128-canceltransfer-candidate-lesson.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/128-canceltransfer-candidate-lesson.png) · [129-canceltransfer-prepaid.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/129-canceltransfer-prepaid.png) · [130-canceltransfer-history.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/130-canceltransfer-history.png) · [131-transfer-recipient-edit.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/131-transfer-recipient-edit.png) · [132-transfer-recipient-time-edit.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/132-transfer-recipient-time-edit.png) · [133-transfer-completed-700.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/133-transfer-completed-700.png) · [134-transfer-after-additional-200.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/134-transfer-after-additional-200.png)

### P2.7 — Отмена без получателя и после полного возврата

**Шаги**

1. У cancelnoTarget вернуть 300 из 1000, открыть отмену без следующего урока и подтвердить.
2. У cancelfull вернуть полностью 1000 при присутствующем следующем уроке, открыть отмену, подтвердить, открыть список запланированных.

**Ожидание.** Без получателя 700 остаётся на отменённом; после полного возврата перенос недоступен даже при кандидате.

**Реальность.** В первом окне Подходящего урока нет. За отменённым уроком останется 700 ₽, после подтверждения статус Отменен, остаток700 и Возврат доступны. Во втором Вся сумма уже возвращена. Переносить нечего, остаток0, радиокнопок нет. После отмены исходная оплата с остатком0 сохранена, следующий урок 3.01 не оплачен.

**Network.** POST /api/payment-receipts/refunds → 200 (×2) · PUT /api/lessons/:id → 200 (×2).

**Кадры**

[135-cancelnoTarget-no-transfer.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/135-cancelnoTarget-no-transfer.png) · [136-cancel-no-target-result.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/136-cancel-no-target-result.png) · [137-cancelfull-no-transfer.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/137-cancelfull-no-transfer.png) · [138-cancel-full-refund-result.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/138-cancel-full-refund-result.png) · [139-cancel-full-next-unpaid.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/139-cancel-full-next-unpaid.png)

### P2.9 — Изменение остатка и кандидата между выбором и подтверждением отмены

**Шаги**

1. В первом окне cancelconflict вернуть 300, открыть отмену и выбрать перенос700.
2. Во втором отдельно авторизованном контексте вернуть ещё200, в первом подтвердить прежний выбор.
3. Выбрать перенос500; во втором окне оплатить будущего кандидата 1000; в первом повторно подтвердить прежний выбор, затем явную отмену с оставлением.

**Ожидание.** Устаревший выбор отклоняется без частичного переноса/отмены, показываются актуальный остаток или отсутствие получателя; нужна новая явная команда.

**Реальность.** Первая попытка показывает Проверьте остаток оплаты и подтвердите отмену урока, Возвращено500, Остаток500, обе радиокнопки сброшены и подтверждение disabled. После оплаты кандидата в другом окне — то же предупреждение и Подходящего урока нет. За отменённым уроком останется 500 ₽. Только новая команда отменяет урок, в нём сохранён остаток500; кандидат независимо оплачен датой27.12, лишнего переноса нет.

**Network.** POST /api/payment-receipts/refunds → 200 (×2) · PUT /api/lessons/:id → 409 (×2) · PUT /api/lessons/:id → 200 (×2).

**Кадры**

[140-cancel-conflict-before.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/140-cancel-conflict-before.png) · [141-cancel-conflict-second-refund.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/141-cancel-conflict-second-refund.png) · [142-cancel-conflict-updated.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/142-cancel-conflict-updated.png) · [143-cancel-candidate-paid-other-window.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/143-cancel-candidate-paid-other-window.png) · [144-cancel-candidate-vanished.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/144-cancel-candidate-vanished.png) · [145-cancel-conflict-confirmed-stay.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/145-cancel-conflict-confirmed-stay.png) · [146-cancel-conflict-candidate-paid-confirmed.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/146-cancel-conflict-candidate-paid-confirmed.png)

### E1 — Старая оплата без даты после переноса и пробный урок без ученика

**Шаги**

1. У Ирины Старой оплаченный урок 21 декабря без даты оплаты, записать100 ₽.
2. Через Перенести урок изменить дату завершённого занятия на 26.12, открыть историю и повторную форму.
3. У пробного урока без карточки ученика оплатой500 открыть возврат и записать100.

**Ожидание.** Дата учёта старой оплаты закрепляется на прежнем дне, пометка отсутствия даты сохраняется. Пробный сохраняет обозначение и допускает возврат.

**Реальность.** В истории Ирина остаётся в разделе Понедельник, 21 декабря, строка показывает урок 26 дек., дата оплаты не указана, возврат100 остаток900. Новая форма сообщает Оплата 21.12, Дата оплаты не указана. Показан день из истории. Пробный отображён с меткой Пробный урок, возврат100 подтверждён, остаток400. Будущий день старой оплаты блокируется в P1.11.

**Network.** POST /api/payment-receipts/refunds → 200 (×2) · PUT /api/lessons/:id → 200 (×1).

**Кадры**

[147-legacy-lesson-reschedule.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/147-legacy-lesson-reschedule.png) · [148-legacy-payment-date-preserved.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/148-legacy-payment-date-preserved.png) · [149-legacy-refund-date-retained.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/149-legacy-refund-date-retained.png) · [150-trial-refund.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/150-trial-refund.png)

### P2.10 — Автоматический перенос оплаты без возвратов и устаревшая форма возврата

**Шаги**

1. Открыть форму возврата200 за оплаченный первый урок cancellegacyTransfer, не сохранять.
2. Во втором контексте отменить этот урок по прежнему автоматическому сценарию переноса1000 на 3.01.
3. В первом сохранить устаревшую форму; проверить получателя и историю.

**Ожидание.** Перенос сохраняет прежние правила, возврат остался доступен только у получателя, старая форма не записывает возврат.

**Реальность.** В обычном окне отмены указан автоматический перенос1000 от21.12, подтверждён. Исходный урок Отменен без Возврат. В старой форме после попытки сохранения За этот урок можно вернуть 0 ₽, доступно только Закрыть. Получатель оплачен прежней датой21.12 и имеет Возврат. В истории одно поступление1000, 0 возвратов, итог1000.

**Network.** PUT /api/lessons/:id → 200 (×1) · POST /api/payment-receipts/refunds → 409 (×1).

**Кадры**

[151-legacy-transfer-stale-form.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/151-legacy-transfer-stale-form.png) · [152-legacy-transfer-confirmation.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/152-legacy-transfer-confirmation.png) · [153-legacy-transfer-original.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/153-legacy-transfer-original.png) · [154-legacy-transfer-old-refund-rejected.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/154-legacy-transfer-old-refund-rejected.png) · [155-legacy-transfer-recipient.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/155-legacy-transfer-recipient.png) · [156-legacy-transfer-history-unchanged.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/156-legacy-transfer-history-unchanged.png)

### T1 — Возврат всей оплаты по прежней налоговой ставке (US3.1)

**Шаги**

1. Сравнить ноябрьскую оплату 1000 по ставке4% и возвраты суммарно1000 в декабре, где ставка6%, из R5.4 и P1.17.
2. Открыть Сводку ноября, декабря, общий итог истории.

**Ожидание.** Налог 40 ₽ до возвратов, затем0 в ноябре, 0 в декабре и за оба месяца.

**Реальность.** В исходной ноябрьской истории (R5.4) 40 ₽ по ставке4%, после 300 сумма28. После полного возврата в истории обоих месяцев налог0 (P1.17), в Сводках ноября и декабря карточка Налоги0 ₽ с подписью Оценка с остатка оплат за период после всех возвратов. Дата возврата не дала отдельной налоговой поправки.

**Кадры**

[157-tax-full-refund-original-month.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/157-tax-full-refund-original-month.png)

### P2.1 — Исключение только ошибочного возврата и пересчёт истории, заработка, налога

**Шаги**

1. У stats исключить предыдущий тестовый возврат700, оставить действительный300, записать ошибочный200.
2. Проверить общий и декабрьский итог, открыть детали −200, начать исключение и выбрать Назад.
3. Повторить и подтвердить исключение, проверить три периода и налог.

**Ожидание.** До исключения общий заработок500, декабрь−500, налог20; отказ сохраняет обе записи. После исключения ноябрьский заработок1000, декабрь−300, общий700, налог28, остаток700.

**Реальность.** В форме исключения дата27.12, сумма200, исходное 25.11 1000, остаток после исключения700. После Назад в истории 2 возврата500. После подтверждения уведомление Из истории исключён возврат 200 ₽ от 27.12.2026. Сводка декабрь−300 и возвраты300, ноябрь1000/0, оба700/300; налог ноября и обоих28 вместо20.

**Network.** POST /api/payment-receipts/:id/refunds/:id/void → 200 (×2) · POST /api/payment-receipts/refunds → 200 (×1).

**Кадры**

[158-refund-exclusion-confirmation.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/158-refund-exclusion-confirmation.png) · [159-refund-excluded.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/159-refund-excluded.png) · [160-wrong-refund-before-exclusion.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/160-wrong-refund-before-exclusion.png) · [161-wrong-refund-december-before-exclusion.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/161-wrong-refund-december-before-exclusion.png) · [162-wrong-refund-confirmation.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/162-wrong-refund-confirmation.png) · [163-wrong-refund-cancel-exclusion.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/163-wrong-refund-cancel-exclusion.png) · [164-refund-exclusion-confirmation.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/164-refund-exclusion-confirmation.png) · [165-refund-excluded.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/165-refund-excluded.png) · [166-wrong-refund-december-after-exclusion.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/166-wrong-refund-december-after-exclusion.png) · [167-wrong-refund-november-after-exclusion.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/167-wrong-refund-november-after-exclusion.png) · [168-wrong-refund-combined-after-exclusion.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/168-wrong-refund-combined-after-exclusion.png)

### P2.2 — Исправление оплаты при действующих возвратах

**Шаги**

1. У stats после действительного возврата300 записать ещё100 (всего400), открыть исходную оплату1000.
2. В редакторе изменить Получено и долю на900 и сохранить, вновь открыть редактор.
3. Попробовать350, затем восстановить900 и дату06.12 после первого возврата05.12, нажать Назад.

**Ожидание.** Правка до900 разрешена, остаток500; уменьшение до350 и поздняя дата недопустимы; последняя допустимая сумма и связь сохранены.

**Реальность.** После сохранения урок показывает Получено900, Возвращено400 и Осталось500, цена1000 и дата25.11 прежние. При350 Сумма за урок не может быть меньше уже возвращённой, при дате06.12 Дата оплаты не может быть позже возврата, кнопка disabled в обоих случаях. Детали после Назад 900, дата25.11, две прежние записи300 и100, остаток500. Удаление активной доли дополнительно проверяется в P2.4.

**Network.** POST /api/payment-receipts/refunds → 200 (×1) · PATCH /api/payment-receipts/:id → 200 (×1).

**Кадры**

[169-receipt-correct-to-900.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/169-receipt-correct-to-900.png) · [170-receipt-corrected-remaining-500.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/170-receipt-corrected-remaining-500.png) · [171-receipt-edit-below-refunds.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/171-receipt-edit-below-refunds.png) · [172-receipt-edit-date-after-refund.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/172-receipt-edit-date-after-refund.png) · [173-receipt-last-valid-state.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/173-receipt-last-valid-state.png)

### T2 — Налог по облагаемой и необлагаемой долям при возврате в следующем месяце

**Шаги**

1. У tax в ноябре открыть оплату 2000, облагаемая доля1200 по4%, необлагаемая800, плюс отдельная100 с налогом4.
2. Вернуть 300 и 800 из долей датой05.12, проверить ноябрьскую историю, Сводку и Подробности расчёта налога, декабрьскую историю.

**Ожидание.** Налог группы 48→36 с остатка900, валовая необлагаемая сумма800, денежный декабрьский итог−1100.

**Реальность.** До возврата налог группы48, общий52 (ещё4 за отдельную100). После группа36, общий40 в истории и Сводке, tooltip 4% × 1000 =40 (900+100), Не облагается налогом 800, Сумма до возвратов. Декабрь 0 поступлений, 1 возврат1100, после−1100, налог0.

**Network.** POST /api/payment-receipts/refunds → 200 (×1).

**Кадры**

[174-tax-mixed-before.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/174-tax-mixed-before.png) · [175-tax-mixed-refund.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/175-tax-mixed-refund.png) · [176-tax-mixed-november-history.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/176-tax-mixed-november-history.png) · [177-tax-mixed-rate-breakdown.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/177-tax-mixed-rate-breakdown.png) · [178-tax-mixed-december-cash.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/178-tax-mixed-december-cash.png)

### T3 — Округление налога с остатка и стабильность налога при пагинации

**Шаги**

1. У tax вернуть дважды10 ₽ из отдельной ноябрьской оплаты100 по4%, проверить строку и Сводку.
2. Исключить обе записи, вернуть один раз20, повторить.
3. Подготовить в отдельном QA-аккаунте paging ставку4%, открыть октябрь–декабрь и загрузить оставшиеся движения.

**Ожидание.** Налог с 80 ₽ равен3 независимо от двух операций или одной; общий налог одинаков до/после загрузки.

**Реальность.** В обеих конфигурациях Татьяны остаток80, налог3 ₽ по4%, общая карточка налог39 с налогом36 от группы. В paging после подготовки налоговой ставки, Поступило3000, 53 возврата1060, После1940, налог78 до и после Показать ещё. Сравнение по реальным строкам истории и Сводке.

**Network.** POST /api/payment-receipts/refunds → 200 (×3) · POST /api/payment-receipts/:id/refunds/:id/void → 200 (×2).

**Кадры**

[179-tax-rounding-two-returns.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/179-tax-rounding-two-returns.png) · [180-tax-rounding-two-summary.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/180-tax-rounding-two-summary.png) · [181-tax-rounding-single-20.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/181-tax-rounding-single-20.png) · [182-tax-rounding-single-summary.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/182-tax-rounding-single-summary.png) · [183-tax-pagination-before.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/183-tax-pagination-before.png) · [184-tax-pagination-after.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/184-tax-pagination-after.png)

### T4 — Возвраты без применимой ставки и при выключенном налоге

**Шаги**

1. У tax открыть октябрьскую оплату1000 до первой ставки, записать100 в декабре, открыть октябрьскую Сводку.
2. Сверить старую оплату без явной даты из E1 и выключенный налог из P1.21.

**Ожидание.** Прежняя отметка отсутствующей ставки и налог0 сохраняются, старая оплата привязана к дню урока до уточнения, при выключенном налоге денежные движения доступны и налог скрыт.

**Реальность.** В октябрьской строке до и после возврата налог 0 ₽ · вне настроенных периодов, Сводка налог0; на оплате возвращено100, остаток900. E1 показывает закреплённый день 21.12, а P1.21 у аккаунта без налога — денежные итоги 53 возвратов без налоговых полей.

**Network.** POST /api/payment-receipts/refunds → 200 (×1).

**Кадры**

[185-tax-before-first-rate.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/185-tax-before-first-rate.png) · [186-tax-before-first-rate-summary.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/186-tax-before-first-rate-summary.png)

### P2.3 — Запрет снять оплату и сохранение движений после редактирования и удаления урока

**Шаги**

1. На карточке Фаины Полной с возвратом1000 нажать значок Оплачено.
2. Открыть редактор урока, проверить блокировку оплаты, изменить заметку, сохранить.
3. Удалить урок через оба штатных подтверждения, открыть отрицательную строку и Сводку.

**Ожидание.** Запрет пояснён и связанные возвраты доступны; редактирование и удаление сохраняют исходную оплату и возврат, новый долг не возникает.

**Реальность.** Значок открыл исходное поступление с предупреждением Снять отметку об оплате нельзя. С оплатой связан возврат, связанным −1000 и остатком0. В редакторе то же объяснение, нет доступного снятия; заметка сохранилась, цена1000 и дата15.12 прежние. После реального удаления в деталях возврата −1000 от27.12, Урок удалён, исходное 1000 от15.12 и остаток0. Задолженность до и после удаления 1 урок на1000 (другой исходно неоплаченный). Ненулевая комиссия в этом наборе не задана; отдельно её зачёт не проверялся.

**Network.** PUT /api/lessons/:id → 200 (×1) · DELETE /api/lessons/:id → 200 (×1).

**Кадры**

[187-full-refund-block-unmark.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/187-full-refund-block-unmark.png) · [188-full-refund-edit-unmark-restriction.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/188-full-refund-edit-unmark-restriction.png) · [189-delete-lesson-with-refund-confirmation.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/189-delete-lesson-with-refund-confirmation.png) · [190-delete-lesson-after-confirm.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/190-delete-lesson-after-confirm.png) · [191-deleted-live-lesson-refund-still-present.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/191-deleted-live-lesson-refund-still-present.png)

### P2.4 — Ограничения объединения, разделения, исключения и удаления возвращённой доли

**Шаги**

1. У single открыть Объединить оплаты, проверить строки возврата и оплаты с возвратами.
2. У group открыть детали общей оплаты с двумя возвратами по500, редактор, нажать Исключить урок 20 декабря с действующим возвратом, затем Назад.
3. У нового QA-поступления без возвратов открыть Исключить ошибочную запись.

**Ожидание.** Возвраты нельзя выбрать, исходные оплаты с возвратами нельзя объединить, разделить или исключить, нельзя убрать возвращённую долю; оплата без возвратов требует прежнее подтверждение фактического отсутствия денег.

**Реальность.** В режиме объединения у отрицательных строк нет чекбоксов, у оплат с возвратами checkbox disabled и У оплаты есть возврат. В общей оплате предупреждение У поступления есть возврат. Его нельзя объединить, разделить или исключить, кнопок разделения и исключения нет, видны два возврата. Удаление активной доли в черновике даёт Нельзя убрать урок, за который уже вернули деньги и Сохранить изменения disabled. Назад сохраняет 2000, доли1200/800, два возврата. Без возврата Исключить поступление disabled до отметки Деньги по этому поступлению не приходили. Удаление не подтверждалось.

**Кадры**

[192-merge-selection-refunds-blocked.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/192-merge-selection-refunds-blocked.png) · [193-group-receipt-operations-blocked.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/193-group-receipt-operations-blocked.png) · [194-group-active-allocation-removal-blocked.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/194-group-active-allocation-removal-blocked.png) · [195-group-active-share-remove-attempt.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/195-group-active-share-remove-attempt.png) · [196-no-refund-payment-exclusion-confirmation.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/196-no-refund-payment-exclusion-confirmation.png)

### P2.8 — Исключение ошибочного возврата после переноса доли общей оплаты (US4.8)

**Шаги**

1. У нового аккаунта cancelgroup подготовлена общая оплата 2 000 ₽ от21.12, две доли по1000 за уроки 29 и 30 декабря, третий неоплаченный 3 января.
2. Вернуть300 из первого урока, в меню карточки Отменить урок выбрать перенос700 на 3.01, проверить получателя.
3. Из истории открыть −300, подтвердить исключение, проверить три урока и фильтр валовой оплаты.

**Ожидание.** Получателю восстановлено1000, второй урок остаётся1000, первый без возврата, в истории одно поступление2000, фильтр учитывает сумму однократно.

**Реальность.** В форме из меню карточки доступны оба варианта, получатель 03.01 и 700. После переноса в третьем уроке Получено1000, Возвращено300, Осталось700. В деталях возврата указана текущая доля 3.01, исходное 2000 от21.12, общий остаток1700. После исключения итог истории 1 поступление 2000, 0 возвратов, после2000. Просмотр и формы второго (30.12) и третьего (3.01) уроков показывают по1000, первый Отменен без Возврат. Фильтр оплаты Месяц — 2000 ₽, 2 уроков.

**Network.** POST /api/payment-receipts/refunds → 200 (×1) · PUT /api/lessons/:id → 200 (×1) · POST /api/payment-receipts/:id/refunds/:id/void → 200 (×1).

**Кадры**

[197-group-transfer-card-menu-choice.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/197-group-transfer-card-menu-choice.png) · [198-group-transfer-recipient-card.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/198-group-transfer-recipient-card.png) · [199-group-transfer-700-recipient.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/199-group-transfer-700-recipient.png) · [200-refund-exclusion-confirmation.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/200-refund-exclusion-confirmation.png) · [201-refund-excluded.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/201-refund-excluded.png) · [202-group-transfer-void-history.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/202-group-transfer-void-history.png) · [203-group-transfer-restored-0.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/203-group-transfer-restored-0.png) · [204-group-transfer-restored-1.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/204-group-transfer-restored-1.png) · [205-group-transfer-original-no-refund.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/205-group-transfer-original-no-refund.png) · [206-group-transfer-gross-once.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/206-group-transfer-gross-once.png)

### E2 — Отмена из редактора и обычная отмена без получателя

**Шаги**

1. У Марины Мобильной с авансом1000−300 открыть Редактировать и Отменить урок, выбрать Оставить700, подтвердить.
2. У cancelgroup после исключения всех возвратов отменить второй оплаченный урок без подходящего неоплаченного получателя, подтвердить обычную форму.

**Ожидание.** Выбор одинаков во всех точках входа; при отсутствии получателя по прежним правилам оплата и возврат остаются у отменённого урока.

**Реальность.** В редакторе обе радиокнопки и дата3.01 12:00 те же, без выбора disabled. После оставления следующий неоплачен, отменённый остаток700 и Возврат доступны. Во втором случае обычное окно Отменить урок поясняет, что следующего неоплаченного урока с той же стоимостью нет. После подтверждения второй урок Отменен, Зачтено1000 и Возврат доступен. Точки входа просмотра и меню карточки пройдены в P2.5/6/8.

**Network.** PUT /api/lessons/:id → 200 (×2).

**Кадры**

[207-cancel-from-editor-choices.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/207-cancel-from-editor-choices.png) · [208-cancel-from-editor-result.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/208-cancel-from-editor-result.png) · [209-cancel-from-editor-retained-700.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/209-cancel-from-editor-retained-700.png) · [210-legacy-no-target-confirmation.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/210-legacy-no-target-confirmation.png) · [211-legacy-no-target-refund-remains.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/211-legacy-no-target-refund-remains.png)

### E3 — Устаревшая форма после исправления даты и суммы источника

**Шаги**

1. У Галины из отдельной оплаты 1000 от24.12 с возвратом300 открыть возврат100 в первом контексте.
2. Во втором контексте изменить сумму оплаты и доли на1100 и дату25.12, сохранить.
3. В первом попытаться сохранить прежнюю форму.

**Ожидание.** Прежние данные отклоняются, текущая сумма/дата/остаток показаны, нужно новое подтверждение.

**Реальность.** Вторая вкладка показывает Получено1100, Возвращено300, Осталось800, дата25.12. После попытки в первой предупреждение Данные об оплате изменились. Обновите данные и повторите действие, Оплата25.12, 1100, уже300, Можно вернуть800, поле суммы800. Прежняя команда не записалась; новая должна быть подтверждена отдельно.

**Network.** PATCH /api/payment-receipts/:id → 200 (×1) · POST /api/payment-receipts/refunds → 409 (×1).

**Кадры**

[212-stale-refund-date-amount-before.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/212-stale-refund-date-amount-before.png) · [213-stale-refund-other-window-edited.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/213-stale-refund-other-window-edited.png) · [214-stale-refund-date-amount-reloaded.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/214-stale-refund-date-amount-reloaded.png)

### E4 — Отклонение распределения возврата на долю другого поступления

**Шаги**

1. У group открыть историю и взять подтверждённые в UI идентификаторы общей оплаты и отдельной оплаты того же репетитора.
2. Из авторизованного браузерного HTTP-контекста прочитать актуальные ревизии, отправить команду возврата100 копеек к общей оплате с ID доли отдельной оплаты.
3. Повторно открыть историю.

**Ожидание.** Доля чужого поступления недоступна для распределения; ни одной дополнительной денежной записи.

**Реальность.** В обычной форме общей оплаты видны только две её доли (R5.1/P1.13). Дополнительно прямой запрос с актуальной ревизией и долей отдельного поступления отклонён HTTP409 Данные об оплате изменились. Обновите данные и повторите действие. В истории прежние 3 поступления4100, 4 возврата1600, после2500 ₽. Никакой дополнительной строки.

**Кадры**

[215-cross-allocation-rejected-history.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/215-cross-allocation-rejected-history.png)

### E5 — Повтор уже выполненной команды переноса

**Шаги**

1. После прогона группового переноса и исключения P2.8 повторить точное тело ранее выполненного запроса отмены исходного урока через авторизованный браузерный HTTP-контекст.
2. Открыть историю и получателя.

**Ожидание.** Повтор переноса не создаёт второго зачёта или денежного движения.

**Реальность.** Повтор запроса PUT получил HTTP409. История по-прежнему одно поступление2000, 0 возвратов, После2000, налог120. Получатель 3 января показывает Зачтено за урок1000, дата21.12, без дополнительного начисления.

**Кадры**

[216-repeat-cancellation-history.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/216-repeat-cancellation-history.png) · [217-repeat-cancellation-recipient.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/217-repeat-cancellation-recipient.png)

### E6 — Клавиатурное и сенсорное открытие формы из окна урока

**Шаги**

1. На desktop в просмотре оплаченного урока с остатком сфокусировать Возврат, нажать Enter, закрыть; повторить Space.
2. В отдельном Chromium touch-контексте 375×812 открыть карточку тапом, тапнуть Возврат и Отмена.

**Ожидание.** Каждый способ открывает одну форму, мобильная форма без горизонтальной прокрутки, закрытие возвращает к уроку.

**Реальность.** Enter и Space каждый открыли ровно один диалог Возврат. Сенсорное касание также открыло один диалог, ширина клиентская/прокрутки 351/351, x12..363, overflow нет. Отмена вернула к просмотру урока; мышь и состояние списка проверены R5.3/P1.8.

**Кадры**

[218-refund-keyboard-enter.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/218-refund-keyboard-enter.png) · [219-refund-keyboard-space.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/219-refund-keyboard-space.png) · [220-refund-touch-button.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/220-refund-touch-button.png)

### E7 — Ненулевой зачёт комиссии при записи и исключении полного возврата

**Шаги**

1. У Нины Недоплата в обычном редакторе ученика установить комиссию500, открыть оплаченный урок с полученными700 и ценой1000.
2. Вернуть все700 из просмотра урока, проверить бейдж комиссии, историю и Сводку.
3. Исключить возврат700, проверить исходную строку.

**Ожидание.** Запись возврата не меняет отметку оплаты, цену, статус и зачёт комиссии; исключение также сохраняет зачёт.

**Реальность.** До возврата бейдж Зачтено в счёт комиссии:500 ₽. После полного возврата700 остаток0, цена1000 и статус Завершен прежние, бейдж500 в уроке и истории, Сводка Списано в счёт комиссий500. После исключения восстановлен остаток700, налог42, бейдж комиссии500 прежний. Это дополняет P2.3 с проверкой задолженности.

**Network.** PUT /api/students/:id → 200 (×1) · POST /api/payment-receipts/refunds → 200 (×1) · POST /api/payment-receipts/:id/refunds/:id/void → 200 (×1).

**Кадры**

[221-commission-before-refund.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/221-commission-before-refund.png) · [222-commission-after-full-refund.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/222-commission-after-full-refund.png) · [223-commission-history-after-refund.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/223-commission-history-after-refund.png) · [224-commission-summary-after-refund.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/224-commission-summary-after-refund.png) · [225-refund-exclusion-confirmation.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/225-refund-exclusion-confirmation.png) · [226-refund-excluded.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/226-refund-excluded.png) · [227-commission-after-exclusion.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/227-commission-after-exclusion.png)

### E8 — Уточнение отсутствующей даты оплаты и нулевое исправление после исключения возврата

**Шаги**

1. У Ирины Старой после переноса E1 открыть редактор оплаты с датой учёта21.12, без флага Подтвердить дату оплаты изменить сумму/долю1000→900, сохранить.
2. Открыть редактор снова и явно отметить Подтвердить дату оплаты на том же дне, сохранить.
3. Исключить возврат100, исправить отдельное поступление900→0, сохранить.

**Ожидание.** Правка суммы сохраняет отсутствие явной даты; явное подтверждение закрепляет дату; после исключения всех возвратов нулевая оплата исчезает из истории, отметка урока остаётся.

**Реальность.** После правки900 урок Оплачено без даты, редактор по-прежнему показывает Дата оплаты не указана и unchecked флаг с днем21.12. После подтверждения урок Оплачено:21.12.2026. После исключения и ввода0 пояснение Отметка об оплате урока сохранится, поступление исчезнет из истории; после сохранения в уроке Получено0 ₽, isPaid визуально checked, дата21.12 прежняя, Возврат нет, строк Ирины в истории 0.

**Network.** PATCH /api/payment-receipts/:id → 200 (×3) · POST /api/payment-receipts/:id/refunds/:id/void → 200 (×1).

**Кадры**

[228-legacy-amount-edit-no-date.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/228-legacy-amount-edit-no-date.png) · [229-legacy-confirm-date.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/229-legacy-confirm-date.png) · [230-legacy-date-confirmed.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/230-legacy-date-confirmed.png) · [231-refund-exclusion-confirmation.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/231-refund-exclusion-confirmation.png) · [232-refund-excluded.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/232-refund-excluded.png) · [233-legacy-correct-zero.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/233-legacy-correct-zero.png) · [234-legacy-amount-zero-paid-lesson.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/234-legacy-amount-zero-paid-lesson.png) · [235-legacy-zero-history-removed.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/235-legacy-zero-history-removed.png)

### E9 — Восстановление исходных отчётов после исключения последнего возврата (SC-008)

**Шаги**

1. У stats после проверки исправлений исключить тестовый возврат100, вернуть исходную сумму оплаты1000, оставить возврат300 от05.12.
2. Подтвердить исключение последнего возврата и сравнить Сводки за ноябрь, декабрь, оба месяца.

**Ожидание.** Декабрьские заработок и возвраты0; за ноябрь и оба заработок1000, налог исходного периода40.

**Реальность.** В форме исключения остаток1000 после подтверждения. Сводка обоих 1000 поступления,0 возвраты,1000 после/заработок/средний. Декабрь все денежные карточки0; ноябрь 1000/0/1000/1000, налог40 ₽, предоплата0.

**Network.** POST /api/payment-receipts/:id/refunds/:id/void → 200 (×2) · PATCH /api/payment-receipts/:id → 200 (×1).

**Кадры**

[236-refund-exclusion-confirmation.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/236-refund-exclusion-confirmation.png) · [237-refund-excluded.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/237-refund-excluded.png) · [238-refund-exclusion-confirmation.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/238-refund-exclusion-confirmation.png) · [239-refund-excluded.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/239-refund-excluded.png) · [240-excluded-300-both-restored.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/240-excluded-300-both-restored.png) · [241-excluded-300-december-restored.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/241-excluded-300-december-restored.png) · [242-excluded-300-november-restored.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/242-excluded-300-november-restored.png)

### E10 — Блокировка суммы распределения при двух допустимых по отдельности долях

**Шаги**

1. У Галины в общей оплате после P1.14 остатки600/400 открыть возврат, уменьшить общую сумму до500 без изменения долей.
2. Указать по100 в обеих долях, проверить предупреждение, закрыть без сохранения.

**Ожидание.** При расхождении общей суммы и суммы долей возврат не сохраняется; видны точные превышение/недостаток.

**Реальность.** В первом варианте Распределено 1000 из500, Сумма превышена на500, Сохранить disabled. Во втором Распределено200 из500, Осталось распределить300, Сохранить disabled. Каждая доля отдельно в допустимых пределах. Форма закрыта, запись не создана.

**Кадры**

[243-distribution-sum-over.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/243-distribution-sum-over.png) · [244-distribution-sum-under.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/244-distribution-sum-under.png)

### E11 — Повтор сохранения после потерянного HTTP-ответа от реально выполненной операции

**Шаги**

1. У Галины отдельное поступление1100, остаток800; открыть возврат100.
2. В тестовом Chromium единожды пропустить реальный POST до backend, дождаться ответа200, затем прервать доставку ответа браузеру (без подмены запроса/данных).
3. После видимого сообщения об ошибке повторно нажать Сохранить; сравнить ключ запроса и историю.

**Ожидание.** Повтор одного подтверждения после сбоя возвращает тот же результат, создаётся одна запись.

**Реальность.** Первый фактический запрос выполнен сервером с HTTP200, ответ намеренно потерян транспортом. В форме Не удалось сохранить изменения. Повторите попытку, поле100 и кнопка сохранения доступны. Повторная команда HTTP200 с тем же requestId, форма закрылась. История содержит одну новую строку −100, на исходном поступлении возвращено400 (прежние300 +100), остаток700; итоги 5 возвратов1700 вместо4/1600. Запросы к реальному backend, данные и ключ не подменялись.

**Network.** POST /api/payment-receipts/refunds → 200 (×1).

**Кадры**

[245-refund-response-lost.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/245-refund-response-lost.png) · [246-refund-response-retry.png](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/246-refund-response-retry.png)

## Console и Network

Журнал браузера содержит 1334 полученных HTTP-ответов API. HTTP 200 — 1329; HTTP 409 — 5. Все 409 соответствуют преднамеренно устаревшим данным в P1.5, P2.9 (две попытки), P2.10 и E3. Других HTTP 4xx/5xx среди ответов браузера не наблюдалось.

Ни одного исключения `pageerror`. Сообщения `Failed to load resource` в console относятся к ожидаемым 409 и преднамеренному сбою транспорта E11. 57 GET-запросов `/api/students` и `/api/lessons` отменены браузером при переходах/закрытиях контекстов (`net::ERR_ABORTED`). Один POST получил в браузере `net::ERR_FAILED`, поскольку в E11 после успешного backend HTTP 200 намеренно прервана доставка ответа: повтор вернул 200 с тем же ключом и одним движением.

Отдельные проверки через авторизованный HTTP-контекст браузера включают чужую оплату GET/POST 404, анонимный и ученический токены GET/POST 401, неверную долю 409, повтор успешного подтверждения 200 и повтор отмены 409. Они описаны в P1.5, P1.7, E4 и E5; эти вызовы не входят в счётчик ответов страницы.

Сводные данные и исходные снимки зафиксированы в локальном журнале [scenario-evidence.jsonl](./2026-12-27-codex-044-lesson-payment-refunds/screenshots/scenario-evidence.jsonl).

## Находки

Объективных воспроизведённых несоответствий согласованной спецификации в выполненных сценариях не обнаружено.

## Артефакты прогона

- QA-стек создан только для назначенного checkout. Backend и PostgreSQL успешно прошли healthcheck, frontend production CRA build завершился с ESLint warnings, без ошибок компиляции. Стек продолжает работать по указанному локальному URL.
- Все созданные тестовые сущности отмечены `[mqa 2026-12-27-1350]`; данные одноразовые, созданы через QA-контейнер и затем изменялись штатными действиями браузера. Начальные фикстуры подготовлены раздельно, включая сохранённые доли удалённых уроков, старые оплаты, налоговые периоды и 53 возврата для пагинации.
- 242 пути исходного снимка совпадают с post-round-context.json, включая удалённый файл, представленный `null` в контексте. Исходный код и Git index в этом круге не менялись.
- В браузерном отчёте ни один тестовый сценарий не засчитан по результатам unit/E2E или статическому чтению кода.

### Использованные одноразовые аккаунты

- `mqa-20261227-group@qa.local` — групповая оплата, отдельная оплата, налоговые подсказки, мобильный урок.
- `mqa-20261227-stats@qa.local` — изолированные ноябрь и декабрь, исправления.
- `mqa-20261227-single@qa.local` — отдельные оплаты, подсказки, ошибочные записи, комиссия, старая дата, пробный.
- `mqa-20261227-deleted@qa.local` — общая оплата с удалённой долей.
- `mqa-20261227-alldeleted@qa.local` — все доли и ученик удалены.
- `mqa-20261227-race@qa.local` — два окна и повторы.
- `mqa-20261227-advance@qa.local` — будущая предоплата и фильтр.
- `mqa-20261227-cancelstay@qa.local` — оставление остатка.
- `mqa-20261227-canceltransfer@qa.local` — перенос остатка.
- `mqa-20261227-cancelnotarget@qa.local` — без кандидата.
- `mqa-20261227-cancelfull@qa.local` — полный возврат перед отменой.
- `mqa-20261227-cancelconflict@qa.local` — изменившийся остаток и кандидат.
- `mqa-20261227-cancellegacytransfer@qa.local` — обычный перенос без возвратов.
- `mqa-20261227-mixedstats@qa.local` — смешанный день и средний урок.
- `mqa-20261227-advancebefore@qa.local` — возврат до урока и граница месяца.
- `mqa-20261227-tax@qa.local` — смешанные налоговые доли, округление, старая ставка.
- `mqa-20261227-paging@qa.local` — 53 возврата, затем подготовлена ставка 4% для проверки пагинации.
- `mqa-20261227-cancelgroup@qa.local` — групповой перенос и исключение.
- Ученическая авторизация — `mqa-20261227-student-mobile@qa.local`.
- Временный пароль всех перечисленных QA-аккаунтов `QaRefund!2026`.

## Автофикс

Автофикс выключен согласно входным аргументам. Изменения в приложении, коммиты и публикация в рамках этого прогона не выполнялись.

