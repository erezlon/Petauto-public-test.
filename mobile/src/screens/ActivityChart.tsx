import { useEffect, useRef, useState } from 'react';
import type { ClinicDashboard } from '../api';
import { useApp } from '../ctx';
import { intlLocale, type Locale } from '../i18n';
import { fmt } from '../i18nExtra';
import { money, SectionTitle } from '../ui';

type MonthActivity = NonNullable<ClinicDashboard['history']>[number];

// Geometry in CSS pixels: the SVG is sized to its container, so marks keep their thickness on every screen.
const PAD = { top: 18, bottom: 22, end: 10 };
/** A generous per-character width for the 11px labels, so gutters and clamps never cut text. */
const CHAR_W = 7.5;
const textWidth = (s: string) => s.replace(/[\u200e\u200f\u061c]/g, '').length * CHAR_W;
const PANEL_H = 80;
const PANEL_GAP = 24;
const BAR_MAX = 24;
const CAP_R = 4;
const MIN_BAR = 2;

const ils = (amountAgorot: number) => ({ amountAgorot, currency: 'ILS' as const });
const midOfMonth = (month: string) => new Date(`${month}-15T12:00:00Z`);

/** A round axis ceiling (2, 4, 6 or 10 × 10ⁿ) so the midline is a whole number too. */
function niceMax(max: number) {
  if (!(max > 0)) return 2;
  const p = 10 ** Math.floor(Math.log10(max));
  const f = max / p;
  return (f <= 2 ? 2 : f <= 4 ? 4 : f <= 6 ? 6 : 10) * p;
}

/** A column with a rounded cap and a square base. */
function column(x: number, base: number, w: number, h: number) {
  const r = Math.min(CAP_R, h / 2, w / 2);
  const top = base - h;
  return `M${x},${base}V${top + r}A${r},${r} 0 0 1 ${x + r},${top}H${x + w - r}A${r},${r} 0 0 1 ${x + w},${top + r}V${base}Z`;
}

/** The card's content width (inside its padding), kept current as the layout changes. */
function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const cs = getComputedStyle(el);
      setWidth(Math.max(0, el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)));
    };
    measure();
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    observer?.observe(el);
    return () => observer?.disconnect();
  }, []);
  return { ref, width };
}

interface Panel {
  tone: 'brand' | 'ok';
  values: number[];
  top: number;
  tick: (v: number) => string;
}

/**
 * Six months of visits and paid revenue as two small panels on one month axis
 * (each measure keeps its own scale; no dual axis). Tap or hover a month for
 * its numbers; the table underneath carries them for screen readers.
 */
