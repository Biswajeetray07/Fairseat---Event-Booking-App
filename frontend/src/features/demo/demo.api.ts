import { api } from "../../lib/api";
import type { Demo } from "./demo.types";

export function fetchDemo(signal: AbortSignal): Promise<Demo> {
  return api("/api/demo/rush", { signal });
}

/** Answers with the run that is already going on, if there is one. */
export function startDemo(): Promise<Demo> {
  return api("/api/demo/rush", { method: "POST" });
}
