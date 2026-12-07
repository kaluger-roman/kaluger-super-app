// @vitest-isolate: imports Vitest's Node runner API.
import { join } from "node:path";

import { expect, it, vi } from "vitest";
import type { TestSpecification, Vitest } from "vitest/node";

import { SharedFileSequencer } from "../../vitest.sequencer";

const sequenceFiles = async (root: string, seed: number, names: string[]) => {
  const context = {
    config: { root, sequence: { seed } },
    logger: { log: vi.fn() },
  } as unknown as Vitest;
  const files = names.map(
    (name) =>
      ({
        project: { name: name === "isolated.test.ts" ? "isolated" : "shared" },
        moduleId: join(root, name),
      }) as TestSpecification
  );
  return (await new SharedFileSequencer(context).sort(files)).map(({ moduleId }) =>
    moduleId.slice(root.length + 1)
  );
};

it("keeps shared files together and reproduces their order from a seed across checkouts", async () => {
  const files = ["a.test.ts", "b.test.ts", "isolated.test.ts", "c.test.ts", "d.test.ts"];
  const original = await sequenceFiles("/first", 0, files);
  const repeated = await sequenceFiles("/second", 0, [...files].reverse());
  const anotherSeed = await sequenceFiles("/first", 7, files);

  expect(original[0]).toBe("isolated.test.ts");
  expect([...original].sort()).toEqual([...files].sort());
  expect(repeated).toEqual(original);
  expect(anotherSeed).not.toEqual(original);
});
