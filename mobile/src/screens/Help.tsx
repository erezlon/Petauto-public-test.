// Help and support: the common questions, answered in a few lines each, for
// the owner app and the clinic app. Anything about a specific visit or bill
// is a question for the clinic, and the screen says so.
import { useApp } from '../ctx';
import { Icon } from '../icons';

const OWNER_FAQ = ['Member', 'Share', 'Book', 'Pay', 'Emergency', 'Data'] as const;
const CLINIC_FAQ = ['cPatient', 'cAgenda', 'cInvoice', 'cTeam', 'cAi'] as const;

export function Help({ clinic = false }: { clinic?: boolean }) {
  const { t, config } = useApp();
  const keys: readonly string[] = clinic ? CLINIC_FAQ : OWNER_FAQ;
  const strings = t as unknown as Record<string, string>;
  return (
    <div className="pad">
      <p className="muted">{t.helpIntro}</p>
      <div className="card faq">
        {keys
          .filter((k) => k !== 'cAi' || config?.features.ai)
          .map((k) => (
            <details key={k}>
              <summary>
                <span>{strings[`faq${k}Q`]}</span>
                <Icon name="chevron" size={18} />
              </summary>
              <p>{strings[`faq${k}A`]}</p>
            </details>
          ))}
      </div>
    </div>
  );
}
