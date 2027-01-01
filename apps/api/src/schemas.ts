// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import { EMAIL_PATTERN, MAX_PASSWORD_LENGTH } from '@kb/auth';

export const email = { type: 'string', maxLength: 254, pattern: EMAIL_PATTERN };
export const password = { type: 'string', minLength: 1, maxLength: MAX_PASSWORD_LENGTH };
export const token = { type: 'string', minLength: 1, maxLength: 100 };
// At least one visible character, and no control characters.
export const name = {
  type: 'string',
  maxLength: 100,
  pattern: '^[^\\p{Cc}]*[^\\p{Cc}\\s][^\\p{Cc}]*$',
};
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

export const idParams = object({ id: { type: 'string', format: 'uuid' } });
