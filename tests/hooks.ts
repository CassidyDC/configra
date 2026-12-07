/**
 * Runs a generated pre-commit hook with real Lefthook, to see where each staged file is routed.
 */

import { spawnSync } from "node:child_process";
import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = fileURLToPath(new URL("../", import.meta.url));
const isWindows = process.platform === "win32";
const lefthookBin = join(repoRoot, "node_modules", ".bin", isWindows ? "lefthook.cmd" : "lefthook");

/**
 * Stages the given files in a new repository and runs the project's pre-commit hook, with each tool
 * replaced by a script that records the directory it ran in and the files it was given. Returns the files
 * each tool got, by `<directory>: <tool>`, with the directory relative to the project.
 */
export function recordStagedRun(root: string, staged: string[]): Map<string, string[]> {
  const record = join(root, "..", "record.mjs").replaceAll("\\", "/");
  const log = join(root, "..", "record.log");

  writeFileSync(
    record,
    [
      'import { appendFileSync } from "node:fs";',
      "const [log, tool, ...files] = process.argv.slice(2);",
      "appendFileSync(log, `${JSON.stringify({ tool, cwd: process.cwd(), files })}\\n`);",
      "",
    ].join("\n"),
  );

  const stubbed = readFileSync(join(root, "lefthook.yml"), "utf8").replaceAll(
    /^( +run: ).*?(prettier|markdownlint-cli2|eslint|stylelint|php-lint|phpcs|phpstan|commit-msg)\b.*?(\{staged_files\}|\{1\})?$/gm,
    (_line, indent: string, tool: string, files?: string) =>
      `${indent}node "${record}" "${log.replaceAll("\\", "/")}" ${tool} ${files ?? ""}`,
  );

  writeFileSync(join(root, "lefthook.yml"), stubbed);

  const git = (...args: string[]) => {
    const result = spawnSync("git", args, { cwd: root, encoding: "utf8" });

    if (result.status !== 0) {
      throw new Error(`git ${args.join(" ")} failed: ${result.stderr}`);
    }
  };

  git("init", "-q");
  git("config", "core.autocrlf", "false");
  git("add", "--", ...staged);

  const run = spawnSync(isWindows ? `"${lefthookBin}"` : lefthookBin, ["run", "pre-commit"], {
    cwd: root,
    encoding: "utf8",
    shell: isWindows,
  });

  if (run.status !== 0) {
    throw new Error(`lefthook run pre-commit failed: ${run.stdout}${run.stderr}`);
  }

  const seen = new Map<string, string[]>();

  for (const line of readFileSync(log, "utf8").trim().split("\n")) {
    const entry = JSON.parse(line) as { tool: string; cwd: string; files: string[] };
    const directory = relative(realpathSync(root), realpathSync(entry.cwd)).replaceAll("\\", "/") || ".";

    seen.set(
      `${directory}: ${entry.tool}`,
      entry.files.map((file) => file.replaceAll("\\", "/").replace(/^\.\//, "")).sort(),
    );
  }

  return seen;
}
