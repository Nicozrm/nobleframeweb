# Legal notice — Omega OS

**Omega OS is not affiliated with, endorsed by, sponsored by, or connected to
Apple Inc., Microsoft Corporation, or any other operating-system vendor.**

Omega OS is an original desktop-metaphor environment for the web. It belongs to
the same broad tradition as Xerox Star, the Amiga Workbench, Windows, GNOME,
KDE, elementary OS and macOS — a tradition of *shared interaction conventions*,
not of copied material.

---

## 1. Everything in this project is original

| Asset class | Origin |
|---|---|
| Icon artwork | SVG generated at runtime from geometry defined in `js/core/icons.js`. Every path was authored for this project. |
| App tile shape | A superellipse (`\|x\|ⁿ + \|y\|ⁿ = 1`, n ≈ 4.6) sampled and emitted as a path. A mathematical curve, computed here. |
| Installed/PWA icon | Generated from the same geometry; the Ω mark is a hand-authored path, not typeset from a font. |
| Wallpapers | Layered CSS gradient fields plus a canvas aurora, generated at runtime. No photographs, no bitmaps shipped. |
| Colours, radii, spacing, motion curves | Chosen for this project and defined in `css/tokens.css`. |
| Sound design | Synthesised per cue with the Web Audio API from oscillators and filtered noise. **There is not a single audio file in this repository.** |
| Source code | Written for this project. No framework, no build step, no third-party runtime dependencies. |

The one asset in this project that was **not** authored here is the interface
typeface — see §2.1.

## 2. What is deliberately not here

- **No vendor trademarks.** The system, its features and its applications are
  named independently: *Search*, *Overview*, *App Grid*, *Control Panel*,
  *Spaces*, *Files*, *Web*, *Notes*, *Terminal*, *Studio*, *Forge*, *Photos*,
  *Calendar*, *Activity*, *Settings*. No vendor product name is used to
  describe any part of this software.
- **No vendor logos or symbol sets.** The leftmost menu is the Greek letter
  omega, drawn as a path.
- **No vendor fonts.** No operating-system vendor's typeface is bundled,
  served, embedded, subsetted, renamed or redistributed here, in whole or in
  part. See §2.1 for what *is* served.
- **No vendor wallpapers, sounds, cursors, or other assets** in any form,
  including traced, re-drawn, or "inspired-by" reproductions of specific
  artwork.
- **No compatibility claim.** Omega OS cannot run software written for any
  other system and does not represent that it can.
- **No trade-dress imitation of a specific product.** The system has its own
  name, its own mark, its own palette and its own icon language, and never
  presents itself as another vendor's product.

### 2.1 The interface typeface

The interface is set in **Inter**, by Rasmus Andersson and the Inter Project
Authors, licensed under the **SIL Open Font License, Version 1.1**. The licence
is reproduced verbatim at [`fonts/LICENSE-Inter.txt`](./fonts/LICENSE-Inter.txt).

Inter is an independent open-source typeface. It is not, and is not derived
from, any operating-system vendor's font. It is bundled here as
`fonts/inter-var-latin.woff2` — a Latin-and-symbols subset of the variable
font, produced with `fonttools` from the upstream release.

The OFL permits bundling, embedding, subsetting and redistribution, including
in a commercial project, on three conditions, all of which are met here:

| OFL condition | How this project meets it |
|---|---|
| The font may not be sold on its own | It is not sold; it ships as part of a web interface. |
| The licence and copyright notice must travel with the font | `fonts/LICENSE-Inter.txt` ships alongside it, and this notice and `css/tokens.css` both name the origin. |
| A Reserved Font Name may not be used for a modified copy | Inter's copyright line **declares no Reserved Font Name**, so this clause imposes nothing here. The subset is nonetheless served under the CSS family `"Omega UI"` rather than *Inter*, so a locally modified file is never distributed under the upstream name. That rename is a naming convention for this project, not a claim of authorship. |

The font stack still puts the reader's own platform UI font first, so a device
that already provides one uses it and never downloads Inter at all. Inter is
the fallback for devices that do not.

The following are **functional interface conventions**, implemented across many
independent operating systems, desktop environments and open-source projects:

- a menu bar spanning the top of the screen, with per-application menus
- a dock or taskbar of application launchers, with running indicators
- coloured circular window controls for close / minimise / zoom, or a group of
  minimise/maximise/close buttons in the corner of a window's title bar
- virtual desktops ("spaces") and a zoomed-out overview of open windows
- a keyboard-driven search overlay, and a launcher panel of pinned applications
- translucent, wallpaper-tinted panel materials
- edge-drag window tiling, and a picker offering a choice of tiled layouts

Omega OS ships **two interchangeable shells** built on the same underlying
window manager, filesystem and application set — one in the tradition of a
menu-bar-and-dock desktop, one in the tradition of a taskbar-and-Start-menu
desktop. Switching between them (Settings → Appearance → Desktop style) swaps
only the chrome: the icon artwork, colour values, geometry, motion curves and
all source code are original to this project in both, per section 1 above, and
no vendor name, logo or asset is used or reproduced in either.

Conventions of this kind are unprotectable as interface ideas; what is
protected is a particular vendor's *expression* of them — their artwork, their
code, their fonts, their sounds, their names. Omega OS implements the
conventions with its own expression throughout and reproduces no vendor's
assets.

Where the visual language is closest to prior art — the three coloured window
control dots being the clearest example — the implementation is nonetheless
original geometry with independently chosen colour values, and the pattern is
in widespread independent use across open-source desktop environments, editors
and web projects.

## 4. Data and privacy

Omega OS has **no server component**. It makes no network requests of its own
beyond loading its own static files, transmits nothing, and contains no
analytics, telemetry, tracking or third-party scripts.

All user data — documents, preferences, calendar events, sequencer patterns —
is stored in the browser's `localStorage` on the reader's own device under the
`omega.os.` prefix. Clearing site data removes it. Nothing ever leaves the
device.

The built-in *Web* application renders only pages that ship with the system. It
cannot fetch or display third-party content; entering an external address
offers to hand it to the reader's real browser instead.

## 5. Licence and attribution

This project is part of the repository it ships in and is governed by that
repository's licence. If you reuse this code, please keep this notice with it.

If you believe any part of this project infringes a right you hold, please open
an issue on the repository and it will be addressed promptly.

---

*This notice is also readable from inside the system itself: open the **Web**
app and visit `omega://legal`, or open **About → Legal**.*
