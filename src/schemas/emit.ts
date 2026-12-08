/**
 * Renders the published JSON Schemas from the runtime schemas Configra validates against.
 */

import { schemaUrlFor } from "../constants.js";
import { configSchema } from "./config.js";
import { outputSchema, versionSchema } from "./output.js";

/**
 * Returns each published schema file name and its JSON text.
 */
export function publishedSchemas(version: string): Array<{ file: string; text: string }> {
  const config = {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    $id: schemaUrlFor("config.v1.json", version),
    ...configSchema,
  };

  const output = {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    $id: schemaUrlFor("output.v1.json", version),
    ...outputSchema,
  };

  const versionDocument = {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    $id: schemaUrlFor("version.v1.json", version),
    ...versionSchema,
  };

  return [
    { file: "config.v1.json", text: `${JSON.stringify(config, null, 2)}\n` },
    { file: "output.v1.json", text: `${JSON.stringify(output, null, 2)}\n` },
    { file: "version.v1.json", text: `${JSON.stringify(versionDocument, null, 2)}\n` },
  ];
}
