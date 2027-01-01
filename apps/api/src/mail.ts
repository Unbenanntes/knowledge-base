// Copyright (c) 2027 Unbenanntes n.e.V.
// SPDX-License-Identifier: MIT

import { EMAIL_PATTERN } from '@kb/auth';
import type { FastifyBaseLogger } from 'fastify';
import { createTransport } from 'nodemailer';

export interface MailConfig {
  url: string;
  from: string;
}

export interface Mail {
  to: string;
  subject: string;
  text: string;
}

export interface Mailer {
  /** Whether mail is set up. If not, administrators pass links on by hand. */
  readonly enabled: boolean;
  /** Sends in the background. Failures appear in the log only. */
  send(mail: Mail): void;
  close(): Promise<void>;
}

const ADDRESS = new RegExp(EMAIL_PATTERN, 'u');

export function createMailer(config: MailConfig | null, log: FastifyBaseLogger): Mailer {
  if (!config) return { enabled: false, send: () => undefined, close: () => Promise.resolve() };
  const { from } = config;
  const transport = createTransport({
    url: config.url,
    pool: true,
    maxConnections: 2,
    // Without TLS the password and the links could be read on the way.
    requireTLS: new URL(config.url).hostname !== 'localhost',
    disableFileAccess: true,
    disableUrlAccess: true,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 30_000,
  });
  const pending = new Set<Promise<void>>();

  const deliver = async ({ to, subject, text }: Mail) => {
    try {
      // The library must not have to interpret an address.
      if (!ADDRESS.test(to)) throw new Error('not a plain address');
      await transport.sendMail({
        from: { name: '', address: from },
        to: { name: '', address: to },
        envelope: { from, to: [to] },
        subject,
        text,
      });
    } catch (error) {
      // The message of the error can repeat the address.
      const { code, responseCode } = error as { code?: unknown; responseCode?: unknown };
      log.error({ code, responseCode }, 'could not send a mail');
    }
  };
  return {
    enabled: true,
    send(mail) {
      const job = deliver(mail).finally(() => pending.delete(job));
      pending.add(job);
    },
    async close() {
      await Promise.all(pending);
      transport.close();
    },
  };
}

export const invitationMail = (to: string, link: string): Mail => ({
  to,
  subject: '知识库邀请 / Invitation to the knowledge base',
  text: `你被邀请加入知识库。请在 7 天内打开链接并创建账号：
You are invited to the knowledge base. Create your account within 7 days:

${link}
`,
});

export const resetMail = (to: string, link: string): Mail => ({
  to,
  subject: '重置密码 / Reset your password',
  text: `请在 1 小时内打开链接并设置新密码。如果不是你本人申请的，请忽略这封邮件。
Set a new password within 1 hour. If you did not ask for this, ignore this mail.

${link}
`,
});
