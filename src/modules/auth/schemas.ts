import { z } from 'zod';
import { LocaleSchema } from '../../lib/i18n/index.js';
import { normalizePhone } from '../../lib/phone.js';

export const EmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email().max(254))
  .meta({ example: 'dana@example.co.il' });

// NIST 800-63B: length over composition rules. 128 cap bounds hashing cost.
export const PasswordSchema = z.string().min(10).max(128);

export const PhoneSchema = z
  .string()
  .trim()
  .max(32)
  .transform((value, ctx) => {
    const e164 = normalizePhone(value);
    if (!e164) {
      ctx.addIssue({
        code: 'custom',
        message: 'Not a valid phone number (outside Israel, start with + and the country code)',
      });
      return z.NEVER;
    }
    return e164;
  })
  .meta({
    description:
      'Any country, in international form (+44 20 7946 0958); numbers without a country code are read as Israeli. Stored and returned as E.164.',
    example: '050-123-4567',
  });

export const NameSchema = z.string().trim().min(1).max(80);

export const RegisterBody = z
  .object({
    email: EmailSchema,
    password: PasswordSchema,
    firstName: NameSchema,
    lastName: NameSchema,
    phone: PhoneSchema.optional(),
    locale: LocaleSchema.default('he'),
    acceptTerms: z.literal(true).meta({
      description: 'Must be true; records consent to the current Terms version',
    }),
    acceptPrivacyPolicy: z.literal(true),
    marketingOptIn: z.boolean().default(false),
  })
  .meta({ id: 'RegisterRequest' });

export const LoginBody = z
  .object({ email: EmailSchema, password: z.string().min(1).max(128) })
  .meta({ id: 'LoginRequest' });

export const DemoLoginBody = z.object({ email: EmailSchema }).meta({ id: 'DemoLoginRequest' });

export const RefreshBody = z.object({ refreshToken: z.string().min(20).max(200) }).meta({ id: 'RefreshRequest' });

export const TokenBody = z.object({ token: z.string().min(20).max(200) });

export const ForgotPasswordBody = z.object({ email: EmailSchema });

export const ResetPasswordBody = z.object({
  token: z.string().min(20).max(200),
  newPassword: PasswordSchema,
});

export const TokenPairSchema = z
  .object({
    accessToken: z.string(),
    accessTokenExpiresIn: z.number().int().meta({ description: 'Seconds' }),
    refreshToken: z.string(),
    tokenType: z.literal('Bearer'),
  })
  .meta({ id: 'TokenPair' });

export const AcceptedSchema = z.object({ status: z.literal('accepted') }).meta({ id: 'Accepted' });
