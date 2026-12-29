---
name: feature-demo
description: "Create a requested guided overview video of existing Super App functionality on a local QA build with Terra Medium, reviewed Russian Sound narration, captions and chapter timecodes."
---

# Обзорный ролик приложения

Вход: `$feature-demo <что показать>` или `/feature-demo <что показать>`; для
повторного запуска `$feature-demo --resume <slug>`. Явно запрошенные ограничения
по темам, длительности, режиму озвучки и аудитории передать worker.

В текущем checkout выбрать безопасный slug, проверить актуальный интерфейс и
переиспользовать имеющиеся E2E, спецификации и отчёты QA, если они относятся к теме.
Запустить [полную процедуру](references/procedure.md) в самостоятельном режиме;
CLI-команды используют `--standalone`. Для вызова из auto-feature процедура та же,
а артефакты сохраняются в согласованном каталоге фичи.

Основной агент запускает одного worker GPT-6.1 Terra Medium для подготовки и
проверки сценария. После проверки продолжает его для Sound и записи видео. При
повторном запросе использовать актуальные проверенные артефакты. Сохранить
локальный MP4 и HTML-плеер, сообщить таймкоды и существенные ограничения.
Запрос на обзор не запускает полный pipeline, PR, публикацию новости или деплой.
