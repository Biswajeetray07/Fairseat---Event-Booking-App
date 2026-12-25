/** The built app expects the API at its own address. During development, they run on two ports. */
const API_URL: string =
  import.meta.env.VITE_API_URL ??
  (import.meta.env.DEV ? "http://localhost:4000" : window.location.origin);

/** The full address of an API path. Only needed for connections that do not go through api(). */
export function apiUrl(path: string): string {
  return new URL(path, API_URL).href;
}

/** The API answers every request with one of these two shapes. */
type ApiResponse<T> =
  | { success: true; data: T }
  | { success: false; error: { message: string; code?: string; details?: unknown } };

/** A request that failed. The message is written for the user and safe to show. */
export class ApiError extends Error {
  /** The HTTP status, or 0 if the server could not be reached. */
  readonly status: number;
  /** A name the app can check, such as SEAT_TAKEN. */
  readonly code?: string;
  readonly details?: unknown;

  constructor(message: string, status: number, code?: string, details?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

interface RequestOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  /** Sent as JSON. */
  body?: unknown;
  /** Values that are undefined are left out. */
  query?: Record<string, string | number | undefined>;
  /** Extra headers, such as an Idempotency-Key. */
  headers?: Record<string, string>;
  signal?: AbortSignal;
  /** For requests that only work when signed in. */
  auth?: boolean;
  /** For answers that are a file and not JSON. Errors are JSON either way. */
  isFile?: boolean;
}

// ─── Staying signed in ───────────────────────────────────────────────────────
// The access token lasts 15 minutes and lives only in memory, where other sites and browser
// extensions cannot easily read it. A cookie that JavaScript cannot see gets us a new one.

const REFRESH_RETRY_MS = 400;

let accessToken: string | null = null;
let refreshInProgress: Promise<string | null> | null = null;
const sessionEndListeners = new Set<() => void>();

export function setAccessToken(token: string | null): void {
  accessToken = token;
}

/** Runs the listener when the server says the visitor is no longer signed in. */
export function onSessionEnd(listener: () => void): void {
  sessionEndListeners.add(listener);
}

async function requestNewAccessToken(): Promise<string | null> {
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      const data = await send<{ accessToken: string }>("/api/auth/refresh", { method: "POST" });
      accessToken = data.accessToken;
      return accessToken;
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 401) throw error;
      // Another tab may have renewed the sign in at the same moment, which makes the server
      // refuse this request. The browser has that tab's new cookie by now, so try once more.
      if (attempt === 1) await new Promise((resolve) => setTimeout(resolve, REFRESH_RETRY_MS));
    }
  }

  accessToken = null;
  for (const listener of sessionEndListeners) listener();
  return null;
}

/** Returns null if the visitor is not signed in. Calls made at the same time share one request. */
function refreshAccessToken(): Promise<string | null> {
  refreshInProgress ??= requestNewAccessToken().finally(() => {
    refreshInProgress = null;
  });
  return refreshInProgress;
}

// ─── Requests ────────────────────────────────────────────────────────────────

async function send<T>(
  path: string,
  { method = "GET", body, query = {}, headers: extraHeaders, signal, isFile }: RequestOptions,
  token?: string,
): Promise<T> {
  const url = new URL(path, API_URL);
  for (const [name, value] of Object.entries(query)) {
    if (value !== undefined) url.searchParams.set(name, String(value));
  }

  const headers: Record<string, string> = { ...extraHeaders };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (token) headers.Authorization = `Bearer ${token}`;

  let response: Response;
  try {
    response = await fetch(url, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      // Lets the server set and read the cookie that keeps the visitor signed in
      credentials: "include",
      signal,
    });
  } catch (error) {
    // The page that asked has gone away, which is not a failure
    if (signal?.aborted) throw error;
    throw new ApiError("FairSeat could not be reached. Check your connection and try again.", 0);
  }

  if (isFile && response.ok) return (await response.blob()) as T;
  const answer = (await response.json().catch(() => null)) as ApiResponse<T> | null;
  if (answer?.success) return answer.data;

  throw new ApiError(
    answer?.error.message ?? "Something went wrong on our side. Please try again.",
    response.status,
    answer?.error.code,
    answer?.error.details,
  );
}

/** Calls the API and returns the "data" part of its answer. Throws an ApiError if it fails. */
export async function api<T>(path: string, options: RequestOptions = {}): Promise<T> {
  if (!options.auth) return send<T>(path, options);

  const token = accessToken ?? (await refreshAccessToken());
  if (!token) throw new ApiError("Please sign in to continue.", 401);

  try {
    return await send<T>(path, options, token);
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 401) throw error;

    // The token has run out. Another request may already have fetched a new one.
    const newToken =
      accessToken !== token && accessToken ? accessToken : await refreshAccessToken();
    if (!newToken) throw error;
    return send<T>(path, options, newToken);
  }
}
