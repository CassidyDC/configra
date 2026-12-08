import spawn from "cross-spawn";
import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import { globSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { Value } from "typebox/value";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import manifest from "../../package.json" with { type: "json" };
import type { OutputDocument } from "../../src/cli/output/document.js";

const repoRoot = fileURLToPath(new URL("../../", import.meta.url));
const isWindows = process.platform === "win32";
let workDir = "";
let consumerDir = "";

/**
 * Runs a command without a shell. cross-spawn resolves Windows `.cmd` shims, as the CLI's own runner does.
 */
function exec(command: string, args: string[], cwd: string): SpawnSyncReturns<string> {
  return spawn.sync(command, args, { cwd, encoding: "utf8" });
}

/**
 * Runs the installed `configra` executable or Windows shim from the consumer.
 */
function configra(...args: string[]): SpawnSyncReturns<string> {
  return exec(join(consumerDir, "node_modules", ".bin", isWindows ? "configra.cmd" : "configra"), args, consumerDir);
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

describe("calling the packed CLI from another tool", () => {
  /**
   * Resolves a package path from the consumer, as a tool that depends on Configra does, so the `exports`
   * map applies.
   */
  function resolveFromConsumer(path: string): string {
    return createRequire(join(consumerDir, "package.json")).resolve(path);
  }

  /**
   * Resolves the CLI as Devella does: through the package's manifest and its `bin` entry.
   */
  function cliPath(): string {
    const manifestPath = resolveFromConsumer("@cassidydc/configra/package.json");
    const { bin } = JSON.parse(readFileSync(manifestPath, "utf8")) as { bin: { configra: string } };

    return join(dirname(manifestPath), bin.configra);
  }

  /**
   * Reads a published schema through its package subpath.
   */
  function schema(name: "config" | "output" | "version"): object {
    return JSON.parse(
      readFileSync(resolveFromConsumer(`@cassidydc/configra/schemas/${name}.v1.json`), "utf8"),
    ) as object;
  }

  /**
   * Returns why a value doesn't match a published schema.
   */
  function schemaErrors(name: "config" | "output" | "version", value: unknown): string[] {
    return [...Value.Errors(schema(name), value)].map((error) => `${error.instancePath} ${error.message}`);
  }

  /**
   * Runs the CLI with this Node.js and `--json` from the caller's directory, and checks that stdout is one
   * document that matches the published output schema and the exit code.
   */
  function call(caller: string, ...args: string[]): OutputDocument {
    const result = spawnSync(process.execPath, [cliPath(), ...args, "--json"], { cwd: caller, encoding: "utf8" });
    const document = JSON.parse(result.stdout) as OutputDocument;

    expect(schemaErrors("output", document)).toEqual([]);
    expect(result.status, result.stderr).toBe(document.exitCode);

    return document;
  }

  /**
   * Summarizes what a caller reads from a document to decide what ran and what it still has to approve.
   */
  function outcome(document: OutputDocument): unknown {
    return {
      status: document.status,
      phases: document.phases?.map((phase) => [phase.phase, phase.status]),
      commands: document.commands.map((command) => [command.phase, command.manager, command.approved]),
    };
  }

  it("exposes only the manifest and the published schemas", () => {
    expect(() => resolveFromConsumer("@cassidydc/configra/dist/cli/index.js")).toThrow(
      expect.objectContaining({ code: "ERR_PACKAGE_PATH_NOT_EXPORTED" }),
    );

    const version = spawnSync(process.execPath, [cliPath(), "--version", "--json"], { encoding: "utf8" });

    expect(version.status, version.stderr).toBe(0);
    expect(schemaErrors("version", JSON.parse(version.stdout))).toEqual([]);
  });

  it("answers the calls Devella makes with one valid document each", () => {
    const caller = join(workDir, "caller");
    const site = join(caller, "site");
    const plugin = "wp-content/plugins/shop";
    const selections = {
      version: 1,
      project: "wordpress-site",
      packages: [plugin],
      commitMessages: "conventional",
      wordpress: { packages: { [plugin]: { prefix: "shop", textDomain: "shop" } } },
    };

    mkdirSync(join(site, plugin), { recursive: true });
    writeFileSync(join(site, "wp-config.php"), "<?php\n");
    writeFileSync(join(site, plugin, "shop.php"), "<?php\n/**\n * Plugin Name: Shop\n */\n");
    writeFileSync(join(caller, "selections.json"), JSON.stringify(selections));

    // Without --install, the install and hook commands are listed for the caller to approve, not run.
    expect(outcome(call(caller, "init", "--cwd", "site", "--config", "selections.json"))).toEqual({
      status: "changes",
      phases: [["apply", "done"]],
      commands: [
        ["install", "npm", false],
        ["install", "composer", false],
        ["activate-hooks", undefined, false],
      ],
    });

    const saved = JSON.parse(readFileSync(join(site, ".configra/config.json"), "utf8")) as Record<string, unknown>;

    expect(schemaErrors("config", saved)).toEqual([]);

    // Composer stays listed until an install reconciles composer.lock.
    expect(outcome(call(caller, "update", "--cwd", "site"))).toEqual({
      status: "ok",
      phases: [["apply", "skipped"]],
      commands: [["install", "composer", false]],
    });

    writeFileSync(join(caller, "edited.json"), JSON.stringify({ ...saved, commitMessages: "plain" }));
    expect(outcome(call(caller, "update", "--cwd", "site", "--config", "edited.json"))).toEqual({
      status: "changes",
      phases: [["apply", "done"]],
      commands: [["install", "composer", false]],
    });
    expect(JSON.parse(readFileSync(join(site, ".configra/config.json"), "utf8"))).toMatchObject({
      commitMessages: "plain",
    });
  });
});
