export const isNewsArticlePath = (path: unknown): path is string =>
  typeof path === "string" &&
  /^\/news\/[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(path) &&
  !path.includes("..") &&
  path.toLowerCase() !== "/news/has-unread";

export const newsAuthPath = (auth: "/login" | "/verify-email", path: string | null): string =>
  isNewsArticlePath(path) ? `${auth}?news=${path.slice("/news/".length)}` : auth;

export const newsReturnPath = (
  { pathname, search }: Pick<Location, "pathname" | "search"> = window.location
): string | null => {
  if (pathname !== "/login" && pathname !== "/verify-email") return null;
  const ids = new URLSearchParams(search).getAll("news");
  const path = `/news/${ids[0]}`;
  return ids.length === 1 && isNewsArticlePath(path) ? path : null;
};
