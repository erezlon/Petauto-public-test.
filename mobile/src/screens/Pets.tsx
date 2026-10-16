import { useState, type FormEvent } from 'react';
import { api, type NewPet, type Pet, type Sex, type Species } from '../api';
import { useI18n } from '../App';
import type { Strings } from '../i18n';
import { ErrorBox, Field, Loading, useLoad } from '../ui';
import { PetDetail } from './PetDetail';

const SPECIES: Species[] = ['DOG', 'CAT', 'RABBIT', 'BIRD', 'REPTILE', 'RODENT', 'OTHER'];
const SEXES: Sex[] = ['MALE', 'FEMALE', 'UNKNOWN'];
export const SPECIES_ICON: Record<Species, string> = {
  DOG: '🐕',
  CAT: '🐈',
  RABBIT: '🐇',
  BIRD: '🐦',
  REPTILE: '🦎',
  RODENT: '🐹',
  OTHER: '🐾',
};

export function ageText(pet: Pet, t: Strings): string | null {
  if (!pet.dateOfBirth) return null;
  const dob = new Date(pet.dateOfBirth);
  const months = (new Date().getFullYear() - dob.getFullYear()) * 12 + new Date().getMonth() - dob.getMonth();
  const text = months >= 12 ? `${Math.floor(months / 12)} ${t.years}` : `${Math.max(months, 0)} ${t.months}`;
  return pet.dobIsEstimate ? `${t.estimate} ${text}` : text;
}

export function Pets() {
  const { t } = useI18n();
  const pets = useLoad(() => api.pets());
  const [selected, setSelected] = useState<Pet | null>(null);
  const [adding, setAdding] = useState(false);

  if (selected) return <PetDetail pet={selected} onBack={() => setSelected(null)} />;
  if (adding)
    return (
      <AddPet
        onDone={(created) => {
          setAdding(false);
          if (created) pets.reload();
        }}
      />
    );

  return (
    <section>
      <div className="section-head">
        <h2>{t.tabPets}</h2>
        <button className="primary small" onClick={() => setAdding(true)}>
          + {t.addPet}
        </button>
      </div>
      {pets.loading && <Loading />}
      <ErrorBox error={pets.error} onRetry={pets.reload} />
      {pets.data?.length === 0 && <p className="empty">{t.noPets}</p>}
      <ul className="list">
        {pets.data?.map((p) => (
          <li key={p.id}>
            <button className="card pet-card" onClick={() => setSelected(p)}>
              <span className="pet-icon">{SPECIES_ICON[p.species]}</span>
              <span className="pet-text">
                <strong dir="auto">{p.name}</strong>
                <span className="muted">{[t[p.species], p.breed, ageText(p, t)].filter(Boolean).join(' · ')}</span>
              </span>
              <span className="chevron">›</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function AddPet({ onDone }: { onDone: (created: boolean) => void }) {
  const { t } = useI18n();
  const [form, setForm] = useState({
    name: '',
    species: 'DOG' as Species,
    sex: 'UNKNOWN' as Sex,
    breed: '',
    dateOfBirth: '',
    microchipNumber: '',
    neutered: false,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(undefined);
    const pet: NewPet = {
      name: form.name.trim(),
      species: form.species,
      sex: form.sex,
      neutered: form.neutered,
      breed: form.breed.trim() || null,
      dateOfBirth: form.dateOfBirth || null,
      microchipNumber: form.microchipNumber.trim() || null,
    };
    try {
      await api.createPet(pet);
      onDone(true);
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  }

  return (
    <section>
      <div className="section-head">
        <button className="link" onClick={() => onDone(false)}>
          ‹ {t.back}
        </button>
        <h2>{t.addPet}</h2>
      </div>
      <form className="card" onSubmit={submit}>
        <Field label={t.petName}>
          <input
            required
            dir="auto"
            maxLength={50}
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
          />
        </Field>
        <div className="row">
          <Field label={t.species}>
            <select value={form.species} onChange={(e) => setForm({ ...form, species: e.target.value as Species })}>
              {SPECIES.map((s) => (
                <option key={s} value={s}>
                  {SPECIES_ICON[s]} {t[s]}
                </option>
              ))}
            </select>
          </Field>
          <Field label={t.sex}>
            <select value={form.sex} onChange={(e) => setForm({ ...form, sex: e.target.value as Sex })}>
              {SEXES.map((s) => (
                <option key={s} value={s}>
                  {t[s]}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <Field label={t.breed}>
          <input
            dir="auto"
            maxLength={80}
            value={form.breed}
            onChange={(e) => setForm({ ...form, breed: e.target.value })}
          />
        </Field>
        <Field label={t.dob}>
          <input
            type="date"
            max={new Date().toISOString().slice(0, 10)}
            value={form.dateOfBirth}
            onChange={(e) => setForm({ ...form, dateOfBirth: e.target.value })}
          />
        </Field>
        <Field label={t.microchip}>
          <input
            dir="ltr"
            inputMode="numeric"
            pattern="[0-9]{15}"
            maxLength={15}
            value={form.microchipNumber}
            onChange={(e) => setForm({ ...form, microchipNumber: e.target.value.replace(/\D/g, '') })}
          />
        </Field>
        <label className="check">
          <input
            type="checkbox"
            checked={form.neutered}
            onChange={(e) => setForm({ ...form, neutered: e.target.checked })}
          />
          <span>{t.neutered}</span>
        </label>
        <ErrorBox error={error} />
        <button className="primary" type="submit" disabled={busy}>
          {busy ? t.loading : t.save}
        </button>
      </form>
    </section>
  );
}
