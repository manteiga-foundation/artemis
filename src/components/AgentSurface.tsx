import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Animated, Animator, FrameKranox, Text } from '@arwes/react';
import { useStore } from '../store';
import { askAgent, resetAgent } from '../agent-session';
import { useIlluminator } from '../hooks';
import { useSfx } from '../sfx';
import { GiAnticlockwiseRotation, GiBowArrow } from 'react-icons/gi';
import { AgentWords } from './AgentWords';

/** Her mark at the head of each reply (Hermes puts its caduceus there): the bow and arrow of A. */
const AgentGlyph = GiBowArrow;

/**
 * Her conversation panel (P): Artemis's own agent, Hermes Agent under her name, beside the
 * operator. A column over the right of the stage in her purple, from the address strip down to the
 * bottom panels: what she says, streamed, with what she is doing (her tools) as she does it, and
 * the field to ask her. Without her it says she is not connected and how to set her up.
 */
export function AgentSurface() {
  const panelRef = useRef<HTMLDivElement>(null);
  const logRef = useRef<HTMLDivElement>(null);
  const link = useStore((s) => s.agentLink);
  const turns = useStore((s) => s.agentTurns);
  const panelsHidden = useStore((s) => s.panelsHidden);
  const [draft, setDraft] = useState('');
  const play = useSfx();
  useIlluminator(panelRef);
  const busy = turns.some((t) => t.pending);
  const connected = link.connected === true;

  // Stop just above the bottom panels, as the other panels over the stage do.
  useLayoutEffect(() => {
    const el = panelRef.current;
    const bottom = document.querySelector<HTMLElement>('.hud-bottom');
    if (!el || !bottom) return;
    const fit = () => {
      const top = bottom.getBoundingClientRect().top;
      el.style.bottom = panelsHidden || top <= 0 ? '14px' : `${Math.round(window.innerHeight - top + 14)}px`;
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(bottom);
    window.addEventListener('resize', fit);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', fit);
    };
  }, [panelsHidden]);

  // Her latest words stay in view as they arrive.
  useEffect(() => {
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [turns]);

  const send = () => {
    if (!draft.trim() || busy || !connected) return;
    void askAgent(draft);
    setDraft('');
    play('click');
  };

  return (
    <Animator>
      <Animated elementRef={panelRef} className="panel agent-surface" role="dialog" aria-label="Artemis" animated={['fade', ['x', 14, 0]]}>
        <Animator>
          <FrameKranox className="frame" strokeWidth={1.5} squareSize={12} smallLineLength={12} largeLineLength={48} />
        </Animator>
        <header className="agent-head">
          <Text as="h2" className="agent-title" manager="decipher" fixed>
            Artemis
          </Text>
          <span className={`agent-link${connected ? ' is-on' : ''}`}>{link.connected === null ? 'Calling' : connected ? 'Connected' : 'Not connected'}</span>
          <button
            type="button"
            className="agent-reset"
            aria-label="Reset conversation"
            title="Reset conversation"
            disabled={!turns.length}
            onClick={() => {
              resetAgent();
              play('click');
            }}
          >
            <GiAnticlockwiseRotation aria-hidden />
            <span>Reset</span>
          </button>
        </header>
        <div className="agent-log" ref={logRef} aria-live="polite">
          {link.connected === false && (
            <div className="agent-offline">
              <p>She is not connected.</p>
              {link.setup && <p className="agent-setup">{link.setup}</p>}
            </div>
          )}
          {connected && !turns.length && <p className="agent-hello">Ask her about the application: its pages, its flows, what a request carried.</p>}
          {turns.map((t, i) =>
            t.role === 'user' ? (
              <p key={i} className="agent-turn is-operator">
                {t.text}
              </p>
            ) : (
              <div key={i} className={`agent-turn is-hers${t.pending ? ' is-pending' : ''}`}>
                {/* As Hermes heads its replies (a rule, its mark and name, the words, a rule), in her colour. */}
                <p className="agent-says">
                  <AgentGlyph className="agent-glyph" aria-hidden />
                  <span className="agent-name">Artemis</span>
                </p>
                {t.tools.length > 0 && (
                  <ul className="agent-tools">
                    {t.tools.map((tool) => (
                      <li key={tool.id} className={`agent-tool${tool.status === 'running' ? ' is-running' : ' is-done'}`}>
                        {tool.label}
                      </li>
                    ))}
                  </ul>
                )}
                {t.text.trim() && <AgentWords text={t.text.trim()} />}
                {t.error && <p className="agent-error">{t.error}</p>}
              </div>
            )
          )}
        </div>
        <form
          className="agent-ask"
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
        >
          <textarea
            aria-label="Ask Artemis"
            placeholder={connected ? 'Ask Artemis' : 'Not connected'}
            rows={2}
            spellCheck={false}
            disabled={!connected}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                send();
              }
            }}
          />
          <button type="submit" className="agent-send" disabled={!connected || busy || !draft.trim()}>
            Send
          </button>
        </form>
      </Animated>
    </Animator>
  );
}
