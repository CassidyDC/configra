/**
 * VM Test Runner
 * @file Runs the smoke and consumer tests in fresh macOS and Ubuntu Tart VMs, then deletes the VMs.
 *
 * These tests install npm, Composer, and Python packages and run their code, so they never run on the development
 * Mac itself. The script clones each base image under a name that starts with `configra-test-`, copies
 * the working tree into the clone through a read-only share, installs Node.js, PHP, Composer, Python, uv, Go,
 * Rust, Git, and the programs the opt-in linters need, runs `npm run test:smoke` and `npm run test:consumer`, and
 * deletes the clone by its exact name. It runs one VM at a time, and never starts, changes, or deletes a VM it didn't create.
 *
 * Usage: `npm run test:vm` for both VMs, or `npm run test:vm -- macos` or `-- ubuntu` for one. `-- ubuntu-minimum`
 * runs Ubuntu with the lowest supported npm, PHP, Composer, Python, and uv, 11.0.0, 7.4, 2.7.0, 3.11, and
 * 0.8.0, as the consumer workflow's minimum cell does. `-- macos-quickstart` runs `dev/scripts/quickstart.sh` on macOS instead of the tests: the
 * README's quickstart from the packed tarball in a terminal, with real commits through the generated hooks.
 * Node.js is always the lowest supported release.
 * Each VM's output is also written to `.cache/test-vm/<os>.log`.
 */

import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createWriteStream, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const nodeVersion = "24.15.0";

/** The lowest supported npm, `minimums.npm` in `src/constants.ts`, which is older than the one Node.js bundles. */
const minimumNpm = "11.0.0";

const shareName = "configra";

interface Target {
  os: "macos" | "macos-quickstart" | "ubuntu" | "ubuntu-minimum";

  /** Runs only when named, not in the default run. */
  optional?: boolean;
  image: string;
  memory: number;
  cpu: number;

  /** Where the read-only share appears in the guest after `mount` runs. */
  share: string;
  provision: string;

  /** What the guest runs after unpacking the tree and installing its dependencies. */
  commands: string[];
}

/** The commands every guest runs once its programs are installed. */
const prepare = [
  'rm -rf "$HOME/configra" && mkdir -p "$HOME/configra"',
  'tar -xzf "$SHARE/tree.tgz" -C "$HOME/configra"',
  'cd "$HOME/configra"',
  "node --version && npm --version && php --version | head -1 && composer --version && git --version",
  "python3 --version && uv --version",
  "npm ci --no-audit --no-fund",
];

/** Installs the Go programs the generated checks call, at the versions the dependency set names. */
const installGoPrograms = [
  "(cd dev/dependency-sets/go && go install tool)",
  'export PATH="$(go env GOPATH)/bin:$PATH"',
  "actionlint -version",
];

/** Installs the latest stable Rust with the two tools the generated checks run. */
const installRust = [
  "curl --proto '=https' -fsSL https://sh.rustup.rs | sh -s -- -y --profile minimal --component rustfmt --component clippy",
  'export PATH="$HOME/.cargo/bin:$PATH"',
];

/**
 * Installs the PowerShell module the generated checks use, for the user who runs them, and shows the version of
 * each file linter.
 */
const installFileLinters = [
  "pwsh -NoProfile -NonInteractive -Command 'Install-Module PSScriptAnalyzer -Force -Scope CurrentUser'",
  "shellcheck --version && shfmt --version && sqlfluff --version && hadolint --version && pwsh --version",
];

/** The install tests, which fail instead of skipping when a program they need is missing. */
const runTests = [
  ...installGoPrograms,
  ...installRust,
  ...installFileLinters,
  "export CONFIGRA_EXPECT_PROGRAMS=1",
  "npm run test:smoke",
  "npm run test:consumer",
];

/** Provisions macOS with Node.js, PHP, Composer, Python, uv, Go, Git, and the file linters. */
const macosProvision = [
  'eval "$(/opt/homebrew/bin/brew shellenv)"',
  "export NONINTERACTIVE=1 HOMEBREW_NO_INSTALL_CLEANUP=1 HOMEBREW_NO_ENV_HINTS=1",
  "brew install php composer python uv go git shellcheck shfmt sqlfluff hadolint powershell",
  `curl -fsSL https://nodejs.org/dist/v${nodeVersion}/node-v${nodeVersion}-darwin-arm64.tar.gz | tar -xz -C "$HOME"`,
  `export PATH="$HOME/node-v${nodeVersion}-darwin-arm64/bin:$PATH"`,
].join("\n");

