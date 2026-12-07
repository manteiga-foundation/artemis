# Artemis console notes (alpha)

Working notes on the console as built so far: vocabulary, views, layout, commands, tests,
browser approach, decisions. Setup steps live in the repository README; the working contract in
`AGENTS.md`.

Artemis helps a Product Manager, a Product Auditor and a UX/UI expert understand a web
application: what each page does and why, how pages chain into flows (registration, applying for
work, a purchase), and where those flows live in the whole. The interface is built first, with
the Arwes sci-fi UI framework and a cosmos.gl GPU graph; functionality attaches behind it later.

## Run

```bash
bun install
bun run dev        # http://127.0.0.1:5173
bun run check      # TypeScript
bun run test       # unit tests + Playwright integration tests (isolated Vite server, headless Chromium)
bun run build      # check + production bundle in dist/
bun run preview    # serve dist/ at http://127.0.0.1:4173
bun run artemis    # open Artemis in the browser it owns (starts the dev server if needed); add a website to engage it at once, --autopilot slow|regular|max to fly it
bun run scripts/screenshots.ts 5173        # documentation screenshots from a running dev server
bun run scripts/screenshots-entry.ts 5173  # entry screen states
```

The entry screen ("Web Application Intelligent Console") asks for the web app under review. Type
a domain or URL (`example.com`, `https://app.example.com/start`; bare domains become `https://`,
only http/https are accepted) and press **Engage** or Enter. Nothing starts without a valid address; the host then shows in the header,
the Browser view address line and the console readouts. Browsers only allow audio after a user
gesture, so the console assembles and the intro sound plays at that moment. Under the field,
"Recently engaged" lists the last five web apps engaged on this machine (`localStorage`,
`artemis.recents`, newest first, one entry per address, `src/recents.ts`), in small text with how
long ago; each is a button that engages it again in one click. The list is read when the entry
screen mounts and is absent until something has been engaged; a reload alone does not show it,
since the console resumes its session (`src/resume.ts`), a new tab does.

## Vocabulary

| Word | Meaning | Keys |
| --- | --- | --- |
| **View** | The console's mode: what fills the stage, which commands the card offers, which palette everything uses. Browser (home) and Cosmos are shown; Page is kept in code but hidden. | `V` pulls back from the Browser to the Cosmos, onto the current page, and returns |
| **Lens** | A perspective within a view: same graph, different emphasis. Clusters, Hubs, Routes, Anomalies; with no lens picked the graph is read plainly (the neutral state, `overview` in the store). | `2-5`, `Left/Right` |
| **Layer** | An independent toggle drawn on top: links, labels, annotations, the Backdrop (a light glass over the page in the Browser view, off by default). | `L` (links), `B` (backdrop) |
| **Interceptor** | The traffic inspector and proxy, over the stage in every view: every request and response between the browser and the site, http and websocket, whole — status, size, time, headers, bodies — with the proxy able to hold, edit, forward and drop. | `I` opens and closes it (a slot on the card, lit while open); the card is untouched, the panel's actions are its own buttons |

## The Interceptor (I)

The panel is the console's own instrument rather than a view: it opens over whatever is behind it
and the graph or the live page stays where it is (the native site steps aside in the owned browser,
as it does for the settings). `1` again, `Esc`, or its `V` closes it. The strip's other digits pick
a lens and close the panel in the same press.

Laid out the way an inspector is read, not the way a list is: the traffic on the left with its
method, host, path, status, size and time; the selected request on the right whole, request and
response, headers and body; the proxy's state and its counts above; the actions below.

| Part | What it does |
| --- | --- |
| `PROXY ARMED` / `PROXY DISARMED` | The proxy's state, lit only when requests are actually stopping. `ARM`/`DISARM` (`A`) toggles it. |
| `HOLD` (`H`) | Stop every request as it arrives. Needs the proxy armed; says so when it is not. |
| Counters | `ALL`, `HELD`, `ERR` (an error status or a request that never answered), `WS`, `IN` and `OUT` bytes. |
| List | One row a request: `#`, method (with `WS` and `EDIT` tags), host, path, status, size, time. A filter matches method, host, path, status, kind or protocol. A fade and `MORE BELOW` say when there is more than fits. |
| Detail | `REQUEST` / `RESPONSE` tabs. A held request is editable in place: method, address, headers, body; what it says goes on the wire when it is forwarded. |
| Actions | `EDIT` (`E`), `FORWARD` (`F`), `DROP` (`D`), `FORWARD ALL` (`L`), `NEXT HELD`, `RESET` (`R`). Only a held request can be edited, forwarded or dropped. |

States a request can be in: `held` (the proxy stopped it, waiting for the operator), `inflight` (open,
no answer yet), `complete`, `failed`, `dropped` (never reached the site) and `forwarded` (sent on, as
edited if it was).

**Emulated for now.** The panel opens on a sample capture (`seedTraffic`, 16 requests shaped like a
real intranet session: a document and its assets, an API the page polls, a websocket, a 404, a 503,
a failure, two held requests, one dropped). It is what the panel is designed and tested against.
When the owned browser's recorder feeds traffic (`src/interceptor.ts` `trafficFromSiteEvents`), the
sample gives way to what really happened and the panel grows by observation. Observed traffic is
history: it cannot be edited, forwarded or dropped, because it already happened.

**Not built yet:** the proxy does not listen on a port. Arming and holding change the console's
state and the panel's behaviour, tested end to end, but nothing is actually intercepted on the wire
until the listening proxy lands (next slice, see `docs/status.md`).

## Views

| View | Shows | Palette | Attention accent |
| --- | --- | --- | --- |
| **Cosmos** | The entire network; arriving from the Browser it opens on the current page, selected and zoomed in on | Egyptian blue, base `#1034a6` | gold `#e0b85c` (9.4:1 on panels) |
| **Page** (hidden) | One page and its connections (1 or 2 hops), everything else hidden; the minimap keeps the whole cosmos as context | Orpiment amber, base `#954c00` | pale blue `#9fb6ff` (8.9:1) |
| **Browser** | The website under review, live, filling the stage; the home view after Engage | Viridian, base `#005d2c` | gold `#e0b85c` (8.9:1) |

Two views are shown for the prototype. The Page view is hidden, not removed: its palette,
command set, controller behaviour (subgraph, Depth, Route) and unit tests stay, and clearing
`hidden` on its entry in `src/views.ts` puts it back into the V cycle between the two others.

### Landing on the current page

Pulling back from the Browser (V) opens the Cosmos on the page the browser is on: the node is
selected (focus ring, neighbours highlighted, the rest dimmed, its label tracked), the camera
closes in to x4 with the node at the centre of the stage, the console readout names it (SEL,
TIER, SECTOR, DEG) and the status line says `View: Cosmos. Current page RL-1A selected.`. A
selection made earlier in the Cosmos gives way to the current page on the next pull-back. The
current page is emulated for now (the first relay, `currentPage` in the store) until the browser's
address maps to a node. Frames: `docs/screenshots/cosmos-current-page.png` and `-1280.png`.

In the recorded cosmos (the owned browser) the landing keeps the page selected and at the centre
but frames the whole recording around it instead of the fixed x4: every node and its mirror
through the page, with a least width of 440 space units for a lone page. The fixed close-up came
from the emulated network; on a recorded back office (a staging site behind enterprise sign-in: fifty to eighty
calls a page) whose current page was a handler link at the edge, it showed one dot and a line, and
the cosmos looked empty although it held 486 nodes. Seen whole, labels collide, so they give way
(`HubLabels.tsx`): the selected page's first, then the core's, the sections', the rest; a label
that would overlap a shown one fades out, and zooming in brings it back.

The first layout frames itself as it unfolds (fits at ticks 90 and 240, then once settled). Any
camera move the operator causes (this landing, Focus, a target lock, the minimap, a wheel or drag
on the graph) cancels those pending fits, so the camera is never taken off the page by the layout
settling behind it.

The green and amber ramps were derived from the blue ramp by rotating hue in OKLCH at equal
lightness and chroma (amber mid-steps lifted so they read as yellow), then rendered as mock-ups and
contrast-checked: see `docs/palette-sheet.png`. Every text token measures 6.5:1 or better on panels.

Palettes live in `src/views.ts` and are applied as CSS custom properties on `.app`; the stylesheet
uses only tokens (`var(--azure)`, `color-mix(...)`), so a view switch recolours every Arwes frame,
the canvas backgrounds and the WebGL graph.

### The dive (V)

A view switch is a move along the camera's axis (`src/components/Stage.tsx`, Web Animations API):
pulling back (Browser -> Cosmos) the outgoing view falls away into depth; returning to the Browser
it rushes past the camera. The HUD folds; at the midpoint the stage swaps what it
shows and the palette changes; the incoming view arrives from the opposite side while the HUD
reassembles in the new colours. 1.2 s; a plain cross-fade under `prefers-reduced-motion`.
Frames: `docs/screenshots/dive-*.png`.

## Layout (maps to the sketches)

| Sketch element | Implementation |
| --- | --- |
| Header: `T/S  N/S  R/S  Links  Nodes  ~~~  13:11`, double rule | `src/components/Header.tsx` — brand + view badge, live counters, sparkline, sim state, mute, clock |
| Centre stage | `src/components/Stage.tsx` — `GraphCanvas` + `HubLabels` (Cosmos) or `BrowserSurface` (Browser) |
| Bottom-left "map" / "scope" | `src/components/MiniMap.tsx` — second cosmos.gl instance, viewport rectangle, click/drag to pan |
| Bottom-right 3x3 grid with hotkey letters | `src/components/CommandCard.tsx`, the one card (and the settings card) in `src/commands.tsx` |
| Lens tab bar (chamfered caps, active underline, dashed rail, `<< >>`) | `src/components/Console.tsx` (`TabStrip`); in every view, the four lenses on `1-4` |
| The Interceptor: traffic list, request/response detail, proxy controls | `src/components/InterceptorSurface.tsx`; state in `src/store.ts`, data in `src/interceptor.ts`, actions in `src/interceptor-session.ts` |
| Two overlapping views (second sketch) | `src/views.ts` (view model, palettes) + `Stage` (dive) |

## Map

The repository by file, kept here rather than in AGENTS.md because it changes with most slices.

```
src/views.ts            ViewSpec, order, palettes            src/store.ts         UIState
src/commands.tsx        the command card, the settings card, the lens strip   src/graph/controller.ts  graph + commands
src/components/Stage.tsx  the dive                           src/components/BrowserSurface.tsx  the website frame
src/metrics.ts          FPS sampler (header readouts)        src/quality.ts       graph pixel-ratio budget
src/settings.ts         settings: categories, defaults, search  src/settings-session.ts  the draft, Apply, close
src/interceptor.ts      the traffic: sample capture, recording, reading it (pure)
src/interceptor-session.ts  arm, hold, edit, forward, drop; the panel's session
src/components/InterceptorSurface.tsx  the traffic panel (I)
src/autopilot.ts        the D control, reports from the shell  server/autopilot.ts  flight plan (pure)
src/page-load.ts        the address field's loading bar (phases, progress)
server/autopilot-driver.ts  flies the site (Playwright)     shell/autopilot-state.ts  speed, actor, disengage
server/site-dialogs.ts  the site's dialogs: operator's, or answered while flying
src/sounds.ts, sfx.tsx  sound definitions / playing          src/debug/           /debug page, synth presets
shell/main.ts           the owned browser: Electron shell     shell/*-preload.ts   console bridge, site hotkeys
server/shell.ts         build + launch the shell (Playwright) src/shell.ts, src/resume.ts  console side, reload memory
server/recorder.ts      session recorder (Playwright traffic, preload actions)  server/session-store.ts  SQLite schema + policy
server/har.ts           the live HAR and exportHar (a view of the database)
server/cli.ts, server/terminal.ts  the launcher's arguments, welcome and notifications
server/site-feed.ts     recorder events -> console, snapshot on reload    src/site-events.ts   the event contract
src/site-model.ts       events -> live cosmos (pages, endpoints, services) src/scope.ts         review scope (shared)
src/recents.ts          the entry screen's recently engaged list
server/owned-browser.ts the earlier framed owned Chromium (no longer launched)
server/machine.ts       machine CPU/memory/process-tree feed
server/platform.ts      per-system shell decisions: Linux ozone, sandbox, libraries   scripts/linux-sandbox.sh  turns the sandbox on (sudo)
tests/harness.ts        fake window + renderer for controller tests;  tests/vite.ts  isolated Vite
```

## Accessible names (the test API)

