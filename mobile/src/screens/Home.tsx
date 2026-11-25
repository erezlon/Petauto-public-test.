import { useState, type ReactNode } from 'react';
import { api, type Membership } from '../api';
import { useApp } from '../ctx';
import { pick } from '../i18n';
import { Icon, type IconName } from '../icons';
import { LogoMark } from '../Logo';
import {
  dayString,
  ErrorBox,
  formatDate,
  memberNo,
  PetAvatar,
  PhotoButton,
  relTime,
  SectionTitle,
  useAction,
  useLoad,
} from '../ui';
import { fmt } from '../i18nExtra';
import { MemberQr, MemberQrSheet } from '../qr';
import { remindersChanged } from '../reminders';
import { Assistant } from './Assistant';
import { Care } from './Care';
import { ChatList, openCommunity } from './Community';
import { Trainers } from './Trainers';
import { Clinics, Emergency } from './Clinics';
import { dueVaccines, VaccinesPanel } from './Medical';
import { AddPet, Notifications, PetForm, Plans, Profile, Sponsor } from './More';
import { MyInvoices } from './Billing';
import { Store } from './Store';
import { MyAppointments, NextAppointmentCard, useNextAppointment } from './Appointments';

/** Time-of-day greeting, in the user's language. */
function greeting(t: { goodMorning: string; goodAfternoon: string; goodEvening: string }) {
  const h = new Date().getHours();
  return h < 12 ? t.goodMorning : h < 17 ? t.goodAfternoon : t.goodEvening;
}