/**
 * Turns off Ubuntu's automatic updates, which start at a random time after the VM boots, and the service restarts
 * after an install. Either one can restart the guest agent, which ends the connection the tests run through.
 */
const keepGuestAgent = [
  "export NEEDRESTART_SUSPEND=1",
  "sudo systemctl mask --now apt-daily.timer apt-daily-upgrade.timer apt-daily.service apt-daily-upgrade.service",
  "sudo systemctl mask --now unattended-upgrades.service",
];

/**
 * Provisions Ubuntu with Node.js, Go, Git, the file linters, and the given PHP, Composer, Python, and uv.
 * Ubuntu's own packages stop at an older PHP, so PHP comes from the ondrej/php source. Without a version, Python
 * is Ubuntu's, and each other program is the latest release. ShellCheck is Ubuntu's too, which is older than the
 * latest.
 */
function ubuntuProvision(versions: { php?: string; composer?: string; python?: string; uv?: string } = {}): string {
  const { php, composer, python, uv } = versions;

  return [
    "export DEBIAN_FRONTEND=noninteractive",
    ...keepGuestAgent,
    "sudo mkdir -p /mnt/shared",
    "mountpoint -q /mnt/shared || sudo mount -t virtiofs com.apple.virtio-fs.automount /mnt/shared",
    "sudo -E apt-get update -qq",
    "sudo -E apt-get install -y -qq software-properties-common curl ca-certificates git unzip xz-utils python3-venv",
    "sudo -E add-apt-repository -y ppa:ondrej/php",
    "sudo -E apt-get update -qq",
    php
      ? `PHP=php${php}`
      : "PHP=$(apt-cache search --names-only '^php[0-9]+\\.[0-9]+-cli$' | cut -d' ' -f1 | sed 's/-cli$//' | sort -V | tail -1)",
    'sudo -E apt-get install -y -qq "$PHP-cli" "$PHP-mbstring" "$PHP-xml" "$PHP-zip" "$PHP-curl"',
    "curl -fsSL https://getcomposer.org/installer -o /tmp/composer-setup.php",
    `sudo php /tmp/composer-setup.php --quiet --install-dir=/usr/local/bin --filename=composer${composer ? ` --version=${composer}` : ""}`,
    `curl -fsSL https://nodejs.org/dist/v${nodeVersion}/node-v${nodeVersion}-linux-arm64.tar.xz | tar -xJ -C "$HOME"`,
    `curl -fsSL "https://go.dev/dl/$(curl -fsSL 'https://go.dev/VERSION?m=text' | head -1).linux-arm64.tar.gz" | sudo tar -xz -C /usr/local`,
    `export PATH="$HOME/node-v${nodeVersion}-linux-arm64/bin:/usr/local/go/bin:$HOME/.local/bin:$PATH"`,
    `curl -fsSL https://astral.sh/uv/${uv ? `${uv}/` : ""}install.sh | env UV_NO_MODIFY_PATH=1 sh`,
    "sudo -E apt-get install -y -qq shellcheck libicu-dev",
    "uv tool install --quiet sqlfluff",
    'sudo curl -fsSL "https://github.com/hadolint/hadolint/releases/latest/download/hadolint-linux-arm64" -o /usr/local/bin/hadolint',
    "sudo chmod +x /usr/local/bin/hadolint",
    'PWSH="$(basename "$(curl -fsSL -o /dev/null -w \'%{url_effective}\' https://github.com/PowerShell/PowerShell/releases/latest)")"',
    "sudo mkdir -p /opt/powershell",
    'curl -fsSL "https://github.com/PowerShell/PowerShell/releases/download/$PWSH/powershell-${PWSH#v}-linux-arm64.tar.gz" | sudo tar -xz -C /opt/powershell',
    "sudo chmod +x /opt/powershell/pwsh && sudo ln -sf /opt/powershell/pwsh /usr/local/bin/pwsh",
    ...(python ? [`uv python install ${python}`, `export PATH="$(dirname "$(uv python find ${python})"):$PATH"`] : []),
  ].join("\n");
}

