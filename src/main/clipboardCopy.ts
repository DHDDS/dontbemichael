/**
 * The file tab's Copy (docs/designs/copy-document.md): a document goes on the
 * clipboard as formatted HTML and clean text in one write, so Gmail or Docs
 * keep the formatting and a plain box gets the words; a picture goes on as a
 * picture. Electron's clipboard and nativeImage are passed in, so tests drive
 * these with fakes.
 */

export type CopyResult = { ok: true } | { ok: false; error: string };

type Parts = Record<string, string | Blob>;

/** Electron's clipboard and its ClipboardItem, since Electron 44. */
export interface RichClipboard<Item> { write(items: Item[]): Promise<void> }
export type ItemMaker<Item> = new (parts: Parts) => Item;

export interface ReadClipboard {
  read(): Promise<Array<{ types: string[]; getType(type: string): Promise<unknown> }>>;
}

export interface ImageMaker {
  createFromBuffer(buffer: Buffer): { isEmpty(): boolean; toPNG(): Buffer };
}

const fail = (error: unknown): CopyResult => ({ ok: false, error: error instanceof Error ? error.message : String(error) });

/** Text, and HTML when given, in one clipboard write. */
export async function copyRich<Item>(clipboard: RichClipboard<Item>, Item: ItemMaker<Item>, input: unknown): Promise<CopyResult> {
  const { text, html } = (input ?? {}) as { text?: unknown; html?: unknown };
  if (typeof text !== 'string') return { ok: false, error: 'invalid text' };
  if (html !== undefined && typeof html !== 'string') return { ok: false, error: 'invalid html' };
  if (!text && !html) return { ok: false, error: 'nothing to copy' };
  try {
    // The charset keeps accented and non Latin words intact where a paste
    // target reads the HTML flavor without assuming UTF-8.
    await clipboard.write([new Item(html ? { 'text/plain': text, 'text/html': `<meta charset="utf-8">${html}` } : { 'text/plain': text })]);
    return { ok: true };
  } catch (e) { return fail(e); }
}

/** A PNG the renderer drew from the picture it shows. */
export async function copyImage<Item>(clipboard: RichClipboard<Item>, Item: ItemMaker<Item>, nativeImage: ImageMaker, bytes: unknown): Promise<CopyResult> {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength === 0) return { ok: false, error: 'invalid image' };
  try {
    const image = nativeImage.createFromBuffer(Buffer.from(bytes));
    if (image.isEmpty()) return { ok: false, error: 'unreadable image' };
    await clipboard.write([new Item({ 'image/png': new Blob([new Uint8Array(image.toPNG())], { type: 'image/png' }) })]);
    return { ok: true };
  } catch (e) { return fail(e); }
}

/** The picture on the clipboard as PNG bytes, or null when there is none. */
export async function clipboardPng(clipboard: ReadClipboard, nativeImage: ImageMaker): Promise<Buffer | null> {
  for (const item of await clipboard.read()) {
    const type = item.types.includes('image/png') ? 'image/png' : item.types.find((t) => t.startsWith('image/'));
    if (!type) continue;
    const blob = await item.getType(type);
    if (!(blob instanceof Blob)) continue;
    const image = nativeImage.createFromBuffer(Buffer.from(await blob.arrayBuffer()));
    if (!image.isEmpty()) return image.toPNG();
  }
  return null;
}
