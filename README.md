# 🏁 STREET RUSH — 2D Arcade Highway Racing

A complete, polished **top-down endless highway racing game** built with plain
**HTML, CSS and vanilla JavaScript** — no frameworks, no build step, no
backend, and **no external assets** (all graphics and sound are generated in
code), so it runs fully offline after the first load.

![genre](https://img.shields.io/badge/genre-arcade%20racing-orange) ![stack](https://img.shields.io/badge/stack-HTML%20%2B%20CSS%20%2B%20vanilla%20JS-blue) ![deps](https://img.shields.io/badge/dependencies-zero-brightgreen)

---

## 🚀 How to run

**Option A — just open it:** double-click `index.html` (works from `file://`).

**Option B — local server (recommended):**

```bash
cd street-rush
python -m http.server 8000
# then visit http://localhost:8000
```

Any static server works (`npx serve`, Live Server, `php -S`, …).

## 🎮 How to play

| Action | Keyboard | Touch |
| --- | --- | --- |
| Steer / accelerate / brake | `←` `→` `↑` `↓` or `W A S D` | On-screen buttons, or drag on the road |
| Nitro boost | `Space` | ⚡ button |
| Pause / resume | `P` or `Esc` | ⏸ button |
| Mute / unmute | `M` | 🔊 button |
| Start / restart | `Enter` | PLAY / RACE AGAIN |

**Scoring**

- Distance travelled earns points continuously (more at higher speed, ×1.4 while boosting).
- **Overtaking** a vehicle: `+100 × combo` — chain overtakes within 4 s to build the multiplier (up to ×8).
- **Near miss** (passing within a whisker): `+50` and a nitro top-up.
- **Coins**: `+25` each, plus they fill your **coin bank**.

**Nitro** drains while held and refills slowly — overtakes, near misses and coins top it up faster.

## ✨ Features

- **Animated main menu** with live attract-mode traffic behind it, best-score chip and coin bank.
- **Garage** — 6 unlockable cars (Crimson Viper → Stealth Phantom). Earned coins buy faster,
  grippier, nitro-hungrier machines; each car has its own paint style and stat profile.
- **Settings** — sound on/off, separate music & SFX volume sliders, 3 difficulties
  (Cruise / Street / Insane), touch-control mode, and a two-step save reset. All persisted.
- **Gameplay** — 4-lane scrolling highway, smooth steering with body tilt, skid marks,
  exhaust & nitro-flame particles, headlight cones, lane-changing traffic, near-miss detection,
  forgiving-but-fair hitboxes, and gradually increasing speed & traffic density.
- **Traffic variety** — sedans, taxis (with checker band & roof sign), vans, trucks,
  sports cars and police cars with flashing light bars, in randomised colours.
- **Countdown start** (3·2·1·GO!), **pause/resume**, and a **crash sequence** — screen shake,
  spin-out, sparks & smoke — into a game-over screen with final score, NEW BEST badge and
  full run statistics (overtakes, distance, coins, top speed, near misses, time).
- **HUD** — score + combo, best score, coin counter, analogue speedometer with digital
  readout, nitro meter, distance, pause & mute buttons.
- **Scenery** — scrolling grass with mow stripes, red/white rumble strips, trees, bushes,
  lamps, road signs and rocks.
- **Sound (100% synthesized WebAudio — zero audio files)** — procedural background music
  (118 BPM sequencer: bass + arpeggio + hats), speed-tracking engine note, coin chime,
  nitro whoosh, overtake/near-miss swooshes and a layered crash.
- **Persistence** via `localStorage`: best score, coin bank, owned cars, selected car, settings.
- **Responsive** portrait stage that scales to any screen, plus full touch controls on mobile.
- Auto-pauses when the tab loses focus.

## 🛠️ Tech notes

- Rendering: HTML `<canvas>` (720×960 logical units, devicePixelRatio-aware) driven by
  `requestAnimationFrame` with clamped delta-time for stable physics on slow frames.
- Cars, road and scenery are drawn procedurally in code — no images to load.
- Collision: AABB with slightly shrunk hitboxes so close shaves feel fair.

## 📁 Project structure

```text
street-rush/
├── index.html          # screens: menu, garage, settings, pause, game over + HUD
├── css/
│   └── style.css       # arcade styling, glass panels, responsive layout
├── js/
│   └── game.js         # engine: loop, physics, traffic AI, renderer, audio, UI
└── README.md           # this file
```

## ❓ Troubleshooting

- **No sound?** Browsers unlock audio on the first click/keypress (autoplay policy) —
  click anywhere or press a key, then play. Check the mute button / `M` key.
- **Progress gone?** Scores and cars live in `localStorage` for this origin —
  clearing site data (or Settings → *Reset best & coins*) wipes them.

---

*Built as a self-contained front-end game project — open it, race it, beat 10,000.* 🏆
