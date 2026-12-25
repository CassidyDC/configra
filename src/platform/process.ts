import spawn from "cross-spawn";
import { lstatSync } from "node:fs";
import { win32 } from "node:path";

/**
 * The result of a finished child process.
 */
export interface ProcessResult {
  status: number | null;
  stdout: string;
  stderr: string;
  error?: Error;
}

/**
 * Where a streamed command's output goes: the terminal, or stderr so JSON on stdout stays one document.
 */
export type StreamTarget = "inherit" | "stderr";

/**
 * Runs commands. Injected so tests can run without real executables.
 */
export interface ProcessRunner {
  /** Runs a short command and captures its output. */
  run: (executable: string, args: string[], cwd: string) => ProcessResult;

  /** Runs a long command, such as an install, and passes its output through. */
  stream: (
    executable: string,
    args: string[],
    cwd: string,
    target: StreamTarget,
  ) => Omit<ProcessResult, "stdout" | "stderr">;
}

/**
 * Returns the environment for the commands Configra runs. When Configra itself runs through
 * `npx --package <spec> configra`, npx sets `npm_config_package`, and the `npx --no -- lefthook install` that
 * activates the hooks would read it and refuse to run, so it's left out.
 */
export function childEnvironment(environment: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(environment).filter(([key]) => key.toLowerCase() !== "npm_config_package"));
}

/**
 * Finds a program in the directories the Windows `PATH` lists, by the extensions in `PATHEXT`. Windows itself
 * looks in the current directory first, and so does cross-spawn, so a `git.exe` or `npm.cmd` in a project
 * would run instead of the installed one.
 */
export function windowsProgram(
  name: string,
  environment: NodeJS.ProcessEnv,
  exists: (path: string) => boolean = isProgramFile,
): string | undefined {
  const variable = (wanted: string) => Object.entries(environment).find(([key]) => key.toUpperCase() === wanted)?.[1];
  const extensions = (variable("PATHEXT") || ".COM;.EXE;.BAT;.CMD").split(";").filter((extension) => extension !== "");
  const isComplete = extensions.some((extension) => name.toLowerCase().endsWith(extension.toLowerCase()));

  // A relative entry, such as `.`, names a directory in the project too.
  const directories = (variable("PATH") ?? "")
    .split(";")
    .map((entry) => entry.replace(/^"(.*)"$/, "$1"))
    .filter((entry) => win32.isAbsolute(entry));

  return directories
    .flatMap((directory) =>
      (isComplete ? [""] : extensions).map((extension) => win32.join(directory, name + extension)),
    )
    .find(exists);
}

/**
 * Returns whether a path holds a program. It doesn't follow links, because the ones Windows makes for Microsoft Store
 * programs can't be followed.
 */
function isProgramFile(path: string): boolean {
  try {
    return !lstatSync(path).isDirectory();
  } catch {
    return false;
  }
}

/**
 * Returns the program to start for an executable: the name or path itself, and on Windows the file a name stands for,
 * or undefined when no directory in `PATH` has it.
 */
function locate(executable: string, environment: NodeJS.ProcessEnv): string | undefined {
  return process.platform !== "win32" || /[\\/]/.test(executable)
    ? executable
    : windowsProgram(executable, environment);
}

/**
 * The error Node.js reports for a program that doesn't exist.
 */
function notFound(executable: string): Error {
  return Object.assign(new Error(`spawn ${executable} ENOENT`), { code: "ENOENT" });
}

/**
 * Runs an executable without a shell, resolving Windows `.cmd` shims through cross-spawn.
 */
export const systemRunner: ProcessRunner = {
  run: (executable, args, cwd) => {
    const env = childEnvironment();
    const program = locate(executable, env);

    if (program === undefined) {
      return { status: null, stdout: "", stderr: "", error: notFound(executable) };
    }

    const result = spawn.sync(program, args, {
      cwd,

      // Batch files, such as Composer's, look programs up themselves, and this keeps them out of the project too. An
      // install doesn't set it, because a package's own scripts may rely on the current directory.
      env: { ...env, NoDefaultCurrentDirectoryInExePath: "1" },
      encoding: "utf8",
      windowsHide: true,
      timeout: 30_000,
    });

    return {
      status: result.status,
      stdout: result.stdout ?? "",
      stderr: result.stderr ?? "",
      ...(result.error ? { error: result.error } : {}),
    };
  },
  stream: (executable, args, cwd, target) => {
    const env = childEnvironment();
    const program = locate(executable, env);

    if (program === undefined) {
      return { status: null, error: notFound(executable) };
    }

    const result = spawn.sync(program, args, {
      cwd,
      env,
      stdio: target === "inherit" ? "inherit" : ["ignore", process.stderr, process.stderr],
      windowsHide: true,
    });

    return { status: result.status, ...(result.error ? { error: result.error } : {}) };
  },
};

/**
 * Runs a version command and returns the first version number in its output, or null when the
 * executable is missing or fails.
 */
export function probeVersion(runner: ProcessRunner, executable: string, args: string[], cwd: string): string | null {
  const result = runner.run(executable, args, cwd);

  if (result.error || result.status !== 0) {
    return null;
  }

  return /(\d+\.\d+(?:\.\d+)?)/.exec(`${result.stdout}\n${result.stderr}`)?.[1] ?? null;
}
