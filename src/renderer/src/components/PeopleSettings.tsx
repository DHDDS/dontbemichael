import { useEffect, useId, useRef, useState, type CSSProperties, type MutableRefObject, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { NAME_MAX, agentsToPlace, areasRunBy, areasViewedBy, type DepartmentAgent, type OfficeArea, type OfficePeople, type OfficePerson } from '@shared/officePeople';
import { departmentOf } from '@shared/officeRoles';
import { RESEARCH_ID } from '@shared/research';
import { useStore } from '@/store/store';
import { useResolvedGodName } from '@/hooks/useResolvedGodName';
import { Field, Panel, hint, lineList } from './fieldText';
import { PixelButton } from './PixelButton';

/**
 * Settings, People (docs/designs/people-settings.md): one list grouped by who
 * runs what, the owner first. The owner adds a person and says which areas
 * they run and which they can only view. Areas come filled in from the agents'
 * departments. A person's form says in plain words what they will be able to
 * do before the owner saves it.
 */

type Reply = Awaited<ReturnType<typeof window.cth.openPeople>>;
type Open = { kind: 'area'; area?: OfficeArea } | { kind: 'person'; person?: OfficePerson } | null;

/** What Settings knows of the open form: whether it was changed, and how to
 *  save it. Close asks first, and the footer Save saves it too. */
export interface PeopleDraft { save: MutableRefObject<(() => Promise<boolean>) | null>; setChanged: (changed: boolean) => void }

export function PeopleSettings({ draft }: { draft?: PeopleDraft }) {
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
  return <PeopleView org={org} open={open} setOpen={setOpen} done={done} draft={draft} />;
}

export function PeopleView({ org, open, setOpen, done, draft }: {
  org: OfficePeople; open: Open; setOpen: (o: Open) => void; done: (next: OfficePeople) => void; draft?: PeopleDraft;
}) {
  const { t } = useTranslation();
  const team = useTeam();
  const nameOf = (id: string): string => team.find((a) => a.id === id)?.name ?? id;
  const cancel = (): void => setOpen(null);
  const [placeFailed, setPlaceFailed] = useState(false);
  const place = async (call: () => Promise<Reply>): Promise<void> => {
    const res = await call().catch((): Reply => ({ ok: false, problem: 'unsaved' }));
    setPlaceFailed(!res.ok);
    if (res.ok) done(res.org);
  };

  // The button that opened a form takes the focus back when the form closes;
  // Add a person takes it when that button's line was removed.
  const opener = useRef<string | null>(null);
  const addPerson = useRef<HTMLButtonElement | null>(null);
  const opens = (key: string, what: Open) => ({
    onClick: () => { opener.current = key; setOpen(what); },
    buttonRef: (el: HTMLButtonElement | null) => {
      if (key === 'person') addPerson.current = el;
      if (el && opener.current === key) { opener.current = null; el.focus(); }
    }
  });
  useEffect(() => {
    if (open || !opener.current) return;
    opener.current = null;
    addPerson.current?.focus();
  }, [open]);

  const areaLines = (areas: OfficeArea[]): ReactNode => areas.length > 0 && (
    <ul style={areaList}>
      {areas.map((a) => (
        <li key={a.id}>
          {open?.kind === 'area' && open.area?.id === a.id
            ? <AreaForm org={org} area={a} team={team} done={done} cancel={cancel} draft={draft} />
            : (
              <div style={areaLine}>
                <span dir="auto" style={areaName}>{a.name}</span>
                <span dir="auto" style={{ ...hint, flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>{a.members.map(nameOf).join(', ') || t('people.noAgentsLeft')}</span>
                {!open && <PixelButton variant="ghost" size="sm" ariaLabel={t('people.editArea', { name: a.name })} {...opens(`area ${a.id}`, { kind: 'area', area: a })}>{t('people.edit')}</PixelButton>}
              </div>
            )}
        </li>
      ))}
    </ul>
  );

  const mine = org.areas.filter((a) => !a.personId);
  const groups: Array<{ key: string; label: string; body: ReactNode }> = [];
  // Not beside an open form: answering would close it and lose what was typed.
  if (!open) for (const { id, area } of agentsToPlace(org, withDepartment(team))) {
    groups.push({ key: `new ${id}`, label: nameOf(id), body: (
      <div style={{ ...headLine, flexWrap: 'wrap' }}>
        <span dir="auto" style={{ flex: 1, minWidth: 200, fontSize: 12.5, lineHeight: '18px', color: 'var(--cth-ink)' }}>{t('people.newAgent', { agent: nameOf(id), area: area.name })}</span>
        <PixelButton variant="secondary" size="sm" onClick={() => void place(() => window.cth.keepAgentMine(id))}>{t('people.keepMine')}</PixelButton>
        <PixelButton size="sm" onClick={() => void place(() => window.cth.saveArea({ id: area.id, name: area.name, members: [...area.members, id] }))}>{t('people.addTo')}</PixelButton>
      </div>
    ) });
  }
  // Under the button that opens it.
  if (open?.kind === 'person' && !open.person) groups.push({ key: 'person', label: t('people.addPerson'), body: <PersonForm org={org} done={done} cancel={cancel} draft={draft} /> });
  if (org.areas.length > 0) groups.push({ key: 'you', label: t('people.you'), body: (
    <>
      <div style={headLine}><h4 style={personName}>{t('people.you')}</h4>{!mine.length && <span style={hint}>{t('people.othersRunAll')}</span>}</div>
      {areaLines(mine)}
    </>
  ) });
  for (const p of org.people) {
    const runs = areasRunBy(org, p.id);
    const views = areasViewedBy(org, p.id);
    const note = views.length ? t('people.views', { areas: views.map((a) => a.name).join(', ') }) : runs.length ? '' : t('people.hasNothing');
    groups.push({ key: p.id, label: p.name, body: (
      <>
        {open?.kind === 'person' && open.person?.id === p.id
          ? <PersonForm org={org} person={p} done={done} cancel={cancel} draft={draft} />
          : (
            <div style={headLine}>
              <div style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'baseline', columnGap: 8, flexWrap: 'wrap' }}>
                <h4 dir="auto" style={personName}>{p.name}</h4>
                {note && <span dir="auto" style={{ ...hint, overflowWrap: 'anywhere' }}>{note}</span>}
              </div>
              {!open && <PixelButton variant="secondary" size="sm" ariaLabel={t('people.editPerson', { name: p.name })} {...opens(`person ${p.id}`, { kind: 'person', person: p })}>{t('people.edit')}</PixelButton>}
            </div>
          )}
        {areaLines(runs)}
      </>
    ) });
  }
  // Above the button that opens it.
  if (open?.kind === 'area' && !open.area) groups.push({ key: 'area', label: t('people.addArea'), body: <AreaForm org={org} team={team} done={done} cancel={cancel} draft={draft} /> });

  return (
    <>
      <p style={{ ...hint, margin: 0 }}>{t('people.notYet')}</p>
      <Panel
        title={t('people.people')} info={t('people.peopleTip')}
        action={!open && org.areas.length > 0 && <PixelButton variant="secondary" size="sm" {...opens('person', { kind: 'person' })}>{t('people.addPerson')}</PixelButton>}
      >
        {placeFailed && <div role="alert" style={errorLine}>{t('people.problem.unsaved')}</div>}
        {!org.areas.length && open?.kind !== 'area' && <div style={hint}>{t('people.noAreas')}</div>}
        {groups.length > 0 && (
          <div style={lineList}>
            {groups.map((g, i) => (
              <section key={g.key} aria-label={g.label} style={{ padding: '8px 12px', borderTop: i ? '1px solid var(--cth-line)' : 'none' }}>{g.body}</section>
            ))}
          </div>
        )}
        {!open && <div><PixelButton variant="ghost" size="sm" {...opens('area', { kind: 'area' })}>{t('people.addArea')}</PixelButton></div>}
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

function AreaForm({ org, area, team, done, cancel, draft }: {
  org: OfficePeople; area?: OfficeArea; team: TeamAgent[]; done: (o: OfficePeople) => void; cancel: () => void; draft?: PeopleDraft;
}) {
  const { t } = useTranslation();
  const [name, setName] = useState(area?.name ?? '');
  const [members, setMembers] = useState<string[]>(area?.members ?? []);
  return (
    <FormShell
      name={name} setName={setName} nameLabel={t('people.areaName')} placeholder={t('people.areaNameHint')} cancel={cancel} done={done}
      draft={draft} value={[name.trim(), ...[...members].sort()].join('\n')}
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

export function PersonForm({ org, person, done, cancel, draft }: {
  org: OfficePeople; person?: OfficePerson; done: (o: OfficePeople) => void; cancel: () => void; draft?: PeopleDraft;
}) {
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
      draft={draft} value={[name.trim(), ...[...runs].sort(), '', ...[...canView].sort()].join('\n')}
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
function FormShell({ name, setName, nameLabel, placeholder, children, value, draft, save, remove, done, cancel }: {
  name: string; setName: (v: string) => void; nameLabel: string; placeholder?: string; children: ReactNode;
  /** Everything the form holds, as one string: different from the first, it was changed. */
  value: string; draft?: PeopleDraft;
  save: () => Promise<Reply>; remove?: { ask: string; run: () => Promise<Reply> };
  done: (o: OfficePeople) => void; cancel: () => void;
}) {
  const { t } = useTranslation();
  const errorId = useId();
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const send = async (call: () => Promise<Reply>): Promise<boolean> => {
    if (busy) return false;
    setBusy(true);
    setProblem(null);
    const r = await call().catch((): Reply => ({ ok: false, problem: 'unsaved' }));
    setBusy(false);
    if (r.ok) done(r.org);
    else setProblem(r.problem);
    return r.ok;
  };
  const [first] = useState(value);
  const changed = value !== first;
  // Every render, so Settings always saves what the form shows now.
  useEffect(() => { if (draft) draft.save.current = changed ? () => send(save) : null; });
  useEffect(() => { draft?.setChanged(changed); }, [changed]);
  useEffect(() => () => { if (draft) { draft.save.current = null; draft.setChanged(false); } }, []);
  const badName = problem === 'name' || problem === 'nameTaken';
  return (
    <form style={formStyle} onSubmit={(e) => { e.preventDefault(); void send(save); }}>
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

const headLine: CSSProperties = { display: 'flex', alignItems: 'center', gap: 8, minHeight: 32 };
const personName: CSSProperties = { margin: 0, fontFamily: 'var(--cth-font-ui)', fontSize: 13.5, lineHeight: '20px', fontWeight: 600, color: 'var(--cth-ink)', overflowWrap: 'anywhere' };
const areaList: CSSProperties = { listStyle: 'none', margin: 0, padding: 0, paddingInlineStart: 14 };
const areaLine: CSSProperties = { display: 'flex', alignItems: 'center', gap: 12, minHeight: 32 };
const areaName: CSSProperties = { flex: '0 0 40%', minWidth: 0, fontSize: 13, lineHeight: '18px', color: 'var(--cth-ink)', overflowWrap: 'anywhere' };
// A fill of its own, so an open form stands apart from the lines around it.
const formStyle: CSSProperties = { display: 'flex', flexDirection: 'column', gap: 14, margin: '4px 0', padding: 12, borderRadius: 'var(--cth-r-md)', background: 'var(--cth-bg)' };
const buttons: CSSProperties = { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' };
const input: CSSProperties = { width: '100%', padding: '7px 10px', background: 'var(--cth-card)', border: 'none', fontFamily: 'var(--cth-font-ui)', fontSize: 13, color: 'var(--cth-ink)', outline: 'none' };
const errorLine: CSSProperties = { margin: 0, fontSize: 12, lineHeight: '18px', color: 'var(--cth-coral-text)' };
