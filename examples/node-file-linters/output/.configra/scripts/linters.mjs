#!/usr/bin/env node
// Managed by Configra. Change the exclusions in .configra/config.json.
//
// Runs a linter or formatter that npm doesn't provide on the project's files. Used by package scripts and the
// `pre-commit` hook:
//   node .configra/scripts/linters.mjs <program> [--fix] [--option=value...] [paths...]
// The program is shellcheck, shfmt, sqlfluff, hadolint, or psscriptanalyzer, and gets the options as they are.
// Without paths, it covers every matching file in the project. Uses only Node.js built-ins, so it runs without
// Configra.

import { spawnSync } from "node:child_process";
import { batches, collectFiles, nodeSupported, pathArguments } from "./files.mjs";

/** The directories and files the checks skip. */
export const excluded = ["node_modules/", "vendor/", "build/", "dist/", ".configra/", ".cache/", "*.min.js", "*.min.css"];

/**
 * Analyzes the files whose paths arrive as JSON on standard input, so no path is read as PowerShell code or as
 * a wildcard, and prints each finding on a line of its own. The settings' severities leave out a file that
 * doesn't parse, so the script parses each one itself. A fix also adds a byte order mark, which it removes again.
 */
const analyzeScripts = `
$ErrorActionPreference = 'Stop'
if (-not (Get-Command Invoke-ScriptAnalyzer -ErrorAction Ignore)) {
  [Console]::Error.WriteLine("PSScriptAnalyzer isn't installed. Run \`Install-Module PSScriptAnalyzer -Scope CurrentUser\` in PowerShell.")
  exit 1
}
$request = [Console]::In.ReadToEnd() | ConvertFrom-Json
$options = @{ Fix = $request.fix }
if (Test-Path ./PSScriptAnalyzerSettings.psd1) { $options.Settings = './PSScriptAnalyzerSettings.psd1' }
function Test-Mark($bytes) { $bytes.Length -ge 3 -and $bytes[0] -eq 0xEF -and $bytes[1] -eq 0xBB -and $bytes[2] -eq 0xBF }
$found = @(foreach ($file in $request.files) {
  $path = (Resolve-Path -LiteralPath $file).ProviderPath
  $tokens = $null
  $problems = $null
  [void][System.Management.Automation.Language.Parser]::ParseFile($path, [ref]$tokens, [ref]$problems)
  if ($problems.Count -gt 0) {
    foreach ($problem in $problems) {
      '{0}:{1}:{2} ParseError: {3}' -f $file, $problem.Extent.StartLineNumber, $problem.Extent.StartColumnNumber, $problem.Message
    }
    continue
  }
  $marked = Test-Mark ([IO.File]::ReadAllBytes($path))
  Invoke-ScriptAnalyzer -Path ([WildcardPattern]::Escape($path)) @options |
    ForEach-Object { '{0}:{1}:{2} {3} {4}: {5}' -f $file, $_.Line, $_.Column, $_.Severity, $_.RuleName, $_.Message }
  if ($request.fix -and -not $marked) {
    $bytes = [IO.File]::ReadAllBytes($path)
    if (Test-Mark $bytes) { [IO.File]::WriteAllBytes($path, [byte[]]($bytes | Select-Object -Skip 3)) }
  }
})
$found
if ($found.Count -gt 0) { exit 1 }
`;

const isShellScript = (path) => /\.(sh|bash)$/.test(path);

/**
 * Returns whether a file is a Dockerfile, such as `Dockerfile`, `Dockerfile.dev`, or `app.Dockerfile`.
 */
export function isDockerfile(path) {
  const name = path.split("/").at(-1) ?? "";

  return /^(Dockerfile|Containerfile)(\..+)?$|\.(Dockerfile|dockerfile)$/.test(name) && !name.endsWith(".dockerignore");
}

/** The files each program checks, the commands that check and fix them, and where a missing program comes from. */
const programs = {
  shellcheck: {
    covers: isShellScript,
    check: ["shellcheck"],
    missing: "ShellCheck isn't installed or isn't on PATH. See https://github.com/koalaman/shellcheck#installing.",
  },
  shfmt: {
    covers: isShellScript,
    check: ["shfmt", "-d"],
    fix: ["shfmt", "-l", "-w"],
    missing: "shfmt isn't installed or isn't on PATH. See https://github.com/mvdan/sh#shfmt.",
  },
  sqlfluff: {
    covers: (path) => path.endsWith(".sql"),
    check: ["sqlfluff", "lint"],
    fix: ["sqlfluff", "fix"],
    missing: "SQLFluff isn't installed or isn't on PATH. Install it with `uv tool install sqlfluff`.",
  },
  hadolint: {
    covers: isDockerfile,
    check: ["hadolint"],
    missing: "Hadolint isn't installed or isn't on PATH. See https://github.com/hadolint/hadolint#install.",
  },
  psscriptanalyzer: {
    covers: (path) => /\.(ps1|psm1|psd1)$/i.test(path),
    check: ["pwsh", "-NoProfile", "-NonInteractive", "-Command", analyzeScripts],
    missing: "PowerShell 7 isn't installed or isn't on PATH. See https://aka.ms/powershell.",
    readsInput: true,
  },
};

/**
 * Returns whether a program checks a file.
 */
export function covers(program, path) {
  return programs[program].covers(path);
}

/**
 * Runs the program on the files and returns the exit code.
 */
export function runLinter(program, files, { fix = false, options = [] } = {}, run = spawnSync) {
  const { check, fix: fixer = check, missing, readsInput = false } = programs[program];
  const [executable, ...args] = [...(fix ? fixer : check), ...options];
  let status = 0;

  // The console's encoding on Windows may not hold every character of a path, so JSON escapes do.
  const input = JSON.stringify({ files, fix }).replaceAll(
    /[^\x20-\x7e]/g,
    (character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );

  const runs = readsInput ? (files.length > 0 ? [[]] : []) : batches(files, [executable, ...args, ""].join(" ").length);

  for (const batch of runs) {
    const result = run(executable, [...args, ...batch], {
      ...(readsInput ? { input } : {}),
      stdio: [readsInput ? "pipe" : "ignore", "inherit", "inherit"],
    });

    if (result.error) {
      process.stderr.write(
        result.error.code === "ENOENT" ? `${missing}\n` : `${executable} didn't run: ${result.error.message}\n`,
      );

      return 1;
    }

    status ||= result.status ?? 1;
  }

  return status;
}

if (!nodeSupported(process.versions.node)) {
  process.stderr.write(`This check needs Node.js 24.15 or later, but ${process.version} is running.\n`);
  process.exit(1);
}

if (import.meta.main) {
  const [program, ...rest] = process.argv.slice(2);
  const first = rest.findIndex((arg) => arg === "--" || !arg.startsWith("--"));
  const options = first === -1 ? rest : rest.slice(0, first);
  const paths = pathArguments(first === -1 ? [] : rest.slice(first));

  process.exitCode = runLinter(
    program,
    collectFiles(paths, excluded, (path) => covers(program, path)),
    { fix: options.includes("--fix"), options: options.filter((option) => option !== "--fix") },
  );
}
