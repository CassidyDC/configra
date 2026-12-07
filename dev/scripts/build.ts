/**
 * Build Script
 * @file Compiles the published source and copies runtime assets into dist/.
 */

import { spawnSync } from "node:child_process";
import { chmodSync, cpSync, globSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const dist = new URL("../../dist/", import.meta.url);

rmSync(dist, { recursive: true, force: true });

// Run the installed compiler with this Node.js, so no shell resolves `tsc` on Windows.
const tsc = createRequire(import.meta.url).resolve("typescript/bin/tsc");
const compile = spawnSync(process.execPath, [tsc, "-p", "tsconfig.build.json"], { cwd: root, stdio: "inherit" });

if (compile.status !== 0) {
  process.exit(compile.status ?? 1);
}

// Copy runtime assets, such as generated helper scripts, beside their compiled integrations. The tools read
// them as text and write their contents into the project, so they never run from dist/.
for (const asset of globSync("src/**/assets/**/*.*", { cwd: root }).filter((path) => !path.endsWith(".d.mts"))) {
  const target = join(fileURLToPath(dist), asset.slice("src/".length));

  rmSync(target, { force: true });
  cpSync(join(root, asset), target, { recursive: false });
}

// Emit the published JSON Schemas from the compiled runtime schemas.
const { publishedSchemas } = (await import(
  new URL("schemas/emit.js", dist).href
)) as typeof import("../../src/schemas/emit.ts");
const { version } = JSON.parse(readFileSync(new URL("package.json", new URL("../../", import.meta.url)), "utf8")) as {
  version: string;
};

mkdirSync(new URL("schemas/", dist), { recursive: true });

for (const schema of publishedSchemas(version)) {
  writeFileSync(new URL(`schemas/${schema.file}`, dist), schema.text);
}

chmodSync(new URL("cli/index.js", dist), 0o755);
