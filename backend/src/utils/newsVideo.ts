export const isNewsVideoFile = (value: unknown): value is string =>
  typeof value === "string" && /^[a-z0-9][a-z0-9_-]{0,119}\.mp4$/.test(value);

export const isNewsImageFile = (value: unknown): value is string =>
  typeof value === "string" && /^[a-z0-9][a-z0-9_-]{0,119}\.(?:jpe?g|png|webp)$/.test(value);

export const newsMediaType = (file: unknown) => {
  if (isNewsVideoFile(file)) return "video/mp4";
  if (!isNewsImageFile(file)) return null;
  if (file.endsWith(".png")) return "image/png";
  if (file.endsWith(".webp")) return "image/webp";
  return "image/jpeg";
};
