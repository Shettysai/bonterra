import { writeFileSync } from "node:fs";
import { discoverTools } from "./tools.js";
writeFileSync(
  "docs/tool-schemas.json",
  JSON.stringify(discoverTools(), null, 2) + "\n",
);
console.error("Wrote docs/tool-schemas.json");
