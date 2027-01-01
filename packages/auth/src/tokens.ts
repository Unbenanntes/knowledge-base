// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import { createHash, randomBytes, randomInt } from 'node:crypto';

export const sha256 = (value: string): string => createHash('sha256').update(value).digest('hex');

/** A secret for a link. Only its hash is stored, so the database does not hold usable links. */
export function createToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString('base64url');
  return { token, hash: sha256(token) };
}

// Without characters that look alike: 0, 1, I and O. A code has 60 random bits.
const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

export const createInviteCode = (): string =>
  Array.from({ length: 12 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
