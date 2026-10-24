// Built-in visit templates for the clinic app's visit form: one tap fills the
// reason / diagnosis / treatment fields and adds the usual vaccine rows (next
// dose due in a year). The texts live in i18nExtra.ts under `visitTemplate`,
// keyed by template id, so they follow the app language.
import type { Species, VaccineCode } from './api';
import type { ExtraStrings } from './i18nExtra';

export type VisitTemplateId = keyof ExtraStrings['visitTemplate'];

export interface VisitTemplate {
  id: VisitTemplateId;
  /** Species the template is offered for; `null` means every species. */
  species: Species[] | null;
  /** Vaccine rows the template adds (merged with the rows already on the form). */
  vaccines: VaccineCode[];
}

export const VISIT_TEMPLATES: VisitTemplate[] = [
  { id: 'dogAnnual', species: ['DOG'], vaccines: ['RABIES', 'DHPP'] },
  { id: 'dogVaccines', species: ['DOG'], vaccines: ['RABIES', 'DHPP'] },
  { id: 'dogDental', species: ['DOG'], vaccines: [] },
  { id: 'dogPostOp', species: ['DOG'], vaccines: [] },
  { id: 'dogSkin', species: ['DOG'], vaccines: [] },
  { id: 'catAnnual', species: ['CAT'], vaccines: ['FVRCP'] },
  { id: 'catVaccines', species: ['CAT'], vaccines: ['FVRCP'] },
  { id: 'catDental', species: ['CAT'], vaccines: [] },
  { id: 'catUrinary', species: ['CAT'], vaccines: [] },
  { id: 'rabbitAnnual', species: ['RABBIT'], vaccines: ['RHDV', 'MYXOMATOSIS'] },
  { id: 'followUp', species: null, vaccines: [] },
  { id: 'deworming', species: null, vaccines: [] },
];

/** The templates offered for a patient: its species' own first, then the generic ones. */
export const templatesFor = (species: Species) =>
  VISIT_TEMPLATES.filter((tpl) => !tpl.species || tpl.species.includes(species));

/** The free-text fields a template (or a previous visit) can fill. */
export const TEMPLATE_FIELDS = ['reason', 'diagnosis', 'treatment'] as const;
export type TemplateField = (typeof TEMPLATE_FIELDS)[number];
export type TemplateText = Partial<Record<TemplateField, string | null>>;

/**
 * Merges template text into what the vet has typed: empty fields are filled,
 * and fields that already hold different text are listed in `clashes` so the
 * caller can ask before replacing them (`replace: true`).
 */
export function mergeTemplateText(
  current: Record<TemplateField, string>,
  text: TemplateText,
  replace: boolean,
): { next: Record<TemplateField, string>; clashes: TemplateField[] } {
  const next = { ...current };
  const clashes: TemplateField[] = [];
  for (const k of TEMPLATE_FIELDS) {
    const incoming = (text[k] ?? '').trim();
    if (!incoming) continue;
    const typed = current[k].trim();
    if (!typed) next[k] = incoming;
    else if (typed !== incoming) {
      clashes.push(k);
      if (replace) next[k] = incoming;
    }
  }
  return { next, clashes };
}

/** Vaccine codes not yet on the form, in template order and without duplicates. */
export const missingVaccines = (have: VaccineCode[], wanted: VaccineCode[]) =>
  wanted.filter((c, i) => !have.includes(c) && wanted.indexOf(c) === i);
