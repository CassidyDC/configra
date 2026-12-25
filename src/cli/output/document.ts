/**
 * Builds the versioned JSON document from a workflow result. The document is a public contract, published
 * as `output.v1.json`.
 */

import type { CommandName } from "../../contracts.js";
import { published } from "../../diagnostics.js";
import { emptyReport, type WorkflowResult } from "../../generator/workflow.js";
import type { OutputDocument } from "../../schemas/output.js";

export const outputVersion = 1;

export type { OutputDocument };

/**
 * Returns the document for a workflow result.
 */
export function buildDocument(
  result: Pick<WorkflowResult, "configra" | "dryRun" | "report"> & { command: CommandName | null },
): OutputDocument {
  // The keys keep the order of earlier releases, so the JSON text stays the same.
  const { status, exitCode, ...rest } = result.report;

  return {
    version: outputVersion,
    configra: result.configra,
    command: result.command,
    status,
    exitCode,
    dryRun: result.dryRun,
    ...rest,
    diagnostics: rest.diagnostics.map(published),
  };
}

/**
 * Returns an empty document for a command, used for argument and validation errors.
 */
export function emptyDocument(configra: string, command: CommandName | null, dryRun: boolean): OutputDocument {
  return buildDocument({ configra, command, dryRun, report: emptyReport() });
}