export function Home() {
  const app = useApp();
  const { t, locale, me, pets, pet, unread, push, setTab } = app;
  const on = app.config.features;

  const memberships = useLoad(() => (on.plans ? api.myMemberships() : Promise.resolve([])), [pets.length, on.plans]);
  const reminders = useLoad(async () => {
    // One pet's failed list (a cold server, a pet deleted elsewhere) must not blank the card.
    const lists = await Promise.all(
      pets.map(async (p) => ({ pet: p, due: dueVaccines(await api.vaccinations(p.id).catch(() => [])) })),
    );
    return lists.flatMap(({ pet: p, due }) => due.map((d) => ({ ...d, pet: p })));
  }, [pets.map((p) => p.id).join()]);
  // Care tasks due within a week (or overdue), across all pets.
  const care = useLoad(async () => {
    const soon = dayString(new Date(Date.now() + 7 * 86_400_000));
    const lists = await Promise.all(pets.map(async (p) => ({ pet: p, items: await api.care(p.id).catch(() => []) })));
    return lists.flatMap(({ pet: p, items }) =>
      items.filter((c) => c.nextDueAt <= soon).map((c) => ({ ...c, pet: p })),
    );
  }, [pets.map((p) => p.id).join()]);
  const posts = useLoad(() => api.feed().then((r) => r.items.slice(0, 2)));
  const nextAppt = useNextAppointment();
  const invoices = useLoad(() => api.myInvoices().catch(() => []), []);
  // What the owner should look at, with a tap to the right place.
  const attention: { key: string; text: string; onClick: () => void }[] = [
    ...(me && !me.emailVerified
      ? [
          {
            key: 'email',
            text: t.attentionVerifyEmail,
            onClick: () => push({ title: t.profile, render: () => <Profile /> }),
          },
        ]
      : []),
    ...(nextAppt.data?.status === 'REQUESTED'
      ? [
          {
            key: 'appt',
            text: t.attentionRequested,
            onClick: () => push({ title: t.apptMine, render: () => <MyAppointments /> }),
          },
        ]
      : []),
    ...((invoices.data ?? []).filter((i) => i.status === 'ISSUED').length
      ? [
          {
            key: 'pay',
            text: fmt(t.attentionUnpaid, { n: (invoices.data ?? []).filter((i) => i.status === 'ISSUED').length }),
            onClick: () => push({ title: t.myInvoices, render: () => <MyInvoices /> }),
          },
        ]
      : []),
    ...pets
      .filter((p) => !p.microchipNumber)
      .map((p) => ({
        key: `chip-${p.id}`,
        text: fmt(t.attentionMicrochip, { pet: p.name }),
        onClick: () => push({ title: p.name, render: () => <PetForm pet={p} /> }),
      })),
  ];
  const careDone = useAction();
  const markCareDone = (petId: string, id: string) =>
    void careDone
      .run(() => api.careDone(petId, id))
      .then(() => {
        care.reload();
        remindersChanged();
      });

  // The member card flips to a large QR code the clinic can scan or type in.
  const [showQr, setShowQr] = useState(false);
  const photo = useAction();
  const uploadPhoto = (blob: Blob) =>
    pet &&
    void photo.run(async () => {
      await api.setPetPhoto(pet.id, blob);
      await app.reloadPets();
    });

  const membership: Membership | undefined = memberships.data?.find(
    (m) => m.petId === pet?.id && (m.status === 'ACTIVE' || m.status === 'PENDING'),
  );

  const forPet = (title: string, render: (p: NonNullable<typeof pet>) => ReactNode) => () =>
    pet
      ? push({ title: `${title} · ${pet.name}`, render: () => render(pet) })
      : push({ title: t.addPet, render: () => <AddPet /> });

  const actions: ({ icon: IconName; label: string; onClick: () => void; tone?: string } | false)[] = [
    { icon: 'file', label: t.actMedical, onClick: () => setTab('medical') },
    { icon: 'syringe', label: t.actVaccines, onClick: forPet(t.vaccinations, (p) => <VaccinesPanel pet={p} />) },
    on.ai && {
      icon: 'sparkle',
      label: t.actAssistant,
      tone: 'accent',
      onClick: forPet(t.assistant, (p) => <Assistant pet={p} />),
    },
    { icon: 'scale', label: t.actCare, onClick: forPet(t.care, (p) => <Care pet={p} />) },
    { icon: 'hospital', label: t.actClinics, onClick: () => push({ title: t.clinics, render: () => <Clinics /> }) },
    {
      icon: 'alert',
      label: t.actEmergency,
      tone: 'danger',
      onClick: () => push({ title: t.emergencyTitle, render: () => <Emergency /> }),
    },
    { icon: 'search', label: t.actLost, onClick: () => openCommunity(app, 'lost') },
    { icon: 'paw', label: t.actGroups, onClick: () => openCommunity(app, 'groups') },
    { icon: 'whistle', label: t.actTrainers, onClick: () => push({ title: t.trainers, render: () => <Trainers /> }) },
    on.store && {
      icon: 'bag',
      label: t.actStore,
      // Clinic staff have the Clinic tab where the Shop tab would be.
      onClick: () => (app.clinics.length ? push({ title: t.tabStore, render: () => <Store /> }) : setTab('store')),
    },
    on.plans && { icon: 'shield', label: t.actPlans, onClick: () => push({ title: t.plans, render: () => <Plans /> }) },
    on.plans && {
      icon: 'heart',
      label: t.actSponsor,
      onClick: () => push({ title: t.sponsorTitle, render: () => <Sponsor /> }),
    },
  ];
  const tiles = actions.filter((a) => a !== false);

  return (
    <div className="home-screen">
      <header className="hero">
        <div className="hero-top">
          <div>
            <p className="hero-hello">
              {greeting(t)}
              {me ? `, ${me.firstName}` : ''}
            </p>
            <p className="hero-sub">{t.tagline}</p>
          </div>
          <div className="hero-icons">
            <button
              className="icon-btn on-dark"
              aria-label={t.messages}
              onClick={() => push({ title: t.messages, render: () => <ChatList /> })}
            >
              <Icon name="chat" />
              {unread.messages > 0 && <span className="tab-badge">{unread.messages}</span>}
            </button>
            <button
              className="icon-btn on-dark"
              aria-label={t.notifications}
              onClick={() => push({ title: t.notifications, render: () => <Notifications /> })}
            >
              <Icon name="bell" />
              {unread.notifications > 0 && <span className="tab-badge">{unread.notifications}</span>}
            </button>
          </div>
        </div>

        <div className="pet-switcher">
          {pets.map((p) => (
            <button
              key={p.id}
              className={p.id === pet?.id ? 'pet-chip active' : 'pet-chip'}
              onClick={() => app.selectPet(p.id)}
            >
              <PetAvatar species={p.species} photoUrl={p.photoUrl} size="sm" />
              <span dir="auto">{p.name}</span>
            </button>
          ))}
          <button
            className="pet-chip add"
            onClick={() => push({ title: t.addPet, render: () => <AddPet /> })}
            aria-label={t.addPet}
          >
            <Icon name="plus" size={18} />
            {pets.length === 0 && <span>{t.addPet}</span>}
          </button>
        </div>
      </header>

      <div className="home-body">
        {pet && (
          <div
            className="member-card"
            onClick={(e) => {
              // The photo picker and the plan button on the card keep their own job.
              if (!(e.target as HTMLElement).closest('button, label, a, input')) setShowQr(true);
            }}
          >
            <div className="member-card-top">
              <span className="member-brand">
                <LogoMark size={22} tile={false} /> PetAuto
              </span>
              <span className="member-label">{t.memberCard}</span>
            </div>
            <div className="member-main">
              <span className="avatar-edit">
                <PetAvatar species={pet.species} photoUrl={pet.photoUrl} size="lg" />
                <PhotoButton
                  onPicked={uploadPhoto}
                  onError={() => photo.setError?.(new Error(t.photoFailed))}
                  className="avatar-cam"
                >
                  <Icon name="camera" size={14} />
                  <span className="sr-only">{pet.photoUrl ? t.changePhoto : t.addPhoto}</span>
                </PhotoButton>
              </span>
              <div>
                <p className="member-name" dir="auto">
                  {pet.name}
                </p>
                <p className="member-meta">
                  {t[pet.species]}
                  {pet.breed ? ` · ${pet.breed}` : ''}
                </p>
              </div>
            </div>
            <div className="member-grid">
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
              <MemberQr petId={pet.id} onClick={() => setShowQr(true)} />
            </div>
            {on.plans && (
              <div className="member-plan">
                {membership ? (
                  <>
                    <span>{pick(membership.plan.name, locale)}</span>
                    <span className={`pill ${membership.status === 'ACTIVE' ? 'ok' : 'warn'}`}>
                      {t[membership.status]}
                    </span>
                  </>
                ) : (
                  <>
                    <span>{t.noPlan}</span>
                    <button className="pill light" onClick={() => push({ title: t.plans, render: () => <Plans /> })}>
                      {t.joinPlan}
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        )}
        {/* The card's camera badge: its upload state (the add-a-photo card below has its own). */}
        {!!pet?.photoUrl && photo.busy && <p className="muted small center">{t.uploading}</p>}
        {!!pet?.photoUrl && <ErrorBox error={photo.error} />}
        {pet && showQr && <MemberQrSheet pet={pet} onClose={() => setShowQr(false)} />}
        {attention.length > 0 && (
          <div className="card attention">
            <p className="attention-title">
              <Icon name="alert" size={16} /> {t.attentionTitle}
            </p>
            {attention.map((a) => (
              <button key={a.key} className="attention-row" onClick={a.onClick}>
                <span dir="auto">{a.text}</span>
                <Icon name="chevron" size={16} />
              </button>
            ))}
          </div>
        )}
        {pet && !pet.photoUrl && (
          <div className="card photo-prompt">
            <PetAvatar species={pet.species} size="md" />
            <div className="row-text">
              <strong>
                {t.addPhotoOf} <span dir="auto">{pet.name}</span>
              </strong>
              <span className="muted small">{t.addPhotoWhy}</span>
              <ErrorBox error={photo.error} />
            </div>
            <PhotoButton
              onPicked={uploadPhoto}
              onError={() => photo.setError?.(new Error(t.photoFailed))}
              className="primary small"
            >
              <Icon name="camera" size={16} /> {photo.busy ? t.uploading : t.addPhoto}
            </PhotoButton>
          </div>
        )}
        {pet && on.ai && (
          <button
            className="card ai-card"
            onClick={forPet(t.assistant, (p) => (
              <Assistant pet={p} />
            ))}
          >
            <span className="ai-card-ico">
              <Icon name="sparkle" size={22} />
            </span>
            <span className="row-text">
              <strong>{fmt(t.askAboutPet, { name: pet.name })}</strong>
              <span className="muted small">
                {t.thingsToKnow} · {t.lifestyleTips}
              </span>
            </span>
            <Icon name="chevron" size={18} className="chev flip-rtl" />
          </button>
        )}
        {pets.length === 0 && (
          <button className="card add-first" onClick={() => push({ title: t.addPet, render: () => <AddPet /> })}>
            <Icon name="plus" /> {t.noPets}
          </button>
        )}

        <SectionTitle>{t.quickActions}</SectionTitle>
        <div className="tiles">
          {tiles.map((a) => (
            <button key={a.label} className={`tile${a.tone ? ` ${a.tone}` : ''}`} onClick={a.onClick}>
              <span className="tile-icon">
                <Icon name={a.icon} size={24} />
              </span>
              <span className="tile-label">{a.label}</span>
            </button>
          ))}
        </div>

        <SectionTitle>{t.reminders}</SectionTitle>
        <div className="card list-card">
          <NextAppointmentCard compact appointment={nextAppt.data} />
          {reminders.data?.map((r) => (
            <div key={`${r.pet.id}-${r.name.he}`} className="reminder">
              <span className={`reminder-dot ${r.state}`} />
              <span className="reminder-text">
                <strong>{pick(r.name, locale)}</strong> · <span dir="auto">{r.pet.name}</span>
                <span className="muted small">
                  {' '}
                  {t.vaccineDue}: {formatDate(r.nextDueAt, locale)}
                </span>
              </span>
              <span className={`pill ${r.state === 'overdue' ? 'danger' : 'warn'}`}>
                {r.state === 'overdue' ? t.overdue : t.dueSoon}
              </span>
            </div>
          ))}
          {care.data?.map((c) => (
            <div key={c.id} className="reminder">
              <span className={`reminder-dot ${c.overdue ? 'overdue' : 'soon'}`} />
              <button
                className="reminder-text link-like"
                onClick={() => push({ title: `${t.care} · ${c.pet.name}`, render: () => <Care pet={c.pet} /> })}
              >
                <strong dir="auto">{fmt(t.careDue, { title: c.title, name: c.pet.name })}</strong>
                <span className="muted small"> {formatDate(c.nextDueAt, locale)}</span>
              </button>
              <button className="pill ok-btn" disabled={careDone.busy} onClick={() => markCareDone(c.pet.id, c.id)}>
                <Icon name="check" size={14} /> {t.markDone}
              </button>
            </div>
          ))}
          {unread.messages > 0 && (
            <button className="reminder" onClick={() => push({ title: t.messages, render: () => <ChatList /> })}>
              <Icon name="chat" size={18} />
              <span className="reminder-text">
                {unread.messages} {t.unreadMessages}
              </span>
            </button>
          )}
          {unread.notifications > 0 && (
            <button
              className="reminder"
              onClick={() => push({ title: t.notifications, render: () => <Notifications /> })}
            >
              <Icon name="bell" size={18} />
              <span className="reminder-text">
                {unread.notifications} {t.unreadNotifications}
              </span>
            </button>
          )}
          {reminders.data?.length === 0 &&
            !care.data?.length &&
            !nextAppt.data &&
            !unread.messages &&
            !unread.notifications && <p className="muted center pad">{t.noReminders}</p>}
        </div>

        {!!posts.data?.length && (
          <>
            <SectionTitle
              action={
                <button className="link small" onClick={() => setTab('community')}>
                  {t.seeAll}
                </button>
              }
            >
              {t.communityLatest}
            </SectionTitle>
            {posts.data.map((p) => (
              <button key={p.id} className="card mini-post" onClick={() => setTab('community')}>
                <span className="muted small">
                  {p.author.displayName} · {relTime(p.createdAt, locale)}
                </span>
                <span className="clamp-2" dir={p.dir}>
                  {p.body}
                </span>
              </button>
            ))}
          </>
        )}
      </div>
    </div>
  );
}
