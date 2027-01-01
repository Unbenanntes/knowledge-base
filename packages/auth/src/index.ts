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
  type SignUpResult,
} from './auth.ts';
export { isStrongPassword, MAX_PASSWORD_LENGTH } from './password.ts';
