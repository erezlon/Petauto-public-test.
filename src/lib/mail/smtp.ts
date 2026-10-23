import nodemailer, { type SendMailOptions } from 'nodemailer';
import type { Mailer } from './mailer.js';
import { renderMail } from './templates.js';

/**
 * SMTP mailer for hosted deployments without SES: any mailbox provider that
 * offers SMTP (smtps://user:password@host:465, or smtp://host:587 for STARTTLS).
 * The same templates as SES; delivery problems reject `send`, so the caller's
 * error handling and the log see them.
 */
export function createSmtpMailer(opts: {
  url: string;
  from: string;
  transport?: { sendMail: (message: SendMailOptions) => Promise<unknown> };
}): Mailer {
  const transport = opts.transport ?? nodemailer.createTransport(opts.url);
  return {
    async send(message) {
      const { subject, text, html } = renderMail(message);
      await transport.sendMail({ from: opts.from, to: message.to, subject, text, html });
    },
  };
}
