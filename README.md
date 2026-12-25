# North Pole Arcade

**Team ConQueror · B/STACK GAME-I-THON Christmas Edition · PS 6 — Two Screens**

**Can you get Santa to the workshop faster without burning through the fuel you need to finish?** One browser window draws the hills. A second becomes a gamepad with live gauges. Watch the next slope, choose when to boost and use the same pedals to level the sleigh before it lands.

```mermaid
flowchart LR
    R["Sleigh remote<br/>Brake · Turbo · Gas"] -->|Pedals| G["North Pole Climber<br/>800 m to the workshop"]
    G -->|Live readings| S["Remote dashboard<br/>Speed · Fuel · Gifts · Score"]
    classDef primary fill:#102b50,stroke:#102b50,color:#fff
    classDef accent fill:#d8f5ee,stroke:#14836d,color:#07493d
    class G primary
    class R,S accent
```

<p align="center">
  <a href="https://merry-chrismass-chi.vercel.app/"><strong>Open the arcade</strong></a> &nbsp; · &nbsp;
  <a href="https://merry-chrismass-chi.vercel.app/?mode=game">Race demo</a> &nbsp; · &nbsp;
  <a href="https://merry-chrismass-chi.vercel.app/?mode=controller">Sleigh remote</a> &nbsp; · &nbsp;
  <a href="https://github.com/Sambhav-17/merry-chrismass/tree/main">Game source</a> &nbsp; · &nbsp;
  <a href="#run-locally">Run locally</a>
</p>

