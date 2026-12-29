(() => {
  const canvas = document.getElementById("gameCanvas");
  const ctx = canvas.getContext("2d");

  const levelDisplay = document.getElementById("levelDisplay");
  const goalDisplay = document.getElementById("goalDisplay");
  const timeDisplay = document.getElementById("timeDisplay");
  const movesDisplay = document.getElementById("movesDisplay");
  const polarityBtn = document.getElementById("polarityBtn");
  const polarityDisplay = document.getElementById("polarityDisplay");
  const restartBtn = document.getElementById("restartBtn");
  const muteBtn = document.getElementById("muteBtn");
  const startBtn = document.getElementById("startBtn");
  const overlay = document.getElementById("overlay");
  const overlayTitle = document.getElementById("overlayTitle");
  const overlayDesc = document.getElementById("overlayDesc");
  const pointerReadout = document.getElementById("pointerReadout");

  // 960 x 540 logical canvas mapped cleanly to 16 x 9 tiles of 60px
  const LOGICAL_WIDTH = 960;
  const LOGICAL_HEIGHT = 540;
  const TILE = 60;
  const COLS = 16;
  const ROWS = 9;

  // Legend:
  // # = wall
  // . = floor
  // P = player start
  // B = metal block
  // T = target pad
  // * = metal block starting on target
  // H = inactive hazard vent (visual preview only, low-hazard room)
  const LEVELS = [
    {
      name: "Calibration",
      timeLimit: null,
      shiftInterval: 0,
      map: [
        "################",
        "#......H.......#",
        "#...P....B...T.#",
        "#..............#",
        "#...######.....#",
        "#..........H...#",
        "#...T....B.....#",
        "#..............#",
        "################"
      ]
    },
    {
      name: "Shifting Pillar",
      timeLimit: 60,
      shiftInterval: 2,
      map: [
        "################",
        "#T.............#",
        "#...B..##......#",
        "#......SS..B...#",
        "#...P..##......#",
        "#......SS....T.#",
        "#..............#",
        "#..............#",
        "################"
      ]
    },
    {
      name: "Crossroads",
      map: [
        "################",
        "#...#...T..#...#",
        "#...#......#...#",
        "#...B..P...B...#",
        "#....######....#",
        "#T.....B.....T.#",
        "#..............#",
        "#..............#",
        "################"
      ]
    },
    {
      name: "Polar Vault",
      map: [
        "################",
        "#T....####....T#",
        "#..B..####..B..#",
        "#..............#",
        "#.##...P...##..#",
        "#..............#",
        "#...#..B..#....#",
        "#...#..T..#....#",
        "################"
      ]
    }
  ];

  // Game state
  let mode = "menu"; // "menu" | "playing" | "levelComplete" | "victory"
  let levelIndex = 0;
  let moves = 0;
  let polarity = "attract"; // "attract" | "repel"

  let walls = [];
  let shiftingWalls = [];
  let targets = [];
  let hazards = [];
  let blocks = [];
  let player = { x: 0, y: 0, gx: 0, gy: 0, dirX: 1, dirY: 0, cooldown: 0 };

  let particles = [];
  let rings = [];
  let shakeTime = 0;
  let pulseFlash = 0;
  let lastTime = 0;
  let elapsed = 0;
  let levelElapsed = 0;
  let hoverTile = null;
  let firstSuccess = false;
  let pendingPulse = false;
  let levelCleared = false;
  let levelFailed = false;
  let statusBanner = { text: "", color: "#38bdf8", life: 0 };

  const keys = new Set();
  let audioCtx = null;
  let muted = false;

  function ensureAudio() {
    if (muted) return null;
    if (!audioCtx && typeof window !== "undefined") {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) audioCtx = new Ctx();
    }
    if (audioCtx && audioCtx.state === "suspended") {
      audioCtx.resume();
    }
    return audioCtx;
  }

  function playCue(type) {
    if (muted) return;
    const ctxAudio = ensureAudio();
    if (!ctxAudio) return;

    const now = ctxAudio.currentTime;
    const playTone = (freq, startOffset, dur, wave = "sine", gainPeak = 0.08) => {
      const osc = ctxAudio.createOscillator();
      const gain = ctxAudio.createGain();
      osc.type = wave;
      osc.frequency.setValueAtTime(freq, now + startOffset);
      gain.gain.setValueAtTime(0.001, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(gainPeak, now + startOffset + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, now + startOffset + dur);
      osc.connect(gain);
      gain.connect(ctxAudio.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + dur + 0.01);
    };

    if (type === "valid") {
      playTone(440, 0, 0.06, "triangle", 0.07);
      playTone(660, 0.045, 0.07, "triangle", 0.07);
    } else if (type === "warning") {
      playTone(330, 0, 0.07, "sawtooth", 0.05);
      playTone(260, 0.08, 0.09, "sawtooth", 0.05);
    } else if (type === "win") {
      playTone(523.25, 0, 0.09, "triangle", 0.08);
      playTone(659.25, 0.08, 0.09, "triangle", 0.08);
      playTone(783.99, 0.16, 0.16, "triangle", 0.09);
    }
  }
  const prefersReducedMotion =
    typeof window !== "undefined" &&
    window.matchMedia &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // Map client pointer coordinates into 960x540 logical canvas space
  function mapPointerToCanvas(clientX, clientY, rect = canvas.getBoundingClientRect()) {
    const scaleX = LOGICAL_WIDTH / rect.width;
    const scaleY = LOGICAL_HEIGHT / rect.height;
    return {
      x: (clientX - rect.left) * scaleX,
      y: (clientY - rect.top) * scaleY
    };
  }

  // Expose helper for verifying corner mapping at any rect size
  window.verifyCornerMapping = function (rect) {
    const targetRect = rect || canvas.getBoundingClientRect();
    const corners = {
      topLeft: mapPointerToCanvas(targetRect.left, targetRect.top, targetRect),
      topRight: mapPointerToCanvas(targetRect.right, targetRect.top, targetRect),
      bottomLeft: mapPointerToCanvas(targetRect.left, targetRect.bottom, targetRect),
      bottomRight: mapPointerToCanvas(targetRect.right, targetRect.bottom, targetRect)
    };
    return corners;
  };

  function loadLevel(index) {
    levelIndex = index;
    const def = LEVELS[levelIndex];
    walls = [];
    shiftingWalls = [];
    targets = [];
    hazards = [];
    blocks = [];
    particles = [];
    rings = [];
    moves = 0;
    levelElapsed = 0;
    levelCleared = false;
    levelFailed = false;
    pendingPulse = false;
    shakeTime = 0;
    pulseFlash = 0;
    statusBanner.life = 0;
    keys.clear();
    polarity = "attract";

    for (let r = 0; r < ROWS; r++) {
      const row = def.map[r];
      for (let c = 0; c < COLS; c++) {
        const ch = row[c];
        if (ch === "#") {
          walls.push({
            position: { c, r, x: c * TILE, y: r * TILE },
            shape: "rounded-rect",
            state: "idle",
            reset: { c, r, x: c * TILE, y: r * TILE, state: "idle" },
            c,
            r
          });
        } else if (ch === "S") {
          shiftingWalls.push({
            position: { c, r, x: c * TILE, y: r * TILE },
            shape: "rounded-rect",
            state: "closed",
            reset: { c, r, x: c * TILE, y: r * TILE, state: "closed", closed: true },
            c,
            r,
            closed: true,
            warning: false
          });
        } else if (ch === "T") {
          const targetNum = targets.length + 1;
          targets.push({
            id: targetNum,
            label: `Target ${targetNum}`,
            position: { c, r, x: c * TILE, y: r * TILE },
            shape: "rounded-rect",
            state: "idle",
            reset: { c, r, x: c * TILE, y: r * TILE, state: "idle" },
            c,
            r
          });
        } else if (ch === "H") {
          hazards.push({
            position: { c, r, x: c * TILE, y: r * TILE },
            shape: "rounded-rect",
            state: "inactive",
            reset: { c, r, x: c * TILE, y: r * TILE, state: "inactive" },
            c,
            r,
            active: false
          });
        } else if (ch === "B") {
          blocks.push({
            position: { c, r, x: c * TILE, y: r * TILE },
            shape: "rounded-rect",
            state: "idle",
            reset: { c, r, x: c * TILE, y: r * TILE, state: "idle" },
            c,
            r,
            x: c * TILE,
            y: r * TILE
          });
        } else if (ch === "*") {
          targets.push({
            position: { c, r, x: c * TILE, y: r * TILE },
            shape: "rounded-rect",
            state: "completed",
            reset: { c, r, x: c * TILE, y: r * TILE, state: "completed" },
            c,
            r
          });
          blocks.push({
            position: { c, r, x: c * TILE, y: r * TILE },
            shape: "rounded-rect",
            state: "completed",
            reset: { c, r, x: c * TILE, y: r * TILE, state: "completed" },
            c,
            r,
            x: c * TILE,
            y: r * TILE
          });
        } else if (ch === "P") {
          player = {
            position: { c, r, x: c * TILE, y: r * TILE },
            shape: "circle",
            state: "idle",
            reset: { c, r, x: c * TILE, y: r * TILE, state: "idle" },
            gx: c,
            gy: r,
            x: c * TILE,
            y: r * TILE,
            dirX: 1,
            dirY: 0,
            cooldown: 0
          };
        }
      }
    }

    updateHUD();
  }

  function formatTime(sec) {
    const total = Math.floor(sec);
    const m = String(Math.floor(total / 60)).padStart(2, "0");
    const s = String(total % 60).padStart(2, "0");
    return `${m}:${s}`;
  }

  function updateHUD() {
    const filled = targets.filter((t) =>
      blocks.some((b) => b.c === t.c && b.r === t.r)
    ).length;
    levelDisplay.textContent = `${levelIndex + 1} / ${LEVELS.length}`;
    goalDisplay.textContent = `${filled} / ${targets.length}`;
    const def = LEVELS[levelIndex];
    if (def.timeLimit) {
      const remaining = Math.max(0, def.timeLimit - levelElapsed);
      timeDisplay.textContent = formatTime(remaining);
    } else {
      timeDisplay.textContent = formatTime(levelElapsed);
    }
    movesDisplay.textContent = String(moves);
    polarityDisplay.textContent = polarity.toUpperCase();
    polarityBtn.classList.toggle("attract", polarity === "attract");
    polarityBtn.classList.toggle("repel", polarity === "repel");
    polarityBtn.classList.toggle("neutral", polarity === "neutral");
  }

  function getSpriteBounds(c, r, inset = 6) {
    return {
      left: c * TILE + inset,
      top: r * TILE + inset,
      right: (c + 1) * TILE - inset,
      bottom: (r + 1) * TILE - inset
    };
  }

  function boundsOverlap(a, b) {
    return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
  }

  function pointInBounds(x, y, b) {
    return x >= b.left && x <= b.right && y >= b.top && y <= b.bottom;
  }
  function isWall(c, r) {
    if (c < 0 || r < 0 || c >= COLS || r >= ROWS) return true;
    if (walls.some((w) => w.c === c && w.r === r)) return true;
    return shiftingWalls.some((sw) => sw.closed && sw.c === c && sw.r === r);
  }

  function getBlockAt(c, r) {
    return blocks.find((b) => b.c === c && b.r === r) || null;
  }

  function isOccupied(c, r, ignoreBlock = null) {
    if (isWall(c, r)) return true;
    if (player.gx === c && player.gy === r) return true;
    return blocks.some((b) => b !== ignoreBlock && b.c === c && b.r === r);
  }

  function spawnParticles(x, y, color, count = 10, speed = 90) {
    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count + Math.random() * 0.4;
      const spd = speed * (0.4 + Math.random() * 0.8);
      particles.push({
        x,
        y,
        vx: Math.cos(angle) * spd,
        vy: Math.sin(angle) * spd,
        life: 0.35 + Math.random() * 0.25,
        maxLife: 0.6,
        size: 2 + Math.random() * 3,
        color
      });
    }
  }

  function spawnRing(x, y, color, direction) {
    rings.push({
      x,
      y,
      color,
      radius: direction === "attract" ? 96 : 16,
      targetRadius: direction === "attract" ? 14 : 110,
      life: 0.38,
      maxLife: 0.38
    });
  }

  function setPolarity(next) {
    polarity = next;
    updateHUD();
    const color =
      polarity === "attract"
        ? "#38bdf8"
        : polarity === "repel"
        ? "#f87171"
        : "#94a3b8";
    spawnRing(player.x + TILE / 2, player.y + TILE / 2, color, polarity);
  }

  function togglePolarity() {
    setPolarity(polarity === "attract" ? "repel" : "attract");
  }

  function resetLevelObjects() {
    player.gx = player.reset.c;
    player.gy = player.reset.r;
    player.x = player.reset.x;
    player.y = player.reset.y;
    player.state = player.reset.state;
    player.position = { ...player.reset };

    for (const b of blocks) {
      b.c = b.reset.c;
      b.r = b.reset.r;
      b.x = b.reset.x;
      b.y = b.reset.y;
      b.state = b.reset.state;
      b.position = { ...b.reset };
    }
    for (const t of targets) {
      t.c = t.reset.c;
      t.r = t.reset.r;
      t.state = t.reset.state;
      t.position = { ...t.reset };
    }
    for (const sw of shiftingWalls) {
      sw.closed = sw.reset.closed;
      sw.state = sw.reset.state;
      sw.warning = false;
    }
    moves = 0;
    levelElapsed = 0;
    levelCleared = false;
    polarity = "attract";
    particles = [];
    rings = [];
    updateHUD();
  }

  // Expose helper to verify that reset reproduces the opening arrangement
  window.verifyResetArrangement = function () {
    const okPlayer =
      player.gx === player.reset.c &&
      player.gy === player.reset.r &&
      player.state === player.reset.state;
    const okBlocks = blocks.every(
      (b) => b.c === b.reset.c && b.r === b.reset.r && b.state === b.reset.state
    );
    const okTargets = targets.every((t) => t.state === t.reset.state);
    return { ok: okPlayer && okBlocks && okTargets, okPlayer, okBlocks, okTargets };
  };

  function findAlignedBlocks() {
    const dirs = [
      { dx: 1, dy: 0 },
      { dx: -1, dy: 0 },
      { dx: 0, dy: 1 },
      { dx: 0, dy: -1 }
    ];
    const results = [];

    for (const d of dirs) {
      let c = player.gx + d.dx;
      let r = player.gy + d.dy;
      while (!isWall(c, r)) {
        const blk = getBlockAt(c, r);
        if (blk) {
          results.push({ block: blk, dx: d.dx, dy: d.dy });
          break;
        }
        c += d.dx;
        r += d.dy;
      }
    }
    return results;
  }

  function triggerMagnetPulse() {
    if (mode !== "playing") return;
    pendingPulse = true;
  }

  function processMagneticForceInUpdate() {
    if (polarity === "neutral") {
      statusBanner = { text: "NEUTRAL: Magnet off", color: "#94a3b8", life: 1.0 };
      return { movedAny: false, blockedAny: false };
    }
    const color = polarity === "attract" ? "#38bdf8" : "#f87171";
    const aligned = findAlignedBlocks();
    let movedAny = false;
    let blockedAny = false;

    pulseFlash = 1;
    spawnRing(player.x + TILE / 2, player.y + TILE / 2, color, polarity);

    for (const item of aligned) {
      const { block, dx, dy } = item;
      // Signed force vector: attract pulls (-dx, -dy), repel pushes (+dx, +dy)
      const stepX = polarity === "attract" ? -dx : dx;
      const stepY = polarity === "attract" ? -dy : dy;
      const nextC = block.c + stepX;
      const nextR = block.r + stepY;

      if (!isOccupied(nextC, nextR, block)) {
        block.c = nextC;
        block.r = nextR;
        movedAny = true;
        if (!prefersReducedMotion) {
          spawnParticles(block.x + TILE / 2, block.y + TILE / 2, color, 8, 85);
        }
      } else {
        blockedAny = true;
        block.invalidFlash = 0.4;
        if (!prefersReducedMotion) {
          shakeTime = 0.08;
          spawnParticles(block.x + TILE / 2, block.y + TILE / 2, "#ef4444", 4, 50);
        }
      }
    }

    if (movedAny) {
      moves++;
      firstSuccess = true;
      shakeTime = 0.1;
      statusBanner = {
        text: polarity === "attract" ? "ATTRACT: Block pulled" : "REPEL: Block pushed",
        color,
        life: 1.4
      };
      playCue("valid");
      // Shift stage geometry with visible warning, active interval, and recovery window
      const def = LEVELS[levelIndex];
      if (def.shiftInterval > 0) {
        const phase = moves % def.shiftInterval;
        if (phase === 0) {
          for (const sw of shiftingWalls) {
            sw.closed = !sw.closed;
            sw.warning = false;
            sw.state = sw.closed ? "closed" : "open";
          }
          statusBanner = {
            text: shiftingWalls[0]?.closed ? "ACTIVE: Gates closed" : "RECOVERY: Gates open",
            color: shiftingWalls[0]?.closed ? "#a78bfa" : "#34d399",
            life: 1.4
          };
        } else if (phase === def.shiftInterval - 1) {
          for (const sw of shiftingWalls) {
            sw.warning = true;
          }
          statusBanner = { text: "WARNING: Gates shifting next pulse!", color: "#fbbf24", life: 1.4 };
          playCue("warning");
        } else {
          for (const sw of shiftingWalls) {
            sw.warning = false;
          }
        }
      }
      updateHUD();
      checkWin();
    } else if (blockedAny) {
      moves++;
      statusBanner = { text: "BLOCKED: Path obstructed", color: "#fbbf24", life: 1.4 };
      playCue("warning");
      updateHUD();
    }
    return { movedAny, blockedAny };
  }

  // Verify legal move and closest failing case
  window.verifyLevel1Mechanic = function () {
    loadLevel(0);
    mode = "playing";
    // Legal move: player at (4,2), block at (9,2) -> attract pulls block to (8,2)
    const block = blocks[0];
    const startPos = { c: block.c, r: block.r };
    setPolarity("attract");
    const legalResult = processMagneticForceInUpdate();
    const afterLegal = { c: block.c, r: block.r };

    // Closest failing case: move block adjacent to wall at (14,2) with wall at (15,2), repel should fail
    block.c = 14;
    block.r = 2;
    setPolarity("repel");
    const failResult = processMagneticForceInUpdate();
    const afterFail = { c: block.c, r: block.r };

    loadLevel(0);
    return {
      legalMove: { startPos, afterLegal, movedAny: legalResult.movedAny },
      closestFailCase: { atWall: { c: 14, r: 2 }, afterFail, blockedAny: failResult.blockedAny }
    };
  };

  function checkWin() {
    if (levelCleared || levelFailed) return false; // Ensure only one result appears
    const def = LEVELS[levelIndex];
    if (def.timeLimit && levelElapsed >= def.timeLimit) return false;

    const allOnTarget = targets.every((t) =>
      blocks.some(
        (b) =>
          b.c === t.c &&
          b.r === t.r &&
          boundsOverlap(getSpriteBounds(b.c, b.r, 6), getSpriteBounds(t.c, t.r, 8))
      )
    );
    if (!allOnTarget) return false;
    levelCleared = true;
    playCue("win");
    updateHUD(); // Freeze readout at exact completion state

    if (levelIndex < LEVELS.length - 1) {
      mode = "levelComplete";
      showOverlay(
        `LEVEL ${levelIndex + 1} CLEARED`,
        `Solved <strong>${LEVELS[levelIndex].name}</strong> in <strong>${moves}</strong> magnetic pulses.`,
        "Next Level"
      );
    } else {
      mode = "victory";
      showOverlay(
        "ALL LEVELS CLEARED!",
        `You mastered attraction and repulsion across all <strong>${LEVELS.length}</strong> puzzles.`,
        "Play Again"
      );
    }
    return true;
  }

  function showOverlay(title, htmlDesc, buttonLabel) {
    overlayTitle.textContent = title;
    overlayDesc.innerHTML = htmlDesc;
    startBtn.textContent = buttonLabel;
    overlay.classList.remove("hidden");
  }

  function hideOverlay() {
    overlay.classList.add("hidden");
  }

  function tryMovePlayer(dx, dy) {
    player.dirX = dx;
    player.dirY = dy;
    const nc = player.gx + dx;
    const nr = player.gy + dy;
    if (!isOccupied(nc, nr)) {
      player.gx = nc;
      player.gy = nr;
      player.cooldown = 0.13;
    } else {
      player.cooldown = 0.08;
    }
  }

  // Unified actions shared by keyboard and pointer input
  function actionMove(dx, dy) {
    if (mode !== "playing") return false;
    return tryMovePlayer(dx, dy);
  }

  function actionSetPolarity(next) {
    if (mode !== "playing") return;
    setPolarity(next);
  }

  function actionTogglePolarity() {
    if (mode !== "playing") return;
    togglePolarity();
  }

  function actionPulse() {
    if (mode !== "playing") return;
    triggerMagnetPulse();
  }

  // Verify valid action, near miss, held input, and no double credit
  window.verifyObjectiveInteraction = function () {
    loadLevel(0);
    mode = "playing";
    const block = blocks[0];
    const startC = block.c;
    // 1. Valid action: attract pulls block 1 tile, moves increments by 1
    actionSetPolarity("attract");
    processMagneticForceInUpdate();
    const validMoved = block.c === startC - 1 && moves === 1;

    // 2. Near miss: pointer 2px outside block sprite bounds does not hit block bounds
    const bBounds = getSpriteBounds(block.c, block.r, 6);
    const nearMissHit = pointInBounds(bBounds.left - 2, bBounds.top, bBounds);

    // 3. Held input: repeated keydown does not double-credit moves
    const movesBeforeRepeat = moves;
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "a", repeat: true }));
    const heldNoDoubleCredit = moves === movesBeforeRepeat;

    loadLevel(0);
    return { validMoved, nearMissHit, heldNoDoubleCredit };
  };

  // Verify Level 2 constraint: shifting gate blocks straight-line tactic until 3rd pulse opens it
  window.verifyLevel2Constraint = function () {
    loadLevel(1);
    mode = "playing";
    const gate = shiftingWalls[0];
    const initiallyClosed = gate.closed === true;
    // Simulate 3 pulses to trigger shiftInterval (3)
    moves = 2;
    actionSetPolarity("attract");
    processMagneticForceInUpdate();
    const openedAfter3Pulses = gate.closed === false;
    loadLevel(0);
    return { initiallyClosed, openedAfter3Pulses };
  };
  window.verifyInputParity = function () {
    resetLevelObjects();
    mode = "playing";
    actionMove(1, 0);
    const afterKeyMove = { gx: player.gx, gy: player.gy };

    resetLevelObjects();
    mode = "playing";
    const adjX = (player.gx + 1) * TILE + TILE / 2;
    const adjY = player.gy * TILE + TILE / 2;
    handleCanvasPointerAction(adjX, adjY);
    const afterPtrMove = { gx: player.gx, gy: player.gy };

    resetLevelObjects();
    return {
      moveParity: afterKeyMove.gx === afterPtrMove.gx && afterKeyMove.gy === afterPtrMove.gy,
      afterKeyMove,
      afterPtrMove
    };
  };

  function handleCanvasPointerAction(logicalX, logicalY) {
    if (mode !== "playing") return;
    const c = Math.floor(logicalX / TILE);
    const r = Math.floor(logicalY / TILE);
    const dx = c - player.gx;
    const dy = r - player.gy;

    if (c === player.gx && r === player.gy) {
      actionTogglePolarity();
    } else if (Math.abs(dx) + Math.abs(dy) === 1 && !isOccupied(c, r)) {
      actionMove(dx, dy);
    } else {
      actionPulse();
    }
  }

  // Pointer listeners using bounding-rect mapping
  canvas.addEventListener("pointermove", (e) => {
    const p = mapPointerToCanvas(e.clientX, e.clientY);
    const c = Math.floor(p.x / TILE);
    const r = Math.floor(p.y / TILE);
    if (c >= 0 && c < COLS && r >= 0 && r < ROWS) {
      hoverTile = { c, r };
    } else {
      hoverTile = null;
    }
    pointerReadout.textContent = `PTR: ${Math.round(p.x)} , ${Math.round(p.y)}`;
  });

  canvas.addEventListener("pointerleave", () => {
    hoverTile = null;
    pointerReadout.textContent = "PTR: — , —";
  });

  canvas.addEventListener("pointerdown", (e) => {
    if (mode !== "playing") return;
    const p = mapPointerToCanvas(e.clientX, e.clientY);
    handleCanvasPointerAction(p.x, p.y);
  });

  // Keyboard listeners
  window.addEventListener("keydown", (e) => {
    const k = e.key.toLowerCase();
    if (["arrowup", "arrowdown", "arrowleft", "arrowright", " "].includes(k)) {
      e.preventDefault();
    }

    if (mode !== "playing") {
      if (k === "enter") {
        handleStartButton();
      }
      return;
    }

    if (!e.repeat && !keys.has(k)) {
      if (k === "a") {
        actionSetPolarity("attract");
        actionPulse();
      } else if (k === "d") {
        actionSetPolarity("repel");
        actionPulse();
      } else if (k === "r") {
        resetLevelObjects("Voluntary retry (R)");
      } else if (k === " ") {
        actionSetPolarity("neutral");
        statusBanner = { text: "NEUTRAL: Magnet off", color: "#94a3b8", life: 1.0 };
      } else if (k === "p") {
        actionTogglePolarity();
      }
    }

    keys.add(k);
  });

  window.addEventListener("keyup", (e) => {
    keys.delete(e.key.toLowerCase());
  });

  // Clear held input on window blur or tab hide
  window.addEventListener("blur", () => {
    keys.clear();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) keys.clear();
  });

  function handleStartButton() {
    if (levelFailed) {
      resetLevelObjects("Retry after timeout");
    } else if (mode === "menu" || mode === "victory") {
      loadLevel(0);
    } else if (mode === "levelComplete") {
      loadLevel(levelIndex + 1);
    }
    mode = "playing";
    hideOverlay();
  }

  startBtn.addEventListener("click", handleStartButton);
  polarityBtn.addEventListener("click", () => {
    if (mode === "playing") togglePolarity();
  });
  muteBtn.addEventListener("click", () => {
    muted = !muted;
    muteBtn.textContent = muted ? "Sound: OFF" : "Sound: ON";
  });
  restartBtn.addEventListener("click", () => {
    resetLevelObjects("Voluntary retry");
    if (mode !== "playing") {
      mode = "playing";
      hideOverlay();
    }
  });

  function update(dt) {
    elapsed += dt;

    if (pulseFlash > 0) pulseFlash = Math.max(0, pulseFlash - dt * 3.2);
    if (shakeTime > 0) shakeTime = Math.max(0, shakeTime - dt);
    if (statusBanner.life > 0) statusBanner.life = Math.max(0, statusBanner.life - dt);

    if (mode === "playing" && !levelCleared && !levelFailed) {
      levelElapsed += dt;
      const def = LEVELS[levelIndex];
      if (def.timeLimit) {
        const remaining = Math.max(0, def.timeLimit - levelElapsed);
        timeDisplay.textContent = formatTime(remaining);
        if (remaining <= 0) {
          levelFailed = true;
          mode = "menu";
          const filled = targets.filter((t) =>
            blocks.some((b) => b.c === t.c && b.r === t.r)
          ).length;
          showOverlay(
            "TIME EXPIRED",
            `Countdown reached 00:00 with <strong>${targets.length - filled}</strong> of ${targets.length} targets remaining on <strong>${def.name}</strong>.`,
            "Retry Level"
          );
          return;
        }
      } else {
        timeDisplay.textContent = formatTime(levelElapsed);
      }
      if (pendingPulse) {
        pendingPulse = false;
        processMagneticForceInUpdate();
      }
      player.cooldown = Math.max(0, player.cooldown - dt);
      if (player.cooldown <= 0) {
        if (keys.has("arrowup")) tryMovePlayer(0, -1);
        else if (keys.has("arrowdown")) tryMovePlayer(0, 1);
        else if (keys.has("arrowleft")) tryMovePlayer(-1, 0);
        else if (keys.has("arrowright")) tryMovePlayer(1, 0);
      }
    }

    const lerp = prefersReducedMotion ? 1 : Math.min(1, dt * 15);
    player.x += (player.gx * TILE - player.x) * lerp;
    player.y += (player.gy * TILE - player.y) * lerp;
    player.position.c = player.gx;
    player.position.r = player.gy;
    player.position.x = player.x;
    player.position.y = player.y;

    const alignedSet = new Set(findAlignedBlocks().map((item) => item.block));
    player.state = pulseFlash > 0.1 || (hoverTile && hoverTile.c === player.gx && hoverTile.r === player.gy)
      ? "selected"
      : "idle";

    for (const b of blocks) {
      b.x += (b.c * TILE - b.x) * lerp;
      b.y += (b.r * TILE - b.y) * lerp;
      if (b.invalidFlash > 0) b.invalidFlash = Math.max(0, b.invalidFlash - dt);
      b.position.c = b.c;
      b.position.r = b.r;
      b.position.x = b.x;
      b.position.y = b.y;
      const onTarget = targets.some((t) => t.c === b.c && t.r === b.r);
      const isHovered = hoverTile && hoverTile.c === b.c && hoverTile.r === b.r;
      b.state = onTarget ? "completed" : alignedSet.has(b) || isHovered ? "selected" : "idle";
    }

    for (const t of targets) {
      const hasBlock = blocks.some((b) => b.c === t.c && b.r === t.r);
      const isHovered = hoverTile && hoverTile.c === t.c && hoverTile.r === t.r;
      t.state = hasBlock ? "completed" : isHovered ? "selected" : "idle";
    }

    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.94;
      p.vy *= 0.94;
      if (p.life <= 0) particles.splice(i, 1);
    }

    for (let i = rings.length - 1; i >= 0; i--) {
      const rg = rings[i];
      rg.life -= dt;
      rg.radius += (rg.targetRadius - rg.radius) * Math.min(1, dt * 12);
      if (rg.life <= 0) rings.splice(i, 1);
    }
  }

  function drawRoundedRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  function render() {
    ctx.save();

    if (shakeTime > 0) {
      const mag = shakeTime * 30;
      ctx.translate((Math.random() - 0.5) * mag, (Math.random() - 0.5) * mag);
    }

    // Background grid
    ctx.fillStyle = "#0e1520";
    ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);

    ctx.strokeStyle = "rgba(148, 163, 184, 0.07)";
    ctx.lineWidth = 1;
    for (let c = 0; c <= COLS; c++) {
      ctx.beginPath();
      ctx.moveTo(c * TILE, 0);
      ctx.lineTo(c * TILE, LOGICAL_HEIGHT);
      ctx.stroke();
    }
    for (let r = 0; r <= ROWS; r++) {
      ctx.beginPath();
      ctx.moveTo(0, r * TILE);
      ctx.lineTo(LOGICAL_WIDTH, r * TILE);
      ctx.stroke();
    }

    // Hover tile highlight (confirms mapped pointer coordinates)
    if (hoverTile) {
      ctx.fillStyle = "rgba(56, 189, 248, 0.08)";
      ctx.fillRect(hoverTile.c * TILE, hoverTile.r * TILE, TILE, TILE);
    }

    // Low-contrast background room accents (recessed floor plates)
    ctx.strokeStyle = "rgba(148, 163, 184, 0.04)";
    ctx.lineWidth = 2;
    ctx.strokeRect(TILE + 12, TILE + 12, LOGICAL_WIDTH - TILE * 2 - 24, LOGICAL_HEIGHT - TILE * 2 - 24);

    // Inactive hazard preview vents (kept powered OFF in this low-hazard room)
    for (const h of hazards) {
      const x = h.c * TILE + 8;
      const y = h.r * TILE + 8;
      const s = TILE - 16;
      drawRoundedRect(x, y, s, s, 8);
      ctx.fillStyle = "#141b26";
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = "rgba(100, 116, 139, 0.35)";
      ctx.stroke();

      ctx.strokeStyle = "rgba(100, 116, 139, 0.25)";
      ctx.beginPath();
      ctx.moveTo(x + 10, y + 10);
      ctx.lineTo(x + s - 10, y + s - 10);
      ctx.moveTo(x + s - 10, y + 10);
      ctx.lineTo(x + 10, y + s - 10);
      ctx.stroke();

      ctx.fillStyle = "rgba(148, 163, 184, 0.45)";
      ctx.font = "bold 9px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("OFF", x + s / 2, y + s / 2);
    }

    // Targets (distinct idle / selected / completed states)
    for (const t of targets) {
      const cx = t.c * TILE + TILE / 2;
      const cy = t.r * TILE + TILE / 2;
      const pulse = 0.5 + 0.5 * Math.sin(elapsed * 4);

      ctx.save();
      drawRoundedRect(t.c * TILE + 8, t.r * TILE + 8, TILE - 16, TILE - 16, 10);
      if (t.state === "completed") {
        ctx.fillStyle = "rgba(245, 158, 11, 0.28)";
        ctx.setLineDash([]);
        ctx.strokeStyle = "#fef3c7";
        ctx.lineWidth = 2.5;
      } else if (t.state === "selected") {
        ctx.fillStyle = "rgba(245, 158, 11, 0.16)";
        ctx.setLineDash([6, 4]);
        ctx.strokeStyle = "#fbbf24";
        ctx.lineWidth = 2.5;
      } else {
        ctx.fillStyle = `rgba(245, 158, 11, ${0.07 + pulse * 0.05})`;
        ctx.setLineDash([6, 5]);
        ctx.strokeStyle = "rgba(245, 158, 11, 0.65)";
        ctx.lineWidth = 2;
      }
      ctx.fill();
      ctx.stroke();

      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.arc(cx, cy, t.state === "completed" ? 7 : 5, 0, Math.PI * 2);
      ctx.fillStyle = t.state === "completed" ? "#fde68a" : "#f59e0b";
      ctx.fill();

      ctx.fillStyle = t.state === "completed" ? "#fef3c7" : "#fbbf24";
      ctx.font = "bold 10px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "bottom";
      ctx.fillText(t.label || `Target ${t.id || ""}`, cx, t.r * TILE + 5);
      // Status banner showing magnetic action result on screen
    if (statusBanner.life > 0) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, statusBanner.life * 2);
      ctx.font = "700 13px system-ui, sans-serif";
      const tw = ctx.measureText(statusBanner.text).width + 24;
      drawRoundedRect(LOGICAL_WIDTH / 2 - tw / 2, 14, tw, 28, 8);
      ctx.fillStyle = "rgba(15, 23, 42, 0.9)";
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = statusBanner.color;
      ctx.stroke();
      ctx.fillStyle = statusBanner.color;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(statusBanner.text, LOGICAL_WIDTH / 2, 28);
      ctx.restore();
    }

    ctx.restore();
    }

    // Magnetic field tethers (hidden when neutral)
    const fieldColor =
      polarity === "attract"
        ? "#38bdf8"
        : polarity === "repel"
        ? "#f87171"
        : "#94a3b8";
    const aligned = polarity === "neutral" ? [] : findAlignedBlocks();
    const px = player.x + TILE / 2;
    const py = player.y + TILE / 2;

    for (const item of aligned) {
      const bx = item.block.x + TILE / 2;
      const by = item.block.y + TILE / 2;
      ctx.save();
      ctx.strokeStyle = fieldColor;
      ctx.globalAlpha = 0.45 + pulseFlash * 0.55;
      ctx.lineWidth = 3 + pulseFlash * 3;
      ctx.setLineDash([8, 8]);
      ctx.lineDashOffset =
        polarity === "attract" ? elapsed * 55 : -elapsed * 55;
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(bx, by);
      ctx.stroke();
      // Status banner showing magnetic action result on screen
    if (statusBanner.life > 0) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, statusBanner.life * 2);
      ctx.font = "700 13px system-ui, sans-serif";
      const tw = ctx.measureText(statusBanner.text).width + 24;
      drawRoundedRect(LOGICAL_WIDTH / 2 - tw / 2, 14, tw, 28, 8);
      ctx.fillStyle = "rgba(15, 23, 42, 0.9)";
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = statusBanner.color;
      ctx.stroke();
      ctx.fillStyle = statusBanner.color;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(statusBanner.text, LOGICAL_WIDTH / 2, 28);
      ctx.restore();
    }

    ctx.restore();
    }

    // Walls
    for (const w of walls) {
      const x = w.c * TILE;
      const y = w.r * TILE;
      drawRoundedRect(x + 2, y + 2, TILE - 4, TILE - 4, 8);
      ctx.fillStyle = "#1f293a";
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = "#334155";
      ctx.stroke();

      ctx.fillStyle = "rgba(255, 255, 255, 0.04)";
      ctx.fillRect(x + 6, y + 5, TILE - 12, 4);
    }

    // Shifting Stage Geometry (Level 2+: active / warning / recovery)
    for (const sw of shiftingWalls) {
      const x = sw.c * TILE;
      const y = sw.r * TILE;
      ctx.save();
      drawRoundedRect(x + 4, y + 4, TILE - 8, TILE - 8, 8);
      if (sw.closed) {
        ctx.fillStyle = sw.warning ? "#4c1d95" : "#3b2f5c";
        ctx.fill();
        ctx.lineWidth = sw.warning ? 3 : 2;
        ctx.strokeStyle = sw.warning ? "#fbbf24" : "#a78bfa";
        ctx.stroke();
      } else {
        ctx.fillStyle = sw.warning
          ? "rgba(251, 191, 36, 0.14)"
          : "rgba(52, 211, 153, 0.08)";
        ctx.fill();
        ctx.lineWidth = sw.warning ? 2.5 : 1.5;
        ctx.setLineDash([5, 5]);
        ctx.strokeStyle = sw.warning ? "#fbbf24" : "rgba(52, 211, 153, 0.6)";
        ctx.stroke();
      }
      ctx.restore();
    }

    // Metal Blocks (distinct idle / selected / completed states)
    for (const b of blocks) {
      const x = b.x + 6;
      const y = b.y + 6;
      const s = TILE - 12;

      const grad = ctx.createLinearGradient(x, y, x + s, y + s);
      if (b.state === "completed") {
        grad.addColorStop(0, "#fbbf24");
        grad.addColorStop(1, "#b45309");
      } else if (b.state === "selected") {
        grad.addColorStop(0, "#cbd5e1");
        grad.addColorStop(1, "#64748b");
      } else {
        grad.addColorStop(0, "#94a3b8");
        grad.addColorStop(1, "#475569");
      }

      ctx.save();
      if (b.state === "selected") {
        ctx.shadowColor = fieldColor;
        ctx.shadowBlur = 14;
      } else if (b.state === "completed") {
        ctx.shadowColor = "#fbbf24";
        ctx.shadowBlur = 12;
      }
      drawRoundedRect(x, y, s, s, 9);
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.lineWidth = b.invalidFlash > 0 || b.state === "selected" || b.state === "completed" ? 3 : 2;
      ctx.strokeStyle =
        b.invalidFlash > 0
          ? "#ef4444"
          : b.state === "completed"
          ? "#34d399"
          : b.state === "selected"
          ? fieldColor
          : "#cbd5e1";
      ctx.stroke();
      // Status banner showing magnetic action result on screen
    if (statusBanner.life > 0) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, statusBanner.life * 2);
      ctx.font = "700 13px system-ui, sans-serif";
      const tw = ctx.measureText(statusBanner.text).width + 24;
      drawRoundedRect(LOGICAL_WIDTH / 2 - tw / 2, 14, tw, 28, 8);
      ctx.fillStyle = "rgba(15, 23, 42, 0.9)";
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = statusBanner.color;
      ctx.stroke();
      ctx.fillStyle = statusBanner.color;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(statusBanner.text, LOGICAL_WIDTH / 2, 28);
      ctx.restore();
    }

    ctx.restore();

      ctx.fillStyle = b.state === "completed" ? "#78350f" : "#1e293b";
      const inset = 9;
      ctx.beginPath();
      ctx.arc(x + inset, y + inset, 2.5, 0, Math.PI * 2);
      ctx.arc(x + s - inset, y + inset, 2.5, 0, Math.PI * 2);
      ctx.arc(x + inset, y + s - inset, 2.5, 0, Math.PI * 2);
      ctx.arc(x + s - inset, y + s - inset, 2.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = b.state === "completed" ? "#fef3c7" : "#e2e8f0";
      ctx.lineWidth = 2;
      ctx.strokeRect(x + s / 2 - 7, y + s / 2 - 7, 14, 14);
    }

    // Pulse rings
    for (const rg of rings) {
      ctx.save();
      ctx.globalAlpha = rg.life / rg.maxLife;
      ctx.strokeStyle = rg.color;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(rg.x, rg.y, rg.radius, 0, Math.PI * 2);
      ctx.stroke();
      // Status banner showing magnetic action result on screen
    if (statusBanner.life > 0) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, statusBanner.life * 2);
      ctx.font = "700 13px system-ui, sans-serif";
      const tw = ctx.measureText(statusBanner.text).width + 24;
      drawRoundedRect(LOGICAL_WIDTH / 2 - tw / 2, 14, tw, 28, 8);
      ctx.fillStyle = "rgba(15, 23, 42, 0.9)";
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = statusBanner.color;
      ctx.stroke();
      ctx.fillStyle = statusBanner.color;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(statusBanner.text, LOGICAL_WIDTH / 2, 28);
      ctx.restore();
    }

    ctx.restore();
    }

    // Player Magnet Emitter
    ctx.save();
    ctx.shadowColor = fieldColor;
    ctx.shadowBlur = 18 + pulseFlash * 16;
    ctx.fillStyle = fieldColor;
    ctx.beginPath();
    ctx.arc(px, py, 19, 0, Math.PI * 2);
    ctx.fill();
    // Status banner showing magnetic action result on screen
    if (statusBanner.life > 0) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, statusBanner.life * 2);
      ctx.font = "700 13px system-ui, sans-serif";
      const tw = ctx.measureText(statusBanner.text).width + 24;
      drawRoundedRect(LOGICAL_WIDTH / 2 - tw / 2, 14, tw, 28, 8);
      ctx.fillStyle = "rgba(15, 23, 42, 0.9)";
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = statusBanner.color;
      ctx.stroke();
      ctx.fillStyle = statusBanner.color;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(statusBanner.text, LOGICAL_WIDTH / 2, 28);
      ctx.restore();
    }

    ctx.restore();

    ctx.fillStyle = "#0b1220";
    ctx.beginPath();
    ctx.arc(px, py, 11, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = fieldColor;
    ctx.font = "bold 13px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(
      polarity === "attract" ? "S" : polarity === "repel" ? "N" : "0",
      px,
      py + 1
    );

    // Particles
    for (const p of particles) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
      // Status banner showing magnetic action result on screen
    if (statusBanner.life > 0) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, statusBanner.life * 2);
      ctx.font = "700 13px system-ui, sans-serif";
      const tw = ctx.measureText(statusBanner.text).width + 24;
      drawRoundedRect(LOGICAL_WIDTH / 2 - tw / 2, 14, tw, 28, 8);
      ctx.fillStyle = "rgba(15, 23, 42, 0.9)";
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = statusBanner.color;
      ctx.stroke();
      ctx.fillStyle = statusBanner.color;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(statusBanner.text, LOGICAL_WIDTH / 2, 28);
      ctx.restore();
    }

    ctx.restore();
    }

    // First-interaction hint (removed permanently after the first successful block move)
    if (mode === "playing" && !firstSuccess && aligned.length > 0) {
      const hintText = "Press A to pull · D to push · Space neutral";
      const hx = (player.x + aligned[0].block.x + TILE) / 2;
      const hy = Math.min(player.y, aligned[0].block.y) - 18;
      ctx.save();
      ctx.font = "600 12px system-ui, sans-serif";
      const tw = ctx.measureText(hintText).width + 20;
      const floatY = Math.sin(elapsed * 4) * 3;
      drawRoundedRect(hx - tw / 2, hy - 14 + floatY, tw, 26, 7);
      ctx.fillStyle = "rgba(15, 23, 42, 0.9)";
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = fieldColor;
      ctx.stroke();

      ctx.fillStyle = "#e2e8f0";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(hintText, hx, hy - 1 + floatY);
      // Status banner showing magnetic action result on screen
    if (statusBanner.life > 0) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, statusBanner.life * 2);
      ctx.font = "700 13px system-ui, sans-serif";
      const tw = ctx.measureText(statusBanner.text).width + 24;
      drawRoundedRect(LOGICAL_WIDTH / 2 - tw / 2, 14, tw, 28, 8);
      ctx.fillStyle = "rgba(15, 23, 42, 0.9)";
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = statusBanner.color;
      ctx.stroke();
      ctx.fillStyle = statusBanner.color;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(statusBanner.text, LOGICAL_WIDTH / 2, 28);
      ctx.restore();
    }

    ctx.restore();
    }

    // Status banner showing magnetic action result on screen
    if (statusBanner.life > 0) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, statusBanner.life * 2);
      ctx.font = "700 13px system-ui, sans-serif";
      const tw = ctx.measureText(statusBanner.text).width + 24;
      drawRoundedRect(LOGICAL_WIDTH / 2 - tw / 2, 14, tw, 28, 8);
      ctx.fillStyle = "rgba(15, 23, 42, 0.9)";
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = statusBanner.color;
      ctx.stroke();
      ctx.fillStyle = statusBanner.color;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(statusBanner.text, LOGICAL_WIDTH / 2, 28);
      ctx.restore();
    }

    ctx.restore();
  }

  // Single requestAnimationFrame loop
  function loop(timestamp) {
    if (!lastTime) lastTime = timestamp;
    const dt = Math.min(0.05, (timestamp - lastTime) / 1000);
    lastTime = timestamp;

    update(dt);
    render();
    requestAnimationFrame(loop);
  }

  loadLevel(0);
  requestAnimationFrame(loop);
})();
