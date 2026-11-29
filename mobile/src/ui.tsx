import { Capacitor } from '@capacitor/core';
import { Component, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { api, ApiError, fetchDocument, saveFile, type Money, type Patient, type Species } from './api';
import { useApp, useI18n } from './ctx';
import { Icon, type IconName } from './icons';
import { intlLocale, type Locale, type Strings } from './i18n';
import { PetArt } from './petArt';

export function errorText(err: unknown, t: Strings): string {
  if (err instanceof ApiError) {
    if (err.status === 0) return t.serverUnreachable;
    const fields = err.fieldErrors.map((f) => f.message).join(' · ');
    return fields ? `${err.message}: ${fields}` : err.message;
  }
  return String(err);
}

export function ErrorBox({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const { t } = useI18n();
  if (!error) return null;
  return (
    <div className="error" role="alert">
      <p>{errorText(error, t)}</p>
      {onRetry && (
        <button className="link" onClick={onRetry}>
          {t.retry}
        </button>
      )}
    </div>
  );
}

/** Loading hint that mentions the free server's cold start once a request is slow. */
export function Loading() {
  const { t } = useI18n();
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setSlow(true), 4000);
    return () => clearTimeout(id);
  }, []);
  return (
    <div className="loading">
      <div className="spinner" />
      {slow && <p className="muted small">{t.wakingUp}</p>}
    </div>
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
      {hint && <span className="muted small">{hint}</span>}
    </label>
  );
}

/** Loads data with loading/error states; `reload` re-runs the loader. */
export function useLoad<T>(loader: () => Promise<T>, deps: unknown[] = []) {
  const [data, setData] = useState<T | undefined>();
  const [error, setError] = useState<unknown>();
  const [loading, setLoading] = useState(true);
  const [n, setN] = useState(0);
  useEffect(() => {
    let live = true;
    setLoading(true);
    setError(undefined);
    loader()
      .then((d) => live && setData(d))
      .catch((e) => live && setError(e))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [...deps, n]);
  return { data, error, loading, reload: () => setN((x) => x + 1), setData };
}

/** Runs an action with busy/error state, for buttons and forms. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  async function run<T>(fn: () => Promise<T>): Promise<T | undefined> {
    setBusy(true);
    setError(undefined);
    try {
      return await fn();
    } catch (e) {
      setError(e);
      return undefined;
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, run, setError };
}

/** A day-only date ('2026-11-25') is a calendar day, not UTC midnight: parsed as local time so it never shows a day off. */
export const parseDate = (iso: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(iso)
    ? new Date(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)))
    : new Date(iso);

/** A date as 'YYYY-MM-DD' in local time (today by default), for date inputs and day comparisons. */
export const dayString = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export const formatDate = (iso: string, locale: Locale) =>
  parseDate(iso).toLocaleDateString(intlLocale(locale), { year: 'numeric', month: 'short', day: 'numeric' });

export const formatDateTime = (iso: string, locale: Locale) =>
  new Date(iso).toLocaleString(intlLocale(locale), {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

/** "3 hours ago", in the user's language. */
export function relTime(iso: string, locale: Locale): string {
  const sec = (new Date(iso).getTime() - Date.now()) / 1000;
  const rtf = new Intl.RelativeTimeFormat(intlLocale(locale), { numeric: 'auto' });
  const units: [Intl.RelativeTimeFormatUnit, number][] = [
    ['year', 31_536_000],
    ['month', 2_592_000],
    ['week', 604_800],
    ['day', 86_400],
    ['hour', 3_600],
    ['minute', 60],
  ];
  for (const [unit, s] of units) if (Math.abs(sec) >= s) return rtf.format(Math.round(sec / s), unit);
  return rtf.format(0, 'minute');
}

// The user's own currency and its rate from ILS, when it differs (see App).
let display: { currency: string; rate: number } | null = null;
export const setDisplayCurrency = (d: { currency: string; rate: number } | null) => {
  display = d && d.currency !== 'ILS' ? d : null;
};

/** "₪49.90", plus "(≈ €14)" in the user's currency when it isn't shekels. Charges stay in ILS. */
export const money = (m: Money, locale: Locale) => {
  const base = new Intl.NumberFormat(intlLocale(locale), {
    style: 'currency',
    currency: m.currency,
    maximumFractionDigits: m.amountAgorot % 100 ? 2 : 0,
  }).format(m.amountAgorot / 100);
  if (!display || m.currency !== 'ILS') return base;
  const approx = new Intl.NumberFormat(intlLocale(locale), {
    style: 'currency',
    currency: display.currency,
    maximumFractionDigits: 0,
  }).format((m.amountAgorot / 100) * display.rate);
  return `${base} (≈ ${approx})`;
};

/** The pet's photo, or its species emoji when there is none (or the link expired). */
export function PetAvatar({
  species,
  photoUrl,
  size = 'md',
}: {
  species: Species;
  photoUrl?: string | null;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
}) {
  const [broken, setBroken] = useState(false);
  useEffect(() => {
    setBroken(false);
  }, [photoUrl]);
  return (
    <span className={`pet-avatar ${size}`}>
      {photoUrl && !broken ? (
        <img src={photoUrl} alt="" onError={() => setBroken(true)} />
      ) : (
        <PetArt species={species} />
      )}
    </span>
  );
}

const MAX_PHOTO_SIDE = 800;

/** Shrinks a picked image to a JPEG of at most `maxSide` px per side (800 px is about 100–200 KB). */
/** Decodes a picked image: createImageBitmap (honours EXIF orientation) with an <img> fallback for WebViews that lack it or refuse the format. */
async function decodeImage(
  file: Blob,
): Promise<{ source: CanvasImageSource; width: number; height: number; done: () => void }> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' } as ImageBitmapOptions);
      return { source: bitmap, width: bitmap.width, height: bitmap.height, done: () => bitmap.close() };
    } catch {
      /* fall through to the <img> decoder */
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('unreadable image'));
      el.src = url;
    });
    return { source: img, width: img.naturalWidth, height: img.naturalHeight, done: () => URL.revokeObjectURL(url) };
  } catch (e) {
    URL.revokeObjectURL(url);
    throw e;
  }
}

