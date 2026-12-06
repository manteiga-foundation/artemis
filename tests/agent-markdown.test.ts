import { describe, expect, test } from 'bun:test';
import { parseMarkdown, parseInline, type Block } from '../src/agent-markdown';

// Her words as Markdown: parsed into a small tree the panel draws with React elements, never into
// HTML, so nothing she quotes from a site can become markup. Pure, and tolerant of a reply that is
// still streaming (an open fence, a ** not yet closed).

const text = (v: string) => ({ t: 'text', v });

describe('her words as Markdown: blocks', () => {
  test('paragraphs split on blank lines; a single newline is a line break', () => {
    expect(parseMarkdown('One line\nand the next.\n\nA second paragraph.')).toEqual([
      { t: 'para', c: [text('One line'), { t: 'br' }, text('and the next.')] },
      { t: 'para', c: [text('A second paragraph.')] }
    ]);
  });

  test('headings: #, ## and ###; deeper ones read as the third level', () => {
    expect(parseMarkdown('# Pages\n## Flows\n### Requests\n#### Bodies')).toEqual([
      { t: 'heading', level: 1, c: [text('Pages')] },
      { t: 'heading', level: 2, c: [text('Flows')] },
      { t: 'heading', level: 3, c: [text('Requests')] },
      { t: 'heading', level: 3, c: [text('Bodies')] }
    ]);
  });

  test('lists: bullets (- * +), numbered from where she starts, a continuation line, one list nested by indentation', () => {
    const blocks = parseMarkdown('- Home\n* About\n  the company\n+ Pricing\n  - Pro\n  - Team\n\n3. third\n4. fourth');
    expect(blocks[0]).toEqual({
      t: 'list',
      ordered: false,
      start: 1,
      items: [
        { c: [text('Home')], children: [] },
        { c: [text('About'), { t: 'br' }, text('the company')], children: [] },
        {
          c: [text('Pricing')],
          children: [{ t: 'list', ordered: false, start: 1, items: [{ c: [text('Pro')], children: [] }, { c: [text('Team')], children: [] }] }]
        }
      ]
    });
    expect(blocks[1]).toEqual({ t: 'list', ordered: true, start: 3, items: [{ c: [text('third')], children: [] }, { c: [text('fourth')], children: [] }] });
  });

  test('a code fence keeps its language and its text as written; while streaming, an open fence runs to the end', () => {
    expect(parseMarkdown('```sql\nselect * from visits;\n  -- indented\n```\nafter')).toEqual([
      { t: 'code', lang: 'sql', v: 'select * from visits;\n  -- indented', open: false },
      { t: 'para', c: [text('after')] }
    ]);
    expect(parseMarkdown('```\nGET /api/pla')).toEqual([{ t: 'code', lang: '', v: 'GET /api/pla', open: true }]);
  });

  test('a quote, a rule, and a small table with its header', () => {
    const blocks = parseMarkdown('> The site says so.\n> Twice.\n\n---\n\n| Page | Status |\n|---|--:|\n| /about | 200 |\n| /login | 403 |');
    expect(blocks[0]).toEqual({ t: 'quote', c: [{ t: 'para', c: [text('The site says so.'), { t: 'br' }, text('Twice.')] }] });
    expect(blocks[1]).toEqual({ t: 'rule' });
    expect(blocks[2]).toEqual({
      t: 'table',
      align: ['left', 'right'],
      head: [[text('Page')], [text('Status')]],
      rows: [
        [[text('/about')], [text('200')]],
        [[text('/login')], [text('403')]]
      ]
    });
  });

  test('markup stays text: whatever she quotes from a site is never HTML', () => {
    const blocks = parseMarkdown('<img src=x onerror=alert(1)> and <script>steal()</script>');
    expect(blocks).toEqual([{ t: 'para', c: [text('<img src=x onerror=alert(1)> and <script>steal()</script>')] }]);
  });
});

describe('her words as Markdown: inline', () => {
  test('strong, emphasis and code; code is literal', () => {
    expect(parseInline('a **bold** and *soft* and `**not bold**`')).toEqual([
      text('a '),
      { t: 'strong', c: [text('bold')] },
      text(' and '),
      { t: 'em', c: [text('soft')] },
      text(' and '),
      { t: 'code', v: '**not bold**' }
    ]);
    expect(parseInline('__strong__ _em_')).toEqual([{ t: 'strong', c: [text('strong')] }, text(' '), { t: 'em', c: [text('em')] }]);
  });

  test('underscores inside words stay (snake_case, res_body_hash)', () => {
    expect(parseInline('the res_body_hash column')).toEqual([text('the res_body_hash column')]);
  });

  test('links keep their address only when it is http(s); bare addresses are links too', () => {
    expect(parseInline('see [the about page](https://shop.example/about) or https://shop.example/login.')).toEqual([
      text('see '),
      { t: 'link', href: 'https://shop.example/about', c: [text('the about page')] },
      text(' or '),
      { t: 'link', href: 'https://shop.example/login', c: [text('https://shop.example/login')] },
      text('.')
    ]);
    expect(parseInline('[run me](javascript:alert(1))')).toEqual([text('run me')]);
  });

  test('while streaming, an unclosed marker is plain text', () => {
    expect(parseInline('a **bol')).toEqual([text('a **bol')]);
    expect(parseInline('a `cod')).toEqual([text('a `cod')]);
  });
});

test('every prefix of a streaming reply, and noise, parses without throwing', () => {
  const reply = '## Flows\n\nThe **sign-in** flow:\n\n1. `GET /login`\n2. [post](https://shop.example/x) the form\n   - _remember me_\n\n```http\nPOST /login\n```\n\n| a | b |\n|:-:|---|\n| 1 | 2 |\n\n> done';
  for (let n = 0; n <= reply.length; n++) expect(() => parseMarkdown(reply.slice(0, n))).not.toThrow();
  const alphabet = '*_`[]()#>-|:\n 1.ahttps/';
  let seed = 7;
  const rand = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  for (let k = 0; k < 400; k++) {
    const s = Array.from({ length: 60 }, () => alphabet[Math.floor(rand() * alphabet.length)]).join('');
    expect(() => parseMarkdown(s)).not.toThrow();
  }
});

test('every block kind is one the panel draws', () => {
  const kinds = new Set<Block['t']>(['para', 'heading', 'list', 'code', 'quote', 'rule', 'table']);
  const all = parseMarkdown('# h\n\np\n\n- l\n\n```\nc\n```\n\n> q\n\n---\n\n| a |\n|---|\n| b |');
  expect(new Set(all.map((b) => b.t))).toEqual(kinds);
});
