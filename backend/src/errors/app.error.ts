interface AppErrorOptions {
  /** A short name the web app can check, such as SEAT_TAKEN. */
  code?: string;
  /** Extra information that is safe to show, such as which fields were wrong. */
  details?: unknown;
  /** Tells the client how long to wait before trying again. */
  retryAfterSeconds?: number;
}

/** An expected failure that is safe to show to the user. Throw a subclass from any module. */
export class AppError extends Error {
  readonly statusCode: number;
  readonly code?: string;
  readonly details?: unknown;
  readonly retryAfterSeconds?: number;

  constructor(message: string, statusCode: number, options: AppErrorOptions = {}) {
    super(message);
    this.name = new.target.name;
    this.statusCode = statusCode;
    this.code = options.code;
    this.details = options.details;
    this.retryAfterSeconds = options.retryAfterSeconds;
  }
}

export class BadRequestError extends AppError {
  constructor(message: string, options?: AppErrorOptions) {
    super(message, 400, options);
  }
}

export class UnauthorizedError extends AppError {
  constructor(message: string, options?: AppErrorOptions) {
    super(message, 401, options);
  }
}

export class ForbiddenError extends AppError {
  constructor(message: string, options?: AppErrorOptions) {
    super(message, 403, options);
  }
}

export class NotFoundError extends AppError {
  constructor(message: string, options?: AppErrorOptions) {
    super(message, 404, options);
  }
}

export class ConflictError extends AppError {
  constructor(message: string, options?: AppErrorOptions) {
    super(message, 409, options);
  }
}

/** The request is well formed, but it breaks one of our rules. */
export class UnprocessableError extends AppError {
  constructor(message: string, options?: AppErrorOptions) {
    super(message, 422, options);
  }
}

export class TooManyRequestsError extends AppError {
  constructor(retryAfterSeconds: number, message: string, options?: AppErrorOptions) {
    super(message, 429, {
      ...options,
      retryAfterSeconds: Math.max(1, Math.ceil(retryAfterSeconds)),
    });
  }
}

export class ServiceUnavailableError extends AppError {
  constructor(
    message = "The service is busy. Please try again shortly.",
    retryAfterSeconds = 2,
    code = "BUSY",
  ) {
    super(message, 503, { code, retryAfterSeconds });
  }
}