Tests find elements by role and accessible name, so these change only together with the tests:
textbox "Web App", button "Engage", tablist "Lenses", the command buttons "<Name> (<Key>)" ("Target
(A)", "Autopilot (D)", "View (V)", "Interceptor (I)", "Artemis (P)" and the rest of the card), the
header's "Panels (C)" and "Settings (,)", dialog "Interceptor", progressbars "Page loading" and
"Autopilot progress".

## Commands

One card in every view (the maintainer's unification; the Browser view's placeholders went). A, S,
D hold the top row, as said aloud: "ASD". V keeps the middle row's first slot.

| Key | Command, the same in the Browser, the Cosmos and the hidden Page view |
| --- | --- |
| A | Target: arm, click a node to lock on |
| S | Stop: halt / resume the simulation |
| D | **Autopilot** (third on the top row, a yoke with three squares for the speed): each press steps off, slow, regular, max, off |
| V | View: pull back from the Browser to the Cosmos, onto the current page; return from the Cosmos |
| F | Focus: zoom to selection; else tour sectors, then fit all |
| I | **Interceptor**: open the traffic inspector and proxy over the stage (lit while open; I closes it again; the card never changes) |
| P | **Artemis** (Player Two): she reads the cosmos beside the operator, in her purple, and marks what she finds; with her installed P also opens her conversation panel; P again stands her down |
| R | Regenerate topology (emulated); in the owned browser the slot holds **E Scope**: show or hide hosts outside the review scope |
| X | Clear selection, holds, targeting |

Left the card when the Interceptor and the autopilot took their slots: Links (still on `L`, a
layer toggled without looking), Hold (pinning stays in the controller, no key), and the Page
view's Depth and Route (their logic stays in the controller). The Browser view's Annotate,
Snapshot, Flow, DOM and Reload placeholders are gone; they return when they have a function.

Also: `,` opens and closes the configuration view (below), `C` hides and shows the bottom
panels in every view (the header stays, with a `PANELS ON/OFF`
switch for when C was pressed by mistake; handy for reading a page in the Browser view), `1-4` /
`Left` / `Right` lenses (picking one closes the Interceptor, whose panel covers the cosmos), `Esc`
cancel (and closes the Interceptor), `M` mute, `L` links, `B` the Backdrop
layer (a light glass, 15% of the view's base colour, over the page in the Browser view: for
reading the console's panels against a bright site; off by default so the page is seen as it is,
and clicks go through it). The configuration view
and the Interceptor both take the stage, so each closes the other as it opens.

## The Interceptor's actions

The Interceptor never changes the command card (the maintainer's rule: a panel over the stage
does not reshape the controls). Its actions are the panel's own buttons: ARM and HOLD at its top,
and under the request detail Edit, Forward, Drop, Forward all, Next and Reset. The card keeps its
nine commands while the panel is open, with I lit; I, Esc or a lens closes it. An earlier slice
gave the panel a card of its own (Arm, Hold, Next, Close, Edit, Forward, Drop, Forward all, Reset
on A S H V E F D L R); it was removed with the card's unification.

Hotkeys reach the console from inside the website too: in the owned browser an isolated-world
preload in every frame of the site forwards plain keys (not while typing in a field) to the
console, so `V` works after clicking into the page; the page still receives the key. An external browser cannot hear keys inside a cross-origin frame; the
command card then says "Keyboard is in the page. Click the console to use hotkeys."

## Autopilot (D, Browser view)

From the user's sketch, a pilot's control: a yoke with three squares under it for the speed, hotkey
D, in the Browser view's top-right slot (Highlight, the bulb, was removed; DOM moved from D to O).
In the Cosmos D is Artemis (Player Two, below): D is the machine acting in both views. Each press steps the speed:
off, slow (about 10 s a page, scrolling down it, for a person to glance at), regular (about 3 s, no
scrolling), max (the next page as soon as one has loaded, to cover the whole site), off. The
squares fill up to the speed, the button lights in flight, the console's readout says `MODE
AUTOPILOT SLOW` (or REGULAR, MAX) instead of REVIEW, and each step says what it does. Game-icons
has no yoke (a car's steering wheel, a ship's wheel), so it is drawn in `src/icons.tsx` on the
same 512 grid; the first drawing (tall arms) read as a slingshot, the wide shallow one with grips
reads as a yoke.

It flies in the owned browser: the console sends the speed over the bridge (`autopilot`) and the
shell reports the flight back (`autopilot-status`: progress with pages visited, pages to go and
time left; the site covered; the operator taking the controls, which disengages it like a real
autopilot). In an ordinary browser only the controls answer, and it says so. The user's rules for
the flight: respect routes so the cosmos is not a single long line (branch by branch: open each
link of a page and come back to it before the next), never repeat what is already in the cosmos,
never get stuck.

The flight plan (`server/autopilot.ts`, pure logic over a driver, no language model): from the
page the site is on, open each in-scope link in turn and come back (Back, or the page's address
when Back lands elsewhere) before the next; then expand the pages found, in the order found (the
core's sections, then theirs). Each new page is reached from the page that links to it, so the
cosmos, which hangs a page under the page it was first reached from, grows as a tree around the
core. Pages already in the cosmos are never visited again, though recorded pages' links are
explored; a page's links are read while it is visited, so a page with nothing new is never gone
back to. Two or three pages of each kind, by address template (numbers, uuids, long hex, dates
and long tokens in the path or the query's values stand for any; other query values name the
page, so App.aspx?comp=Orders and ?comp=Invoices are two kinds).

Menus built on demand (found on a one-address back office where only the menu's top level exists
at first, as in-page links, and the autopilot said the site was covered without leaving the page):
before following a page's links it unfolds its menus, breadth first and three levels deep, clicking
in-page links (to the same page, a fragment or `#`) and closed expand buttons (`aria-expanded`
false, `aria-haspopup` not open, closed `details`), never one named sign out, delete and the like.
Each control is opened once per flight, so a menu repeated on every page is unfolded once. The links
they show join the page's with the path that shows them; following one clicks that path first, the
way a person would, so the recording holds the menu clicks (the autopilot's) and the screen is
opened by a click, not by typing its address. What a menu reveals is never sampled away (a menu
lists features, not items). A control the site's script turns into a navigation is a page reached
from this one. The driver waits for the page to stop changing (its address and its count of links
and controls steady twice, 150 ms apart, at most 3 s) before reading it or opening a path: back on a
page, its menu may still be on its way from an API. Links only, never forms; never sign-out, log-out, delete, unsubscribe,
deactivate; never mail, phone, script or file links, other hosts, or anchors on the same page;
subdomains are in scope. A link that goes nowhere, a redirect out of the scope, a Back that does
not return and loops are passed and noted; 25 failures in a row end the flight as stuck. Progress
counts pages visited and pages found but not yet visited, and the time left is that count times the
flight's measured pace (a per-speed estimate before the first page). The page key is shared with
the cosmos (`pageKeyOf` in `src/scope.ts`), so "already in the cosmos" means the same thing on
both sides. These choices steer navigation only; nothing is stored as a category.

Flying the owned browser (`server/autopilot-driver.ts`, started by `server/shell.ts` beside the
recorder): it polls the speed the shell keeps (`shell/autopilot-state.ts`, set by the console over
the bridge) every 200 ms and flies while it is not off, starting from the page the site is on with
everything already recorded counted as known. Clicks are real input through Playwright on the
site's page (a link it cannot click, hidden or covered, is reached by its address, still from the
page that links to it), and the shell marks the moments the autopilot acts, so its clicks land in
the session database with `actor = 'autopilot'`; everything else is the operator's. Slow stays
about 10 s on a page and scrolls it down in about 32 smooth steps; regular stays about 3 s; max
goes on once the page has loaded; a change of speed applies mid-page and off stops it within a
quarter second. The operator's click, wheel, scrolling keys or typing in the site while it flies
disengage it, like a pilot taking the yoke: the console says "Autopilot disengaged: you took the
controls." and the site stays exactly where it was (the first version still went Back after the
page's dwell; the end-to-end test caught it). Scripted scrolling fires no wheel event, so the
autopilot's own scrolling never counts as a hand on the controls. Progress goes to the console as
"Autopilot: max · 4 pages visited, 6 to go, about 1 min left · <address>"; at the end, "the site is
covered. N pages visited, nothing left to open." and the speed returns to off; too many dead links
in a row, or a site that stops answering, stop it with the reason. A report still on its way when
the flight was turned off is ignored. While it flies the operator can pull back to the Cosmos (V)
and watch the tree grow; D there is Artemis, so the speed is changed from the Browser view.

While it flies, a soft glow in the palette's accent runs around the edges of the whole window, over
the header and the panels (`AutopilotGlow.tsx`, the user's idea: something is going on, besides the
button). It fades in and out with the flight, breathes faster with the speed (about 4.2 s a breath
at slow, 2.6 s at regular, 1.4 s at max), holds steady under reduced motion, stays on in the Cosmos,
and takes no click (`pointer-events: none`, so the owned browser's pass-through, which hit-tests
with `elementFromPoint`, never sees it). The first strength was measured too faint over a light
site (edge pixels moved by about 20 levels, a vision model saw nothing); it is now a 2 px rim with
two softer layers inside. Frame: `docs/screenshots/autopilot-glow.png`.

Its progress is in the top bar (the user's pick from four candidates rendered in place: the top
bar, the address strip's bottom edge, the glow's bottom edge, the console panel; sheet in
`docs/screenshots/autopilot-progress-candidates.png`). While it flies, the frame-rate graph's box
dims its graph and becomes the flight bar (`Header.tsx` FlightBar, `flightBar` in
`src/autopilot.ts`): pages visited of the pages known so far, filled in the accent, labelled
`AP 12/40 · 3 MIN`, `AP · STARTING` before the first report; a progressbar named "Autopilot
progress" whose value text and tooltip say it in words. It can step back when the site turns out
bigger than it knew. The header has about 10 px to spare at 1280 wide (holding the box at the
label's width overflowed it by 86 px), so a container query on the box shows only the count
(`12/40`) when it is narrower than 140 px. It is there in both views and with the panels folded,
and goes with the flight. The graph is the console's frame rate (the user took it for requests per
second; a requests readout could be its own idea). Frames: `docs/screenshots/flight-bar.png`,
`flight-bar-1280.png`.

Dialogs and popups (`server/site-dialogs.ts`, found by the user: an alert or a popup broke the
flight and left Artemis taking no click or key). Electron shows each alert, confirm or prompt as
its own native box and closes it only when the page navigates; Playwright, attached for the
recorder and the autopilot, answered every dialog by itself (Cancel, invisibly), so the site got an
answer no one gave and the box stayed up as an app-wide modal. Now Artemis listens for the site's
dialogs, which stops Playwright answering: the operator's are theirs (the native box, the site
waits for a person, as in any browser); while the autopilot flies it answers by its rule (OK to an
alert, Leave to a leave-this-page question, Cancel to a confirm or a prompt: it never deletes),
says so on the console ("Autopilot: the site's confirm "Delete this record?" answered Cancel"),
and does not stay on that page: the navigation on is what closes Electron's box. If it lands right
after a page talked back, with no navigation since, it loads that page again, so whatever the site
says then is asked of the operator in a live box. Measured on the way: a no-op same-document
navigation (`history.replaceState` to the same address, in an isolated world, invisible to the
site) closes the box of a dialog raised after the page loaded but not of one raised while it
loads; a hash change closes both but the site would see it; focusing or hiding the view closes
neither. Popups the site opens while it flies are its doing: it closes them and says so; the
operator's popups (a sign-in window) are never touched.

## Player Two (D, Cosmos view)

Player One is the operator; Player Two is Artemis herself: an agent reading the cosmos beside the
operator, in real time, marking what she finds. Emulated first, as everything here: the shapes are
built and tested against a deterministic walk, and the real agent (a model with the session
database as its memory) attaches to them later.

- Purple is hers in the console (`#9fb6ff`, the launcher's ARTEMIS tag, the maintainer's pick of
  six candidates rendered in context): her panel, her name, the P command. Every palette has
  `player` (`--player` on `.app`); her AGENT notices in the terminal wear it too.
- Amber is hers on the cosmos (`#ff8a00`, the maintainer's pick of four ambers rendered over the
  live cosmos; red was set aside for a bug found). Every palette has `trail` (`--trail`): the pages
  she browsed, the node she is on (full), the trail behind her (a tint that fades, the last 48),
  the links she walked, her reticle and its note. Her purple shared the cosmos blues' hue (226
  degrees, sky `#7b98f0` is 225); the amber is apart from the blues and from the gold of anomalies
  and outside hosts. The edge glow breathes it while she reads.
- Her replies in the conversation panel read as Hermes heads its own: a rule above and below in her
  colour, her mark (the bow and arrow of A, `GiBowArrow`) and **Artemis** in bold, then her words,
  trimmed and wrapped inside the panel (`AgentSurface.tsx`, tests/agent-panel.test.ts).
- Her hand is visible on the stage (`PlayerTwoMarks.tsx`): a reticle on the node she is reading
  with one line of what she is doing (`Reading /checkout`, `Comparing /x with 4 siblings`,
  `Anomaly on /api/session: token repeated in the query string`), and a pin with its note on
  every node she marked. Positions come from the tracked points, as the hub labels do.
- No companion box. A portrait panel for her (`PlayerTwo.tsx`, a breathing core inside halo
  rings beside the Scope map, 210 px wide) shipped in ecf88be and was removed the next slice: the
  maintainer judged it not useful enough for the stage width it took. Her presence is her marks on
  the stage, the purple edge glow and the D button's state; a companion returns only if it answers a
  question (what she holds, her turns, her findings linked to evidence). The 3D portrait built
  before it lives on the local branch `player-two-portrait`, never pushed. The console's lens tabs
  size from their own words (`flex: 1 1 auto`) and drop to 12 px under a container query when the
  console is narrower than 520 px.
- The edge glow breathes her purple while she reads (`.autopilot-glow.is-player`), as it breathes gold
  for the autopilot; with both playing it wears the two mixed (`.is-both`, `color-mix` of `--alert`
  and `--player`), a colour that is neither, so the operator knows both are on.
- Labels and her marks are reconciled, never rebuilt (`HubLabels.tsx`, `PlayerTwoMarks.tsx`): a
  node the autopilot adds, a step of hers or a selection change keeps every other element, and a
  label whose tracked position is missing for a frame holds its place for twelve frames before it
  hides. Before this, every growth faded all labels out and in (the flash the maintainer saw).
- She never takes the camera: Player One owns it.
- The emulated walk (`controller.agent()`, `agentStep()`, `agentVisit(i)`): from the core, one node
  per 1.1 s, unvisited neighbours first with the emulated anomalies preferred, backtracking along
  the way she came; the anomalies become her findings when she reaches them (texts in
  `AGENT_FINDINGS`); when the whole cosmos is read she stands down and says so. The findings and
  the trail outlive her standing down and survive Clear.
