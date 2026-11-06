import { useState, type FormEvent } from 'react';
import { api, type ClinicTask, type MyClinic, type RecallRow, type StaffMember, type TaskKind } from '../api';
import { useApp } from '../ctx';
import { pick } from '../i18n';
import { Icon, type IconName } from '../icons';
import { fmt } from '../i18nExtra';
import { ActivityChart } from './ActivityChart';
import { TodayAgenda } from './Appointments';
import { openRecordVisitForAppointment } from './Clinic';
import { ClinicManage } from './ClinicApp';
import {
  Empty,
  ErrorBox,
  errorText,
  Field,
  formatDate,
  formatDateTime,
  Loading,
  money,
  PetAvatar,
  SectionTitle,
  useAction,
  useLoad,
} from '../ui';

// Remembered while the app runs, for staff who work at more than one clinic.
let lastClinicId: string | null = null;
export const rememberClinic = (id: string) => {
  lastClinicId = id;
};
export const startClinic = (clinics: MyClinic[]) =>
  clinics.find((c) => c.clinicId === lastClinicId)?.clinicId ?? clinics[0]?.clinicId ?? '';

const today = () => new Date().toISOString().slice(0, 10);
const ils = (agorot: number) => ({ amountAgorot: agorot, currency: 'ILS' as const });

/** Picks the clinic when the user works at more than one; otherwise shows its name. */
export function ClinicPicker({
  clinics,
  value,
  onChange,
}: {
  clinics: MyClinic[];
  value: string;
  onChange: (id: string) => void;
}) {
  const { locale } = useApp();
  if (clinics.length > 1)
    return (
      <div className="chips scroll-x">
        {clinics.map((c) => (
          <button
            key={c.clinicId}
            className={c.clinicId === value ? 'chip active' : 'chip'}
            onClick={() => {
              rememberClinic(c.clinicId);
              onChange(c.clinicId);
            }}
          >
            <Icon name="hospital" size={16} /> {pick(c.name, locale)}
          </button>
        ))}
      </div>
    );
  const c = clinics[0];
  return c ? (
    <p className="clinic-name">
      <Icon name="hospital" size={18} /> {pick(c.name, locale)}
    </p>
  ) : null;
}

function Stat({
  icon,
  label,
  value,
  sub,
  tone,
  onClick,
}: {
  icon: IconName;
  label: string;
  value: string | number;
  sub?: string;
  tone?: 'danger' | 'ok' | 'warn';
  onClick?: () => void;
}) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag className={`card stat${tone ? ` ${tone}` : ''}`} onClick={onClick}>
      <span className="stat-icon">
        <Icon name={icon} size={20} />
      </span>
      <span className="stat-value num">{value}</span>
      <span className="stat-label">{label}</span>
      {sub && <span className="stat-sub">{sub}</span>}
    </Tag>
  );
}

/** The clinic's day at a glance: numbers, recent visits, tasks and recalls. */
/**
 * The clinic admin's first steps, until each is done: hours, online booking,
 * price list, a vet on the team, the first shared patient. Each row opens the
 * screen where it is done; the card goes away once everything is set.
 */
