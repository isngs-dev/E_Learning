import {
  boolean,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { citext, createdAt, primaryId, updatedAt } from './types.ts';

export const userRole = pgEnum('user_role', ['ADMIN', 'LEARNER']);
export const userStatus = pgEnum('user_status', ['INVITED', 'ACTIVE', 'DEACTIVATED']);
export const passwordTokenPurpose = pgEnum('password_token_purpose', [
  'INVITATION',
  'PASSWORD_RESET',
]);

/** Shared with Better Auth's user model (extended with role and status). */
export const users = pgTable(
  'users',
  {
    id: primaryId(),
    name: text().notNull(),
    email: citext().notNull().unique(),
    emailVerified: boolean().notNull().default(false),
    /** Required by Better Auth's core schema; not used by the platform. */
    image: text(),
    role: userRole().notNull(),
    status: userStatus().notNull().default('INVITED'),
    lastSignInAt: timestamp({ withTimezone: true }),
    /** Set by Better Auth once a second factor is confirmed (D-35). */
    twoFactorEnabled: boolean().notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index().on(t.role, t.status)],
);

/** Better Auth sessions. Rows are deleted on sign-out and revocation. */
export const sessions = pgTable(
  'sessions',
  {
    id: primaryId(),
    token: text().notNull().unique(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    ipAddress: text(),
    userAgent: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index().on(t.userId), index().on(t.expiresAt)],
);

/**
 * Better Auth two-factor secrets (D-35). The TOTP secret and recovery codes are stored
 * encrypted with AUTH_SECRET; one row per user.
 */
export const twoFactors = pgTable('two_factors', {
  id: primaryId(),
  secret: text().notNull(),
  backupCodes: text().notNull(),
  userId: uuid()
    .notNull()
    .unique()
    .references(() => users.id, { onDelete: 'restrict' }),
  verified: boolean().notNull().default(false),
  failedVerificationCount: integer().notNull().default(0),
  lockedUntil: timestamp({ withTimezone: true }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** Better Auth accounts. Email + password users have one `credential` account. */
export const accounts = pgTable(
  'accounts',
  {
    id: primaryId(),
    accountId: text().notNull(),
    providerId: text().notNull(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    password: text(),
    // OAuth columns required by Better Auth's core schema. Always null: only
    // email + password sign-in is enabled (D-16).
    accessToken: text(),
    refreshToken: text(),
    idToken: text(),
    accessTokenExpiresAt: timestamp({ withTimezone: true }),
    refreshTokenExpiresAt: timestamp({ withTimezone: true }),
    scope: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex().on(t.providerId, t.accountId), index().on(t.userId)],
);

/**
 * Required by Better Auth's core schema. Stays empty: invitation and reset tokens
 * use `password_tokens`, which stores only hashes.
 */
export const verifications = pgTable('verifications', {
  id: primaryId(),
  identifier: text().notNull(),
  value: text().notNull(),
  expiresAt: timestamp({ withTimezone: true }).notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/**
 * Single-use invitation and password-reset tokens. Only a SHA-256 hash is stored;
 * the raw token exists only in the email sent to the user.
 */
export const passwordTokens = pgTable(
  'password_tokens',
  {
    id: primaryId(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    purpose: passwordTokenPurpose().notNull(),
    tokenHash: text().notNull().unique(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    usedAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.userId, t.purpose)],
);

export const emailCodePurpose = pgEnum('email_code_purpose', ['SIGN_UP', 'PASSWORD_RESET']);

/**
 * 6-digit codes that prove an email address for learner sign-up and password reset (D-47).
 * The worker generates the code and stores only an HMAC keyed with AUTH_SECRET, so a
 * database leak does not allow the 10^6 codes to be tried offline. Only the newest row per
 * address and purpose is usable.
 */
export const emailCodes = pgTable(
  'email_codes',
  {
    id: primaryId(),
    purpose: emailCodePurpose().notNull(),
    email: citext().notNull(),
    /** Null until the worker has generated and emailed the code. */
    codeHash: text(),
    failedAttempts: integer().notNull().default(0),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    usedAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.email, t.purpose)],
);

/** Fixed-window counters shared by all API instances. */
export const rateLimits = pgTable('rate_limits', {
  key: text().primaryKey(),
  count: integer().notNull(),
  windowStartedAt: timestamp({ withTimezone: true }).notNull(),
});

/** Append-only audit trail; the runtime role may only INSERT and SELECT. */
export const auditEvents = pgTable(
  'audit_events',
  {
    id: primaryId(),
    occurredAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    actorUserId: uuid().references(() => users.id, { onDelete: 'restrict' }),
    action: text().notNull(),
    entityType: text(),
    entityId: text(),
    requestId: text(),
    ipAddress: text(),
    metadata: jsonb().$type<Record<string, unknown>>().notNull().default({}),
  },
  (t) => [
    index().on(t.entityType, t.entityId),
    index().on(t.actorUserId, t.occurredAt),
    index().on(t.action, t.occurredAt),
  ],
);
