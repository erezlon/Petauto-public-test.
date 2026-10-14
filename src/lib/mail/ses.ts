import { SESv2Client, SendEmailCommand } from '@aws-sdk/client-sesv2';
import type { Mailer } from './mailer.js';
import { renderMail } from './templates.js';

/**
 * Amazon SES (v2) mailer. In AWS the task role grants ses:SendEmail for the
 * verified sending identity only. A configuration set (optional) routes
 * bounces/complaints to monitoring.
 */
export function createSesMailer(opts: {
  region: string;
  from: string;
  configurationSet?: string | undefined;
  client?: Pick<SESv2Client, 'send'>;
}): Mailer {
  const client = opts.client ?? new SESv2Client({ region: opts.region });
  return {
    async send(message) {
      const { subject, text, html } = renderMail(message);
      await client.send(
        new SendEmailCommand({
          FromEmailAddress: opts.from,
          Destination: { ToAddresses: [message.to] },
          Content: {
            Simple: {
              Subject: { Data: subject, Charset: 'UTF-8' },
              Body: { Text: { Data: text, Charset: 'UTF-8' }, Html: { Data: html, Charset: 'UTF-8' } },
            },
          },
          ...(opts.configurationSet ? { ConfigurationSetName: opts.configurationSet } : {}),
        }),
      );
    },
  };
}