const targets: Target[] = [
  {
    os: "macos",
    image: "ghcr.io/cirruslabs/macos-tahoe-base:latest",
    memory: 6144,
    cpu: 4,
    share: `/Volumes/My Shared Files/${shareName}`,
    provision: macosProvision,
    commands: runTests,
  },
  {
    os: "macos-quickstart",
    optional: true,
    image: "ghcr.io/cirruslabs/macos-tahoe-base:latest",
    memory: 6144,
    cpu: 4,
    share: `/Volumes/My Shared Files/${shareName}`,
    provision: `${macosProvision}\ncommand -v expect >/dev/null || brew install expect`,
    commands: ["bash dev/scripts/quickstart.sh"],
  },
  {
    os: "ubuntu",
    image: "ghcr.io/cirruslabs/ubuntu:24.04",
    memory: 4096,
    cpu: 4,
    share: `/mnt/shared/${shareName}`,
    provision: ubuntuProvision(),
    commands: runTests,
  },
  {
    os: "ubuntu-minimum",
    optional: true,
    image: "ghcr.io/cirruslabs/ubuntu:24.04",
    memory: 4096,
    cpu: 4,
    share: `/mnt/shared/${shareName}`,
    provision: ubuntuProvision({ php: "7.4", composer: "2.7.0", python: "3.11", uv: "0.8.0" }),
    commands: [`npm install --global npm@${minimumNpm}`, `test "$(npm --version)" = ${minimumNpm}`, ...runTests],
  },
];

/**
 * Runs Tart and returns its result without throwing.
 */
function tart(...args: string[]): { status: number | null; stdout: string; stderr: string } {
  const result = spawnSync("tart", args, { encoding: "utf8" });

  return { status: result.status, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
}

/**
 * Counts the macOS VMs running now, whoever created them.
 */
function runningMacGuests(): number {
  const listing = JSON.parse(tart("list", "--format", "json").stdout || "[]") as Array<{
    Name: string;
    Running?: boolean;
    State?: string;
  }>;

  return listing
    .filter((vm) => vm.Running === true || vm.State === "running")
    .filter((vm) => {
      const details = JSON.parse(tart("get", vm.Name, "--format", "json").stdout || "{}") as { OS?: string };

      return details.OS === "darwin";
    }).length;
}

/**
 * Packs the working tree, tracked files and untracked files Git doesn't ignore, into a tarball.
 */
function packWorkingTree(directory: string): void {
  const listed = spawnSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], {
    cwd: root,
    encoding: "utf8",
  });

  if (listed.status !== 0) {
    throw new Error(`git ls-files failed: ${listed.stderr}`);
  }

  // Tracked files deleted in the working tree are left out, as they would be from a commit.
  const files = listed.stdout.split("\0").filter((path) => path !== "" && existsSync(join(root, path)));
  const list = join(directory, "files.txt");

  writeFileSync(list, `${files.join("\0")}\0`);

  const packed = spawnSync("tar", ["-czf", join(directory, "tree.tgz"), "--null", "-T", list], {
    cwd: root,
    encoding: "utf8",
    env: { ...process.env, COPYFILE_DISABLE: "1" },
  });

  if (packed.status !== 0) {
    throw new Error(`tar failed: ${packed.stderr}`);
  }
}

/** Clones this run created, which are the only VMs it may stop or delete. */
const created = new Set<string>();

/** The `tart run` processes this run started, by clone name. */
const running = new Map<string, ChildProcess>();

/**
 * Stops and deletes one clone this run created, by its exact name.
 */
function removeClone(name: string): void {
  if (!created.has(name)) {
    return;
  }

  tart("stop", name, "--timeout", "30");
  running.get(name)?.kill();
  running.delete(name);
  tart("delete", name);
  created.delete(name);
}

/**
 * Waits until the guest agent answers, so `tart exec` can run commands.
 */
async function waitForAgent(name: string): Promise<void> {
  const deadline = Date.now() + 300_000;

  while (Date.now() < deadline) {
    if (tart("exec", name, "true").status === 0) {
      return;
    }

    await new Promise((resolve) => setTimeout(resolve, 3000));
  }

  throw new Error(`${name} didn't start its guest agent within 5 minutes.`);
}

/**
 * Runs a shell script in the guest, prefixing each output line and copying it to the log.
 */