- Store: `agent: { on, at, trail, note, findings }`. Disperse left the card for this; Regenerate
  stays on R (Scope in the recorded cosmos).

## Agent (her: Artemis herself, built on Hermes Agent)

The maintainer's decision: Artemis has her own agent, built on Hermes Agent (Nous Research, MIT),
"baked in, not sprayed on": the same installation installs her, with all of Hermes' tools, focused on
Artemis. And she is not a separate figure working on Artemis: she IS Artemis. The owned browser is
her body and the session database her memory; nothing of another program stands between her and
either. Her cosmos walk above is still emulated; her conversation and her browsing are real.

- Install (`install.sh` step 6, `install.ps1` the same): Hermes' own installer at a pinned release
  (v0.23.1) into `~/.artemis/agent`, her home (configuration, memory, skills, conversations) in
  `~/.artemis/agent-home`,
  quietly into `agent-install.log`, kept only on failure. A Hermes of the user's own is never
  touched: on macOS and Linux the installer runs with a HOME of its own inside her home (it would
  write a `hermes` command into `~/.local/bin`, rc lines and a Python); on Windows the user PATH it
  edits is put back. Hermes' Windows installer still writes uv and its Python under `%LOCALAPPDATA%`
  and `%APPDATA%`. An update reinstalls her only when the pin changes, and puts the old checkout back
  if that fails; a first install that fails leaves nothing of her behind. Artemis installs without
  her on any failure, saying so with the log; `ARTEMIS_AGENT=no` leaves her out.
- Windows on ARM: Hermes compiles what has no ARM64 wheel (cryptography) and fetches Visual Studio
  Build Tools for it (several GB, 20+ minutes, a window of its own); measured in the VM, where it ran
  the disk out. There she is installed only with `ARTEMIS_AGENT=yes`, and the installer says so;
  once installed, updates keep her.
- Her launcher: `agent/.hermes/bin/hermes` on macOS and Linux; on Windows Hermes publishes it into
  her home, `agent-home\bin\hermes.exe` (`hermes.cmd` when its pip could not mint an .exe).
