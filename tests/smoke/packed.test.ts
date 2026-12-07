import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import { globSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import manifest from "../../package.json" with { type: "json" };

const repoRoot = fileURLToPath(new URL("../../", import.meta.url));
const isWindows = process.platform === "win32";
let workDir = "";
let consumerDir = "";

/**
 * Runs a command, using a shell on Windows so `.cmd` shims resolve.
 */
function exec(command: string, args: string[], cwd: string): SpawnSyncReturns<string> {
  return spawnSync(command, args, { cwd, encoding: "utf8", shell: isWindows });
}

/**
 * Runs the installed `configra` executable or Windows shim from the consumer.
 */
function configra(...args: string[]): SpawnSyncReturns<string> {
  const bin = join(consumerDir, "node_modules", ".bin", isWindows ? "configra.cmd" : "configra");

  return exec(isWindows ? `"${bin}"` : bin, args, consumerDir);
}

/**
 * Builds and packs the package, or returns the tarball in `CONFIGRA_TARBALL` so a release tests the
 * exact file it publishes.
 */
function packedTarball(): string {
  if (process.env.CONFIGRA_TARBALL) {
    return resolve(repoRoot, process.env.CONFIGRA_TARBALL);
  }

  const build = exec("npm", ["run", "build"], repoRoot);

  expect(build.status, build.stderr).toBe(0);

  const pack = exec("npm", ["pack", "--pack-destination", workDir], repoRoot);

  expect(pack.status, pack.stderr).toBe(0);

  const tarball = readdirSync(workDir).find((name) => name.endsWith(".tgz"));

  expect(tarball).toBeDefined();

  return join(workDir, tarball ?? "");
}

beforeAll(() => {
  workDir = mkdtempSync(join(tmpdir(), "configra-smoke-"));
  consumerDir = join(workDir, "consumer");

  const tarball = packedTarball();

  mkdirSync(consumerDir);
  writeFileSync(join(consumerDir, "package.json"), JSON.stringify({ name: "consumer", private: true }));

  const install = exec("npm", ["install", "--ignore-scripts", "--no-audit", "--no-fund", tarball], consumerDir);

  expect(install.status, install.stderr).toBe(0);
});

afterAll(() => {
  if (workDir) {
    rmSync(workDir, { recursive: true, force: true });
  }
});

describe("packed CLI", () => {
  it("prints the version through the installed executable", () => {
    const result = configra("--version");

    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout.trim()).toBe(manifest.version);
  });

  it("prints help for bare configra, both aliases, and each command", () => {
    for (const args of [[], ["--help"], ["-h"], ["init", "--help"], ["update", "--help"]]) {
      const result = configra(...args);

      expect(result.status, result.stderr).toBe(0);
      expect(result.stdout).toContain("Usage: configra");
    }

    expect(configra("init", "--help").stdout).toContain("--on-conflict <action>");
  });

  it("plans a fresh project as one JSON document without prompting", () => {
    const target = join(workDir, "fresh");

    mkdirSync(target);

    const result = configra("init", "--cwd", target, "--dry-run", "--json");
    const document = JSON.parse(result.stdout) as { status: string; changes: Array<{ path: string }> };

    expect(result.status, result.stderr).toBe(0);
    expect(document.status).toBe("changes");
    expect(document.changes.map((change) => change.path)).toContain(".configra/scripts/commit-msg.mjs");
    expect(readdirSync(target)).toEqual([]);
  });

  it("packs exactly the compiled source, schemas, runtime assets, and documents", () => {
    const installed = join(consumerDir, "node_modules", "@cassidydc", "configra");
    const packed = readdirSync(installed, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => relative(installed, join(entry.parentPath, entry.name)).split(sep).join("/"))
      .sort();

    // Each source module compiles to one file, and the build copies the runtime assets beside them.
    const compiled = globSync("src/**/*.ts", { cwd: repoRoot }).map((path) =>
      path
        .split(sep)
        .join("/")
        .replace(/^src\//, "dist/")
        .replace(/\.ts$/, ".js"),
    );
    const assets = globSync("src/**/assets/**/*.*", { cwd: repoRoot })
      .map((path) => path.split(sep).join("/"))
      .filter((path) => !path.endsWith(".d.mts"))
      .map((path) => path.replace(/^src\//, "dist/"));

    expect(packed).toEqual(
      [
        ...compiled,
        ...assets,
        "dist/schemas/config.v1.json",
        "dist/schemas/output.v1.json",
        "dist/schemas/version.v1.json",
        "CHANGELOG.md",
        "LICENSE",
        "README.md",
        "package.json",
      ].sort(),
    );
  });
});
