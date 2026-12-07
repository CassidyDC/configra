/**
 * Example Updater
 * @file Regenerates examples/ and tests/scenarios/ by running their tests in update mode.
 */

import spawn from "cross-spawn";
import { fileURLToPath } from "node:url";

// cross-spawn resolves the Windows `npx` shim without a shell.
const result = spawn.sync(
  "npx",
  ["vitest", "run", "tests/integration/examples.test.ts", "tests/integration/scenarios.test.ts"],
  {
    cwd: fileURLToPath(new URL("../../", import.meta.url)),
    env: { ...process.env, UPDATE_EXAMPLES: "1" },
    stdio: "inherit",
  },
);

process.exit(result.status ?? 1);
