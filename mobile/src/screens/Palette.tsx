// Command palette for the clinic app on wide screens: Ctrl/Cmd+K (or the rail's
// search button) opens one box that finds a patient of the current clinic by
// name, owner, phone, microchip or member number, and jumps to the main screens.
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { api, type MyClinic, type Patient } from '../api';
import { useApp } from '../ctx';
import { pick } from '../i18n';
import { Icon, type IconName } from '../icons';
import { Loading, memberNo, PetAvatar, useWide } from '../ui';
import { InvoiceDetail, InvoiceForm } from './Billing';
import { PatientFile } from './Clinic';
import { startClinic, TasksPage } from './Dashboard';
import { Notifications } from './More';

const OPEN_EVENT = 'petauto:palette';
const MAX_PATIENTS = 8;

/** Opens the palette from anywhere in the clinic app (the rail's search button). */
export const openPalette = () => window.dispatchEvent(new Event(OPEN_EVENT));

const digits = (s: string) => s.replace(/\D/g, '');
/** True while the focus is in a text field, where "/" must type a slash. */
const isTyping = () => {
  const el = document.activeElement as HTMLElement | null;
  return (
    !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)
  );
};

/** Name, owner, phone, microchip or member number ("AB12 CD34", also from its QR code). */
function matchPatient(p: Patient, q: string): boolean {
  const needle = q.trim().toLocaleLowerCase();
  if (!needle) return true;
  const num = digits(q);
  const hex = q
    .replace(/^\s*PETAUTO:/i, '')
    .replace(/\s/g, '')
    .toUpperCase();
  return (
    p.name.toLocaleLowerCase().includes(needle) ||
    `${p.owner?.firstName ?? ''} ${p.owner?.lastName ?? ''}`.toLocaleLowerCase().includes(needle) ||
    (num.length >= 3 && (p.microchipNumber?.includes(num) || digits(p.owner?.phone ?? '').includes(num))) ||
    (hex.length >= 3 && /^[0-9A-F]+$/.test(hex) && memberNo(p.petId).replace(/\s/g, '').includes(hex))
  );
}

interface Action {
  id: string;
  icon: IconName;
  label: string;
  run: () => void;
}

