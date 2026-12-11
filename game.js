(() => {
  'use strict';

  /* =========================================================
     DOM REFERENCES & STORAGE KEYS
  ========================================================= */
  const canvas = document.getElementById('game-canvas');
  const ctx = canvas.getContext('2d');

  const hudEl = document.getElementById('hud');
  const hudScoreEl = document.getElementById('hud-score');
  const hudBestEl = document.getElementById('hud-best');
  const muteBtn = document.getElementById('mute-btn');
  const tutorialBanner = document.getElementById('tutorial-banner');

  const startScreen = document.getElementById('start-screen');
  const rotateScreen = document.getElementById('rotate-screen');
  const gameoverScreen = document.getElementById('gameover-screen');

  const sensorStatusEl = document.getElementById('sensor-status');
  const playBtn = document.getElementById('play-btn');
  const retryBtn = document.getElementById('retry-btn');

  const newBestBadge = document.getElementById('new-best-badge');
  const finalScoreEl = document.getElementById('final-score');
  const finalBestEl = document.getElementById('final-best');

  const STORAGE_BEST_KEY = 'gololi_best_score_v1';
  const STORAGE_TUTORIAL_KEY = 'gololi_tutorial_seen_v1';
  const STORAGE_MUTE_KEY = 'gololi_muted_v1';

  /* =========================================================
     8-BIT RETRO WEB AUDIO SYNTHESIZER
  ========================================================= */
  class RetroAudio {
    constructor() {
      this.ctx = null;
      this.muted = localStorage.getItem(STORAGE_MUTE_KEY) === '1';
      this.updateMuteUI();
    }

    init() {
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) {
          this.ctx = new AudioCtx();
        }
      }
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
    }

    toggleMute() {
      this.muted = !this.muted;
      localStorage.setItem(STORAGE_MUTE_KEY, this.muted ? '1' : '0');
      this.updateMuteUI();
      if (!this.muted) {
        this.init();
        this.playClick();
      }
    }

    updateMuteUI() {
      muteBtn.textContent = this.muted ? 'SFX: OFF' : 'SFX: ON';
    }

    playClick() {
      if (this.muted) return;
      this.init();
      if (!this.ctx) return;

      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(520, now);
      osc.frequency.setValueAtTime(780, now + 0.03);

      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);

      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.075);
    }

    playScore() {
      if (this.muted) return;
      this.init();
      if (!this.ctx) return;

      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();

      osc.type = 'square';
      // Classic 8-bit coin/chime two-tone arpeggio (B5 -> E6)
      osc.frequency.setValueAtTime(987.77, now);
      osc.frequency.setValueAtTime(1318.51, now + 0.065);

      gain.gain.setValueAtTime(0.11, now);
      gain.gain.setValueAtTime(0.11, now + 0.065);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);

      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.25);
    }

    playCrash() {
      if (this.muted) return;
      this.init();
      if (!this.ctx) return;

      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();

      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(190, now);
      osc.frequency.linearRampToValueAtTime(52, now + 0.28);

      gain.gain.setValueAtTime(0.16, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);

      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.31);
    }
  }

  const audio = new RetroAudio();

  /* =========================================================
     PIXEL-ART SPRITE & GAME CONFIGURATION
  ========================================================= */
  // 12x12 pixel-art marble map: 0 = transparent, 1 = dark crimson rim, 2 = neon red body, 3 = bright core/specular
  const MARBLE_SPRITE = [
    [0, 0, 0, 0, 1, 1, 1, 1, 0, 0, 0, 0],
    [0, 0, 1, 1, 2, 2, 2, 2, 1, 1, 0, 0],
    [0, 1, 2, 2, 3, 3, 2, 2, 2, 2, 1, 0],
    [0, 1, 2, 3, 3, 2, 2, 2, 2, 2, 1, 0],
    [1, 2, 3, 3, 2, 2, 2, 2, 2, 2, 2, 1],
    [1, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 1],
    [1, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 1],
    [1, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 1],
    [0, 1, 2, 2, 2, 2, 2, 2, 2, 2, 1, 0],
    [0, 1, 2, 2, 2, 2, 2, 2, 2, 2, 1, 0],
    [0, 0, 1, 1, 2, 2, 2, 2, 1, 1, 0, 0],
    [0, 0, 0, 0, 1, 1, 1, 1, 0, 0, 0, 0]
  ];

  const PIXEL_UNIT = 3; // Each sprite pixel = 3x3 logical CSS pixels -> 36x36 marble
  const MARBLE_SIZE = MARBLE_SPRITE.length * PIXEL_UNIT; // 36px
  const MARBLE_RADIUS = MARBLE_SIZE * 0.46; // Slightly forgiving pixel hitbox

  // Slippery board physics constants (no auto-forward movement)
  const PHYSICS = {
    ACCEL_GAIN: 2450,        // High sensitivity to tilt
    DAMPING_PER_SEC: 0.32,   // Very low friction -> slippery notebook feel
    MAX_SPEED: 760,          // Safety speed cap to prevent pillar tunneling
    TILT_DEADZONE: 0.025,    // Tiny deadzone so level phone lets marble rest cleanly
    MAX_TILT_ANGLE: 26       // Degrees mapped to full tilt input
  };

  // Endless corridor & pillar dimensions
  const CORRIDOR = {
    PILLAR_WIDTH: 44,
    PILLAR_SPACING: 320,
    GAP_HEIGHT_START: 156,
    GAP_HEIGHT_MIN: 126,
    EDGE_MARGIN: 34,
    MOVING_PILLAR_SCORE: 25,
    MOVING_PILLAR_CHANCE: 0.42, // Only SOME pillars move at score >= 25
    MOVING_PILLAR_SPEED: 68     // Constant, unchanging vertical speed (px/s)
  };

  /* =========================================================
     GAME STATE
  ========================================================= */
  const STATE = {
    TITLE: 'TITLE',
    WAITING_LANDSCAPE: 'WAITING_LANDSCAPE',
    PLAYING: 'PLAYING',
    GAME_OVER: 'GAME_OVER'
  };

  let gameState = STATE.TITLE;
  let viewW = 0;
  let viewH = 0;
  let dpr = 1;

  let score = 0;
  let bestScore = parseInt(localStorage.getItem(STORAGE_BEST_KEY) || '0', 10) || 0;
  let tutorialDismissed = localStorage.getItem(STORAGE_TUTORIAL_KEY) === '1';
  let tutorialActive = false;

  // Sensor state
  let sensorPermissionGranted = false;
  let hasSensorReading = false;
  let rawBeta = 0;   // Front-back tilt (-180..180)
  let rawGamma = 0;  // Left-right tilt (-90..90)
  let baseBeta = 0;  // Calibrated resting tilt when run begins
  let baseGamma = 0;
  let tiltInput = { x: 0, y: 0 };

  // Marble world state
  const marble = {
    x: 160,
    y: 180,
    vx: 0,
    vy: 0
  };

  // Camera & Pillars
  let cameraX = 0;
  let pillars = [];
  let nextPillarX = 0;
  let spawnedCount = 0;
  let lastFrameTime = 0;

  /* =========================================================
     VIEWPORT, RESIZING & LANDSCAPE CHECK
  ========================================================= */
  function isLandscape() {
    if (window.screen && window.screen.orientation && window.screen.orientation.type) {
      return window.screen.orientation.type.startsWith('landscape');
    }
    return window.innerWidth >= window.innerHeight;
  }

  function resizeCanvas() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    viewW = window.innerWidth;
    viewH = window.innerHeight;

    canvas.width = Math.floor(viewW * dpr);
    canvas.height = Math.floor(viewH * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingEnabled = false;

    handleOrientationState();
  }

  function handleOrientationState() {
    const landscape = isLandscape();

    if (gameState === STATE.WAITING_LANDSCAPE && landscape) {
      rotateScreen.classList.add('hidden');
      beginRun();
      return;
    }

    if (gameState === STATE.PLAYING && !landscape) {
      // If rotated back to portrait mid-run, guide player back to landscape
      gameState = STATE.WAITING_LANDSCAPE;
      rotateScreen.classList.remove('hidden');
    }
  }

  window.addEventListener('resize', resizeCanvas);
  window.addEventListener('orientationchange', () => {
    setTimeout(resizeCanvas, 80);
  });

  /* =========================================================
     DEVICE MOTION / ORIENTATION SENSOR HANDLING
  ========================================================= */
  function getScreenAngle() {
    if (window.screen && window.screen.orientation && typeof window.screen.orientation.angle === 'number') {
      return window.screen.orientation.angle;
    }
    if (typeof window.orientation === 'number') {
      return window.orientation;
    }
    return 90;
  }

  function onDeviceOrientation(event) {
    if (event.beta === null || event.gamma === null) return;
    rawBeta = event.beta;
    rawGamma = event.gamma;
    hasSensorReading = true;
    updateLandscapeTiltVector();
  }

  function updateLandscapeTiltVector() {
    // Delta from calibrated starting posture so player can hold phone comfortably
    const dBeta = rawBeta - baseBeta;
    const dGamma = rawGamma - baseGamma;
    const angle = ((getScreenAngle() % 360) + 360) % 360;

    let forwardTilt = 0; // + = roll right (forward along corridor)
    let verticalTilt = 0; // + = roll down

    if (angle === 90) {
      // Landscape-primary (top of phone on left)
      forwardTilt = dBeta;
      verticalTilt = -dGamma;
    } else if (angle === 270) {
      // Landscape-secondary (top of phone on right)
      forwardTilt = -dBeta;
      verticalTilt = dGamma;
    } else {
      // Fallback landscape mapping
      forwardTilt = dBeta;
      verticalTilt = -dGamma;
    }

    const normX = clamp(forwardTilt / PHYSICS.MAX_TILT_ANGLE, -1, 1);
    const normY = clamp(verticalTilt / PHYSICS.MAX_TILT_ANGLE, -1, 1);

    tiltInput.x = Math.abs(normX) < PHYSICS.TILT_DEADZONE ? 0 : normX;
    tiltInput.y = Math.abs(normY) < PHYSICS.TILT_DEADZONE ? 0 : normY;
  }

  function calibrateSensors() {
    baseBeta = rawBeta;
    baseGamma = rawGamma;
    tiltInput.x = 0;
    tiltInput.y = 0;
  }

  function showSensorMessage(msg) {
    sensorStatusEl.textContent = msg;
    sensorStatusEl.classList.remove('hidden');
  }

  async function requestMotionAccess() {
    // Check basic browser support
    if (typeof window.DeviceOrientationEvent === 'undefined') {
      showSensorMessage('MOTION SENSORS ARE NOT AVAILABLE ON THIS DEVICE OR BROWSER.');
      return false;
    }

    // iOS 13+ Safari requires explicit permission from a user gesture
    if (typeof DeviceOrientationEvent.requestPermission === 'function') {
      try {
        const response = await DeviceOrientationEvent.requestPermission();
        if (response !== 'granted') {
          showSensorMessage(
            'MOTION SENSOR ACCESS WAS BLOCKED. ENABLE MOTION & ORIENTATION ACCESS IN SAFARI SETTINGS AND TAP PLAY.'
          );
          return false;
        }
      } catch (err) {
        showSensorMessage(
          'UNABLE TO ACCESS TILT SENSORS. OPEN OVER HTTPS AND ALLOW MOTION ACCESS.'
        );
        return false;
      }
    }

    if (!sensorPermissionGranted) {
      window.addEventListener('deviceorientation', onDeviceOrientation, true);
      sensorPermissionGranted = true;
    }

    // Verify sensor stream arrives shortly after binding
    return new Promise((resolve) => {
      if (hasSensorReading) {
        sensorStatusEl.classList.add('hidden');
        resolve(true);
        return;
      }

      setTimeout(() => {
        if (hasSensorReading) {
          sensorStatusEl.classList.add('hidden');
          resolve(true);
        } else {
          showSensorMessage(
            'NO TILT SENSOR SIGNAL DETECTED. USE A MOBILE DEVICE OVER HTTPS WITH MOTION ENABLED.'
          );
          resolve(false);
        }
      }, 450);
    });
  }

  /* =========================================================
     PILLAR GENERATION & PROGRESSION
  ========================================================= */
  function createPillar(worldX) {
    spawnedCount += 1;

    // Gradual, fair gap tightening while always staying comfortably passable
    const progressFactor = Math.min(score / 50, 1);
    const gapHeight = Math.round(
      CORRIDOR.GAP_HEIGHT_START -
        (CORRIDOR.GAP_HEIGHT_START - CORRIDOR.GAP_HEIGHT_MIN) * progressFactor
    );

    const minCenterY = CORRIDOR.EDGE_MARGIN + gapHeight * 0.5;
    const maxCenterY = Math.max(minCenterY + 10, viewH - CORRIDOR.EDGE_MARGIN - gapHeight * 0.5);
    const gapCenterY = randomRange(minCenterY, maxCenterY);

    // At score >= 25, ONLY SOME newly spawned pillars move vertically at constant speed
    const canMove = score >= CORRIDOR.MOVING_PILLAR_SCORE;
    const isMoving = canMove && Math.random() < CORRIDOR.MOVING_PILLAR_CHANCE;
    const direction = Math.random() < 0.5 ? -1 : 1;

    return {
      x: worldX,
      width: CORRIDOR.PILLAR_WIDTH,
      gapCenterY,
      gapHeight,
      minCenterY,
      maxCenterY,
      vy: isMoving ? direction * CORRIDOR.MOVING_PILLAR_SPEED : 0,
      scored: false
    };
  }

  function populatePillarsAhead() {
    const horizonX = cameraX + viewW + CORRIDOR.PILLAR_SPACING * 2;
    while (nextPillarX < horizonX) {
      pillars.push(createPillar(nextPillarX));
      nextPillarX += CORRIDOR.PILLAR_SPACING;
    }

    // Prune pillars far behind the trailing viewport boundary
    const pruneX = cameraX - CORRIDOR.PILLAR_WIDTH * 4;
    while (pillars.length > 0 && pillars[0].x + pillars[0].width < pruneX) {
      pillars.shift();
    }
  }

  /* =========================================================
     RUN LIFECYCLE
  ========================================================= */
  async function handlePlayTrigger() {
    audio.init();
    audio.playClick();

    const ok = await requestMotionAccess();
    if (!ok) return;

    startScreen.classList.add('hidden');
    gameoverScreen.classList.add('hidden');

    if (!isLandscape()) {
      gameState = STATE.WAITING_LANDSCAPE;
      rotateScreen.classList.remove('hidden');
      tryLockLandscape();
      return;
    }

    beginRun();
  }

  function tryLockLandscape() {
    if (screen.orientation && typeof screen.orientation.lock === 'function') {
      screen.orientation.lock('landscape').catch(() => {});
    }
  }

  function beginRun() {
    calibrateSensors();

    score = 0;
    hudScoreEl.textContent = '0';
    hudBestEl.textContent = String(bestScore);

    // Marble starts completely stationary (no auto-runner)
    marble.x = Math.round(viewW * 0.28);
    marble.y = Math.round(viewH * 0.5);
    marble.vx = 0;
    marble.vy = 0;

    cameraX = 0;
    pillars = [];
    spawnedCount = 0;
    nextPillarX = Math.max(viewW * 0.72, marble.x + 290);
    populatePillarsAhead();

    hudEl.classList.remove('hidden');
    rotateScreen.classList.add('hidden');
    startScreen.classList.add('hidden');
    gameoverScreen.classList.add('hidden');

    // First-time tutorial banner
    if (!tutorialDismissed) {
      tutorialActive = true;
      tutorialBanner.classList.remove('hidden', 'fade-out');
    } else {
      tutorialActive = false;
      tutorialBanner.classList.add('hidden');
    }

    gameState = STATE.PLAYING;
    lastFrameTime = performance.now();
  }

  function dismissTutorial() {
    if (!tutorialActive) return;
    tutorialActive = false;
    tutorialDismissed = true;
    localStorage.setItem(STORAGE_TUTORIAL_KEY, '1');
    tutorialBanner.classList.add('fade-out');
    setTimeout(() => {
      tutorialBanner.classList.add('hidden');
    }, 480);
  }

  function triggerGameOver() {
    if (gameState === STATE.GAME_OVER) return;
    gameState = STATE.GAME_OVER;

    audio.playCrash();
    dismissTutorial();
    hudEl.classList.add('hidden');

    const isNewBest = score > bestScore;
    if (isNewBest) {
      bestScore = score;
      localStorage.setItem(STORAGE_BEST_KEY, String(bestScore));
    }

    finalScoreEl.textContent = String(score);
    finalBestEl.textContent = String(bestScore);
    hudBestEl.textContent = String(bestScore);

    if (isNewBest) {
      newBestBadge.classList.remove('hidden');
    } else {
      newBestBadge.classList.add('hidden');
    }

    gameoverScreen.classList.remove('hidden');
  }

  /* =========================================================
     PHYSICS, COLLISION & SCORING STEP
  ========================================================= */
  function update(dt) {
    if (gameState !== STATE.PLAYING) return;

    updateLandscapeTiltVector();

    // 1. Apply tilt acceleration (slippery board with low friction / high inertia)
    const ax = tiltInput.x * PHYSICS.ACCEL_GAIN;
    const ay = tiltInput.y * PHYSICS.ACCEL_GAIN;

    marble.vx += ax * dt;
    marble.vy += ay * dt;

    // Exponential low-friction damping
    const damping = Math.exp(-PHYSICS.DAMPING_PER_SEC * dt);
    marble.vx *= damping;
    marble.vy *= damping;

    // Snap near-zero drift when phone is completely flat
    if (tiltInput.x === 0 && Math.abs(marble.vx) < 2) marble.vx = 0;
    if (tiltInput.y === 0 && Math.abs(marble.vy) < 2) marble.vy = 0;

    // Safety speed cap to prevent tunneling through pillars
    const speed = Math.hypot(marble.vx, marble.vy);
    if (speed > PHYSICS.MAX_SPEED) {
      const scale = PHYSICS.MAX_SPEED / speed;
      marble.vx *= scale;
      marble.vy *= scale;
    }

    // Dismiss tutorial once player starts rolling
    if (tutorialActive && speed > 45) {
      dismissTutorial();
    }

    // Sub-step integration for crisp, exact collision detection
    const steps = 2;
    const subDt = dt / steps;

    for (let s = 0; s < steps; s++) {
      marble.x += marble.vx * subDt;
      marble.y += marble.vy * subDt;

      // Camera follows forward progress smoothly along the corridor (never scrolls backward)
      const targetCamX = marble.x - viewW * 0.32;
      if (targetCamX > cameraX) {
        cameraX = targetCamX;
      }

      // 2. Viewport Fail Boundaries (top, bottom, trailing back wall, or overshoot front wall)
      const screenX = marble.x - cameraX;
      if (
        marble.y - MARBLE_RADIUS <= 0 ||
        marble.y + MARBLE_RADIUS >= viewH ||
        screenX - MARBLE_RADIUS <= 0 ||
        screenX + MARBLE_RADIUS >= viewW
      ) {
        triggerGameOver();
        return;
      }

      // 3. Update pillars, check collisions, and award score
      for (let i = 0; i < pillars.length; i++) {
        const p = pillars[i];

        // Constant vertical motion on selected pillars spawned at score >= 25
        if (p.vy !== 0) {
          p.gapCenterY += p.vy * subDt;
          if (p.gapCenterY <= p.minCenterY) {
            p.gapCenterY = p.minCenterY;
            p.vy = Math.abs(p.vy);
          } else if (p.gapCenterY >= p.maxCenterY) {
            p.gapCenterY = p.maxCenterY;
            p.vy = -Math.abs(p.vy);
          }
        }

        const topPillarBottom = p.gapCenterY - p.gapHeight * 0.5;
        const bottomPillarTop = p.gapCenterY + p.gapHeight * 0.5;

        // Circle-vs-AABB collision for top & bottom pillars
        if (
          circleRectOverlap(marble.x, marble.y, MARBLE_RADIUS, p.x, 0, p.width, topPillarBottom) ||
          circleRectOverlap(
            marble.x,
            marble.y,
            MARBLE_RADIUS,
            p.x,
            bottomPillarTop,
            p.width,
            viewH - bottomPillarTop
          )
        ) {
          triggerGameOver();
          return;
        }

        // Scoring: passing cleanly through the gap between a pillar pair
        if (!p.scored && marble.x > p.x + p.width) {
          p.scored = true;
          score += 1;
          hudScoreEl.textContent = String(score);
          audio.playScore();
          if (tutorialActive) dismissTutorial();
        }
      }
    }

    populatePillarsAhead();
  }

  function circleRectOverlap(cx, cy, cr, rx, ry, rw, rh) {
    if (rh <= 0 || rw <= 0) return false;
    const closestX = clamp(cx, rx, rx + rw);
    const closestY = clamp(cy, ry, ry + rh);
    const dx = cx - closestX;
    const dy = cy - closestY;
    return dx * dx + dy * dy < cr * cr;
  }

  /* =========================================================
     PIXEL-ART RENDERING
  ========================================================= */
  function render() {
    // Pure black background (#000000)
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, viewW, viewH);

    // Subtle neon viewport boundary rails (top, bottom, trailing left wall)
    drawViewportRails();

    if (gameState === STATE.PLAYING || gameState === STATE.GAME_OVER || gameState === STATE.WAITING_LANDSCAPE) {
      drawPillars();
      drawMarble(Math.round(marble.x - cameraX), Math.round(marble.y));
    } else {
      // Minimal idle preview on title screen
      drawMarble(Math.round(viewW * 0.5), Math.round(viewH * 0.5));
    }
  }

  function drawViewportRails() {
    ctx.save();
    ctx.fillStyle = '#ff1e42';
    ctx.shadowColor = 'rgba(255, 30, 66, 0.8)';
    ctx.shadowBlur = 8;

    // Top & bottom 2px danger boundary lines
    ctx.fillRect(0, 0, viewW, 2);
    ctx.fillRect(0, viewH - 2, viewW, 2);
    // Trailing back wall boundary
    ctx.fillRect(0, 0, 2, viewH);
    ctx.restore();
  }

  function drawPillars() {
    ctx.save();

    for (let i = 0; i < pillars.length; i++) {
      const p = pillars[i];
      const sx = Math.round(p.x - cameraX);
      if (sx + p.width < -20 || sx > viewW + 20) continue;

      const topH = Math.max(0, Math.round(p.gapCenterY - p.gapHeight * 0.5));
      const botY = Math.round(p.gapCenterY + p.gapHeight * 0.5);
      const botH = Math.max(0, viewH - botY);

      drawPixelPillarSegment(sx, 0, p.width, topH, true);
      drawPixelPillarSegment(sx, botY, p.width, botH, false);
    }

    ctx.restore();
  }

  function drawPixelPillarSegment(x, y, w, h, isTop) {
    if (h <= 0) return;

    // Outer neon-white glow
    ctx.shadowColor = 'rgba(247, 251, 255, 0.65)';
    ctx.shadowBlur = 12;

    // Crisp neon-white pillar body
    ctx.fillStyle = '#f7fbff';
    ctx.fillRect(x, y, w, h);

    // Disable shadow for crisp inner pixel-art bevel/cap details
    ctx.shadowBlur = 0;

    // Inner dark pixel core stripe for retro arcade contrast
    ctx.fillStyle = '#090c10';
    const inset = 4;
    if (w > inset * 2 && h > inset * 2) {
      ctx.fillRect(x + inset, y + (isTop ? 0 : inset), w - inset * 2, h - inset);
    }

    // Stepped pixel cap lip facing the gap
    const capH = Math.min(8, h);
    const capY = isTop ? y + h - capH : y;
    ctx.fillStyle = '#f7fbff';
    ctx.fillRect(x - 3, capY, w + 6, capH);

    // Pixel highlight line on cap
    ctx.fillStyle = '#9fb6cc';
    ctx.fillRect(x - 1, isTop ? capY + 2 : capY + capH - 4, w + 2, 2);
  }

  function drawMarble(centerX, centerY) {
    const startX = Math.round(centerX - MARBLE_SIZE / 2);
    const startY = Math.round(centerY - MARBLE_SIZE / 2);

    ctx.save();
    // Subtle outer neon-red glow so the marble pops cleanly on pure black
    ctx.shadowColor = 'rgba(255, 30, 66, 0.92)';
    ctx.shadowBlur = 16;

    // Draw backing glow block first so individual pixel edges stay sharp
    ctx.fillStyle = '#ff1e42';
    ctx.fillRect(
      startX + PIXEL_UNIT * 2,
      startY + PIXEL_UNIT * 2,
      MARBLE_SIZE - PIXEL_UNIT * 4,
      MARBLE_SIZE - PIXEL_UNIT * 4
    );

    ctx.shadowBlur = 0;

    for (let row = 0; row < MARBLE_SPRITE.length; row++) {
      for (let col = 0; col < MARBLE_SPRITE[row].length; col++) {
        const val = MARBLE_SPRITE[row][col];
        if (val === 0) continue;

        if (val === 1) ctx.fillStyle = '#9e0b24';      // Pixel crimson edge
        else if (val === 2) ctx.fillStyle = '#ff1e42'; // Neon red body
        else ctx.fillStyle = '#ff9aa9';                // Crisp pixel highlight

        ctx.fillRect(
          startX + col * PIXEL_UNIT,
          startY + row * PIXEL_UNIT,
          PIXEL_UNIT,
          PIXEL_UNIT
        );
      }
    }

    ctx.restore();
  }

  /* =========================================================
     MAIN ANIMATION LOOP & HELPERS
  ========================================================= */
  function loop(timestamp) {
    const dt = Math.min((timestamp - lastFrameTime) / 1000, 0.05);
    lastFrameTime = timestamp;

    update(dt);
    render();

    requestAnimationFrame(loop);
  }

  function clamp(val, min, max) {
    return Math.max(min, Math.min(max, val));
  }

  function randomRange(min, max) {
    return min + Math.random() * (max - min);
  }

  /* =========================================================
     EVENT LISTENERS & INITIALIZATION
  ========================================================= */
  playBtn.addEventListener('click', handlePlayTrigger);
  retryBtn.addEventListener('click', handlePlayTrigger);
  muteBtn.addEventListener('click', () => audio.toggleMute());

  // Prevent accidental touch-scroll or pinch-zoom on mobile
  document.addEventListener(
    'touchmove',
    (e) => {
      if (e.target.tagName !== 'BUTTON') {
        e.preventDefault();
      }
    },
    { passive: false }
  );

  hudBestEl.textContent = String(bestScore);
  resizeCanvas();
  lastFrameTime = performance.now();
  requestAnimationFrame(loop);
})();