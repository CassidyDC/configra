/**
 * actionlint, which checks GitHub Actions workflow files. npm doesn't provide it, so the developer installs
 * it, and the generated workflow installs the version Configra ships with.
 */

import { goVersions } from "../dependency-ranges.js";
import { workflowDirectory } from "./github-actions.js";
import { emptyContribution, goInstall } from "./shared.js";
import type { ToolDefinition } from "./types.js";

export const actionlintTool: ToolDefinition = {
  id: "actionlint",
  label: "actionlint",
  description: "Checks GitHub Actions workflow files. Install actionlint yourself, because npm doesn't provide it.",
  languages: [],
  rootOnly: true,
  optIn: true,
  prerequisites: [
    {
      name: "actionlint",
      args: ["-version"],
      neededFor: "GitHub Actions workflow checks",
      workflowInstall: [
        goInstall(`github.com/rhysd/actionlint/cmd/actionlint@${goVersions.actionlint}`),
        'echo "$(go env GOPATH)/bin" >> "$GITHUB_PATH"',
      ],
    },
  ],
  // actionlint fails when it finds no workflow file.
  idle: (settings) =>
    settings.hasWorkflows || settings.selections.tools.includes("github-actions")
      ? undefined
      : `${workflowDirectory} has no workflow files`,
  idleRemedy: "Add the workflow first, select github-actions too",
  checks: () => [
    {
      id: "actionlint",
      tool: "actionlint",
      script: "lint:actions",
      command: { executable: "actionlint", args: [] },
      hook: "pre-commit",
      extensions: [],
      globs: [`${workflowDirectory}/*.{yml,yaml}`],
      stagedArgs: [],
      usesStagedFiles: true,
      direct: true,
      aggregate: "lint",
    },
  ],
  render: () => emptyContribution(),
};
