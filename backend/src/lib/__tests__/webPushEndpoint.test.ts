import dns from "node:dns";
import {
  isAllowedPushEndpoint,
  isPublicPushAddress,
  normalizePushEndpoint,
  publicPushLookup,
} from "../webPushEndpoint";

describe("web push destination", () => {
  afterEach(() => jest.restoreAllMocks());

  it.each([
    "127.0.0.1",
    "10.0.0.2",
    "100.64.0.5",
    "169.254.169.254",
    "192.168.1.1",
    "::1",
    "::ffff:127.0.0.1",
    "fd00::1",
    "fe80::1",
    "2001:db8::1",
    "2002:7f00:1::1",
  ])("blocks non-public addresses %s", (address) => {
    expect(isPublicPushAddress(address)).toBe(false);
  });

  it("allows public HTTPS destinations and the isolated test sink only", () => {
    expect(isPublicPushAddress("8.8.8.8")).toBe(true);
    expect(isPublicPushAddress("2606:4700:4700::1111")).toBe(true);
    expect(isAllowedPushEndpoint("https://fcm.googleapis.com/fcm/send/test")).toBe(true);
    expect(isAllowedPushEndpoint("http://localhost/api/__test__/push-sink/key")).toBe(true);
    for (const endpoint of [
      "http://example.com",
      "https://localhost:4443/private",
      "https://0x7f000001/",
      "https://[::1]/",
      "https://user:pass@example.com/",
    ]) {
      expect(isAllowedPushEndpoint(endpoint)).toBe(false);
    }
  });

  it("uses the same identity for empty URL delimiters as the HTTPS request target", () => {
    for (const suffix of ["", "#", "?", "?#"]) {
      expect(normalizePushEndpoint("https://PUSH.EXAMPLE.ORG:443/device" + suffix)).toBe(
        "https://push.example.org/device"
      );
    }
    expect(normalizePushEndpoint("https://push.example.org/device?key=value#")).toBe(
      "https://push.example.org/device?key=value"
    );
    expect(normalizePushEndpoint("https://push.example.org/device#fragment")).toBeNull();
  });

  it("rejects private DNS resolution at HTTPS connection time", async () => {
    const lookup = jest.spyOn(dns, "lookup");
    lookup.mockImplementation(((
      _host: string,
      _options: unknown,
      callback: (error: null, addresses: dns.LookupAddress[]) => void
    ) => callback(null, [{ address: "127.0.0.1", family: 4 }])) as typeof dns.lookup);
    const result = await new Promise<Error | null>((resolve) => {
      publicPushLookup("example.com", { all: true }, (error) => resolve(error));
    });
    expect(result).toMatchObject({ code: "PUSH_ENDPOINT_BLOCKED" });
  });
});
