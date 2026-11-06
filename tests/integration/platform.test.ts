import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { useHarness } from '../helpers/harness.js';

const h = useHarness();

describe('platform behaviour', () => {
  it('health and readiness', async () => {
    await request(h.app).get('/healthz').expect(200, { status: 'ok' });
    await request(h.app).get('/readyz').expect(200, { status: 'ready' });
  });

  it('returns localized problem+json for unknown routes, with direction headers', async () => {
    const he = await request(h.app).get('/v1/nope');
    expect(he.status).toBe(404);
    expect(he.headers['content-type']).toContain('application/problem+json');
    expect(he.body).toMatchObject({
      type: 'urn:petauto:problem:not_found',
      code: 'not_found',
      title: 'המשאב לא נמצא',
      status: 404,
    });
    expect(he.headers['content-language']).toBe('he');
    expect(he.headers['x-text-direction']).toBe('rtl');

    const ar = await request(h.app).get('/v1/nope').set('Accept-Language', 'ar');
    expect(ar.body.title).toBe('غير موجود');
    const en = await request(h.app).get('/v1/nope').set('Accept-Language', 'en-GB');
    expect(en.body.title).toBe('Not found');
    expect(en.headers['x-text-direction']).toBe('ltr');
  });

  it('echoes a safe request id and replaces an unsafe one', async () => {
    const ok = await request(h.app).get('/healthz').set('X-Request-Id', 'abc12345-trace');
    expect(ok.headers['x-request-id']).toBe('abc12345-trace');
    const bad = await request(h.app).get('/healthz').set('X-Request-Id', '<script>');
    expect(bad.headers['x-request-id']).not.toBe('<script>');
  });

  it('returns 400 for malformed JSON', async () => {
    const res = await request(h.app).post('/v1/auth/login').set('Content-Type', 'application/json').send('{"email":');
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('validation_failed');
  });

  it('sets security headers and hides the framework', async () => {
    const res = await request(h.app).get('/healthz');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
  });
});

