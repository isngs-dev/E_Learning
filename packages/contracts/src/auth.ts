import { z } from 'zod';

/** Password policy (D-33). The server additionally rejects common passwords. */
export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 128;

export const RoleSchema = z.enum(['ADMIN', 'LEARNER']);
export type Role = z.infer<typeof RoleSchema>;

export const EmailSchema = z
  .string()
  .trim()
  .max(254)
  .pipe(z.email({ error: 'Enter a valid email address' }));

/** Length limits only; strength rules are enforced server-side. */
export const NewPasswordSchema = z
  .string()
  .min(PASSWORD_MIN_LENGTH, `Use at least ${PASSWORD_MIN_LENGTH} characters`)
  .max(PASSWORD_MAX_LENGTH, `Use at most ${PASSWORD_MAX_LENGTH} characters`);

export const SignInRequestSchema = z.object({
  email: EmailSchema,
  // Not validated against the policy: existing passwords must still be accepted.
  password: z.string().min(1, 'Enter your password').max(PASSWORD_MAX_LENGTH),
});

export const CurrentUserSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  email: z.string(),
  role: RoleSchema,
  /** D-35: an Admin who must set up an authenticator app before using Admin screens. */
  mfaSetupRequired: z.boolean(),
  /** Whether sign-in asks for an authenticator code. */
  twoFactorEnabled: z.boolean(),
});

export const SessionResponseSchema = z.object({
  user: CurrentUserSchema,
});

/** After the password: either signed in, or a code from the authenticator app is needed. */
export const SignInResponseSchema = z.union([
  SessionResponseSchema,
  z.object({ twoFactorRequired: z.literal(true) }),
]);

/** Spaces and the recovery code's hyphen are optional when typed. */
const typedCode = z
  .string()
  .max(40)
  .transform((value) => value.replace(/[\s-]/g, ''));

/** A 6-digit code from the authenticator app, or a 10-character recovery code. */
export const TwoFactorCodeRequestSchema = z.object({
  code: typedCode.pipe(
    z.string().regex(/^(\d{6}|[A-Za-z0-9]{10})$/, 'Enter the 6-digit code or a recovery code'),
  ),
});

export const TwoFactorSetupRequestSchema = z.object({
  password: z.string().min(1, 'Enter your password').max(PASSWORD_MAX_LENGTH),
});

export const TwoFactorSetupResponseSchema = z.object({
  /** otpauth:// address for the QR code; it carries the key for typing in by hand. */
  totpUri: z.string(),
  recoveryCodes: z.array(z.string()),
});

export const TwoFactorConfirmRequestSchema = z.object({
  code: typedCode.pipe(z.string().regex(/^\d{6}$/, 'Enter the 6-digit code from your app')),
});

export const ForgotPasswordRequestSchema = z.object({
  email: EmailSchema,
});

/** A 6-digit code emailed to prove the address (D-47). */
export const EmailCodeSchema = typedCode.pipe(
  z.string().regex(/^\d{6}$/, 'Enter the 6-digit code from the email'),
);

/** Sends a sign-up or reset code. Always answers 202 to avoid revealing accounts. */
export const EmailCodeRequestSchema = z.object({ email: EmailSchema });

export const ResetPasswordRequestSchema = z.object({
  email: EmailSchema,
  code: EmailCodeSchema,
  password: NewPasswordSchema,
});

export const PasswordTokenSchema = z.string().min(20).max(200);

export const InspectPasswordTokenRequestSchema = z.object({
  token: PasswordTokenSchema,
});

export const InspectPasswordTokenResponseSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('valid'), purpose: z.enum(['INVITATION', 'PASSWORD_RESET']) }),
  z.object({ status: z.literal('invalid') }),
]);

export const SetPasswordRequestSchema = z.object({
  token: PasswordTokenSchema,
  password: NewPasswordSchema,
});

export const ChangePasswordRequestSchema = z.object({
  currentPassword: z.string().min(1, 'Enter your current password').max(PASSWORD_MAX_LENGTH),
  newPassword: NewPasswordSchema,
});

export type SignInRequest = z.infer<typeof SignInRequestSchema>;
export type CurrentUser = z.infer<typeof CurrentUserSchema>;
export type SessionResponse = z.infer<typeof SessionResponseSchema>;
export type SignInResponse = z.infer<typeof SignInResponseSchema>;
export type TwoFactorSetupResponse = z.infer<typeof TwoFactorSetupResponseSchema>;
export type ForgotPasswordRequest = z.infer<typeof ForgotPasswordRequestSchema>;
export type InspectPasswordTokenResponse = z.infer<typeof InspectPasswordTokenResponseSchema>;
export type SetPasswordRequest = z.infer<typeof SetPasswordRequestSchema>;
export type EmailCodeRequest = z.infer<typeof EmailCodeRequestSchema>;
export type ResetPasswordRequest = z.infer<typeof ResetPasswordRequestSchema>;
export type ChangePasswordRequest = z.infer<typeof ChangePasswordRequestSchema>;
