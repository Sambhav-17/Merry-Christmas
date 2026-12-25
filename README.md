# SleighSync · Reindeer Hill Climb

**Can you spot the ice before Santa reaches it?** One player drives the sleigh over snowy hills. A teammate watches the next 28 metres on a second screen, calls out fuel and ice, and helps level the sleigh before a rough landing.

**Team ConQueror** · Frostbyte · GAME-I-THON Christmas Edition · PS 6 — Two Screens

<p align="center">
  <a href="https://merry-chrismass-chi.vercel.app/"><strong>Play SleighSync</strong></a> &nbsp; · &nbsp;
  <a href="https://merry-chrismass-chi.vercel.app/?mode=controller">Open co-pilot window</a> &nbsp; · &nbsp;
  <a href="https://github.com/Sambhav-17/merry-chrismass/tree/main">Three-file submission</a>
</p>

[Try the demo](#try-the-demo) · [Controls](#controls) · [Architecture](#architecture) · [Pairing](#how-the-tabs-talk) · [Physics](#inside-one-frame) · [Replay](#race-your-best-run) · [Test checklist](#test-checklist)

## One delivery, two views

Imagine the sleigh has just left a ridge. The driver sees Santa pitching forward. The co-pilot sees a fuel flask ahead and a tilt warning. Should they pull the flask closer or rescue the landing first?

**Use the stabilizer while airborne.** It reduces the angle error and spin before the runners touch down. If the magnet is charged, use it to pull the flask closer. While paired, only the co-pilot can trigger these two abilities. Both players can still drive. When the controller disconnects, the driver regains the abilities.

```mermaid
flowchart TD
    A[Open SleighSync] --> B{How are you playing?}
    B -->|Solo| C[Use keys or touch pedals]
    B -->|Two screens| D[Select Connect Controller to pair automatically]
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
    classDef default fill:#E7F8FF,stroke:#00A9DF,color:#002970
    classDef emphasis fill:#002970,stroke:#00BAF2,color:#FFFFFF
    class A,E,J emphasis
```

The first finish is **500 m**. Next Peak starts a fresh run from zero with a **1,000 m** target, then **1,500 m**. Each goal has its own fastest run. The longer courses carry the sleigh from Frostpine Valley through Glacial Ice Ridge toward Aurora Summit.

## Try the demo

Open **index.html** directly and select **Start Climb**. No installation or build step is required. Open **How to play** to see the controls. For a two-person demonstration, use the same browser profile on one device.

1. Select **Connect Controller**. The new window receives the four-digit room code automatically. Check that the game says **Co-pilot linked**.
2. If opening the controller separately, append `?mode=controller` to the game URL, enter the four digits from the game and choose **Connect**.
3. Keep both windows visible side by side. Hiding the game tab pauses the race. The desktop popup can be moved to another monitor.
4. Start from the controller. Hold **Gas** after the gift portal opens. Watch the distance increase in both windows. Pause from one window and resume from the other.
5. Collect three gifts to charge the magnet. Around 22 m, watch for **High gifts ahead** on the remote. Tap Magnet to pull down the elevated second row. Use the gyro on a jump. Finish the course and replay it. Slow down to see the fastest ghost pull ahead.

**If pairing fails**, check that the windows share a browser profile and origin (scheme, host and port). Local file handling varies by browser. Try the hosted game or serve the directory locally with the optional command below, then open [the local game](http://127.0.0.1:8000/index.html) and connect from there.

```sh
python3 -m http.server 8000 --bind 127.0.0.1
```

This command only serves static files. The game and controller communicate inside the browser. A phone and a separate PC cannot pair through this mechanism.

### Controls

| Action | Keyboard | What to watch |
| --- | --- | --- |
| Gas | D or → | Accelerate on snow. In the air, the pedals affect rotation. |
| Brake | A or ← | Slow down, then reverse gently. Ice reduces braking. |
| Turbo | Space | Start with at least 20% charge and release Brake. Boost drains 30 percentage points per second. |
| Elf Gift Magnet | M | Pull nearby gifts and fuel for 4.5 seconds when charged. |
| Stabilize | W or ↑ | Correct an airborne tilt. The next use takes 7 seconds to recharge. |
| Pause or resume | P or Esc | Freeze the race clock, physics and fuel use. |

Touch users can hold the on-screen pedals and tap ability buttons. When linked, use **M** and **W** in the controller window. The main window hides its ability buttons and ignores local ability shortcuts. The gyro shows **IN AIR** until the sleigh is airborne after the intro, **READY** when usable, and a countdown while recharging.

**Restart climb** in the main pause panel resets the current attempt immediately. After a finish, replay the same stage to chase a faster time or select the next peak if one is available.

## Read the code in five minutes

Start with [race settings](./script.js#L14). The first course length, gift value, turbo drain, magnet duration and gyro cooldown are all near the top. The source stays in one file so you can open the game directly.

| Follow a frame | What to look for |
| --- | --- |
| [startGame](./script.js#L3534) | Switch from the welcome screen to the race, reset controls and prepare the selected stage. |
| [frame](./script.js#L3567) | Read the pedals, calculate the elapsed seconds and ask the engine to advance. Pause cancels the next frame while the controller heartbeat continues. |
| [simulate](./script.js#L1954) | Run one physics step. Read the calls in order before opening the individual functions. |
| [updateVelocity](./script.js#L1994) → [moveSleigh](./script.js#L2022) → [checkLanding](./script.js#L2039) | Decide how fast the sleigh moves, advance its position and check whether the runners touched snow. |
| [collect](./script.js#L1770) → [followSleigh](./script.js#L2063) | Check for gifts and fuel, then move the camera. |
| [render](./script.js#L2823) → [snapshot](./script.js#L1621) | Draw the race and report the score, warnings and radar readings. The two windows share one result. |

**Practice question.** Why can the co-pilot sometimes see a gift the magnet cannot reach yet? The radar looks 700 world units ahead (28 m), while the magnet attracts objects within 420 units (16.8 m). The magnet stays active for 4.5 seconds, so the driver can close the gap.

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
    P -->|Pedals and commands| S
    S -->|State and radar| R
    classDef default fill:#E7F8FF,stroke:#00A9DF,color:#002970
    classDef emphasis fill:#002970,stroke:#00BAF2,color:#FFFFFF
    class S,E emphasis
```

### Technology stack

| Technology | Where to look | What it does here |
| --- | --- | --- |
| HTML5 | [index.html](./index.html) | Defines the landing screen, room form, canvases, pedals, pause and result panels. The deferred script runs after the HTML is parsed. |
| CSS | [style.css](./style.css) | Positions the dashboard, adapts the controls to narrow and landscape screens, animates decorations and handles reduced-motion preferences. |
| Vanilla JavaScript | [script.js](./script.js) | Groups audio, communication and physics into modules in one file. Functions keep private variables alive through closures, much like an object keeps its fields. |
| Canvas 2D and inline SVG | [Drawing code](./script.js#L2442) | Canvas paints the moving world. Inline SVG defines interface details including the speedometer and ability icons. |
| Keyboard and Pointer Events | [bindControls](./script.js#L908) | Convert keys, fingers and mouse presses into the same pedal state. |
| BroadcastChannel and storage events | [initChannel](./script.js#L1058) | Delivers messages between compatible windows without a multiplayer server. |
| requestAnimationFrame | [frame](./script.js#L3567) | Asks the browser for the next display update. The physics clock runs separately. |
| Web Audio API | [SleighAudio](./script.js#L26) | Uses oscillators, filters and volume controls to respond to movement and events. User interaction unlocks audio. |
| localStorage and JSON | [Record loading](./script.js#L1312) | Save the fastest finish and sampled poses for each goal in the current browser. |

A static host can deliver the files. There is no application backend, shared database, external game engine or runtime package manager. A room code selects messages inside the browser. It does not create an online server.

## How the tabs talk

The game generates a four-digit room code. The controller creates a temporary identifier called `padId`. The game remembers the first accepted controller in `activePad`. A second controller gets a busy response. Each window checks the room, sender role and controller ID before accepting controls or race data. These checks route messages locally. They provide no security guarantee.

Both windows try `BroadcastChannel("sleighsync-v1")` first. If construction fails, [initChannel](./script.js#L1058) tries the browser’s storage event. Each sender writes JSON to `sleighsync-message`. A random field makes repeated messages distinct so the other window receives a change event. This fallback requires shared writable storage. If a browser silently isolates file windows, even a successful channel constructor can leave pairing unavailable. Solo play remains available.

```mermaid
sequenceDiagram
    participant C as Controller
    participant G as Game
    C->>G: pair with room code, pad ID and timestamp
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
    G->>G: Clear remote controls and restore solo abilities
```

### What happens when the co-pilot presses Gas?

1. [setInputSource](./script.js#L462) records the press. A held pedal is a continuing state. A command such as Pause is a single request.
2. [sendControllerInput](./script.js#L493) posts the current pedal values, room code and timestamp. The game stores the matching input.
3. [getInput](./script.js#L446) combines each local and remote pedal with logical OR. If either person holds Gas, it stays on. Releasing one person's Gas cannot cancel the other's press.
4. [simulate](./script.js#L1954) updates movement. [snapshot](./script.js#L1621) reports the result. The controller redraws its gauges from that reply.
5. The controller subtracts the echoed timestamp from its current time. The displayed ping measures a round trip, including browser scheduling. It does not measure the time until pixels appear.

| Timing | Reason |
| --- | --- |
| 65 ms | Minimum interval between ordinary state sends. Forced updates and replies can arrive sooner. |
| 85 ms | Ordinary messages include radar data less often to reduce repeated work. |
| 750 ms | Both sides periodically send an update even when no button changes. |
| 1.2 s | A pairing attempt without a reply reports that the game was not found. |
| Over 3 s | On the next connection check, a silent peer is disconnected and remote input is cleared. |

The [radar](./script.js#L1524) samples 14 positions over 700 world units. At 25 units per metre, that covers **28 m**. The controller can draw the route from these numbers without receiving a video stream.

## Inside one frame

[Start Climb](./script.js#L3534) stops the menu animation, clears held inputs, selects the stage and starts the race loop. Each display frame reads the pedals, advances the world, draws it and publishes the latest numbers.

```mermaid
flowchart TD
    A[Browser requests a frame] --> B{Paused?}
    B -->|Yes| P[Stop drawing until Resume]
    P -->|Resume| A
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
    K --> Z[Wait for the next frame]
    Z --> A
    classDef default fill:#E7F8FF,stroke:#00A9DF,color:#002970
    classDef emphasis fill:#002970,stroke:#00BAF2,color:#FFFFFF
    class A,E,K emphasis
```

### Why use two clocks?

The browser decides when to paint. The [engine](./script.js#L2888) advances in fixed steps of **1/120 second**. The accumulator is a bucket of unused time. It keeps any fraction too small for a full step.

| Display rate example | Time per frame | Physics steps per frame on average |
| --- | ---: | ---: |
| 30 frames/s | 33.33 ms | 4 |
| 60 frames/s | 16.67 ms | 2 |
| 120 frames/s | 8.33 ms | 1 |

These examples describe timing arithmetic. Measuring actual frame rates requires a device test. The outer loop accepts at most 50 ms per frame. After a long stall, the race advances less than wall-clock time instead of jumping far down the hill. The timer counts simulation ticks and excludes the gift drop and paused time.

### How the sleigh follows a hill

- **Read the road.** [height and surface](./script.js#L1273) sample the snow under the rear and front runners. Their average gives the road height. Their difference gives the angle. Canvas y increases downward, so a lower front runner corresponds to a downhill slope.
- **Push back against the snow.** [ride](./script.js#L1896) models two springs. Compression pushes the sleigh upward. Damping reduces bouncing. Unequal forces rotate the body. At a crest the runners can lose contact.
- **Control the jump.** [inFlight](./script.js#L1879) adds gravity to vertical speed, then updates height. The pedals change spin. [triggerStabilize](./script.js#L1822) corrects 78% of the angular error toward a limited road angle and leaves 14% of the previous spin.
- **Check the landing.** [land](./script.js#L1838) compares the sleigh angle with the slope. An error above 1.66 radians (about 95°) crashes the sleigh. A safe landing can earn both flip and airtime bonuses.

The core update in [simulate](./script.js#L1954) is two lines of arithmetic separated by the ground or flight calculation.

```js
s.vx = clamp(s.vx + ax * DT, minVx, 940);
// The engine updates suspension or flight here.
s.x += s.vx * DT;
```

`ax` is acceleration, `vx` is horizontal speed and `x` is position. Multiplying by `DT` converts a rate into a change for one tick. At 500 world units per second, the sleigh travels about 4.17 units per tick. Divide by 25 for metres per second, then multiply by 3.6 for **72 km/h**.

### Score and survival

[score](./script.js#L1520) adds earned points to the whole metres currently travelled. Reversing can reduce the distance contribution. The dashboard and result panel both show this total as Score.

| Event | Reward or consequence |
| --- | --- |
| Gift | +25 points, +15 turbo and one third of a magnet charge while the magnet is inactive |
| Fuel flask | Up to +42 fuel and +35 turbo, capped at 100 |
| Forward travel | 150 m fills an empty magnet while inactive. Gift charge adds to this. |
| Full rotation with flight over 0.35 s | +250 points and +50 turbo per completed turn on a safe landing |
| Safe flight of at least 0.75 s | +50 points and +15 turbo |
| Empty tank or crash | End the attempt. Replay Stage resets the run. |

**Worked example.** A 500 m finish with eight gifts, one full flip and one qualifying airtime bonus gives **500 + 200 + 250 + 50 = 1,000 points**. Two players can finish in the same time with different scores.

## Drawing the Christmas world

[render](./script.js#L2823) paints the backdrop first, moves the camera, draws the ground and pickups, then layers the ghost, Santa's team and effects over them. Saving and restoring the canvas transform keeps the camera movement separate from foreground snow.

| Visual cue | Implementation | Why it helps |
| --- | --- | --- |
| Sharp graphics | [resize](./script.js#L2267) scales the drawing buffer for the screen density, capped at 2× on the board. | Keeps fine lines clear while limiting pixel work. |
| Moving forest | [makeLayer](./script.js#L2218) builds three reusable landscape layers. | Different scrolling speeds create depth. |
| Cyan ice | [iceAt](./script.js#L1379) supplies the same ice value to drawing and physics. | The visible ice tells the driver where braking weakens. |
| Lantern beam | [beam](./script.js#L1476) shapes the light against the terrain. | Light follows the hill instead of shining through it. |
| Galloping team | [leg and deerPose](./script.js#L2553) use a repeating stride tied to travel. | The gait changes as the sleigh speeds up or jumps. |

### How the snow changes

The [snow pass](./script.js#L2858) uses a cosine wave to vary `gust` from 0 to 1. The renderer draws 40 to 82 flakes with extra sideways movement during stronger gusts. Reduced motion disables these foreground flakes. The weather changes visibility while the terrain still determines grip. A ghost follows the same physics regardless of the snow pattern.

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
    classDef default fill:#E7F8FF,stroke:#00A9DF,color:#002970
    classDef emphasis fill:#002970,stroke:#00BAF2,color:#FFFFFF
    class A,C,F emphasis
```

[capturePose](./script.js#L1308) rounds x and y to quarter units and the angle to thousandths of a radian. At 120 updates per second, 22 ticks are about 0.183 seconds. [drawGhost](./script.js#L1329) interpolates between neighbouring samples. Halfway from x = 100 to x = 120, the ghost appears at x = 110.

[finish](./script.js#L1706) saves the fastest win per goal using JSON and localStorage. If storage is blocked, the in-memory record can survive another attempt in the same page. A different device or origin has separate records. There is no global leaderboard.

## What the magnet changes

In a controlled browser test, we held Gas and Turbo throughout all three stages. We repeated the test with the same inputs and activated the magnet whenever it was ready. The magnet draws nearby fuel and gifts into the sleigh.

| Course | Gas and Turbo | Same inputs with the magnet |
| --- | ---: | ---: |
| 500 m | Finished with 1,575 points | Finished with 2,100 points |
| 1,000 m | Finished with 3,275 points | Finished with 4,100 points |
| 1,500 m | Out of fuel at 1,245 m | Finished with 6,075 points |

These are scripted runs in desktop Brave with simulated 50 ms animation intervals. We triggered the solo magnet to isolate the effect of the ability. When paired, the co-pilot owns that same action. A separate two-window test verified that the co-pilot could activate the magnet and gyro and the driver could not trigger the magnet.

The three static files total 193,248 bytes. We tested desktop Brave and emulated mobile viewports, including 320 × 568 and 844 × 390. Physical Android and iPhone performance remains unverified.

## Test checklist

Use this as a rehearsal script. The expected results below are checks for your own browser.

| Try this | Expected result |
| --- | --- |
| Select Connect Controller | The room fills automatically and the main window hides its ability buttons. |
| Open a second independent controller for the same room | The extra controller receives a busy response. The first controller keeps control. |
| With a charged magnet, press M in the game, then on the controller | Only the controller activates the magnet while paired. |
| Pause and select Restart climb | The same goal restarts from zero with a full fuel tank. |
| Enable reduced motion in the operating system | Foreground gusts disappear. Check that steering still works. |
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

**What would you change to make the first race shorter?** In a practice copy, change the first value of [peaks](./script.js#L14) from 500 to 300. Check the finish arch, result distance, next goal and separate ghost record. The biome boundaries are defined independently.

**What do the three source files contain?** HTML defines what exists. CSS controls layout and presentation. JavaScript handles behaviour, simulation, drawing, sound and communication.


## Practice a live code change

Make one change at a time in a practice copy. Reload both windows after editing JavaScript. Explain your prediction before starting a run, compare the result with your prediction, then restore the original value.

| Judge’s request | Change to demonstrate | Check and limitation |
| --- | --- | --- |
| Make gifts worth more | Change [GIFT_POINTS](./script.js#L15) from 25 to 30. The popup and score read the same value. | Collect one gift and account for metres travelled when checking the total. |
| Make turbo last longer | Change [TURBO_DRAIN](./script.js#L16) from 30 to 20 per second. | Start fully charged and hold turbo away from pickups. A full charge now lasts about five seconds. |
| Reduce snowfall | Lower the 42 in the flake-count calculation inside [render](./script.js#L2823). | Compare the strongest gusts with reduced motion off. Grip and scoring should stay unchanged. |
| Explain the safety check | Trace [requestAction](./script.js#L417) and [triggerStabilize](./script.js#L1822). | The first decides who can request the action. The second checks the race phase, jump and cooldown. |
| Explain how a restart works | Trace the [retry handler](./script.js#L3588) to [startGame](./script.js#L3534) and [reset](./script.js#L1668). | The game clears held inputs, resets the sled and starts a fresh animation loop. Best records remain available. |

**Why can the sleigh coast after the controller closes?** Disconnection releases remote pedals. Velocity remains until drag, a slope or braking changes it.

**What if storage is disabled?** The running page can retain a temporary best replay. Reloading can lose that record. Pairing can still work if BroadcastChannel is available.

**How should the repository be organized?** Keep the submission branch limited to the three game files. This guide belongs on the separate documentation branch. The checklist above describes expected behavior for a manual review.
