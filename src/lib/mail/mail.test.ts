import { describe, expect, it } from 'vitest';
import { createSesMailer } from './ses.js';
import { renderMail } from './templates.js';

describe('mail templates', () => {
  it('renders every template in Hebrew, English and Arabic, RTL where needed', () => {
    for (const template of [
      'verify-email',
      'reset-password',
      'erasure-scheduled',
      'export-ready',
      'notification',
    ] as const) {
      for (const locale of ['he', 'en', 'ar'] as const) {
        const m = renderMail({ template, locale, data: { link: 'https://app.example/x', date: '2026-11-12' } });
        expect(m.subject.length).toBeGreaterThan(5);
        expect(m.html).toContain(`dir="${locale === 'en' ? 'ltr' : 'rtl'}"`);
        expect(m.text).toContain('https://app.example/x');
      }
    }
    expect(renderMail({ template: 'erasure-scheduled', locale: 'en', data: { date: '2026-11-12' } }).text).toContain(
      '2026-11-12',
    );
  });

  it('escapes interpolated values in HTML', () => {
    const m = renderMail({
      template: 'verify-email',
      locale: 'en',
      data: { link: 'https://x.example/?a=1&b="<script>"' },
    });
    expect(m.html).not.toContain('<script>');
    expect(m.html).toContain('&amp;b=&quot;&lt;script&gt;&quot;');
  });

  it('the generic notification mail carries no details, only a link', () => {
    const m = renderMail({
      template: 'notification',
      locale: 'en',
      data: { type: 'EMERGENCY_ACCESS', link: 'https://app.example/notifications' },
    });
    expect(m.text).not.toContain('EMERGENCY_ACCESS');
  });
});

describe('SES mailer', () => {
  it('sends a UTF-8 multipart message from the configured identity', async () => {
    const sent: unknown[] = [];
    const mailer = createSesMailer({
      region: 'il-central-1',
      from: 'PetAuto <no-reply@petauto.example>',
      configurationSet: 'petauto',
      client: { send: async (cmd: unknown) => void sent.push(cmd) } as never,
    });
    await mailer.send({
      to: 'dana@example.co.il',
      template: 'reset-password',
      locale: 'he',
      data: { link: 'https://app.example/r' },
    });
    const input = (sent[0] as { input: Record<string, unknown> }).input;
    expect(input).toMatchObject({
      FromEmailAddress: 'PetAuto <no-reply@petauto.example>',
      Destination: { ToAddresses: ['dana@example.co.il'] },
      ConfigurationSetName: 'petauto',
      Content: { Simple: { Subject: { Data: 'איפוס סיסמה ב-PetAuto', Charset: 'UTF-8' } } },
    });
  });
});