function ClinicSetup({ clinicId, patients }: { clinicId: string; patients: number }) {
  const { t, push, setTab } = useApp();
  const clinic = useLoad(() => api.clinic(clinicId), [clinicId]);
  const prices = useLoad(() => api.priceItems(clinicId).catch(() => []), [clinicId]);
  const staff = useLoad(() => api.clinicStaff(clinicId).catch(() => []), [clinicId]);
  if (!clinic.data || !prices.data || !staff.data) return null;
  const c = clinic.data;
  const manage = (initial: 'details' | 'hours') => () =>
    push({ title: t.clinicDetails, render: () => <ClinicManage clinicId={clinicId} initial={initial} /> });
  const steps = [
    { key: 'hours', label: t.setupHours, done: c.is24h || c.hours.length > 0, onClick: manage('hours') },
    { key: 'booking', label: t.setupBooking, done: c.onlineBooking === true, onClick: manage('details') },
    { key: 'prices', label: t.setupPrices, done: prices.data.length > 0, onClick: () => setTab('billing') },
    { key: 'team', label: t.setupTeam, done: staff.data.some((s) => s.role === 'VET'), onClick: () => setTab('team') },
    { key: 'patients', label: t.setupPatients, done: patients > 0, onClick: () => setTab('clinic') },
  ];
  const done = steps.filter((s) => s.done).length;
  if (done === steps.length) return null;
  return (
    <div className="card setup">
      <p className="attention-title">
        <Icon name="clipboard" size={16} /> {t.setupTitle}
        <span className="muted small"> · {fmt(t.setupDone, { done, total: steps.length })}</span>
      </p>
      <p className="muted small">{t.setupHint}</p>
      {steps.map((s) => (
        <button key={s.key} className={`attention-row${s.done ? ' done' : ''}`} onClick={s.onClick}>
          <Icon name={s.done ? 'check' : 'chevron'} size={16} />
          <span>{s.label}</span>
        </button>
      ))}
    </div>
  );
}

