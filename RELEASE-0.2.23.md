# Shipping 0.2.23 — two bug fixes

**Written 18 Aug 2026.** Git Bash, from `desktop-app/`. Follow top to bottom.

Both fixes were found while recording EP01's screen captures — the film was a product test before
it was ever a film.

---

## What's shipping

**1 — Play mode didn't cover the monitor on mixed-DPI setups.** `core/display-fit.js` (new),
`core/workerw.js`, `main.js`.

A window parented into WorkerW inherits the *primary* monitor's DPI context and keeps it after
detaching, because Windows only re-evaluates DPI once a window moves. So the first `setBounds()`
converted with the wrong scale factor. Measured on a 4K @125% primary beside a 1920×1080 @100%
secondary: asking for 1920×1080 produced **1536×864** (1920 ÷ 1.25).

Two consequences, both bad:
- The real Windows wallpaper showed around the edges — the pack read as *a floating window*, which
  is precisely what this product exists not to be.
- 1920/480 is a clean **×4**; 1536/480 is **×3.2**, so some source pixels landed 3 output pixels
  wide and some 4. **The pixel art crawled.** Same failure class as the resolution ladder rules.

**2 — Golden Road's title card never went away.** `wallpapers/golden-road/`.

The overlay was hidden on entering play mode. But a wallpaper on a real desktop never receives
input, so it never leaves attract mode — the card sat on the user's screen permanently. Now
opt-in via a new `titlecard` property, **default `false`**.

> ⚠️ **This is a user-visible default change**, not just a fix. Anyone running Golden Road today
> will see the card disappear after updating. That's correct — it was a defect — but it belongs in
> the release notes in those words, because a user who liked it needs to know where the switch is.

**Golden Road went live 17 Aug**, so this fix lands about as early as it could.

---

## 1 — Split the commits. Don't commit the working tree as one lump

The tree holds three unrelated things. **Only the first two are this release.**

```bash
git status --short
```

### Commit A — the DPI fix

```bash
git add core/display-fit.js core/workerw.js main.js
git commit -m "Fix play mode not covering the monitor on mixed-DPI setups

A window detached from WorkerW keeps the desktop's DPI context until it
moves, so the first setBounds() converts with the primary monitor's scale
factor. On a 4K @125% primary + 1080p @100% secondary this produced a
1536x864 window on a 1920x1080 screen: the real wallpaper showed around
the edges, and the packs' 480x270 canvas upscaled x3.2 instead of x4,
making the pixel art crawl.

core/display-fit.js converts the monitor's physical rect into DIP using
the window's own context, applies it, then verifies against the real HWND
rect and retries. workerw.windowRect() exposes that rect, which Electron's
DIP-based getBounds() cannot report."
```

### Commit B — the Golden Road fix

```bash
git add wallpapers/golden-road/
git commit -m "Golden Road: make the title card opt-in, default off

The card was only hidden on entering play mode, but a wallpaper never
receives input on a real desktop, so it never left attract mode and the
overlay stayed on screen permanently. Adds a 'titlecard' bool property
(default false) and applies it on mode change and on property update."
```

*(A CRLF→LF warning on `index.html` is expected — `.gitattributes` normalises line endings.
Working copy is untouched.)*

### Commit C — the tooling. **Not part of this release**

```bash
git add tools/ rebuild-aetherdrift-shorts.sh
git commit -m "Video tooling: episode footage capture, promo capture, Shorts rebuilds"
```

> ✅ **`rebuild-aetherdrift-shorts.sh` is fine as-is. Leave it in the root.**
>
> *An earlier draft of this document claimed Aetherdrift was an unreleased pack leaking into a
> public repo, and told you to move the script into `tools/`. Both wrong.*
>
> **Aetherdrift is a music track**, not a pack — `wallpapers/floating-world/assets/Audio/Aetherdrift.mp3`.
> Line 10 of the script reads `PACK=floating-world`, which ships in both builder configs
> (`productId 1152390`, Store add-on `9N7D37RZNDXK`). Nothing unreleased is named anywhere.
>
> **And it belongs in the root.** It opens with `cd "$(dirname "$0")"` and then resolves
> `wallpapers/$PACK/...` and `tools/build-shorts.sh` relative to that. Moving it into `tools/`
> would repoint every path one level down and break it.

---

## 2 — Bump the version

`package.json`: **`0.2.22` → `0.2.23`**

```bash
git add package.json && git commit -m "v0.2.23"
```

🔴 **Partner Center rejects a version it has already seen.** The appx version is derived from this
field, so the bump is mandatory for the Store build, not optional.

---

## 3 — Write the release notes

Copy `RELEASE-NOTES-0.2.12.md` for the house style — user-facing language, no internals.

`RELEASE-NOTES-0.2.23.md`:

```markdown
# SamuelWize Wallpapers 0.2.23

## Play mode now fills the screen properly on multi-monitor setups
If you had two monitors running at different Windows scaling settings, pressing
Ctrl+Alt+P could open the world slightly smaller than the screen — leaving a border
of your normal wallpaper visible, and softening the pixel art. It now covers the
monitor exactly, at a clean whole-number scale.

## The Golden Road — title card no longer stays on screen
The title card was meant to disappear once the world got going, but on a desktop
wallpaper it never did. It's now off by default. If you want it back, there's a
**Show title card** switch in the pack's settings.
```

---

## 4 — Build both channels

The `pre*` hooks run `check-build-manifest.js` automatically. **If it refuses, read it — it is
almost certainly right.** It exists because unreleased packs are kept out of builds only by the
allowlist, and nothing else enforced that.

```bash
npm run dist:win      # Lemon Squeezy / web  -> dist/
npm run dist:store    # Microsoft Store      -> dist-store/
```

Both are needed. The DPI fix is in `main.js` + `core/`, and Golden Road ships in both configs.

---

## 5 — 🔴 Test before shipping. This is the step that matters

**The DPI bug only reproduces on a mixed-DPI multi-monitor setup** — the same rig that exposed it
during the EP01 captures. A single monitor, or two at matching scale, will pass a broken build.

| Check | How | Pass |
|---|---|---|
| **Play mode covers the monitor** | Ctrl+Alt+P on the **non-primary** screen, at a different scale factor | No wallpaper visible at any edge |
| **Pixel art is clean** | Look at a hard edge while it plays | No shimmer or uneven pixel widths in motion |
| **The retry logged nothing** | Console for `[playmode] window did not fill display` | Absent |
| **Golden Road card is gone** | Install fresh, watch attract mode | No overlay |
| **…and comes back** | Toggle **Show title card** on | Overlay returns |
| **Free packs only in Store build** | Gallery in the Store package | No Unlock buttons, no Lemon Squeezy links *(policy 10.8.7)* |

---

## 6 — Ship

| Channel | How |
|---|---|
| **Web / Lemon Squeezy** | `npm run release` publishes to GitHub Releases; `electron-updater` picks it up |
| **Microsoft Store** | Upload `dist-store/*.appx` **by hand** in Partner Center. Deliberately unsigned — Partner Center re-signs. No `publish` block, by design |

**Store review takes days, the web build is instant.** They will be out of step for a while;
that's normal and not worth chasing.

---

## Afterwards

- [ ] Log both fixes in `../business-os/` — **these are the first defects found by making the film**, and that's an argument for the series beyond subscriber count
- [ ] Note the Store submission date; Acquisitions data is a rolling window and won't show it retroactively
- [ ] `EP01`'s S16/S17 captures were recorded **around** these bugs. They're honest, but a re-capture on 0.2.23 would be cleaner if the episode ever gets revised
