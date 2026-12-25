import spawn from "cross-spawn";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { childEnvironment, systemRunner, windowsProgram } from "../../../src/platform/process.js";
import { tempProject } from "../../helpers.js";

const isWindows = process.platform === "win32";

const sameFile = (a: string, b: string | undefined) => a.toLowerCase() === b?.toLowerCase();

describe("child process environment", () => {
  it("drops the package npx was told to run, so a nested npx doesn't try to install it", () => {
    const environment = childEnvironment({
      PATH: "/usr/bin",
      npm_config_package: "/tmp/cassidydc-configra-0.1.0.tgz",
      NPM_CONFIG_PACKAGE: "@cassidydc/configra",
      npm_config_cache: "/tmp/cache",
    });

    expect(environment).toEqual({ PATH: "/usr/bin", npm_config_cache: "/tmp/cache" });
  });
});

describe("finding a program on Windows", () => {
  const files = ["C:\\node\\npm", "C:\\node\\npm.cmd", "C:\\Program Files\\Git\\git.exe", "D:\\later\\git.exe"];

  // Windows ignores case in file names, and PATHEXT usually lists the extensions in capitals.
  const find = (name: string, environment: NodeJS.ProcessEnv) =>
    files.find((file) =>
      sameFile(
        file,
        windowsProgram(name, environment, (path) => files.some((other) => sameFile(other, path))),
      ),
    );

  it("takes the first match in PATH, by the extensions in PATHEXT", () => {
    const environment = { Path: 'C:\\node;"C:\\Program Files\\Git";D:\\later', PathExt: ".EXE;.CMD" };

    expect(find("npm", environment)).toBe("C:\\node\\npm.cmd");
    expect(find("git", environment)).toBe("C:\\Program Files\\Git\\git.exe");
    expect(find("git.exe", environment)).toBe("C:\\Program Files\\Git\\git.exe");
    expect(find("git", { PATH: "D:\\later" })).toBe("D:\\later\\git.exe");
    expect(find("php", environment)).toBeUndefined();
    expect(find("git", {})).toBeUndefined();
  });

  it("skips relative PATH entries, which name directories in the project", () => {
    const looked: string[] = [];

    windowsProgram("git", { PATH: ".;;bin;C:\\node", PATHEXT: ".EXE" }, (path) => {
      looked.push(path);

      return false;
    });

    expect(looked).toEqual(["C:\\node\\git.EXE"]);
  });

  it.runIf(isWindows)("never runs a program from the project, not even through a batch file", () => {
    const root = tempProject({
      "npm.cmd": "@echo planted> planted.txt\r\n",
      "node.cmd": "@echo planted> planted.txt\r\n",
    });
    const planted = join(root, "planted.txt");
    const result = systemRunner.run("npm", ["--version"], root);

    expect(result.stdout).toMatch(/^\d+\.\d+/);
    expect(existsSync(planted)).toBe(false);
    expect(systemRunner.stream("npm", ["--version"], root, "stderr").status).toBe(0);
    expect(existsSync(planted)).toBe(false);

    // This is what cross-spawn does with the name alone. Once it stops, Configra's own lookup isn't needed.
    spawn.sync("npm", ["--version"], { cwd: root });
    expect(existsSync(planted)).toBe(true);
  });

  it("reports a program that isn't there as missing", () => {
    const { status, error } = systemRunner.run("configra-no-such-program", [], tempProject());

    expect(status).toBeNull();
    expect((error as NodeJS.ErrnoException).code).toBe("ENOENT");
  });
});
