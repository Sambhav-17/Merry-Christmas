# SleighSync · North Pole Climber

**Two screens, one sleigh under one twilight alpine sky.** Drive Santa's Turbo Sleigh across snowy hills and glacier ice toward the **800 m** North Pole Workshop, solo or paired with a second controller window in the same browser.

**Team ConQueror** · Alpine Twilight Campaign · GAME-I-THON Christmas Edition · PS 6 — Two Screens

<p align="center">
  <a href="https://merry-chrismass-chi.vercel.app/"><strong>Play SleighSync</strong></a> &nbsp; · &nbsp;
  <a href="https://merry-chrismass-chi.vercel.app/?mode=controller">Open controller</a> &nbsp; · &nbsp;
  <a href="https://github.com/Sambhav-17/merry-chrismass">Repository</a>
</p>

[Demo walkthrough](#demo-walkthrough) · [Controls](#controls) · [Two-screen architecture](#two-screen-architecture) · [Physics & abilities](#physics--abilities) · [Audio & visuals](#audio--visuals) · [Code guide](#read-the-code-in-five-minutes) · [Verification](#verification)

## Demo walkthrough

1. Open [index.html](./index.html) directly in a browser (zero build step or external dependencies).
2. Watch the **Alpine Twilight crystal & starfield intro** (`#intro`), then click **Start game** (or **Skip intro**).
3. Move the pointer across the sky on the Home screen to shift the 3-layer **Alpine Twilight Village** parallax (`Backdrop`), fly Santa across the title (`Hero`), ripple the `"Merry Christmas"` fairy lights (`Words`), or shake the snow globe (`Globe`).
4. Click **Start Climb** to drive solo with keyboard or touch pedals, **or** click **Open controller** in the **Two-screen controller** card to pair a second window automatically over `BroadcastChannel` (with `localStorage` fallback).
5. Collect floating gifts to charge the **Elf Magnet**, grab glowing flasks for Magic Fuel, land clean flips, and cross the **800 m** North Pole Finish Arch to trigger fireworks and record your ghost replay.

```mermaid
flowchart TD
    A["Open SleighSync (#intro)"] -->|"Start game / Skip intro"| B["Home (Alpine Village + Snowglobe)"]
    B -->|"Start Climb (Solo)"| C["Gift-Box Portal Drop"]
    B -->|"Open controller (?mode=controller)"| D["Pair 4-char Room Code (BroadcastChannel)"]
    D --> C
    C --> E["800 m Climb (120 Hz Physics)"]
    E -->|"3 Gifts or 150 m"| F["Elf Magnet Ready (E / M)"]
    E -->|"Airborne Tilt"| G["Gyro Stabilizer (Q / Shift)"]
    E -->|"Cross 800 m Arch"| H["North Pole Fireworks + Ghost Saved"]
    E -->|"Crash / Empty Fuel"| I["Run Complete Modal"]
```

## Controls

| Action | Keyboard (Game) | Controller / Touch | What happens |
| --- | --- | --- | --- |
| Gas | `D` or `→` | Right pedal | Accelerates forward on snow; pitches nose back in the air. |
| Brake / Reverse | `A` or `←` | Left pedal | Brakes and reverses gently on snow (reduced traction on ice); pitches forward in mid-air. |
| Turbo | `Space`, `W`, or `↑` | Turbo pedal | Boosts thrust when charge >= 20% and Brake is released. |
| Elf Magnet | `E` or `M` | Tap canvas `Magnet READY` pill | Pulls nearby gifts and magic fuel flasks toward the sleigh for 4.5 s. |
| Gyro Stabilizer | `Q` or `Shift` | Tap canvas `Stabilize` pill | Levels mid-air pitch and damps spin before landing (7 s cooldown). |
| Pause / Restart | `P` / `Esc` · `R` | Topbar or Controller buttons | Pauses simulation and music cleanly, or restarts immediately. |

## Two-screen architecture

Both the game window and the remote controller run from [index.html](./index.html). Adding `?mode=controller` loads the dedicated gamepad & telemetry view (`Pair.initController`), while `?mode=game` launches directly into the climb.

```mermaid
flowchart LR
    subgraph Ctl["Controller Window (?mode=controller)"]
        P["Brake / Turbo / Gas Pedals"]
        CMD["Start / Pause / Restart"]
        TEL["Live Score, Speed, Fuel, Gifts"]
    end
    subgraph Game["Game Window (index.html)"]
        IN["Input (Keys + Touch + Remote)"] --> HOST["Host (60/120 Hz rAF Loop)"]
        HOST --> SIM["createClimber (120 Hz Physics)"]
        HOST --> SFX["Sfx (Web Audio Jingle Bells + Breeze)"]
        SIM --> ST["localStorage (Best Score & Ghost)"]
    end
    P -->|"Sync (npa-arcade BroadcastChannel)"| IN
    CMD -->|"Sync commands"| HOST
    HOST -->|"Telemetry & room status"| TEL
```

- **Pairing protocol ([`Sync`](./script.js#L131), [`Pair`](./script.js#L2974))**: Generates a 4-character room code stored in `sessionStorage`, verifies peer liveness with a 1-second heartbeat, and automatically releases remote pedals (`Input.watchdog`) after 700 ms if the controller disconnects.
- **Limitation**: `BroadcastChannel` and `storage` events operate across windows/tabs of the **same browser and origin** on one device; separate physical phones cannot pair over the internet.

## Physics & abilities

Inside [`createClimber`](./script.js#L954), [`Host`](./script.js#L2770) passes frame delta `dt` (clamped at `0.05 s`), and the climber accumulates fixed `1 / 120 s` sub-steps so spring suspension stays deterministic across 60 Hz and 120 Hz displays:

- **Twin-runner spring suspension ([`ride`](./script.js#L1384))**: Evaluates rear and front runner compression against [`surface(x)`](./script.js#L1013) (`SPRING = 240`, `DAMPING = 21`) to resolve bounce, launch into flight, and compute front/rear spring travel for rendering.
- **Glacier ice patches ([`iceAt`](./script.js#L1021))**: Deterministic icy sections lower braking grip and emit ice-shard particles.
- **Ghost best run ([`capturePose`](./script.js#L1041), [`loadRecord`](./script.js#L1045))**: Records `(x, y, angle)` every 22 simulation ticks (`npa.climber.ghost.v1`) and draws a translucent cyan ghost sleigh on future runs.
- **Flip & airtime bonuses ([`land`](./script.js#L1325))**: Full `TAU` rotations during jumps award `+250 × count` points plus `+50%` Turbo charge; ≥ `0.75 s` airtime awards `+50` points. Landing off-angle (`|error| > 1.66 rad`) crashes the run.

## Audio & visuals

Zero external fonts, images, sound files, or libraries are used anywhere in the repository:

- **Procedural Canvas & Inline SVG**:
  - [`runIntro`](./script.js#L3930): 3D rotating faceted crystals and warp transition on Canvas 2D with an inline SVG crest.
  - [`Backdrop`](./script.js#L3452) & [`Scene`](./script.js#L3380): Pre-rendered parallax mountain peaks with apricot alpenglow rim lighting, cobalt shadows, snow-blanketed alpine cottages with eave fairy lights, chimney smoke, lantern pools, and clickable sky snow bursts.
  - [`Words`](./script.js#L3618) & [`Globe`](./script.js#L3200): Interactive `"Merry Christmas"` light simulation and shakeable snow globe diorama.
  - [`createClimber`](./script.js#L954): Cached mountain/pine parallax strips, radial glow sprite cache, quantized sky/aurora gradients, and batched snow particles.
- **Procedural Web Audio ([`Sfx`](./script.js#L191))**:
  - Synthesizes a 128-step public-domain **Jingle Bells** celesta + warm chord pad + bass loop (`startMusic`) paired with a pink-filtered alpine winter breeze (`startWind`), speed-scaled jingle chimes (`Sfx.bell`), engine rumble (`Sfx.engine`), and collision/pickup effects.
  - Respects Settings (`sound`, `music`, `volume`, `sfx`) and suspends cleanly on tab hide (`pauseBg`).

## Read the code in five minutes

| Symbol | Location | Responsibility |
| --- | --- | --- |
| [`Settings`](./script.js#L105) / [`Profile`](./script.js#L82) | `script.js` | Persistent audio/accessibility settings (`npa.settings.v2`) and personal bests (`npa.profile.v1`) |
| [`Sync`](./script.js#L131) / [`Pair`](./script.js#L2974) | `script.js` | Same-browser `BroadcastChannel` + `localStorage` fallback room pairing |
| [`Sfx`](./script.js#L191) | `script.js` | Web Audio Jingle Bells loop, alpine breeze, sleigh bells, engine pitch, and SFX |
| [`Transition`](./script.js#L367) / [`FX`](./script.js#L446) | `script.js` | Circular sleigh curtain transitions and swap-pop confetti bursts |
| [`createClimber`](./script.js#L954) | `script.js` | 120 Hz terrain physics, sleigh/Rudolph artwork, magnet, stabilizer, ghost, and fireworks |
| [`Host`](./script.js#L2770) / [`App`](./script.js#L3726) | `script.js` | Shared rAF loop, DOM-diffed HUD, view routing, pause/victory/game-over modals |
| [`runIntro`](./script.js#L3930) | `script.js` | 3D crystal opening screen, warp transition, and app bootstrap (`init`) |

## Repository & submission contents

- [index.html](./index.html) — Semantic views (`Home`, `Play`, `Settings`, `Controller`), inline SVG branding, and accessibility attributes.
- [style.css](./style.css) — Alpine Twilight & Alpenglow design tokens, chamfered custom buttons, reduced-motion rules, and compact mobile landscape support.
- [script.js](./script.js) — Physics engine, procedural Canvas 2D worlds, Web Audio synthesizer, and two-screen pairing.
- [README.md](./README.md) — Documentation added directly on `main` per repository request.

## Verification

Verified locally with Brave (`headless=new` & live T3 Code preview) and `node --check`:

- **Framerate & Timing**: Measured `60 FPS` (`avgMs: 16.67`, `maxMs: 17.7`) across Opening `#intro`, Home, and Active Driving (`1280×800`) in the live preview.
- **Cross-Device Layouts**: Tested `1440×900`, `1280×800`, `768×1024`, `1024×768`, `390×844`, `360×800`, `844×390`, and `568×320` landscape with zero horizontal overflow (`overflowX: false`) and unclipped pause overlay controls (`btnsFit: true`). *(Physical mobile devices untested.)*
- **Controls, Pairing & Compliance**: Verified Gas, Brake, Turbo, Magnet, Stabilizer, Pause/Resume/Restart, Music toggle cycle, Two-Screen pairing + live telemetry, `file://` direct opening, and zero external dependencies or console errors..
