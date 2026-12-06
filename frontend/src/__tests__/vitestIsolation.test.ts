import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, it } from "vitest";

import { splitTestFiles } from "../../vitest.isolation";

it("keeps module resets and direct global property overrides out of the shared project", () => {
  const root = mkdtempSync(join(tmpdir(), "vitest-isolation-"));
  try {
    mkdirSync(join(root, "src"));
    mkdirSync(join(root, "e2e"));
    const resetModules = join("src", "resetModules.test.ts");
    const globalProperty = join("src", "globalProperty.test.ts");
    const browserProperties = join("src", "browserProperties.test.ts");
    const localProperty = join("src", "localProperty.test.ts");
    const restoredStub = join("src", "restoredStub.test.ts");

    writeFileSync(join(root, resetModules), "vi.resetModules ();\n");
    writeFileSync(
      join(root, globalProperty),
      'Object.defineProperty(window, "localStorage", {});\n'
    );
    writeFileSync(
      join(root, browserProperties),
      "Object.defineProperties(globalThis.navigator, {});\n"
    );
    writeFileSync(join(root, localProperty), 'Object.defineProperty(button, "id", {});\n');
    writeFileSync(join(root, restoredStub), 'vi.stubGlobal("crypto", {});\n');

    const { isolated, shared } = splitTestFiles(root);
    expect(isolated.sort()).toEqual([browserProperties, globalProperty, resetModules]);
    expect(shared.sort()).toEqual([localProperty, restoredStub]);
  } finally {
    rmSync(root, { force: true, recursive: true });
  }
});