[The challenge](#make-the-last-climb) · [Player journey](#player-journey) · [Demo](#try-the-demo) · [Architecture](#architecture) · [Game physics](#game-physics) · [Controller API](#controller-api-reference) · [Reproduce](#reproduce-the-results) · [Live changes](#questions-for-the-team)

## Make the last climb

Imagine the fuel gauge reads **24%**. The next can is just beyond a ridge. Do you hold Turbo, stay on Gas or coast down the other side?

| Input held for one second | Fuel used | Fuel left from 24 | What changes |
| --- | ---: | ---: | --- |
| Coast | 1 | 23 | Momentum carries the sleigh. Rolling resistance slows it down. |
| Gas | 8 | 16 | The wheels drive uphill. In the air the nose rises. |
| Turbo | 16 | 8 | On the ground the engine pushes harder and can accelerate to a higher speed. |

These are [fuel calculations](./script.js#L992-L997) for one second of active simulation without a pickup. A [fuel can](./script.js#L1030-L1035) adds 36 units up to a full tank of 100. The best choice depends on the slope. Boosting while airborne still costs fuel, but the [engine applies drive only on the ground](./script.js#L937-L952).

**For the driver**, the immediate problem is landing. Release Gas when the nose rises too far and tap Brake to tip forward. **For a teammate**, the remote offers a different job. Watch fuel and speed, call out the remaining reserve and apply Turbo when the wheels touch down. Either player can operate the pedals.

| Decision | What the game rewards | What to watch |
| --- | --- | --- |
| Take the direct line | 2 points per whole metre of progress | Reversing and covering the same ground again earns no extra distance points. |
| Reach for a gift | 50 points per gift | A high jump may carry you past the next fuel can. |
| Complete a flip | 200 points per qualifying rotation | The landing angle matters as much as the rotation. |
| Break a tree | 25 points | The hit reduces horizontal speed by 10%. |
| Finish with fuel | 1,000 points plus 10 per rounded fuel unit | Keeping 20 extra units is worth the same as one flip. |

> **Scope of the demo**
>
> Both windows run in the same browser profile on one device. They can sit side by side or on separate monitors. The four-character room code selects a local game. It does not connect a phone to a laptop over the internet. All four games also work with a single window.

## Player journey

```mermaid
flowchart TD
    A["Open North Pole Arcade"] --> B{"Choose a game"}
    B --> C["Climber or Gift Catcher"]
    B --> D["Snowball Pop or Ornament Memory"]
    C --> E{"Use a second window?"}
    E -->|Yes| F["Open controller and confirm the room"]
    E -->|No| G["Use local controls"]
    F --> H["Start game"]
    G --> H
    D --> H
    H --> I{"How did the run end?"}
    I -->|Finish or timeout| J["Review score, XP and coins"]
    I -->|Crash or stall| J
    J --> K["Check records and achievements"]
    K -->|Play again| H
    K -->|Switch games| B
    classDef start fill:#102b50,stroke:#102b50,color:#fff
    classDef review fill:#e0f3ff,stroke:#1574bb,color:#092754
    classDef hold fill:#fff0db,stroke:#b75b19,color:#773708
    classDef result fill:#d8f5ee,stroke:#14836d,color:#07493d
    class A,H start
    class B,E,F review
    class I hold
    class J,K result
```

### Try the demo

1. **Start with one screen.** [Open the race](https://merry-chrismass-chi.vercel.app/?mode=game), choose **Start game** and hold **D** or **Gas**. Watch the suspension compress as the front wheels meet the first slope.
2. **Add the remote.** Select **Open controller** below the race. Keep the game visible alongside the pop-up. Wait for **Connected to game**. If you opened the remote separately, enter the four-character code shown on the game screen.
3. **Hand over control.** Release the keyboard and hold **Right pedal** on the remote. Compare the rising speed and falling fuel on both screens. Hold **Turbo** briefly while climbing.
4. **Test the return path.** Press **Pause** on the remote and look for **Paused** on both screens. Select **Restart**. Check that distance, gifts and score reset and the tank refills.
5. **Try the same controller in a different game.** From **Games**, choose **Gift Catcher**. Left and right now move the sleigh across the screen. Catch five gifts in a row and watch the multiplier change on the fifth catch.

<details>
<summary>All four games, keyboard shortcuts and touch controls</summary>

| Game | Goal | Controls |
| --- | --- | --- |
| North Pole Climber | Reach the workshop at 800 m. Land flips for bonus points. | Right or D for gas, Left or A to brake or reverse, Space, W or Up for turbo. Touch players can use the pedals. |
| Gift Catcher | Catch gifts for 60 seconds. Every five consecutive catches raise the multiplier, up to 5×. Avoid coal. | Move with Left and Right, A and D, a mouse or a finger. Press Space to boost. |
| Snowball Pop | Hit targets before they melt. Keep a streak going for 60 seconds without hitting coal. | Tap or click a target, or aim with the arrow keys and throw with Space. |
| Ornament Memory | Match eight pairs in as few moves as possible. Faster finishes earn more points. | Select cards by touch or mouse, or move with the arrow keys and flip with Enter or Space. |

Select **Games** to switch challenges. Each game shows its controls before you select **Start game**. During play, use **P** to pause and **R** to restart.

The two-window controls are available for Climber and Gift Catcher. Snowball Pop uses the point you aim at. Ornament Memory uses the card you select.

</details>

### What each screen answers

| Screen | Player question | Implementation |
| --- | --- | --- |
| Home | What can I play today? | [Hub](./script.js#L2314-L2439) builds the game cards, profile and daily challenge. |
| Game | What do I do next? | [Host](./script.js#L1878-L1928) shows instructions, the active play surface, controls and live counters. |
| Remote | Did my input reach the race? | [Pair](./script.js#L2133-L2148) displays speed, fuel, gifts, score and game status from the other window. |
| Results | Why did I earn this score? | [Results](./script.js#L1929-L1957) combines game-specific statistics with rewards and personal records. |
| Leaderboard | How does the run compare? | [Leaderboard](./script.js#L1738-L1788) keeps up to 20 local entries per game and shows the top 10 for the selected filter. |
| Achievements | What should I attempt next? | [Eight badges](./script.js#L1657-L1666) include First Flight for reaching the workshop and Christmas Legend for playing all four games. |
| Settings | Can I reduce movement or sound? | [Settings](./index.html#L154-L165) offers volume controls and reduced motion, which removes shake and falling snow. |

## Architecture

The same HTML file opens in two roles. The game window calculates the score and draws the world. The controller sends button states and displays the game’s reply. Both players see the outcome of one simulation.

```mermaid
flowchart TB
    Remote["Controller window · Pair"] <-->|"Input and live readings"| Bus["Sync · BroadcastChannel or storage events"]
    subgraph Game["Game window"]
        Bus --> Input["Input · keyboard, pointer and remote"]
        Input --> Host["Host · frame loop and run state"]
        Host --> Games["Climber · Catcher · Snowball · Memory"]
        Games --> View["Canvas, cards and audio"]
        Games --> Results["Score and rewards"]
        Host -->|Telemetry| Bus
    end
    Results --> Profile[("Local profile and leaderboard")]
    classDef primary fill:#102b50,stroke:#102b50,color:#fff
    classDef accent fill:#d8f5ee,stroke:#14836d,color:#07493d
    class Remote,Host,Profile primary
    class Games,Bus accent
```

### Technology stack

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

### What happens when a player presses Gas?

```mermaid
sequenceDiagram
    actor P as Player
    participant R as Remote
    participant S as Sync
    participant G as Game window
    participant C as Climber
    R->>S: hello with room code
    S->>G: Deliver matching room
    alt Another remote is connected
        G-->>R: busy
    else Room available
        G-->>R: welcome
        P->>R: Hold Right pedal
        R->>S: input with right set to true
        S->>G: Deliver once
        G->>C: Combine local and remote pedals
        C-->>G: Updated motion, fuel and score
        G-->>R: telemetry
        R-->>P: Refresh the dashboard
        P->>R: Release Right pedal
        R->>S: input with right set to false
        S->>G: Clear remote gas
    end
```

1. [Pair](./script.js#L2099-L2121) sends the held buttons immediately and repeats them every 200 ms while pressed. [Sync](./script.js#L154-L210) routes messages by room.
2. [Input](./script.js#L818-L842) combines local and remote controls. If messages stop for more than 700 ms, it clears the remote pedals so a closed window cannot leave the accelerator stuck.
3. [Host](./script.js#L1832-L1850) limits elapsed time to 50 ms per frame. [Climber](./script.js#L1066-L1076) divides that time into 1/120-second physics steps. Smaller steps keep the suspension stable when rendering slows down.
4. [Wheel contact](./script.js#L896-L951) determines how the springs push back against the slope. Unequal forces rotate the sleigh. [The dashboard](./script.js#L1049-L1054) converts speed from pixels per second to km/h using 24 pixels per metre.

**Why can the gauges differ briefly?** The game redraws every frame. Its [regular remote updates](./script.js#L1844-L1849) are spaced roughly 120 ms apart on BroadcastChannel or 500 ms on the storage fallback. The game rounds fuel up for its own display and to the nearest integer for the remote. At 72.2 units the two displays can legitimately show 73% and 72%.

### From Start to Play again

```mermaid
stateDiagram-v2
    [*] --> Ready
    Ready --> Running : Start game
    Running --> Paused : Pause or hide game
    Paused --> Running : Resume
    Running --> Over : Game reports a result
    Over --> Running : Play again
    Running --> Running : Restart
    Paused --> Running : Restart
    Over --> [*] : Return to arcade
```

[Host.finish](./script.js#L1929-L1938) checks the run identifier before accepting a result. A delayed callback from an old game cannot finish a new one. [Rewards](./script.js#L1688-L1699) also remembers the last 40 rewarded run identifiers. This prevents the same result from paying out twice.

## Game physics

### Why use two clocks?

The browser decides when it can draw another frame. The sleigh’s springs need short, consistent steps. The [frame loop](./script.js#L1832-L1850) measures elapsed seconds and caps a single update at 0.05 seconds. The [Climber loop](./script.js#L1066-L1071) saves any fraction too small for a full step.

```js
accumulator += dt;
while (accumulator >= 1 / 120) {
  step(1 / 120, inp);
  accumulator -= 1 / 120;
}
```

At 60 frames per second, a typical frame contains two physics steps. At 30 it contains four. After a long stall, the cap discards excess elapsed time. The game may briefly fall behind real time, but the sleigh avoids one enormous jump through the terrain.

```mermaid
flowchart LR
    A["Read elapsed time"] --> B["Add up to 50 ms"]
    B --> C{"At least 1/120 s left?"}
    C -->|Yes| D["Apply forces and move"]
    D --> E["Subtract one step"]
    E --> C
    C -->|No| F["Check pickups and finish"]
    F --> G["Draw world and gauges"]
    classDef primary fill:#102b50,stroke:#102b50,color:#fff
    classDef accent fill:#d8f5ee,stroke:#14836d,color:#07493d
    class A,G primary
    class C,D accent
```

### How the sleigh follows a hill

| Step | What the code calculates | What you can see |
| --- | --- | --- |
| [Build the road](./script.js#L857-L870) | Three sine waves with random starting phases create broad hills and smaller bumps. Their effect fades near the start and workshop. | Each restart can give you a different route. |
| [Find the slope](./script.js#L869-L870) | Compare ground height four pixels on either side of the wheel. Canvas coordinates increase downward. | The vehicle tilts in the direction of travel over a ridge. |
| [Compress the springs](./script.js#L903-L931) | Each wheel pushes away from the ground. Spring force grows with compression. Damping resists rapid bouncing. | The front end lifts before the rear reaches the hill. |
| [Drive or rotate](./script.js#L933-L953) | On the ground, drive follows the slope. In the air, Gas and Brake apply opposite turning forces. | A pedal that accelerates on a hill changes the landing angle after takeoff. |
| [Move the vehicle](./script.js#L955-L960) | Update velocity from acceleration, then use the new velocity to update position. | The sleigh continues moving after you release Gas. |
| [Check the landing](./script.js#L962-L989) | Accumulate rotation in the air. A flip award requires more than 0.35 seconds airborne and a landing angle within 1.2 radians of the slope. | A successful flip earns 200 points. Striking the terrain with the body can end the run. |

**A spring calculation.** The [vehicle settings](./script.js#L847-L855) give the spring a strength of 170 and damping of 15. At four pixels of compression and zero speed along the ground normal, the push is `170 × 4 = 680`. As the wheel rebounds at 20 pixels per second, the push falls to `680 − 15 × 20 = 380`. This is why the vehicle settles after a bump.

### Drawing the Christmas world

The [drawing helpers](./script.js#L463-L529) build shapes with Canvas paths. The [race renderer](./script.js#L1079-L1170) positions the camera, paints the landscape and places objects against the same ground function used for contact. The [vehicle drawing](./script.js#L1171-L1214) then turns with the simulated chassis. The [memory symbols](./script.js#L1525-L1593) use small canvases inside individual buttons so each card can receive keyboard focus.

## Scoring and progression

### North Pole Climber

Suppose a run reaches 300 metres, collects four gifts and lands one flip without breaking a tree. The [score formula](./script.js#L888) gives **1,000 points**.

```mermaid
pie showData
    title Example run · 1,000 points
    "Distance · 300 m at 2 points" : 600
    "Gifts · 4 at 50 points" : 200
    "One landed flip" : 200
```

[Distance](./script.js#L1071-L1078) records the furthest point reached. [The finish bonus](./script.js#L1008-L1018) applies only when you cross the arch. Running out of fuel still gives you a chance to coast. The stall timer counts time below 18 pixels per second with an empty tank and ends the run once it exceeds 1.2 seconds.

### Gift Catcher

The [catch test](./script.js#L1315-L1327) checks both the previous and current position of a falling object. That lets a fast gift cross the sack’s opening between frames. Its centre must also pass within 62 pixels horizontally.

The [multiplier](./script.js#L1251-L1283) increases every five catches up to 5×. Four ordinary gifts followed by a gold gift earn **140 points**. The first four give 40. The fifth raises the multiplier before scoring, so gold gives 100. A missed gift removes three from the streak, down to zero. Coal clears the streak and deducts up to 30 points.

### Snowball Pop

[The throw handler](./script.js#L1414-L1439) searches the targets in reverse drawing order, so a tap on two overlapping targets hits the top one. It compares the distance from the tap to the target centre with 1.15 times the radius.

A snowman gives 10 base points, an ornament 15 and a gold target 50. A miss breaks the streak. Coal also costs up to 30 points. A fifth consecutive hit on an ornament earns **30 points** at 2×. The reaction label shows how quickly you responded.

### Ornament Memory

The [card handler](./script.js#L1594-L1620) starts the clock on the first flip and counts a move on the second. A mismatch locks input for 900 ms while the cards turn back. This prevents a third card entering the comparison.

The [final score](./script.js#L1622-L1630) starts at 2,000. Each second costs 10 points and every move beyond the minimum eight costs 45. A 30-second game completed in 12 moves earns **1,520 points**. The score cannot drop below 100.

<details>
<summary>How a result becomes XP, coins, records and daily progress</summary>

For the 1,000-point Climber example, assume the run ends with four gifts and the player already has the flip badge.

| Reward | Calculation | Result |
| --- | --- | ---: |
| Base XP | 20 plus one per 20 points, with the score contribution capped at 150 | 70 XP |
| Base coins | One per 50 points plus four gifts | 24 coins |
| Beat an existing personal best | Added only if a previous positive record existed | +50 XP |
| Unlock a new achievement | Applied once per new badge | +75 XP and 20 coins |
| Complete the daily goal | Applied once for that day | +100 XP and 50 coins |

[Daily challenges](./script.js#L1668-L1687) count progress in two ways. Making ten memory matches can span multiple rounds. Scoring 500 in Gift Catcher requires one qualifying run. [Rewards.apply](./script.js#L1689-L1734) records progress before the results panel appears.

</details>

## Run locally

Download the [main branch ZIP](https://github.com/Sambhav-17/merry-chrismass/archive/refs/heads/main.zip), extract it and open **index.html**. Keep all three files together. The game needs no package installation, build step, game engine, external asset downloads or backend.

If a browser isolates local files and prevents pairing, open both windows from the hosted arcade. The [main branch](https://github.com/Sambhav-17/merry-chrismass/tree/main) contains only the game. This guide lives on the [readme branch](https://github.com/Sambhav-17/merry-chrismass/tree/readme).

To inspect the exact submission from a terminal, clone the game branch.

```bash
git clone --branch main --single-branch https://github.com/Sambhav-17/merry-chrismass.git
cd merry-chrismass
git ls-files
```

| File | Source size | Responsibility |
| --- | ---: | --- |
| [index.html](./index.html) | 11,699 bytes | Views, accessibility labels and control elements |
| [style.css](./style.css) | 29,274 bytes | Layout, responsive rules and animation |
| [script.js](./script.js) | 134,010 bytes | Game logic, artwork, audio, controls and storage |
| **Total** | **174,983 bytes** | Uncompressed source |

<details>
<summary>Deployment and troubleshooting</summary>

| Symptom | What to check |
| --- | --- |
| The controller never opens | Select **Copy link** and paste it into a separate window if pop-ups are blocked. |
| The remote cannot find the race | Match the four-character code. Use the same browser profile and site for both windows. |
| The room is busy | Close the old controller or choose **New code** in the game, then reconnect. |
| The race pauses when switching tabs | Place two windows side by side. The game pauses when hidden. |
| Records disappeared | Scores belong to the current browser storage. When storage is blocked, progress lasts only for the tab. |
| Audio starts silent | Interact with the game, then check Sound and master volume. The browser audio context starts from a user action. |

</details>

## Controller API reference

[Sync.send](./script.js#L195-L206) wraps each message with the app name, room, type, timestamp, payload, sender and a unique message ID. The [receiver](./script.js#L177-L187) rejects other rooms and messages from itself. It remembers up to 300 IDs so a copy delivered through both transports runs only once.

| Message | Direction | Purpose |
| --- | --- | --- |
| `hello` | Remote → game | Request pairing and repeat once per second to keep the connection alive. |
| `welcome` / `busy` | Game → remote | Confirm the requesting window or report that another controller is active. |
| `input` | Remote → game | Send the current values of `left`, `right` and `turbo`. |
| `command` | Remote → game | Send a single `start`, `pause` or `restart` request. |
| `telemetry` | Game → remote | Return score, speed, fuel, gifts and status. |
| `bye` | Either direction | Signal that a window is leaving or changing rooms. |

**Held actions and commands behave differently.** A repeated pedal state keeps Gas held. A repeated Pause command would toggle the game again. The [command handler](./script.js#L2088-L2098) checks whether the player is at the hub, ready, paused or finished before acting on Start.

**Two different timeouts protect play.** [Input](./script.js#L818-L841) clears stale pedals after 700 ms. The [connection check](./script.js#L2193-L2221) marks a peer offline after more than 3.5 seconds of silence, checked once per second. This gives the remote time to reconnect without leaving the sleigh accelerating.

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

**Check the source locally.** Run these optional checks from the game folder with Node.js and a shell. The game itself runs in the browser.

```bash
node --check script.js
wc -c index.html style.css script.js
```

<details>
<summary>Repeat the frame timing experiment</summary>

Use a 360 × 640 touch viewport, 2× pixel density and 4× CPU slowdown in desktop Chromium developer tools. Start Climber and keep the game visible. Run the snippet below in the game window’s console and return focus to the pedals. Sampling starts after three seconds.

```js
setTimeout(() => {
  const intervals = [];
  let previous;
  function sample(now) {
    if (previous !== undefined) intervals.push(now - previous);
    previous = now;
    if (intervals.length < 240) return requestAnimationFrame(sample);
    const elapsed = intervals.reduce((sum, ms) => sum + ms, 0);
    intervals.sort((a, b) => a - b);
    console.table({
      callbacksPerSecond: 240000 / elapsed,
      p95Milliseconds: intervals[Math.ceil(0.95 * intervals.length) - 1]
    });
  }
  requestAnimationFrame(sample);
}, 3000);
```

The 95th percentile is the interval at or below which 95% of the samples fell. Results vary with hardware, window visibility and background work.

</details>

## Questions for the team

**Why does only one window calculate physics?** Separate simulations could generate different hills or disagree about a landing. A single game window owns movement, pickups and rewards. The controller only needs the latest readings.

**What happens if two people press Gas?** [Input.state](./script.js#L818-L841) combines the sources with logical OR. Releasing one pedal leaves the other active. Pressing both does not double the engine force.

**How would you shorten the race during a live review?**

In a local copy, change [FINISH_M](./script.js#L855) from 800 to 400. Update the distance in [the instructions](./script.js#L46-L50), reload and start a race. The dashboard should show a 400 m target and the workshop should appear at the shorter distance.

**Why edit two places?** The finish position and dashboard use the same numeric constant. The help text contains a separate written distance. A useful follow-up is to generate that sentence from the constant so the two cannot drift apart.

**How would you change only one timed game?** In a practice copy, change [Gift Catcher’s DURATION](./script.js#L1251) from 60 to 15 and adjust its help text. Restart Catcher, check the countdown and confirm that [Snowball Pop](./script.js#L1386) still starts at 60. Each game keeps its own variables inside its creation function.

## What a playtest would need to prove

The browser checks establish that the two windows exchange controls and readings. A useful next test is whether a teammate makes the race easier to learn.

- **First ten seconds.** Give new players the race link without instructions. Record how many move the sleigh and identify the fuel gauge.
- **Two-screen play.** Alternate which mode players try first. Compare pairing time, successful finishes and fuel remaining over several runs because terrain varies.
- **Phone layout.** Repeat on physical Android and iPhone browsers in both orientations. Check that the full race and all three pedals are accessible before measuring longer sessions.

[Play the arcade](https://merry-chrismass-chi.vercel.app/) · [Race demo](https://merry-chrismass-chi.vercel.app/?mode=game) · [Game files](https://github.com/Sambhav-17/merry-chrismass/tree/main) · [Controller code](./script.js#L2002-L2221)

## Team and attribution

**Team ConQueror** built North Pole Arcade for the B/STACK GAME-I-THON Christmas Edition. The [drawing routines](./script.js#L463-L817) generate the artwork and the [Web Audio routines](./script.js#L214-L318) generate sound in the browser. Vercel hosts the static game. Playwright was used for development checks outside the three-file submission.
