// game.js — GOLOLI endless tilt marble
(function() {
  "use strict";

  // ---------- CANVAS & PIXEL SETUP ----------
  const canvas = document.getElementById('gameCanvas');
  const ctx = canvas.getContext('2d');
  // use a virtual low-res pixel buffer? We'll draw crisp with scaled coords.
  // For true pixel art we keep coordinates integer-ish, draw with no smoothing.
  ctx.imageSmoothingEnabled = false;

  let viewWidth = 0, viewHeight = 0;
  // logical game world dimensions (we keep camera in "world" units)
  // we design for a landscape view; base world scale: 480x320 (classic)
  const WORLD_W = 480;
  const WORLD_H = 320;
  // we'll scale the canvas to fit while preserving pixel ratio? Actually simpler:
  // Use canvas full res, but draw with coordinates scaled from world to screen.
  // We'll use a camera that follows marble along x.

  // ---------- GAME STATE ----------
  const State = {
    MENU: 'menu',
    PLAYING: 'playing',
    GAMEOVER: 'gameover',
    ORIENTATION: 'orientation',
    PERMISSION: 'permission'
  };
  let currentState = State.MENU;

  // marble (player)
  const marble = {
    x: 80,          // world x
    y: 160,         // world y
    vx: 0,
    vy: 0,
    radius: 6,      // pixel radius
    baseSpeedCap: 230 // px/s
  };

  // camera
  let cameraX = 0;

  // obstacles (pillars)
  let pillars = [];          // array of { x, gapY, gapHeight, passed, moving?, moveDir?, moveSpeed?, moveOffset? }
  const PILLAR_WIDTH = 16;
  const PILLAR_SPACING = 100; // world px between pillar pairs
  const GAP_HEIGHT = 80;      // vertical gap size
  let lastPillarX = 0;        // to spawn continuously

  // scoring & progress
  let score = 0;
  let bestScore = parseInt(localStorage.getItem('gololi_best') || '0', 10);
  let newBestAchieved = false;
  let gameOverFlag = false;

  // tutorial
  let tutorialShown = localStorage.getItem('gololi_tutorial_shown') === 'true';
  let tutorialVisible = false;
  let tutorialFadeTimer = null;

  // sensor data
  let tiltX = 0;       // -1 .. 1  (left/right)
  let tiltY = 0;       // -1 .. 1  (up/down)
  let sensorPermissionGranted = false;
  let sensorAvailable = false;

  // orientation
  let isLandscape = false;

  // audio
  let audioCtx = null;
  let muted = false;

  // flags
  let gameStarted = false;        // true after PLAY pressed and sensors ready
  let firstMovementDone = false;

  // UI elements
  const menuOverlay = document.getElementById('menuOverlay');
  const gameOverOverlay = document.getElementById('gameOverOverlay');
  const orientationOverlay = document.getElementById('orientationOverlay');
  const permissionOverlay = document.getElementById('permissionOverlay');
  const tutorialHint = document.getElementById('tutorialHint');
  const muteToggle = document.getElementById('muteToggle');
  const playBtn = document.getElementById('playBtn');
  const retryBtn = document.getElementById('retryBtn');
  const requestSensorBtn = document.getElementById('requestSensorBtn');
  const finalScoreEl = document.getElementById('finalScore');
  const bestScoreEl = document.getElementById('bestScore');
  const newBestBadge = document.getElementById('newBestBadge');

  // ---------- RESIZE / VIEWPORT ----------
  function resizeCanvas() {
    viewWidth = window.innerWidth;
    viewHeight = window.innerHeight;
    canvas.width = viewWidth;
    canvas.height = viewHeight;
    // check orientation (landscape = width > height)
    isLandscape = viewWidth > viewHeight;
    // if not landscape and game is in PLAYING or menu? we show orientation overlay
    updateOrientationOverlay();
  }
  window.addEventListener('resize', resizeCanvas);

  function updateOrientationOverlay() {
    if (!isLandscape && (currentState === State.PLAYING || currentState === State.GAMEOVER || currentState === State.MENU)) {
      orientationOverlay.classList.remove('hidden');
    } else {
      orientationOverlay.classList.add('hidden');
    }
  }

  // ---------- AUDIO (8-bit web audio) ----------
  function initAudio() {
    if (audioCtx) return;
    try {
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    } catch (e) {
      console.warn('Web Audio not supported');
    }
  }

  function playCoinSound() {
    if (!audioCtx || muted) return;
    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(880, now);
    osc.frequency.setValueAtTime(1320, now + 0.08);
    gain.gain.setValueAtTime(0.15, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
    osc.connect(gain).connect(audioCtx.destination);
    osc.start(now);
    osc.stop(now + 0.25);
  }

  function playHitSound() {
    if (!audioCtx || muted) return;
    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(220, now);
    osc.frequency.exponentialRampToValueAtTime(80, now + 0.2);
    gain.gain.setValueAtTime(0.2, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
    osc.connect(gain).connect(audioCtx.destination);
    osc.start(now);
    osc.stop(now + 0.35);
  }

  // ---------- DEVICE ORIENTATION / MOTION ----------
  function requestSensorPermission() {
    if (typeof DeviceOrientationEvent !== 'undefined' &&
        typeof DeviceOrientationEvent.requestPermission === 'function') {
      // iOS 13+ requires user gesture
      DeviceOrientationEvent.requestPermission()
        .then(response => {
          if (response === 'granted') {
            sensorPermissionGranted = true;
            sensorAvailable = true;
            window.addEventListener('deviceorientation', handleOrientation);
            hidePermissionOverlay();
            startAfterSensors();
          } else {
            showPermissionOverlay();
          }
        })
        .catch(() => {
          showPermissionOverlay();
        });
    } else {
      // Non-iOS or older
      if (window.DeviceOrientationEvent) {
        sensorPermissionGranted = true;
        sensorAvailable = true;
        window.addEventListener('deviceorientation', handleOrientation);
        hidePermissionOverlay();
        startAfterSensors();
      } else {
        // No sensor support
        showPermissionOverlay();
      }
    }
  }

  function handleOrientation(event) {
    if (!sensorPermissionGranted) return;
    // gamma: left/right (-90 to 90), beta: front/back (-180 to 180)
    let gamma = event.gamma || 0; // left-right
    let beta = event.beta || 0;   // front-back

    // Normalize to -1..1 with a dead zone and clamp
    const dead = 3;
    let gx = Math.max(-1, Math.min(1, (gamma - (gamma > 0 ? dead : -dead)) / 45));
    let gy = Math.max(-1, Math.min(1, (beta - (beta > 0 ? dead : -dead)) / 45));
    // clamp to [-1,1]
    tiltX = Math.max(-1, Math.min(1, gx));
    tiltY = Math.max(-1, Math.min(1, gy));
  }

  function showPermissionOverlay() {
    permissionOverlay.classList.remove('hidden');
    menuOverlay.classList.add('hidden');
    gameOverOverlay.classList.add('hidden');
    currentState = State.PERMISSION;
  }

  function hidePermissionOverlay() {
    permissionOverlay.classList.add('hidden');
  }

  function startAfterSensors() {
    // After sensors ready, check landscape first
    if (!isLandscape) {
      orientationOverlay.classList.remove('hidden');
      menuOverlay.classList.add('hidden');
      currentState = State.ORIENTATION;
      // we wait for orientation change
      return;
    }
    // landscape & sensors ready -> go to menu or auto start?
    if (currentState === State.PERMISSION) {
      // permission was requested from menu; show menu now
      menuOverlay.classList.remove('hidden');
      currentState = State.MENU;
    }
  }

  // Orientation listener: when landscape becomes true and we were in ORIENTATION state, go to menu
  function checkOrientationAndResume() {
    if (isLandscape) {
      if (currentState === State.ORIENTATION) {
        orientationOverlay.classList.add('hidden');
        // if sensors not yet granted, request
        if (!sensorPermissionGranted) {
          requestSensorPermission();
          // after permission request, menu will show via startAfterSensors
        } else {
          menuOverlay.classList.remove('hidden');
          currentState = State.MENU;
        }
      }
    } else {
      if (currentState === State.PLAYING || currentState === State.GAMEOVER) {
        // show orientation overlay but pause game? We'll just overlay
        orientationOverlay.classList.remove('hidden');
        // game continues but we might want to pause? Not required; we'll pause updating by state check.
      }
    }
  }
  // call this on orientation change/resize
  window.addEventListener('orientationchange', () => {
    setTimeout(() => {
      resizeCanvas();
      checkOrientationAndResume();
    }, 200);
  });
  window.addEventListener('resize', () => {
    resizeCanvas();
    checkOrientationAndResume();
  });

  // ---------- GAME INIT / RESET ----------
  function resetGame() {
    // reset marble
    marble.x = 80;
    marble.y = 160;
    marble.vx = 0;
    marble.vy = 0;
    cameraX = 0;
    score = 0;
    newBestAchieved = false;
    gameOverFlag = false;
    firstMovementDone = false;
    pillars = [];
    lastPillarX = 200; // start spawning a bit ahead
    // spawn initial pillars
    for (let i = 0; i < 3; i++) {
      spawnPillar(lastPillarX);
      lastPillarX += PILLAR_SPACING;
    }
    // tutorial visibility
    if (!tutorialShown) {
      tutorialVisible = true;
      tutorialHint.classList.remove('hidden');
      tutorialHint.classList.remove('fade-out');
    } else {
      tutorialVisible = false;
      tutorialHint.classList.add('hidden');
    }
  }

  function spawnPillar(x) {
    const gapY = 40 + Math.random() * (WORLD_H - GAP_HEIGHT - 80);
    pillars.push({
      x: x,
      gapY: gapY,
      gapHeight: GAP_HEIGHT,
      passed: false,
      moving: false,
      moveOffset: 0,
      moveDir: 1,
      moveSpeed: 0,
      moveRange: 0,
      baseGapY: gapY
    });
  }

  // ---------- GAME LOGIC ----------
  function updateGame(dt) {
    if (currentState !== State.PLAYING || gameOverFlag) return;

    // 1. Apply tilt acceleration
    const ACCEL = 900; // strong acceleration
    const FRICTION = 0.985; // very low friction (slippery)
    const SPEED_CAP = 280; // prevent tunneling

    // Only apply tilt after first movement? We allow immediate
    let ax = tiltX * ACCEL;
    let ay = tiltY * ACCEL;
    // deadzone already applied in handleOrientation
    marble.vx += ax * dt;
    marble.vy += ay * dt;
    // friction
    marble.vx *= Math.pow(FRICTION, dt * 60);
    marble.vy *= Math.pow(FRICTION, dt * 60);
    // safety speed cap
    const speed = Math.hypot(marble.vx, marble.vy);
    if (speed > SPEED_CAP) {
      marble.vx = (marble.vx / speed) * SPEED_CAP;
      marble.vy = (marble.vy / speed) * SPEED_CAP;
    }

    // if any movement and tutorial visible -> fade it out
    if ((Math.abs(marble.vx) > 2 || Math.abs(marble.vy) > 2) && tutorialVisible && !firstMovementDone) {
      firstMovementDone = true;
      fadeTutorial();
    }

    // integrate position
    marble.x += marble.vx * dt;
    marble.y += marble.vy * dt;

    // 2. Camera follows marble horizontally (keep marble at ~1/3 from left)
    const targetCamX = marble.x - viewWidth / (window.devicePixelRatio || 1) * 0.33;
    // actually we'll use world-to-screen scale. We'll compute screen scaling later.
    // For simplicity, we'll store cameraX in world units and use a scale factor.
    // Let's define scale: we want view to show about 480 world width when landscape?
    // We'll compute scale dynamically based on screen aspect? Let's use fixed world height scaling.
    // Better: use world coordinate system where 1 world unit = 1 pixel on a 480x320 design.
    // We'll draw by scaling: scale = min(viewWidth / WORLD_W, viewHeight / WORLD_H) ... but that letterboxes.
    // For full screen, we can use scaleX = viewWidth / WORLD_W? That would stretch. 
    // Let's keep aspect by using scale = viewHeight / WORLD_H, and show more world width if screen wider.
    // That's fine: camera shows more horizontally.
    // So cameraX is world x of left edge.
    const scale = viewHeight / WORLD_H;
    const visibleWorldWidth = viewWidth / scale;
    // camera follows marble so marble is at 30% from left
    const desiredCamX = marble.x - visibleWorldWidth * 0.3;
    cameraX += (desiredCamX - cameraX) * 0.1; // smooth
    // clamp camera so we don't see negative x? but endless forward so fine.
    // However if marble goes backward (left) we allow camera to go left? yes.
    // But trailing wall is game over condition later.

    // 3. Bound checks: top/bottom viewport & trailing wall
    // The marble's screen position relative to camera:
    const marbleScreenX = (marble.x - cameraX) * scale;
    const marbleScreenY = marble.y * scale;
    // top/bottom = world y boundaries (0 and WORLD_H)
    if (marble.y - marble.radius < 0 || marble.y + marble.radius > WORLD_H) {
      triggerGameOver();
      return;
    }
    // trailing wall: if marble goes left of camera by more than a margin (i.e., off-screen left)
    // Let's say if marbleScreenX < -marble.radius * scale * 2 => game over
    if (marbleScreenX < -20) {
      triggerGameOver();
      return;
    }
    // also if marble goes too far right? not game over per spec (only top/bottom/back walls).
    // but forward overshoot? "or overshoots out of bounds" – forward is endless, not fail. 
    // We'll only fail if behind viewport (left). Also if y out of bounds.

    // 4. Pillar collision & scoring
    const marbleLeft = marble.x - marble.radius;
    const marbleRight = marble.x + marble.radius;
    const marbleTop = marble.y - marble.radius;
    const marbleBottom = marble.y + marble.radius;

    for (let i = pillars.length - 1; i >= 0; i--) {
      const p = pillars[i];
      // move pillar if score>=25 and it's marked moving
      if (p.moving && score >= 25) {
        p.moveOffset += p.moveDir * p.moveSpeed * dt;
        if (p.moveOffset > p.moveRange) {
          p.moveOffset = p.moveRange;
          p.moveDir = -1;
        } else if (p.moveOffset < -p.moveRange) {
          p.moveOffset = -p.moveRange;
          p.moveDir = 1;
        }
        p.gapY = p.baseGapY + p.moveOffset;
      }

      // collision: pillar rectangle x range [p.x, p.x+PILLAR_WIDTH]
      const pillarLeft = p.x;
      const pillarRight = p.x + PILLAR_WIDTH;
      // gap region: y from gapY to gapY+gapHeight
      const gapTop = p.gapY;
      const gapBottom = p.gapY + p.gapHeight;

      // Check if marble intersects pillar solid parts
      // marble x overlap?
      const xOverlap = (marbleRight > pillarLeft && marbleLeft < pillarRight);
      if (xOverlap) {
        // check vertical intersection: either above gap or below gap
        const topPillarTop = 0;
        const topPillarBottom = gapTop;
        const bottomPillarTop = gapBottom;
        const bottomPillarBottom = WORLD_H;

        // top pillar collision
        if (marbleTop < topPillarBottom && marbleBottom > topPillarTop) {
          triggerGameOver();
          return;
        }
        // bottom pillar collision
        if (marbleBottom > bottomPillarTop && marbleTop < bottomPillarBottom) {
          triggerGameOver();
          return;
        }
      }

      // scoring: passed the pillar without collision
      if (!p.passed && marbleLeft > p.x + PILLAR_WIDTH) {
        p.passed = true;
        score++;
        playCoinSound();
        // fade tutorial if visible and first obstacle cleared
        if (tutorialVisible && score >= 1) {
          fadeTutorial();
        }
      }

      // remove passed pillars that are far left (cleanup)
      if (p.x + PILLAR_WIDTH < cameraX - 100) {
        pillars.splice(i, 1);
      }
    }

    // 5. Spawn new pillars ahead
    while (lastPillarX < cameraX + visibleWorldWidth + 200) {
      spawnPillar(lastPillarX);
      // after score >= 25, some new pillars move
      if (score >= 25) {
        const p = pillars[pillars.length - 1];
        if (Math.random() < 0.6) { // 60% chance to be moving
          p.moving = true;
          p.moveRange = 20 + Math.random() * 30; // 20-50 px
          p.moveSpeed = 20 + Math.random() * 20; // 20-40 px/s
          p.moveDir = Math.random() < 0.5 ? 1 : -1;
          p.baseGapY = p.gapY;
          p.moveOffset = 0;
          // ensure gap stays passable: clamp baseGapY so with range it stays within bounds
          const minGapY = 10;
          const maxGapY = WORLD_H - GAP_HEIGHT - 10;
          p.baseGapY = Math.max(minGapY + p.moveRange, Math.min(maxGapY - p.moveRange, p.baseGapY));
          p.gapY = p.baseGapY;
        }
      }
      lastPillarX += PILLAR_SPACING;
    }

    // 6. Update best score & new best badge on game over only
    // (handled in triggerGameOver)
  }

  function fadeTutorial() {
    if (!tutorialVisible) return;
    tutorialVisible = false;
    tutorialHint.classList.add('fade-out');
    setTimeout(() => {
      tutorialHint.classList.add('hidden');
    }, 600);
    // mark as shown so it never appears again
    localStorage.setItem('gololi_tutorial_shown', 'true');
    tutorialShown = true;
  }

  function triggerGameOver() {
    if (gameOverFlag) return;
    gameOverFlag = true;
    playHitSound();
    currentState = State.GAMEOVER;
    // update best score
    if (score > bestScore) {
      bestScore = score;
      localStorage.setItem('gololi_best', bestScore);
      newBestAchieved = true;
    } else {
      newBestAchieved = false;
    }
    finalScoreEl.textContent = score;
    bestScoreEl.textContent = bestScore;
    if (newBestAchieved) {
      newBestBadge.classList.remove('hidden');
    } else {
      newBestBadge.classList.add('hidden');
    }
    gameOverOverlay.classList.remove('hidden');
  }

  // ---------- RENDERING (pixel art style) ----------
  function render() {
    const scale = viewHeight / WORLD_H;
    const offsetX = -cameraX * scale;
    // clear
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, viewWidth, viewHeight);

    // helper to draw pixel-perfect rect in world coords
    function drawWorldRect(wx, wy, ww, wh, color, glowColor, glowSize) {
      const sx = wx * scale + offsetX;
      const sy = wy * scale;
      const sw = ww * scale;
      const sh = wh * scale;
      if (glowColor && glowSize > 0) {
        ctx.shadowColor = glowColor;
        ctx.shadowBlur = glowSize * scale;
      } else {
        ctx.shadowColor = 'transparent';
        ctx.shadowBlur = 0;
      }
      ctx.fillStyle = color;
      ctx.fillRect(Math.round(sx), Math.round(sy), Math.ceil(sw), Math.ceil(sh));
      ctx.shadowBlur = 0;
    }

    // draw pillars
    pillars.forEach(p => {
      const gapTop = p.gapY;
      const gapBottom = p.gapY + p.gapHeight;
      // top pillar
      drawWorldRect(p.x, 0, PILLAR_WIDTH, gapTop, '#ffffff', '#ffffff', 8);
      // bottom pillar
      drawWorldRect(p.x, gapBottom, PILLAR_WIDTH, WORLD_H - gapBottom, '#ffffff', '#ffffff', 8);
    });

    // draw marble with glow
    const msx = marble.x * scale + offsetX;
    const msy = marble.y * scale;
    const mr = marble.radius * scale;
    ctx.shadowColor = '#ff2a2a';
    ctx.shadowBlur = 12 * scale;
    ctx.fillStyle = '#ff2a2a';
    ctx.beginPath();
    ctx.arc(msx, msy, mr, 0, Math.PI * 2);
    ctx.fill();
    // inner bright core
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#ff6666';
    ctx.beginPath();
    ctx.arc(msx - mr*0.2, msy - mr*0.2, mr*0.5, 0, Math.PI*2);
    ctx.fill();

    // reset shadow
    ctx.shadowBlur = 0;

    // draw subtle grid? no, keep clean.

    // draw score HUD in pixel style (top-left)
    ctx.font = `bold ${Math.round(16 * scale)}px 'Courier New', monospace`;
    ctx.fillStyle = '#ffffff';
    ctx.shadowColor = '#ffffff';
    ctx.shadowBlur = 6 * scale;
    ctx.fillText('SCORE ' + score, 12 * scale, 24 * scale);
    ctx.shadowBlur = 0;
  }

  // ---------- GAME LOOP ----------
  let lastTimestamp = 0;
  function gameLoop(now) {
    if (!lastTimestamp) lastTimestamp = now;
    let dt = (now - lastTimestamp) / 1000;
    if (dt > 0.05) dt = 0.05; // clamp
    lastTimestamp = now;

    if (currentState === State.PLAYING && !gameOverFlag) {
      updateGame(dt);
    }
    render();

    requestAnimationFrame(gameLoop);
  }

  // ---------- EVENT LISTENERS (UI) ----------
  playBtn.addEventListener('click', () => {
    initAudio();
    // hide menu
    menuOverlay.classList.add('hidden');
    // check landscape
    if (!isLandscape) {
      orientationOverlay.classList.remove('hidden');
      currentState = State.ORIENTATION;
      return;
    }
    // check sensor permission
    if (!sensorPermissionGranted) {
      // request permission
      requestSensorPermission();
      // after permission granted, startAfterSensors will show menu again? But we want to start game.
      // We'll set a flag: after permission, auto start.
      // Modify requestSensorPermission to accept callback? simpler: store pending start.
      pendingStartAfterPermission = true;
      return;
    }
    // sensors already ready, start game
    startGame();
  });

  let pendingStartAfterPermission = false;

  // override startAfterSensors to handle pending start
  const originalStartAfterSensors = startAfterSensors;
  startAfterSensors = function() {
    if (pendingStartAfterPermission) {
      pendingStartAfterPermission = false;
      // check landscape
      if (!isLandscape) {
        orientationOverlay.classList.remove('hidden');
        currentState = State.ORIENTATION;
        return;
      }
      startGame();
    } else {
      originalStartAfterSensors();
    }
  };

  function startGame() {
    // hide overlays
    menuOverlay.classList.add('hidden');
    gameOverOverlay.classList.add('hidden');
    orientationOverlay.classList.add('hidden');
    permissionOverlay.classList.add('hidden');
    // reset and start
    resetGame();
    currentState = State.PLAYING;
    gameOverFlag = false;
    // ensure tutorial visible if first time
    if (!tutorialShown) {
      tutorialVisible = true;
      tutorialHint.classList.remove('hidden');
      tutorialHint.classList.remove('fade-out');
    }
  }

  retryBtn.addEventListener('click', () => {
    initAudio();
    if (!isLandscape) {
      orientationOverlay.classList.remove('hidden');
      currentState = State.ORIENTATION;
      return;
    }
    if (!sensorPermissionGranted) {
      requestSensorPermission();
      pendingStartAfterPermission = true;
      return;
    }
    startGame();
  });

  requestSensorBtn.addEventListener('click', () => {
    requestSensorPermission();
  });

  muteToggle.addEventListener('click', () => {
    muted = !muted;
    muteToggle.textContent = muted ? '🔇' : '🔊';
  });

  // ---------- INIT ----------
  function init() {
    resizeCanvas();
    // initial state: show menu if sensors available? we request on play.
    // set orientation check
    if (!isLandscape) {
      orientationOverlay.classList.remove('hidden');
      menuOverlay.classList.add('hidden');
      currentState = State.ORIENTATION;
    } else {
      menuOverlay.classList.remove('hidden');
      currentState = State.MENU;
    }
    // start loop
    requestAnimationFrame(gameLoop);
  }

  // handle visibility change (pause) not needed.

  init();

  // ensure startAfterSensors defined correctly (override)
  // We already did above via reassign, but startAfterSensors is function declaration hoisted, so reassignment works.

  // Also check orientation on each frame? not necessary, resize handles.

  // final orientation listener
  window.addEventListener('resize', () => {
    if (isLandscape && currentState === State.ORIENTATION) {
      orientationOverlay.classList.add('hidden');
      if (!sensorPermissionGranted) {
        // show menu and user can press play to request
        menuOverlay.classList.remove('hidden');
        currentState = State.MENU;
      } else {
        menuOverlay.classList.remove('hidden');
        currentState = State.MENU;
      }
    }
  });

})();