export async function resizeImage(file: Blob, maxSide = MAX_PHOTO_SIDE): Promise<Blob> {
  const { source, width, height, done } = await decodeImage(file);
  if (!width || !height) {
    done();
    throw new Error('unreadable image');
  }
  const scale = Math.min(1, maxSide / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  canvas.getContext('2d')!.drawImage(source, 0, 0, canvas.width, canvas.height);
  done();
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('unreadable image'))), 'image/jpeg', 0.85),
  );
}

/** Opens the gallery / camera (Android offers both) and returns a resized JPEG. */
export function PhotoButton({
  onPicked,
  onError,
  children,
  className = 'photo-btn',
  maxSide,
  multiple = false,
}: {
  onPicked: (photo: Blob) => void;
  /** An image that could not be read; without it the error is shown in a dialog. */
  onError?: (error: unknown) => void;
  children: ReactNode;
  className?: string;
  maxSide?: number;
  multiple?: boolean;
}) {
  return (
    <label className={className}>
      {children}
      <input
        type="file"
        accept="image/*"
        multiple={multiple}
        hidden
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = '';
          for (const file of files)
            void resizeImage(file, maxSide).then(onPicked, (err) => (onError ? onError(err) : alert(String(err))));
        }}
      />
    </label>
  );
}

/** The base64 payload of a blob (no data: prefix). */
export const blobToBase64 = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] ?? '');
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });

/** True on a desktop-width screen (the clinic app's side-rail layout). */
export function useWide() {
  const [wide, setWide] = useState(() => window.matchMedia('(min-width: 900px)').matches);
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 900px)');
    const on = () => setWide(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return wide;
}

export function Initials({ name }: { name: string }) {
  const letters = name
    .split(/\s+/)
    .map((w) => w[0])
    .join('')
    .slice(0, 2);
  return <span className="initials">{letters}</span>;
}

/** A person: their photo when they have one, else their initials. */
export function PersonAvatar({ name, photoUrl, size }: { name: string; photoUrl?: string | null; size?: 'lg' }) {
  if (photoUrl)
    return (
      <span className={size ? `initials photo ${size}` : 'initials photo'}>
        <img src={photoUrl} alt="" />
      </span>
    );
  return <Initials name={name} />;
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { value: T; label: string; badge?: number }[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="segmented" role="tablist">
      {options.map((o) => (
        <button
          key={o.value}
          role="tab"
          aria-selected={o.value === value}
          className={o.value === value ? 'seg active' : 'seg'}
          onClick={() => onChange(o.value)}
        >
          {o.label}
          {!!o.badge && <span className="badge-dot">{o.badge}</span>}
        </button>
      ))}
    </div>
  );
}

export function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="section-title">
      <h3>{children}</h3>
      {action}
    </div>
  );
}

