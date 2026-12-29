import { useEffect, useId, useRef, useState, type CSSProperties, type MutableRefObject, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { NAME_MAX, agentsToPlace, areasRunBy, areasViewedBy, type AreaMove, type DepartmentAgent, type OfficeArea, type OfficePeople, type OfficePerson } from '@shared/officePeople';
import { departmentOf, type OfficeDepartment } from '@shared/officeRoles';
import { RESEARCH_ID } from '@shared/research';
import { useStore } from '@/store/store';
import { useResolvedGodName } from '@/hooks/useResolvedGodName';
import { useAppTheme } from '@/design/theme';
import { departments } from '@/design/tokens';
import { family } from '@/scene/studio/theme';
import { AgentAvatar } from './AgentAvatar';
import { DecisionList } from './DecisionList';
import { InfoTip } from './InfoTip';
import { PersonDoorLine, useDoors } from './PersonDoorLine';
import { Field, groupName, hint } from './fieldText';
import { PixelButton } from './PixelButton';

/**
 * Settings, People (docs/designs/people-settings.md): a row for each person,
 * the owner first, with the areas they run as tiles. The owner adds a person
 * and says which areas they run and which they can only view, or drags an area
 * to them. Areas come filled in from the agents' departments. A person's form
 * says in plain words what they will be able to do before the owner saves it;
 * a dropped area is saved at once, says what was given, and can be undone.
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
  const [moved, setMoved] = useState<Moved | null>(null);
  const place = async (call: () => Promise<Reply>, then: Moved | null = null): Promise<void> => {
    const res = await call().catch((): Reply => ({ ok: false, problem: 'unsaved' }));
    setPlaceFailed(!res.ok);
    if (!res.ok) return;
    setMoved(then);
    done(res.org);
  };

  // An area being dragged, and the row under it.
  const [dragged, setDragged] = useState<OfficeArea | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const endDrag = (): void => { setDragged(null); setOver(null); };
  const drop = (area: OfficeArea, row: string): void => {
    const to = row === YOU ? undefined : row;
    const viewed = org.people.some((p) => p.id === to && p.canView.includes(area.id));
    void place(() => window.cth.moveArea({ id: area.id, to }), { area: area.name, row, undo: { id: area.id, to: area.personId, view: viewed ? to : undefined } });
  };

  // The button that opened a form takes the focus back when the form closes;
  // Add a person takes it when that button's line was removed.
  const opener = useRef<string | null>(null);
  const addPerson = useRef<HTMLButtonElement | null>(null);
  const opens = (key: string, what: Open) => ({
    onClick: () => { opener.current = key; setMoved(null); setOpen(what); },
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

  const doors = useDoors();
  const mine = org.areas.filter((a) => !a.personId);
  const tiles = (areas: OfficeArea[], more?: ReactNode): ReactNode => {
    const editing = open?.kind === 'area' && open.area && areas.find((a) => a.id === open.area?.id);
    return (
      <>
        {(areas.length > 0 || more) && (
          <ul style={tileList}>
            {areas.map((a) => (
              <li key={a.id} style={{ maxWidth: '100%' }}>
                <AreaTile area={a} nameOf={nameOf} dept={a.dept ?? team.find((x) => x.id === a.members[0])?.dept} on={editing === a}
                  opens={open ? undefined : opens(`area ${a.id}`, { kind: 'area', area: a })}
                  drag={open || !org.people.length ? undefined : { on: dragged?.id === a.id, start: () => setDragged(a), end: endDrag }} />
              </li>
            ))}
            {more && <li>{more}</li>}
          </ul>
        )}
        {editing && <AreaForm key={editing.id} org={org} area={editing} team={team} done={done} cancel={cancel} draft={draft} />}
      </>
    );
  };
  const addArea = !open && (() => {
    const { onClick, buttonRef } = opens('area', { kind: 'area' });
    return (
      <button ref={buttonRef} type="button" className="cth-area-tile" onClick={onClick} aria-label={t('people.addArea')} title={t('people.addArea')} style={addTile}>
        <svg viewBox="0 0 24 24" width={14} height={14} fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
        {!mine.length && <span>{t('people.addArea')}</span>}
      </button>
    );
  })();

  const rows: Array<{ key: string; name: string; body: ReactNode; edit?: ReactNode; you?: boolean }> = [];
  // Under the button that opens it.
  if (open?.kind === 'person' && !open.person) rows.push({ key: 'person', name: t('people.newPerson'), body: <PersonForm org={org} done={done} cancel={cancel} draft={draft} /> });
  if (org.areas.length > 0 || team.length > 0) rows.push({ key: YOU, name: t('people.you'), you: true, body: (
    <>
      {!mine.length && org.areas.length > 0 && <div style={hint}>{t('people.othersRunAll')}</div>}
      {tiles(mine, addArea)}
      {open?.kind === 'area' && !open.area && <AreaForm org={org} team={team} done={done} cancel={cancel} draft={draft} />}
    </>
  ) });
  for (const p of org.people) {
    const runs = areasRunBy(org, p.id);
    const views = areasViewedBy(org, p.id);
    const editing = open?.kind === 'person' && open.person?.id === p.id;
    rows.push({
      key: p.id, name: p.name,
      edit: !open && <PixelButton variant="ghost" size="sm" ariaLabel={t('people.editPerson', { name: p.name })} {...opens(`person ${p.id}`, { kind: 'person', person: p })}>{t('people.edit')}</PixelButton>,
      body: editing ? <PersonForm org={org} person={p} done={done} cancel={cancel} draft={draft} /> : (
        <>
          {tiles(runs)}
          {views.length > 0 && <div style={{ ...hint, display: 'flex', alignItems: 'flex-start', gap: 6 }}><Eye /><span dir="auto" style={{ overflowWrap: 'anywhere' }}>{t('people.views', { areas: views.map((a) => a.name).join(', ') })}</span></div>}
          {!runs.length && !views.length && <div style={hint}>{t('people.hasNothing')}</div>}
          {!open && <PersonDoorLine person={p} door={doors.find((d) => d.personId === p.id)} />}
        </>
      )
    });
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <h3 style={groupName}>{t('people.title')}</h3>
            <InfoTip text={t('people.tip')} label={t('people.title')} />
          </span>
        </div>
        {!open && org.areas.length > 0 && <PixelButton variant="secondary" size="sm" {...opens('person', { kind: 'person' })}>{t('people.addPerson')}</PixelButton>}
      </div>
      {/* Not beside an open form: answering would close it and lose what was typed. */}
      {!open && agentsToPlace(org, withDepartment(team)).map(({ id, area }) => (
        <div key={id} role="group" aria-label={nameOf(id)} style={newAgent}>
          <AgentAvatar id={id} name={nameOf(id)} size={28} />
          <span dir="auto" style={{ flex: 1, minWidth: 180, fontSize: 13, lineHeight: '18px', color: 'var(--cth-ink)' }}>{t('people.newAgent', { agent: nameOf(id), area: area.name })}</span>
          <PixelButton variant="secondary" size="sm" onClick={() => void place(() => window.cth.keepAgentMine(id))}>{t('people.keepMine')}</PixelButton>
          <PixelButton size="sm" onClick={() => void place(() => window.cth.saveArea({ id: area.id, name: area.name, members: [...area.members, id] }))}>{t('people.addTo')}</PixelButton>
        </div>
      ))}
      {placeFailed && <div role="alert" style={errorLine}>{t('people.problem.unsaved')}</div>}
      {!rows.length && <div style={{ ...hint, padding: '14px 0' }}>{t('people.noAreas')}</div>}
      <div>
        {rows.map((r, i) => {
          const takes = !!dragged && (dragged.personId ?? YOU) !== r.key;
          return (
          <section key={r.key} aria-label={r.name} className={takes ? 'cth-drop-row' : undefined} data-over={(takes && over === r.key) || undefined}
            style={{ position: 'relative', display: 'flex', gap: 14, padding: '16px 0', borderTop: i ? '1px solid var(--cth-line)' : 'none' }}
            onDragOver={takes ? (e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; setOver(r.key); } : undefined}
            onDragLeave={takes ? (e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(null); } : undefined}
            onDrop={takes ? (e) => { e.preventDefault(); endDrag(); drop(dragged, r.key); } : undefined}>
            <div style={who}>
              <Initial name={r.name} you={r.you} fresh={r.key === 'person'} />
              <h4 dir="auto" style={personName}>{r.name}</h4>
            </div>
            <div style={rowBody}>
              {r.body}
              {moved?.row === r.key && (
                <div role="status" style={{ ...hint, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <span dir="auto" style={{ overflowWrap: 'anywhere' }}>{t(r.you ? 'people.movedBack' : 'people.moved', { area: moved.area })}</span>
                  <PixelButton variant="ghost" size="sm" onClick={() => { opener.current = `area ${moved.undo.id}`; void place(() => window.cth.moveArea(moved.undo)); }}>{t('people.undo')}</PixelButton>
                </div>
              )}
            </div>
            {r.edit && <div style={{ height: 48, display: 'flex', alignItems: 'center', flexShrink: 0 }}>{r.edit}</div>}
          </section>
          );
        })}
      </div>
      {!open && <DecisionList />}
    </div>
  );
}

