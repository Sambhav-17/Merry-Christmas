# North Pole Arcade

**Can a second browser window become a game controller?** Open the remote, hold the right pedal and watch Santa accelerate on the other screen. The remote shows how fast he’s moving and how much fuel he has left for the climb to the workshop.

<p align="center">
  <strong>Team ConQueror · B/STACK GAME-I-THON Christmas Edition · PS 6 — Two Screens</strong>
</p>
<p align="center">
  <a href="https://merry-chrismass-chi.vercel.app/?mode=game"><strong>Play North Pole Climber</strong></a> &nbsp; · &nbsp;
  <a href="https://merry-chrismass-chi.vercel.app/">Explore all four games</a> &nbsp; · &nbsp;
  <a href="https://github.com/Sambhav-17/merry-chrismass/tree/main">Submission source</a> &nbsp; · &nbsp;
  <a href="#run-locally">Run locally</a>
</p>

[Judge’s walkthrough](#try-the-demo) · [Games and controls](#choose-a-game) · [Architecture](#architecture) · [Technology](#what-we-used) · [Test results](#reproduce-the-results) · [Live code change](#try-a-live-code-change)

## Try the demo

**First ten seconds.** [Open the race](https://merry-chrismass-chi.vercel.app/?mode=game), select **Start game** and hold **D** or **Gas**. On the first jump, release the accelerator and tap **A** to tip the nose forward. Try to land with both wheels parallel to the slope.

**Two-screen demo.** Keep both windows visible in the same browser profile on one device. The room code pairs local windows. It cannot pair a phone with a separate laptop.

| Action | Game window | Controller window |
| --- | --- | --- |
| Select **Open controller** below the race | Shows the four-character room code and connection status | Opens **Sleigh remote** and connects automatically |
| Select **Start** if the race is waiting, then hold **Right pedal** | The sleigh accelerates | Speed rises and fuel falls |
| Hold **Turbo** on a hill | The sleigh gets a boost | Fuel drains faster |
| Select **Pause**, then **Restart** | The race pauses, then resets | The status changes and the counters reset |

> **If the pop-up is blocked**, select **Copy link** and paste it into a new window. If the room codes differ, enter the game’s code on the remote and press **Connect**. A hidden game tab pauses automatically.

## Why the second screen matters

The driver has to watch the slope while deciding when to spend fuel. The remote puts the pedals and live gauges together. One player can operate it as a gamepad, or a teammate can handle turbo while the driver steers the sleigh in the air. Both sets of controls stay active.

There is a reason to save fuel. **Gas uses 8 fuel units per second and turbo uses 16.** A can restores up to 36 units. At the workshop, every remaining rounded fuel unit earns another 10 points. Finishing with 30 units instead of 10 earns 200 extra points.

## Choose a game

| Game | Goal | Controls |
| --- | --- | --- |
| North Pole Climber | Reach the workshop at 800 m. Land flips for bonus points. | Right or D for gas, Left or A to brake or reverse, Space, W or Up for turbo. Touch players can use the pedals. |
| Gift Catcher | Catch gifts for 60 seconds. Every five consecutive catches raise the multiplier, up to 5×. Avoid coal. | Move with Left and Right, A and D, a mouse or a finger. Press Space to boost. |
| Snowball Pop | Hit targets before they melt. Keep a streak going for 60 seconds without hitting coal. | Tap or click a target, or aim with the arrow keys and throw with Space. |
| Ornament Memory | Match eight pairs in as few moves as possible. Faster finishes earn more points. | Select cards by touch or mouse, or move with the arrow keys and flip with Enter or Space. |

Select **Games** to switch challenges. Each game shows its controls before you select **Start game**. During play, use **P** to pause and **R** to restart.

## Progress and settings

Choose a nickname on the home screen. Finish runs to earn XP and coins, improve personal bests and unlock eight achievements. Try **First Flight** by reaching the workshop or **Christmas Legend** by playing all four games.

The daily challenge gives you a rotating goal, such as scoring 500 in Gift Catcher. The leaderboard and profile are local to your browser. If storage is blocked, progress lasts only for the current tab.

In **Settings**, adjust the master and effects volume or enable **Reduced motion** to turn off screen shake and falling snow.

The two-window pedals work in **North Pole Climber** and **Gift Catcher**. In Gift Catcher, the same left and right buttons slide the sleigh underneath falling presents.

## Architecture

The game window owns the simulation and score. The controller sends small messages about held buttons and receives the latest readings. Only the game window draws the race.

```mermaid
sequenceDiagram
    participant R as Remote
    participant G as Game window
    participant P as Climber physics
    R->>G: Join with room code
    G-->>R: Confirm connection
    R->>G: Right pedal pressed
    G->>P: Combine remote, keyboard and touch input
    P-->>G: Update speed, position, fuel and score
    G-->>R: Send speed, fuel, gifts and score
    R->>G: Right pedal released
```

### Follow one pedal press

1. [Pair](./script.js#L2099-L2121) sends the held buttons immediately and repeats them every 200 ms while pressed. [Sync](./script.js#L154-L210) routes messages by room.
2. [Input](./script.js#L818-L842) combines local and remote controls. If messages stop for more than 700 ms, it clears the remote pedals so a closed window cannot leave the accelerator stuck.
3. [Host](./script.js#L1832-L1850) limits elapsed time to 50 ms per frame. [Climber](./script.js#L1066-L1076) divides that time into 1/120-second physics steps. Smaller steps keep the suspension stable when rendering slows down.
4. [Wheel contact](./script.js#L896-L951) determines how the springs push back against the slope. Unequal forces rotate the sleigh. [The dashboard](./script.js#L1049-L1054) converts speed from pixels per second to km/h using 24 pixels per metre.

### Check a score by hand

Suppose a run reaches 300 metres, collects four gifts, lands one flip and hits no trees.

| Source | Calculation | Points |
| --- | ---: | ---: |
| Furthest whole metre reached | 300 × 2 | 600 |
| Gifts | 4 × 50 | 200 |
| Landed flip | 1 × 200 | 200 |
| **Total before the finish** | | **1,000** |

Compare the [score formula](./script.js#L888), [flip bonus](./script.js#L967) and [finish bonus](./script.js#L1008-L1016). Distance uses the furthest point reached, so reversing and crossing the same stretch again cannot earn the distance points twice.

## What we used

| Technology | Role in the arcade | Where to inspect |
| --- | --- | --- |
| HTML5 and CSS | Navigation, responsive controls, the ornament logo, animations and reduced motion | [Page structure](./index.html) · [Styles](./style.css) |
| Vanilla JavaScript | One game host manages start, pause, restart and results for four separate games | [Climber](./script.js#L857) · [Catcher](./script.js#L1248) · [Snowball](./script.js#L1384) · [Memory](./script.js#L1567) |
| Canvas 2D and DOM buttons | Draws terrain, characters and particles. Memory uses focusable cards for keyboard play. | [Game surfaces](./script.js#L1878-L1895) |
| requestAnimationFrame | Schedules drawing with the browser. The game caps canvas pixel density at 2× to limit rendering work. | [Canvas sizing](./script.js#L1793-L1800) · [Frame loop](./script.js#L1832-L1850) |
| Keyboard and Pointer Events | Maps keys, mouse and touch to game actions | [Input](./script.js#L818-L842) · [Controls](./script.js#L2638-L2685) |
| BroadcastChannel and storage events | Carries commands and live readings between windows, with a fallback when the channel is unavailable | [Sync](./script.js#L154-L210) |
| Web Audio API | Generates sound effects and engine feedback in the browser | [Sound](./script.js#L214-L318) |
| localStorage and sessionStorage | Saves scores and preferences locally and remembers the room for the tab | [Profile](./script.js#L72-L147) · [Room](./script.js#L2208-L2221) |
| Vercel | Serves the same three static files that run locally | [Live arcade](https://merry-chrismass-chi.vercel.app/) |

## Run locally

Download the [main branch ZIP](https://github.com/Sambhav-17/merry-chrismass/archive/refs/heads/main.zip), extract it and open **index.html**. Keep all three files together. The game needs no package installation, build step, game engine, external asset downloads or backend.

If a browser isolates local files and prevents pairing, open both windows from the hosted arcade. The [main branch](https://github.com/Sambhav-17/merry-chrismass/tree/main) contains only the game. This guide lives on the [readme branch](https://github.com/Sambhav-17/merry-chrismass/tree/readme).

## Reproduce the results

The three source files total **174,983 bytes** before compression. The checks below used desktop Brave with Playwright for browser automation. Playwright was used only for testing.

| Check | How to repeat it | Observed result |
| --- | --- | --- |
| Direct launch | Open the local HTML and start and pause each game | All four opened and paused |
| Two-way control | Pair the hosted remote, accelerate and pause | Speed reached 77 km/h and the remote showed the paused state |
| Fallback | Run with BroadcastChannel disabled and repeat the drive | Storage events carried input and returned updated readings |
| Touch and replay | Use a 390 × 844 touch viewport, drive and restart. Complete Memory and select **Play again**. | Race counters reset. The board reset to 16 cards. |
| Rendering | Emulate 360 × 640 at 2× pixel density and 4× CPU slowdown. Sample 240 animation intervals while driving. | Average of 60 animation callbacks per second. The 95th percentile interval was 16.8 ms. |

**Test limits.** These timings measure browser callbacks on an emulated viewport. Physical Android and iPhone performance remains unverified. At 320 × 568 the Gas button can extend below the fold. At 844 × 390 the top of the race can start outside the viewport. Use portrait mode or scroll to bring the controls into view.

## Try a live code change

In a local copy, change [FINISH_M](./script.js#L855) from 800 to 400. Update the distance in [the instructions](./script.js#L46-L50), reload and start a race. The dashboard should show a 400 m target and the workshop should appear at the shorter distance.

**Why edit two places?** The finish position and dashboard use the same numeric constant. The help text contains a separate written distance. A useful follow-up is to generate that sentence from the constant so the two cannot drift apart.
