export class HttpError extends Error {
  status: number;
  code: string;
  details?: Record<string, unknown>;

  constructor(status: number, code: string, message: string, details?: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function notFound(entity: string, id: string): HttpError {
  return new HttpError(404, 'NOT_FOUND', `${entity} not found: ${id}`);
}

export function badRequest(message: string): HttpError {
  return new HttpError(400, 'BAD_REQUEST', message);
}

export function unauthorized(message = 'Invalid credentials'): HttpError {
  return new HttpError(401, 'UNAUTHORIZED', message);
}

export function forbidden(message = 'Forbidden'): HttpError {
  return new HttpError(403, 'FORBIDDEN', message);
}

export function coreValuesRequired(details?: Record<string, unknown>): HttpError {
  return new HttpError(
    403,
    'CORE_VALUES_REQUIRED',
    'Daily core values acknowledgement is required',
    details
  );
}

export function conflict(message: string, details?: Record<string, unknown>): HttpError {
  return new HttpError(409, 'CONFLICT', message, details);
}

export function gone(message: string, details?: Record<string, unknown>): HttpError {
  return new HttpError(410, 'GONE', message, details);
}

export function failedDependency(message: string): HttpError {
  return new HttpError(503, 'NOT_CONFIGURED', message);
}
