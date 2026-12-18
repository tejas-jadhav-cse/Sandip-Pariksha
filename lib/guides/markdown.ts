/**
 * The small Markdown the guides and the privacy notice are written in
 * (Phase 2 §G8, DECISIONS.md D-141).
 *
 * One source per document (docs/guides, docs/privacy), read three ways: on
 * GitHub as Markdown, in the app at /help and /privacy, and as a printable
 * PDF (scripts/guides-pdf.ts). Only what the documents use is supported:
 * headings, paragraphs, lists, a note (`> `), a rule, images on their own
 * line, simple tables, and inline **bold**, *italic*, `code` and [links](…). No HTML
 * passes through.
 */

export type Inline =
  | {kind: 'text'; text: string}
  | {kind: 'bold'; text: string}
  | {kind: 'italic'; text: string}
  | {kind: 'code'; text: string}
  | {kind: 'link'; text: string; href: string};

export type Block =
  | {kind: 'heading'; level: 1 | 2 | 3; text: Inline[]; id: string}
  | {kind: 'paragraph'; text: Inline[]}
  | {kind: 'list'; ordered: boolean; items: Inline[][]}
  | {kind: 'note'; text: Inline[]}
  | {kind: 'image'; alt: string; src: string}
  | {kind: 'table'; head: Inline[][]; rows: Inline[][][]}
  | {kind: 'rule'};

/** `{{name}}` → value; an unknown name is left visible, so a gap is noticed. */
export function fill(source: string, values: Record<string, string | number>): string {
  return source.replace(/\{\{(\w+)\}\}/g, (match, name: string) =>
    name in values ? String(values[name]) : match,
  );
}

