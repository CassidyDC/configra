/**
 * Example Updater
 * @file Regenerates examples/ and tests/scenarios/ by running their tests in update mode.
 */

import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const result = spawnSync(
  "npx",
  ["vitest", "run", "tests/integration/examples.test.ts", "tests/integration/scenarios.test.ts"],
  {
    cwd: fileURLToPath(new URL("../../", import.meta.url)),
    env: { ...process.env, UPDATE_EXAMPLES: "1" },
    stdio: "inherit",
    shell: process.platform === "win32",
  },
);

process.exit(result.status ?? 1);