function execScript(name: string, os: string, script: string, log: NodeJS.WritableStream): Promise<number> {
  return new Promise((resolve) => {
    const child = spawn("tart", ["exec", name, "bash", "-lc", script], { stdio: ["ignore", "pipe", "pipe"] });
    let pending = "";

    const forward = (chunk: Buffer) => {
      log.write(chunk);
      pending += chunk.toString("utf8");

      const lines = pending.split("\n");

      pending = lines.pop() ?? "";

      for (const line of lines) {
        process.stdout.write(`[${os}] ${line}\n`);
      }
    };

    child.stdout.on("data", forward);
    child.stderr.on("data", forward);
    child.on("close", (code) => {
      if (pending !== "") {
        process.stdout.write(`[${os}] ${pending}\n`);
      }

      resolve(code ?? 1);
    });
  });
}

/**
 * Creates a clone, runs the tests in it, and deletes it. Returns whether the tests passed.
 */
async function runTarget(target: Target, share: string, logDirectory: string): Promise<boolean> {
  const name = `configra-test-${randomBytes(4).toString("hex")}-${target.os}`;
  const log = createWriteStream(join(logDirectory, `${target.os}.log`));

  try {
    console.log(`[${target.os}] Cloning ${target.image} as ${name}`);

    const cloned = tart("clone", target.image, name);

    if (cloned.status !== 0) {
      console.error(`[${target.os}] tart clone failed: ${cloned.stderr}`);

      return false;
    }

    created.add(name);
    tart("set", name, "--memory", String(target.memory), "--cpu", String(target.cpu));

    const vm = spawn("tart", ["run", name, "--no-graphics", `--dir=${shareName}:${share}:ro`], { stdio: "ignore" });

    running.set(name, vm);
    await waitForAgent(name);

    const script = [
      "set -euo pipefail",
      `export SHARE=${JSON.stringify(target.share)}`,
      target.provision,
      ...prepare,
      ...target.commands,
    ].join("\n");

    const code = await execScript(name, target.os, script, log);

    console.log(`[${target.os}] ${code === 0 ? "Passed" : `Failed with exit code ${code}`}`);

    return code === 0;
  } catch (error) {
    console.error(`[${target.os}] ${(error as Error).message}`);

    return false;
  } finally {
    log.end();
    removeClone(name);
    console.log(`[${target.os}] Deleted ${name}`);
  }
}

/**
 * Deletes every clone this run created and exits, when the run is interrupted.
 */
function interrupt(): void {
  for (const name of [...created]) {
    removeClone(name);
  }

  process.exit(130);
}

process.on("SIGINT", interrupt);
process.on("SIGTERM", interrupt);

const requested = process.argv.slice(2);
const selected = targets.filter((target) =>
  requested.length === 0 ? !target.optional : requested.includes(target.os),
);

if (selected.length === 0) {
  console.error(
    `Unknown target ${requested.join(", ")}. Use macos, macos-quickstart, ubuntu, ubuntu-minimum, or none for macos and ubuntu.`,
  );
  process.exit(1);
}

if (spawnSync("tart", ["--version"]).status !== 0) {
  console.error("Tart isn't installed. Install it with `brew install cirruslabs/cli/tart`.");
  process.exit(1);
}

// Apple's virtualization framework runs at most two macOS guests at once.
if (selected.some((target) => target.os.startsWith("macos")) && runningMacGuests() >= 2) {
  console.error("macOS runs at most two macOS VMs at once, and two are running. Stop one and try again.");
  process.exit(1);
}

const share = mkdtempSync(join(tmpdir(), "configra-vm-"));
const logDirectory = join(root, ".cache", "test-vm");

mkdirSync(logDirectory, { recursive: true });

try {
  packWorkingTree(share);

  const results: Array<{ os: string; passed: boolean }> = [];

  // One VM at a time: with two on a 16 GB Mac, the tests ran up to four times as long and Tart lost the Ubuntu VM.
  for (const target of selected) {
    results.push({ os: target.os, passed: await runTarget(target, share, logDirectory) });
  }

  console.log(results.map(({ os, passed }) => `${os}: ${passed ? "passed" : "failed"}`).join("\n"));
  process.exitCode = results.every(({ passed }) => passed) ? 0 : 1;
} finally {
  rmSync(share, { recursive: true, force: true });
}
