const KEY = "fairseat.cleared-demo-run";

/**
 * Remembers which run this visitor has cleared from their screen. Everyone shares the same run,
 * so it stays on the server for the others. Runs are told apart by when they started.
 */
export function rememberClearedRun(startedAt: string): void {
  try {
    localStorage.setItem(KEY, startedAt);
  } catch {
    // Storage is blocked, so the run is back after a refresh
  }
}

export function readClearedRun(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}
