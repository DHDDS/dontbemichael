import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { NeedChoice, OfficeNeed, OfficeView } from '@shared/officeDoor';
import { PixelButton } from '@/components/PixelButton';
import { Empty, Face, Words, box, card, hint, plainButton, problem, useWhen } from './parts';

/** What waits for this person: each card shows everything a yes lets out, and
 *  the email or message can be changed first. */
export function NeedsPane({ view, here }: { view: OfficeView; here: boolean }) {
  const { t } = useTranslation();
  return (
    <div style={{ height: '100%', overflowY: 'auto' }}>
      <div style={{ maxWidth: 720, padding: '4px 32px 32px', display: 'flex', flexDirection: 'column', gap: 14 }}>
        {!view.needs.length && <Empty>{t('staff.needsEmpty')}</Empty>}
        {view.needs.map((n) => <Need key={`${n.kind} ${n.id}`} need={n} view={view} here={here} />)}
      </div>
    </div>
  );
}

function Need({ need: n, view, here }: { need: OfficeNeed; view: OfficeView; here: boolean }) {
  const { t } = useTranslation();
  const when = useWhen();
  const agent = view.agents.find((a) => a.id === n.agent) ?? { id: n.agent, name: n.agent };
  const [body, setBody] = useState(n.body ?? '');
  // An email's first fact is the mailbox it leaves from, shown as From.
  const facts = (n.facts ?? []).slice(n.kind === 'email' ? 1 : 0);
  const [note, setNote] = useState('');
  const [noting, setNoting] = useState(false);
  const [picked, setPicked] = useState<number | null>(null);
  const [words, setWords] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<{ why: string; words?: string } | null>(null);
  const run = async (act: string, args: Record<string, unknown>): Promise<void> => {
    if (busy) return;
    setBusy(true);
    setFailed(null);
    const r = await window.staff.ask(act, args);
    // On success the office takes the card away; until then it can't be pressed twice.
    if (!r.ok) { setFailed({ why: r.why ?? 'no', words: r.words }); setBusy(false); }
  };
  const decide = (choice: NeedChoice): void => { void run('decide', { kind: n.kind, id: n.id, choice, ...(n.body !== undefined && body !== n.body ? { body } : {}), ...(choice === 'changes' ? { note } : {}) }); };
  const title = t(`staff.need.${n.kind}`, { agent: agent.name });
  const off = !here || busy;
  return (
    <section aria-label={title} style={{ ...card, padding: 18, display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <Face agent={agent} size={30} />
        <h2 dir="auto" style={{ flex: 1, minWidth: 0, margin: 0, fontFamily: 'var(--cth-font-ui)', fontSize: 14.5, lineHeight: '20px', fontWeight: 600, overflowWrap: 'anywhere' }}>{title}</h2>
        <span style={hint}>{n.at ? when(n.at) : ''}</span>
      </div>
      {(n.to || n.cc || n.about) && (
        <dl style={{ margin: 0, display: 'grid', gridTemplateColumns: 'auto minmax(0, 1fr)', columnGap: 12, rowGap: 3, fontSize: 13, lineHeight: '19px' }}>
          {n.to && <Row name={t('staff.to')}>{n.to.map((x) => <div key={x}>{x}</div>)}</Row>}
          {n.cc && <Row name={t('staff.cc')}>{n.cc}</Row>}
          {n.kind === 'email' && n.facts?.[0] && <Row name={t('staff.from')}>{n.facts[0]}</Row>}
          {n.about && <Row name={t(n.kind === 'email' ? 'staff.subject' : n.kind === 'question' ? 'staff.card' : 'staff.about')}>{n.about}</Row>}
        </dl>
      )}
      {!!facts.length && <ul style={{ margin: 0, paddingInlineStart: 18, fontSize: 13, lineHeight: '20px', color: 'var(--cth-ink-2)' }}>{facts.map((f) => <li key={f} dir="auto" style={{ overflowWrap: 'anywhere' }}>{f}</li>)}</ul>}
      {n.body !== undefined && <textarea className="cth-input" dir="auto" aria-label={t('staff.message')} value={body} disabled={off} onChange={(e) => setBody(e.target.value)} rows={Math.min(14, Math.max(4, body.split('\n').length + Math.ceil(body.length / 90)))} style={box} />}
      {!!n.files?.length && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {n.files.map((f, i) => (
            <button key={`${i} ${f}`} type="button" disabled={off} title={t('staff.download')} onClick={() => void window.staff.get('attachment', { id: n.id, index: i }).then((r) => { if (!r.ok && r.why !== 'cancelled') setFailed({ why: r.why ?? 'no' }); })}
              style={{ ...plainButton, padding: '4px 10px', borderRadius: 'var(--cth-r-pill)', background: 'var(--cth-neutral-soft)', fontSize: 12.5, lineHeight: '19px', overflowWrap: 'anywhere' }}>{f}</button>
          ))}
        </div>
      )}
      {n.detail && (
        <details>
          <summary style={{ ...hint, cursor: 'pointer' }}>{t('staff.exact')}</summary>
          <pre dir="ltr" style={{ margin: '8px 0 0', padding: 12, maxHeight: 280, overflow: 'auto', borderRadius: 'var(--cth-r-md)', background: 'var(--cth-neutral-soft)', fontFamily: 'var(--cth-font-mono)', fontSize: 12, lineHeight: '18px', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{n.detail}</pre>
        </details>
      )}
      {n.question ? (
        <form style={{ display: 'flex', flexDirection: 'column', gap: 10 }} onSubmit={(e) => { e.preventDefault(); void run('answer', { id: n.id, mark: n.question?.mark, text: words, ...(picked !== null ? { picked } : {}) }); }}>
          <Words text={n.question.q} />
          {n.question.options.length > 0 && (
            <div role="radiogroup" aria-label={title} style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
              {n.question.options.map((o, i) => (
                <label key={i} style={{ display: 'flex', alignItems: 'flex-start', gap: 9, padding: '5px 0', fontSize: 13.5, lineHeight: '20px' }}>
                  <input type="radio" name={n.id} checked={picked === i} disabled={off} onChange={() => setPicked(i)} style={{ accentColor: 'var(--cth-indigo)', marginTop: 4 }} />
                  <span dir="auto" style={{ overflowWrap: 'anywhere' }}>{o}</span>
                </label>
              ))}
            </div>
          )}
          <textarea className="cth-input" dir="auto" rows={2} maxLength={6000} value={words} disabled={off} aria-label={t('staff.answer')} placeholder={t(n.question.options.length ? 'staff.addWords' : 'staff.answer')} onChange={(e) => setWords(e.target.value)} style={box} />
          {failed && <Failed failed={failed} />}
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}><PixelButton type="submit" disabled={off || (picked === null && !words.trim())}>{t('staff.sendAnswer')}</PixelButton></div>
        </form>
      ) : (
        <>
          {noting && <textarea className="cth-input" dir="auto" rows={2} autoFocus maxLength={2000} value={note} disabled={off} aria-label={t('staff.whatChange')} placeholder={t('staff.whatChange')} onChange={(e) => setNote(e.target.value)} style={box} />}
          {failed && <Failed failed={failed} />}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, justifyContent: 'flex-end' }}>
            {noting ? (
              <>
                <PixelButton variant="ghost" disabled={busy} onClick={() => setNoting(false)}>{t('common.cancel')}</PixelButton>
                <PixelButton disabled={off || !note.trim()} onClick={() => decide('changes')}>{t('staff.sendBack')}</PixelButton>
              </>
            ) : (
              <>
                <PixelButton variant="secondary" disabled={off} onClick={() => decide('decline')}>{t('staff.decline')}</PixelButton>
                {n.choices.includes('changes') && <PixelButton variant="secondary" disabled={off} onClick={() => setNoting(true)}>{t('staff.changes')}</PixelButton>}
                <PixelButton disabled={off || (n.body !== undefined && !body.trim())} onClick={() => decide('approve')}>{t(n.kind === 'email' || n.kind === 'whatsapp' ? 'staff.approveSend' : 'staff.approve')}</PixelButton>
              </>
            )}
          </div>
        </>
      )}
    </section>
  );
}

function Row({ name, children }: { name: string; children: React.ReactNode }) {
  return <><dt style={{ color: 'var(--cth-ink-3)' }}>{name}</dt><dd dir="auto" style={{ margin: 0, overflowWrap: 'anywhere' }}>{children}</dd></>;
}
function Failed({ failed }: { failed: { why: string; words?: string } }) {
  const { t } = useTranslation();
  const known = ['away', 'gone', 'money', 'unread', 'runs', 'busy', 'long'].includes(failed.why) ? failed.why : 'failed';
  return <div role="alert" style={problem}>{t(`staff.needFailed.${known}`)}{failed.words ? ` ${failed.words}` : ''}</div>;
}
