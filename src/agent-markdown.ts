// Her words as Markdown, parsed into a small tree that the panel draws with React elements
// (src/components/AgentWords.tsx). Never HTML: anything she quotes from a site stays text. Pure and
// forgiving, because a reply is parsed again with every piece that streams in: an open code fence
// runs to the end, and an unclosed ** or ` is shown as written.

export type Inline =
  | { t: 'text'; v: string }
  | { t: 'br' }
  | { t: 'strong'; c: Inline[] }
  | { t: 'em'; c: Inline[] }
  | { t: 'code'; v: string }
  | { t: 'link'; href: string; c: Inline[] };

export interface ListItem {
  c: Inline[];
  children: Block[];
}

export type Align = 'left' | 'center' | 'right';

export type Block =
  | { t: 'para'; c: Inline[] }
  | { t: 'heading'; level: 1 | 2 | 3; c: Inline[] }
  | { t: 'list'; ordered: boolean; start: number; items: ListItem[] }
  | { t: 'code'; lang: string; v: string; open: boolean }
  | { t: 'quote'; c: Block[] }
  | { t: 'rule' }
  | { t: 'table'; align: Align[]; head: Inline[][]; rows: Inline[][][] };

const FENCE = /^\s{0,3}(`{3,}|~{3,})\s*([\w+#.-]*)\s*$/;
const HEADING = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/;
const RULE = /^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/;
const QUOTE = /^\s{0,3}>\s?/;
const MARKER = /^(\s*)([-*+]|(\d{1,9})[.)])\s+(.*)$/;
const TABLE_SEP = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;

const indentOf = (line: string) => (/^\s*/.exec(line)?.[0] ?? '').replace(/\t/g, '    ').length;
const blank = (line: string | undefined) => line === undefined || line.trim() === '';
const isTableStart = (line: string, next: string | undefined) => line.includes('|') && next !== undefined && next.includes('-') && TABLE_SEP.test(next);
const isBlockStart = (line: string, next: string | undefined) =>
  FENCE.test(line) || HEADING.test(line) || RULE.test(line) || QUOTE.test(line) || MARKER.test(line) || isTableStart(line, next);

const cells = (line: string): string[] => {
  let s = line.trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1);
  return s.split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));
};

export function parseMarkdown(source: string): Block[] {
  return blocks(source.replace(/\r\n?/g, '\n').split('\n'));
}

function blocks(lines: string[]): Block[] {
  const out: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (blank(line)) {
      i++;
      continue;
    }
    const fence = FENCE.exec(line);
    if (fence) {
      const mark = fence[1];
      const body: string[] = [];
      i++;
      while (i < lines.length && !(lines[i].trim().startsWith(mark[0].repeat(3)) && lines[i].trim().replace(new RegExp(`^\\${mark[0]}+`), '').trim() === '')) body.push(lines[i++]);
      const open = i >= lines.length;
      if (!open) i++;
      out.push({ t: 'code', lang: fence[2] ?? '', v: body.join('\n'), open });
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading) {
      out.push({ t: 'heading', level: Math.min(heading[1].length, 3) as 1 | 2 | 3, c: parseInline(heading[2]) });
      i++;
      continue;
    }
    if (RULE.test(line)) {
      out.push({ t: 'rule' });
      i++;
      continue;
    }
    if (QUOTE.test(line)) {
      const body: string[] = [];
      while (i < lines.length && QUOTE.test(lines[i])) body.push(lines[i++].replace(QUOTE, ''));
      out.push({ t: 'quote', c: blocks(body) });
      continue;
    }
    if (isTableStart(line, lines[i + 1])) {
      const head = cells(line);
      const align: Align[] = cells(lines[i + 1]).map((c) => (c.startsWith(':') && c.endsWith(':') ? 'center' : c.endsWith(':') ? 'right' : 'left'));
      i += 2;
      const rows: Inline[][][] = [];
      while (i < lines.length && !blank(lines[i]) && lines[i].includes('|')) {
        const row = cells(lines[i++]);
        rows.push(head.map((_, k) => parseInline(row[k] ?? '')));
      }
      out.push({ t: 'table', align: head.map((_, k) => align[k] ?? 'left'), head: head.map((h) => parseInline(h)), rows });
      continue;
    }
    if (MARKER.test(line)) {
      i = list(lines, i, out);
      continue;
    }
    const para: string[] = [];
    while (i < lines.length && !blank(lines[i]) && (para.length === 0 || !isBlockStart(lines[i], lines[i + 1]))) para.push(lines[i++].trim());
    out.push({ t: 'para', c: parseInline(para.join('\n')) });
  }
  return out;
}

/** A list from line i; returns the line after it. Items at the first item's indent, one level nested deeper. */
function list(lines: string[], i: number, out: Block[]): number {
  const first = MARKER.exec(lines[i])!;
  const base = indentOf(lines[i]);
  const ordered = first[3] !== undefined;
  const items: { text: string[]; nested: string[] }[] = [];
  while (i < lines.length) {
    const line = lines[i];
    if (blank(line)) {
      // A blank line ends the list unless the next item of the same kind follows.
      let j = i + 1;
      while (j < lines.length && blank(lines[j])) j++;
      const m = j < lines.length ? MARKER.exec(lines[j]) : null;
      if (m && Math.abs(indentOf(lines[j]) - base) < 2 && (m[3] !== undefined) === ordered) {
        i = j;
        continue;
      }
      break;
    }
    const m = MARKER.exec(line);
    const indent = indentOf(line);
    if (m && indent < base + 2) {
      if ((m[3] !== undefined) !== ordered || indent < base - 1) break;
      items.push({ text: [m[4]], nested: [] });
      i++;
      continue;
    }
    const item = items[items.length - 1];
    if (m && indent >= base + 2) {
      // A nested list: its lines, dedented, until something comes back to this level.
      while (i < lines.length && !blank(lines[i]) && indentOf(lines[i]) >= base + 2) item.nested.push(lines[i++].slice(Math.min(indentOf(lines[i - 1]), base + 2)));
      continue;
    }
    if (!m && !isBlockStart(line.trim(), lines[i + 1])) {
      // A continuation line (indented, or lazy) belongs to the current item.
      if (item.nested.length) item.nested.push(line.trim());
      else item.text.push(line.trim());
      i++;
      continue;
    }
    break;
  }
  out.push({
    t: 'list',
    ordered,
    start: ordered ? Number(first[3]) : 1,
    items: items.map((it) => ({ c: parseInline(it.text.join('\n')), children: it.nested.length ? blocks(it.nested) : [] }))
  });
  return i;
}

const WORD = /[\p{L}\p{N}]/u;
const URL_AT = /^https?:\/\/[^\s<>()[\]"'`]+(?:\([^\s<>()]*\)[^\s<>()[\]"'`]*)*/;
const LINK_AT = /^\[([^\]\n]+)\]\(((?:[^()\s]|\([^()\s]*\))+)\)/;

export function parseInline(source: string): Inline[] {
  const out: Inline[] = [];
  const push = (n: Inline) => {
    const last = out[out.length - 1];
    if (n.t === 'text' && last?.t === 'text') last.v += n.v;
    else out.push(n);
  };
  let i = 0;
  while (i < source.length) {
    const ch = source[i];
    const prev = source[i - 1];
    const rest = source.slice(i);
    if (ch === '\n') {
      out.push({ t: 'br' });
      i++;
      continue;
    }
    if (ch === '`') {
      const run = /^`+/.exec(rest)![0];
      const end = source.indexOf(run, i + run.length);
      if (end > i) {
        push({ t: 'code', v: source.slice(i + run.length, end).replace(/^ (.+) $/, '$1') });
        i = end + run.length;
      } else {
        push({ t: 'text', v: run });
        i += run.length;
      }
      continue;
    }
    if (ch === '*' || ch === '_') {
      const double = source[i + 1] === ch;
      const mark = double ? ch + ch : ch;
      const opens = !(ch === '_' && prev !== undefined && WORD.test(prev)) && !/\s/.test(source[i + mark.length] ?? ' ');
      let end = -1;
      if (opens) {
        for (let j = i + mark.length; j < source.length; j++) {
          j = source.indexOf(mark, j);
          if (j < 0) break;
          const inner = source[j - 1];
          const after = source[j + mark.length];
          const doubled = !double && source[j + 1] === ch;
          if (inner !== undefined && !/\s/.test(inner) && !(ch === '_' && after !== undefined && WORD.test(after)) && !doubled && j > i + mark.length) {
            end = j;
            break;
          }
          if (doubled) j++;
        }
      }
      if (end > 0) {
        push({ t: double ? 'strong' : 'em', c: parseInline(source.slice(i + mark.length, end)) });
        i = end + mark.length;
      } else {
        push({ t: 'text', v: mark });
        i += mark.length;
      }
      continue;
    }
    if (ch === '[') {
      const m = LINK_AT.exec(rest);
      if (m) {
        const label = parseInline(m[1]);
        if (/^https?:\/\//i.test(m[2])) push({ t: 'link', href: m[2], c: label });
        else for (const n of label) push(n);
        i += m[0].length;
        continue;
      }
    }
    if ((ch === 'h' || ch === 'H') && !(prev !== undefined && WORD.test(prev))) {
      const m = URL_AT.exec(rest);
      if (m) {
        const href = m[0].replace(/[.,;:!?]+$/, '');
        push({ t: 'link', href, c: [{ t: 'text', v: href }] });
        i += href.length;
        continue;
      }
    }
    push({ t: 'text', v: ch });
    i++;
  }
  return out;
}