describe('OpenAPI', () => {
  it('documents every route the app serves', async () => {
    const res = await request(h.app).get('/v1/openapi.json').expect(200);
    expect(res.body.openapi).toBe('3.1.0');
    const documented = Object.entries(res.body.paths as Record<string, Record<string, unknown>>).flatMap(
      ([path, ops]) => Object.keys(ops).map((m) => `${m.toUpperCase()} ${path}`),
    );
    const expected = [
      'POST /v1/auth/register',
      'POST /v1/auth/login',
      'POST /v1/auth/demo-login',
      'POST /v1/auth/refresh',
      'POST /v1/auth/logout',
      'POST /v1/auth/verify-email',
      'POST /v1/auth/resend-verification',
      'POST /v1/auth/password/forgot',
      'POST /v1/auth/password/reset',
      'GET /v1/me',
      'PATCH /v1/me',
      'POST /v1/me/photo/upload-url',
      'PUT /v1/me/photo',
      'DELETE /v1/me/photo',
      'GET /v1/me/consents',
      'POST /v1/me/consents',
      'POST /v1/me/vet-profile',
      'GET /v1/admin/users',
      'PATCH /v1/admin/users/{userId}',
      'GET /v1/admin/vets',
      'POST /v1/admin/vets/{userId}/review',
      'GET /v1/pets',
      'POST /v1/pets',
      'GET /v1/pets/{petId}',
      'PATCH /v1/pets/{petId}',
      'DELETE /v1/pets/{petId}',
      'POST /v1/pets/{petId}/photo/upload-url',
      'PUT /v1/pets/{petId}/photo',
      'DELETE /v1/pets/{petId}/photo',
      'POST /v1/me/data-export',
      'GET /v1/me/data-requests',
      'POST /v1/me/erasure',
      'POST /v1/me/erasure/cancel',
      'GET /v1/admin/data-requests',
      'GET /v1/clinics/near',
      'GET /v1/clinics',
      'POST /v1/clinics',
      'GET /v1/clinics/{clinicId}',
      'PATCH /v1/clinics/{clinicId}',
      'PUT /v1/clinics/{clinicId}/hours',
      'PUT /v1/clinics/{clinicId}/special-hours',
      'PUT /v1/clinics/{clinicId}/services',
      'GET /v1/clinics/{clinicId}/staff',
      'POST /v1/clinics/{clinicId}/staff',
      'DELETE /v1/clinics/{clinicId}/staff/{userId}',
      'GET /v1/me/clinics',
      'GET /v1/services',
      'GET /v1/pets/lookup',
      'GET /v1/pets/{petId}/certificate',
      'GET /v1/clinics/{clinicId}/patients.csv',
      'GET /v1/clinics/{clinicId}/invoices.csv',
      'POST /v1/clinics/{clinicId}/recalls/send-all',
      'POST /v1/clinics/{clinicId}/pets/{petId}/contact',
      'GET /v1/pets/{petId}/access-grants',
      'POST /v1/pets/{petId}/access-grants',
      'DELETE /v1/pets/{petId}/access-grants/{grantId}',
      'GET /v1/pets/{petId}/access-log',
      'GET /v1/pets/{petId}/visits',
      'DELETE /v1/clinics/{clinicId}/price-items/{id}',
      'GET /v1/clinics/{clinicId}/billing',
      'GET /v1/clinics/{clinicId}/invoices',
      'GET /v1/clinics/{clinicId}/invoices/{id}',
      'GET /v1/clinics/{clinicId}/invoices/{id}/html',
      'GET /v1/clinics/{clinicId}/price-items',
      'GET /v1/me/invoices',
      'GET /v1/me/invoices/{id}',
      'GET /v1/me/invoices/{id}/html',
      'GET /v1/pets/{petId}/triage',
      'GET /v1/pets/{petId}/triage/{triageId}',
      'PATCH /v1/clinics/{clinicId}/invoices/{id}',
      'PATCH /v1/clinics/{clinicId}/price-items/{id}',
      'POST /v1/clinics/{clinicId}/invoices',
      'POST /v1/clinics/{clinicId}/invoices/{id}/issue',
      'POST /v1/clinics/{clinicId}/invoices/{id}/payments',
      'POST /v1/clinics/{clinicId}/invoices/{id}/void',
      'POST /v1/clinics/{clinicId}/price-items',
      'POST /v1/me/invoices/{id}/pay',
      'POST /v1/me/invoices/{id}/test-pay',
      'POST /v1/pets/{petId}/triage',
      'GET /v1/clinics/{clinicId}/availability',
      'POST /v1/appointments',
      'GET /v1/me/appointments',
      'GET /v1/me/appointments/{id}',
      'POST /v1/me/appointments/{id}/cancel',
      'GET /v1/clinics/{clinicId}/appointments',
      'POST /v1/clinics/{clinicId}/appointments',
      'POST /v1/clinics/{clinicId}/appointments/{id}/confirm',
      'POST /v1/clinics/{clinicId}/appointments/{id}/cancel',
      'POST /v1/clinics/{clinicId}/appointments/{id}/arrive',
      'POST /v1/clinics/{clinicId}/appointments/{id}/no-show',
      'POST /v1/clinics/{clinicId}/appointments/{id}/complete',
      'PUT /v1/clinics/{clinicId}/billing',
      'POST /v1/pets/{petId}/visits',
      'GET /v1/pets/{petId}/visits/{visitId}',
      'POST /v1/pets/{petId}/visits/{visitId}/amend',
      'POST /v1/pets/{petId}/visits/{visitId}/entered-in-error',
      'GET /v1/pets/{petId}/vaccinations',
      'POST /v1/visits/{visitId}/attachments',
      'POST /v1/visits/{visitId}/attachments/{attachmentId}/complete',
      'GET /v1/visits/{visitId}/attachments/{attachmentId}/download-url',
      'GET /v1/clinics/{clinicId}/patients',
      'GET /v1/admin/audit',
      'POST /v1/pets/{petId}/emergency-access',
      'GET /v1/admin/emergency-access',
      'POST /v1/admin/emergency-access/{grantId}/review',
      'GET /v1/me/notifications',
      'POST /v1/me/notifications/{notificationId}/read',
      'POST /v1/me/notifications/read-all',
      'POST /v1/lost-reports',
      'GET /v1/lost-reports/near',
      'GET /v1/lost-reports/{reportId}',
      'GET /v1/me/lost-reports',
      'POST /v1/lost-reports/{reportId}/cancel',
      'POST /v1/lost-reports/{reportId}/claims',
      'GET /v1/lost-reports/{reportId}/claims',
      'POST /v1/lost-reports/{reportId}/claims/{claimId}/accept',
      'POST /v1/lost-reports/{reportId}/claims/{claimId}/reject',
      'POST /v1/lost-reports/{reportId}/claims/{claimId}/withdraw',
      'GET /v1/me/claims',
      'POST /v1/rewards/{rewardId}/disputes',
      'POST /v1/me/payout-account',
      'GET /v1/me/payout-account',
      'GET /v1/admin/disputes',
      'POST /v1/admin/disputes/{disputeId}/resolve',
      'GET /v1/admin/rewards',
      'POST /v1/webhooks/payments',
      'POST /v1/organizations',
      'GET /v1/organizations/{orgId}',
      'GET /v1/me/organizations',
      'GET /v1/organizations/{orgId}/staff',
      'POST /v1/organizations/{orgId}/staff',
      'DELETE /v1/organizations/{orgId}/staff/{userId}',
      'POST /v1/organizations/{orgId}/pets',
      'GET /v1/organizations/{orgId}/pets',
      'POST /v1/organizations/{orgId}/pets/{petId}/adopt',
      'GET /v1/admin/organizations',
      'POST /v1/admin/organizations/{orgId}/review',
      'GET /v1/membership/plans',
      'GET /v1/membership/plans/{planId}',
      'POST /v1/membership/quote',
      'POST /v1/membership/coverage-check',
      'POST /v1/pets/{petId}/memberships',
      'GET /v1/pets/{petId}/memberships',
      'GET /v1/me/memberships',
      'POST /v1/memberships/{membershipId}/cancel',
      'GET /v1/sponsorships/available',
      'POST /v1/pets/{petId}/sponsorships',
      'GET /v1/me/sponsorships',
      'POST /v1/sponsorships/{sponsorshipId}/end',
      'POST /v1/admin/membership/plans',
      'PATCH /v1/admin/membership/plans/{planId}',
      'PUT /v1/admin/membership/pricing-rules',
      'POST /v1/admin/memberships/{membershipId}/activate',
      'GET /v1/feed',
      'POST /v1/posts',
      'GET /v1/posts/{postId}',
      'DELETE /v1/posts/{postId}',
      'GET /v1/posts/{postId}/comments',
      'POST /v1/posts/{postId}/comments',
      'DELETE /v1/comments/{commentId}',
      'POST /v1/posts/{postId}/report',
      'POST /v1/comments/{commentId}/report',
      'GET /v1/admin/moderation',
      'POST /v1/admin/moderation/resolve',
      'GET /v1/conversations',
      'POST /v1/conversations',
      'GET /v1/conversations/{conversationId}',
      'GET /v1/conversations/{conversationId}/messages',
      'POST /v1/conversations/{conversationId}/messages',
      'POST /v1/conversations/{conversationId}/read',
      'POST /v1/conversations/{conversationId}/block',
      'POST /v1/conversations/{conversationId}/unblock',
      'GET /v1/pets/{petId}/assistant',
      'DELETE /v1/pets/{petId}/assistant',
      'POST /v1/pets/{petId}/assistant/insights',
      'POST /v1/pets/{petId}/assistant/messages',
      'GET /v1/pets/{petId}/lifestyle',
      'PUT /v1/pets/{petId}/lifestyle',
      'GET /v1/groups',
      'POST /v1/groups',
      'GET /v1/me/groups',
      'GET /v1/groups/{groupId}',
      'POST /v1/groups/{groupId}/join',
      'POST /v1/groups/{groupId}/leave',
      'GET /v1/groups/{groupId}/messages',
      'POST /v1/groups/{groupId}/messages',
      'POST /v1/groups/{groupId}/read',
      'DELETE /v1/groups/{groupId}/messages/{messageId}',
      'GET /v1/store/products',
      'GET /v1/store/products/{productId}',
      'POST /v1/store/orders',
      'GET /v1/me/orders',
      'GET /v1/store/orders/{orderId}',
      'POST /v1/store/orders/{orderId}/test-pay',
      'POST /v1/store/orders/{orderId}/cancel',
      'GET /v1/trainers/near',
      'GET /v1/app-config',
      'GET /v1/fx',
      'GET /v1/places/search',
      'GET /v1/places/nearest',
      'GET /v1/pets/{petId}/weights',
      'POST /v1/pets/{petId}/weights',
      'DELETE /v1/pets/{petId}/weights/{weightId}',
      'GET /v1/pets/{petId}/care',
      'POST /v1/pets/{petId}/care',
      'POST /v1/pets/{petId}/care/{careId}/done',
      'DELETE /v1/pets/{petId}/care/{careId}',
      // Clinic CRM
      'GET /v1/clinics/{clinicId}/pets/{petId}/notes',
      'POST /v1/clinics/{clinicId}/pets/{petId}/notes',
      'PATCH /v1/clinics/{clinicId}/pets/{petId}/notes/{id}',
      'DELETE /v1/clinics/{clinicId}/pets/{petId}/notes/{id}',
      'GET /v1/clinics/{clinicId}/tasks',
      'POST /v1/clinics/{clinicId}/tasks',
      'PATCH /v1/clinics/{clinicId}/tasks/{id}',
      'DELETE /v1/clinics/{clinicId}/tasks/{id}',
      'GET /v1/clinics/{clinicId}/recalls',
      'POST /v1/clinics/{clinicId}/recalls',
      'GET /v1/clinics/{clinicId}/dashboard',
      'GET /v1/admin/dashboard',
    ];
    expect(documented.sort()).toEqual(expected.sort());
    // The isolated growth integration is not mounted unless enabled.
    expect(documented.some((r) => r.includes('/internal/'))).toBe(false);
    // Authenticated endpoints declare bearer auth.
    expect(res.body.paths['/v1/me'].get.security).toEqual([{ bearerAuth: [] }]);
    expect(res.body.paths['/v1/auth/login'].post.security).toBeUndefined();
    // Optional auth: anonymous or bearer.
    expect(res.body.paths['/v1/clinics/{clinicId}'].get.security).toEqual([{}, { bearerAuth: [] }]);
  });
});

describe('app config', () => {
  it('offers every feature outside the pilot', async () => {
    const res = await request(h.app).get('/v1/app-config').expect(200);
    expect(res.body).toEqual({
      pilot: false,
      features: { store: true, plans: true, ai: false },
      demo: false,
      policies: { terms: '2026-10', privacy: '2026-10' },
      demoLogin: false,
      demoAccounts: [],
    });
  });
});
