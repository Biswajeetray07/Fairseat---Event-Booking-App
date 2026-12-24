import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** Reads backend/.env if it exists. Variables that are already set take priority over it. */
export function loadEnvFile(): void {
  const path = fileURLToPath(new URL("../../.env", import.meta.url));
  if (existsSync(path)) process.loadEnvFile(path);
}