export function ActivityChart({ history, locale }: { history: MonthActivity[]; locale: Locale }) {
  const { t } = useApp();
  const { ref, width } = useWidth();
  const [active, setActive] = useState<number | null>(null);
  const rtl = typeof document !== 'undefined' && document.dir === 'rtl';
  const loc = intlLocale(locale);
  const shortMonth = new Intl.DateTimeFormat(loc, { month: 'short' });
  const longMonth = new Intl.DateTimeFormat(loc, { month: 'long', year: 'numeric' });
  const count = new Intl.NumberFormat(loc, { notation: 'compact', maximumSignificantDigits: 3 });
  // Plain numbers for the sentences, in the locale's digits like the axis.
  const plain = new Intl.NumberFormat(loc);
  const cash = new Intl.NumberFormat(loc, {
    style: 'currency',
    currency: 'ILS',
    notation: 'compact',
    maximumSignificantDigits: 3,
  });

  const totals = history.reduce((a, m) => ({ visits: a.visits + m.visits, paid: a.paid + m.revenueAgorot }), {
    visits: 0,
    paid: 0,
  });
  const summary = fmt(t.activitySummary, {
    visits: plain.format(totals.visits),
    amount: money(ils(totals.paid), locale),
  });
  const describe = (m: MonthActivity) =>
    [
      longMonth.format(midOfMonth(m.month)),
      `${plain.format(m.visits)} ${t.legendVisits}`,
      `${money(ils(m.revenueAgorot), locale)} ${t.legendRevenue}`,
      `${plain.format(m.newPatients)} ${t.legendNewPatients}`,
    ].join(' · ');

  const panels: Panel[] = [
    { tone: 'brand', values: history.map((m) => m.visits), top: PAD.top, tick: (v) => count.format(v) },
    {
      tone: 'ok',
      values: history.map((m) => m.revenueAgorot),
      top: PAD.top + PANEL_H + PANEL_GAP,
      tick: (v) => cash.format(v / 100),
    },
  ];
  const scales = panels.map((p) => niceMax(Math.max(0, ...p.values)));
  // The tick gutter fits the longest tick label (compact currency in Arabic is the widest).
  const start = Math.max(48, 12 + Math.max(...panels.map((p, pi) => textWidth(p.tick(scales[pi] ?? 2)))));
  const height = PAD.top + PANEL_H * 2 + PANEL_GAP + PAD.bottom;
  const W = width;
  const band = (W - start - PAD.end) / Math.max(history.length, 1);
  const barW = Math.min(BAR_MAX, Math.floor(band * 0.6));
  // Mirrored for RTL, so months still run oldest → newest in reading order and ticks sit at the start side.
  const mx = (x: number) => (rtl ? W - x : x);
  const tickX = mx(start - 8);
  const clampX = (x: number, w: number) => Math.min(Math.max(x, 2 + w / 2), W - 2 - w / 2);
  const last = history.length - 1;
  const toggle = (i: number) => setActive(active === i ? null : i);

  return (
    <>
      <SectionTitle>{t.activityTitle}</SectionTitle>
      <div className="card activity" ref={ref}>
        <div className="activity-legend">
          <span className="activity-key">
            <i className="activity-swatch brand" />
            {t.legendVisits}
          </span>
          <span className="activity-key">
            <i className="activity-swatch ok" />
            {t.legendRevenue}
          </span>
        </div>
        {W > 0 && (
          <svg
            width={W}
            height={height}
            viewBox={`0 0 ${W} ${height}`}
            style={{ direction: 'ltr' }}
            role="img"
            aria-label={summary}
          >
            {panels.map((p, pi) => {
              const max = scales[pi] ?? 2;
              const base = p.top + PANEL_H;
              const y = (v: number) => base - (v / max) * PANEL_H;
              return (
                <g key={p.tone}>
                  {[max, max / 2].map((v) => (
                    <g key={v}>
                      <line className="activity-grid" x1={mx(start)} x2={mx(W - PAD.end)} y1={y(v)} y2={y(v)} />
                      <text className="activity-tick" x={tickX} y={y(v) + 4} textAnchor={rtl ? 'start' : 'end'}>
                        {p.tick(v)}
                      </text>
                    </g>
                  ))}
                  <line className="activity-grid" x1={mx(start)} x2={mx(W - PAD.end)} y1={base} y2={base} />
                </g>
              );
            })}
            {history.map((m, i) => {
              const cx = mx(start + band * (i + 0.5));
              return (
                <g
                  key={m.month}
                  className={`activity-slot${active === i ? ' active' : ''}`}
                  tabIndex={0}
                  onClick={() => toggle(i)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      toggle(i);
                    }
                  }}
                >
                  <title>{describe(m)}</title>
                  <rect
                    className="activity-hit"
                    x={cx - band / 2}
                    y={PAD.top - 14}
                    width={band}
                    height={height - PAD.top + 12}
                    rx={8}
                  />
                  {panels.map((p, pi) => {
                    const v = p.values[i] ?? 0;
                    const base = p.top + PANEL_H;
                    const h = v > 0 ? Math.max(MIN_BAR, (v / (scales[pi] ?? 2)) * PANEL_H) : 0;
                    return (
                      <g key={p.tone}>
                        {h > 0 && (
                          <path className={`activity-bar ${p.tone}`} d={column(cx - barW / 2, base, barW, h)} />
                        )}
                        {i === last && v > 0 && (
                          <text
                            className="activity-value"
                            x={clampX(cx, textWidth(p.tick(v)))}
                            y={base - h - 5}
                            textAnchor="middle"
                          >
                            {p.tick(v)}
                          </text>
                        )}
                      </g>
                    );
                  })}
                  <text className="activity-label" x={cx} y={height - 6} textAnchor="middle">
                    {shortMonth.format(midOfMonth(m.month))}
                  </text>
                </g>
              );
            })}
          </svg>
        )}
        <p className="activity-summary" aria-live="polite">
          {active !== null && history[active] ? describe(history[active]) : summary}
        </p>
        <table className="sr-only">
          <caption>{t.activityTitle}</caption>
          <thead>
            <tr>
              <th scope="col"></th>
              <th scope="col">{t.legendVisits}</th>
              <th scope="col">{t.legendNewPatients}</th>
              <th scope="col">{t.legendRevenue}</th>
            </tr>
          </thead>
          <tbody>
            {history.map((m) => (
              <tr key={m.month}>
                <th scope="row">{longMonth.format(midOfMonth(m.month))}</th>
                <td>{plain.format(m.visits)}</td>
                <td>{plain.format(m.newPatients)}</td>
                <td>{money(ils(m.revenueAgorot), locale)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
