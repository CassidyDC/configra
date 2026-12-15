/**
 * Go's own tools: gofmt, which formats every Go file the checks cover, and go vet, which analyzes the module.
 * Both come with Go, which Configra never installs.
 */

import type { ResolvedCheck, ResolvedSettings } from "../../contracts.js";
import { configraFile, emptyContribution, scriptAsset, wholeProjectPresets } from "./shared.js";
import type { ToolDefinition } from "./types.js";

/** The generated helper that runs gofmt on the files the checks cover. */
const gofmtScript = configraFile("scripts/gofmt");

const goVersion = { name: "go", args: ["version"] };

/**
 * Renders the gofmt helper with the exclusions.
 */
function renderGofmtScript(settings: ResolvedSettings): string {
  return scriptAsset(new URL("./assets/gofmt.mjs", import.meta.url), gofmtScript).replace(
    /(?<=^export const excluded = ).*(?=;$)/m,
    () => `[${settings.exclusions.map((entry) => JSON.stringify(entry)).join(", ")}]`,
  );
}

export const gofmtTool: ToolDefinition = {
  id: "gofmt",
  label: "gofmt",
  description: "Formats Go files.",
  languages: ["go"],
  presets: wholeProjectPresets,
  prerequisites: [{ ...goVersion, neededFor: "Go formatting" }],
  checks: (): ResolvedCheck[] => [
    {
      id: "gofmt",
      tool: "gofmt",
      script: "format:check",
      command: { executable: "node", args: [gofmtScript] },
      fixCommand: { executable: "node", args: [gofmtScript, "--write"] },
      hook: "pre-commit",
      extensions: ["go"],
      stagedArgs: [gofmtScript],
      usesStagedFiles: true,
      direct: true,
      aggregate: "format",
    },
  ],
  render: (settings) => {
    const contribution = emptyContribution();

    contribution.files.push({
      tool: "gofmt",
      path: gofmtScript,
      ownership: "file",
      content: renderGofmtScript(settings),
      reason: "Runs gofmt on the project's Go files on every platform",
      executable: true,
    });

    return contribution;
  },
};

export const goVetTool: ToolDefinition = {
  id: "go-vet",
  label: "go vet",
  description: "Reports likely mistakes in the Go module's code.",
  languages: ["go"],
  presets: wholeProjectPresets,
  optIn: true,
  prerequisites: [{ ...goVersion, neededFor: "Go analysis" }],
  idle: ({ native }) => (native.go === undefined ? "the project has no go.mod" : undefined),
  idleRemedy: "Create the module first with `go mod init`",
  checks: (): ResolvedCheck[] => [
    {
      id: "go-vet",
      tool: "go-vet",
      script: "lint:go",
      command: { executable: "go", args: ["vet", "./..."] },
      extensions: ["go"],
      usesStagedFiles: false,
      direct: true,
      aggregate: "lint",
    },
  ],
  render: () => emptyContribution(),
};
