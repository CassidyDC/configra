/**
 * Validates external JSON against a schema and reports each problem as a diagnostic.
 */

import type { TSchema } from "typebox";
import { Value } from "typebox/value";
import type { Diagnostic, DiagnosticCode } from "../diagnostics.js";
import { parseJson } from "../platform/json.js";

/**
 * Validates parsed JSON against a schema and reports each problem as a diagnostic.
 */
export function validate(schema: TSchema, value: unknown, path: string, code: DiagnosticCode): Diagnostic[] {
  if (Value.Check(schema, value)) {
    return [];
  }

  const errors = [...Value.Errors(schema, value)];
  const seen = new Set<string>();

  return errors
    .filter((error) => error.keyword !== "boolean" && error.keyword !== "anyOf")
    .map((error) => ({
      code,
      severity: "error" as const,
      path,
      message: `${error.instancePath || "/"}: ${error.message}`,
    }))
    .filter((diagnostic) => !seen.has(diagnostic.message) && seen.add(diagnostic.message) !== undefined);
}

/**
 * Parses and validates a versioned JSON document. Unsupported versions are reported before schema details.
 */
export function parseVersioned<T>(
  text: string,
  schema: TSchema,
  path: string,
  kind: "CONFIG" | "STATE",
): { value?: T; diagnostics: Diagnostic[] } {
  let value: unknown;

  try {
    value = parseJson(text);
  } catch (error) {
    return {
      diagnostics: [
        {
          code: `${kind}_PARSE_ERROR`,
          severity: "error",
          path,
          message: `${path} isn't valid JSON: ${(error as Error).message}`,
        },
      ],
    };
  }

  const version =
    value !== null && typeof value === "object" && !Array.isArray(value)
      ? (value as { version?: unknown }).version
      : undefined;

  if (version !== 1) {
    return {
      diagnostics: [
        {
          code: `${kind}_UNSUPPORTED_VERSION`,
          severity: "error",
          path,
          message:
            version === undefined
              ? `${path} doesn't have a schema version. Add "version": 1, the version this Configra release reads.`
              : `${path} has schema version ${JSON.stringify(version)}. This Configra release reads version 1.`,
        },
      ],
    };
  }

  const diagnostics = validate(schema, value, path, `${kind}_INVALID`);

  return diagnostics.length > 0 ? { diagnostics } : { value: value as T, diagnostics };
}
