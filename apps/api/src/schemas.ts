// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import { EMAIL_PATTERN, MAX_PASSWORD_LENGTH } from '@kb/auth';

export const email = { type: 'string', maxLength: 254, pattern: EMAIL_PATTERN };
export const password = { type: 'string', minLength: 1, maxLength: MAX_PASSWORD_LENGTH };
export const token = { type: 'string', minLength: 1, maxLength: 100 };
/** At least one visible character, and no control characters. */
export const singleLine = (maxLength: number) => ({
  type: 'string',
  maxLength,
  pattern: '^[^\\p{Cc}]*[^\\p{Cc}\\s][^\\p{Cc}]*$',
});
/** One line that can also be empty. */
export const title = { type: 'string', maxLength: 200, pattern: '^[^\\p{Cc}]*$' };
/** At least one visible character, but it can have several lines. */
export const text = (maxLength: number) => ({
  type: 'string',
  maxLength,
  pattern: '^(?:\\n|[^\\p{Cc}])*[^\\p{Cc}\\s](?:\\n|[^\\p{Cc}])*$',
});
export const name = singleLine(100);
export const uuid = { type: 'string', format: 'uuid' };
export const uuidOrNull = { type: ['string', 'null'], format: 'uuid' };
/** One emoji as the Unicode standard recommends it, also one that consists of several. */
export const isEmoji = (value: string): boolean => /^\p{RGI_Emoji}$/v.test(value);
export const invitableRole = { enum: ['ws_admin', 'ws_member'] };

/** An object with these fields and no others. */
export const object = (
  required: Record<string, object>,
  optional: Record<string, object> = {},
) => ({
  type: 'object',
  properties: { ...required, ...optional },
  required: Object.keys(required),
  additionalProperties: false,
});

export const idParams = object({ id: uuid });
