import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "path";

import { splitTestFiles } from "./vitest.isolation";
import { SharedFileSequencer } from "./vitest.sequencer";

const testFiles = splitTestFiles(__dirname);
const seedFromEnv = process.env.VITEST_SEED?.trim();
const shuffleSeed = seedFromEnv ? Number(seedFromEnv) : undefined;

export default defineConfig({
  plugins: [react()],
  test: {
    // Vitest uses the root sequencer to order files, even when running one project.
    sequence: {
      sequencer: SharedFileSequencer,
      seed: Number.isSafeInteger(shuffleSeed) ? shuffleSeed : undefined,
    },
    // See docs/conventions/frontend-testing.md, "Test isolation".
    projects: [
      { extends: true, test: { name: "isolated", include: testFiles.isolated } },
      {
        extends: true,
        test: {
          name: "shared",
          include: testFiles.shared,
          isolate: false,
          // Added to the root setupFiles (`extends: true` concatenates them).
          setupFiles: [path.resolve(__dirname, "./src/__tests__/sharedModels.setup.ts")],
        },
      },
    ],
    globals: true,
    environment: "happy-dom",
    setupFiles: [path.resolve(__dirname, "./src/__tests__/setup.ts")],
    css: true,
    exclude: [
      "node_modules/**",
      "dist",
      "e2e/**/*.spec.ts",
      "playwright-report/**",
      "test-results/**",
    ],
    deps: {
      optimizer: {
        web: {
          enabled: true,
          include: [
            "@mui/material",
            "@mui/icons-material",
            "@mui/system",
            "@mui/x-date-pickers",
            "@emotion/react",
            "@emotion/styled",
            "react-router-dom",
            "react-big-calendar",
            "effector-react",
            "patronum",
            "date-fns",
          ],
        },
      },
    },
    coverage: {
      provider: "v8",
      reporter: ["text", "json", "html"],
      exclude: [
        "node_modules/",
        "src/__tests__/",
        "**/*.d.ts",
        "**/*.config.*",
        "**/mockData/",
        "src/index.tsx",
      ],
    },
  },
  resolve: {
    alias: {
      "@app": path.resolve(__dirname, "./src/app"),
      "@pages": path.resolve(__dirname, "./src/pages"),
      "@features": path.resolve(__dirname, "./src/features"),
      "@entities": path.resolve(__dirname, "./src/entities"),
      "@shared": path.resolve(__dirname, "./src/shared"),
      "@components": path.resolve(__dirname, "./src/components"),
      "@widgets": path.resolve(__dirname, "./src/widgets"),
    },
  },
});
