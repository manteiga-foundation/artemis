// When she is in the browser. Her stream says when each of her tools starts and ends (Hermes'
// `hermes.tool.progress`: the tool's name, `running`, then `completed`); her browser tools
// (browser_exec, browser_cdp, browser_dialog, ...) are her hands in the owned browser. The console
// keeps those spans, and a page whose visit starts inside one is hers in the cosmos
// (src/site-model.ts). Pure.
import type { AgentTurn } from './agent-chat';

/** [from, until]; until is null while she is still in the browser. Milliseconds since the epoch. */
export type Span = [number, number | null];

/** The recorder's events reach the console a moment after the page moved: this much after a span still counts. */
export const GRACE_MS = 2000;
/** A visit reported a moment before the console saw her tool start (clock and batching jitter). */
const EARLY_MS = 250;
const KEEP = 200;

export const BROWSER_TOOL = /^browser/;

/** Is one of her browser tools running in this conversation right now? */
export const browsing = (turns: AgentTurn[]): boolean =>
  turns.some((t) => t.role === 'artemis' && t.tools.some((x) => BROWSER_TOOL.test(x.tool) && x.status === 'running'));

/** The spans after her state at `now`: a span opens when she starts browsing and closes when she stops. */
export function nextSpans(spans: Span[], on: boolean, now: number): Span[] {
  const last = spans[spans.length - 1];
  const open = last !== undefined && last[1] === null;
  if (on === open) return spans;
  if (on) return [...spans, [now, null] as Span].slice(-KEEP);
  return [...spans.slice(0, -1), [last![0], now] as Span];
}

/** Was she in the browser at `t`? */
export const hersAt = (spans: Span[], t: number, now: number): boolean =>
  spans.some(([from, until]) => t >= from - EARLY_MS && t <= (until ?? now) + GRACE_MS);
