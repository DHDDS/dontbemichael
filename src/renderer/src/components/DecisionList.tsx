import { useEffect, useState, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import type { Decision } from '@shared/decisions';
import { InfoTip } from './InfoTip';
import { groupName, hint } from './fieldText';

/** Who decided what, newest first (shared/decisions.ts). Closed until asked
 *  for; a row opens to what that person saw and wrote. */
export function DecisionList() {
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState(false);
  const [list, setList] = useState<Decision[] | null>(null);
  useEffect(() => { if (open) void window.cth.recentDecisions().then(setList).catch(() => setList([])); }, [open]);
  const when = new Intl.DateTimeFormat(i18n.language, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  return (
    <details onToggle={(e) => { if (e.target === e.currentTarget) setOpen(e.currentTarget.open); }} style={{ borderTop: '1px solid var(--cth-line)', paddingTop: 14, marginTop: 4 }}>
      <summary style={{ cursor: 'pointer' }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <span style={groupName}>{t('people.decisions.title')}</span>
          <InfoTip text={t('people.decisions.tip')} label={t('people.decisions.title')} />
        </span>
      </summary>
      {open && list && (list.length === 0 ? <div style={{ ...hint, paddingTop: 8 }}>{t('people.decisions.none')}</div> : (
        <ul style={{ listStyle: 'none', margin: '8px 0 0', padding: 0 }}>
          {list.map((d) => {
            const who = d.by === 'owner' ? t('people.you') : d.name;
            const line = t(`people.decisions.did.${d.did}`, { who, what: t(`people.decisions.kind.${d.kind}`) });
            const head = (
              <>
                <span style={{ display: 'flex', gap: 12, justifyContent: 'space-between' }}>
                  <span dir="auto" style={title}>{line}{d.asked ? ` ${t('people.decisions.for', { name: d.asked })}` : ''}</span>
                  <time dateTime={new Date(d.at).toISOString()} style={{ ...hint, flexShrink: 0 }}>{when.format(d.at)}</time>
                </span>
                <span dir="auto" style={{ ...hint, display: 'block', overflowWrap: 'anywhere' }}>{d.about}</span>
              </>
            );
            return (
              <li key={d.id} style={{ borderTop: '1px solid var(--cth-line)', padding: '8px 0' }}>
                {d.saw || d.wrote ? (
                  <details>
                    <summary style={{ cursor: 'pointer', listStyle: 'none' }}>{head}</summary>
                    {([['saw', d.saw], ['wrote', d.wrote]] as const).map(([k, v]) => v && (
                      <div key={k} style={{ marginTop: 8 }}>
                        <div style={hint}>{t(`people.decisions.${k}`)}</div>
                        <pre dir="auto" style={words}>{v}</pre>
                      </div>
                    ))}
                  </details>
                ) : head}
              </li>
            );
          })}
        </ul>
      ))}
    </details>
  );
}

const title: CSSProperties = { fontSize: 13, lineHeight: '18px', color: 'var(--cth-ink)', overflowWrap: 'anywhere', minWidth: 0 };
const words: CSSProperties = { margin: '2px 0 0', padding: '8px 10px', borderRadius: 8, background: 'var(--cth-bg)', color: 'var(--cth-ink)', fontFamily: 'var(--cth-font-ui)', fontSize: 12, lineHeight: '18px', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', maxHeight: 260, overflowY: 'auto' };
