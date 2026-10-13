import type { OpenAPIRegistry, RouteConfig } from '@asteasolutions/zod-to-openapi';
import { Router, type Request, type RequestHandler, type Response } from 'express';
import { z } from 'zod';
import type { Deps } from '../deps.js';
import { authenticate, type Actor } from '../middleware/authenticate.js';
import { AppError, badRequest, forbidden } from '../lib/errors.js';
import { ProblemSchema } from './schemas.js';

/** optional: anonymous allowed, but a valid bearer token identifies the caller. */
export type AuthLevel = 'public' | 'optional' | 'user' | 'admin';
type Method = 'get' | 'post' | 'put' | 'patch' | 'delete';
type SuccessStatus = 200 | 201 | 202 | 204;

type Infer<T> = T extends z.ZodType ? z.infer<T> : undefined;

export interface HandlerInput<A extends AuthLevel, P, Q, B> {
  params: Infer<P>;
  query: Infer<Q>;
  body: Infer<B>;
  actor: A extends 'public' ? undefined : A extends 'optional' ? Actor | undefined : Actor;
  req: Request;
  res: Response;
}

export interface RouteSpec<
  A extends AuthLevel,
  P extends z.ZodType | undefined,
  Q extends z.ZodType | undefined,
  B extends z.ZodType | undefined,
  R extends z.ZodType | undefined,
> {
  method: Method;
  /** Express-style path, e.g. /v1/pets/:petId */
  path: string;
  tags: string[];
  summary: string;
  description?: string;
  auth: A;
  params?: P;
  query?: Q;
  body?: B;
  status: SuccessStatus;
  response?: R;
  responseDescription?: string;
  /** Documented error statuses besides 400/401/403/500 which are implied. */
  errors?: number[];
  middleware?: RequestHandler[];
  handler: (input: HandlerInput<A, P, Q, B>) => Promise<R extends z.ZodType ? z.input<R> : void>;
}

const ERROR_DESCRIPTIONS: Record<number, string> = {
  400: 'Validation failed',
  401: 'Missing or invalid credentials',
  403: 'Not allowed',
  404: 'Not found',
  409: 'Conflict with current state',
  413: 'Payload too large',
  429: 'Rate limited',
  500: 'Internal error',
  502: 'Upstream service unavailable',
};

const issuesToFieldErrors = (where: string, error: z.ZodError) =>
  error.issues.map((i) => ({
    path: [where, ...i.path.map(String)].join('.'),
    message: i.message,
  }));

const toOpenApiPath = (path: string) => path.replace(/:([A-Za-z0-9_]+)/g, '{$1}');

/**
 * Single source of truth for an endpoint: the same zod schemas validate the
 * request, filter the response (unknown keys are stripped, so internal fields
 * can't leak) and generate the OpenAPI document. An endpoint cannot exist
 * without being documented.
 */
export class ApiRouter {
  readonly router = Router();

  constructor(
    private readonly deps: Deps,
    private readonly registry: OpenAPIRegistry,
  ) {}

  route<
    A extends AuthLevel,
    P extends z.ZodType | undefined = undefined,
    Q extends z.ZodType | undefined = undefined,
    B extends z.ZodType | undefined = undefined,
    R extends z.ZodType | undefined = undefined,
  >(spec: RouteSpec<A, P, Q, B, R>): void {
    this.document(spec);
    const { deps } = this;
    const handler: RequestHandler = async (req, res) => {
      const wantsAuth =
        spec.auth === 'user' || spec.auth === 'admin' || (spec.auth === 'optional' && req.header('authorization'));
      if (wantsAuth) {
        const actor = await authenticate(deps, req);
        if (spec.auth === 'admin' && actor.platformRole !== 'PLATFORM_ADMIN') throw forbidden();
        req.ctx.actor = actor;
      }
      const parse = (where: string, schema: z.ZodType | undefined, value: unknown) => {
        if (!schema) return undefined;
        const result = schema.safeParse(value);
        if (!result.success) throw badRequest(issuesToFieldErrors(where, result.error));
        return result.data;
      };
      const input = {
        params: parse('params', spec.params, req.params),
        query: parse('query', spec.query, req.query),
        body: parse('body', spec.body, req.body ?? {}),
        actor: req.ctx.actor,
        req,
        res,
      } as HandlerInput<A, P, Q, B>;

      const output = await spec.handler(input);
      if (spec.status === 204 || !spec.response) {
        res.status(spec.status).end();
        return;
      }
      const checked = spec.response.safeParse(output);
      if (!checked.success) {
        deps.logger.error(
          {
            route: `${spec.method.toUpperCase()} ${spec.path}`,
            issues: checked.error.issues,
          },
          'response failed its schema',
        );
        throw new AppError(500, 'internal_error');
      }
      res.status(spec.status).json(checked.data);
    };
    this.router[spec.method](spec.path, ...(spec.middleware ?? []), handler);
  }

  private document(
    spec: RouteSpec<
      AuthLevel,
      z.ZodType | undefined,
      z.ZodType | undefined,
      z.ZodType | undefined,
      z.ZodType | undefined
    >,
  ) {
    const errorStatuses = new Set<number>([400, 500, ...(spec.errors ?? [])]);
    if (spec.auth !== 'public') errorStatuses.add(401);
    if (spec.auth === 'admin') errorStatuses.add(403);
    if (spec.middleware?.length) errorStatuses.add(429);

    const responses: RouteConfig['responses'] = {
      [spec.status]: {
        description: spec.responseDescription ?? 'Success',
        ...(spec.response ? { content: { 'application/json': { schema: spec.response } } } : {}),
      },
    };
    for (const status of [...errorStatuses].sort()) {
      responses[status] = {
        description: ERROR_DESCRIPTIONS[status] ?? 'Error',
        content: { 'application/problem+json': { schema: ProblemSchema } },
      };
    }

    this.registry.registerPath({
      method: spec.method,
      path: toOpenApiPath(spec.path),
      tags: spec.tags,
      summary: spec.summary,
      ...(spec.description ? { description: spec.description } : {}),
      ...(spec.auth === 'optional' ? { security: [{}, { bearerAuth: [] }] } : {}),
      ...(spec.auth === 'user' || spec.auth === 'admin' ? { security: [{ bearerAuth: [] }] } : {}),
      request: {
        ...(spec.params ? { params: spec.params as z.ZodObject } : {}),
        ...(spec.query ? { query: spec.query as z.ZodObject } : {}),
        ...(spec.body
          ? {
              body: {
                required: true,
                content: { 'application/json': { schema: spec.body } },
              },
            }
          : {}),
      },
      responses,
    });
  }
}
