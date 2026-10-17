// PetAuto mark: a medical cross with a heart at its centre, on a petrol tile.
// The same geometry is used for the Android launcher icon (ic_launcher_mark.xml).
export const CROSS =
  'M26 8h12a3 3 0 0 1 3 3v12h12a3 3 0 0 1 3 3v12a3 3 0 0 1-3 3H41v12a3 3 0 0 1-3 3H26a3 3 0 0 1-3-3V41H11a3 3 0 0 1-3-3V26a3 3 0 0 1 3-3h12V11a3 3 0 0 1 3-3z';
export const HEART =
  'M32 40.5c-5.5-3.7-8.6-6.6-8.6-9.9a4.4 4.4 0 0 1 8.6-1.4 4.4 4.4 0 0 1 8.6 1.4c0 3.3-3.1 6.2-8.6 9.9z';

export function LogoMark({ size = 40, tile = true }: { size?: number; tile?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      {tile && <rect width="64" height="64" rx="15" fill="var(--brand)" />}
      <path d={CROSS} fill="#fff" />
      <path d={HEART} fill={tile ? 'var(--brand)' : 'var(--hero-bg)'} />
    </svg>
  );
}

/** Mark plus wordmark: "Pet" in ink, "Auto" in brand colour. */
export function Logo({ size = 32, onDark = false }: { size?: number; onDark?: boolean }) {
  return (
    <span className={onDark ? 'logo on-dark' : 'logo'} dir="ltr">
      <LogoMark size={size} tile={!onDark} />
      <span className="wordmark" style={{ fontSize: size * 0.62 }}>
        Pet<b>Auto</b>
      </span>
    </span>
  );
}
