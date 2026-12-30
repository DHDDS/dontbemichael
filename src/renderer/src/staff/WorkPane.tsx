import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { OfficeCard, OfficeView } from '@shared/officeDoor';
import { fieldLabel } from '@/components/fieldText';
import { Empty, Face, Words, card, hint, plainButton, useWhen } from './parts';

/** The task cards of the areas this person runs or can view, by where they stand. */
const GROUPS: Array<{ id: 'doing' | 'waiting' | 'todo' | 'done'; has: OfficeCard['status'][] }> = [
  { id: 'doing', has: ['doing'] }, { id: 'waiting', has: ['waiting', 'blocked'] }, { id: 'todo', has: ['todo'] }, { id: 'done', has: ['done'] }
];
const DONE_SHOWN = 20;

export function WorkPane({ view }: { view: OfficeView }) {
  const { t } = useTranslation();
  const [all, setAll] = useState(false);
  const groups = GROUPS.map((g) => ({ ...g, cards: view.cards.filter((c) => g.has.includes(c.status)) })).filter((g) => g.cards.length);
  return (
    <div style={{ height: '100%', overflowY: 'auto' }}>
      <div style={{ maxWidth: 780, padding: '4px 32px 32px', display: 'flex', flexDirection: 'column', gap: 22 }}>
        {!groups.length && <Empty>{t('staff.workEmpty')}</Empty>}
        {groups.map((g) => {
          const shown = g.id === 'done' && !all ? g.cards.slice(0, DONE_SHOWN) : g.cards;
          return (
            <section key={g.id} aria-label={t(`staff.status.${g.id}`)}>
              <h2 style={{ margin: '0 0 8px', ...fieldLabel, fontFamily: 'var(--cth-font-ui)', color: 'var(--cth-ink-2)' }}>{t(`staff.status.${g.id}`)} <span style={{ color: 'var(--cth-ink-3)', fontWeight: 400 }}>{g.cards.length}</span></h2>
              <div style={{ ...card, overflow: 'clip' }}>{shown.map((c, i) => <Card key={c.id} card={c} view={view} first={!i} />)}</div>
              {shown.length < g.cards.length && <button type="button" className="cth-link" onClick={() => setAll(true)} style={{ ...plainButton, ...hint, marginTop: 8, textDecoration: 'underline' }}>{t('staff.showAll', { count: g.cards.length })}</button>}
            </section>
          );
        })}
      </div>
    </div>
  );
}

function Card({ card: c, view, first }: { card: OfficeCard; view: OfficeView; first: boolean }) {
  const { t } = useTranslation();
  const when = useWhen();
  const [open, setOpen] = useState(false);
  const agent = view.agents.find((a) => a.id === c.agent) ?? { id: c.agent, name: c.agent };
  return (
    <div style={{ borderTop: first ? 'none' : '1px solid var(--cth-line)' }}>
      <button type="button" className="cth-staff-row" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Face agent={agent} size={26} />
        <span style={{ flex: 1, minWidth: 0 }}>
          <span dir="auto" style={{ display: 'block', fontSize: 13.5, lineHeight: '19px', overflowWrap: 'anywhere' }}>{c.title}</span>
          <span dir="auto" style={{ ...hint, display: 'block' }}>{agent.name}{c.waitingOn && c.status !== 'done' ? `, ${t('staff.waitingOn', { what: c.waitingOn })}` : ''}</span>
        </span>
        <span style={{ ...hint, flexShrink: 0 }}>{when(c.at)}</span>
      </button>
      {open && (
        <div style={{ padding: '0 16px 16px 52px', display: 'flex', flexDirection: 'column', gap: 10, fontSize: 13.5, lineHeight: '21px' }}>
          {c.about ? <Words text={c.about} /> : !c.result && <span style={hint}>{t('staff.noDetail')}</span>}
          {c.result && <div style={{ padding: '10px 14px', borderRadius: 'var(--cth-r-md)', background: 'var(--cth-neutral-soft)' }}><Words text={c.result} /></div>}
        </div>
      )}
    </div>
  );
}
