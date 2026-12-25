# North Pole Arcade

**Team ConQueror · B/STACK GAME-I-THON Christmas Edition · PS 6 — Two Screens**

[Play the arcade](https://merry-chrismass-chi.vercel.app/) · [Start North Pole Climber](https://merry-chrismass-chi.vercel.app/?mode=game) · [View the three-file game](https://github.com/Sambhav-17/merry-chrismass/tree/main)

Can you get Santa to the workshop 800 metres away before you run out of fuel? Turbo helps you climb, but it burns fuel faster. Watch for fuel cans, collect gifts and use the pedals in midair to land on your runners.

Drive with the keyboard or touch controls, or turn a second browser window into a gamepad. The arcade also includes two timed challenges and a memory puzzle.

## Play in two windows

1. Open the arcade and select **Play now**. Leave the instructions open on the game screen.
2. Scroll to **Two-screen controller** and select **Open controller**. Place the two windows side by side so the game stays visible.
3. Wait for **Connected to game** on the remote. Select **Start**, then hold **Right pedal** to accelerate.
4. Watch the sleigh on the game screen and the speed, fuel, gifts and score on the remote. Try **Pause** and **Restart** from the remote.

The pairing panel is available on the home screen and in **North Pole Climber** and **Gift Catcher**. In Gift Catcher, the pedals move the sleigh left and right.

**Both windows must use the same browser profile on the same device.** The four-character room code pairs local windows. It cannot connect a phone to a laptop over the internet.

- **Pop-up blocked?** Choose **Copy link** and paste it into a new window in the same browser.
- **Wrong room?** Enter the code shown on the game screen and select **Connect**. Use **New code** on the game screen to start a fresh room.
- **Game paused when you switched tabs?** Keep the game visible in its own window. The game pauses when its tab becomes hidden.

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

## Run locally

Download [the main branch](https://github.com/Sambhav-17/merry-chrismass/archive/refs/heads/main.zip), extract it and open `index.html` in a browser. Keep the three files together. No installation, build step or backend is required.

If your browser isolates local files and the controller cannot pair, open both windows from the [hosted arcade](https://merry-chrismass-chi.vercel.app/) instead.

## How the game works

| File | What to look for |
| --- | --- |
| [index.html](./index.html) | The home screen, game canvas, memory board, settings, leaderboard and remote controls. |
| [style.css](./style.css) | Responsive layouts, touch pedals, animations and reduced-motion styles. |
| [script.js](./script.js) | Game rules, drawing, sound, input, pairing and saved progress. |

### Follow a pedal press

1. **Pair** sends the remote's pedal state to the game. **Sync** uses the browser's BroadcastChannel API with storage events as a fallback.
2. **Input** combines remote, keyboard and touch controls. If the remote stops sending updates, a timeout releases its pedals.
3. **Host** runs the active game through requestAnimationFrame. In **createClimber**, pressing gas accelerates the sleigh on the ground and changes its pitch in the air.
4. **Pair** sends the latest stats back to the remote. The remote displays those numbers while the main window draws the race.

### Try a small change locally

In `script.js`, find `const FINISH_M = 800` and change it to `400`. Update the distance in the Climber instructions near the top of `GAMES` as well. Reload, start a run and check that the distance display and finish line agree. The display reads the constant, while the instructions are written separately.

---

The [main branch](https://github.com/Sambhav-17/merry-chrismass/tree/main) contains the three game files. This guide lives on the [readme branch](https://github.com/Sambhav-17/merry-chrismass/tree/readme).
