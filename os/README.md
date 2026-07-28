# Omega OS

An original desktop environment that runs entirely in the browser. No
framework, no build step, no dependencies, no server. Installable as a PWA and
fully functional offline.

**Not affiliated with Apple Inc. or any other operating-system vendor.** See
[LEGAL.md](./LEGAL.md).

---

## Running it

It is static. Serve the repository root over HTTP and open `/os/`:

```bash
python3 -m http.server 8000
# → http://localhost:8000/os/
```

A service worker needs a real origin, so `file://` will not work.

## What is in it

**Shell** — two interchangeable chromes over one window manager, switchable in
Settings → Appearance → Desktop style:

- *Windows* (default) — a centred taskbar with running-app indicators, window
  previews and jump lists; a Start menu (pinned apps, all-apps list,
  recommended documents); quick settings, notification centre and widgets
  flyouts; Mica-style wallpaper-tinted window chrome; a snap-layout picker
  (halves, thirds, quarters) reachable by hovering the maximise button or
  dragging to the top edge, plus snap assist and snap groups; `Win` shortcuts
  (`Win+S` search, `Win+E` Files, `Win+I` Settings, `Win+D` show desktop,
  `Win+←/→/↑/↓` snap, `Win+Tab` task view, `Win+L` lock, `Win+Shift+S`
  screenshot, `Alt+F4` close, `Alt+Tab` switcher).
- *Omega* — the original shell: a menu bar with live per-application menus;
  dock with true magnification, drag reordering, running indicators and
  auto-hide; search (`⌘Space`); overview (`F3`); app grid (`F4`); control
  panel; notification centre; app switcher (`⌘Tab`).

Both share: a window manager with drag, eight-way resize, edge tiling, zoom,
full screen, spaces and a genie-style minimise; Quick Look (`Space`); lock and
boot screens.

**Applications** — Files, Web, Notes, Terminal, Studio, Forge, Photos,
Calendar, Calculator, Activity, Settings, About.

## On a phone

Below 820px, and on any touch screen narrower than a tablet, the shell
switches to **compact mode**: one window at a time, filling the work area
between the menu bar and the dock. Dragging, resizing, cascading and
edge-tiling are all pointer gestures with nowhere to go on a 390pt screen,
so they step aside rather than letting a window end up half off the display.

What changes: windows are full-bleed and opaque, the per-application pull-down
menus collapse into the Ω and app menus, the dock pins to the bottom and
scrolls, magnification is off, and app sidebars become a scrolling row of
chips above the content instead of a rail that would eat half the width.

Everything else is unchanged — the same apps, file system, search, app grid
and spaces. Crossing the breakpoint in either direction re-lays the open
windows, so a window opened on a phone gets a proper rectangle when the
display grows and finds its old one again on the way back.

The mode is one attribute on `#screen`, set by `js/shell/compact.js`; CSS
keys off it in `css/compact.css` and the window manager asks `isCompact()`.

## Architecture

```
os/
├── index.html              static shell markup
├── manifest.webmanifest    PWA metadata, icons, shortcuts
├── sw.js                   offline-first service worker
├── icons/                  generated icon set
├── fonts/                  Inter (OFL), Latin subset of the variable font
├── css/
│   ├── tokens.css          materials, elevation, radii, motion
│   ├── shell.css           Omega shell: menu bar, dock, windows, controls
│   ├── win11.css           Windows shell: taskbar, Start, flyouts, snap, caption buttons
│   ├── overlays.css        search, overview, grid, panels, session
│   ├── apps.css            application styling
│   └── compact.css         phone presentation, loaded last
└── js/
    ├── main.js             entry point and intent routing
    ├── core/               dom · bus · store · fs · icons · sound
    ├── shell/              windows · snap · menus · menubar · dock · desktop ·
    │                       taskbar · start · flyouts · wallpaper · search ·
    │                       overview · appgrid · control · dialogs · switcher ·
    │                       keyboard · session
    └── apps/               registry + one module per application
```

Shell modules never import each other — they communicate through `core/bus.js`,
which keeps the dependency graph acyclic and lets any piece be replaced or
removed on its own.

## Notes on a few decisions

**Dock magnification.** Scaling icons in place is the easy version and reads
wrong. The scale comes from a raised-cosine falloff on pointer distance (smooth,
zero slope at both ends, so there is no kink at the influence radius), and the
tiles are then laid out cumulatively from their *scaled* widths so the strip
grows and the icon under the cursor stays under the cursor.

**The overview** transforms the real window elements rather than screenshots.
Canvases keep animating while scaled down, and returning is a transform rather
than a repaint.

**Sequencer timing.** Studio drives playback from a 25 ms scheduler that queues
notes up to 100 ms ahead against the audio hardware clock, with a separate rAF
loop reading already-scheduled steps to move the playhead. Visuals follow the
audio instead of guessing at it.

**Sound.** Every cue is synthesised at play time from oscillators and filtered
noise. There is not a single audio file in the project.

**Icons.** App tiles are drawn on a superellipse rather than a rounded
rectangle, which has no curvature discontinuity where the arc meets the edge.

**Type.** The stack asks for the reader's own platform UI font first; on a
device that ships one, nothing is downloaded. Everything else falls through to
a bundled Latin subset of Inter (SIL OFL — see `os/LEGAL.md` §2.1) rather than
to a generic `sans-serif`, because "whatever this Linux box has" is usually a
document face and a desktop interface set in one looks wrong immediately. The
subset keeps the variable font's weight *and* optical-size axes, so
`font-optical-sizing: auto` gives 13px menu text a taller, looser cut and large
headings a tighter one — the optical compensation is done by the font instead
of by a second table of hand-tuned letter-spacing values.

## Storage

Everything lives in `localStorage` under the `omega.os.` prefix — documents,
preferences, calendar events, sequencer patterns. Nothing is transmitted;
there is no server to transmit to. Clearing site data resets the system.

## Browser support

Chromium, Firefox and WebKit, current versions. Requires ES modules,
`backdrop-filter`, CSS custom properties and the Web Audio API. Degrades
sensibly: turning off Transparency in Settings replaces every translucent
surface with a solid one, and `prefers-reduced-motion` is honoured throughout.

## Accessibility

Keyboard paths for every system surface, visible focus rings on keyboard
navigation only, `aria-label` on icon-only controls, a reduced-transparency
mode, an increased-contrast mode, and a motion setting that can follow the
system or be forced either way.
