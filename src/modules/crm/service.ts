import type { z } from 'zod';
import type { Deps } from '../../deps.js';
import type { Prisma } from '../../generated/prisma/client.js';
import type { ClinicRole } from '../../generated/prisma/enums.js';
import { AppError, badRequest, conflict, forbidden, notFound } from '../../lib/errors.js';
import type { LocalizedText } from '../../lib/i18n/index.js';
import { newId } from '../../lib/ids.js';
import type { RequestCtx } from '../../lib/request-ctx.js';
import { BUSINESS_TIME_ZONE } from '../../lib/time.js';
import { writeAudit, type AuditActorRole } from '../audit/writer.js';
import { notify } from '../notifications/service.js';
import { custodianUserIds } from '../pets/custody.js';
import { activeGrantWhere } from '../records/access.js';
import { monthHistory } from './history.js';
import { VACCINES, type VaccineCode } from '../records/vaccines.js';
import { addDays, dateOnly, latestVaccinations, localPeriods, toDateColumn } from './patient-stats.js';
import type { CreateNoteBody, CreateTaskBody, TasksQuery, UpdateTaskBody } from './schemas.js';

/** A recall for the same vaccine is not repeated within this window. */
const RECALL_COOLDOWN_DAYS = 14;
const PHOTO_URL_TTL_SEC = 300;
const LIST_CAP = 500;

const taskInclude = {
  pet: { select: { id: true, name: true, species: true } },
  assignee: { select: { id: true, firstName: true, lastName: true } },
  createdBy: { select: { id: true, firstName: true, lastName: true } },
} satisfies Prisma.ClinicTaskInclude;
type TaskRow = Prisma.ClinicTaskGetPayload<{ include: typeof taskInclude }>;

const noteSlot = (petId: string, id: string) => ({ petId, field: 'ClinicNote.body', recordId: id });
const recallDetails = (vaccineCode: string, nextDueAt: Date) => JSON.stringify({ vaccineCode, nextDueAt });
const recallMarker = (vaccineCode: string) => `"vaccineCode":"${vaccineCode}"`;

/**
 * The clinic's own working records: private notes on patients, a task list
 * for the team, vaccine recalls, and the numbers behind the dashboards.
 * Everything here is for the clinic's staff (vets and clinic admins); pets
 * come into view only while their owner's grant to the clinic is active.
 */
