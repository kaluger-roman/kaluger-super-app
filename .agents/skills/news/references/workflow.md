Follow the [shared skill rules](../../../../docs/codex-workflow.md#выполнение-навыков). Work in the assigned local checkout. Use Russian in the draft and in the conversation.

## Select the update

1. Read `CHANGELOG.md` and the user's instructions. Use the specified release or the first release heading. Accept both `## YYYY-MM-DD` and `## [version] - YYYY-MM-DD`. Preserve the exact version (the date for date-only headings) and date as separate fields. Resolve an ambiguous or missing date before preparing a reviewable package. A version must start with an ASCII letter or digit and use only letters, digits, dot, underscore and hyphen. Reject `..` and paths.
2. Keep changes the tutor can experience under Added, Changed, Fixed, Removed or Security. Omit CI, internal tooling, implementation details, infrastructure, deployment and refactoring even in a mixed section. For an entirely technical entry, report that there are no product changes and stop without creating files.
3. Check versions in `backend/prisma/news/*.json` and `backend/.news-drafts/drafts/`. Report a duplicate and stop unless the user specifically asked to edit that material. For an explicit request to attach or replace a reviewed video of an existing published article, check the exact version, show the file and its SHA-256, and prepare the address-specific `news:attach-video` command described in the release procedure. Preserve the article ID and date. The ordinary archive import never edits existing articles. If the article is only a local unpublished draft, edit its media fields and repeat preview and push approval as needed.

## Prepare a draft

Write a specific, concise Russian title (up to 200 characters), a standalone summary (one or two sentences, up to 220 characters), and the full text. Explain what the tutor can now do and where to find it. Use short paragraphs, separate `**Заголовок**` lines, `- ` items and inline emphasis. Do not insert HTML or markdown links. Propose a separate push title (1–60 characters) and body (1–150 characters) that convey the benefit. The address is generated from the version.

Use the [structured input and file rules](../../../../specs/047-news-feed/contracts/publication.md). Choose illustrations that help explain the workflow. Use reviewed local screenshots with fictional data, meaningful alt text and captions. Place each image after the appropriate nonempty text line (one-based, including headings and list items) or in the final gallery. Keep the cover separate. Attach an existing reviewed MP4 when requested. Create a new recording only on an explicit request through `$feature-demo` or `$auto-feature --demo`. Inspect the actual files for readable captions, personal data and secrets. Keep all media under unique immutable names in `NEWS_VIDEO_DIR` outside Git. See [media and release instructions](../../../../docs/news-videos.md).

Use a temporary UTF-8 input JSON outside the scanned archive and run from `backend/` with literal argv. Do not interpolate draft text into shell commands.

```bash
npm run news:generate -- --input "$INPUT"
npm run news:preview -- --version "$VERSION"
```

Check the actual draft file and the returned preview. A duplicate, failed validation or missing/unusable attachment stops the process. Do not overwrite or drop a file to pass validation. For a requested edit, edit only the correct draft and rerun preview. To prepare an amendment of a published article without an existing draft, use `news:generate -- --update --input "$INPUT"` with the actual `articleId` from a checked published archive or article URL. Verify that preview shows that exact URL.

## Owner decision

Show the complete title, summary, full text with real local attachments inline in reading order, descriptions, captions, playable reviewed video if present, exact push title, body and article path. The local preview uses FFmpeg to check actual decoding. Open and inspect the images and play the video. If media cannot be checked, stop before approval. Present “С push” and “Без push”. Wait for the owner's explicit decision for this exact review or requested edits. Never infer approval from a request to prepare a draft.

Only after that decision, use the matching `send` or `skip` digest P from the shown preview.

```bash
npm run news:approve -- --version "$VERSION" --decision "$DECISION" --digest "$P"
```

Report the current package path, release digest D and expected push outcome. A material change invalidates the previous push decision. To request a new decision, show the current preview again. Never regenerate approval automatically. A separately authorized current release without valid approval publishes without push. There is no late or manual resend.

Stop here. This skill creates no database entries or queues. Do not run `news:sync`, `news:publish`, `news:attach-video`, upload files, deploy, commit drafts, or deliver notifications. A future release needs explicit authorization for D and the trusted handoff in the [release procedure](../../../../docs/news-videos.md).
