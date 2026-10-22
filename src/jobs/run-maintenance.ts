// Scheduled job (hourly): anchor the audit chain externally and clean up
// abandoned uploads.
import { createDeps } from '../bootstrap.js';
import { createS3Storage } from '../lib/storage/storage.js';
import { anchorAuditChain } from '../modules/audit/anchor.js';
import { remindUnpaidInvoices } from '../modules/billing/jobs.js';
import { remindAppointments } from '../modules/appointments/jobs.js';
import { cleanupAbandonedUploads } from '../modules/records/maintenance.js';

const deps = await createDeps();
try {
  const { config } = deps;
  // Anchors go to their own write-once (Object Lock) bucket when configured.
  const anchorStorage = config.AUDIT_ANCHOR_BUCKET
    ? createS3Storage({
        bucket: config.AUDIT_ANCHOR_BUCKET,
        region: config.S3_REGION,
        endpoint: config.S3_ENDPOINT,
        forcePathStyle: config.S3_FORCE_PATH_STYLE,
      })
    : deps.storage;
  const anchor = await anchorAuditChain(deps.db, anchorStorage);
  const cleanup = await cleanupAbandonedUploads(deps);
  const reminders = await remindUnpaidInvoices(deps);
  const appointmentReminders = await remindAppointments(deps);
  deps.logger.info(
    { anchor, ...cleanup, invoiceReminders: reminders.reminded, appointmentReminders: appointmentReminders.reminded },
    'maintenance job finished',
  );
} finally {
  await deps.db.$disconnect();
}
