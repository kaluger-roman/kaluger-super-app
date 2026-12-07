import fs from "fs";
import path from "path";

// Module mocks, module resets and direct global property overrides can survive into the next
// shared file. Only the files that use them or explicitly opt in need their own environment.
const ISOLATION_TRIGGERS = [
  /@vitest-isolate/,
  /\bvi\s*\.\s*(?:mock|doMock|resetModules)\s*\(/,
  /\bObject\s*\.\s*definePropert(?:y|ies)\s*\(\s*(?:window|globalThis|global|document|navigator)\s*(?:,|\.|\[)/,
];
const TEST_FILE = /\.test\.tsx?$/;

const listTestFiles = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return listTestFiles(full);
    return TEST_FILE.test(entry.name) ? [full] : [];
  });

// Unit tests of the e2e helpers live next to them (docs/conventions/e2e-testing.md).
const TEST_ROOTS = ["src", "e2e"];

export const splitTestFiles = (root: string): { isolated: string[]; shared: string[] } => {
  const files = TEST_ROOTS.flatMap((dir) => listTestFiles(path.join(root, dir))).map((file) =>
    path.relative(root, file)
  );
  const isolated = files.filter((file) => {
    const source = fs.readFileSync(path.join(root, file), "utf8");
    return ISOLATION_TRIGGERS.some((pattern) => pattern.test(source));
  });
  const shared = files.filter((file) => !isolated.includes(file));
  return { isolated, shared };
};
