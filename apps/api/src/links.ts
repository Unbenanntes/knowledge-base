// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

// The secret comes after `#`, which browsers do not send. So it is in no log of a server or proxy.
export const invitationLink = (publicUrl: string, token: string) => `${publicUrl}/join#${token}`;
export const resetLink = (publicUrl: string, token: string) =>
  `${publicUrl}/reset-password#${token}`;
