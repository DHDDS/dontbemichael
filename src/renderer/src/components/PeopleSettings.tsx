import { useEffect, useId, useState, type CSSProperties, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { NAME_MAX, agentsToPlace, areasRunBy, areasViewedBy, type DepartmentAgent, type OfficeArea, type OfficePeople, type OfficePerson } from '@shared/officePeople';
import { departmentOf } from '@shared/officeRoles';
import { RESEARCH_ID } from '@shared/research';
import { useStore } from '@/store/store';
import { useResolvedGodName } from '@/hooks/useResolvedGodName';
import { Field, Panel, hint } from './fieldText';
import { PixelButton } from './PixelButton';

/**
 * Settings, People (docs/designs/office-for-several-people.md, step 1): the
 * owner adds a person and says which areas they run and which they can only
 * view. Areas come filled in from the agents' departments. Each form saves on its own, and a person's form says in plain words
 * what they will be able to do before the owner saves it.
 */

type Reply = Awaited<ReturnType<typeof window.cth.openPeople>>;
type Open = { kind: 'area'; area?: OfficeArea } | { kind: 'person'; person?: OfficePerson } | null;

export function PeopleSettings() {
  const { t } = useTranslation();
  const [org, setOrg] = useState<OfficePeople | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState<Open>(null);

  const team = useTeam();
  // Again when someone is hired or changes job while this is open.
  const teamKey = team.map((a) => `${a.id} ${a.dept}`).join();
  useEffect(() => {
    let live = true;
    window.cth.openPeople(withDepartment(team)).then((r) => { if (live) { if (r.ok) setOrg(r.org); else setFailed(true); } })
      .catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [teamKey]);

  if (failed) return <p role="alert" style={errorLine}>{t('people.problem.load')}</p>;
  if (!org) return null;
  const done = (next: OfficePeople): void => { setOrg(next); setOpen(null); };
  return <PeopleView org={org} open={open} setOpen={setOpen} done={done} />;
}

export function PeopleView({ org, open, setOpen, done }: {
  org: OfficePeople; open: Open; setOpen: (o: Open) => void; done: (next: OfficePeople) => void;
}) {
  const { t } = useTranslation();
  const team = useTeam();
  const nameOf = (id: string): string => team.find((a) => a.id === id)?.name ?? id;
  const list = (areas: OfficeArea[]): string => areas.map((a) => a.name).join(', ');
  const cancel = (): void => setOpen(null);
  const [placeFailed, setPlaceFailed] = useState(false);
  const place = async (call: () => Promise<Reply>): Promise<void> => {
    const res = await call().catch((): Reply => ({ ok: false, problem: 'unsaved' }));
    setPlaceFailed(!res.ok);
    if (res.ok) done(res.org);
  };
  return (
    <>
      <p style={{ ...hint, margin: 0 }}>{t('people.notYet')}</p>
      <Panel
        title={t('people.people')} info={t('people.peopleTip')}
        action={!open && org.areas.length > 0 && <PixelButton variant="secondary" size="sm" onClick={() => setOpen({ kind: 'person' })}>{t('people.addPerson')}</PixelButton>}
      >
        {!org.people.length && open?.kind !== 'person' && <div style={hint}>{t('people.noPeople')}</div>}
        {org.people.map((p) => {
          if (open?.kind === 'person' && open.person?.id === p.id) return <PersonForm key={p.id} org={org} person={p} done={done} cancel={cancel} />;
          const runs = areasRunBy(org, p.id);
          const views = areasViewedBy(org, p.id);
          return (
            <Row key={p.id} name={p.name} editLabel={t('people.editPerson', { name: p.name })} onEdit={open ? undefined : () => setOpen({ kind: 'person', person: p })}
              lines={[runs.length ? t('people.runs', { areas: list(runs) }) : '', views.length ? t('people.views', { areas: list(views) }) : '',
                !runs.length && !views.length ? t('people.hasNothing') : ''].filter(Boolean)} />
          );
        })}
        {open?.kind === 'person' && !open.person && <PersonForm org={org} done={done} cancel={cancel} />}
      </Panel>
      <Panel
        title={t('people.areas')} info={t('people.areasTip')}
        action={!open && <PixelButton variant="secondary" size="sm" onClick={() => setOpen({ kind: 'area' })}>{t('people.addArea')}</PixelButton>}
      >
        {/* Not beside an open form: answering would close it and lose what was typed. */}
        {!open && agentsToPlace(org, withDepartment(team)).map(({ id, area }) => (
          <div key={id} role="group" style={rowStyle}>
            <span dir="auto" style={{ flex: 1, minWidth: 0, fontSize: 12.5, lineHeight: '18px', color: 'var(--cth-ink)' }}>{t('people.newAgent', { agent: nameOf(id), area: area.name })}</span>
            <PixelButton variant="secondary" size="sm" onClick={() => void place(() => window.cth.keepAgentMine(id))}>{t('people.keepMine')}</PixelButton>
            <PixelButton size="sm" onClick={() => void place(() => window.cth.saveArea({ id: area.id, name: area.name, members: [...area.members, id] }))}>{t('people.addTo')}</PixelButton>
          </div>
        ))}
        {placeFailed && <div role="alert" style={errorLine}>{t('people.problem.unsaved')}</div>}
        {!org.areas.length && open?.kind !== 'area' && <div style={hint}>{t('people.noAreas')}</div>}
        {org.areas.map((a) => open?.kind === 'area' && open.area?.id === a.id
          ? <AreaForm key={a.id} org={org} area={a} team={team} done={done} cancel={cancel} />
          : (
            <Row key={a.id} name={a.name} editLabel={t('people.editArea', { name: a.name })} onEdit={open ? undefined : () => setOpen({ kind: 'area', area: a })}
              lines={[a.members.map(nameOf).join(', ') || t('people.noAgentsLeft'),
                a.personId ? t('people.runBy', { name: org.people.find((p) => p.id === a.personId)?.name ?? '' }) : t('people.runByYou')]} />
          ))}
        {open?.kind === 'area' && !open.area && <AreaForm org={org} team={team} done={done} cancel={cancel} />}
      </Panel>
    </>
  );
}

/** The agents that can be in an area: not Michael or Research, who serve everyone. */
interface TeamAgent { id: string; name: string; dept: string; deptName: string }
/** Those with a department; the rest wait in no area until the owner picks. */
const withDepartment = (team: TeamAgent[]): DepartmentAgent[] => team.filter((a) => a.dept !== 'team').map(({ id, dept, deptName }) => ({ id, dept, deptName }));
function useTeam(): TeamAgent[] {
  const { t } = useTranslation();
  const agents = useStore((s) => s.agents);
  const waiting = useStore((s) => s.restorableAgents);
  const team = [...agents, ...waiting].filter((a, i, all) => !a.isGod && a.id !== RESEARCH_ID && all.findIndex((b) => b.id === a.id) === i);
  return team.map((a) => { const dept = departmentOf(a); return { id: a.id, name: a.name, dept, deptName: t(`studio.dept.${dept}`) }; });
}

function Row({ name, lines, editLabel, onEdit }: { name: string; lines: string[]; editLabel: string; onEdit?: () => void }) {
  const { t } = useTranslation();
  return (
    <div style={rowStyle}>
      <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
        <span dir="auto" style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--cth-ink)', overflowWrap: 'anywhere' }}>{name}</span>
        {lines.map((l) => <span key={l} dir="auto" style={{ ...hint, overflowWrap: 'anywhere' }}>{l}</span>)}
      </div>
      {onEdit && <PixelButton variant="secondary" size="sm" ariaLabel={editLabel} onClick={onEdit}>{t('people.edit')}</PixelButton>}
    </div>
  );
}

function Tick({ label, note, checked, onChange }: { label: string; note?: string; checked: boolean; onChange: () => void }) {
  return (
    <label style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 28, fontSize: 13, color: 'var(--cth-ink)' }}>
      <input type="checkbox" checked={checked} onChange={onChange} />
      <span dir="auto" style={{ overflowWrap: 'anywhere' }}>{label}</span>
      {note && <span style={hint}>{note}</span>}
    </label>
  );
}

