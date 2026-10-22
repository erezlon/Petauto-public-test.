// The owner app's member card carries a QR code with the pet's member number
// ("PETAUTO:AB12CD34"); a clinic types or scans it into the patient search.
import QRCode from 'qrcode';
import { useEffect, useState } from 'react';
import type { Pet } from './api';
import { useApp } from './ctx';
import { Icon } from './icons';
import { memberNo } from './ui';

/** The text encoded in a member card's QR code. */
export const memberQrText = (petId: string) => `PETAUTO:${memberNo(petId).replace(/\s/g, '')}`;

/** A QR code as inline SVG (scales with its container). */
export function QrSvg({ text, className }: { text: string; className?: string }) {
  const [svg, setSvg] = useState('');
  useEffect(() => {
    let live = true;
    void QRCode.toString(text, {
      type: 'svg',
      margin: 0,
      errorCorrectionLevel: 'M',
      color: { dark: '#13222bff', light: '#ffffffff' },
    }).then(
      (s) => {
        if (live) setSvg(s);
      },
      () => {},
    );
    return () => {
      live = false;
    };
  }, [text]);
  if (!svg) return null;
  return <span className={className ?? 'qr'} aria-hidden="true" dangerouslySetInnerHTML={{ __html: svg }} />;
}

/** The small QR tile in the member card's corner; tapping it opens the large code. */
export function MemberQr({ petId, onClick }: { petId: string; onClick: () => void }) {
  const { t } = useApp();
  return (
    <button type="button" className="member-qr" onClick={onClick} aria-label={t.showQr}>
      <QrSvg text={memberQrText(petId)} className="qr" />
    </button>
  );
}

/** The card "flipped": a large QR code with the member number and microchip, to show at the clinic. */
export function MemberQrSheet({ pet, onClose }: { pet: Pet; onClose: () => void }) {
  const { t } = useApp();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="sheet-backdrop qr-backdrop" onClick={onClose}>
      <div
        className="qr-sheet"
        role="dialog"
        aria-modal="true"
        aria-label={t.showAtClinic}
        onClick={(e) => e.stopPropagation()}
      >
        <h3>{t.showAtClinic}</h3>
        <p className="qr-pet" dir="auto">
          {pet.name} · {t[pet.species]}
        </p>
        <QrSvg text={memberQrText(pet.id)} className="qr large" />
        <div className="qr-facts">
          <div>
            <span>{t.memberNo}</span>
            <strong dir="ltr">{memberNo(pet.id)}</strong>
          </div>
          {pet.microchipNumber && (
            <div>
              <span>{t.microchipShort}</span>
              <strong dir="ltr">{pet.microchipNumber}</strong>
            </div>
          )}
        </div>
        <p className="muted small center">{t.qrHint}</p>
        <button type="button" className="btn ghost block" onClick={onClose}>
          <Icon name="x" size={16} /> {t.close}
        </button>
      </div>
    </div>
  );
}
