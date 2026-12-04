/**
 * An expected, user-safe failure raised by application code.
 * `message` is shown to the client, so it must never contain internal detail.
 */
export class AppError extends Error {
  override readonly name = 'AppError';
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}
