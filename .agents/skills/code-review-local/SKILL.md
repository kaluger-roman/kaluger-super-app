---
name: code-review-local
description: "Review local Super App changes with eight independent reviewer roles, deduplication before independent scoring, configurable filters and a stable JSON report."
---

# Локальное review: восемь ролей и независимый scoring

Выполнить [полную процедуру](references/procedure.md); контракт отчёта —
[report.schema.json](references/report.schema.json).
Флаги: `--worktree PATH`, `--base-ref REF` (по умолчанию база PR или локальной задачи), `--threshold N` (0–100,
default 50), `--iter N` (default max+1), `--feature SLUG`, `--silent`.
Использовать `scripts/review-context.mjs` для одного полного актуального снимка
committed + working-tree + relevant untracked diff без мутаций index.
Автоматически исключать прежние сгенерированные отчёты, сохраняя spec, plan,
контракты, тесты и эталоны. Передавать пути к оригинальным артефактам.

Обязательны **восемь отдельных независимых reviewers** с `model: "gpt-6.2-sol"`. Shallow bugs, deep logic,
security, объединённая types/contracts + cross-file, removed behavior и hacks —
`max`; AGENTS/conventions и wrapper/proxy — `high`. Для заданий только с тестами
и покрытием — `high`. Каждый круг проверяет полный актуальный diff с новыми
worker'ами (`fork_turns: "none"`) и согласованными требованиями.
Собрать все находки и дедуплицировать по первопричине **до scoring**, сохраняя
все источники. Запустить отдельного независимого scorer с `high` для каждой
уникальной находки на `gpt-6.2-sol`. Роли и scorers выполняются параллельно
до лимита слотов, остальные в очереди. Wrapper-worker, ожидающий их, не занимает
слот. Недоступные/failed роли сохранять как пробел покрытия.
Использовать `scripts/review-report.mjs` для валидации результатов, сборки
raw candidates, проверки групп, scorer outputs и итогового JSON.

Роль №8 [сверяет изменения существующих тестов с требованиями](references/procedure.md#проверка-существующих-тестов).
Сохранять `coverage.test_changes` независимо от порога и наличия замечаний.
Пропущенные или необоснованные изменения нельзя считать чистым ревью.

Скоринг 0/25/50/75/100, подтверждённый конкретный hack ≥50, сомнение → ниже.
Scorer deadline 30 s от фактического старта; timeout → score null и filtered_out,
не «проблем нет». Итоговый фильтр — score≥threshold.
Исторический JSON ключ `claude-md` означает нынешние AGENTS.md/конвенции;
`type-safety` и `cross-file` сохранены в старых отчётах, новая роль — `type-safety-cross-file`.

Писать `docs/code-reviews/<safe-slug>/iter-<N>.json`, не затирая прошлые итерации;
точные counts, filtered_out и reviewer/scorer statuses обязательны. `--silent`
возвращает только путь. Не менять исходники, не запускать tests/lint/build,
не коммитить/публиковать/comment PR. Обычный final — top-3 + полный JSON + gaps.