/** The owner's own row. A person's row is their id. */
const YOU = 'you';
/** The last area dropped on someone, until the next change. */
interface Moved { area: string; row: string; undo: AreaMove }
/** Our own type, so a tile dropped on a text box or another app is nothing. */
const AREA_DRAG = 'application/x-cth-area';

/** One area on its department's tint: its agents' faces, its name, their
 *  names. A click opens it, and it can be dragged to another person; beside an
 *  open form it is only a picture. */
function AreaTile({ area, nameOf, dept, on, opens, drag }: {
  area: OfficeArea; nameOf: (id: string) => string; dept?: string; on: boolean;
  opens?: { onClick: () => void; buttonRef: (el: HTMLButtonElement | null) => void };
  drag?: { on: boolean; start: () => void; end: () => void };
}) {
  const { t } = useTranslation();
  const dark = useAppTheme() === 'dark';
  const names = area.members.map(nameOf).join(', ') || t('people.noAgentsLeft');
  const style: CSSProperties = { ...tile, background: family(deptOf(dept), dark).wash, ...(on ? { boxShadow: 'inset 0 0 0 1.5px var(--cth-indigo)' } : {}) };
  const inside = (
    <>
      {area.members.length > 0 && (
        <span style={{ display: 'inline-flex', flexShrink: 0 }}>
          {area.members.slice(0, FACES).map((id, i) => <AgentAvatar key={id} id={id} name={nameOf(id)} size={32} separator={area.members.length > 1} style={i ? { marginInlineStart: -10 } : undefined} />)}
        </span>
      )}
      <span style={{ minWidth: 0 }}>
        <span dir="auto" style={{ display: 'block', fontSize: 13, lineHeight: '17px', fontWeight: 600, color: 'var(--cth-ink)', overflowWrap: 'anywhere' }}>{area.name}</span>
        <span dir="auto" style={{ ...hint, display: 'block', lineHeight: '15px', overflowWrap: 'anywhere' }}>{names}</span>
      </span>
    </>
  );
  if (!opens) return <div style={style}>{inside}</div>;
  return <button ref={opens.buttonRef} type="button" className="cth-area-tile" onClick={opens.onClick} aria-label={`${t('people.editArea', { name: area.name })}, ${names}`} style={drag?.on ? { ...style, opacity: 0.4 } : style}
    draggable={!!drag} onDragEnd={drag?.end}
    // The state changes a moment later, so the picture under the pointer is the tile as it was.
    onDragStart={drag && ((e) => { e.dataTransfer.setData(AREA_DRAG, area.id); e.dataTransfer.effectAllowed = 'move'; setTimeout(drag.start); })}>{inside}</button>;
}

