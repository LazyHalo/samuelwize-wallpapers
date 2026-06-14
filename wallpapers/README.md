# How to add a wallpaper pack

A **pack** is a self-contained folder inside `wallpapers/`. Drop a folder here (with a
`wallpaper.json`) and it appears in the gallery the next time you open it — no code changes.

```
wallpapers/
  my-pack/
    wallpaper.json     # required manifest (see below)
    index.html         # the wallpaper (for live/minigame packs)
    thumb.png          # gallery thumbnail (any image)
    preview.gif        # optional hover/large preview
    assets/            # optional: audio, fonts, images your scene loads
```

## wallpaper.json

```jsonc
{
  "id": "my-pack",                 // unique, kebab-case
  "name": "My Pack",               // shown in the gallery
  "type": "live",                  // live | minigame | static | video
  "entry": "index.html",           // the file to load (image file for type:"static")
  "thumbnail": "thumb.png",        // optional
  "preview": "preview.gif",        // optional
  "author": "You",
  "description": "One or two lines shown on the card.",
  "interactive": true,             // shows the "Play" button + INTERACTIVE tag
  "settings": [                    // optional; renders controls in the gallery
    { "key": "scene", "type": "enum", "label": "Scene", "default": 0,
      "values": [ { "value": 0, "label": "Auto" }, { "value": 1, "label": "One" } ] },
    { "key": "audio",  "type": "bool", "label": "Play audio", "default": false },
    { "key": "volume", "type": "int",  "label": "Volume", "default": 50, "min": 0, "max": 100, "step": 1 }
  ]
}
```

Setting types: `enum` (dropdown), `bool` (checkbox), `int` (slider).

## Settings contract (how a pack receives settings)

The shell delivers settings to your scene using the **Lively property convention** — it calls,
in your page:

```js
window.livelyPropertyListener(key, value);   // e.g. ("volume", 70), ("scene", 2)
```

So in your `index.html`, implement it:

```js
window.livelyPropertyListener = function (key, value) {
  if (key === 'volume') setVolume(value);
  if (key === 'scene')  gotoScene(value);
  // ...
};
```

Each setting's saved value is pushed once after the wallpaper loads, and again immediately
whenever the user changes it in the gallery. Packs that already support Lively/Wallpaper Engine
web wallpapers work unchanged.

## Notes
- Relative paths in `entry` resolve against the pack folder, so `assets/...` just works.
- Keep it light — wallpapers run all day. Cap your frame rate and avoid heavy effects.
- A pack with the same `id` placed in the user packs folder overrides a built-in one.
