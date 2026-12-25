/**
 * Runs a generated pre-commit hook with real Lefthook, to see where each staged file is routed.
 */

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = fileURLToPath(new URL("../", import.meta.url));
const isWindows = process.platform === "win32";
const lefthookBin = join(repoRoot, "node_modules", ".bin", isWindows ? "lefthook.cmd" : "lefthook");

/**
 * Stages the given files in a new repository and runs the project's pre-commit hook, with each command
 * replaced by a script that records the directory it ran in and the files it was given. Returns the files
 * each check got, by `<directory>: <check>`, with the directory relative to the project and the check's ID
 * as the hook names it, such as `eslint`.
 */
export function recordStagedRun(root: string, staged: string[]): Map<string, string[]> {
  const record = join(root, "..", "record.mjs").replaceAll("\\", "/");
  const log = join(root, "..", "record.log");

  writeFileSync(
    record,
    [
      'import { appendFileSync } from "node:fs";',
      "const [log, check, ...files] = process.argv.slice(2);",
      "appendFileSync(log, `${JSON.stringify({ check, cwd: process.cwd(), files })}\\n`);",
      "",
    ].join("\n"),
  );

  let check = "";

  // A command is named after its check, with its directory in front in a nested package.
  const stubbed = readFileSync(join(root, "lefthook.yml"), "utf8")
    .split("\n")
    .map((line) => {
      const name = /^ {4}"?([^" ][^"]*?)"?:$/.exec(line)?.[1];
      const run = /^( +run: ).*?(\{staged_files\}|\{1\})?$/.exec(line);

      if (name !== undefined) {
        check = name.split(":").at(-1) as string;
      }

      return run ? `${run[1]}node "${record}" "${log.replaceAll("\\", "/")}" ${check} ${run[2] ?? ""}` : line;
    })
    .join("\n");

  writeFileSync(join(root, "lefthook.yml"), stubbed);

  const git = (...args: string[]) => {
    const result = spawnSync("git", args, { cwd: root, encoding: "utf8" });

    if (result.status !== 0) {
      throw new Error(`git ${args.join(" ")} failed: ${result.stderr}`);
    }
  };

  // A second run in the same project starts a new record. Ignored files are staged too, so a test can
  // show that the hook skips them.
  rmSync(log, { force: true });
  git("init", "-q");
  git("config", "core.autocrlf", "false");
  git("add", "--force", "--", ...staged);

  const run = spawnSync(isWindows ? `"${lefthookBin}"` : lefthookBin, ["run", "pre-commit"], {
    cwd: root,
    encoding: "utf8",
    shell: isWindows,
  });

  if (run.status !== 0) {
    throw new Error(`lefthook run pre-commit failed: ${run.stdout}${run.stderr}`);
  }

  // Only the native call expands a Windows short name such as `RUNNER~1`, which the temporary directory's
  // path can hold and the directory Lefthook runs a command in doesn't.
  const projectRoot = realpathSync.native(root);
  const seen = new Map<string, string[]>();

  for (const line of existsSync(log) ? readFileSync(log, "utf8").trim().split("\n") : []) {
    const entry = JSON.parse(line) as { check: string; cwd: string; files: string[] };
    const directory = relative(projectRoot, realpathSync.native(entry.cwd)).replaceAll("\\", "/") || ".";

    seen.set(
      `${directory}: ${entry.check}`,
      entry.files.map((file) => file.replaceAll("\\", "/").replace(/^\.\//, "")).sort(),
    );
  }

  return seen;
}
