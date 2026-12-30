import { NewsInputError } from "../../utils";
import { createHash } from "node:crypto";
import type { NewsApproval, NewsDecision, NewsDraft, NewsMaterial, NewsPackage } from "../../types";
import { inspectNewsMedia } from "../newsMedia";
import { record, validateDraft } from "./newsEditorial.validators";

const digest = (input: unknown) =>
  createHash("sha256")
    .update(
      JSON.stringify(input, (_key, value: unknown) =>
        value && typeof value === "object" && !Array.isArray(value)
          ? Object.fromEntries(
              Object.entries(value).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
            )
          : value
      )
    )
    .digest("hex");

const mediaFiles = (draft: NewsDraft) => [
  ...new Set(
    [
      draft.cover?.file,
      ...(draft.illustrations ?? []).map((image) => image.file),
      draft.videoFile,
    ].filter((file): file is string => !!file)
  ),
];

const articleUrl = (draft: NewsDraft) => "/news/" + (draft.articleId ?? "n-" + draft.version);

export const prepareMaterial = async (input: unknown): Promise<NewsMaterial> => {
  const draft = validateDraft(input);
  const hashes: Record<string, string> = {};
  for (const file of mediaFiles(draft)) hashes[file] = (await inspectNewsMedia(file)).digest;
  return { format: 1, draft, url: articleUrl(draft), hashes };
};

export const approvalDigest = (
  { format, draft, url, hashes }: NewsMaterial,
  decision: NewsDecision
) => digest({ format, draft, url, hashes, decision });
export const publicationDigest = (input: NewsPackage) => digest(input);

export const readApproval = (input: unknown): NewsApproval | null => {
  if (input === null) return null;
  const { decision, digest, approvedAt } = record(input, ["decision", "digest", "approvedAt"]);
  if (
    (decision !== "send" && decision !== "skip") ||
    typeof digest !== "string" ||
    typeof approvedAt !== "string" ||
    !Number.isFinite(Date.parse(approvedAt))
  )
    throw new NewsInputError("Проверьте решение о рассылке");
  return { decision, digest, approvedAt };
};

export const pushDisposition = (input: NewsPackage) => {
  if (!input.approval) return "NO_DECISION";
  const { digest, decision } = input.approval;
  if (digest !== approvalDigest(input, decision)) return "STALE";
  return decision === "send" ? "SEND" : "SKIP";
};

// Verify an already authorized package without reopening historical attachments. This suffices
// to return the status of an existing publication; inserting or editing still rechecks its files.
export const readPublicationPackage = (
  value: unknown,
  version: string,
  expectedDigest: string
): NewsPackage => {
  const input = record(value, ["format", "draft", "url", "hashes", "approval"]);
  const draft = validateDraft(input.draft);
  const url = articleUrl(draft);
  const files = mediaFiles(draft);
  const declared = record(input.hashes, files);
  const hashes: Record<string, string> = {};
  for (const file of files) {
    const hash = declared[file];
    if (typeof hash !== "string" || !/^[a-f0-9]{64}$/.test(hash))
      throw new NewsInputError("Проверьте отпечатки вложений");
    hashes[file] = hash;
  }
  const current: NewsPackage = {
    format: 1,
    draft,
    url,
    hashes,
    approval: readApproval(input.approval),
  };
  if (
    version !== draft.version ||
    input.format !== 1 ||
    input.url !== url ||
    digest(input) !== expectedDigest ||
    publicationDigest(current) !== expectedDigest
  )
    throw new NewsInputError("Версия или отпечаток выпуска не совпадает. Повторите предпросмотр");
  return current;
};

export const verifyPackage = async (value: unknown, version: string, expectedDigest: string) => {
  const current = readPublicationPackage(value, version, expectedDigest);
  const material = await prepareMaterial(current.draft);
  if (publicationDigest({ ...material, approval: current.approval }) !== expectedDigest)
    throw new NewsInputError("Изменились материалы выпуска. Повторите предпросмотр");
  return current;
};