export function parseInline(text: string): Inline[] {
  const out: Inline[] = [];
  const pattern = /\*\*(.+?)\*\*|`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\)|\*([^*\s][^*]*?)\*/g;
  let last = 0;
  for (const match of text.matchAll(pattern)) {
    if (match.index! > last) out.push({kind: 'text', text: text.slice(last, match.index)});
    if (match[1] !== undefined) out.push({kind: 'bold', text: match[1]});
    else if (match[2] !== undefined) out.push({kind: 'code', text: match[2]});
    else if (match[3] !== undefined) out.push({kind: 'link', text: match[3], href: match[4]!});
    else out.push({kind: 'italic', text: match[5]!});
    last = match.index! + match[0].length;
  }
  if (last < text.length) out.push({kind: 'text', text: text.slice(last)});
  return out;
}

export function plain(inline: readonly Inline[]): string {
  return inline.map((part) => part.text).join('');
}

/** "Checking Q7 and Q8" → "checking-q7-and-q8", for in-page links. */
export function slug(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .trim()
    .replace(/\s+/g, '-');
}

export function parse(source: string): Block[] {
  const lines = source.replace(/\r\n/g, '\n').split('\n');
  const blocks: Block[] = [];
  let paragraph: string[] = [];
  let list: {ordered: boolean; items: string[]} | null = null;
  let table: string[][] | null = null;
  const cells = (row: string) =>
    row.replace(/^\|/, '').replace(/\|$/, '').split('|').map((cell) => cell.trim());

  const flush = () => {
    if (paragraph.length) blocks.push({kind: 'paragraph', text: parseInline(paragraph.join(' '))});
    paragraph = [];
    if (list) blocks.push({kind: 'list', ordered: list.ordered, items: list.items.map(parseInline)});
    list = null;
    if (table && table.length > 0) {
      const [head, ...rows] = table;
      blocks.push({
        kind: 'table',
        head: head!.map(parseInline),
        rows: rows.map((row) => row.map(parseInline)),
      });
    }
    table = null;
  };

  for (const raw of lines) {
    const line = raw.trimEnd();
    const trimmed = line.trim();

    if (trimmed === '' ) {
      flush();
      continue;
    }
    if (/^<!--.*-->$/.test(trimmed)) continue;

    if (trimmed.startsWith('|')) {
      if (!table) flush();
      // The |---|---| line under the header carries no content.
      if (!/^\|[\s:|-]+\|$/.test(trimmed)) (table ??= []).push(cells(trimmed));
      else table ??= [];
      continue;
    }
    if (table) flush();

    const heading = /^(#{1,3})\s+(.*)$/.exec(trimmed);
    if (heading) {
      flush();
      const text = parseInline(heading[2]!);
      blocks.push({kind: 'heading', level: heading[1]!.length as 1 | 2 | 3, text, id: slug(plain(text))});
      continue;
    }
    if (/^(-{3,}|\*{3,})$/.test(trimmed)) {
      flush();
      blocks.push({kind: 'rule'});
      continue;
    }
    const image = /^!\[([^\]]*)\]\(([^)\s]+)\)$/.exec(trimmed);
    if (image) {
      flush();
      blocks.push({kind: 'image', alt: image[1]!, src: image[2]!});
      continue;
    }
    if (trimmed.startsWith('> ')) {
      flush();
      blocks.push({kind: 'note', text: parseInline(trimmed.slice(2))});
      continue;
    }
    const item = /^(\d+\.|[-*])\s+(.*)$/.exec(trimmed);
    if (item && !/^\s{2,}/.test(raw)) {
      const ordered = /\d/.test(item[1]!);
      if (paragraph.length || (list && list.ordered !== ordered)) flush();
      list ??= {ordered, items: []};
      list.items.push(item[2]!);
      continue;
    }
    // An indented line continues the list item above it.
    if (list && /^\s{2,}/.test(raw)) {
      list.items[list.items.length - 1] += ` ${trimmed}`;
      continue;
    }
    if (list) flush();
    paragraph.push(trimmed);
  }
  flush();
  return blocks;
}

/** An image path as written for GitHub (…/public/guides/x.jpg) → as the app serves it (/guides/x.jpg). */
export function publicSrc(src: string): string {
  const at = src.indexOf('public/');
  return at >= 0 ? `/${src.slice(at + 'public/'.length)}` : src;
}

// --- HTML, for the printable PDF ----------------------------------------------------

const escape = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function inlineHtml(inline: readonly Inline[]): string {
  return inline
    .map((part) => {
      switch (part.kind) {
        case 'bold':
          return `<strong>${escape(part.text)}</strong>`;
        case 'italic':
          return `<em>${escape(part.text)}</em>`;
        case 'code':
          return `<code>${escape(part.text)}</code>`;
        case 'link':
          return `<a href="${escape(part.href)}">${escape(part.text)}</a>`;
        default:
          return escape(part.text);
      }
    })
    .join('');
}

/** Blocks → HTML. `imageSrc` turns a written path into what the page can load. */
export function toHtml(blocks: readonly Block[], imageSrc: (src: string) => string = publicSrc): string {
  return blocks
    .map((block) => {
      switch (block.kind) {
        case 'heading':
          return `<h${block.level} id="${block.id}">${inlineHtml(block.text)}</h${block.level}>`;
        case 'paragraph':
          return `<p>${inlineHtml(block.text)}</p>`;
        case 'list': {
          const tag = block.ordered ? 'ol' : 'ul';
          return `<${tag}>${block.items.map((item) => `<li>${inlineHtml(item)}</li>`).join('')}</${tag}>`;
        }
        case 'note':
          return `<aside>${inlineHtml(block.text)}</aside>`;
        case 'image':
          return `<figure><img src="${escape(imageSrc(block.src))}" alt="${escape(block.alt)}"><figcaption>${escape(block.alt)}</figcaption></figure>`;
        case 'table':
          return `<table><thead><tr>${block.head.map((cell) => `<th>${inlineHtml(cell)}</th>`).join('')}</tr></thead><tbody>${block.rows.map((row) => `<tr>${row.map((cell) => `<td>${inlineHtml(cell)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
        case 'rule':
          return '<hr>';
      }
    })
    .join('\n');
}
