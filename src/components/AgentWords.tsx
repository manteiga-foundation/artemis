import { Fragment, useMemo, type ReactNode } from 'react';
import { parseMarkdown, type Block, type Inline } from '../agent-markdown';

/**
 * Her words, drawn from Markdown (src/agent-markdown.ts) as React elements: React escapes every
 * string, so nothing she quotes from a site becomes markup. Links are shown, not followed: a link
 * in the console would navigate the console itself, and opening one in the website is a decision
 * for later. The look is the panel's, in her colour (styles.css, "Her words").
 */
export function AgentWords({ text }: { text: string }) {
  const blocks = useMemo(() => parseMarkdown(text), [text]);
  return <div className="agent-words">{blocks.map((b, i) => block(b, i))}</div>;
}

function inline(nodes: Inline[]): ReactNode[] {
  return nodes.map((n, i) => {
    switch (n.t) {
      case 'text':
        return <Fragment key={i}>{n.v}</Fragment>;
      case 'br':
        return <br key={i} />;
      case 'strong':
        return <strong key={i}>{inline(n.c)}</strong>;
      case 'em':
        return <em key={i}>{inline(n.c)}</em>;
      case 'code':
        return <code key={i}>{n.v}</code>;
      case 'link':
        return (
          <span key={i} className="md-link" title={n.href} data-href={n.href}>
            {inline(n.c)}
          </span>
        );
    }
  });
}

function block(b: Block, key: number): ReactNode {
  switch (b.t) {
    case 'para':
      return <p key={key}>{inline(b.c)}</p>;
    case 'heading': {
      const Tag = (['h3', 'h4', 'h5'] as const)[b.level - 1];
      return (
        <Tag key={key} className={`md-h md-h${b.level}`}>
          {inline(b.c)}
        </Tag>
      );
    }
    case 'list': {
      const items = b.items.map((it, i) => (
        <li key={i}>
          {inline(it.c)}
          {it.children.map((c, k) => block(c, k))}
        </li>
      ));
      return b.ordered ? (
        <ol key={key} start={b.start}>
          {items}
        </ol>
      ) : (
        <ul key={key}>{items}</ul>
      );
    }
    case 'code':
      return (
        <pre key={key} className={b.open ? 'is-open' : undefined} data-lang={b.lang || undefined}>
          <code>{b.v}</code>
        </pre>
      );
    case 'quote':
      return <blockquote key={key}>{b.c.map((c, k) => block(c, k))}</blockquote>;
    case 'rule':
      return <hr key={key} />;
    case 'table':
      return (
        <div key={key} className="md-table">
          <table>
            <thead>
              <tr>
                {b.head.map((h, k) => (
                  <th key={k} style={{ textAlign: b.align[k] }}>
                    {inline(h)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {b.rows.map((r, j) => (
                <tr key={j}>
                  {r.map((c, k) => (
                    <td key={k} style={{ textAlign: b.align[k] }}>
                      {inline(c)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
  }
}