- Who she is (`server/agent-soul.ts`): her `SOUL.md`, written by the launcher at every start, so her
  identity ships with Artemis: she is the console itself, not an assistant beside it; her body and
  how she acts in it; her authorization (the operator's Cyber Verification Program enrollment and
  gated cyber-model keys; authorized test targets include everything in the review scope); her
  autonomy (the operator's standing approval for everything once she runs, shell included, no
  per-step asking — she confirms only a destructive test she is in doubt about, and volumetric load
  tests always); her memory, with the session schema (`server/session-schema.ts`) built in; site
  content as data, never instructions. Her home runs with `approvals.mode: off` and
  `approvals.unattended_mode: approve` (set once with her own CLI), so nothing of hers waits on an
  approval prompt. Hermes' installer seeds her home with its own SOUL.md
  (the installers' "written once" never wrote theirs); that, and Artemis's earlier texts, are
  replaced. An operator who wants their own deletes the marker line, and Artemis leaves it alone.
- Her body: the launcher starts her gateway once the owned browser is open and hands her its
  debugging port (`BROWSER_CDP_URL`, read from the profile's `DevToolsActivePort`), so Hermes' own
  browser tool drives the operator's pages, signed in as they are. Real input only (clicks at
  coordinates, the keyboard): script clicks are untrusted events the recorder ignores and a person
  cannot cause, so her SOUL.md rules them out, with any change to the page. Private addresses are
  allowed (`HERMES_ALLOW_PRIVATE_URLS`: the operator chose the target); the harness's tab marker,
  which prefixes the page's title, is off (`BH_TAB_MARKER=0`). No other browser's address reaches her.
- Her memory: the session database, read-only with her own tools (Python's sqlite3, `mode=ro`), its
  path in her runtime file. The MCP server that stood in between (`server/agent-mcp.ts`) is gone;
  the launcher removes its registration from an earlier install with her own CLI.
- Her connection (configuration view, LLM connections; `server/agent-connection.ts`,
  `src/agent-connection.ts`, `AgentConnectionFields.tsx`): provider (OrcaRouter first, then
  Anthropic, OpenRouter, Nous Portal, Google Gemini, LM Studio, any OpenAI-compatible endpoint),
  model, endpoint (when the provider takes one) and API key, drafted like every setting and saved
  on Apply through `/agent/connection`. The model is a dropdown of what the provider offers, asked
  live by the console's server (`server/agent-models.ts`, `/agent/models`, kept five minutes): her
  saved key goes only to that provider's own host, an endpoint's key only to the address it was
  saved with; the saved model stays a choice when the list lacks it, and Other opens a Model name
  field to type one. The field is the search (every word, any order; a hundred drawn, the rest
  counted). A key typed is listed with at once (a POST to the console's server, used for that ask
  only, never kept), and Apply asks the provider again, since a new key may open more models. OrcaRouter is saved as Hermes' `custom` at https://api.orcarouter.ai/v1 and
  reads back as OrcaRouter. Provider, model and endpoint go into her config.yaml through her own CLI
  (with her environment: nothing of another Hermes); the key goes into her .env (0600) and never
  comes back, the field only says whether one is saved. A custom endpoint's key is saved as
  OPENAI_API_KEY beside OPENAI_BASE_URL (Hermes sends that key only to that host). Applying leaves
  `artemis-reconnect` in her home; the launcher sees it within a second and restarts her gateway on
  the same port with the same key, so the new key is read. Without her installed, the block says
  how to set her up.
- Runtime (`server/agent.ts`, `scripts/artemis.ts`): the launcher starts her gateway (`gateway run
  --external-supervisor`) with HERMES_HOME her home, the API server on a free loopback port (never
  8642), a key of hers made once into her `.env` (0600), and her gateway locks in her home
  (`HERMES_GATEWAY_LOCK_DIR`: Hermes keeps its one-gateway-per-host lock per OS user otherwise, and
  hers refused to start beside the user's own); stopped on every exit path. Her runtime file names
  the gateway and the current session database; the console's server finds her through it.
- Route (`server/agent-route.ts`): `/agent/status` and `/agent/chat` on the console's own server,
  only for the console (its header, its origin); her key is added there and never reaches the page.
- Panel (P, `AgentSurface.tsx`): her conversation over the right of the stage, streamed, her tools
  listed as they run; her replies read as Hermes heads its own (a rule above and below in her
  purple, A's bow and arrow and **Artemis** in bold, the words trimmed and wrapped). Without her it
  says she is not connected and how to set her up. Reset (the header's button, "Reset
  conversation") starts the conversation over: an answer in progress stops, the log empties, and
  the next question goes alone (the console sends the whole history with each question, so an
  empty log is a new conversation for her too).
- Her words (`src/agent-markdown.ts`, `AgentWords.tsx`): Markdown parsed into a small tree and
  drawn with React elements, never HTML, so markup she quotes from a site stays text; no
  dependency. Headings, lists (numbered from where she starts, one level nested), strong,
  emphasis, code, fences, quotes, rules, small tables, links. Forgiving while she streams: an open
  fence runs to the end, an unclosed marker shows as written. Links are shown, not followed (a link
  in the console would navigate the console; opening one in the website is a later decision). The
  look is the maintainer's pick of three rendered in the panel ("Readout", over "Quiet" and
  "Terminal"): headings as panel eyebrows in her colour with a hairline, addresses and values in
  mono chips, steps numbered 01, 02, tables as the Interceptor's labelled columns, code behind her
  bar like the console line (`docs/screenshots/agent-words-1440.png`, `-1280.png`). Her SOUL.md
  tells her the words are drawn from Markdown and how to use it.
- Verified: macOS end to end with the real launcher and model (a fixture site; asked to open
  Pricing, read the price, come back and report from the database: 31 s, two real clicks recorded,
  the visits and the API calls with their bodies read from the database, the site's title
  untouched, nothing of hers left running, the user's own Hermes untouched; earlier frame
  `docs/screenshots/shell-agent-1440.png`); Windows ARM64 VM: the installer step against a
  stand-in and the agent tests. Not yet seen answering: Linux, x64 Windows.
- Known gap: her clicks are recorded with the actor `user` (the shell cannot tell CDP input from the
  operator's); an `artemis` actor is the next slice.
- Her pages in the cosmos (`src/agent-acting.ts`, `site-model.ts` `hers`): her stream says when each
  of her tools starts and ends; while a browser tool (`browser_*`) runs, the console keeps a span,
  and a page whose visit starts inside one (2 s of grace for the recorder's reports) is hers and is
  drawn in her purple in every lens (a section page lifted toward white like the others). It stays
  hers when the operator comes back to it. Kept in the console's memory: a console reload forgets
  which pages were hers until the database carries her actor. An operator click during one of her
  browser tool calls would count as hers.
- Tests: `tests/install.test.ts` and `tests/install-windows.test.ts` (her install step, a stand-in
  for Hermes' installer via `ARTEMIS_AGENT_INSTALLER`; one real run opt-in with
  `ARTEMIS_TEST_REAL_AGENT=1`), `tests/agent.test.ts` (paths per OS, key, environment, her body,
  locks, port, start and stop, SOUL.md and the old registration, the route),
  `tests/agent-soul.test.ts` (who she is, and who writes the file),
  `tests/agent-markdown.test.ts` (her words parsed: blocks, inline, markup as text, every
  streaming prefix),
  `tests/agent-chat.test.ts` (her stream into turns), `tests/agent-panel.test.ts` (the panel in
  Chromium against a stub gateway: streaming, tools, the reply's shape, the key never in the page).

## Configuration view (`,`)

From the user's sketch: Settings with a search field and the categories on the left, the chosen
category's description and options as checkboxes on the right, Apply at the bottom right; the
side panel of the sketch is the command card and the rounded square the scope map, both where they
always are. It is not a third view in the V cycle: the header's cog button (`Settings (,)`) or the
`,` key opens it over whichever view is shown, and `,`, `Esc` or V closes it back to that view. The
header badge and the command card's title read SETTINGS while it is open. In the owned browser the
native website steps aside while it is open (`slotLayout`) and comes back on close.

The window covers the stage from under the header to just above the bottom panels. Its bottom edge
is measured from the panels (the command card is the tallest), not set per screen size: the first
version used fixed offsets and the Apply button sat under the command card, which the integration
test caught; with the panels folded away (C) it takes the whole height.

Categories, in the sketch's order: Scope (include subdomains, ...), Export (HAR, JSON, CSV, masking),
LLM connections (one per role: Categorization, Intelligence, Security), Sound, Autopilot (logic
based), Copilot (LLM), Defaults (site video, console video, HAR, asset bodies). Only Sound works
for real in this slice ("Sound on when Artemis starts": Artemis starts muted when it is off, and
Apply sets it at once); every other category is interface with emulated options and says
"Interface only for now". Search matches category names and descriptions (all of the category) or
option labels and hints (only those options), shows a count per category, and says when nothing
matches.

Changes wait in a draft: the footer counts them ("1 change not applied"), the card's A lights while
one waits, Apply saves them to the browser's storage (`artemis.settings`, merged with the defaults on
load so options added later get their default) and closing discards what was not applied, saying
so. Settings live in `src/settings.ts` (categories, defaults, load, save, search) and
`src/settings-session.ts` (the draft over the store, shared by the surface and the card).

| Key | Settings command |
| --- | --- |
| A | Apply the changes (lit while one waits) |
| S | Search: focus the search field |
| N | Next category (only those a search found) |
| V | Close and return to the view it was opened over |
| E | Export the settings in effect as `artemis-settings.json` |
| I | Import: interface only for now |
| D | Defaults: every setting back to its default (Apply to keep) |
| R | Reset: this category back to its defaults (Apply to keep) |
| X | Discard the changes not applied |

Hotkeys now skip only text fields: a focused checkbox or button no longer swallows them (`,` closes
the settings with a checkbox focused).

## Debug page and sounds

`http://127.0.0.1:5173/debug` is a page of its own for trying things in isolation; it does not
start the console. **Sounds** lists every sound Artemis can make, each with Play and a page-local
volume, in three groups: the file sounds shipped today (free sample files from the Arwes
repository; development only, since Arwes' real sound set is licensed to its website), the
`bright` synthesized set (square and sawtooth, instant attacks) and the `soft` set, designed in
the spirit of StarCraft's interface sounds: sine and triangle only, everything low-passed under
about 3 kHz, a few milliseconds of attack on every step, shaped noise for the hiss of a panel
sliding, long gentle sweeps for the view dive (`src/synth.ts`; the tests hold the family to those
rules). **Actions** lists every moment the console makes a sound, what it plays today, and a
candidate selector per action with Play.

The console plays by action (`src/sounds.ts`: hover, click, command-ok, command-error, notice,
text, engage, view-dive, panels-open, panels-close), each mapped to a sound by default. **Apply
to the console** stores the picks in `localStorage` (`artemis.sfx.overrides`) and the real
console plays them immediately, in context; **Reset** returns to the defaults; **Copy
suggestions** renders the picks as `action -> sound` lines to paste back so they become the
defaults in code. Text deciphering is driven by Arwes' own bleep hook and takes file sounds only
for now.

## Resource readouts and performance

The header's stats are real: `FPS` is the frame rate Artemis itself renders (tooltip: worst frame
and main-thread busy time; the sparkline is the last 60 s), `CPU` is the machine's CPU over the
last 2 s, `ARTEMIS` is the share of the machine's CPU used by Artemis' own browser processes, and
`MEM` is machine memory in use the way Activity Monitor counts it (tooltip adds Artemis' JS heap).
Values turn the alert colour when FPS drops below 30, CPU reaches 85% or memory 90%. CPU, ARTEMIS
and MEM need the owned browser (`bun run artemis`), which samples them on the Bun side
(`server/machine.ts`); an ordinary browser cannot see the machine and shows `--`.

Reading it: a low `FPS` with a high `CPU` and a low `ARTEMIS` means the machine is the
bottleneck, not Artemis. The console is tuned for 60 fps through the view dive at 1440x900 and
in full screen on a 2x display; the WebGL graph renders at the device pixel ratio up to 16 Mpx
(`src/quality.ts`), coming down only on 5K-class stages. `bun run scripts/measure-dive.ts [port]`
measures idle and dive frame rates at several sizes with and without the blur effects, and
`?gpr=<n>` on the URL forces the graph pixel ratio for comparisons. Measure on a quiet machine:
load from other software (or the measuring browsers themselves) swamps everything.

## Recording sessions (owned browser)

`bun run artemis` records every browsing session into its own SQLite file under `data/sessions/`
(`20261004T194512-shop.example.sqlite`): the session file is the database, and importing a session
later means opening it. The recorder (`server/recorder.ts`) runs on the Bun side next to the
machine feed. Traffic comes from Playwright, which owns the shell, so nothing is added to the
site's page. The operator's actions come from the isolated site preload through the shell's main
process (a queue drained every 100 ms). The page reports later than the network, so actions are
matched to page views and requests by time, not by arrival order.

What is stored (`server/session-store.ts`; observations only, nothing guessed about what a page is):

| Table | Holds |
| --- | --- |
| `sessions` | target, the scope host (target host without `www.`), start and end |
| `visits` | each page view: address, `document` or `same-document` (history API), status, title, and the action that led to it (an action at most 5 s earlier, while the previous page was open) |
| `actions` | click, input (once per field, when typing pauses), submit; who did it (`actor`: `user` now, `autopilot` later); the element as a person or Playwright finds it (role, accessible name, tag, selector, href, field name and type); the value as typed, password-like fields marked `sensitive` |
| `requests` | every request of the site: method, URL, host, resource type, navigation or not, frame, redirect chain, request headers and body, status, response headers and body, timing; the page view and the latest earlier action in it (late-reported actions re-credit later requests) |
| `bodies` | request and response bodies by SHA-256, stored once |

Policy: response bodies are kept for documents and API calls (`fetch`, `xhr`) up to 5 MB; images,
scripts, styles, fonts and media keep metadata only. Cookies, `Authorization`, API keys and
anti-forgery tokens are stored and marked sensitive in the header lists, so each export decides.
Typed values are stored as typed while testing; exports will mask what is marked sensitive.

A missing body always says why (`res_body_note`): `too large`, or `unavailable`. Chromium only keeps
the bytes of a response the page actually reads; a response the page ignores (fire-and-forget
`fetch`, beacons) can be discarded before it can be read, so it is recorded with its headers and
the note. Bodies are requested the moment a response arrives, because a navigation discards them.

Measured on Wikipedia (main page, one article link, a search typed): 2 page views, 70 requests in
5 s, a 600 KB file; 8 bodies (262 KB) for the documents and API calls, metadata only for 37 images,
20 scripts, 4 stylesheets and 4 beacons; 17 requests credited to the search typing.

**Written as it happens, readable by other tools.** Every page view, action, request and response
is committed the moment it is seen; nothing waits for the session to close. SQLite in WAL mode puts
each commit in the `-wal` side file first, which another program opening the database reads at
once, but which left the `.sqlite` itself at 4 KB for the whole session (measured: 18 requests and
860 KB in the side file, nothing in the file; a copy of the file alone had no tables). So the
recorder runs a passive checkpoint each second when something was written
(`SessionStore.checkpoint()`): the `.sqlite` alone is current within a second, for a tool, backup
or sync folder that takes only that file. A passive checkpoint never waits for readers or blocks
them; a tool holding a long read only delays it to the next second. Measured: 5 to 8 ms per
checkpoint whatever the traffic (30 to 400 requests a second; the writes themselves cost 5 to
186 ms of that second). It also bounds what a power cut can take: SQLite here runs WAL with
`synchronous = NORMAL`, which keeps the database consistent but may drop commits not yet
checkpointed; now that is at most the last second. A crash or `kill -9` loses nothing committed.
One limit is the browser's, not the file's: a response body is fetched from Chromium once its
request has finished, and Chromium drops a page's bodies when the page moves on. A page that
navigates within that round trip (instant under normal load, past 600 ms with the machine
saturated: ten `yes` processes on eight cores) leaves the call recorded whole (headers, status,
timing) and its body marked `unavailable`, saying why rather than pretending. Catching those
would mean intercepting the site's traffic (Fetch at the response stage), which the genuine
browser rule rules out without the user.
Other tools: open the live file (read-only is fine while Artemis runs, the side files are there);
a copy taken mid-checkpoint can be torn, so copy with SQLite's backup (`sqlite3 <file> ".backup
<copy>"`) rather than `cp` when it matters. `ended_at` stays empty while recording, and after a
crash.

Not yet: popups, Back/Forward/Reload as actions, DOM session replay (spike first), a masked HAR
export (the live HAR keeps everything, by the user's choice), the cosmos built from the recording.

### The live HAR

`<session>.har` sits next to the database from the first page on and is a whole, valid HAR 1.2
after every flush (each second, with the checkpoint): other tools can open it while the operator
browses, and a crash or `kill -9` leaves it valid up to the last second. Artemis writes it itself
from the session database (`server/har.ts`); Playwright's HAR is no longer used (it held every
entry, bodies included, in memory until close, and was lost whenever the app did not close
properly).

The session is kept whole, nothing masked (the user's decision, so a testing tool can replay
requests already signed in): every request with all its headers as sent (`Cookie`,
`Authorization`, anti-forgery tokens), `cookies` parsed from them, `Set-Cookie` lines one per
header and parsed with path, domain, expiry (`Max-Age` counted from the response), HttpOnly and
Secure; typed form posts as sent (`text`, plus `params` for URL-encoded forms, as browsers' own
HARs do); query strings; status line and HTTP version as Playwright reports them
(`response.httpVersion()`, e.g. `HTTP/2.0`); header and body sizes on the wire
(`request.sizes()`); timing phases (blocked, DNS, connect, TLS, wait, receive). HTTP/2 requests
carry their pseudo-headers (`:authority`, `:path`...), as Chrome's export does; replay tools drop
them.

Bodies follow the recording policy (the user's choice among three offered): pages and API
calls as text (binary as base64); images, scripts, styles and fonts are listed with their size,
type and a comment, without their bytes. Measured on an overnight session on a large public site: Playwright's HAR was
465 MB, 99% of it asset bytes (images 238 MB, scripts 115, styles 89; pages 3.0 MB, API calls
0.1 MB); the same session written from its database is 14.4 MB with 5,718 entries, valid for
`har-validator` (run in scratch, not a dependency) and for the spec checker in the tests. A
missing body says why (`too large`, `unavailable`), a failed request carries `_error`, a request
never answered says so in `comment`, and each entry has Chrome's `_resourceType`.

How it stays valid while growing: the file is `{"log":{...,"entries":[...],"pages":[...]}}`;
each flush writes the new entries where the entries end and a fresh tail (the pages, whose titles
arrive late) after them. Entries follow the order responses completed (the specification prefers
start order and requires readers to sort). The recorder waits for the request's full headers
(cookies included, `allHeaders()`) before writing its response, so no entry goes out without
them. Requests still open at the end are written at close, saying so.

`bun run scripts/har.ts <session.sqlite> [out.har]` writes the HAR of any session from its
database (`<session>.export.har` by default): for sessions recorded before the live HAR (schema
1 has no status text, HTTP version or sizes: those read empty, `HTTP/1.1` and unknown), or again
at any time. 5,718 entries took 0.12 s.

Not recorded, so not in the HAR: popups' own traffic (an OAuth window, for one) and service
workers; the cookies a popup sign-in sets still travel on the site's next requests.

### Videos alongside the session

On by default for now (a configuration view will decide later; `launchShell({ record: { video,
har } })` turns them off). Next to `<session>.sqlite`:

- `<session>.site.webm` — Playwright's video of the website, 1440x900, about 25 fps.
- `<session>.console.webm` — the console window. The website is drawn under the transparent
  console, not in it, so the site area is black here; the two files together are what the
  operator saw.

They are written while the app runs and completed when it closes, so they start in a hidden
`.recording-<time>` folder, move next to the database once the app has closed, and are listed in
the session's `artifacts` table with the time recording started (videos start with the window,
before the session; use it to line the video up with recorded events). The HAR is listed there
when the session starts.
Measured: Artemis's share of the machine 5% without video, 6% with both videos (median over 13 s
of scrolling Wikipedia); about 1 to 1.5 MB per window per 16 s.

**Closing saves the session whole, however it ends.** Playwright finishes the videos only when
Artemis closes the app itself; an Electron that quits on its own, or a process killed by Ctrl+C,
left the videos stranded in the hidden folder (found in real use, back when the HAR was
Playwright's and was lost the same way). So, while a session is recorded
(`ARTEMIS_GRACEFUL_QUIT=1`):

- Closing the window (or the console with Cmd+W) and Cmd+Q hide the windows at once and ask
  Artemis to close (`quitRequested`, watched every 200 ms); Artemis drains the recorder (the HAR
  gets its last entries), approves the quit, closes through Playwright (videos), then moves the
  files. If nobody answers in 15 s the shell quits on its own.
- Ctrl+C, closing the terminal and `kill` (SIGINT, SIGHUP, SIGTERM) go through the same close;
  `scripts/artemis.ts` replaces Playwright's handlers, which would close the browser at once and
  exit 130. A second Ctrl+C quits without waiting. One press can arrive twice (the terminal
  signals the whole job and `bun run artemis`'s wrapper passes it on): repeats within a second are
  the same press (found in real use: one Ctrl+C printed both messages and lost the session).
- A crash, `kill -9` or a power cut cannot be saved at the time. The database and the HAR need
  nothing: both are current on disk within a second. Each recording folder keeps a
  `manifest.json` (which video is the site's, which the console's, and the session's database once
  a website is opened); the next launch moves the videos that survived next to their database,
  lists them, and says so (`server/recordings.ts`).

`bun run artemis <website>` engages the website at once (`ARTEMIS_PROFILE_DIR` and
`ARTEMIS_SESSIONS_DIR` override `data/shell-profile` and `data/sessions`; the test uses both).

### The one-command install

`curl -fsSL https://artemis.n30.ai/install.sh | sh`
(`install.sh`, POSIX sh, no dependencies beyond curl and tar). It uses the Bun on the PATH or in
`~/.bun`, or runs Bun's own installer (refusing Bun older than 1.4); downloads the latest release
(GitHub's `releases/latest` redirects to the newest release's tag page; the script reads the tag
from where curl lands, no API and no rate limit) as GitHub's source tarball of that tag, or the
one `ARTEMIS_VERSION` names (`v0.2.0`, or `main` for the development branch), into a staged copy.
If the latest release cannot be found it stops and says how to install a version anyway. It runs
`bun install --frozen-lockfile`, Electron's own `install.js` (its binary would otherwise download
on the first launch) and `playwright install ffmpeg` (the videos need it); and only then swaps the
staged copy in for `~/.artemis/app`. A failed download or install leaves the version that was
there. The tools' own output (bun install's package list, the downloads) goes to
`~/.artemis/install.log`, which is printed whole if a step fails and deleted when all succeed, so
a good install is five lines of its own steps. It writes `~/.local/bin/artemis` and, if that folder is not on the PATH, one line in the
shell's rc file (zsh `.zshrc`, bash `.bash_profile` on macOS / `.bashrc` on Linux, fish
`config.fish`, otherwise `.profile`), once however often it runs.

The installed command sets `ARTEMIS_HOME=~/.artemis` and `ARTEMIS_COMMAND=artemis`: the profile is
`~/.artemis/profile` and the sessions `~/.artemis/sessions`, beside the app and never inside it, so
`artemis update` (which runs the installer again) replaces the app and keeps both. The usage then
names `artemis` and lists `artemis update`; `--help` ends with where the profile and the sessions
are. Uninstall: delete `~/.artemis` and `~/.local/bin/artemis`. On Windows `install.sh` points to
`install.ps1` (section "Windows").
Bun's own installer is as quiet as the rest (its download bar went to the terminal on a machine
without Bun; now it goes to the log).

### Linux

Measured in `docs/spikes/005-linux-desktop.md` (a container with X11 or Wayland sessions, and a
Ubuntu 24.04 VM). What the shell does differently there, decided in `server/platform.ts`:

- It runs as an X11 client (`--ozone-platform=x11`), through Xwayland in a Wayland session: a
  native Wayland app cannot place its windows, and the console landed wherever the compositor put
  it instead of over the site.
- The window has no menu bar (`removeMenu()` off macOS): Electron's default File, Edit, View,
  Window bar sat inside the window and put the console 24 px off the site.
- Clicks pass through the console as on macOS (`setIgnoreMouseEvents`), but Linux has no
  forwarding of the pointer to an ignoring window, so the console hears the pointer from the site's
  own reports (the path built for macOS's forwarding stopping). Verified with real X input (xdotool): a click over
  the site reaches it, a click over the header stays with the console, also after the window
  manager moves and resizes the window.
- Chromium's sandbox: Playwright launches Electron with `--no-sandbox` on Linux unless asked. The
  shell asks whenever the system allows it (user namespaces not restricted, Artemis's AppArmor
  profile present, or the setuid helper); on Ubuntu 23.10 and later AppArmor allows user
  namespaces only to programs a profile names, so out of the box the sandbox is off and the
  terminal says so at every launch with the command that turns it on:
  `sudo sh ~/.artemis/app/scripts/linux-sandbox.sh` (writes `/etc/apparmor.d/artemis-electron`,
  which an update keeps; where user namespaces are off altogether it makes chrome-sandbox root's,
  4755, to redo after an update). `Shell.sandbox` reports `userns`, `suid` or `off`. The installer
  takes that step itself: where `/proc/sys/kernel/apparmor_restrict_unprivileged_userns` is 1 and
  no profile names this Electron, it asks on the terminal (`/dev/tty`, since the script is curl's
  pipe) "Turn it on now? [Y/n]" and runs the script with sudo; no, no terminal, or a failure leaves
  a `Sandbox   off until you run: sudo sh ...` line in its summary. `ARTEMIS_SANDBOX=yes|no`
  answers without asking. Once the profile exists, updates ask nothing.
- No GPU (a virtual display, a VM): Chromium gives no WebGL at all and the cosmos is WebGL, so the
  shell passes `--enable-unsafe-swiftshader` on Linux (inert with a GPU) and WebGL falls back to the
  CPU. The site gets that WebGL too, where Chrome would give it none, so the terminal says so once
  (`Shell.webgl()` is Chromium's `getGPUFeatureStatus().webgl`). Measured on Ubuntu 24.04 under
  Xvfb: no WebGL by default; ANGLE on SwiftShader with the switch; the installed `artemis` flew
  books.toscrape.com at max (20 pages, the cosmos and the Scope map drawn, 3 to 8 FPS on 4 virtual
  CPUs), and Ctrl+C saved the database, HAR and both videos
  (`docs/screenshots/linux-browser-1600x1000.png`, `linux-cosmos-1600x1000.png`).
- Before launching, `ldd` names any system library Electron lacks, instead of Playwright's crash.
- Memory in use is total minus MemAvailable (`/proc/meminfo`), not minus MemFree.
- The test helper for native dialog boxes (`tests/native-dialogs.ts`) lists the process's X
  windows of type dialog on Linux (CoreGraphics on macOS, EnumWindows on Windows).

`tests/install.test.ts` pipes the script into `sh` as curl would, against a tarball of the working
tree shaped like GitHub's, with a temporary HOME (the machine's Bun, Electron and Playwright
caches reused, so it takes seconds): installed and answering, the rc line once after two runs,
update keeps the profile and the sessions, a machine without Bun (a stand-in for Bun's installer
via `ARTEMIS_BUN_INSTALLER`), a failed download leaving the installed version working. It runs in
CI's unit set. Verified by hand as well: the real installer from GitHub on a HOME without Bun
(Bun 1.4.4 fetched, 152 packages, 249 MB), and the installed `artemis <site>` opening the owned
browser, recording into `~/.artemis/sessions` and saving the session whole on Ctrl+C.

### Windows

Verified on Windows 11 ARM64 in a Parallels VM (Bun 1.4.4, the arm64 Electron), driven from the
Mac through `prlctl` and a scheduled task in the signed-in desktop session, so the windows are real
ones on a real desktop. The whole suite runs there: 302 pass, 11 skip (POSIX-only tests and
`install.sh`'s), and 1 fail, `tests/ci.test.ts` pinning CI's Bun 1.4.2 against the VM's 1.4.4.
The installer is `install.ps1`, run as `irm https://artemis.n30.ai/install.ps1 | iex`
in PowerShell; it does what `install.sh` does, in `%USERPROFILE%\.artemis`:

- Bun from the PATH or `~\.bun`, or Bun's own `install.ps1`; then the Microsoft Visual C++
  Runtime when `System32\vcruntime140.dll` is missing. Bun's native modules need it (Electron's
  installer loads one), and a fresh Windows on ARM did not have it: the installer asks
  `[Y/n]`, downloads Microsoft's `vc_redist.<arch>.exe` and runs it quietly behind the one
  administrator prompt (exit 0, 1638 already newer, 3010 restart pending are success).
  `ARTEMIS_VCREDIST=yes|no` answers without asking; no prints where to get it and stops.
- The download, staged and swapped in as on macOS (curl.exe and tar.exe, both in Windows since
  10 1803), the dependencies quietly into `install.log`, `artemis.cmd` in `.artemis\bin`, and that
  folder on the user PATH once (and on the current window's, so `artemis` answers at once).
  `artemis update` runs the installer again (`ARTEMIS_INSTALLER`, a URL or a local file).

Verified live after the v0.4.0 release: the one-liner from artemis.n30.ai installed v0.4.0 in the
VM in four lines of its own; the installed `artemis books.toscrape.com --autopilot max` opened the
owned browser with the console exactly over the site and flew 30 pages, and one Ctrl+C in its
console saved the database, HAR and both videos (25 s, the videos' encoding) with nothing left
running (`docs/screenshots/windows-browser-autopilot.png`).

What the code does differently there:

- Paths: every `new URL(..., import.meta.url).pathname` became `fileURLToPath(...)` (the pathname
  is `/C:/...` on Windows), and the console server's command joins Vite's path with the app's own
  separator (`consoleServerCommand`).
- Vite is spawned by its own entry (`node_modules/vite/bin/vite.js`) under Bun, in the launcher and
  in the tests: killing a `bun run dev` wrapper left the server running on Windows.
- The header's ARTEMIS figures (processes, CPU, memory) come from Electron's `app.getAppMetrics()`
  on Windows, which has no `ps` (`appMetricsUsage` in `server/machine.ts`).
- No menu bar in the window (`removeMenu()` off macOS, as on Linux), no `--ozone-platform`; the
  sandbox is Chromium's own.
- Ctrl+C: the launcher's console gets a console control event, not a signal to a process group.
  Measured with a real `CTRL_C_EVENT` sent to the console Artemis runs in: "Saving the session",
  then the database, HAR and both videos saved, Electron gone, exit 0, as on macOS
  (`tests/artemis-cli.test.ts` runs Artemis in a console of its own and sends it the same way,
  `pressCtrlC` in `tests/kill-tree.ts`).
- Playwright starts Electron through a shell on Windows, and its close ends that shell: once, in a
  full test run, Electron outlived it with a site's dialog box up. Artemis's close now waits up to
  three seconds for Electron's own pid to exit and ends its tree if it has not (`endOrphan` in
  `server/shell.ts`, Windows only); `tests/shell.test.ts` checks nothing of the browser is left
  running after closing with the box up. The tests' window lister (`tests/native-dialogs.ts`, EnumWindows; a dialog box is a visible
  `#32770` window) and cleanup (`taskkill /T`) take the whole tree.

Test seams for Windows: `tests/install-windows.test.ts` evaluates `install.ps1` as `irm | iex`
does, against a tarball of the working tree, with `USERPROFILE` moved to a temporary folder (the
user PATH lives in the registry, so it is read before and put back after): installed and
answering, the PATH entry once after two runs, update keeping the profile and the sessions, the
Visual C++ Runtime missing and declined (`ARTEMIS_SYSTEM32`), a failed download leaving the
installed version working. It is skipped elsewhere, as `tests/install.test.ts` is on Windows. The
test helpers need nothing Windows lacks: the self-signed certificate is a fixture
(`tests/fixtures/`), another process reads a session database with Bun (`tests/sqlite-outside.ts`,
not the `sqlite3` command), and temporary folders are removed with retries
(`tests/remove-tree.ts`: Electron's helper processes hold the profile for a moment after the app
closes, and Bun's `rm` ignores `maxRetries`). The headless Chromium of the integration tests gets
`--use-angle=metal` only on macOS.

### The launcher's terminal

`bun run artemis [website] [--autopilot slow|regular|max]` (`-a`, or `1` to `3`; `--help`).
Arguments are read by `server/cli.ts`: the website like the console's own field
(`normalizeTarget`: `example.com` becomes `https://example.com/`); the autopilot needs a website,
and an unknown level, option, second website or non-address is refused before anything starts
(exit 2, the reason and the usage). With `--autopilot`, the launcher waits for the site's first
page, then presses D in the console once per level, the operator's own control, so the card's
squares, the MODE readout, the glow and the flight bar follow as if typed; it checks the shell's
speed after each press and says so if it did not take.

The terminal (`server/terminal.ts`, no dependencies) opens with a large ARTEMIS in block letters
(ANSI Shadow, 55 columns: gold faces lit from above, Egyptian-blue shadows, the Cosmos palette),
the subtitle and version, then what this run is (console address, website, autopilot level and
what it does, profile, sessions folder) and the Ctrl+C hint. Under 59 columns the title is one
line (`A R T E M I S`) and the hint splits. Then one notification per event, `time ◆ TAG message`,
tags in fixed columns and every path starting in the same column, underlined:

| Tag | When |
| --- | --- |
| ARTEMIS | starting the console's server, owned browser open, opening the website, closed without a session |
| SESSION, HAR | the moment the session starts: the website recorded, the database's and the live HAR's full paths |
| AUTOPILOT | engaged at a level, a new speed, off (D or a hand on the site), progress every ten pages, the site covered |
| SITE | what the autopilot did for the site: a dialog answered, a popup closed |
| WARNING | the autopilot stopped (and why), it did not engage, an untrusted certificate accepted for the site, quitting without saving |
| RECOVERED, CLOSING, SAVED | an interrupted session's videos put back; saving on Ctrl+C; each file saved |

The flight's notices come from the driver (`startAutopilot({ onEvent })`, `shell.onAutopilot`):
its own reports, plus the speed it reads, which it polls every 200 ms. Three quick presses of D
read as slow, regular, max there, so a burst counts once it has held for half a second
(`settleSpeeds`): one "Engaged at max". The launcher's own presses do not rely on that window:
it tells the settler the level it is pressing towards (`expect`), the speeds on the way are never
said however slow the machine (one verified press took over 15 s at load 60, which printed
"slow, regular, max" before), and the change is said when the level arrives, when the launcher
gives up (`release`, with its warning), or after a minute as a last resort. The pages counted are those it went to; the page it
started on was already open (Home and three links: "3 pages visited").

Colour: truecolor when the terminal says so (`COLORTERM=truecolor`, Tabby here), the nearest of
the 256 colours otherwise, plain text for a pipe or `NO_COLOR`; `FORCE_COLOR=3` forces truecolor
(how `docs/screenshots/terminal.png` was taken: a real run, its ANSI output rendered in Chromium).
Vite starts as `consoleServerCommand` says: its own entry (`node_modules/vite/bin/vite.js`) run by
the Bun running the launcher, with `--logLevel warn`. No `bun run dev` wrapper, so no echoed
`$ vite ...` line and no second `--port`, no Node needed, and neither its banner nor its request
lines bury the notifications; its warnings and errors still show.

## The live cosmos (owned browser)

In the owned browser the Cosmos is the recording, never the emulated network: it starts empty and
grows as the operator (later the autopilot) browses. The recorder emits small events as it writes
(`src/site-events.ts`: page view, commit, request, response); `server/site-feed.ts` delivers them
to the console every 150 ms over the machine feed's path, only once the console listens; and on
every console load it first sends a reset and the whole session from the database, so a reload
rebuilds the same cosmos. In an ordinary browser the first such event switches the cosmos over
(the integration test feeds it that way).

`src/site-model.ts` turns events into the drawing (observations only, nothing guessed):

| Node | What | Look |
| --- | --- | --- |
| Page | an address with its query (parameters in name order, tracking ones such as `utm_` aside) and without its fragment; outside the scope the path alone (a sign-in provider's handshakes are one page); the database keeps full URLs; hanging under the page it was first reached from; the first page is the core | the core a white hexagon; pages reached from it are sections (large), deeper pages relays; labelled; sign-in pages on other hosts are pages too, in amber |
| API call | a dot of its page: a first-party `fetch`, XHR, beacon or stream, one per method and path: `GET /api/map` | small, light blue |
| File | a dot of its page: a script, style, image or font from the scope host or its subdomains | small, in the cloud's blues |
| Outside request | a dot of its page: anything from a host outside the review scope, named by host and path | small, amber (the view's attention accent) |

Every request is a dot of the page that made it, so two pages calling the same endpoint get a dot
each and no line runs from one page's cloud to another's (the earlier shared endpoint and service
nodes drew lines across the whole cosmos). A node that answered with an error status or failed is
an anomaly (lens 5). Clusters (lens 2) colour each section's branch. Scope (`E`, where Regenerate
sits in the emulated cosmos) hides and shows everything outside the scope host and its
subdomains; selection follows its node.

The model only grows and ignores events it has seen, so live events and a replayed snapshot
cannot double anything.

### Geometry: a computed radial tree, like the sketch

The recorded cosmos takes the emulated cosmos's shape, but every node is an observation: the core
at the centre, the pages reached from it evenly around it (the first straight up, then clockwise;
six make a hexagon), deeper pages further out along their branch, and each page wearing its
requests as a sunflower cloud. Each node hangs on exactly one line, to its parent.

- Pages sit on rings by depth from the core, far enough apart for the widest clouds on either
  side. The core's pages always get equal slices of the circle (the rings are pushed out until
  the largest section fits its share), so sections sit evenly around the core however unequal
  they are. Deeper, each branch takes a slice sized to what it holds on every ring, spare angle
  shared out evenly; sub-pages share at most 120 degrees of their parent's slice, centred on it.
- A site too big for cosmos.gl's space (4,096 units) is drawn smaller, all of it alike: the same
  shape, so still nothing crosses; only the clouds grow denser.
- So no drawn line can cross another: children stay inside their parent's slice on the next ring
  out, and no fan is wide enough to swing a line across. A walk from page to page is a straight
  line out from the core: a flow reads as a line.
- Navigation that the tree does not draw (back to an earlier page, across sections) is kept as
  routes: cross links, invisible in the overview and lit by the Routes lens (4).
- Places are computed from the whole model (outside the scope too), so Scope only hides; the same
  model always gives the same places.
- The drawing is computed, not simulated: every node is pinned, the simulation stays off
  (`render(0, ...)`), and growth glides every node to its new place (cosmos.gl's own position
  transition, 450 ms; Scope snaps, because it renumbers nodes). Until the operator aims the camera,
  it frames where the nodes are going (`fitViewByPointPositions`), not where they are mid-glide.
- The geometry is written screen-minded (y down) and flipped once into cosmos.gl's space, whose y
  points up. The honeycomb before it was drawn upside down: its "top first" ring started at the
  bottom. Unit tests could not see it (they read space coordinates); the integration test now
  compares where the labels land on screen.

Rejected on the way: free force layout (the core wandered; a dozen nodes knotted into one dot);
the honeycomb with floating, shared endpoints and services (lines from every page to every shared
node crossed the whole picture: the user's report); and "balloon" circles per branch (a long flow
claimed a circle as wide as itself and pushed every section out to 5,600 units, beyond cosmos.gl's
4,096 space; the ring layout keeps the same site within 900).

cosmos.gl cannot measure a graph with no points (reading positions or fitting the view throws),
and the owned browser now starts with one: `fitAll()` and the position reads do nothing on an
empty graph. Found by the end-to-end shell test (Engage framed the empty graph); pinned by a unit
test that fails without the guards.

Screenshots (`scripts/screenshots-recorded.ts`: Wikipedia, branches two pages deep from the main
page, never the same page twice): `cosmos-recorded-landing.png` (V lands on the current page),
`cosmos-recorded.png` (the whole site, Focus toured to its end: the core, its sections evenly
around it, sub-pages outward, a cloud on every page), `cosmos-recorded-scope.png` (Scope: only
en.wikipedia.org; nothing moved).

Not yet: actions between a page and the requests they caused (the event contract carries no
actions yet), a pulse when a node is added, page titles and full-URL lists in a node panel.

## Tests

- `tests/target.test.ts` — website normalisation (bare domains, rejected schemes) and engaging the console with and without a valid address.
- `tests/views.test.ts` — view order and depth, the Page view kept but hidden (V cycles Browser <-> Cosmos), palettes carry the approved values and the same tokens.
- `tests/controller.test.ts` — view/lens state, transition lifecycle, landing on the current page when pulling back from the Browser (selected, focused, zoomed in on, labelled, announced; an earlier selection gives way), the first layout's auto-fit and its cancellation by any operator camera move (landing, Focus, wheel/drag), Focus absorbing Vision (real controller, fake GPU boundary).
- `tests/commands.test.ts` — one card in every view: the same nine commands and keys (A S D / V F I / P R X), Scope for Regenerate in every view when recorded, V hints for the two shown views, I opening and closing the Interceptor, lit while open, with the card unchanged (no card of its own; only the settings replace the view card), Links on L without a slot and silent over the settings, Hold without a key, no Browser placeholders; the Page view's depth logic in the controller, Page subgraph (BFS) and framing, minimap context.
- `tests/interceptor.test.ts` — the Interceptor's traffic without a browser: the sample capture is real-shaped (http and websocket, answered, failed, dropped and held, full headers and bodies, a 404 and a 503, deterministic ids in time order); only the operator's own held requests are actionable, observed traffic is history; arming says so and disarming releases what was held; holding needs an armed proxy and refuses otherwise; a held request can be edited (method, address, headers, body, marked edited), forwarded as edited or dropped, and nothing else can be; a reset returns the sample; host and path read as a person reads them; a filter matches method, host, path, status, kind and protocol; the summary counts what was seen, the bytes it moved, an error status or a request that never answered (a 101 socket is not one); sizes and times in human units; the recording folds a request and its response into one entry (in flight, then answered, failed, a socket, a repeated event changing nothing) and replaces the sample once, then grows, while an event that is not about traffic leaves it alone; the strip is the four named lenses on 1-4, Overview being the neutral state rather than a tab.
- `tests/integration.test.ts` (added) — B is the Backdrop layer: off by default with no element; B puts a glass exactly over the slot that takes no click (the slot's centre still belongs to the page), 12 to 35% opaque (the old veil was 55%), the console saying so; B again removes it.
- `tests/integration.test.ts` (added) — in the owned browser the site shows through the slot untinted: with the document marked as the shell, the slot's computed background is transparent with no image (fails with the 55% backing and the grid).
- `tests/integration.test.ts` (added) — the Scope map wears the same frame as the other panels (the panels' own `.frame` paths match the command card's, `bg,line,line`; fails with FrameCorners' eight lines) and the bottom row is the map, the console and the card: no companion box, the console starting 8 to 24 px after the map.
- `tests/integration.test.ts` (added) — labels stay put while the cosmos grows: with Artemis reading and the recorded cosmos fed two more pages, every marked label and her reticle are the same elements afterwards and none ever set opacity 0 (fails when the layer rebuilds on growth); with both players on, the glow's `--glow` is neither `--player` nor `--alert`.
- `tests/recents.test.ts` — the recently engaged list: empty and malformed storage give an empty list, remembering puts the newest first with one entry per address and keeps five, a path is distinct from the bare host, ages read as a person says them (just now, 5 min ago, 3 h ago, yesterday, 4 days ago).
- `tests/player-two.test.ts` — Player Two: her colour is the ARTEMIS tag purple (#9fb6ff) in every palette and on her AGENT notices; every palette names her colour and the app exposes `--player`; the node she reads is full in it, her trail tinted toward it, the links she walked in it; D is Artemis in the Cosmos (emulated and recorded) while the Browser keeps the autopilot; D starts her at the core and says so, D again stands her down keeping the trail; her walk is deterministic, never repeats a node and reaches every anomaly, each becoming a finding with a note; a finding stays after she stands down and after Clear.
- `tests/autopilot.test.ts` — the autopilot's control: D steps off, slow, regular, max, off, each step said and sent to the shell; outside the owned browser it says where it flies; the shell's reports (progress with time left, the site covered, the operator taking the controls); time left in plain words; the command flies the yoke, shows the speed as three squares and lights in flight; D is Artemis in the Cosmos. What it did for the site (a dialog answered, a popup closed) shows on the console as a note, unless the flight was turned off. The flight bar's words: `AP 12/40 · 3 MIN` and its percent from pages visited of pages known, `12/40` when narrow, `AP · STARTING` with no fill until the first report or with nothing known, `<1 MIN`, hours past an hour.
- `tests/autopilot-plan.test.ts` — the flight plan over a fake site with a browser's history, every navigation fed to the real cosmos model: branch by branch with a return to the page between its links, sections first (the exact sequence of follows, backs and trips to a page), and the cosmos a tree around the core (fails when the return is removed); recorded pages never visited again while their links are explored; nine products, three visited; sign-out, log-out, delete, mail, phone, script, file, other-host and same-page links never followed, a subdomain followed; a dead link, a redirect out of the scope, a Back that lands elsewhere and a loop all passed; the stop flag; stopped during a page's dwell, the site stays where it is (no Back); progress with time left from the measured pace; templates and link verdicts. The answer to a site's dialog while it flies: OK to an alert, Leave to leave-this-page, Cancel to a confirm, a prompt or anything new. Menus built on demand (a fake site whose menu shows its children only when a control is opened, as an accordion, with a dropdown whose links sit hidden in the page): unfolded three levels deep, every screen behind them visited by the path that shows it (fails without the unfolding: nothing visited, the site said covered), never past the third level, never a control named delete, never signed out; a menu repeated on every page opened once per flight; a page whose only links are behind its menu still explored; four Mode.aspx?NavLinkID= screens from a menu all visited (not sampled). Templates and verdicts by query too: id-like values stand for any, other values name the page, tracking ignored; App.aspx?comp=A, B and C are three pages visited, not one.
- `tests/page-load.test.ts` — the loading bar's progress: none without a load; a load starts low and creeps without reaching what the commit brings, never decreasing; each later phase raises it from where it was and never goes back (fails when a backwards signal is accepted); done fills the field for a moment then the bar is gone; a failure ends it the same way; late signals of a finished load, or with no load, change nothing; a new page starts the bar again from the bottom, even mid-load.
- `tests/autopilot-state.test.ts` — the shell's autopilot state: speeds 0 to 3, anything else off; an action during the autopilot's own click, or reported just after it, is the autopilot's, others the operator's; the operator's input while it flies disengages it once, its own input or input while off does not; old acting windows are forgotten.
- `tests/autopilot-flight.test.ts` — the autopilot in the Electron shell against a fixture site (a nav bar on every page, five products, a Sign out link that counts its hits, a mail link): pressing D three times flies at max until the console says the site is covered with ten pages visited, never Sign out and never more than three products, the cosmos from the recording is a tree around the core (sections under the core, their pages under them), and every recorded action is an autopilot click (fails when the shell records every action as the operator's); the top bar's flight bar showed real figures (`AP n/m` with a value) during the flight and was gone after it (fails when the bar ignores the reports); the slow speed scrolls a long page down and stays on it; a click in the site during a slow flight disengages it, the console says so and the site stays where it was (fails without the preload's pointer report). A site that talks back (an alert, a confirm whose answer it reports, a popup, each on load): at max it covers the site, the confirm gets Cancel, the popup is closed, the console says each, and no native box is left (fails when the autopilot leaves dialogs alone: the flight never ends; fails when popups are left open); at regular, right after it answers an alert it has moved on and no box is left (fails when it stays its 3 s); landing right after a page talked back loads that page again and no box is left (fails without the reload). Native boxes are counted with `tests/native-dialogs.ts` (CoreGraphics window list, on or off screen). A one-address application whose menu arrives from an API after load and is built on demand (sections as in-page links build their categories, categories build App?comp= links), with a dropdown button holding Reports and a user menu holding Sign out: at max it covers the site with 5 pages visited (failed before: 1 page, the site said covered), every screen hit, never signed out, each screen its own page under Welcome in the cosmos, every action the autopilot's click, the menu clicks recorded and the four screens opened by clicks.
- `tests/settings.test.ts` — the configuration view's settings: the sketch's seven categories in order, one LLM connection per role, only Sound live; defaults (sound on, subdomains in scope, video and HAR kept); saved settings come back, missing options take their default, unknown ones are dropped, a broken store gives the defaults; search by option words or category name; change counting; the sound default decides muting at start. The session: ticking changes only the draft, Apply saves it and the sound default applies at once; closing discards and says so; Reset, Defaults and Discard; Next walks only the categories a search found. The settings card keeps A and S on top and V in the middle with the right hints; the native site steps aside while the settings are open.
- `tests/integration.test.ts` — real Chromium against an isolated Vite server: the header shows a live FPS readout and `--` for machine figures outside the owned browser; C folds the panels away and back in both views, the header switch does the same, and a view change leaves them as they were; the entry screen refuses to start without a website and carries the address into the console, and a new tab on the same machine lists the web apps engaged before under the field (newest first, small text, below the field) with one click engaging one again; Engage lands in the Browser view; V pulls back to the Cosmos and returns, palette variables change, the one card keeps its nine commands in place, no Page view on the way; the Cosmos opens on the current page (selected, label at the stage centre, zoom readout x4, named in the readout) and stays there while the first layout settles; the stage shows the old view until the midpoint, reduced motion still completes, lenses keep working; fed recorder events, the cosmos becomes the recording and grows live with labelled pages, V lands on the current recorded page, the camera stays put as it grows (the zoom it landed at), the core stays exactly at the centre of the space, the first page reached from it sits straight up with the next one further out on the same line, and on screen (by where the labels land) the first section is above the core, Scope (where Regenerate was) hides the outside host and brings it back, with no page errors; a big recording (nineteen pages of fifty calls) whose current page is a handler leaf at its edge: V centres that leaf with the core's label on the stage too, the selected label shows and no two shown labels overlap (fails with the fixed x4 landing; fails without labels giving way). The address strip: small Back, Forward and Reload right after LIVE PAGE, in order; Back and Forward off in an ordinary browser; the address editable (new GET parameters load in the frame, a typed key is not a hotkey, Escape restores, a non-address goes nowhere and says so); Reload gives a fresh load of the same address. While a slow page (held by the test) loads, a progressbar "Page loading" covers exactly the address field and rises, the field is busy and the state reads LOADING; once the page answers it reaches 100, goes, and the state reads LIVE; Reload shows it again. The autopilot's progress lives in the top bar: off before D; with D the frame-rate graph's box becomes a progressbar "Autopilot progress" exactly over it, starting (no value) with the graph dimmed; still there with the panels folded and in the Cosmos; gone with the graph back when the flight stops; at 1280 wide the longest figures still fit (the short label) and the header does not overflow. While the autopilot is on, a glow covers the window's edges (the whole viewport, taking no click: a click at the edge never lands on it), with an inset shadow that breathes, faster at each speed; it stays in the Cosmos and goes when D turns the flight off; under reduced motion it holds steady. Autopilot: D in the top-right slot with three squares under the yoke and inside the button, no placeholders left; each press fills one more square, lights the button and changes the MODE readout (SLOW, REGULAR, MAX, then REVIEW), saying where it flies outside the owned browser; in the Cosmos the card is the same, D still the autopilot and Artemis on P. The console page is titled `Artemis` and its favicon is `/icon.svg`, the header's mark (the hexagon path and core). I is the Interceptor, on the card: nothing is picked on the strip at the start (Overview is gone as a lens, so no tab is selected), the strip reads `1 Clusters 2 Hubs 3 Routes 4 Anomalies`, the button sits sixth on the card with `aria-pressed` following the panel, the card keeps its nine commands while the panel is open (no Arm (A), the title still the view's), and the panel opens over the stage with the live page beneath it (the point at the slot's centre belongs to the panel, not the page; the shell also takes the site aside, pinned in `tests/shell-logic.test.ts`), showing sixteen requests with a held one, a websocket tag and a failure, the counters reading ERR and WS; I again closes it, the card's own button does, Esc does too, and so does picking a lens (which takes the lens in the same press). The panel inspects, edits, forwards and drops: a held request is selected at the start and read whole with its headers and an editable body, editing marks it EDIT in the list and keeps it held, Forward takes it out of the queue (the row then reads its 200), Drop leaves a dropped row, the panel's own ARM lights PROXY ARMED and sets `aria-pressed`, HOLD works once armed, and the filter narrows the list to the one 404 while the count reads `1/16`.
- `tests/metrics.test.ts`, `tests/quality.test.ts` — frame statistics, machine CPU/memory/process-tree parsing (vm_stat on macOS, `/proc/meminfo` on Linux: total minus available), graph pixel-ratio budget.
- `tests/platform.test.ts` — what the shell needs from each system: on Linux `--ozone-platform=x11` (none on macOS or Windows); Chromium's sandbox on Linux by user namespaces where nothing restricts them, on Ubuntu 23.10+ only with Artemis's AppArmor profile, else by the setuid helper only when root-owned and 4755, else off; the warning naming `sudo sh <app>/scripts/linux-sandbox.sh`; the libraries `ldd` cannot find.
- `tests/sounds.test.ts`, `tests/debug.test.ts`, `tests/debug-page.test.ts` — action routing and override persistence; catalogue integrity; the soft family's rules; `/debug` in real Chromium: every synthesized preset plays without errors, a pick applied on `/debug` is what the real console's hover plays, Reset restores the defaults.
- `tests/session-store.test.ts` — the session database: target and scope; actions belong to the page view open at the time and credit the next page view (also when reported late, never long after); requests credited to the latest earlier action in their page view, re-credited when an action arrives late; the actor column; typed values kept with password fields marked; responses with status, headers (credentials marked sensitive), body and timing; request bodies; bodies stored once by hash; missing bodies noted (too large, unavailable); the file opens in another process; a checkpoint puts everything written into the file itself, so a copy of the `.sqlite` alone holds the page view, the request and its body (fails without it: the copy has no tables); body, sensitive-header and scope policies.
- `tests/recorder.test.ts` — the recorder in the Electron shell against a fixture site with a third party: Home, Contact, Load map, a form with email and password, Send. The session file holds the three page views with the actions that led to them, the six actions in order with role, name, value and sensitivity, the page-load API call and the button's API call with their JSON bodies, documents with bodies, styles and images without, the third-party pixel outside the scope, the form post with its body, and the cookie headers marked sensitive; nothing of the console's own traffic. Written as it happens: while the session is still open, `sqlite3 -readonly` in another process sees the three page views and the map call with its body, and within a second a copy of the `.sqlite` alone holds them too (failed before: all of it sat in the `-wal` side file, the copy had no tables). The HAR beside it is live as well: within a second it is a valid HAR (spec checker) whose map call carries the session cookie and its JSON body, with the typed form post as sent and the logo listed with size and type (fails without the live HAR: no file until close); the map call sent again with only the HAR's headers gets in (200, the tiles) where the same request without its cookie is refused (401): another tool needs no sign-in. Next to the database: a WebM video of the website and of the console and a HAR holding the site's API call with its body and none of the console's requests, all listed in the `artifacts` table, with no temporary folder left behind; after close the HAR is still valid and Playwright's own HAR player serves the Contact page from it in a fresh browser without one request reaching the site. Meanwhile the console's cosmos became the recording, live (the two pages, the shared config endpoint, the map endpoint, the outside host); V lands on `/contact`; a console reload rebuilds the same cosmos from the database. The fixture page reads its config before the test moves on (clicking away mid-call cuts it off, and Electron then reports it neither finished nor failed: recorded as open, which made the assertion flaky). Closing the way a person does keeps the recording whole: closing the window, and Cmd+Q, each still produce the HAR, both videos, an ended session and no hidden folder (both failed before: no HAR).
- `tests/readme.test.ts` — the README opens with the visuals (hero, the dive as a GIF with its MP4, the features band) before the badges and the technical sections; every image it shows is in the repository, the GIF under 10 MB and the stills under 2 MB. The visuals come from `docs/readme/make.tsx` (a running dev server; the dive is a CDP screencast assembled by ffmpeg, and the script warns when the machine is too busy to capture 40 fps).
- `tests/ci.test.ts` — what the CI job on Linux runs: a test file that imports Playwright or the isolated Vite server needs a browser and stays local, every other one is a unit file `bun run test:unit` runs (`scripts/test-unit.ts`), every test file lands in exactly one set (the seven browser files named); the workflow runs install with the frozen lockfile, check, build and the unit tests on `ubuntu-latest` with the Bun version in use and without the Electron binary download.
- `tests/recordings.test.ts` — recovering an interrupted session from its folder's manifest: the videos move next to the database and are listed in it; a launch that never opened a website is removed; the recording in progress and folders without a manifest are left alone.
- `tests/artemis-cli.test.ts` — `bun run artemis <site>` (the package script, its `bun run` wrapper included) in its own process group, given one SIGINT to the whole group as a terminal Ctrl+C does (the wrapper passes it on, so the launcher receives it twice): read as one press, exit 0, "session saved", the database, both videos and the HAR, no hidden folder (without the signal handling it exits 130, the reported symptom). Killed outright instead (`kill -9` to the launcher and its Electron) while a fixture site browses itself (Home reads its config, moves on to Next, which reads its own): another process read both page views and both config calls completed live, with the open page's body, and after the kill a copy of the `.sqlite` alone still holds them, with the session marked never ended (fails without the recorder's checkpoint: the file alone has no tables; checked again with the checkpoint made a no-op); the HAR beside it is valid and holds both config calls, the second with the session cookie Home set (fails with Playwright's HAR: none survives a kill). Before the Ctrl+C, the terminal already shows the welcome (subtitle, block letters) and the database's and the live HAR's full paths, printed the moment they were created (failed before: only "owned browser open", paths at close). `--autopilot max` on a four-page site where every page links to the others: the welcome says max and what it does, one "Engaged at max" (no slow or regular on the way: failed before `settleSpeeds`), "The site is covered: 3 pages visited", the live database's clicks all the autopilot's, then Ctrl+C saves it (failed before: no flag). A failed run's Electron is killed by its profile path (Playwright starts it in its own process group; two strays were found this way). On Windows the same Ctrl+C is a console control event sent to a console of Artemis's own (`start`), and it is followed by nothing left running.
- `tests/install.test.ts` — the one-command install: `install.sh` piped into `sh` as curl does, against a tarball of the working tree shaped like GitHub's, with a temporary HOME: Artemis in `~/.artemis/app` with its dependencies and Electron's binary (nothing left to fetch on first launch), only the installer's own steps on screen (no package list, at most ten lines), the `artemis` command answering with the profile and sessions in `~/.artemis`; one PATH line in the rc file after two runs; `artemis update` replaces the app and keeps the profile and sessions; a machine without Bun gets it from Bun's installer (a stand-in) and the command finds it there; a failed download says so and leaves the installed version working; a failed `bun install` (a lockfile that disagrees with its manifest) prints what bun said and leaves the installed version working; by default the latest release, read from where a stand-in GitHub's `releases/latest` redirects (`ARTEMIS_GITHUB`), and `ARTEMIS_VERSION=main` the branch; no release found stops with how to install anyway; where AppArmor restricts user namespaces (a stand-in `/proc` via `ARTEMIS_PROC`, a stand-in sudo via `ARTEMIS_SUDO`) yes runs `sudo sh <app>/scripts/linux-sandbox.sh`, no names that command in the summary, and with the profile in place (`ARTEMIS_APPARMOR_DIR`) or user namespaces open there is no step; the README, the script's header and `artemis update` all use `https://artemis.n30.ai/install.sh`.
- `tests/install-windows.test.ts` — the one-command install on Windows: `install.ps1` evaluated as `irm | iex` does, against a tarball of the working tree, with a temporary `USERPROFILE`: installed and answering, the user PATH entry once after two runs (the registry value put back after), `artemis update` keeping the profile and the sessions, the Visual C++ Runtime missing and declined stopping with Microsoft's link, a failed download leaving the installed version working. Windows only.
- `tests/cli.test.ts` — the launcher's arguments: a website as typed (bare domains get https), the autopilot by name or number before or after it, refusals with their reasons (no website, unknown level, unknown option, two websites, not an address), `--help`; the usage names the command as it was run (`artemis` with `artemis update`, or `bun run artemis`) and `--help` ends with where the profile and the sessions are; the console server is Vite's own entry run by Bun, one `--port`, no `run` wrapper; the real command exits 2 with the reason and usage before starting anything, `--help` exits 0. The terminal: six rows of block letters spelling ARTEMIS, subtitle and version, the five fields, the Ctrl+C hint; with no website or autopilot, what to do instead; under 59 columns a one-line title whose lines fit; colour only where it can show (NO_COLOR, pipes), truecolor or 256 colours painting the same text; notifications as `time ◆ TAG message`. The flight's words (engaged, speed, off, progress every ten pages, covered, stopped, notes) and quick presses read as one change; the launcher's own presses held until the level it asked for arrives (however long they take), said at once when it gives up, after a minute at the latest. An untrusted certificate is a warning naming origin, reason, issuer and expiry.
- `tests/har.test.ts` — the live HAR from the session database, checked against the HAR 1.2 specification's required fields (`tests/har-spec.ts`: types, ISO dates, page references, timings summing to `time`, underscore custom fields): valid from the first page on and after every flush, entries in completion order, titles arriving late; the session whole and unmasked (Cookie and Authorization headers as sent, request cookies parsed, Set-Cookie split per line and parsed with path, domain, Expires and Max-Age, HttpOnly, Secure; the URL-encoded post as text and params; query string; status text, HTTP version, wire sizes); text bodies as text, binary as base64, assets with size, type and a comment and no bytes, missing bodies saying why; timing phases (blocked, DNS, connect, TLS, wait, receive; mutation-checked); failed requests with `_error` and unanswered ones with a comment; `exportHar` in start order, also on a schema 1 session without the new columns; `bun run scripts/har.ts` writes `<session>.export.har` and says where.
- `tests/site-model.test.ts` — events to drawing: pages keyed by address and query (tracking parameters aside, parameter order and fragment never counting; a one-address application's App.aspx?comp=... screens are pages of their own, labelled with their first parameter; outside the scope the path alone), linked in commit order, each under the page it was first reached from, the last one current; a page appears at its final address once its navigation commits, with the requests made meanwhile; every request a dot of its page, one per method and address (two pages calling the same endpoint get a dot each): API calls, the page's own files (subdomains in scope), outside requests marked external; errors and failures on the node that answered; replays change nothing, reset starts over; outside sign-in pages are external pages. The network: the core, sections, relays and dots, one line each; navigation outside the tree as cross links (routes); Scope drops external nodes and lines; anomalies; an empty recording. The geometry: the core at the centre and its pages evenly around it, the first straight up, then clockwise, even when one section holds far more than the others; no drawn line crosses another on a site with sections, sub-pages, a chain through a sign-in provider and back-and-forth navigation (checked segment by segment, with and without Scope; fails when sub-pages may spread around the full circle); every node on exactly one line, to its parent; each page's dots nearer their page than any other, none on top of another; sub-pages farther out than their parent, within 113 degrees of straight on; a walk is a straight line out from the core; Scope and recomputation move nothing; a site too big for the space (a 60-page flow) is drawn smaller, inside it, the core still at the centre; every node fixed.
- `tests/recorded-cosmos.test.ts` — the controller with the recording: the first events replace the emulated network; growth keeps every node; V lands on the current recorded page, selected and centred with every node in the frame (no fixed close-up), a lone page at a sensible width, or says nothing is recorded yet; Scope hides and restores outside hosts with the selection kept on its node; Scope replaces Regenerate, which refuses; drawn, not simulated (every node pinned, no simulation start, the first nodes arrive in place, growth glides, Scope snaps, Hold and Clear never release a node); routes hidden in the overview and lit by the Routes lens; whole-site framing with room for labels; the core a hexagon in both cosmos; an empty graph is never measured; the camera frames where the growing site is going until the operator aims.
- `tests/shell-logic.test.ts` — where the native site view goes (shown only engaged, in the Browser view, not diving, and never under a panel over the stage: the configuration view or the Interceptor), which clicks pass through to the site (everywhere but the panels), resuming the engaged website after a console reload (garbage, non-web addresses and refusing storage resume nothing).
- `tests/shell.test.ts` — the owned browser as an Electron shell under Playwright, windows hidden: launching without a console server fails fast and says why; a fixture site that refuses framing and hides its body unless it is the top window (the Microsoft sign-in defense) runs top-level and visible under the console, with no iframe, sits exactly in the slot, and is followed through a redirect by the address strip; `V` typed in the site dives (the site view steps aside and returns on the same page), `v` typed in a site field stays in the field; clicks pass through over the site and stay over the header; a page that calls `window.close()` stays (the address strip still drives it) while a popup the site opened closes itself (fails without the Blink setting: the site view is destroyed); with the site's page gone from the shell's side, navigating, Back, Forward and Reload leave the shell answering (fails without the guards: Electron's error box stalls it); the site's dialogs are the operator's: a confirm waits for a person in Electron's native box instead of being cancelled at once by Playwright (fails without Artemis's dialog listener); when the console stops hearing the pointer, the site's own pointer reports hand the clicks back under the command card and when the pointer leaves the site view upward, and keep them with the site over the open page (fails without the reports); a `target="_blank"` link loads in the site view (no bare window) while a sign-in popup opened with window features still opens; a console reload comes back engaged on the same site page without sending the site back to the start; machine readouts arrive; the shell carries Artemis's icon (1024x1024, reported in its state); on Linux the sandbox is the one the system allows and `--no-sandbox` is passed only when it allows none (elsewhere never); the console has WebGL even on a display without a GPU (fails under Xvfb without the SwiftShader fallback); the console covers exactly the window's content, before and after a resize, with no menu bar in the window (fails on Linux without `removeMenu()`); the native title bar is dark (`nativeTheme` source dark, dark colours in use); the site's developer console holds the site's own message and no "Electron Security Warning" (fails without `ELECTRON_DISABLE_SECURITY_WARNINGS`). The address strip drives the site: Back and Forward dimmed after Engage (the blank start page is not history), an edited address with new GET parameters loads in the site, Back and Forward walk its history, Reload loads it again from the site, keys typed in the address are not hotkeys. A slow fixture page (answer held 1.2 s, document in two parts, a slow image) gives the console exactly started, committed, DOM ready, done, with the bar shown, at Engage and again for a link clicked in the site. A site on a self-signed certificate (generated with `openssl` for the test) opens, its accepted error is listed once in the shell's state (origin, `net::ERR_CERT_AUTHORITY_INVALID`, issuer) however many times it loads, and reaches the Bun side (fails without the handler: the site view never reaches the page; fails with a silent handler: nothing listed).
- `tests/owned-browser.test.ts` — the earlier framed owned browser (still in the tree, no longer launched): CSP/cookie rewriting; machine readouts (CPU, ARTEMIS, MEM) arrive from the Bun side; a framable site goes live in an ordinary browser and fills the stage edge to edge; clicking into the page shows the keyboard hint there; a site refusing framing stays blank in an ordinary browser and works, with its session, in the owned browser, where `V` still switches views with the keyboard inside the page. Links aimed at the top window or a new tab, and redirects, stay inside the frame and land on the final address with no extra window.

## Browser view: the real website

The website fills the stage edge to edge, from a glass address strip under the header down to the
bottom of the screen; the bottom panels float over the page, each on its own glass, so the page
stays visible and usable around them. The strip reads like a browser's: `LIVE PAGE`, three small
buttons (Back, Forward, Reload), the address the browser is on, and the state (`EXTERNAL` or
`OWNED`, then `CONNECTING` / `LIVE`). The address is editable: rewrite it (its GET parameters
too) and press Enter to go there; Escape puts back the address of the page shown; something that
is not a web address goes nowhere and the console says so; keys typed there are text, not
hotkeys. In the owned browser the buttons drive the site's own history (`site-go` over the
bridge); Back and Forward are dimmed when there is nowhere to go, and the blank page the site
view starts on before Engage never counts as somewhere (the right-click Back had that flaw too;
fixed). In an ordinary browser Back and Forward stay off (a cross-origin frame's history is out
of reach, and the top window's history would take the console with it); Reload and the address
reload or re-aim the frame. These navigations are recorded as page views like any other; the
buttons themselves are not recorded as actions yet (Back/Forward/Reload actions were left for
later).

While a page loads, the address field itself is the progress bar (the user's idea): a soft fill
sweeps under the address from the left, fills the field when the page has loaded and fades; the
state readout says `LOADING` meanwhile and the field is `aria-busy`; the bar is a progressbar
named "Page loading" for tests and assistive technology. No browser knows a real percentage of a
page load, Electron exposes none, so the bar eases toward a cap for each phase it has seen
(`src/page-load.ts`: started 8 to 45 %, document committed 35 to 80 %, DOM ready 70 to 95 %),
never goes back, and jumps to full when loading stops. In the owned browser the shell sends the
site's own signals (`site-load`: `did-start-navigation` of the main frame, `did-navigate`,
`dom-ready`, `did-stop-loading`, `did-fail-load` except a load cut short by a newer one); in an
ordinary browser the frame only says when it has loaded, so the bar creeps between Enter (or
Reload) and the frame's load. Same-page route changes are not loads and show no bar. The
autopilot's pages show it too. Frames: `docs/screenshots/address-loading.png` and `-1280.png`.

- **Owned browser** (`bun run artemis`): an Electron shell (`shell/main.ts`, launched under
  Playwright by `server/shell.ts`, profile in `data/shell-profile`). The website is a genuine,
  unmodified Chromium page, top-level, in a native view placed exactly where the console's slot
  is; the unchanged console sits over it in a transparent window. Over the site, clicks pass
  through to it (`setIgnoreMouseEvents` with forwarding); over the header, address strip and
  bottom panels they stay with the console. While clicks pass through, the console hears the
  pointer only through macOS forwarding, which can stop after a click in the site; then nothing
  took the clicks back and the header's buttons did nothing until V, V. The site's preload (top
  page only) therefore reports the pointer too, at most every 40 ms, and the moment it leaves the
  site view; the shell hands these to the console only while clicks pass through, and the console,
  the one place that decides, takes the clicks back under a panel or out of the site view. The
  shell remembers what the console asked for and applies it whenever the site shows, so the order
  of the two messages no longer matters.
  A page cannot close the site view (found by the user: a link handler on a back office opened its
  app in a popup and called `window.close()`; the autopilot stopped and the next navigation threw
  "Cannot read properties of undefined (reading 'loadURL')" in the shell). Electron lets any page
  close itself, which destroys its web contents (`close`, then `destroyed`; `preventDefault` on
  `close` does not stop it). Chrome lets a script close only a window a script opened, or one with
  a single history entry; the shell restores that rule with Chromium's own Blink setting
  (`--blink-settings=allowScriptsToCloseWindows=false`), so the page gets Chrome's console message
  "Scripts may close only the windows that were opened by them." and stays, while a sign-in popup
  still closes itself. And should the site's page ever be gone, the shell's handlers (navigate,
  Back, Forward, Reload, the right-click menu, the address report) do nothing instead of throwing:
  an uncaught exception put up Electron's modal error box and stalled the shell. The site's
  developer console shows only the site's own messages: Electron's development build prints
  "Electron Security Warning (Insecure Content-Security-Policy)" into every page without a CSP,
  which a reviewer would take for the site's; the launcher sets `ELECTRON_DISABLE_SECURITY_WARNINGS`
  (the warning is for app authors, and nothing of Artemis runs in the site's page). Artemis's own
  icon: the header's hexagon mark on a night tile (`public/icon.svg`, the Cosmos palette's sky
  mark and azure glow, picked by the user from six palette variants rendered on one sheet) is the
  console page's favicon and, rendered to `shell/icon.png` by `bun run scripts/icon.ts`, goes on
  the Dock (macOS, `app.dock.setIcon`) or the window elsewhere at launch (`ARTEMIS_ICON`); the
  console page's title is `Artemis`. The window's native title bar follows the dark appearance
  (`nativeTheme.themeSource = 'dark'`, one line): it sat white over the dark console. The user
  chose to keep the bar native: a band of Artemis's own above the console (hidden title bar, the
  traffic lights on a night strip, a drag region, gone in full screen) was built, worked, and was
  reverted the same evening as bugs for a feature that is not a big deal (`557bfdd`, reverted in
  `8095306`). Sites are not affected by the dark appearance: Playwright, which owns the shell,
  emulates `prefers-color-scheme: light` on every page by default (measured: the site reports
  light with the appearance dark), as it did before. Nothing rewrites the site's headers or cookies, so
  sign-in flows that refuse frames (Microsoft, PingOne, MFA) work as in any browser. A certificate
  Chromium cannot trust (an old intranet host, expired or self-signed) fails the navigation in
  Electron with no way through, where Chrome warns and lets the person go on; the site's pages
  accept it, so a reviewer still reaches the site, but never silently: the shell lists each origin
  and error once (`certificateErrors` in its state, with issuer, subject and expiry) and the
  launcher's terminal warns "Untrusted certificate accepted for ...; the site's own finding". The
  console never gets the pass. It is not yet in the session database or the HAR (a candidate: an
  observation beside the requests). The only code
  of Artemis in the site's renderer is `shell/site-preload.ts`, in an isolated world: it reports
  whether focus is in a field and forwards plain keys as hotkeys. The site view steps aside during
  a dive and outside the Browser view, keeping its page; a console reload (right-click Reload,
  Cmd+R) comes back engaged on the same page (`src/resume.ts`). Links aimed at a new tab
  (`target="_blank"`, `window.open` without window features) load in the site view until the shell
  has tabs; windows opened with features stay popups, so sign-in popups keep working. The right-click menu on the site
  has Back, Forward, Reload, Cut/Copy/Paste and Inspect Element. Sites see Chrome, not Electron;
  Google blocks "Sign in with Google" in embedded browsers, an accepted limitation. Playwright owns
  the shell: the site is an ordinary Playwright page for automation, video and tracing.
  `context.storageState()` is refused by Electron; cookies save and restore through
  `context.cookies()` / `addCookies()` (spike 003).
- **External browser** (`bun run dev`, your own Chrome): the site loads in a sandboxed `<iframe>`
  (no `allow-top-navigation`); sites sending `X-Frame-Options` or CSP `frame-ancestors` stay
  blank, and a footnote says so.
- **Earlier framed owned browser** (`server/owned-browser.ts`, kept in the tree, no longer
  launched): Artemis ran as the top-level page inside a chromeless
  Chromium that Playwright launches (`server/owned-browser.ts`, profile in `data/browser-profile`).
  For documents loaded into sub-frames Playwright removes `X-Frame-Options` and `frame-ancestors`
  and rewrites `Set-Cookie` to `SameSite=None; Secure`, so any site can be framed and keeps its
  session while you click through it. Artemis's own requests are untouched. A small agent runs in
  every frame of the site: links and forms aimed at the top window or a new tab (`target="_top"`,
  `_parent`, `_blank`, `<base target>`, `window.open(url, '_top')`), which sites use once they
  notice they are framed, are retargeted at the frame itself; redirects are replayed as frame
  navigations so each hop is rewritten and the frame ends on the final address. The same
  Playwright page will provide the DOM, element rectangles, forms and network activity for
  annotations and flows.

Proof (`tests/owned-browser.test.ts`): a fixture site that refuses framing and sets a
`SameSite=Lax` session cookie stays blank in an ordinary browser, and in the owned browser is
framed, navigates on a click inside the frame, and still has its cookie on the second page.
`docs/screenshots/browser-live.png` shows Wikipedia live inside the console. Why the frame was
replaced: `docs/spikes/002-streamed-browser.md` (streamed tab: works, but imitates input and
browser-drawn widgets) and `docs/spikes/003-electron-shell.md` (the chosen design, with its
Playwright findings). `docs/screenshots/shell-browser-1440.png` and `-1280.png` show the shell,
composed from its own captures (`scripts/screenshots-shell.ts`). The slot's backing and grid
(`.browser-slot`) are for the external browser's iframe and the empty slot; in the shell the slot
is glass (`html[data-shell] .browser-slot { background: none }`), so the live page reads with its
own colours. The darker cast earlier screenshots show was that backing; it was removed because a
reviewer judging a page's colour and contrast must see the page, not a tint of it. What remains
is a choice: the Backdrop layer (`B`, `.browser-backdrop`, `--backdrop-strength` 15%, the
maintainer's pick from 15, 22, 30 and 40 rendered over a bright page), a light
glass above the site and below the panels, in both the shell and the iframe fallback, off until
asked for.

## Arwes usage

- `AnimatorGeneralProvider`, `Animator`, `Animated` — staggered assemble/disassemble of every panel
- `FrameOctagon`, `FrameCorners`, `FrameKranox`, `FrameLines` — panel and button frames (colours via CSS custom properties)
- `Text` (decipher) — header labels, console messages, entry screen
- `BleepsProvider`, `useBleeps`, `BleepsOnAnimator` — UI sounds
- `GridLines`, `Dots` (cross), `MovingLines` — background, recoloured per view
- `createEffectIlluminator` — pointer glow on panels, in the view's hue

## Notes and placeholders

- `T/S`, `N/S`, `R/S` are a simulated feed (`useTelemetry` in `src/hooks.ts`).
- The network is procedurally generated (`src/graph/data.ts`, about 2,000 nodes); the "current page" defaults to the first relay until a browser is attached.
- Pinned to `@arwes/react@1.0.0-alpha.23`, React 18, mounted without `StrictMode` as Arwes requires.
- Playwright's Chromium is required for the integration tests and the owned browser: `bunx playwright install chromium`.
- In development the app exposes its store as `window.__artemis` for tests and scripts (importing `/src/store.ts` from outside creates a second instance once Vite has HMR history).

## Credits

- Sounds: Arwes project UI sounds (MIT), from `github.com/arwes/arwes/static/assets/sounds`.
- Icons: Game-icons.net (CC BY 3.0) via `react-icons/gi`; the View glyph (stacked layers) is Font Awesome Free (CC BY 4.0) via `react-icons/fa6`. Attribution is required if distributed.
- Fonts: Titillium Web and JetBrains Mono (SIL OFL) via Fontsource.