export function ClinicDashboard({ clinics }: { clinics: MyClinic[] }) {
  const app = useApp();
  const { t, locale, push, setTab, me } = app;
  const [clinicId, setClinicId] = useState(() => startClinic(clinics));
  const isClinicAdmin =
    me?.platformRole === 'PLATFORM_ADMIN' ||
    clinics.some((c) => c.clinicId === clinicId && c.roles.includes('CLINIC_ADMIN'));
  const dash = useLoad(() => api.clinicDashboard(clinicId), [clinicId]);
  const d = dash.data;
  // Only vets record visits (the file's own rule); the desk still confirms, cancels and books.
  const isVet = clinics.some((c) => c.clinicId === clinicId && c.roles.includes('VET'));
  return (
    <div className="pad">
      <ClinicPicker clinics={clinics} value={clinicId} onChange={setClinicId} />
      {dash.loading && !d && <Loading />}
      <ErrorBox error={dash.error} onRetry={dash.reload} />
      {d && (
        <>
          {isClinicAdmin && <ClinicSetup clinicId={clinicId} patients={d.patients} />}
          <div className="stats">
            <Stat
              icon="calendar"
              label={t.visitsToday}
              value={d.visitsToday}
              sub={`${d.visitsThisMonth} · ${t.visitsThisMonth}`}
            />
            <Stat icon="paw" label={t.patientsCount} value={d.patients} onClick={() => setTab('clinic')} />
            <Stat
              icon="syringe"
              label={t.vaccinesDue30d}
              value={d.vaccinesDue30d}
              tone={d.vaccinesDue30d ? 'warn' : undefined}
            />
            <Stat
              icon="clipboard"
              label={t.openTasks}
              value={d.openTasks}
              sub={d.overdueTasks ? fmt(t.overdueTasks, { n: d.overdueTasks }) : undefined}
              tone={d.overdueTasks ? 'danger' : undefined}
              onClick={() => push({ title: t.tasks, render: () => <TasksPage clinicId={clinicId} /> })}
            />
            <Stat
              icon="receipt"
              label={t.unpaidInvoices}
              value={d.unpaidInvoices.count}
              sub={d.unpaidInvoices.count ? money(ils(d.unpaidInvoices.totalAgorot), locale) : undefined}
              tone={d.unpaidInvoices.count ? 'warn' : undefined}
              onClick={() => setTab('billing')}
            />
            <Stat
              icon="money"
              label={t.revenueThisMonth}
              value={money(ils(d.revenueThisMonthAgorot), locale)}
              tone="ok"
            />
          </div>

          <TodayAgenda
            clinicId={clinicId}
            timeZone={clinics.find((c) => c.clinicId === clinicId)?.timeZone}
            canRecord={isVet}
            onOpenPatient={(a) => openRecordVisitForAppointment(app, clinicId, a, dash.reload)}
          />

          {d.history && <ActivityChart history={d.history} locale={locale} />}

          <div className="wide-grid">
            <div>
              <SectionTitle
                action={
                  <button
                    className="link small"
                    onClick={() => push({ title: t.tasks, render: () => <TasksPage clinicId={clinicId} /> })}
                  >
                    {t.seeAll}
                  </button>
                }
              >
                {t.upcomingTasks}
              </SectionTitle>
              <TaskList clinicId={clinicId} tasks={d.upcomingTasks} onChanged={dash.reload} compact />
            </div>
            <div>
              <SectionTitle
                action={d.recallsDue.length > 0 && <SendAllRecalls clinicId={clinicId} onSent={dash.reload} />}
              >
                {t.recallsDue}
              </SectionTitle>
              <RecallList clinicId={clinicId} rows={d.recallsDue} onChanged={dash.reload} />
            </div>
          </div>

          <SectionTitle>{t.recentVisits}</SectionTitle>
          {d.recentVisits.length === 0 ? (
            <Empty icon="file" text={t.noVisits} />
          ) : (
            <div className="card list-card">
              {d.recentVisits.map((v) => (
                <div key={v.id} className="row">
                  <PetAvatar species={v.pet.species} size="sm" />
                  <span className="row-text">
                    <span className="row-title" dir="auto">
                      {v.pet.name}
                      {v.reason ? ` · ${v.reason}` : ''}
                    </span>
                    <span className="row-sub">
                      {formatDateTime(v.visitedAt, locale)} · {v.vet.firstName} {v.vet.lastName}
                    </span>
                  </span>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** Tasks for the clinic, with a quick add form; pass petId to scope to one patient. */
export function TaskList({
  clinicId,
  tasks,
  onChanged,
  compact = false,
}: {
  clinicId: string;
  tasks: ClinicTask[];
  onChanged: () => void;
  compact?: boolean;
}) {
  const { t, locale } = useApp();
  const action = useAction();
  const toggle = async (task: ClinicTask) => {
    if (
      await action.run(() =>
        api.updateClinicTask(clinicId, task.id, { status: task.status === 'DONE' ? 'OPEN' : 'DONE' }),
      )
    )
      onChanged();
  };
  if (!tasks.length) return <Empty icon="check" text={t.noTasks} />;
  const now = today();
  return (
    <div className="card list-card">
      {tasks.map((task) => {
        const late = task.status === 'OPEN' && task.dueAt && task.dueAt < now;
        return (
          <div key={task.id} className={`row task${task.status === 'DONE' ? ' done' : ''}`}>
            <button
              className={`task-check${task.status === 'DONE' ? ' on' : ''}`}
              aria-label={task.status === 'DONE' ? t.reopen : t.markDoneTask}
              disabled={action.busy}
              onClick={() => void toggle(task)}
            >
              <Icon name="check" size={16} />
            </button>
            <span className="row-text">
              <span className="row-title" dir="auto">
                {task.title}
              </span>
              <span className="row-sub">
                {task.pet && (
                  <>
                    <span dir="auto">{task.pet.name}</span> ·{' '}
                  </>
                )}
                {t.taskKinds[task.kind]}
                {task.dueAt && (
                  <>
                    {' · '}
                    <span className={late ? 'danger-text' : ''}>
                      {task.dueAt === now ? t.todayLabel : formatDate(task.dueAt, locale)}
                    </span>
                  </>
                )}
                {!compact && task.assignee && ` · ${task.assignee.firstName} ${task.assignee.lastName}`}
              </span>
            </span>
            {late && <span className="pill danger">{t.overdueLabel}</span>}
          </div>
        );
      })}
    </div>
  );
}

export function NewTaskForm({ clinicId, petId, onAdded }: { clinicId: string; petId?: string; onAdded: () => void }) {
  const { t } = useApp();
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState<TaskKind>('FOLLOW_UP');
  const [dueAt, setDueAt] = useState('');
  const [assigneeId, setAssigneeId] = useState('');
  const staff = useLoad(() => api.clinicStaff(clinicId).catch(() => []), [clinicId]);
  const action = useAction();
  async function submit(e: FormEvent) {
    e.preventDefault();
    const ok = await action.run(() =>
      api.addClinicTask(clinicId, {
        title: title.trim(),
        kind,
        ...(dueAt ? { dueAt } : {}),
        ...(petId ? { petId } : {}),
        ...(assigneeId ? { assigneeId } : {}),
      }),
    );
    if (ok) {
      setTitle('');
      setDueAt('');
      onAdded();
    }
  }
  const people = (staff.data ?? []).filter((m, i, all) => all.findIndex((x) => x.userId === m.userId) === i);
  return (
    <form className="card form" onSubmit={submit}>
      <Field label={t.taskTitle}>
        <input dir="auto" required maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} />
      </Field>
      <div className="row2">
        <Field label={t.taskKind}>
          <select value={kind} onChange={(e) => setKind(e.target.value as TaskKind)}>
            {(['FOLLOW_UP', 'RECALL', 'CALL', 'OTHER'] as TaskKind[]).map((k) => (
              <option key={k} value={k}>
                {t.taskKinds[k]}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t.dueDate}>
          <input type="date" value={dueAt} onChange={(e) => setDueAt(e.target.value)} />
        </Field>
      </div>
      <Field label={t.assignee}>
        <select value={assigneeId} onChange={(e) => setAssigneeId(e.target.value)}>
          <option value="">{t.anyone}</option>
          {people.map((m: StaffMember) => (
            <option key={m.userId} value={m.userId}>
              {m.firstName} {m.lastName}
            </option>
          ))}
        </select>
      </Field>
      <ErrorBox error={action.error} />
      <button className="btn primary block" disabled={action.busy || !title.trim()}>
        <Icon name="plus" size={18} /> {t.newTask}
      </button>
    </form>
  );
}

/** All tasks of a clinic: open ones first, with filters and a new-task form. */
export function TasksPage({ clinicId, petId }: { clinicId: string; petId?: string }) {
  const { t } = useApp();
  const [showDone, setShowDone] = useState(false);
  const tasks = useLoad(
    () => api.clinicTasks(clinicId, { status: showDone ? 'DONE' : 'OPEN', ...(petId ? { petId } : {}) }),
    [clinicId, petId, showDone],
  );
  return (
    <div className="pad">
      <div className="wide-grid">
        <div>
          <div className="chips">
            <button className={showDone ? 'chip' : 'chip active'} onClick={() => setShowDone(false)}>
              {t.openTasks}
            </button>
            <button className={showDone ? 'chip active' : 'chip'} onClick={() => setShowDone(true)}>
              {t.showDone}
            </button>
          </div>
          {tasks.loading && !tasks.data && <Loading />}
          <ErrorBox error={tasks.error} onRetry={tasks.reload} />
          {tasks.data && <TaskList clinicId={clinicId} tasks={tasks.data} onChanged={tasks.reload} />}
        </div>
        <div>
          <SectionTitle>{t.newTask}</SectionTitle>
          <NewTaskForm clinicId={clinicId} {...(petId ? { petId } : {})} onAdded={tasks.reload} />
        </div>
      </div>
    </div>
  );
}

/** One tap sends the recall to every owner on the list who was not reminded in the last 14 days. */
function SendAllRecalls({ clinicId, onSent }: { clinicId: string; onSent: () => void }) {
  const { t } = useApp();
  const action = useAction();
  const [sent, setSent] = useState<number | null>(null);
  const run = async () => {
    const r = await action.run(() => api.sendAllRecalls(clinicId));
    if (r) {
      setSent(r.sent);
      onSent();
    }
  };
  if (sent !== null) return <span className="pill ok">{fmt(t.recallsSentCount, { n: sent })}</span>;
  return (
    <button className="link small" disabled={action.busy} onClick={() => void run()}>
      {action.error ? errorText(action.error, t) : t.sendAllRecalls}
    </button>
  );
}

/** Vaccines coming due among the clinic's patients, with a one-tap owner reminder. */
export function RecallList({
  clinicId,
  rows,
  onChanged,
}: {
  clinicId: string;
  rows: RecallRow[];
  onChanged: () => void;
}) {
  const { t, locale } = useApp();
  const action = useAction();
  const [sent, setSent] = useState<string | null>(null);
  const send = async (r: RecallRow) => {
    setSent(null);
    if (await action.run(() => api.sendRecall(clinicId, r.pet.id, r.vaccineCode))) {
      setSent(`${r.pet.id}-${r.vaccineCode}`);
      onChanged();
    }
  };
  if (!rows.length) return <Empty icon="syringe" text={t.noReminders} />;
  const recent = (iso: string | null) => iso && Date.now() - new Date(iso).getTime() < 14 * 86_400_000;
  return (
    <div className="card list-card">
      <ErrorBox error={action.error} />
      {rows.map((r) => {
        const key = `${r.pet.id}-${r.vaccineCode}`;
        return (
          <div key={key} className="row">
            <PetAvatar species={r.pet.species} photoUrl={r.pet.photoUrl} size="sm" />
            <span className="row-text">
              <span className="row-title" dir="auto">
                {r.pet.name} · {pick(r.vaccineName, locale)}
              </span>
              <span className="row-sub">
                <span className={r.overdue ? 'danger-text' : ''}>{formatDate(r.nextDueAt, locale)}</span>
                {r.owner && ` · ${r.owner.firstName} ${r.owner.lastName}`}
                {r.owner?.phone && (
                  <>
                    {' · '}
                    <a href={`tel:${r.owner.phone}`} dir="ltr">
                      {r.owner.phone}
                    </a>
                  </>
                )}
              </span>
            </span>
            {sent === key || recent(r.lastRecallAt) ? (
              <span className="pill ok">
                {sent === key ? t.recallSent : fmt(t.recallRecently, { date: formatDate(r.lastRecallAt!, locale) })}
              </span>
            ) : (
              <button className="btn small ghost" disabled={action.busy} onClick={() => void send(r)}>
                <Icon name="bell" size={14} /> {t.sendRecall}
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** PetAuto's own numbers, for platform admins. */
export function AdminDashboard() {
  const { t, locale } = useApp();
  const d = useLoad(() => api.adminDashboard());
  if (d.loading && !d.data) return <Loading />;
  if (!d.data) return <ErrorBox error={d.error} onRetry={d.reload} />;
  const x = d.data;
  return (
    <div className="stats">
      <Stat icon="users" label={t.usersCount} value={x.users} sub={`+${x.newUsers7d} · ${t.newUsers7d}`} />
      <Stat icon="paw" label={t.petsCount} value={x.pets} />
      <Stat
        icon="hospital"
        label={t.clinicsCount}
        value={x.clinics.active}
        sub={`${x.clinics.total} ${t.allPatients === '' ? '' : ''}`.trim()}
      />
      <Stat
        icon="shield"
        label={t.pendingReview}
        value={x.vetsPendingReview}
        tone={x.vetsPendingReview ? 'warn' : undefined}
      />
      <Stat icon="flag" label={t.openReports} value={x.reportsOpen} tone={x.reportsOpen ? 'danger' : undefined} />
      <Stat icon="file" label={t.visits7d} value={x.visits7d} />
      <Stat
        icon="receipt"
        label={t.invoicesThisMonth}
        value={x.invoicesIssuedThisMonth}
        sub={money(ils(x.revenueThisMonthAgorot), locale)}
      />
      <Stat icon="sparkle" label={t.triage7d} value={x.triageNotes7d} />
    </div>
  );
}
