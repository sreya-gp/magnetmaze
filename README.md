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
