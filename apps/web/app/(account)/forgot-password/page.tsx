// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import type { Metadata } from 'next';
import { ForgotPassword } from './forgot-password.tsx';

export const metadata: Metadata = { title: '忘记密码' };

export default function ForgotPasswordPage() {
  return <ForgotPassword />;
}
