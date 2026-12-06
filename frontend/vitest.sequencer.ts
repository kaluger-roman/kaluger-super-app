import { createHash } from "node:crypto";
import { relative, sep } from "node:path";
import { BaseSequencer } from "vitest/node";
import type { TestSpecification } from "vitest/node";

export class SharedFileSequencer extends BaseSequencer {
  private readonly seed = this.ctx.config.sequence.seed ?? Date.now();

  async sort(files: TestSpecification[]): Promise<TestSpecification[]> {
    const isolated = await super.sort(files.filter(({ project }) => project.name !== "shared"));
    const shared = files.filter(({ project }) => project.name === "shared");
    if (shared.length === 0) return isolated;

    this.ctx.logger.log(`vitest: shared project file order seed ${this.seed}`);

    // Hash relative paths so the seed gives the same order across caches and checkouts.
    const order = shared.map((spec) => {
      const file = relative(this.ctx.config.root, spec.moduleId).split(sep).join("/");
      const key = createHash("sha256").update(`${this.seed}\0${file}`).digest("hex");
      return { key, spec };
    });
    order.sort((a, b) => a.key.localeCompare(b.key));

    // Keep shared files adjacent so Vitest can reuse the same warmed-up workers.
    return [...isolated, ...order.map(({ spec }) => spec)];
  }
}