/** An inline notice: information, a warning, a danger or an AI note, with an optional action. */
export function Notice({
  tone = 'info',
  icon,
  title,
  children,
  action,
}: {
  tone?: 'info' | 'warn' | 'danger' | 'neutral' | 'ai';
  icon?: IconName;
  title?: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className={`notice ${tone}`} role={tone === 'danger' ? 'alert' : 'note'}>
      {icon && <Icon name={icon} size={18} />}
      <span className="notice-body">
        {title && <strong>{title}</strong>}
        <span>{children}</span>
        {action}
      </span>
    </div>
  );
}

export function Empty({ icon, text, action }: { icon: IconName; text: string; action?: ReactNode }) {
  return (
    <div className="empty">
      <Icon name={icon} size={36} />
      <p>{text}</p>
      {action}
    </div>
  );
}

/** A tappable row for menus and lists. */
export function Row({
  icon,
  lead,
  title,
  subtitle,
  onClick,
  end,
  tone,
}: {
  icon?: IconName;
  lead?: ReactNode;
  title: ReactNode;
  subtitle?: ReactNode;
  onClick?: () => void;
  end?: ReactNode;
  tone?: 'danger';
}) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag className={`row${tone ? ` ${tone}` : ''}`} onClick={onClick}>
      {lead}
      {icon && (
        <span className="row-icon">
          <Icon name={icon} />
        </span>
      )}
      <span className="row-text">
        <span className="row-title">{title}</span>
        {subtitle && <span className="row-sub">{subtitle}</span>}
      </span>
      {end}
      {onClick && !end && <Icon name="chevron" size={18} className="chev" />}
    </Tag>
  );
}

// Open sheets, dialogs and sub-screens, the topmost last: Escape and the Android back button
// close the top one (App's back handler calls closeTopSheet before popping a page).
const openSheets: { close: () => void }[] = [];

/** Closes the topmost open sheet or dialog; false when none is open. */
export function closeTopSheet(): boolean {
  const top = openSheets.at(-1);
  if (!top) return false;
  top.close();
  return true;
}

const FOCUSABLE =
  'input:not([type="hidden"]), button:not([disabled]), select, textarea, a[href], [tabindex]:not([tabindex="-1"])';

/**
 * Registers a sheet, dialog or sub-screen while it is open (`active`): the Android back button and,
 * unless `escape` is false, the Escape key close the topmost one. With `focus` the keyboard focus
 * moves to the first control inside that element (so do not use autoFocus there) and goes back to
 * the element that opened it when it closes.
 */
export function useDismiss(
  onClose: () => void,
  {
    active = true,
    escape = true,
    focus,
  }: { active?: boolean; escape?: boolean; focus?: RefObject<HTMLElement | null> } = {},
) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    if (!active) return;
    const entry = { close: () => closeRef.current() };
    openSheets.push(entry);
    const opener = focus ? document.activeElement : null;
    const box = focus?.current;
    if (box) (box.querySelector<HTMLElement>(FOCUSABLE) ?? box).focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && openSheets.at(-1) === entry) entry.close();
    };
    if (escape) window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      const i = openSheets.indexOf(entry);
      if (i >= 0) openSheets.splice(i, 1);
      if (opener instanceof HTMLElement && opener !== document.body && opener.isConnected) opener.focus();
    };
  }, [active, escape]);
}

/** Simple bottom sheet with a list of choices. */
export function Sheet({
  title,
  options,
  onPick,
  onClose,
}: {
  title: string;
  options: { value: string; label: string; tone?: 'danger' }[];
  onPick: (value: string) => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const box = useRef<HTMLDivElement>(null);
  useDismiss(onClose, { focus: box });
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        ref={box}
        onClick={(e) => e.stopPropagation()}
      >
        <h3>{title}</h3>
        {options.map((o) => (
          <button key={o.value} className={`sheet-option${o.tone ? ` ${o.tone}` : ''}`} onClick={() => onPick(o.value)}>
            {o.label}
          </button>
        ))}
        <button className="sheet-option muted" onClick={onClose}>
          {t.cancel}
        </button>
      </div>
    </div>
  );
}

/** Pet age as "4 yrs" / "7 mo", marked approximate when the DOB is an estimate. */
export function ageText(pet: { dateOfBirth: string | null; dobIsEstimate: boolean }, t: Strings): string | null {
  if (!pet.dateOfBirth) return null;
  const dob = parseDate(pet.dateOfBirth);
  const now = new Date();
  const months = (now.getFullYear() - dob.getFullYear()) * 12 + now.getMonth() - dob.getMonth();
  const text = months >= 12 ? `${Math.floor(months / 12)} ${t.years}` : `${Math.max(months, 0)} ${t.months}`;
  return pet.dobIsEstimate ? `${t.estimate} ${text}` : text;
}