/** Faces on a tile; the names under it are always complete. */
const FACES = 3;
const deptOf = (dept?: string): OfficeDepartment => (dept && dept in departments ? (dept as OfficeDepartment) : 'team');

/** A person's initial: ink for the owner, indigo for others, so people never
 *  look like agents, who wear their props. */
function Initial({ name, you, fresh }: { name: string; you?: boolean; fresh?: boolean }) {
  return (
    <span aria-hidden="true" style={{
      width: 32, height: 32, borderRadius: '50%', flexShrink: 0, display: 'grid', placeItems: 'center', fontSize: 13.5, fontWeight: 600,
      background: you ? 'var(--cth-ink)' : 'var(--cth-indigo-soft)', color: you ? 'var(--cth-bg)' : 'var(--cth-indigo-text)'
    }}>{fresh ? '+' : [...name][0]?.toUpperCase()}</span>
  );
}

const Eye = () => (
  <svg viewBox="0 0 24 24" width={13} height={13} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }}>
    <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" />
  </svg>
);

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
      <input type="checkbox" checked={checked} onChange={onChange} style={{ accentColor: 'var(--cth-indigo)', flexShrink: 0 }} />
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
        <div style={tickGrid}>{free.length ? free.map((a) => <Tick key={a.id} label={a.name} checked={runs.includes(a.id)} onChange={() => setRuns(flip(runs, a.id))} />)
          : <span style={hint}>{t('people.noneToRun')}</span>}</div>
      </Field>
      <Field label={t('people.viewLabel')} info={t('people.viewTip')} read>
        <div style={tickGrid}>{viewable.length ? viewable.map((a) => <Tick key={a.id} label={a.name} checked={canView.includes(a.id)} onChange={() => setView(flip(canView, a.id))} />)
          : <span style={hint}>{t('people.noneToView')}</span>}</div>
      </Field>
      {person && <Allowed person={person} />}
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

