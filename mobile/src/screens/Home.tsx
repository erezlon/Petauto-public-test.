import { api, type Membership } from '../api';
import { useApp } from '../ctx';
import { pick } from '../i18n';
import { Icon, type IconName } from '../icons';
import { formatDate, memberNo, PetAvatar, relTime, SectionTitle, useLoad } from '../ui';
import { ChatList } from './Community';
import { Clinics, Emergency } from './Clinics';
import { dueVaccines, VaccinesPanel } from './Medical';
import { AddPet, Notifications, Plans, Sponsor } from './More';

export function Home() {
  const app = useApp();
  const { t, locale, me, pets, pet, unread, push, setTab } = app;

  const memberships = useLoad(() => api.myMemberships(), [pets.length]);
  const reminders = useLoad(async () => {
    const lists = await Promise.all(
      pets.map(async (p) => ({ pet: p, due: dueVaccines(await api.vaccinations(p.id)) })),
    );
    return lists.flatMap(({ pet: p, due }) => due.map((d) => ({ ...d, pet: p })));
  }, [pets.map((p) => p.id).join()]);
  const posts = useLoad(() => api.feed().then((r) => r.items.slice(0, 2)));

  const membership: Membership | undefined = memberships.data?.find(
    (m) => m.petId === pet?.id && (m.status === 'ACTIVE' || m.status === 'PENDING'),
  );

  const actions: { icon: IconName; label: string; onClick: () => void; tone?: string }[] = [
    { icon: 'file', label: t.actMedical, onClick: () => setTab('medical') },
    {
      icon: 'syringe',
      label: t.actVaccines,
      onClick: () =>
        pet && push({ title: `${t.vaccinations} · ${pet.name}`, render: () => <VaccinesPanel pet={pet} /> }),
    },
    { icon: 'hospital', label: t.actClinics, onClick: () => push({ title: t.clinics, render: () => <Clinics /> }) },
    {
      icon: 'alert',
      label: t.actEmergency,
      tone: 'danger',
      onClick: () => push({ title: t.emergencyTitle, render: () => <Emergency /> }),
    },
    { icon: 'search', label: t.actLost, onClick: () => setTab('lost') },
    { icon: 'chat', label: t.actChat, onClick: () => push({ title: t.messages, render: () => <ChatList /> }) },
    { icon: 'shield', label: t.actPlans, onClick: () => push({ title: t.plans, render: () => <Plans /> }) },
    { icon: 'heart', label: t.actSponsor, onClick: () => push({ title: t.sponsorTitle, render: () => <Sponsor /> }) },
  ];

  return (
    <div className="home-screen">
      <header className="hero">
        <div className="hero-top">
          <div>
            <p className="hero-hello">
              {t.hello}
              {me ? `, ${me.firstName}` : ''} 👋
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
          <div className="member-card">
            <div className="member-card-top">
              <span className="member-brand">
                <Icon name="paw" size={18} /> PetAuto
              </span>
              <span className="member-label">{t.memberCard}</span>
            </div>
            <div className="member-main">
              <PetAvatar species={pet.species} photoUrl={pet.photoUrl} size="lg" />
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
            </div>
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
          </div>
        )}
        {pets.length === 0 && (
          <button className="card add-first" onClick={() => push({ title: t.addPet, render: () => <AddPet /> })}>
            <Icon name="plus" /> {t.noPets}
          </button>
        )}

        <SectionTitle>{t.quickActions}</SectionTitle>
        <div className="tiles">
          {actions.map((a) => (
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
          {reminders.data?.map((r) => (
            <div key={`${r.pet.id}-${r.name}`} className="reminder">
              <span className={`reminder-dot ${r.state}`} />
              <span className="reminder-text">
                <strong>{r.name}</strong> · <span dir="auto">{r.pet.name}</span>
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
          {reminders.data?.length === 0 && !unread.messages && !unread.notifications && (
            <p className="muted center pad">{t.noReminders}</p>
          )}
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
