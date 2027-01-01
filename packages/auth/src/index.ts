// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

export {
  createAuth,
  EMAIL_PATTERN,
  type Auth,
  type AuthOptions,
  type Session,
  type SessionResult,
  type SignInResult,
} from './auth.ts';
export { readAuthConfig, type AuthConfig } from './config.ts';
export type { Change, Invitation, InviteResult, Member, Refusal } from './members.ts';
export { createReset } from './password-reset.ts';
export { hashPassword, isStrongPassword, MAX_PASSWORD_LENGTH } from './password.ts';
export type { SignUpInput, SignUpOptions, SignUpResult } from './sign-up.ts';
export { watchSessions, type SessionWatch, type SessionWatchOptions } from './watch.ts';
