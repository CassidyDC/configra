/**
 * Maps parsed flags to the workflow request the generator runs.
 */

import type { WorkflowRequest } from "../generator/workflow.js";
import type { ParsedArgs } from "./args.js";

/**
 * Returns the workflow request for parsed arguments, leaving out the flags only the CLI reads.
 */
export function workflowRequest(args: ParsedArgs): WorkflowRequest {
  return {
    ...(args.cwd !== undefined ? { cwd: args.cwd } : {}),
    ...(args.config !== undefined ? { config: args.config } : {}),
    ...(args.project !== undefined ? { project: args.project } : {}),
    ...(args.packages !== undefined ? { packages: args.packages } : {}),
    ...(args.layout !== undefined ? { layout: args.layout } : {}),
    ...(args.languages !== undefined ? { languages: args.languages } : {}),
    ...(args.ui !== undefined ? { ui: args.ui } : {}),
    ...(args.standards !== undefined ? { standards: args.standards } : {}),
    ...(args.tools !== undefined ? { tools: args.tools } : {}),
    ...(args.addTools !== undefined ? { addTools: args.addTools } : {}),
    ...(args.removeTools !== undefined ? { removeTools: args.removeTools } : {}),
    ...(args.toolsPassed !== undefined ? { toolsPassed: args.toolsPassed } : {}),
    ...(args.commitMessages !== undefined ? { commitMessages: args.commitMessages } : {}),
    ...(args.agentCommits !== undefined ? { agentCommits: args.agentCommits } : {}),
    ...(args.pythonInstaller !== undefined ? { pythonInstaller: args.pythonInstaller } : {}),
    ...(args.pythonEnvironment !== undefined ? { pythonEnvironment: args.pythonEnvironment } : {}),
    ...(args.xcodeScheme !== undefined ? { xcodeScheme: args.xcodeScheme } : {}),
    ...(args.sqlDialect !== undefined ? { sqlDialect: args.sqlDialect } : {}),
    ...(args.onConflict !== undefined ? { onConflict: args.onConflict } : {}),
    ...(args.decisions !== undefined ? { decisions: args.decisions } : {}),
    dryRun: args.dryRun,
    exitCode: args.exitCode,
    install: args.install,
    installHooks: args.installHooks,
    json: args.json,
  };
}
