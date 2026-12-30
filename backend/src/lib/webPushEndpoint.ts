import { lookup } from "node:dns";
import { Agent } from "node:https";
import { BlockList, isIP } from "node:net";
import type { LookupFunction } from "node:net";

const nonPublic = new BlockList();
const ipv4Ranges: ReadonlyArray<readonly [string, number]> = [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
];
for (const [address, prefix] of ipv4Ranges) nonPublic.addSubnet(address, prefix);
const globalIpv6 = new BlockList();
globalIpv6.addSubnet("2000::", 3, "ipv6");
nonPublic.addSubnet("2001::", 23, "ipv6");
nonPublic.addSubnet("2001:db8::", 32, "ipv6");
nonPublic.addSubnet("2002::", 16, "ipv6");
nonPublic.addSubnet("3fff::", 20, "ipv6");

export const isPublicPushAddress = (address: string): boolean => {
  const family = isIP(address);
  if (family === 4) return !nonPublic.check(address, "ipv4");
  return family === 6 && globalIpv6.check(address, "ipv6") && !nonPublic.check(address, "ipv6");
};

export const normalizePushEndpoint = (endpoint: string): string | null => {
  try {
    const url = new URL(endpoint);
    if (url.username || url.password || url.hash) return null;
    // Empty fragment and query delimiters are not present in the HTTPS request target.
    url.hash = "";
    if (!url.search) url.search = "";
    if (
      process.env.NODE_ENV === "test" &&
      ["localhost", "127.0.0.1"].includes(url.hostname) &&
      ["http:", "https:"].includes(url.protocol) &&
      /^\/api\/__test__\/push-sink\/[^/]+$/.test(url.pathname)
    )
      return url.href;
    if (url.protocol !== "https:" || !url.hostname) return null;
    const host = url.hostname.replace(/^\[|\]$/g, "");
    const allowed = isIP(host)
      ? isPublicPushAddress(host)
      : host !== "localhost" && !host.endsWith(".localhost");
    return allowed ? url.href : null;
  } catch {
    return null;
  }
};

export const isAllowedPushEndpoint = (endpoint: string): boolean =>
  normalizePushEndpoint(endpoint) !== null;

const blockedEndpoint = () =>
  Object.assign(new Error("Недоступный адрес push-службы"), { code: "PUSH_ENDPOINT_BLOCKED" });

// Validate the address actually used by the HTTPS connection, not a preliminary DNS lookup.
// This also rejects a hostname that changes its resolution to an internal address.
export const publicPushLookup: LookupFunction = (hostname, options, callback) => {
  lookup(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) return callback(error, "");
    if (!addresses.length || addresses.some(({ address }) => !isPublicPushAddress(address)))
      return callback(blockedEndpoint(), "");
    if (options.all) return callback(null, addresses);
    const [first] = addresses;
    return callback(null, first.address, first.family);
  });
};

export const createPublicPushAgent = () => new Agent({ lookup: publicPushLookup });
