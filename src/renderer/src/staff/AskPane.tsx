import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { OfficeView } from '@shared/officeDoor';
import { PixelButton } from '@/components/PixelButton';
import { Empty, Words, box, hint, problem, useWhen } from './parts';

/** The conversation with Michael. The owner can read it, and the line under
 *  the box always says so (owner, 2026-12-28). */
export function AskPane({ view, here, shown }: { view: OfficeView; here: boolean; shown: boolean }) {
  const { t } = useTranslation();
  const when = useWhen();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const turns = view.turns;
  const last = turns.at(-1);
  useEffect(() => { if (shown) end.current?.scrollIntoView({ block: 'end' }); }, [shown, turns.length, last?.replies.length, last?.state]);
  const send = async (): Promise<void> => {
    if (busy || !here || !text.trim()) return;
    setBusy(true);
    setFailed(null);
    const r = await window.staff.ask('ask', { text });
    setBusy(false);
    if (r.ok) setText(''); else setFailed(r.why ?? 'no');
  };
  const askOwner = async (id: string): Promise<void> => { setFailed(null); const r = await window.staff.ask('askOwner', { id }); if (!r.ok) setFailed(r.why ?? 'no'); };
  return (
    <div style={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>
        <div style={{ maxWidth: 720, padding: '4px 32px 20px', display: 'flex', flexDirection: 'column', gap: 18 }}>
          {!turns.length && <Empty>{t(view.me.runs ? 'staff.askEmpty' : 'staff.askEmptyView')}</Empty>}
          {turns.map((x) => (
            <article key={x.id} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ alignSelf: 'flex-end', maxWidth: '82%' }}>
                <div dir="auto" style={{ padding: '10px 14px', borderRadius: '16px 16px 4px 16px', background: 'var(--cth-indigo-soft)', fontSize: 13.5, lineHeight: '21px', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{x.text}</div>
                <div style={{ ...hint, fontSize: 11.5, textAlign: 'end', marginTop: 2 }}>{when(x.at)}</div>
              </div>
              {x.replies.map((r, i) => (
                <div key={i} style={{ alignSelf: 'flex-start', maxWidth: '88%' }}>
                  <div style={{ padding: '10px 14px', borderRadius: '16px 16px 16px 4px', background: 'var(--cth-card)', boxShadow: 'inset 0 0 0 1px var(--cth-line)', fontSize: 13.5, lineHeight: '21px' }}><Words text={r.text} /></div>
                  <div style={{ ...hint, fontSize: 11.5, marginTop: 2 }}>{when(r.at)}</div>
                </div>
              ))}
              {x.state !== 'answered' && <div role="status" style={hint}>{t(`staff.turn.${x.state}`)}</div>}
              {x.canAskOwner && <div><PixelButton variant="secondary" size="sm" disabled={!here} onClick={() => void askOwner(x.id)}>{t('staff.askOwner')}</PixelButton></div>}
            </article>
          ))}
          <div ref={end} />
        </div>
      </div>
      <form onSubmit={(e) => { e.preventDefault(); void send(); }} style={{ maxWidth: 720, width: '100%', boxSizing: 'border-box', padding: '10px 32px 20px', display: 'flex', flexDirection: 'column', gap: 6 }}>
        <div style={{ display: 'flex', alignItems: 'flex-end', gap: 10 }}>
          <textarea className="cth-input" dir="auto" rows={2} maxLength={20_000} value={text} aria-label={t('staff.write', { name: view.me.michael })} placeholder={t('staff.write', { name: view.me.michael })}
            onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(); } }}
            style={{ ...box, flex: 1, resize: 'none', maxHeight: 220 }} />
          <PixelButton type="submit" size="lg" disabled={!here || busy || !text.trim()}>{t('staff.send')}</PixelButton>
        </div>
        {failed && <div role="alert" style={problem}>{t(failed === 'away' ? 'staff.failedAway' : failed === 'busy' || failed === 'tooMany' ? 'staff.failedMany' : 'staff.failed')}</div>}
        <div style={hint}>{t('staff.ownerReads')}</div>
      </form>
    </div>
  );
}
