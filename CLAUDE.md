# PreRare Clinic (WebXR)

A 3D model of a clinic that shows a rare-disease screening pathway. It runs on desktop and in a Meta Quest 3S
(Meta Quest Browser) as WebXR. The site is hosted on Netlify. Most change requests arrive as voice notes recorded
in the headset (GitHub issues labelled `vr-fix`, with a JSON block saying where the owner was and what they pointed at).

## Files
- `src/page.html`: page shell, CSS, desktop overlay markup (captions, stop buttons, legend, VR buttons).
- `src/vendor/three-r128.min.js`: three.js r128, global build. Opaque. Never edit, never upgrade (newer versions change colour handling).
- `src/app.js`: the scene and desktop app, one IIFE. `/*__VR__*/` marks where `vr.js` and `fixes.js` are inlined (same scope).
  Key names: `STOPS` (12 tour stops; the last follows one patient, `hero`), `setLane('et'|'hd')`, `go(i)`, `canvasTex()`,
  `world` (group holding the whole clinic), `COL`, `DARK`, `mat`, `LANES`, `hall`, `screens`, `monitor`.
- `src/vr.js`: WebXR: tabletop mode, step-inside spots (`SPOTS`), fades, panels (`makePanel`, `drawCaption`, `drawMenu`,
  `drawLegend`), controller rays, frame-rate governor, `REG` (model region per stop).
- `src/fixes.js`: push-to-talk fix requests and the menu's Claude fixes page.
- `build.mjs` → `dist/index.html` (single self-contained page). `netlify/`: serverless functions. Do not edit those
  or `.github/` for a fix request.

## Units
Scene units: the clinic is about 124 units long (x from -72.5 to 51.5) and 36 deep (z from -18 to 18); figures are about
1 unit tall; the walking lane is at z = 4. Tabletop scale is 2.2 m or 1.2 m for the whole model; step-inside scale is
1.7 m per unit. Text on panels is drawn on canvases in pixels; a caption panel is 1280 px = 0.95 m wide.

## Comfort rules (never break these)
- The world never moves unless the viewer's body moves it. No smooth locomotion, no thumbstick movement, no smooth or
  snap turning, no camera animation, no animated zoom or scale.
- Any change of viewpoint or scale: 150 ms fade to black, instant change, fade back (`swap()` in vr.js). Keep facing direction.
- Nothing head-locked. Panels are fixed in the room or attached to a controller.
- In VR, never touch `camera` position or rotation; only place `world` inside `swap()`.
- Floor stays at the real floor ('local-floor').
- Avoid pure white on pure black and large bright areas (lens glare on the 3S). Keep text large.

## Performance (Quest 3S)
Target 90 fps, never under 72. Cut quality before frame rate. Budget roughly 60 draw calls and 150k triangles per eye.
No per-frame allocations in hot paths, no new shadows in VR, no new per-frame canvas redraws; redraw textures only when
their content changes. The desktop version must keep working.

## How to check your change
Run `node build.mjs` (it syntax-checks the code). Keep the change small and in the style of the surrounding code.
