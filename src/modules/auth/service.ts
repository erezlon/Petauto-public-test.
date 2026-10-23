import type { Deps } from '../../deps.js';
import type { Locale } from '../../generated/prisma/enums.js';
import { generateOpaqueToken, hashToken } from '../../lib/auth/tokens.js';
import { AppError, conflict, forbidden, notFound, unauthenticated } from '../../lib/errors.js';
import { newId } from '../../lib/ids.js';
import { writeAudit } from '../audit/writer.js';
import { demoAccounts } from './demo-accounts.js';

const VERIFY_EMAIL_TTL_MS = 48 * 3600_000;
const RESET_PASSWORD_TTL_MS = 30 * 60_000;

export interface ClientInfo {
  ip?: string | undefined;
  userAgent?: string | undefined;
}

export interface TokenPair {
  accessToken: string;
  accessTokenExpiresIn: number;
  refreshToken: string;
  tokenType: 'Bearer';
}

export interface RegisterInput {
  email: string;
  password: string;
  firstName: string;
  lastName: string;
  phone?: string | undefined;
  locale: Locale;
  marketingOptIn: boolean;
}

export function createAuthService(deps: Deps) {
  const { db, passwords, jwt, mailer, config } = deps;

  async function issueTokens(
    user: { id: string; platformRole: 'USER' | 'PLATFORM_ADMIN' },
    client: ClientInfo,
    familyId = newId(),
  ): Promise<TokenPair> {
    const refreshToken = generateOpaqueToken();
    await db.refreshToken.create({
      data: {
        id: newId(),
        userId: user.id,
        tokenHash: hashToken(refreshToken),
        familyId,
        expiresAt: new Date(Date.now() + config.REFRESH_TOKEN_TTL_DAYS * 86_400_000),
        ip: client.ip ?? null,
        userAgent: client.userAgent?.slice(0, 255) ?? null,
      },
    });
    const { token, expiresIn } = await jwt.sign({
      sub: user.id,
      role: user.platformRole,
    });
    return {
      accessToken: token,
      accessTokenExpiresIn: expiresIn,
      refreshToken,
      tokenType: 'Bearer',
    };
  }

  async function createEmailToken(userId: string, purpose: 'VERIFY_EMAIL' | 'RESET_PASSWORD'): Promise<string> {
    const token = generateOpaqueToken();
    const ttl = purpose === 'VERIFY_EMAIL' ? VERIFY_EMAIL_TTL_MS : RESET_PASSWORD_TTL_MS;
    // Only the newest token of a purpose is valid.
    await db.emailToken.updateMany({
      where: { userId, purpose, usedAt: null },
      data: { usedAt: new Date() },
    });
    await db.emailToken.create({
      data: {
        id: newId(),
        userId,
        purpose,
        tokenHash: hashToken(token),
        expiresAt: new Date(Date.now() + ttl),
      },
    });
    return token;
  }

  async function consumeEmailToken(token: string, purpose: 'VERIFY_EMAIL' | 'RESET_PASSWORD') {
    const row = await db.emailToken.findUnique({
      where: { tokenHash: hashToken(token) },
    });
    if (!row || row.purpose !== purpose || row.usedAt || row.expiresAt < new Date())
      throw unauthenticated('invalid_token');
    // Conditional update makes single use hold under concurrency.
    const { count } = await db.emailToken.updateMany({
      where: { id: row.id, usedAt: null },
      data: { usedAt: new Date() },
    });
    if (count !== 1) throw unauthenticated('invalid_token');
    return row;
  }

  async function sendVerification(user: { id: string; email: string; locale: Locale }) {
    const token = await createEmailToken(user.id, 'VERIFY_EMAIL');
    await mailer.send({
      to: user.email,
      template: 'verify-email',
      locale: user.locale,
      data: {
        link: `${config.APP_BASE_URL}/verify-email?token=${token}`,
        token,
      },
    });
  }

  return {
    async register(input: RegisterInput, client: ClientInfo): Promise<{ userId: string; tokens: TokenPair }> {
      const existing = await db.user.findFirst({
        where: {
          OR: [{ email: input.email }, ...(input.phone ? [{ phoneE164: input.phone }] : [])],
        },
        select: { email: true },
      });
      if (existing) throw conflict(existing.email === input.email ? 'email_taken' : 'phone_taken');

      const passwordHash = await passwords.hash(input.password);
      const userId = newId();
      const consents = [
        {
          type: 'TERMS_OF_SERVICE' as const,
          version: config.TERMS_VERSION,
          granted: true,
        },
        {
          type: 'PRIVACY_POLICY' as const,
          version: config.PRIVACY_POLICY_VERSION,
          granted: true,
        },
        {
          type: 'MARKETING' as const,
          version: config.PRIVACY_POLICY_VERSION,
          granted: input.marketingOptIn,
        },
      ];
      const user = await db.user.create({
        data: {
          id: userId,
          email: input.email,
          phoneE164: input.phone ?? null,
          passwordHash,
          firstName: input.firstName,
          lastName: input.lastName,
          locale: input.locale,
          consents: { create: consents.map((c) => ({ id: newId(), ...c })) },
        },
      });
      await sendVerification(user);
      return { userId, tokens: await issueTokens(user, client) };
    },

    async login(email: string, password: string, client: ClientInfo): Promise<TokenPair> {
      const user = await db.user.findUnique({ where: { email } });
      if (!user || user.status === 'ERASED') {
        await passwords.dummyVerify(password);
        throw unauthenticated('invalid_credentials');
      }
      if (!(await passwords.verify(user.passwordHash, password))) throw unauthenticated('invalid_credentials');
      // Only checked after the password, so status isn't disclosed to guessers.
      if (user.status === 'SUSPENDED') throw forbidden('account_suspended');
      return issueTokens(user, client);
    },

    /**
     * Presentations only (DEMO_MODE + DEMO_LOGIN_ENABLED): logs into one of the
     * seeded demo accounts without a password. Any other address, or the
     * feature being off, is a plain 404 so the endpoint gives nothing away.
     */
    async demoLogin(email: string, client: ClientInfo & { requestId?: string | undefined }): Promise<TokenPair> {
      const account = demoAccounts(config).find((a) => a.email === email);
      if (!account) throw notFound();
      const user = await db.user.findUnique({ where: { email } });
      if (!user || user.status !== 'ACTIVE') throw notFound();
      // The audit row carries the role the account acts in, as the clinic modules record it.
      const staffRoles = await db.clinicStaff.findMany({ where: { userId: user.id }, select: { role: true } });
      const actorRole =
        user.platformRole === 'PLATFORM_ADMIN'
          ? 'PLATFORM_ADMIN'
          : staffRoles.some((r) => r.role === 'VET')
            ? 'VET'
            : staffRoles.length
              ? 'CLINIC_STAFF'
              : 'OWNER';
      await writeAudit(
        db,
        { requestId: client.requestId ?? 'demo-login', ip: client.ip, userAgent: client.userAgent, actor: user },
        {
          actorRole,
          action: 'LOGIN',
          outcome: 'ALLOWED',
          resourceType: 'SESSION',
          resourceId: user.id,
          reason: `demo login as ${account.role}`,
        },
      );
      return issueTokens(user, client);
    },

    /**
     * Rotates a refresh token. Presenting an already-rotated or revoked token
     * means it was stolen or replayed: the whole family is revoked.
     */
    async refresh(refreshToken: string, client: ClientInfo): Promise<TokenPair> {
      const row = await db.refreshToken.findUnique({
        where: { tokenHash: hashToken(refreshToken) },
        include: { user: true },
      });
      if (!row) throw unauthenticated('invalid_token');
      if (row.rotatedAt || row.revokedAt) {
        await db.refreshToken.updateMany({
          where: { familyId: row.familyId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
        throw unauthenticated('invalid_token');
      }
      if (row.expiresAt < new Date() || row.user.status === 'ERASED') throw unauthenticated('invalid_token');
      if (row.user.status === 'SUSPENDED') throw forbidden('account_suspended');
      const { count } = await db.refreshToken.updateMany({
        where: { id: row.id, rotatedAt: null, revokedAt: null },
        data: { rotatedAt: new Date() },
      });
      if (count !== 1) throw unauthenticated('invalid_token'); // lost a concurrent rotation
      return issueTokens(row.user, client, row.familyId);
    },

    async logout(actorId: string, refreshToken: string): Promise<void> {
      const row = await db.refreshToken.findUnique({
        where: { tokenHash: hashToken(refreshToken) },
      });
      if (!row || row.userId !== actorId) return; // idempotent; never reveal other users' tokens
      await db.refreshToken.updateMany({
        where: { familyId: row.familyId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    },

    async verifyEmail(token: string): Promise<void> {
      const row = await consumeEmailToken(token, 'VERIFY_EMAIL');
      await db.user.update({
        where: { id: row.userId },
        data: { emailVerified: new Date() },
      });
    },

    async resendVerification(userId: string): Promise<void> {
      const user = await db.user.findUniqueOrThrow({ where: { id: userId } });
      if (user.emailVerified) throw new AppError(409, 'conflict', 'Email already verified');
      await sendVerification(user);
    },

    /** Always succeeds from the caller's view, so it can't be used to probe accounts. */
    async forgotPassword(email: string): Promise<void> {
      const user = await db.user.findUnique({ where: { email } });
      if (!user || user.status !== 'ACTIVE') return;
      const token = await createEmailToken(user.id, 'RESET_PASSWORD');
      await mailer.send({
        to: user.email,
        template: 'reset-password',
        locale: user.locale,
        data: {
          link: `${config.APP_BASE_URL}/reset-password?token=${token}`,
          token,
        },
      });
    },

    async resetPassword(token: string, newPassword: string): Promise<void> {
      const row = await consumeEmailToken(token, 'RESET_PASSWORD');
      const passwordHash = await passwords.hash(newPassword);
      await db.$transaction([
        db.user.update({ where: { id: row.userId }, data: { passwordHash } }),
        // Sign out everywhere: whoever knew the old password loses their sessions.
        db.refreshToken.updateMany({
          where: { userId: row.userId, revokedAt: null },
          data: { revokedAt: new Date() },
        }),
      ]);
    },
  };
}

export type AuthService = ReturnType<typeof createAuthService>;
