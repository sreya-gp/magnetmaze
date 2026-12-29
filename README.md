# magnet-maze


## Level 1 Playthrough Verification

Verified from a fresh load of Level 1 (`Calibration`, `16×9` grid, `960×540` logical canvas):

| Step | Input | Observed Result |
|---|---|---|
| 1. Fresh Load | Click **Start Game** | Emitter spawns at `(4, 2)`, Block 1 at `(9, 2)`, Block 2 at `(9, 6)`, `Target 1` at `(13, 2)`, `Target 2` at `(4, 6)`. `GOAL: 0 / 2`, `TIME: 00:00`, `PULSES: 0`. |
| 2. First Hint | Align with Block 1 | Floating hint `Press A to pull · D to push · Space neutral` appears above the aligned tether. |
| 3. First Success | Press `A` (Attract) | Block 1 pulls to `(8, 2)`. Hint disappears permanently (`firstSuccess = true`). |
| 4. Incorrect Action | Move Block 1 to `(14, 2)` next to wall `(15, 2)` and press `D` (Repel) | Block 1 stays at `(14, 2)`; status banner shows `BLOCKED: Path obstructed`. |
| 5. Clean Restart | Press `R` (or click **Retry**) | All objects restore to opening positions (`(4, 2)`, `(9, 2)`, `(9, 6)`), `PULSES: 0`, `TIME: 00:00`, `GOAL: 0 / 2`. |
| 6. Solve `Target 1` | Press `D` (Repel) × 4 | Block 1 slides `(9, 2) → (13, 2)` onto `Target 1` (`completed` amber state). `GOAL: 1 / 2`. |
| 7. Neutralize & Reposition | Press `Space` (Neutral), then `ArrowDown` × 4, `ArrowLeft` × 1 | Magnet turns `NEUTRAL` (`0`), emitter moves to `(3, 6)` without disturbing Block 1. |
| 8. Solve `Target 2` & Win | Press `A` (Attract) × 5 | Block 2 slides `(9, 6) → (4, 6)` onto `Target 2`. `GOAL: 2 / 2`, `TIME` and `PULSES` freeze, and **LEVEL 1 CLEARED** overlay appears. |


## Level 1 → Level 2 Sequence & Boundary Verification

| Check | Scope / Input | Result |
|---|---|---|
| Syntax & Static Check | `node --check game.js` | **Passed** (exit code 0). |
| Pointer Corner Mapping | `1280×720` & `640×360` bounding rects | **Passed** (`(0,0)`, `(960,0)`, `(0,540)`, `(960,540)`). |
| Level 1 → Level 2 Transition | Clear Level 1 → Click **Next Level** | **Verified in code**: `handleStartButton()` advances `levelIndex` to `1` (`Shifting Pillar`, `timeLimit: 60`, `shiftInterval: 2`). |
| Keyboard & Pointer Boundary Cases | `e.repeat` held key, 2px near-miss outside sprite bounds, wall-adjacent block | **Verified in code**: `!e.repeat` blocks double credit; `pointInBounds()` returns `false` 2px outside; `isOccupied()` blocks wall-adjacent movement. |
| Failure & 3 Restarts | Level 2 `00:00` timeout → **Retry Level**; `R` key; **Retry** button | **Verified in code**: `levelFailed` shows `TIME EXPIRED` with remaining target count; `resetLevelObjects()` restores `player`, `blocks`, `targets`, `shiftingWalls`, `levelElapsed`, and clears `levelFailed`/`levelCleared`. |
| Live Browser Audio & Visual Render | Web Audio `AudioContext` playback & live canvas paint | **Unrun in CLI** (requires interactive browser session). |


## Static Release Notes

### Controls
- **Arrow Keys** (or click an adjacent tile): Move magnetic emitter
- **`A`**: Set **Attract** & pull aligned metal block toward emitter
- **`D`**: Set **Repel** & push aligned metal block away from emitter
- **`Space`**: Set **Neutral** (disable magnetic field to reposition freely)
- **`P`** (or click emitter / **POLARITY** badge): Toggle polarity
- **`R`** (or **Retry**): Clean reset of current level
- **Sound: ON / OFF**: Mute or unmute synthesized Web Audio cues

### Winning Steps
- **Level 1 (`Calibration`):** Push Block 1 onto `Target 1` with `D`, press `Space` to neutralize, move to row 6, and pull Block 2 onto `Target 2` with `A`.
- **Level 2 (`Shifting Pillar`):** Time pulses around the 2-pulse shifting gates (`WARNING` → `ACTIVE`/`RECOVERY`) within the `00:60` countdown to route both blocks onto `Target 1` and `Target 2`.

### AI Assistance & Team Changes
- Built with AI assistance for HTML5 Canvas rendering, grid/sprite-bounds collision, unified keyboard/pointer input, Level 1 & Level 2 mechanics, Web Audio synthesis, and `prefers-reduced-motion` support.
- All assets use relative paths (`index.html`, `style.css`, `game.js`) with no external dependencies or debug overlays.

### Open Issues
- None blocking static release; live browser Web Audio and visual playthrough remain to be spot-checked in a browser window.
