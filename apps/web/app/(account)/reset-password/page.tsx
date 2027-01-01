// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import type { Metadata } from 'next';
import { ResetPassword } from './reset-password.tsx';

export const metadata: Metadata = { title: '设置新密码' };

export default function ResetPasswordPage() {
  return <ResetPassword />;
}
