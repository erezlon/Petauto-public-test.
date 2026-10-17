// Flat, friendly species illustrations for pets without a photo. Drawn in a
// 64×64 box on a pastel disc; each species has its own colour.
import type { ReactNode } from 'react';
import type { Species } from './api';

const INK = '#2b2b33';
const BLUSH = '#ff9fae';

const eyes = (y: number, dx = 9, r = 3.4) => (
  <>
    <circle cx={32 - dx} cy={y} r={r} fill={INK} />
    <circle cx={32 + dx} cy={y} r={r} fill={INK} />
    <circle cx={32 - dx + 1.1} cy={y - 1.2} r={r * 0.35} fill="#fff" />
    <circle cx={32 + dx + 1.1} cy={y - 1.2} r={r * 0.35} fill="#fff" />
  </>
);
const cheeks = (y: number, dx = 15) => (
  <>
    <ellipse cx={32 - dx} cy={y} rx={3.6} ry={2.2} fill={BLUSH} opacity={0.55} />
    <ellipse cx={32 + dx} cy={y} rx={3.6} ry={2.2} fill={BLUSH} opacity={0.55} />
  </>
);

const ART: Record<Species, { bg: string; draw: ReactNode }> = {
  DOG: {
    bg: '#ffe7c7',
    draw: (
      <>
        {/* floppy ears */}
        <path d="M14 22c-6 2-8 14-4 21 2 3 6 2 7-1l3-14z" fill="#a8693b" />
        <path d="M50 22c6 2 8 14 4 21-2 3-6 2-7-1l-3-14z" fill="#a8693b" />
        {/* head */}
        <ellipse cx="32" cy="33" rx="18" ry="17" fill="#e3a868" />
        <path d="M32 16c-3 0-5 3-5 7 0 3 2 5 5 5s5-2 5-5c0-4-2-7-5-7z" fill="#f5d2a5" opacity="0.8" />
        {/* muzzle */}
        <ellipse cx="32" cy="41" rx="10" ry="7.5" fill="#fbe6cc" />
        {eyes(31, 8)}
        <ellipse cx="32" cy="37.5" rx="3.6" ry="2.6" fill={INK} />
        <path
          d="M32 40v2.5M28.5 43c1.8 1.6 5.2 1.6 7 0"
          stroke={INK}
          strokeWidth="1.4"
          fill="none"
          strokeLinecap="round"
        />
        <path d="M30.5 44.5h3v2.2a1.5 1.5 0 0 1-3 0z" fill="#f2788a" />
        {cheeks(40, 13)}
      </>
    ),
  },
  CAT: {
    bg: '#e4ecff',
    draw: (
      <>
        {/* ears */}
        <path d="M15 27 17 10l12 9z" fill="#8a93a6" />
        <path d="M49 27 47 10l-12 9z" fill="#8a93a6" />
        <path d="M18 23.5 19 14.5l6.5 5z" fill="#f7b4c1" />
        <path d="M46 23.5 45 14.5l-6.5 5z" fill="#f7b4c1" />
        {/* head */}
        <ellipse cx="32" cy="34" rx="18.5" ry="16" fill="#a9b2c4" />
        <path
          d="M27 19c1.5 3 1.5 6 0 8M32 18v8M37 19c-1.5 3-1.5 6 0 8"
          stroke="#8a93a6"
          strokeWidth="2"
          strokeLinecap="round"
        />
        <ellipse cx="32" cy="41" rx="8" ry="5.5" fill="#e8ecf3" />
        {/* almond eyes */}
        <ellipse cx="24" cy="33" rx="3.2" ry="3.8" fill="#6bbf59" />
        <ellipse cx="40" cy="33" rx="3.2" ry="3.8" fill="#6bbf59" />
        <ellipse cx="24" cy="33" rx="1.1" ry="3.2" fill={INK} />
        <ellipse cx="40" cy="33" rx="1.1" ry="3.2" fill={INK} />
        <circle cx="25" cy="31.6" r="0.9" fill="#fff" />
        <circle cx="41" cy="31.6" r="0.9" fill="#fff" />
        <path d="M30 38.5h4l-2 2.3z" fill="#f2788a" />
        <path
          d="M32 40.8c-.4 2-3.4 2.6-4.6 1M32 40.8c.4 2 3.4 2.6 4.6 1"
          stroke={INK}
          strokeWidth="1.3"
          fill="none"
          strokeLinecap="round"
        />
        <path
          d="M12 38h9M12.5 42.5l8.5-2M52 38h-9M51.5 42.5l-8.5-2"
          stroke="#6f7788"
          strokeWidth="1.1"
          strokeLinecap="round"
        />
        {cheeks(39.5, 14)}
      </>
    ),
  },
  RABBIT: {
    bg: '#ffe4ef',
    draw: (
      <>
        {/* long ears */}
        <path d="M22 26c-4-6-5-19-1-21s7 10 7 20z" fill="#f4f1f4" stroke="#e0d7df" strokeWidth="1" />
        <path d="M42 26c4-6 5-19 1-21s-7 10-7 20z" fill="#f4f1f4" stroke="#e0d7df" strokeWidth="1" />
        <path d="M23 23c-2.5-5-3-13-1-14s4 7 4 13z" fill="#f9bfd0" />
        <path d="M41 23c2.5-5 3-13 1-14s-4 7-4 13z" fill="#f9bfd0" />
        {/* head */}
        <ellipse cx="32" cy="38" rx="16" ry="14" fill="#f8f5f8" stroke="#e6dde5" strokeWidth="1" />
        {eyes(36, 7.5, 3)}
        <path d="M30 41.5h4l-2 2z" fill="#f2788a" />
        <path
          d="M32 43.5c-.3 1.8-3 2.4-4 1M32 43.5c.3 1.8 3 2.4 4 1"
          stroke={INK}
          strokeWidth="1.2"
          fill="none"
          strokeLinecap="round"
        />
        <rect x="30.2" y="45" width="3.6" height="3.4" rx="0.8" fill="#fff" stroke="#d9cfd8" strokeWidth="0.8" />
        <path d="M32 45v3.4" stroke="#d9cfd8" strokeWidth="0.8" />
        {cheeks(42, 11)}
      </>
    ),
  },
  BIRD: {
    bg: '#dff4ff',
    draw: (
      <>
        {/* crest and body */}
        <path d="M29 12c1-4 6-5 7-1-2 0-3 1-3 3z" fill="#3fb7a5" />
        <ellipse cx="32" cy="36" rx="17" ry="17" fill="#52c7b4" />
        <ellipse cx="32" cy="41" rx="11" ry="10" fill="#fdf1b8" />
        {/* wings */}
        <path d="M15.5 36c-3 6 0 13 6 14-1-5-1-10 1-14z" fill="#3aa897" />
        <path d="M48.5 36c3 6 0 13-6 14 1-5 1-10-1-14z" fill="#3aa897" />
        {eyes(31, 7.5, 3)}
        <path d="M28 35.5h8l-4 5.5z" fill="#ffad33" />
        <path d="M28.5 36.5h7" stroke="#e8902a" strokeWidth="1" />
        {cheeks(36, 13)}
      </>
    ),
  },
  REPTILE: {
    bg: '#e3f6d8',
    draw: (
      <>
        {/* turtle shell peeking */}
        <path d="M10 52c0-9 10-15 22-15s22 6 22 15z" fill="#7a9e48" />
        <path
          d="M18 52c1-5 6-9 14-9s13 4 14 9M32 43v9M24 45l-2 7M40 45l2 7"
          stroke="#5c7d33"
          strokeWidth="1.5"
          fill="none"
        />
        {/* head */}
        <ellipse cx="32" cy="29" rx="14" ry="12.5" fill="#9fcf6a" />
        <circle cx="25.5" cy="27" r="4.6" fill="#fff" />
        <circle cx="38.5" cy="27" r="4.6" fill="#fff" />
        <circle cx="26" cy="27.5" r="2.6" fill={INK} />
        <circle cx="38" cy="27.5" r="2.6" fill={INK} />
        <circle cx="26.8" cy="26.6" r="0.9" fill="#fff" />
        <circle cx="38.8" cy="26.6" r="0.9" fill="#fff" />
        <path d="M27 34.5c3 2.4 7 2.4 10 0" stroke={INK} strokeWidth="1.4" fill="none" strokeLinecap="round" />
        <circle cx="30" cy="31.5" r="0.7" fill="#5c7d33" />
        <circle cx="34" cy="31.5" r="0.7" fill="#5c7d33" />
        {cheeks(33, 10)}
      </>
    ),
  },
  RODENT: {
    bg: '#fff1d6',
    draw: (
      <>
        {/* round ears */}
        <circle cx="18" cy="21" r="6.5" fill="#d9965a" />
        <circle cx="46" cy="21" r="6.5" fill="#d9965a" />
        <circle cx="18" cy="21" r="3.6" fill="#f7b4c1" />
        <circle cx="46" cy="21" r="3.6" fill="#f7b4c1" />
        {/* chubby face */}
        <path d="M32 17c11 0 19 7 19 18 0 10-8 16-19 16s-19-6-19-16c0-11 8-18 19-18z" fill="#e8aa6e" />
        <path d="M32 26c8 0 15 5 15 12 0 7-7 11-15 11s-15-4-15-11c0-7 7-12 15-12z" fill="#fff5e8" />
        {eyes(32, 8, 3)}
        <ellipse cx="32" cy="38" rx="2.3" ry="1.6" fill="#f2788a" />
        <path
          d="M32 39.5c-.3 1.8-3 2.4-4 1M32 39.5c.3 1.8 3 2.4 4 1"
          stroke={INK}
          strokeWidth="1.2"
          fill="none"
          strokeLinecap="round"
        />
        <path
          d="M14 37h7M14.5 41l6.5-1.5M50 37h-7M49.5 41l-6.5-1.5"
          stroke="#b07a4a"
          strokeWidth="1"
          strokeLinecap="round"
        />
        {cheeks(40, 12)}
      </>
    ),
  },
  OTHER: {
    bg: '#ece7ff',
    draw: (
      <>
        <ellipse cx="22" cy="24" rx="5" ry="6.2" fill="#8b7ae6" />
        <ellipse cx="42" cy="24" rx="5" ry="6.2" fill="#8b7ae6" />
        <ellipse cx="14.5" cy="34" rx="4.4" ry="5.5" fill="#8b7ae6" />
        <ellipse cx="49.5" cy="34" rx="4.4" ry="5.5" fill="#8b7ae6" />
        <path
          d="M32 30c-7 0-13 9-13 14 0 4 3 7 6.5 7 2.6 0 4.2-1.6 6.5-1.6s3.9 1.6 6.5 1.6c3.5 0 6.5-3 6.5-7 0-5-6-14-13-14z"
          fill="#8b7ae6"
        />
        <path d="M27 42c3 2 7 2 10 0" stroke="#fff" strokeWidth="1.6" fill="none" strokeLinecap="round" opacity="0.8" />
      </>
    ),
  },
};

export const speciesColor = (s: Species) => ART[s].bg;

/** Illustrated avatar for a species. */
export function PetArt({ species }: { species: Species }) {
  const art = ART[species];
  return (
    <svg viewBox="0 0 64 64" width="100%" height="100%" aria-hidden="true">
      <circle cx="32" cy="32" r="32" fill={art.bg} />
      {art.draw}
    </svg>
  );
}