/** What Always allow opened for them on a card; taking one back is at once. */
function Allowed({ person }: { person: OfficePerson }) {
  const { t } = useTranslation();
  const [list, setList] = useState<Awaited<ReturnType<typeof window.cth.personAllowed>>>([]);
  const read = (): void => { void window.cth.personAllowed(person.id).then(setList).catch(() => { /* none shown */ }); };
  useEffect(read, [person.id]);
  if (!list.length) return null;
  return (
    <Field label={t('people.allowedLabel')} info={t('people.allowedTip')} read>
      <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
        {list.map((a) => (
          <li key={`${a.kind} ${a.ref}`} style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 28, fontSize: 13, color: 'var(--cth-ink)' }}>
            <span dir="auto" title={a.kind === 'file' ? a.ref : undefined} style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>{a.name}</span>
            <PixelButton variant="ghost" size="sm" ariaLabel={t('people.disallow', { name: a.name })} onClick={() => void window.cth.personDisallow(person.id, a.kind, a.ref).then(read)}>{t('people.remove')}</PixelButton>
          </li>
        ))}
      </ul>
    </Field>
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

const who: CSSProperties = { width: 142, flexShrink: 0, minHeight: 48, display: 'flex', alignItems: 'center', gap: 9, alignSelf: 'flex-start' };
const personName: CSSProperties = { margin: 0, minWidth: 0, fontFamily: 'var(--cth-font-ui)', fontSize: 14, lineHeight: '18px', fontWeight: 600, color: 'var(--cth-ink)', overflowWrap: 'anywhere' };
const rowBody: CSSProperties = { flex: 1, minWidth: 0, minHeight: 48, display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 8 };
const tileList: CSSProperties = { listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexWrap: 'wrap', gap: 8 };
const tile: CSSProperties = {
  display: 'inline-flex', alignItems: 'center', gap: 9, maxWidth: '100%', minHeight: 48, padding: '6px 14px 6px 8px', boxSizing: 'border-box',
  border: 'none', borderRadius: 'var(--cth-r-lg)', textAlign: 'start', fontFamily: 'var(--cth-font-ui)'
};
const addTile: CSSProperties = {
  ...tile, justifyContent: 'center', minWidth: 48, padding: '6px 14px', gap: 6, cursor: 'pointer', background: 'none', border: '1.5px dashed var(--cth-line-2)',
  fontSize: 13, fontWeight: 600, color: 'var(--cth-ink-3)'
};
const newAgent: CSSProperties = { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginTop: 12, padding: '10px 12px', borderRadius: 'var(--cth-r-lg)', background: 'var(--cth-indigo-soft)' };
// A fill of its own, so an open form stands apart from the rows around it.
const formStyle: CSSProperties = { display: 'flex', flexDirection: 'column', gap: 14, padding: 14, borderRadius: 'var(--cth-r-lg)', background: 'var(--cth-bg)' };
const tickGrid: CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(130px, 1fr))', columnGap: 12 };
const buttons: CSSProperties = { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' };
const input: CSSProperties = { width: '100%', padding: '7px 10px', background: 'var(--cth-card)', border: 'none', fontFamily: 'var(--cth-font-ui)', fontSize: 13, color: 'var(--cth-ink)', outline: 'none' };
const errorLine: CSSProperties = { margin: 0, fontSize: 12, lineHeight: '18px', color: 'var(--cth-coral-text)' };
