import type { Deps } from '../../deps.js';
import { requestCtx } from '../../lib/request-ctx.js';
import type { ApiRouter } from '../../openapi/route.js';
import {
  CertificateQuery,
  ClinicIdParams,
  ClinicPetParams,
  ContactOwnerSchema,
  InvoicesCsvQuery,
  PetIdParams,
  SendAllRecallsBody,
  SendAllRecallsSchema,
} from './schemas.js';
import { createDocumentsService } from './service.js';

const STAFF = 'For the clinic’s vets and clinic admins.';
const CSV_NOTE = 'Returns a UTF-8 CSV file (with a byte-order mark, so Excel opens Hebrew correctly) as an attachment.';

/** Printable documents, spreadsheet exports and two reception shortcuts. */
export function registerDocumentRoutes(api: ApiRouter, deps: Deps) {
  const documents = createDocumentsService(deps);
  const tags = ['documents'];

  api.route({
    method: 'get',
    path: '/v1/pets/:petId/certificate',
    tags: ['records', ...tags],
    summary: 'Printable vaccination certificate',
    description:
      'A self-contained A4 page (text/html) in the request language: pet, microchip and member number, owner, ' +
      'every vaccination from the pet’s history with its next due date, the rabies status and, when a clinic ' +
      'issues it (clinicId), the clinic block with a signature line. Owners omit clinicId; verified vets of a ' +
      'clinic the owner shares the pet with pass it. Audited as an export; refusals answer 404.',
    auth: 'user',
    params: PetIdParams,
    query: CertificateQuery,
    status: 200,
    errors: [404],
    handler: async ({ actor, params, query, req, res }) => {
      const html = await documents.certificate(requestCtx(req, actor), params.petId, query.clinicId, req.ctx.locale);
      res.status(200).type('html').send(html);
    },
  });

  api.route({
    method: 'get',
    path: '/v1/clinics/:clinicId/patients.csv',
    tags: ['clinics', ...tags],
    summary: 'Patients list as CSV',
    description:
      `${STAFF} ${CSV_NOTE} Columns: pet, species, breed, microchip, member no., owner, phone, email, ` +
      'last visit, next vaccine due, balance due ₪. Audited.',
    auth: 'user',
    params: ClinicIdParams,
    status: 200,
    errors: [403, 404],
    handler: async ({ actor, params, req, res }) => {
      const csv = await documents.patientsCsv(requestCtx(req, actor), params.clinicId, req.ctx.locale);
      res
        .status(200)
        .type('text/csv; charset=utf-8')
        .set('Content-Disposition', 'attachment; filename="patients.csv"')
        .send(csv);
    },
  });

  api.route({
    method: 'get',
    path: '/v1/clinics/:clinicId/invoices.csv',
    tags: ['billing', ...tags],
    summary: 'Invoices as CSV',
    description:
      `${STAFF} ${CSV_NOTE} Columns: number, date, status, pet, owner, subtotal, VAT, total, paid on, method. ` +
      'Filter by status and by date (issued, or opened while draft). Amounts in ₪. Audited.',
    auth: 'user',
    params: ClinicIdParams,
    query: InvoicesCsvQuery,
    status: 200,
    errors: [403, 404],
    handler: async ({ actor, params, query, req, res }) => {
      const csv = await documents.invoicesCsv(requestCtx(req, actor), params.clinicId, query, req.ctx.locale);
      res
        .status(200)
        .type('text/csv; charset=utf-8')
        .set('Content-Disposition', 'attachment; filename="invoices.csv"')
        .send(csv);
    },
  });

  api.route({
    method: 'post',
    path: '/v1/clinics/:clinicId/recalls/send-all',
    tags: ['clinic-crm', ...tags],
    summary: 'Send every due vaccine recall',
    description:
      `${STAFF} Sends the recall to the owner of every row of the recalls list (due within \`days\`) that was not ` +
      'reminded in the last 14 days, and records each as a completed RECALL task. Returns how many went out.',
    auth: 'user',
    params: ClinicIdParams,
    body: SendAllRecallsBody,
    status: 200,
    response: SendAllRecallsSchema,
    errors: [403, 404],
    handler: ({ actor, params, body, req }) =>
      documents.sendAllRecalls(requestCtx(req, actor), params.clinicId, body.days),
  });

  api.route({
    method: 'post',
    path: '/v1/clinics/:clinicId/pets/:petId/contact',
    tags: ['chat', ...tags],
    summary: 'Message a patient’s owner',
    description:
      `${STAFF} Only for pets whose owner currently shares them with the clinic. Finds or opens the one-to-one ` +
      'conversation between you and the owner (requires a verified e-mail). 409 if the owner blocked you.',
    auth: 'user',
    params: ClinicPetParams,
    status: 200,
    response: ContactOwnerSchema,
    errors: [403, 404, 409],
    handler: ({ actor, params, req }) => documents.contactOwner(requestCtx(req, actor), params.clinicId, params.petId),
  });
}