export function createCrmService(deps: Pick<Deps, 'db' | 'cipher' | 'storage' | 'mailer' | 'logger' | 'config'>) {
  const { db, cipher, storage } = deps;

  /** The clinic (existing, not deleted) and the caller's roles there; 403 unless they are staff. */
  async function requireStaff(ctx: RequestCtx, clinicId: string) {
    const clinic = await db.clinic.findUnique({
      where: { id: clinicId },
      select: { id: true, name: true, timeZone: true, deletedAt: true },
    });
    if (!clinic || clinic.deletedAt) throw notFound();
    const staff = await db.clinicStaff.findMany({ where: { clinicId, userId: ctx.actor.id }, select: { role: true } });
    if (staff.length === 0) throw forbidden();
    const roles = staff.map((s) => s.role);
    const auditRole: AuditActorRole = roles.includes('VET') ? 'VET' : 'CLINIC_STAFF';
    return { clinic: { ...clinic, name: clinic.name as LocalizedText }, roles, auditRole };
  }

  /** Only pets whose owner currently shares them with the clinic (the patients list's rule). */
  async function requirePatient(clinicId: string, petId: string) {
    const grant = await db.petAccessGrant.findFirst({
      where: { clinicId, petId, ...activeGrantWhere(), pet: { deletedAt: null } },
      select: { id: true },
    });
    if (!grant) throw forbidden();
  }

  async function isStaff(clinicId: string, userId: string, roles?: ClinicRole[]) {
    return (await db.clinicStaff.count({ where: { clinicId, userId, ...(roles ? { role: { in: roles } } : {}) } })) > 0;
  }

  // ───────────────────────────── notes ─────────────────────────────

  async function noteDto(n: Prisma.ClinicNoteGetPayload<{ include: { author: true } }>) {
    return {
      id: n.id,
      body: await cipher.decrypt(noteSlot(n.petId, n.id), n.bodyEnc).catch(() => '[unavailable]'),
      author: { id: n.author.id, firstName: n.author.firstName, lastName: n.author.lastName },
      pinned: n.pinned,
      createdAt: n.createdAt.toISOString(),
    };
  }

  async function loadNote(clinicId: string, petId: string, id: string) {
    const note = await db.clinicNote.findUnique({ where: { id }, include: { author: true } });
    if (!note || note.clinicId !== clinicId || note.petId !== petId || note.deletedAt) throw notFound();
    return note;
  }

  // ───────────────────────────── tasks ─────────────────────────────

  const taskDto = (t: TaskRow) => ({
    id: t.id,
    kind: t.kind,
    status: t.status,
    title: t.title,
    details: t.details,
    dueAt: dateOnly(t.dueAt),
    doneAt: t.doneAt?.toISOString() ?? null,
    pet: t.pet,
    assignee: t.assignee,
    createdBy: t.createdBy,
    createdAt: t.createdAt.toISOString(),
    updatedAt: t.updatedAt.toISOString(),
  });

  async function loadTask(clinicId: string, id: string) {
    const task = await db.clinicTask.findUnique({ where: { id }, include: taskInclude });
    if (!task || task.clinicId !== clinicId) throw notFound();
    return task;
  }

  async function validateTaskRefs(clinicId: string, refs: { petId?: string | null; assigneeId?: string | null }) {
    const errors = [];
    if (refs.assigneeId && !(await isStaff(clinicId, refs.assigneeId)))
      errors.push({ path: 'body.assigneeId', message: 'Not a member of this clinic’s staff' });
    if (refs.petId) {
      const patient = await db.petAccessGrant.findFirst({
        where: { clinicId, petId: refs.petId, ...activeGrantWhere(), pet: { deletedAt: null } },
        select: { id: true },
      });
      if (!patient) errors.push({ path: 'body.petId', message: 'Not a patient of this clinic' });
    }
    if (errors.length) throw badRequest(errors);
  }

  async function notifyAssignee(task: TaskRow, clinicName: LocalizedText) {
    if (!task.assigneeId) return;
    await notify(deps, task.assigneeId, 'TASK_ASSIGNED', { taskId: task.id, clinicName, title: task.title });
  }

  async function openTasks(clinicId: string, take: number) {
    const rows = await db.clinicTask.findMany({
      where: { clinicId, status: 'OPEN' },
      include: taskInclude,
      orderBy: [{ dueAt: { sort: 'asc', nulls: 'last' } }, { createdAt: 'asc' }],
      take,
    });
    return rows.map(taskDto);
  }

  // ───────────────────────────── recalls ─────────────────────────────

  async function recallRows(clinicId: string, days: number, now = new Date()) {
    const grants = await db.petAccessGrant.findMany({
      where: { clinicId, ...activeGrantWhere(now), pet: { deletedAt: null } },
      select: {
        pet: {
          select: {
            id: true,
            name: true,
            species: true,
            photoKey: true,
            owner: { select: { id: true, firstName: true, lastName: true, phoneE164: true, email: true } },
          },
        },
      },
    });
    const pets = new Map(grants.map((g) => [g.pet.id, g.pet]));
    const horizon = new Date(now.getTime() + days * 86_400_000);
    const due = (await latestVaccinations(db, [...pets.keys()]))
      .filter((v): v is typeof v & { nextDueAt: Date } => !!v.nextDueAt && v.nextDueAt <= horizon)
      .sort((a, b) => a.nextDueAt.getTime() - b.nextDueAt.getTime());
    const recalls = due.length
      ? await db.clinicTask.findMany({
          where: { clinicId, kind: 'RECALL', petId: { in: [...new Set(due.map((d) => d.petId))] } },
          select: { petId: true, details: true, doneAt: true, createdAt: true },
          orderBy: { createdAt: 'desc' },
        })
      : [];
    return Promise.all(
      due.map(async (v) => {
        const pet = pets.get(v.petId)!;
        const last = recalls.find((r) => r.petId === v.petId && r.details?.includes(recallMarker(v.vaccineCode)));
        return {
          pet: {
            id: pet.id,
            name: pet.name,
            species: pet.species,
            photoUrl: pet.photoKey ? await storage.presignDownload(pet.photoKey, PHOTO_URL_TTL_SEC) : null,
          },
          owner: pet.owner
            ? {
                id: pet.owner.id,
                firstName: pet.owner.firstName,
                lastName: pet.owner.lastName,
                phone: pet.owner.phoneE164,
                email: pet.owner.email,
              }
            : null,
          vaccineCode: v.vaccineCode,
          vaccineName: VACCINES[v.vaccineCode as VaccineCode] ?? VACCINES.OTHER,
          nextDueAt: v.nextDueAt.toISOString(),
          overdue: v.nextDueAt < now,
          lastRecallAt: (last?.doneAt ?? last?.createdAt)?.toISOString() ?? null,
        };
      }),
    );
  }

  return {
    async listNotes(ctx: RequestCtx, clinicId: string, petId: string) {
      const { auditRole } = await requireStaff(ctx, clinicId);
      await requirePatient(clinicId, petId);
      const rows = await db.clinicNote.findMany({
        where: { clinicId, petId, deletedAt: null },
        include: { author: true },
        orderBy: [{ pinned: 'desc' }, { createdAt: 'desc' }],
        take: LIST_CAP,
      });
      await writeAudit(db, ctx, {
        actorRole: auditRole,
        action: 'LIST',
        outcome: 'ALLOWED',
        resourceType: 'PET_RECORDS',
        resourceId: petId,
        petId,
        clinicId,
        reason: `${rows.length} clinic notes`,
      });
      return Promise.all(rows.map(noteDto));
    },

    async createNote(ctx: RequestCtx, clinicId: string, petId: string, body: z.infer<typeof CreateNoteBody>) {
      const { auditRole } = await requireStaff(ctx, clinicId);
      await requirePatient(clinicId, petId);
      const id = newId();
      const bodyEnc = await cipher.encrypt(noteSlot(petId, id), body.body);
      await db.$transaction(async (tx) => {
        await tx.clinicNote.create({
          data: { id, clinicId, petId, authorId: ctx.actor.id, bodyEnc, pinned: body.pinned },
        });
        await writeAudit(tx, ctx, {
          actorRole: auditRole,
          action: 'CREATE',
          outcome: 'ALLOWED',
          resourceType: 'PET_RECORDS',
          resourceId: id,
          petId,
          clinicId,
          reason: 'clinic note',
        });
      });
      return noteDto(await db.clinicNote.findUniqueOrThrow({ where: { id }, include: { author: true } }));
    },

    async pinNote(ctx: RequestCtx, clinicId: string, petId: string, id: string, pinned: boolean) {
      const { auditRole } = await requireStaff(ctx, clinicId);
      await requirePatient(clinicId, petId);
      await loadNote(clinicId, petId, id);
      await db.$transaction(async (tx) => {
        await tx.clinicNote.update({ where: { id }, data: { pinned } });
        await writeAudit(tx, ctx, {
          actorRole: auditRole,
          action: 'AMEND',
          outcome: 'ALLOWED',
          resourceType: 'PET_RECORDS',
          resourceId: id,
          petId,
          clinicId,
          reason: pinned ? 'clinic note pinned' : 'clinic note unpinned',
        });
      });
      return noteDto(await loadNote(clinicId, petId, id));
    },

    async deleteNote(ctx: RequestCtx, clinicId: string, petId: string, id: string) {
      const { auditRole } = await requireStaff(ctx, clinicId);
      await requirePatient(clinicId, petId);
      await loadNote(clinicId, petId, id);
      await db.$transaction(async (tx) => {
        await tx.clinicNote.update({ where: { id }, data: { deletedAt: new Date() } });
        await writeAudit(tx, ctx, {
          actorRole: auditRole,
          action: 'MARK_IN_ERROR',
          outcome: 'ALLOWED',
          resourceType: 'PET_RECORDS',
          resourceId: id,
          petId,
          clinicId,
          reason: 'clinic note deleted',
        });
      });
    },

    async listTasks(ctx: RequestCtx, clinicId: string, q: z.infer<typeof TasksQuery>) {
      const { clinic } = await requireStaff(ctx, clinicId);
      const { today } = localPeriods(clinic.timeZone);
      const dueWhere: Prisma.ClinicTaskWhereInput =
        q.due === 'overdue'
          ? { dueAt: { lt: toDateColumn(today) }, status: 'OPEN' }
          : q.due === 'today'
            ? { dueAt: toDateColumn(today) }
            : q.due === 'week'
              ? { dueAt: { gte: toDateColumn(today), lte: toDateColumn(addDays(today, 7)) } }
              : {};
      const rows = await db.clinicTask.findMany({
        where: {
          clinicId,
          ...(q.status ? { status: q.status } : {}),
          ...(q.assigneeId ? { assigneeId: q.assigneeId } : {}),
          ...(q.petId ? { petId: q.petId } : {}),
          ...dueWhere,
        },
        include: taskInclude,
        orderBy: [{ status: 'asc' }, { dueAt: { sort: 'asc', nulls: 'last' } }, { createdAt: 'asc' }],
        take: LIST_CAP,
      });
      return rows.map(taskDto);
    },

    async createTask(ctx: RequestCtx, clinicId: string, body: z.infer<typeof CreateTaskBody>) {
      const { clinic } = await requireStaff(ctx, clinicId);
      await validateTaskRefs(clinicId, body);
      const task = await db.clinicTask.create({
        data: {
          id: newId(),
          clinicId,
          createdById: ctx.actor.id,
          title: body.title,
          details: body.details ?? null,
          kind: body.kind,
          dueAt: body.dueAt ? toDateColumn(body.dueAt) : null,
          petId: body.petId ?? null,
          assigneeId: body.assigneeId ?? null,
        },
        include: taskInclude,
      });
      if (task.assigneeId && task.assigneeId !== ctx.actor.id) await notifyAssignee(task, clinic.name);
      return taskDto(task);
    },

    async updateTask(ctx: RequestCtx, clinicId: string, id: string, patch: z.infer<typeof UpdateTaskBody>) {
      const { clinic } = await requireStaff(ctx, clinicId);
      const current = await loadTask(clinicId, id);
      await validateTaskRefs(clinicId, patch);
      const { dueAt, status, ...rest } = patch;
      const task = await db.clinicTask.update({
        where: { id },
        data: {
          ...rest,
          ...(dueAt !== undefined ? { dueAt: dueAt ? toDateColumn(dueAt) : null } : {}),
          ...(status !== undefined && status !== current.status
            ? { status, doneAt: status === 'DONE' ? new Date() : null }
            : {}),
        },
        include: taskInclude,
      });
      const reassigned = task.assigneeId && task.assigneeId !== current.assigneeId && task.assigneeId !== ctx.actor.id;
      if (reassigned) await notifyAssignee(task, clinic.name);
      return taskDto(task);
    },

    async deleteTask(ctx: RequestCtx, clinicId: string, id: string) {
      await requireStaff(ctx, clinicId);
      await loadTask(clinicId, id);
      await db.clinicTask.delete({ where: { id } });
    },

    async recalls(ctx: RequestCtx, clinicId: string, days: number) {
      await requireStaff(ctx, clinicId);
      return recallRows(clinicId, days);
    },

    /** Tells the owner a vaccine is due and records that it was sent, so the team doesn't nag. */
    async sendRecall(ctx: RequestCtx, clinicId: string, petId: string, vaccineCode: VaccineCode) {
      const { clinic } = await requireStaff(ctx, clinicId);
      await requirePatient(clinicId, petId);
      const latest = (await latestVaccinations(db, [petId])).find((v) => v.vaccineCode === vaccineCode);
      if (!latest?.nextDueAt) throw notFound();
      const since = new Date(Date.now() - RECALL_COOLDOWN_DAYS * 86_400_000);
      const recent = await db.clinicTask.findFirst({
        where: {
          clinicId,
          petId,
          kind: 'RECALL',
          createdAt: { gte: since },
          details: { contains: recallMarker(vaccineCode) },
        },
        select: { createdAt: true },
      });
      if (recent) throw conflict('conflict', `A recall for ${vaccineCode} was sent on ${dateOnly(recent.createdAt)}`);
      const pet = await db.pet.findUniqueOrThrow({
        where: { id: petId },
        select: { name: true, ownerId: true, organizationId: true },
      });
      const now = new Date();
      const task = await db.clinicTask.create({
        data: {
          id: newId(),
          clinicId,
          petId,
          createdById: ctx.actor.id,
          assigneeId: ctx.actor.id,
          kind: 'RECALL',
          status: 'DONE',
          title: `Recall: ${vaccineCode}`,
          details: recallDetails(vaccineCode, latest.nextDueAt),
          dueAt: toDateColumn(localPeriods(clinic.timeZone, now).today),
          doneAt: now,
        },
      });
      for (const userId of await custodianUserIds(db, pet))
        await notify(deps, userId, 'VACCINE_RECALL', {
          petId,
          petName: pet.name,
          clinicId,
          clinicName: clinic.name,
          vaccineCode,
          nextDueAt: latest.nextDueAt.toISOString(),
        });
      return {
        taskId: task.id,
        petId,
        vaccineCode,
        nextDueAt: latest.nextDueAt.toISOString(),
        sentAt: now.toISOString(),
      };
    },

    /** Sends the recall for every due row not reminded in the last 14 days; the rest are counted as skipped. */
    async sendAllRecalls(ctx: RequestCtx, clinicId: string, days: number) {
      await requireStaff(ctx, clinicId);
      const since = Date.now() - RECALL_COOLDOWN_DAYS * 86_400_000;
      let sent = 0;
      let skipped = 0;
      for (const r of await recallRows(clinicId, days)) {
        if (r.lastRecallAt && new Date(r.lastRecallAt).getTime() >= since) {
          skipped += 1;
          continue;
        }
        try {
          await this.sendRecall(ctx, clinicId, r.pet.id, r.vaccineCode as VaccineCode);
          sent += 1;
        } catch (err) {
          // A recall that went out meanwhile (another desk) is a skip, not a failure.
          if (err instanceof AppError && err.status === 409) skipped += 1;
          else throw err;
        }
      }
      return { sent, skipped };
    },

    async dashboard(ctx: RequestCtx, clinicId: string) {
      const { clinic } = await requireStaff(ctx, clinicId);
      const now = new Date();
      const p = localPeriods(clinic.timeZone, now);
      const finalAt = (gte: Date, lt: Date) => ({ clinicId, status: 'FINAL' as const, visitedAt: { gte, lt } });
      const [
        visitsToday,
        visitsThisMonth,
        patients,
        recallsDue,
        openCount,
        overdueTasks,
        unpaid,
        paid,
        recent,
        upcoming,
        history,
      ] = await Promise.all([
        db.visit.count({ where: finalAt(p.todayStart, p.tomorrowStart) }),
        db.visit.count({ where: finalAt(p.monthStart, p.nextMonthStart) }),
        db.petAccessGrant.count({ where: { clinicId, ...activeGrantWhere(now), pet: { deletedAt: null } } }),
        recallRows(clinicId, 30, now),
        db.clinicTask.count({ where: { clinicId, status: 'OPEN' } }),
        db.clinicTask.count({ where: { clinicId, status: 'OPEN', dueAt: { lt: toDateColumn(p.today) } } }),
        db.invoice.aggregate({
          where: { clinicId, status: 'ISSUED' },
          _count: { _all: true },
          _sum: { totalAgorot: true },
        }),
        db.invoice.aggregate({
          where: { clinicId, status: 'PAID', paidAt: { gte: p.monthStart, lt: p.nextMonthStart } },
          _sum: { totalAgorot: true },
        }),
        db.visit.findMany({
          where: { clinicId, status: 'FINAL' },
          select: {
            id: true,
            petId: true,
            visitedAt: true,
            reasonEnc: true,
            pet: { select: { id: true, name: true, species: true } },
            vet: { select: { firstName: true, lastName: true } },
          },
          orderBy: [{ visitedAt: 'desc' }, { id: 'desc' }],
          take: 5,
        }),
        openTasks(clinicId, 5),
        monthHistory(db, clinicId, clinic.timeZone, now),
      ]);
      const recentVisits = await Promise.all(
        recent.map(async (v) => ({
          id: v.id,
          visitedAt: v.visitedAt.toISOString(),
          pet: v.pet,
          vet: v.vet,
          // Same slot the visits service writes; unavailable (shredded key) reads as null.
          reason: await cipher
            .decryptOptional({ petId: v.petId, field: 'Visit.reason', recordId: v.id }, v.reasonEnc)
            .catch(() => null),
        })),
      );
      return {
        visitsToday,
        visitsThisMonth,
        patients,
        vaccinesDue30d: recallsDue.length,
        openTasks: openCount,
        overdueTasks,
        unpaidInvoices: { count: unpaid._count._all, totalAgorot: unpaid._sum.totalAgorot ?? 0 },
        revenueThisMonthAgorot: paid._sum.totalAgorot ?? 0,
        recentVisits,
        upcomingTasks: upcoming,
        recallsDue: recallsDue.slice(0, 5),
        history,
      };
    },

    /** Platform-wide counts for the admin home screen (PLATFORM_ADMIN; the route enforces it). */
    async adminDashboard(actor: RequestCtx['actor']) {
      if (actor.platformRole !== 'PLATFORM_ADMIN') throw forbidden();
      const now = new Date();
      const weekAgo = new Date(now.getTime() - 7 * 86_400_000);
      const p = localPeriods(BUSINESS_TIME_ZONE, now);
      const month = { gte: p.monthStart, lt: p.nextMonthStart };
      const [
        users,
        newUsers7d,
        pets,
        clinicsActive,
        clinicsTotal,
        vetsPendingReview,
        reports,
        visits7d,
        issued,
        paid,
        triage,
      ] = await Promise.all([
        db.user.count({ where: { status: { not: 'ERASED' } } }),
        db.user.count({ where: { status: { not: 'ERASED' }, createdAt: { gte: weekAgo } } }),
        db.pet.count({ where: { deletedAt: null } }),
        db.clinic.count({ where: { deletedAt: null, status: 'ACTIVE' } }),
        db.clinic.count({ where: { deletedAt: null } }),
        db.vetProfile.count({ where: { status: 'PENDING' } }),
        db.contentReport.groupBy({ by: ['targetType', 'targetId'], where: { status: 'OPEN' } }),
        db.visit.count({ where: { status: 'FINAL', visitedAt: { gte: weekAgo } } }),
        db.invoice.count({ where: { status: { in: ['ISSUED', 'PAID'] }, issuedAt: month } }),
        db.invoice.aggregate({ where: { status: 'PAID', paidAt: month }, _sum: { totalAgorot: true } }),
        db.triageNote.count({ where: { createdAt: { gte: weekAgo } } }),
      ]);
      return {
        users,
        newUsers7d,
        pets,
        clinics: { active: clinicsActive, total: clinicsTotal },
        vetsPendingReview,
        reportsOpen: reports.length,
        visits7d,
        invoicesIssuedThisMonth: issued,
        revenueThisMonthAgorot: paid._sum.totalAgorot ?? 0,
        triageNotes7d: triage,
      };
    },
  };
}

export type CrmService = ReturnType<typeof createCrmService>;
