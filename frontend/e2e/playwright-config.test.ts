import type { PlaywrightTestConfig } from "@playwright/test";
import { describe, expect, it, vi } from "vitest";

import config from "../playwright.config";
import { FAKE_MEDIA_ARGS } from "./helpers/media";

// Importing the Playwright runner in Happy DOM triggers a synchronous XHR.
vi.mock("@playwright/test", () => ({
  defineConfig: (config: PlaywrightTestConfig) => config,
  devices: { "Desktop Chrome": {} },
}));

describe("playwright.config", () => {
  it("should launch every project with the fake camera and microphone", () => {
    expect(config.projects?.length).toBeGreaterThan(0);

    for (const project of config.projects ?? []) {
      expect(project.use?.launchOptions?.args).toEqual(expect.arrayContaining(FAKE_MEDIA_ARGS));
    }
  });
});
