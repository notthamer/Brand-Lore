/** Writes schema/brand-history.v0.schema.json from the zod schema: `npm run schema` (the test checks the committed file). */
import { writeFileSync } from "node:fs";
import { historyJsonSchema } from "./schema.js";

export const SCHEMA_FILE = new URL("../../schema/brand-history.v0.schema.json", import.meta.url);
export const schemaFileText = () => `${JSON.stringify(historyJsonSchema(), null, 2)}\n`;

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  writeFileSync(SCHEMA_FILE, schemaFileText());
  console.log(`wrote ${SCHEMA_FILE.pathname}`);
}
