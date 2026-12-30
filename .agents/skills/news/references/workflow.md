Follow the [shared skill rules](../../../../docs/codex-workflow.md#выполнение-навыков) when running this procedure.

## Context

- Current CHANGELOG.md: `cat CHANGELOG.md 2>/dev/null || echo "File not found"`
- Current date: `date +%Y-%m-%d`

## Your task

Generate a user-facing news entry from the project changelog and save it as a local JSON file for a future release. Database sync and deployment require a separate request.

### Instructions

1. **Read `CHANGELOG.md`** and extract the requested entry, or the latest when unspecified (date-only `## YYYY-MM-DD` and bracketed `## [...]` headers are both valid).

2. **Filter sections** — include ONLY user-visible changes:
   - **Added** (new features)
   - **Changed** (changes to existing functionality)
   - **Fixed** (bug fixes)
   - **Removed** (removed features)
   - **Security** (security improvements)

   **SKIP entirely**: Infrastructure, CI/CD, build, deploy, DevOps — these are NOT user-relevant.

3. **If no user-visible changes exist** in the latest entry, report this and stop. Do not create a news item.

4. **Generate the news content in Russian** — rewrite the changelog entries into a user-friendly, marketing-style announcement:
   - Write in Russian, addressing the user informally (ты/вы depending on context)
   - Replace technical jargon with user-understandable language
   - Focus on USER VALUE — what improved for them, not how it was done
   - Use friendly, conversational tone (not dry technical)
   - Format as a plain text list with bold section headers (e.g., "**Новое**", "**Исправлено**")
   - Do NOT use markdown headers (###) — use **bold** for section names instead
   - Section name mapping: Added → "**Новое**", Changed → "**Изменено**", Fixed → "**Исправлено**", Removed → "**Удалено**", Security → "**Безопасность**"
   - Skip empty sections

   **Examples of good rewrites:**
   - "Add pagination to news list endpoint" → "Новости теперь загружаются постепенно — быстрее и удобнее"
   - "Fix lesson duration calculation bug" → "Исправлен подсчёт длительности занятий"
   - "Implement WebSocket reconnection logic" → "Улучшена стабильность обновлений в реальном времени"

5. **Generate the title** — format: `Обновление от DD.MM.YYYY` where the date comes from the changelog entry header.

6. **Extract the version** — use the version/date string from the changelog header (e.g., `2026-02-22`).

Version filenames may contain letters, digits, dots, underscores and hyphens only; reject path separators/traversal. Preserve the selected entry date/version. Inspect existing `backend/prisma/news/*.json` examples; the generated `publishedAt` is the generation timestamp.

7. **Run the generate script** from the `backend/` directory:
   ```bash
   cd backend && npm run news:generate -- --title "Обновление от DD.MM.YYYY" --content "markdown content here" --version "version-string"
   ```

   **Important**: The content argument should be properly escaped for shell. Prefer structured argv, or properly shell-quote every argument while preserving actual newlines and literal `$`/backticks. Never treat JSON.stringify as shell escaping.

8. **Optional video attachment.** If the user asks to include a demo, use its reviewed
   local MP4 from `$feature-demo` (or from a requested auto-feature demo). Ensure it uses
   fictional data, includes readable captions and has no secrets or personal data.
   Choose a unique lowercase filename like `048-news-video.mp4` (letters, digits,
   `_`, `-` and `.mp4` only). Supply `--video "048-news-video.mp4"` to the generator
   or, for an explicitly requested attachment to an existing local news JSON, add
   only `videoFile` to that file after verifying its version. Stage the reviewed copy
   in the local QA catalog `.qa/news-videos/` if demonstrating the news locally.
   The generated JSON stores just the filename; do not commit MP4 files.
   The permanent site catalog and release steps are described in
   [news videos](../../../../docs/news-videos.md). Upload to it and DB sync require
   an explicit publication request. Do not copy the clip to a live site automatically.

9. **Report the result** — show the generated title, version, and the full content. Parse the written JSON and verify title/content/version and `videoFile` when requested before reporting its path and full content. The script can report a duplicate with exit 0, so exit status alone does not prove creation. Never run `news:sync` or promise automatic delivery.

### Important
- Do NOT include infrastructure/DevOps changes — users don't care about CI/CD
- Write ONLY in Russian
- Keep it concise — 1-2 sentences per change maximum
- If the script reports a duplicate (version already exists), inform the user and stop. An explicitly requested video attachment to an existing local news JSON follows step 8 without generating another news item.
- If `$ARGUMENTS` is provided, use it as additional context or instructions for generating the news
