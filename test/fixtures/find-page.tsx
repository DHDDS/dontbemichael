// The page for find-box.electron.test.cjs: the search box over a real page, and
// the email marking with the browser's own parser.
import { useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import '@/i18n';
import '@/design/tokens.css';
import '@/design/global.css';
import { FindBox, useFindKeys } from '@/components/FindBox';
import { useFindInPage } from '@/components/findInPage';
import { markEmail } from '@/components/emailFind';
import { EmailTabView } from '@/components/EmailTabView';
import { buildEmailFrame } from '@shared/emailFrame';

const cth = (window as unknown as { cth: Record<string, unknown> }).cth;
let setRows: (n: number) => void = () => undefined;
let unmount: () => void = () => undefined;

function Page() {
  const [words, setWords] = useState('');
  const [rows, set] = useState(120);
  const page = useRef<HTMLDivElement>(null);
  const { found, step } = useFindInPage(page, words);
  useFindKeys();
  setRows = set;
  return (
    <div>
      <FindBox label="Find in file" found={found} onWords={setWords} onStep={step} />
      <input id="other" />
      <div ref={page} id="page" style={{ height: 300, width: 500, overflow: 'auto' }}>
        <table><tbody>{Array.from({ length: rows }, (_, i) => (
          <tr key={i}><td>Row {i}</td><td>the <strong>Office</strong> suite</td><td>{i},500.00</td></tr>
        ))}</tbody></table>
        <p data-find="skip">Showing the Office suite</p>
      </div>
    </div>
  );
}
const root = createRoot(document.getElementById('root')!);
flushSync(() => root.render(<Page />));
unmount = () => root.unmount();

const marks = (name: string): Range[] => Array.from((CSS.highlights.get(name) ?? []) as Iterable<Range>);
const mail = (html: string | null, words: string, text = '', locked = false) => markEmail(buildEmailFrame({ html, text, inline: {}, pictures: null, locked }), words);

(window as unknown as { find: unknown }).find = {
  rows: (n: number) => setRows(n),
  close: () => unmount(),
  /** The real email tab, with main's answer given here. */
  email: (html: string) => {
    cth.mailOriginal = () => Promise.resolve({ ok: true, gmailUrl: null, email: { mailboxAddress: 'shop@example.com', fromName: 'A supplier', fromAddress: 'a@example.com', to: '', cc: '', subject: 'Invoice', date: '', html, text: '', attachments: [], inline: {}, large: false } });
    const el = document.createElement('div');
    el.style.cssText = 'display:flex;width:700px;height:600px';
    document.body.append(el);
    const tab = { id: 'email:m-1/a', title: 'Invoice', kind: 'email' as const, email: { mailbox: 'm-1', messageId: '<a@example.com>' }, who: {}, openedAt: 1 };
    function Tab() { useFindKeys(); return <EmailTabView tab={tab} />; }
    createRoot(el).render(<Tab />);
  },
  key: (command: string, pressed: boolean) => (window as unknown as { onFind: (c: string, p: boolean) => void }).onFind(command, pressed),
  state: () => {
    const page = document.getElementById('page');
    const now = marks('cth-find-now')[0];
    const r = now?.getBoundingClientRect();
    const b = page?.getBoundingClientRect();
    return {
      says: document.querySelector('.cth-find-count')?.textContent ?? null,
      typed: (document.querySelector('[data-find-box]') as HTMLInputElement | null)?.value ?? null,
      marked: marks('cth-find').length, now: now?.toString() ?? null, row: now?.startContainer.parentElement?.closest('tr')?.firstElementChild?.textContent ?? null,
      inView: !!r && !!b && r.top >= b.top && r.bottom <= b.bottom, scroll: page?.scrollTop ?? null,
      html: page?.innerHTML.includes('mark') ?? null, focus: (document.activeElement as HTMLElement | null)?.dataset?.findBox ?? document.activeElement?.id ?? ''
    };
  },
  mail: (html: string | null, words: string, text?: string, locked?: boolean) => {
    const m = mail(html, words, text, locked);
    return m && { doc: m.doc, count: m.count, more: m.more, first: m.target(0), off: m.off };
  },
  /** An email that hides a great many of the same word. */
  flood: (n: number) => {
    const html = `<style>.x{display:none}</style><p>rent</p><div class="x">${'rent '.repeat(n)}</div>`;
    const m = mail(html, 'rent');
    return m && { count: m.count, more: m.more, grew: m.doc.length - html.length };
  },
};
