import { describe, expect, it } from 'vitest';
import { createSmtpMailer } from './smtp.js';

describe('smtp mailer', () => {
  it('renders the template and hands the message to the transport', async () => {
    const sent: unknown[] = [];
    const mailer = createSmtpMailer({
      url: 'smtp://localhost:2525',
      from: 'PetAuto <no-reply@petauto.example>',
      transport: { sendMail: async (m) => void sent.push(m) },
    });
    await mailer.send({
      to: 'owner@example.com',
      template: 'verify-email',
      locale: 'en',
      data: { link: 'https://app.example/verify-email?token=abc', firstName: 'Noa' },
    });
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ from: 'PetAuto <no-reply@petauto.example>', to: 'owner@example.com' });
    const m = sent[0] as { subject: string; text: string; html: string };
    expect(m.subject.length).toBeGreaterThan(0);
    expect(m.text).toContain('https://app.example/verify-email?token=abc');
    expect(m.html).toContain('verify-email?token=abc');
  });
});
