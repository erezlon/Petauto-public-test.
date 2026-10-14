import type { Locale } from '../i18n/index.js';
import type { Logger } from '../logger.js';

export type MailTemplate = 'verify-email' | 'reset-password' | 'erasure-scheduled' | 'export-ready' | 'notification'; // generic "you have a new notification" mail; see notifications module

export interface MailMessage {
  to: string;
  template: MailTemplate;
  locale: Locale;
  data: Record<string, string>;
}

export interface Mailer {
  send(message: MailMessage): Promise<void>;
}

/**
 * Placeholder until an e-mail provider (SES?) is chosen. Logs that a message
 * would be sent; links/tokens are only included outside production.
 */
export function createLogMailer(logger: Logger, includeData: boolean): Mailer {
  return {
    async send(message) {
      logger.info(
        {
          mail: {
            template: message.template,
            locale: message.locale,
            ...(includeData ? { data: message.data } : {}),
          },
        },
        'mail.send (stub)',
      );
    },
  };
}

/** Test double that records sent mail. */
export function createMemoryMailer(): Mailer & { sent: MailMessage[] } {
  const sent: MailMessage[] = [];
  return { sent, send: async (m) => void sent.push(m) };
}