/** Short, readable member number derived from the pet id. */
export const memberNo = (petId: string) =>
  petId
    .replace(/-/g, '')
    .slice(-8)
    .toUpperCase()
    .replace(/(.{4})/, '$1 ');

/** The 8-character member number from the owner's card ("AB12 CD34", or "PETAUTO:AB12CD34" from its QR code), or null. */
export const memberQuery = (s: string) => {
  const m = s
    .replace(/^\s*PETAUTO:/i, '')
    .replace(/\s/g, '')
    .toUpperCase();
  return /^[0-9A-F]{8}$/.test(m) ? m : null;
};

/**
 * What the desk typed, matched against a patient: pet name, owner name, the digits of a phone or
 * microchip number, or a member number. Shared by the Patients tab and desk booking.
 */
export const patientMatcher = (q: string) => {
  const digits = (s: string) => s.replace(/\D/g, '');
  const needle = q.trim().toLocaleLowerCase();
  const num = digits(q);
  const member = memberQuery(q);
  return (p: Patient) =>
    !needle ||
    p.name.toLocaleLowerCase().includes(needle) ||
    (member !== null && memberNo(p.petId).replace(/\s/g, '') === member) ||
    (num.length >= 3 && (p.microchipNumber?.includes(num) || digits(p.owner?.phone ?? '').includes(num))) ||
    `${p.owner?.firstName ?? ''} ${p.owner?.lastName ?? ''}`.toLocaleLowerCase().includes(needle);
};

/** Keeps one broken screen from blanking the whole app. */
export class ErrorBoundary extends Component<{ children: ReactNode; resetKey: unknown }, { error: unknown }> {
  state = { error: undefined as unknown };
  static getDerivedStateFromError(error: unknown) {
    return { error };
  }
  componentDidUpdate(prev: { resetKey: unknown }) {
    if (prev.resetKey !== this.props.resetKey && this.state.error) this.setState({ error: undefined });
  }
  render() {
    if (this.state.error)
      return (
        <div className="pad">
          <div className="error" dir="ltr">
            <strong>{String(this.state.error)}</strong>
            <pre className="tiny">
              {(this.state.error instanceof Error ? (this.state.error.stack ?? '') : '')
                .split('\n')
                .slice(1, 5)
                .join('\n')}
            </pre>
          </div>
        </div>
      );
    return this.props.children;
  }
}

/** A temporary local URL for previewing a picked file. */
export function useObjectUrl(blob: Blob | null) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!blob) return setUrl(null);
    const u = URL.createObjectURL(blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [blob]);
  return url;
}

/** The clinic desktop app: Electron around the hosted web app (desktop/main.js; its preload exposes `petautoDesktop`). */
export const isDesktopApp = () => 'petautoDesktop' in window || navigator.userAgent.includes('Electron');

/**
 * Opens a printable server page (a certificate, an invoice): a new tab on the web; on the
 * phone and in the desktop app an in-app page, since the WebView (and the desktop app's
 * single window) would load the document over the app with no way back.
 */
export function useOpenDocument() {
  const { push } = useApp();
  return async (path: string, title: string, fileName: string) => {
    if (!Capacitor.isNativePlatform() && !isDesktopApp()) return api.openHtml(path);
    const html = await fetchDocument(path);
    push({ title, render: () => <HtmlPage html={html} fileName={fileName} /> });
  };
}

/**
 * The document in a frame, with a share button (a browser, print, a file) through the system
 * sheet on the phone, and a print button where the platform can print (the desktop app).
 */
function HtmlPage({ html, fileName }: { html: string; fileName: string }) {
  const { t } = useI18n();
  const share = useAction();
  const frame = useRef<HTMLIFrameElement>(null);
  return (
    <div className="html-page">
      <div className="doc-actions">
        {!Capacitor.isNativePlatform() && (
          <button className="btn ghost" onClick={() => frame.current?.contentWindow?.print()}>
            <Icon name="printer" size={18} /> {t.print}
          </button>
        )}
        <button
          className="btn ghost"
          disabled={share.busy}
          onClick={() => void share.run(() => saveFile(new Blob([html], { type: 'text/html' }), fileName))}
        >
          <Icon name="share" size={18} /> {t.shareDocument}
        </button>
      </div>
      <ErrorBox error={share.error} />
      <iframe
        className="html-frame"
        title={fileName}
        srcDoc={html}
        ref={frame}
        sandbox="allow-same-origin allow-modals"
        onLoad={(e) => {
          // Same origin (srcdoc): size the frame to the document so the page scrolls as one.
          const doc = e.currentTarget.contentDocument;
          if (doc) e.currentTarget.style.height = `${doc.documentElement.scrollHeight + 8}px`;
        }}
      />
    </div>
  );
}