export function CommandPalette({ clinics }: { clinics: MyClinic[] }) {
  const { t, locale, tab, setTab, push } = useApp();
  const wide = useWide();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [index, setIndex] = useState(0);
  // The clinic's patients, loaded once per opening and kept while the palette is open.
  const [patients, setPatients] = useState<Patient[] | null>(null);
  const [loading, setLoading] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  // Where the keyboard focus was before the palette opened; it goes back there on close.
  const openerRef = useRef<HTMLElement | null>(null);
  const clinicId = startClinic(clinics);
  const isClinicAdmin = clinics.some((c) => c.roles.includes('CLINIC_ADMIN'));

  // Global keys on a desktop: Ctrl/Cmd+K toggles the palette; "/" outside a text field focuses the
  // patient search when the Patients tab is showing, otherwise opens the palette.
  useEffect(() => {
    if (!wide) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen((o) => !o);
      } else if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey && !isTyping()) {
        e.preventDefault();
        const search =
          tab === 'clinic' ? document.querySelector<HTMLInputElement>('.split-side input.search-input') : null;
        if (search) {
          search.focus();
          search.select();
        } else setOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [wide, tab]);
  useEffect(() => {
    const onOpen = () => setOpen(true);
    window.addEventListener(OPEN_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_EVENT, onOpen);
  }, []);

  useEffect(() => {
    if (!open) {
      setPatients(null);
      setQ('');
      setIndex(0);
      openerRef.current?.focus?.();
      openerRef.current = null;
      return;
    }
    openerRef.current = document.activeElement as HTMLElement | null;
    let live = true;
    setLoading(true);
    api
      .patients(clinicId)
      .then(
        (list) => live && setPatients(list),
        () => live && setPatients([]),
      )
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [open, clinicId]);

  useEffect(() => {
    listRef.current?.querySelector('.active')?.scrollIntoView({ block: 'nearest' });
  }, [index]);

  const close = () => setOpen(false);
  const go = (fn: () => void) => {
    close();
    fn();
  };
  const openPatient = (p: Patient) =>
    go(() =>
      push({
        title: p.name,
        render: () => <PatientFile clinicId={clinicId} patient={p} onChanged={() => {}} />,
      }),
    );

  const found = (patients ?? []).filter((p) => matchPatient(p, q)).slice(0, MAX_PATIENTS);
  const actions: Action[] = [
    { id: 'dashboard', icon: 'grid', label: t.tabDashboard, run: () => setTab('dashboard') },
    { id: 'patients', icon: 'paw', label: t.tabPatients, run: () => setTab('clinic') },
    { id: 'billing', icon: 'receipt', label: t.tabBilling, run: () => setTab('billing') },
    {
      id: 'invoice',
      icon: 'plus',
      label: t.newInvoice,
      run: () =>
        push({
          title: t.newInvoice,
          render: () => (
            <InvoiceForm
              clinicId={clinicId}
              onSaved={(inv) =>
                push({
                  title: inv.numberLabel ?? t.invoice,
                  render: () => <InvoiceDetail clinicId={clinicId} id={inv.id} onChanged={() => {}} />,
                })
              }
            />
          ),
        }),
    },
    {
      id: 'tasks',
      icon: 'clipboard',
      label: t.tasks,
      run: () => push({ title: t.tasks, render: () => <TasksPage clinicId={clinicId} /> }),
    },
    ...(isClinicAdmin ? [{ id: 'team', icon: 'users' as const, label: t.tabStaff, run: () => setTab('team') }] : []),
    {
      id: 'notifications',
      icon: 'bell',
      label: t.notifications,
      run: () => push({ title: t.notifications, render: () => <Notifications /> }),
    },
  ];
  const needle = q.trim().toLocaleLowerCase();
  const shownActions = needle ? actions.filter((a) => a.label.toLocaleLowerCase().includes(needle)) : actions;
  const total = found.length + shownActions.length;
  const activate = (i: number) => {
    const p = found[i];
    if (p) return openPatient(p);
    const a = shownActions[i - found.length];
    if (a) go(a.run);
  };
  // Keys work wherever the focus is inside the dialog; Tab stays inside it.
  const onDialogKey = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') close();
    else if (e.key === 'ArrowDown' && total) setIndex((i) => (i + 1) % total);
    else if (e.key === 'ArrowUp' && total) setIndex((i) => (i - 1 + total) % total);
    else if (e.key === 'Enter' && e.target instanceof HTMLInputElement) activate(index);
    else if (e.key === 'Tab') {
      const focusable = boxRef.current?.querySelectorAll<HTMLElement>('input, button:not([disabled])') ?? [];
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!first || !last) return;
      if (e.shiftKey && document.activeElement === first) last.focus();
      else if (!e.shiftKey && document.activeElement === last) first.focus();
      else return;
    } else return;
    e.preventDefault();
  };

  if (!open) return null;
  return (
    <div className="palette-backdrop" onClick={close}>
      <div
        className="palette"
        role="dialog"
        aria-modal="true"
        aria-label={t.paletteTitle}
        ref={boxRef}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={onDialogKey}
      >
        <div className="palette-input">
          <Icon name="search" size={18} />
          <input
            autoFocus
            dir="auto"
            placeholder={t.palettePlaceholder}
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setIndex(0);
            }}
          />
          <kbd>Esc</kbd>
        </div>
        <div className="palette-list" ref={listRef} role="listbox">
          {loading && !patients && <Loading />}
          {found.length > 0 && <p className="palette-group">{t.palettePatients}</p>}
          {found.map((p, i) => (
            <button
              key={p.petId}
              role="option"
              aria-selected={i === index}
              className={i === index ? 'palette-row active' : 'palette-row'}
              onMouseEnter={() => setIndex(i)}
              onClick={() => openPatient(p)}
            >
              <PetAvatar species={p.species} size="xs" />
              <span className="row-text">
                <strong dir="auto">{p.name}</strong>
                <span className="muted small" dir="auto">
                  {t[p.species]}
                  {p.breed ? ` · ${p.breed}` : ''}
                  {p.owner ? ` · ${p.owner.firstName} ${p.owner.lastName}` : ''}
                  {p.owner?.phone ? ` · ${p.owner.phone}` : ''}
                  {p.organization ? ` · ${pick(p.organization.name, locale)}` : ''}
                </span>
              </span>
              <span className="palette-member" dir="ltr">
                {memberNo(p.petId)}
              </span>
            </button>
          ))}
          {shownActions.length > 0 && <p className="palette-group">{t.paletteActions}</p>}
          {shownActions.map((a, j) => {
            const i = found.length + j;
            return (
              <button
                key={a.id}
                role="option"
                aria-selected={i === index}
                className={i === index ? 'palette-row active' : 'palette-row'}
                onMouseEnter={() => setIndex(i)}
                onClick={() => go(a.run)}
              >
                <span className="row-icon">
                  <Icon name={a.icon} size={18} />
                </span>
                <span className="row-text">
                  <strong>{a.label}</strong>
                </span>
              </button>
            );
          })}
          {!loading && total === 0 && <p className="muted small center pad-y">{t.paletteNoResults}</p>}
        </div>
        <footer className="palette-foot">
          <span>
            <kbd>↑</kbd> <kbd>↓</kbd> {t.paletteNavigate}
          </span>
          <span>
            <kbd>Enter</kbd> {t.paletteOpen}
          </span>
          <span>
            <kbd>Esc</kbd> {t.paletteClose}
          </span>
        </footer>
      </div>
    </div>
  );
}
