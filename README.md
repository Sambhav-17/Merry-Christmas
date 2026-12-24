# SleighSync · Reindeer Hill Climb

**Can you spot the ice before Santa reaches it?** One player drives the sleigh over snowy hills. A teammate watches the next 28 metres on a second screen, calls out fuel and ice, and helps level the sleigh before a rough landing.

**Team ConQueror** · Frostbyte Arcade · GAME-I-THON Christmas Edition · PS 6 — Two Screens

[Try the demo](#try-the-demo) · [Controls](#controls) · [Architecture](#architecture) · [Pairing](#how-the-tabs-talk) · [Physics](#inside-one-frame) · [Replay](#race-your-best-run) · [Test checklist](#test-checklist) · [Development report](https://github.com/Sambhav-17/merry-chrismass/releases/download/team-updates/DEVELOPMENT_LOG.pdf)

## One delivery, two views

Imagine the sleigh has just left a ridge. The driver sees Santa pitching forward. The co-pilot sees a fuel flask ahead and a tilt warning. Should they pull the flask closer or rescue the landing first?

**Use the stabilizer while airborne.** It reduces the angle error and spin before the runners touch down. If the magnet is charged, use it to pull the flask closer. Both actions work in solo play too. The second screen lets two people share decisions without competing for the same controls.

```mermaid
flowchart TD
    A[Open SleighSync] --> B{How are you playing?}
    B -->|Solo| C[Use keys or touch pedals]
    B -->|Two screens| D[Pair the controller with the room code]
    C --> E[Start Climb]
    D --> E
    E --> F[Drop from the gift portal]
    F --> G[Drive, collect gifts and manage fuel]
    G --> H{What happens next?}
    H -->|Still racing| G
    H -->|Crash or empty tank| I[Review the result]
    I -->|Play Again| E
    H -->|Cross the arch| J[Delivery Complete]
    J -->|Replay this distance| E
    J -->|Another peak available| K[Choose the longer course]
    K --> E
```

The first finish is **500 m**. Next Peak starts a fresh run from zero with a **1,000 m** target, then **1,500 m**. Each goal has its own fastest run. The longer courses carry the sleigh from Frostpine Valley through Glacial Ice Ridge toward Aurora Summit.

## Try the demo

For solo play, open **index.html** and select **Start Climb**. There is no install or build step. For a two-window demo, serve the files over HTTP so both pages share a predictable browser origin.

```sh
git clone https://github.com/Sambhav-17/merry-chrismass.git
cd merry-chrismass
python3 -m http.server 8000 --bind 127.0.0.1
```

Python only serves the three files for this local demo. All gameplay runs in the browser.

1. Open [the game](http://127.0.0.1:8000/index.html). Find the four digits below the start buttons.
2. Select **Open Controller** or open [controller mode](http://127.0.0.1:8000/index.html?mode=controller). Enter those digits and choose **Connect**.
3. Place the windows side by side. Keep the game visible because browsers can suspend animation in a hidden tab.
4. Start from the controller. Hold **Gas** and watch the distance rise in both windows. Try pausing from one window and resuming from the other.
5. Collect three gifts, use **Magnet** near a pickup, and finish the course. Select **Play Again** to race the ghost of your quickest finish. Slow down briefly to see it pull ahead.

> Both windows need the same browser profile and origin (scheme, host and port). A phone and a separate PC cannot pair through BroadcastChannel. Local file pairing varies by browser. If pairing fails, use the HTTP links above or play solo.

### Controls

| Action | Keyboard | What to watch |
| --- | --- | --- |
| Gas | D or → | Accelerate on snow. In the air, the pedals affect rotation. |
| Brake | A or ← | Slow down, then reverse gently. Ice reduces braking. |
| Turbo | Space | Start with at least 20% charge and release Brake. Boost drains 30 percentage points per second. |
| Elf Gift Magnet | M | Pull nearby gifts and fuel for 4.5 seconds when charged. |
| Stabilize | W or ↑ | Correct an airborne tilt. The next use takes 7 seconds to recharge. |
| Pause or resume | P or Esc | Freeze the race clock, physics and fuel use. |

Touch users can hold the on-screen pedals and tap the ability buttons. For a two-person demo, let the driver handle the pedals while the navigator watches the radar and triggers abilities.

## Architecture

One HTML page serves two roles. The query string selects the role at startup. The game window owns the simulation and score. The controller sends actions and displays a summary of the race, called a **snapshot**.

```mermaid
flowchart LR
    subgraph Pad[Controller window]
        P[Pedals and buttons]
        R[Radar and gauges]
    end
    subgraph Game[Game window]
        L[Local keys and touch] --> S[SleighSync]
        S -->|Merged controls| E[SleighEngine]
        E -->|Snapshot| S
        E --> V[Canvas scene]
        E -->|Events and motion| A[SleighAudio]
        E -->|Best finish| B[(Browser storage)]
    end
    P -->|BroadcastChannel input| S
    S -->|BroadcastChannel state| R
```

### Technology stack

| Technology | Where to look | What it does here |
| --- | --- | --- |
| HTML5 | [index.html](https://github.com/Sambhav-17/merry-chrismass/blob/2c05e917de59ee42b3421193500e23b89fb6a8f6/index.html) | Defines the landing screen, room form, canvases, pedals, pause and result panels. The deferred script runs after the HTML is parsed. |
| CSS | [style.css](https://github.com/Sambhav-17/merry-chrismass/blob/2c05e917de59ee42b3421193500e23b89fb6a8f6/style.css) | Positions the dashboard, adapts the controls to narrow and landscape screens, animates decorations and handles reduced-motion preferences. |
| Vanilla JavaScript | [script.js](https://github.com/Sambhav-17/merry-chrismass/blob/2c05e917de59ee42b3421193500e23b89fb6a8f6/script.js) | Groups audio, communication and physics into modules in one file. Functions keep private variables alive through closures, much like an object keeps its fields. |
| Canvas 2D and inline SVG | [Drawing code](https://github.com/Sambhav-17/merry-chrismass/blob/2c05e917de59ee42b3421193500e23b89fb6a8f6/script.js#L2058-L2197) | Canvas paints the moving world. Inline SVG defines interface details including the speedometer and ability icons. |
| Keyboard and Pointer Events | [bindControls](https://github.com/Sambhav-17/merry-chrismass/blob/2c05e917de59ee42b3421193500e23b89fb6a8f6/script.js#L881-L971) | Convert keys, fingers and mouse presses into the same pedal state. |
| BroadcastChannel | [initChannel](https://github.com/Sambhav-17/merry-chrismass/blob/2c05e917de59ee42b3421193500e23b89fb6a8f6/script.js#L972-L1037) | Delivers messages between compatible windows without a multiplayer server. |
| requestAnimationFrame | [frame](https://github.com/Sambhav-17/merry-chrismass/blob/2c05e917de59ee42b3421193500e23b89fb6a8f6/script.js#L3475-L3494) | Asks the browser for the next display update. The physics clock runs separately. |
| Web Audio API | [SleighAudio](https://github.com/Sambhav-17/merry-chrismass/blob/2c05e917de59ee42b3421193500e23b89fb6a8f6/script.js#L26-L210) | Uses oscillators, filters and volume controls to respond to movement and events. User interaction unlocks audio. |
| localStorage and JSON | [Record loading](https://github.com/Sambhav-17/merry-chrismass/blob/2c05e917de59ee42b3421193500e23b89fb6a8f6/script.js#L1236-L1256) | Save the fastest finish and sampled poses for each goal in the current browser. |

A static host delivers the files. There is no application backend, shared database, external game engine or runtime package manager. A room code selects messages inside the browser. It does not create an online server.

## How the tabs talk

Both windows open a channel named `sleighsync-v1`. The game generates a four-digit number. Each receiver ignores messages from its own role and messages for another room. This is a routing filter, not authentication.

```mermaid
sequenceDiagram
    participant C as Controller
    participant G as Game
    C->>G: pair with room code and timestamp
    G-->>C: ack with current race state
    C->>G: command to start
    G-->>C: running state and radar
    C->>G: input with gas held
    loop While racing
        G->>G: Merge inputs and advance physics
        G-->>C: Speed, fuel, time and score
    end
    C->>G: input with gas released
    C->>G: command to pause
    G-->>C: paused state
    C->>G: closed on page exit
    G->>G: Clear remote controls
```

### What happens when the co-pilot presses Gas?

1. [setInputSource](https://github.com/Sambhav-17/merry-chrismass/blob/2c05e917de59ee42b3421193500e23b89fb6a8f6/script.js#L414-L458) records the press. A held pedal is a continuing state. A command such as Pause is a single request.
2. [sendControllerInput](https://github.com/Sambhav-17/merry-chrismass/blob/2c05e917de59ee42b3421193500e23b89fb6a8f6/script.js#L468-L490) posts the current pedal values, room code and timestamp. The game stores the matching input.
3. [getInput](https://github.com/Sambhav-17/merry-chrismass/blob/2c05e917de59ee42b3421193500e23b89fb6a8f6/script.js#L422-L429) combines each local and remote pedal with logical OR. If either person holds Gas, it stays on. Releasing one person's Gas cannot cancel the other's press.
4. [simulate](https://github.com/Sambhav-17/merry-chrismass/blob/2c05e917de59ee42b3421193500e23b89fb6a8f6/script.js#L1895-L1994) updates movement. [snapshot](https://github.com/Sambhav-17/merry-chrismass/blob/2c05e917de59ee42b3421193500e23b89fb6a8f6/script.js#L1530-L1604) reports the result. The controller redraws its gauges from that reply.
5. The controller subtracts the echoed timestamp from its current time. The displayed ping measures a round trip, including browser scheduling. It does not measure the time until pixels appear.

| Timing | Reason |
| --- | --- |
| 65 ms | Minimum interval between ordinary state sends. Forced updates and replies can arrive sooner. |
| 85 ms | Ordinary messages include radar data less often to reduce repeated work. |
| 750 ms | Both sides periodically send an update even when no button changes. |
| 1.2 s | A pairing attempt without a reply reports that the game was not found. |
| Over 3 s | On the next connection check, a silent peer is disconnected and remote input is cleared. |

The [radar](https://github.com/Sambhav-17/merry-chrismass/blob/2c05e917de59ee42b3421193500e23b89fb6a8f6/script.js#L1452-L1529) samples 14 positions over 700 world units. At 25 units per metre, that covers **28 m**. The controller can draw the route from these numbers without receiving a video stream.

## Inside one frame

[Start Climb](https://github.com/Sambhav-17/merry-chrismass/blob/2c05e917de59ee42b3421193500e23b89fb6a8f6/script.js#L3448-L3494) stops the menu animation, clears held inputs, selects the stage and starts the race loop. Each display frame reads the pedals, advances the world, draws it and publishes the latest numbers.

```mermaid
flowchart TD
    A[Browser requests a frame] --> B{Paused?}
    B -->|Yes| Z[Wait for the next frame]
    B -->|No| C[Add elapsed time to accumulator]
    C --> D{At least 1/120 second left?}
    D -->|Yes| E[Consume one physics step]
    E --> F{On the ground?}
    F -->|Yes| G[Apply slope, grip and suspension]
    F -->|No| H[Apply gravity and rotation]
    G --> I[Check finish, landing, pickups and fuel]
    H --> I
    I -->|Still running| D
    I -->|Run ended| J[Show results and save records]
    D -->|No| K[Draw once and update both screens]
    K --> Z
    Z --> A
```

### Why use two clocks?

The browser decides when to paint. The [engine](https://github.com/Sambhav-17/merry-chrismass/blob/2c05e917de59ee42b3421193500e23b89fb6a8f6/script.js#L2801-L2813) advances in fixed steps of **1/120 second**. The accumulator is a bucket of unused time. It keeps any fraction too small for a full step.

| Display rate example | Time per frame | Physics steps per frame on average |
| --- | ---: | ---: |
| 30 frames/s | 33.33 ms | 4 |
| 60 frames/s | 16.67 ms | 2 |
| 120 frames/s | 8.33 ms | 1 |

These are timing examples, not measured frame rates. The outer loop accepts at most 50 ms per frame. After a long stall, the race advances less than wall-clock time instead of jumping far down the hill. The timer counts simulation ticks and excludes the gift drop and paused time.

### How the sleigh follows a hill

- **Read the road.** [height and surface](https://github.com/Sambhav-17/merry-chrismass/blob/2c05e917de59ee42b3421193500e23b89fb6a8f6/script.js#L1201-L1219) sample the snow under the rear and front runners. Their average gives the road height. Their difference gives the angle. Canvas y increases downward, so a lower front runner corresponds to a downhill slope.
- **Push back against the snow.** [ride](https://github.com/Sambhav-17/merry-chrismass/blob/2c05e917de59ee42b3421193500e23b89fb6a8f6/script.js#L1837-L1860) models two springs. Compression pushes the sleigh upward. Damping reduces bouncing. Unequal forces rotate the body. At a crest the runners can lose contact.
- **Control the jump.** [inFlight](https://github.com/Sambhav-17/merry-chrismass/blob/2c05e917de59ee42b3421193500e23b89fb6a8f6/script.js#L1820-L1836) adds gravity to vertical speed, then updates height. The pedals change spin. [triggerStabilize](https://github.com/Sambhav-17/merry-chrismass/blob/2c05e917de59ee42b3421193500e23b89fb6a8f6/script.js#L1763-L1778) corrects 78% of the angular error toward a limited road angle and leaves 14% of the previous spin.
- **Check the landing.** [land](https://github.com/Sambhav-17/merry-chrismass/blob/2c05e917de59ee42b3421193500e23b89fb6a8f6/script.js#L1779-L1819) compares the sleigh angle with the slope. An error above 1.66 radians (about 95°) crashes the sleigh. A safe landing can earn both flip and airtime bonuses.

The core update in [simulate](https://github.com/Sambhav-17/merry-chrismass/blob/2c05e917de59ee42b3421193500e23b89fb6a8f6/script.js#L1921-L1941) is two lines of arithmetic separated by the ground or flight calculation.

```js
s.vx = clamp(s.vx + ax * DT, minVx, 940);
// The engine updates suspension or flight here.
s.x += s.vx * DT;
```

`ax` is acceleration, `vx` is horizontal speed and `x` is position. Multiplying by `DT` converts a rate into a change for one tick. At 500 world units per second, the sleigh travels about 4.17 units per tick. Divide by 25 for metres per second, then multiply by 3.6 for **72 km/h**.

### Score and survival

[score](https://github.com/Sambhav-17/merry-chrismass/blob/2c05e917de59ee42b3421193500e23b89fb6a8f6/script.js#L1448-L1450) adds earned points to the whole metres currently travelled. Reversing can reduce the distance contribution. The dashboard field called `coins` carries this total score.

| Event | Reward or consequence |
| --- | --- |
| Gift | +25 points, +15 turbo and one third of a magnet charge while the magnet is inactive |
| Fuel flask | Up to +42 fuel and +35 turbo, capped at 100 |
| Forward travel | 150 m fills an empty magnet while inactive. Gift charge adds to this. |
| Full rotation with flight over 0.35 s | +250 points and +50 turbo per completed turn on a safe landing |
| Safe flight of at least 0.75 s | +50 points and +15 turbo |
| Empty tank or crash | End the attempt. Play Again resets the run. |

**Worked example.** A 500 m finish with eight gifts, one full flip and one qualifying airtime bonus gives **500 + 200 + 250 + 50 = 1,000 points**. Two players can finish in the same time with different scores.

## Drawing the Christmas world

[render](https://github.com/Sambhav-17/merry-chrismass/blob/2c05e917de59ee42b3421193500e23b89fb6a8f6/script.js#L2733-L2775) paints the backdrop first, moves the camera, draws the ground and pickups, then layers the ghost, Santa's team and effects over them. Saving and restoring the canvas transform keeps the camera movement separate from foreground snow.

| Visual cue | Implementation | Why it helps |
| --- | --- | --- |
| Sharp graphics | [resize](https://github.com/Sambhav-17/merry-chrismass/blob/2c05e917de59ee42b3421193500e23b89fb6a8f6/script.js#L2179-L2197) scales the drawing buffer for the screen density, capped at 3× on the board. | Keeps fine lines clear while limiting pixel work. |
| Moving forest | [makeLayer](https://github.com/Sambhav-17/merry-chrismass/blob/2c05e917de59ee42b3421193500e23b89fb6a8f6/script.js#L2133-L2178) builds three reusable landscape layers. | Different scrolling speeds create depth. |
| Cyan ice | [iceAt](https://github.com/Sambhav-17/merry-chrismass/blob/2c05e917de59ee42b3421193500e23b89fb6a8f6/script.js#L1307-L1316) supplies the same ice value to drawing and physics. | The visible ice tells the driver where braking weakens. |
| Lantern beam | [beam](https://github.com/Sambhav-17/merry-chrismass/blob/2c05e917de59ee42b3421193500e23b89fb6a8f6/script.js#L1404-L1447) shapes the light against the terrain. | Light follows the hill instead of shining through it. |
| Galloping team | [leg and deerPose](https://github.com/Sambhav-17/merry-chrismass/blob/2c05e917de59ee42b3421193500e23b89fb6a8f6/script.js#L2463-L2490) use a repeating stride tied to travel. | The gait changes as the sleigh speeds up or jumps. |

## Race your best run

A ghost is a small list of past positions and angles. The engine can replay that list without storing a video or running another physics simulation.

```mermaid
flowchart LR
    A[Sample pose every 22 ticks] --> B{Faster winning run?}
    B -->|Yes| C[Save poses and finish time by goal]
    B -->|No| D[Keep existing best]
    C --> E[Replay same course]
    D --> E
    E --> F[Blend two saved poses for the current tick]
```

[capturePose](https://github.com/Sambhav-17/merry-chrismass/blob/2c05e917de59ee42b3421193500e23b89fb6a8f6/script.js#L1236-L1238) rounds x and y to quarter units and the angle to thousandths of a radian. At 120 updates per second, 22 ticks are about 0.183 seconds. [drawGhost](https://github.com/Sambhav-17/merry-chrismass/blob/2c05e917de59ee42b3421193500e23b89fb6a8f6/script.js#L1257-L1278) interpolates between neighbouring samples. Halfway from x = 100 to x = 120, the ghost appears at x = 110.

[finish](https://github.com/Sambhav-17/merry-chrismass/blob/2c05e917de59ee42b3421193500e23b89fb6a8f6/script.js#L1650-L1682) saves the fastest win per goal using JSON and localStorage. If storage is blocked, the in-memory record can survive another attempt in the same page. A different device or origin has separate records. There is no global leaderboard.

## Test checklist

Use this as a rehearsal script. The expected results below are checks for your own browser.

| Try this | Expected result |
| --- | --- |
| Enter a room code that matches no open game | The controller reports no game after the pairing timeout. |
| Start from the controller and hold Gas | Both windows show increasing distance. |
| Pause, wait five seconds and resume | The race time and fuel stay fixed during the pause. |
| Close the controller while holding Gas | Remote Gas clears. The sleigh can coast and local pedals still work. |
| Use Stabilize while grounded | The engine refuses the action. Try again during a jump. |
| Finish 500 m and replay the same goal | A best time is available. The ghost becomes easier to see when the two runs separate. |
| Choose Next Peak | A new attempt starts at zero with a 1,000 m goal. |

### Questions for the team

**Why does only one tab run physics?** Two independent clocks could disagree about the landing. The controller sends intent and the game returns one result.

**Why send a heartbeat when the player is idle?** Silence can mean either an idle player or a missing window. Periodic updates let the game detect a lost controller.

**What would you change to make the first race shorter?** In a practice copy, change the first value of [peaks](https://github.com/Sambhav-17/merry-chrismass/blob/2c05e917de59ee42b3421193500e23b89fb6a8f6/script.js#L335) from 500 to 300. Check the finish arch, result distance, next goal and separate ghost record. The biome boundaries are defined independently.

**What do the three source files contain?** HTML defines what exists. CSS controls layout and presentation. JavaScript handles behaviour, simulation, drawing, sound and communication.

---

[Game source at v1.2](https://github.com/Sambhav-17/merry-chrismass/tree/2c05e917de59ee42b3421193500e23b89fb6a8f6) · [Team progress and test notes](https://github.com/Sambhav-17/merry-chrismass/releases/tag/team-updates)

The game uses three runtime files. This README is a fourth tracked file for the team. If the submission requires exactly three files, use the linked game-only revision for the competition.
