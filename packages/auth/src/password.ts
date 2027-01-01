// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import { hash, verify } from '@node-rs/argon2';

// The minimum of https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html
const OPTIONS = {
  // Argon2id. The package exports the names as a `const enum`, which Node.js cannot load.
  algorithm: 2,
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
} as const;

export const MAX_PASSWORD_LENGTH = 128;

/** Keyboards can send the same character in several encodings. */
const normalize = (password: string) => password.normalize('NFKC');

export const hashPassword = (password: string): Promise<string> =>
  hash(normalize(password), OPTIONS);

export const verifyPassword = (input: { hash: string; password: string }): Promise<boolean> =>
  verify(input.hash, normalize(input.password));

/** FR-1.1: at least 8 characters, with a letter and a digit. */
export function isStrongPassword(password: string): boolean {
  return (
    /^.{8,}$/su.test(password) &&
    password.length <= MAX_PASSWORD_LENGTH &&
    /\p{L}/u.test(password) &&
    /\p{Nd}/u.test(password)
  );
}