const flip = (list: string[], id: string): string[] => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

function AreaForm({ org, area, team, done, cancel }: {
  org: OfficePeople; area?: OfficeArea; team: TeamAgent[]; done: (o: OfficePeople) => void; cancel: () => void;
}) {
  const { t } = useTranslation();
  const [name, setName] = useState(area?.name ?? '');
  const [members, setMembers] = useState<string[]>(area?.members ?? []);
  return (
    <FormShell
      name={name} setName={setName} nameLabel={t('people.areaName')} placeholder={t('people.areaNameHint')} cancel={cancel} done={done}
      save={() => window.cth.saveArea({ id: area?.id, name, members })}
      remove={area && { ask: t('people.removeArea', { name: area.name }), run: () => window.cth.removeArea(area.id) }}
    >
      <Field label={t('people.agents')} read>
        <div>
          {team.map((a) => {
            const other = org.areas.find((x) => x.id !== area?.id && x.members.includes(a.id));
            return <Tick key={a.id} label={a.name} note={other && t('people.inArea', { area: other.name })}
              checked={members.includes(a.id)} onChange={() => setMembers(flip(members, a.id))} />;
          })}
        </div>
      </Field>
    </FormShell>
  );
}

export function PersonForm({ org, person, done, cancel }: { org: OfficePeople; person?: OfficePerson; done: (o: OfficePeople) => void; cancel: () => void }) {
  const { t } = useTranslation();
  const god = useResolvedGodName();
  const [name, setName] = useState(person?.name ?? '');
  const [runs, setRuns] = useState<string[]>(person ? areasRunBy(org, person.id).map((a) => a.id) : []);
  const [view, setView] = useState<string[]>(person?.canView ?? []);
  const free = org.areas.filter((a) => !a.personId || a.personId === person?.id);
  const viewable = org.areas.filter((a) => !runs.includes(a.id));
  const canView = view.filter((id) => !runs.includes(id));
  return (
    <FormShell
      name={name} setName={setName} nameLabel={t('people.personName')} cancel={cancel} done={done}
      save={() => window.cth.savePerson({ id: person?.id, name, runs, canView })}
      remove={person && { ask: t('people.removePerson', { name: person.name }), run: () => window.cth.removePerson(person.id) }}
    >
      <Field label={t('people.runsLabel')} info={t('people.runsTip')} read>
        <div>{free.length ? free.map((a) => <Tick key={a.id} label={a.name} checked={runs.includes(a.id)} onChange={() => setRuns(flip(runs, a.id))} />)
          : <span style={hint}>{t('people.noneToRun')}</span>}</div>
      </Field>
      <Field label={t('people.viewLabel')} info={t('people.viewTip')} read>
        <div>{viewable.length ? viewable.map((a) => <Tick key={a.id} label={a.name} checked={canView.includes(a.id)} onChange={() => setView(flip(canView, a.id))} />)
          : <span style={hint}>{t('people.noneToView')}</span>}</div>
      </Field>
      {(runs.length > 0 || canView.length > 0) && (
        <Field label={t('people.summary', { name: name.trim() || t('people.someone') })} read>
          <ul style={{ margin: 0, paddingInlineStart: 18, fontSize: 13, lineHeight: '20px', color: 'var(--cth-ink-2)' }}>
            {org.areas.filter((a) => runs.includes(a.id)).map((a) => <li key={a.id}>{t('people.sumRuns', { area: a.name })}</li>)}
            {org.areas.filter((a) => canView.includes(a.id)).map((a) => <li key={a.id}>{t('people.sumViews', { area: a.name })}</li>)}
            {!runs.length && <li>{t('people.sumNoMichael', { god })}</li>}
          </ul>
        </Field>
      )}
    </FormShell>
  );
}

