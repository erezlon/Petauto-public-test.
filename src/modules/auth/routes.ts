import type { Request } from 'express';
import { z } from 'zod';
import type { ApiRouter } from '../../openapi/route.js';
import type { Deps } from '../../deps.js';
import { perIpLimit } from '../../lib/rate-limit.js';
import {
  AcceptedSchema,
  DemoLoginBody,
  ForgotPasswordBody,
  LoginBody,
  RefreshBody,
  RegisterBody,
  ResetPasswordBody,
  TokenBody,
  TokenPairSchema,
} from './schemas.js';
import { createAuthService } from './service.js';

const tags = ['auth'];
const client = (req: Request) => ({
  ip: req.ip,
  userAgent: req.header('user-agent'),
});

export function registerAuthRoutes(api: ApiRouter, deps: Deps) {
  const auth = createAuthService(deps);
  // Credential endpoints: absolute per-IP limit (not scaled), shared across tasks via Redis.
  const limiter = perIpLimit(deps, 'auth', deps.config.AUTH_RATE_LIMIT_MAX, { absolute: true });

  api.route({
    method: 'post',
    path: '/v1/auth/register',
    tags,
    summary: 'Create an owner account',
    description: 'Records consent to the current Terms and Privacy Policy and sends a verification e-mail.',
    auth: 'public',
    body: RegisterBody,
    status: 201,
    response: z.object({ userId: z.uuid(), tokens: TokenPairSchema }),
    errors: [409],
    middleware: [limiter],
    handler: ({ body, req }) => auth.register(body, client(req)),
  });

  api.route({
    method: 'post',
    path: '/v1/auth/login',
    tags,
    summary: 'Log in with e-mail and password',
    auth: 'public',
    body: LoginBody,
    status: 200,
    response: TokenPairSchema,
    errors: [403],
    middleware: [limiter],
    handler: ({ body, req }) => auth.login(body.email, body.password, client(req)),
  });

  api.route({
    method: 'post',
    path: '/v1/auth/demo-login',
    tags,
    summary: 'Log in as a seeded demo account (presentations only)',
    description:
      'Only when DEMO_MODE and DEMO_LOGIN_ENABLED are on, and only for the accounts GET /v1/app-config lists under demoAccounts. 404 otherwise.',
    auth: 'public',
    body: DemoLoginBody,
    status: 200,
    response: TokenPairSchema,
    errors: [404],
    middleware: [limiter],
    handler: ({ body, req }) => auth.demoLogin(body.email, { ...client(req), requestId: req.ctx?.requestId }),
  });

  api.route({
    method: 'post',
    path: '/v1/auth/refresh',
    tags,
    summary: 'Rotate a refresh token',
    description: 'Each refresh token works once. Reusing one revokes every token descended from the same login.',
    auth: 'public',
    body: RefreshBody,
    status: 200,
    response: TokenPairSchema,
    errors: [403],
    middleware: [limiter],
    handler: ({ body, req }) => auth.refresh(body.refreshToken, client(req)),
  });

  api.route({
    method: 'post',
    path: '/v1/auth/logout',
    tags,
    summary: 'Revoke the session behind a refresh token',
    auth: 'user',
    body: RefreshBody,
    status: 204,
    handler: ({ body, actor }) => auth.logout(actor.id, body.refreshToken),
  });

  api.route({
    method: 'post',
    path: '/v1/auth/verify-email',
    tags,
    summary: 'Confirm an e-mail address',
    auth: 'public',
    body: TokenBody,
    status: 204,
    middleware: [limiter],
    handler: ({ body }) => auth.verifyEmail(body.token),
  });

  api.route({
    method: 'post',
    path: '/v1/auth/resend-verification',
    tags,
    summary: 'Send a new verification e-mail',
    auth: 'user',
    status: 202,
    response: AcceptedSchema,
    errors: [409],
    middleware: [limiter],
    handler: async ({ actor }) => {
      await auth.resendVerification(actor.id);
      return { status: 'accepted' as const };
    },
  });

  api.route({
    method: 'post',
    path: '/v1/auth/password/forgot',
    tags,
    summary: 'Request a password reset e-mail',
    description: 'Always returns 202 so it cannot be used to discover registered addresses.',
    auth: 'public',
    body: ForgotPasswordBody,
    status: 202,
    response: AcceptedSchema,
    middleware: [limiter],
    handler: async ({ body }) => {
      await auth.forgotPassword(body.email);
      return { status: 'accepted' as const };
    },
  });

  api.route({
    method: 'post',
    path: '/v1/auth/password/reset',
    tags,
    summary: 'Set a new password with a reset token',
    description: 'Revokes all existing sessions.',
    auth: 'public',
    body: ResetPasswordBody,
    status: 204,
    middleware: [limiter],
    handler: ({ body }) => auth.resetPassword(body.token, body.newPassword),
  });
}
