export interface FieldError {
  /** JSON pointer to the offending input, e.g. "/password". */
  path: string;
  message: string;
}

/**
 * An expected, user-safe failure raised by application code.
 * `message` is shown to the client, so it must never contain internal detail.
 */
export class AppError extends Error {
  override readonly name = 'AppError';
  readonly status: number;
  readonly code: string;
  readonly fieldErrors: readonly FieldError[] | undefined;

  constructor(status: number, code: string, message: string, fieldErrors?: readonly FieldError[]) {
    super(message);
    this.status = status;
    this.code = code;
    this.fieldErrors = fieldErrors;
  }
}
