import {
  BITRATE_FORMAT,
  COUNT_FORMAT,
  NO_DATA_LABEL,
  PERCENT_FORMAT,
} from "./OverviewSection.constants";

export const formatUptime = (seconds: number): string => {
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);

  const parts: string[] = [];
  if (days > 0) parts.push(`${days}д`);
  if (hours > 0) parts.push(`${hours}ч`);
  parts.push(`${minutes}м`);

  return parts.join(" ");
};

export const formatShare = (value: number | null): string =>
  value === null ? NO_DATA_LABEL : PERCENT_FORMAT.format(value);

export const formatCount = (value: number | null): string =>
  value === null ? NO_DATA_LABEL : COUNT_FORMAT.format(value);

const formatBitrate = (bitsPerSecond: number): string =>
  `${BITRATE_FORMAT.format(bitsPerSecond / 1_000_000)} Мбит/с`;

export const formatBitratePair = (average: number | null, peak: number | null): string =>
  average === null || peak === null
    ? NO_DATA_LABEL
    : `${formatBitrate(average)} / ${formatBitrate(peak)}`;

export const formatAllocationQuota = (totalQuota: number | null): string =>
  totalQuota === 0 ? "Без ограничения" : formatCount(totalQuota);

export const formatTurnBitrateLimit = (bytesPerSecond: number | null | undefined): string => {
  if (bytesPerSecond === null || bytesPerSecond === undefined) return NO_DATA_LABEL;
  return bytesPerSecond === 0 ? "Без ограничения" : formatBitrate(bytesPerSecond * 8);
};
