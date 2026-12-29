import { useEffect, useState, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import type { PersonDoor } from '@shared/officeDoor';
import type { PersonTurn } from '@shared/personAsk';
import type { OfficePerson } from '@shared/officePeople';
import { PixelButton } from './PixelButton';
import { InfoTip } from './InfoTip';
import { hint } from './fieldText';
import { Toggle } from './triggers/ui';

/** Where each person stands with their own computer; read again on a change. */
export function useDoors(): PersonDoor[] {
  const [doors, setDoors] = useState<PersonDoor[]>([]);
  useEffect(() => {
    let live = true;
    const read = (): void => { void window.cth.doorState?.().then((s) => { if (live) setDoors(s.doors); }).catch(() => { /* keep the last */ }); };
    read();
    const off = window.cth.onDoorUpdated?.(read);
    return () => { live = false; off?.(); };
  }, []);
  return doors;
}

/** Under a person's areas (docs/designs/office-for-several-people.md, step 8):
 *  invite them, or see the computer they joined from, their conversation with
 *  Michael, and sign them out. */
export function PersonDoorLine({ person, door }: { person: OfficePerson; door?: PersonDoor }) {
  const { t, i18n } = useTranslation();
  const [code, setCode] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [remake, setRemake] = useState(false);
  const [turns, setTurns] = useState<PersonTurn[] | null>(null);
  const joined = door?.joined;
  // The code is no use once they joined.
  useEffect(() => { if (joined) setCode(null); }, [!!joined]);
  if (!door) return null;
  const invite = async (): Promise<void> => {
    setProblem(null);
    setCopied(false);
    const r = await window.cth.doorInvite(person.id).catch(() => ({ ok: false as const, why: 'failed' as const }));
    setRemake(false);
    if (r.ok) setCode(r.code); else setProblem(r.why);
  };
  const end = async (): Promise<void> => { setAsking(false); setCode(null); const r = await window.cth.doorSignOut(person.id).catch(() => ({ ok: false })); setProblem(r.ok ? null : 'failed'); };
  // A code made before this can't bring them in from outside.
  const outside = async (on: boolean): Promise<void> => { setProblem(null); const r = await window.cth.doorOutside(person.id, on).catch(() => ({ ok: false })); if (!r.ok) { setProblem('failed'); return; } if (door.invited) { setCode(null); setRemake(on); } };
  const until = door.invited && new Intl.DateTimeFormat(i18n.language, { weekday: 'long', hour: 'numeric', minute: '2-digit' }).format(door.invited.until);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {!code && <div style={{ ...hint, display: 'flex', alignItems: 'center', columnGap: 10, rowGap: 4, flexWrap: 'wrap', minHeight: 28 }}>
        {joined ? (
          <>
            <span aria-hidden="true" style={{ width: 7, height: 7, borderRadius: '50%', background: joined.here ? 'var(--cth-green)' : 'var(--cth-ink-4)' }} />
            <span dir="auto" style={{ overflowWrap: 'anywhere' }}>{t(joined.here ? 'people.door.here' : 'people.door.away', { computer: joined.computer })}</span>
            <button type="button" className="cth-link" style={link} aria-expanded={!!turns} aria-label={t('people.door.messagesOf', { name: person.name })} onClick={() => { if (turns) setTurns(null); else void window.cth.doorConversation(person.id).then(setTurns).catch(() => setProblem('failed')); }}>{t('people.door.messages')}</button>
            <button type="button" className="cth-link" style={link} aria-label={t('people.door.signOutOf', { name: person.name })} onClick={() => setAsking(true)}>{t('people.door.signOut')}</button>
          </>
        ) : (
          <>
            {until && <span>{t('people.door.invited', { until })}</span>}
            {!until && <PixelButton variant="secondary" size="sm" ariaLabel={t('people.door.inviteOf', { name: person.name })} onClick={() => void invite()}>{t('people.door.invite')}</PixelButton>}
            {until && <button type="button" className="cth-link" style={link} aria-label={t('people.door.inviteOf', { name: person.name })} onClick={() => void invite()}>{t('people.door.newCode')}</button>}
            {!until && <InfoTip text={t(door.outside === null ? 'people.door.tipHere' : 'people.door.tip')} label={t('people.door.invite')} />}
            {until && <button type="button" className="cth-link" style={link} onClick={() => void end()}>{t('people.door.cancel')}</button>}
          </>
        )}
      </div>}
      {door.outside !== null && (
        <div style={{ ...hint, display: 'flex', alignItems: 'center', columnGap: 8, rowGap: 4, flexWrap: 'wrap', minHeight: 28 }}>
          <Toggle on={door.outside} onClick={() => void outside(!door.outside)} label={t('people.door.outsideOf', { name: person.name })} />
          <span>{t('people.door.outside')}</span>
          <InfoTip text={t('people.door.outsideTip')} label={t('people.door.outside')} />
          {remake && door.invited && <span role="status" style={{ flexBasis: '100%', color: 'var(--cth-ink-2)' }}>{t('people.door.outsideNew')}</span>}
        </div>
      )}
      {asking && (
        <div role="group" style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span style={{ flex: 1, minWidth: 160, fontSize: 12.5, lineHeight: '18px', color: 'var(--cth-ink)' }}>{t('people.door.signOutAsk', { name: person.name })}</span>
          <PixelButton variant="ghost" size="sm" autoFocus onClick={() => setAsking(false)}>{t('common.cancel')}</PixelButton>
          <PixelButton variant="destructive" size="sm" onClick={() => void end()}>{t('people.door.signOut')}</PixelButton>
        </div>
      )}
      {code && (
        <div style={panel}>
          <div style={{ fontSize: 12.5, lineHeight: '18px', color: 'var(--cth-ink)' }}>{t('people.door.codeHow', { name: person.name })}</div>
          <div dir="ltr" style={{ padding: '8px 10px', borderRadius: 'var(--cth-r-md)', background: 'var(--cth-card)', fontFamily: 'var(--cth-font-mono)', fontSize: 12, lineHeight: '18px', wordBreak: 'break-all', userSelect: 'all', color: 'var(--cth-ink)' }}>{code}</div>
          <span style={hint}>{until ? t('people.door.codeOnce', { until }) : t('people.door.codeDay')}</span>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <PixelButton variant="ghost" size="sm" onClick={() => void end()}>{t('people.door.cancel')}</PixelButton>
            <PixelButton size="sm" onClick={() => void window.cth.copyToClipboard(code).then((r) => setCopied(!!r?.ok)).catch(() => undefined)}>{t(copied ? 'people.door.copied' : 'people.door.copy')}</PixelButton>
          </div>
        </div>
      )}
      {turns && (
        <div style={{ ...panel, maxHeight: 280, overflowY: 'auto' }}>
          {!turns.length && <span style={hint}>{t('people.door.noMessages')}</span>}
          {turns.map((x) => (
            <div key={x.id} dir="auto" style={{ display: 'flex', flexDirection: 'column', gap: 3, fontSize: 12.5, lineHeight: '19px', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
              <div style={{ color: 'var(--cth-ink)', fontWeight: 600 }}>{x.text}</div>
              {x.replies.map((r, i) => <div key={i} style={{ color: 'var(--cth-ink-2)' }}>{r.text}</div>)}
            </div>
          ))}
        </div>
      )}
      {problem && <div role="alert" style={{ fontSize: 12, lineHeight: '18px', color: 'var(--cth-coral-text)' }}>{t(`people.door.problem.${problem}`)}</div>}
    </div>
  );
}
const link: CSSProperties = { border: 'none', background: 'none', padding: 0, cursor: 'pointer', font: 'inherit', color: 'var(--cth-ink-2)', textDecoration: 'underline', textUnderlineOffset: 2 };
const panel: CSSProperties = { display: 'flex', flexDirection: 'column', gap: 10, padding: 12, borderRadius: 'var(--cth-r-lg)', background: 'var(--cth-bg)' };