/** A name, the form's own fields, then Save, Cancel and Remove, which asks once. */
function FormShell({ name, setName, nameLabel, placeholder, children, save, remove, done, cancel }: {
  name: string; setName: (v: string) => void; nameLabel: string; placeholder?: string; children: ReactNode;
  save: () => Promise<Reply>; remove?: { ask: string; run: () => Promise<Reply> };
  done: (o: OfficePeople) => void; cancel: () => void;
}) {
  const { t } = useTranslation();
  const errorId = useId();
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const send = async (call: () => Promise<Reply>): Promise<void> => {
    setBusy(true);
    setProblem(null);
    const r = await call().catch((): Reply => ({ ok: false, problem: 'unsaved' }));
    setBusy(false);
    if (r.ok) done(r.org);
    else setProblem(r.problem);
  };
  const badName = problem === 'name' || problem === 'nameTaken';
  return (
    <form style={formStyle} onSubmit={(e) => { e.preventDefault(); if (!busy) void send(save); }}>
      <Field label={nameLabel}>
        <input className="cth-input" style={input} value={name} maxLength={NAME_MAX} placeholder={placeholder} autoFocus dir="auto"
          aria-invalid={badName || undefined} aria-describedby={badName ? errorId : undefined} onChange={(e) => setName(e.target.value)} />
      </Field>
      {children}
      {problem && <div id={errorId} role="alert" style={errorLine}>{t(`people.problem.${problem}`)}</div>}
      {asking && remove ? (
        <div role="group" style={buttons}>
          <span style={{ flex: 1, minWidth: 160, fontSize: 12.5, lineHeight: '18px', color: 'var(--cth-ink)' }}>{remove.ask}</span>
          <PixelButton variant="ghost" size="sm" autoFocus onClick={() => setAsking(false)}>{t('common.cancel')}</PixelButton>
          <PixelButton variant="destructive" size="sm" disabled={busy} onClick={() => void send(remove.run)}>{t('people.remove')}</PixelButton>
        </div>
      ) : (
        <div style={buttons}>
          {remove && <PixelButton variant="ghost" size="sm" disabled={busy} onClick={() => setAsking(true)}>{t('people.remove')}</PixelButton>}
          <span style={{ flex: 1 }} />
          <PixelButton variant="secondary" size="sm" disabled={busy} onClick={cancel}>{t('common.cancel')}</PixelButton>
          <PixelButton type="submit" size="sm" disabled={busy}>{busy ? t('common.saving') : t('common.save')}</PixelButton>
        </div>
      )}
    </form>
  );
}

const rowStyle: CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 10, minHeight: 48, padding: '8px 10px',
  borderRadius: 'var(--cth-r-md)', boxShadow: 'inset 0 0 0 1px var(--cth-line)'
};
const formStyle: CSSProperties = { display: 'flex', flexDirection: 'column', gap: 14, padding: 14, borderRadius: 'var(--cth-r-lg)', background: 'var(--cth-card)' };
const buttons: CSSProperties = { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' };
const input: CSSProperties = { width: '100%', padding: '7px 10px', background: 'var(--cth-card)', border: 'none', fontFamily: 'var(--cth-font-ui)', fontSize: 13, color: 'var(--cth-ink)', outline: 'none' };
const errorLine: CSSProperties = { margin: 0, fontSize: 12, lineHeight: '18px', color: 'var(--cth-coral-text)' };
