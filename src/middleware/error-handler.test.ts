import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { AppError } from '../lib/errors.js';
import { createLogger } from '../lib/logger.js';
import { errorHandler } from './error-handler.js';
import { requestContext } from './request-context.js';

const appThrowing = (err: unknown) => {
  const app = express();
  app.use(requestContext);
  app.get('/', () => {
    throw err;
  });
  app.use(errorHandler(createLogger('silent')));
  return app;
};

const p2002 = (index: string) =>
  Object.assign(new Error('unique'), {
    code: 'P2002',
    meta: { driverAdapterError: { cause: { constraint: { index } } } },
  });

describe('errorHandler', () => {
  it('maps a unique-index race to its specific code', async () => {
    const res = await request(appThrowing(p2002('Pet_microchipNumber_key'))).get('/');
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('microchip_taken');
    expect((await request(appThrowing(p2002('Something_else_key'))).get('/')).body.code).toBe('conflict');
  });

  it('hides internals of unexpected errors', async () => {
    const res = await request(appThrowing(new Error('connection string postgres://secret'))).get('/');
    expect(res.status).toBe(500);
    expect(JSON.stringify(res.body)).not.toContain('secret');
    expect(res.body.requestId).toBeTruthy();
  });

  it('passes AppError details and field errors through', async () => {
    const res = await request(
      appThrowing(new AppError(400, 'validation_failed', 'Bad', [{ path: 'body.x', message: 'Required' }])),
    )
      .get('/')
      .set('Accept-Language', 'en');
    expect(res.body).toMatchObject({
      title: 'The submitted data is invalid',
      detail: 'Bad',
      errors: [{ path: 'body.x' }],
    });
  });
});
