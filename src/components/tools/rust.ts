/**
 * Rust's own tools, which Cargo runs: rustfmt, which formats the crate or workspace, and Clippy, which lints
 * it. Both come with the Rust toolchain, which Configra never installs.
 */

import { tauriDirectory } from "../../constants.js";
import type { CommandSpec, FileContribution, ResolvedCheck, ResolvedSettings, ToolId } from "../../contracts.js";
import { rustExclusions } from "../exclusions.js";
import { configraFile, emptyContribution, scriptAsset, wholeProjectPresets } from "./shared.js";
import type { ToolDefinition } from "./types.js";

/** The generated helper that runs Cargo in a Tauri app's Rust directory. */
const cargoScript = configraFile("scripts/cargo");

/**
 * Returns a Cargo command for the project's crate. Cargo and rustup read their own configuration from the
 * directory they run in, so a Tauri app's commands run in `src-tauri/`, through a helper that works the same in
 * every shell.
 */
function cargo(settings: ResolvedSettings, ...args: string[]): CommandSpec {
  return isAtRoot(settings)
    ? { executable: "cargo", args }
    : { executable: "node", args: [cargoScript, tauriDirectory, ...args] };
}

/**
 * Returns whether the crate or workspace is at the project root.
 */
function isAtRoot({ native }: ResolvedSettings): boolean {
  return native.cargo?.directory !== tauriDirectory;
}

/**
 * Returns the generated helper, when the commands need it.
 */
function cargoFile(tool: ToolId, settings: ResolvedSettings): FileContribution[] {
  return isAtRoot(settings)
    ? []
    : [
        {
          tool,
          path: cargoScript,
          ownership: "file",
          content: scriptAsset(new URL("./assets/cargo.mjs", import.meta.url), cargoScript),
          reason: `Runs Cargo in ${tauriDirectory}/ on every platform`,
          executable: true,
        },
      ];
}

/** Why a Rust tool has nothing to check. */
const idle = ({ native, selections }: ResolvedSettings): string | undefined =>
  native.cargo === undefined
    ? `there's no Cargo.toml in the project${selections.project === "tauri" ? ` or in ${tauriDirectory}/` : ""}`
    : undefined;

const idleRemedy = "Create the crate first, such as with `cargo init`";

export const rustfmtTool: ToolDefinition = {
  id: "rustfmt",
  label: "rustfmt",
  description: "Formats the Rust crate or workspace.",
  languages: ["rust"],
  presets: wholeProjectPresets,
  exclusions: rustExclusions,
  prerequisites: [{ name: "rustfmt", executable: "cargo", args: ["fmt", "--version"], neededFor: "Rust formatting" }],
  idle,
  idleRemedy,
  checks: (settings): ResolvedCheck[] => [
    {
      id: "rustfmt",
      tool: "rustfmt",
      script: "format:check",
      command: cargo(settings, "fmt", "--all", "--check"),
      fixCommand: cargo(settings, "fmt", "--all"),
      hook: "pre-commit",
      extensions: ["rs"],
      usesStagedFiles: false,
      direct: true,
      aggregate: "format",
    },
  ],
  render: (settings) => {
    const contribution = emptyContribution();

    contribution.files.push(...cargoFile("rustfmt", settings));

    return contribution;
  },
};

export const clippyTool: ToolDefinition = {
  id: "clippy",
  label: "Clippy",
  description: "Lints the Rust crate or workspace.",
  languages: ["rust"],
  presets: wholeProjectPresets,
  exclusions: rustExclusions,
  optIn: true,
  prerequisites: [{ name: "clippy", executable: "cargo", args: ["clippy", "--version"], neededFor: "Rust analysis" }],
  idle,
  idleRemedy,
  checks: (settings): ResolvedCheck[] => [
    {
      id: "clippy",
      tool: "clippy",
      script: "lint:rust",
      command: cargo(settings, "clippy", "--workspace", "--all-targets", "--", "-D", "warnings"),
      extensions: ["rs"],
      usesStagedFiles: false,
      direct: true,
      aggregate: "lint",
    },
  ],
  render: (settings) => {
    const contribution = emptyContribution();

    contribution.files.push(...cargoFile("clippy", settings));

    return contribution;
  },
};
