import { ApiError } from "./api";

/** The fields the API refused, if it refused the request for that reason. */
export function serverFieldErrors(error: unknown): Record<string, string> {
  if (!(error instanceof ApiError) || !Array.isArray(error.details)) return {};

  const errors: Record<string, string> = {};
  for (const detail of error.details as { field?: unknown; message?: unknown }[]) {
    if (typeof detail?.field === "string" && typeof detail.message === "string") {
      errors[detail.field] = detail.message;
    }
  }
  return errors;
}

/** The message for a failed request. Some statuses get wording of our own. */
export function errorMessage(error: unknown, byStatus: Record<number, string> = {}): string {
  if (error instanceof ApiError && byStatus[error.status]) return byStatus[error.status];
  return error instanceof Error ? error.message : "Something went wrong. Please try again.";
}
