import { createRoot } from 'react-dom/client';
import '@fontsource/titillium-web/300.css';
import '@fontsource/titillium-web/400.css';
import '@fontsource/titillium-web/600.css';
import '@fontsource/titillium-web/700.css';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/500.css';
import './styles.css';
import { App } from './App';
import { DebugPage } from './debug/DebugPage';
import { getState, setState, subscribe } from './store';
import { readConversation, writeConversation } from './agent-memory';
import { openAgentPanel } from './agent-session';
import { readResume } from './resume';
import { engageConsole } from './session';
import { inShell } from './shell';
import { controller } from './graph/controller';

// Development only: expose the live store to browser tests and screenshot scripts. Importing
// `/src/store.ts` from outside would create a second instance once Vite has HMR history.
if (import.meta.env.DEV) (window as unknown as { __artemis: typeof getState }).__artemis = getState;
// The cosmos's node names, for tests and scripts (the recorded cosmos is not in the store).
if (import.meta.env.DEV) (window as unknown as { __artemisNodes: () => string[] }).__artemisNodes = () => controller.data.meta.map((m) => m.id);
if (import.meta.env.DEV) (window as unknown as { __artemisPositions: () => number[] }).__artemisPositions = () => controller.nodePositions();

// /debug is a page of its own for trying things in isolation (sounds first).
const isDebug = location.pathname.replace(/\/+$/, '') === '/debug';
const page = isDebug ? <DebugPage /> : <App />;

if (!isDebug) {
  // In the owned browser (Electron shell) the website is a native page behind the console's
  // transparent window; styles.css opens the console's backdrop over it in the Browser view.
  if (inShell()) document.documentElement.dataset.shell = '';
  // A reload (right-click Reload, Cmd+R) comes back engaged on the website under review.
  const resume = readResume(sessionStorage);
  if (resume) engageConsole(resume.targetUrl, { resume: true });
  // Her conversation comes back too, and is kept as it changes (src/agent-memory.ts).
  const kept = resume ? readConversation(sessionStorage) : null;
  if (kept) {
    setState({ agentTurns: kept.turns });
    if (kept.open) openAgentPanel();
  }
  let last = getState();
  subscribe(() => {
    const s = getState();
    if (s.agentTurns === last.agentTurns && s.agentPanelOpen === last.agentPanelOpen) return;
    last = s;
    writeConversation(sessionStorage, { turns: s.agentTurns, open: s.agentPanelOpen });
  });
}

// Arwes does not support React strict mode, so the app is mounted without <StrictMode>.
createRoot(document.getElementById('root')!).render(page);
