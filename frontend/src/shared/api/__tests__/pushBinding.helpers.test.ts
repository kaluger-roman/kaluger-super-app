import { afterEach, describe, expect, it, vi } from "vitest";

import { nextPushBindingEpoch } from "../pushBinding.helpers";

describe("browser push binding order", () => {
  afterEach(() => vi.restoreAllMocks());

  it("increments the stored browser-wide order even when the clock has not advanced", () => {
    vi.spyOn(Date, "now").mockReturnValue(100_000);
    const first = nextPushBindingEpoch();
    const second = nextPushBindingEpoch();
    expect(second).toBe(first + 1);
    vi.spyOn(Date, "now").mockReturnValue(10);
    expect(nextPushBindingEpoch()).toBe(second + 1);
  });
});
