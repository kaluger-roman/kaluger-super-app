import { existsSync } from "node:fs";
import type { NewsDecision } from "../../types";
import { NewsInputError } from "../../utils";
import { verifyNewsPlayback } from "../newsMedia";
import {
  approvalDigest,
  prepareMaterial,
  publicationDigest,
  pushDisposition,
  readApproval,
} from "./material";
import { backendRoot, editorialFile, readJson, renderPreview, save } from "./newsEditorial.helpers";

export * from "./material";
export * from "./newsEditorial.validators";
export { backendRoot, editorialFile, readJson } from "./newsEditorial.helpers";

export const previewNews = async (version: string) => {
  const root = backendRoot;
  const material = await prepareMaterial(readJson(editorialFile(root, "drafts", version)));
  for (const file of Object.keys(material.hashes)) await verifyNewsPlayback(file);
  if (material.draft.version !== version)
    throw new NewsInputError("В черновике указана другая версия");
  const path = editorialFile(root, "approvals", version);
  const publication = {
    ...material,
    approval: existsSync(path) ? readApproval(readJson(path)) : null,
  };
  return {
    preview: renderPreview(publication),
    package: publication,
    send: approvalDigest(publication, "send"),
    skip: approvalDigest(publication, "skip"),
    digest: publicationDigest(publication),
    disposition: pushDisposition(publication),
    path: save(root, "packages", version, publication),
  };
};

export const approveNews = async (version: string, decision: NewsDecision, digest: string) => {
  const root = backendRoot;
  if (decision !== "send" && decision !== "skip")
    throw new NewsInputError("Выберите send или skip");
  const review = await previewNews(version);
  if (review[decision] !== digest)
    throw new NewsInputError("Изменились материалы или вариант рассылки. Повторите предпросмотр");
  save(root, "approvals", version, { decision, digest, approvedAt: new Date().toISOString() });
  return previewNews(version);
};
