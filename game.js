(function () {
  const STORAGE_KEY = 'gololi_android_horizontal_best_v1';
  const canvas = document.getElementById('game-canvas');
  const ctx = canvas.getContext('2d');

  const hud = document.getElementById('hud');
  const hudScore = document.getElementById('hud-score');
  const hudBest = document.getElementById('hud-best');
  const controlHint = document.getElementById('control-hint');

  const startScreen = document.getElementById('start-screen');
  const startBest = document.getElementById('start-best');
  const playBtn = document.getElementById('play-btn');

  const gameoverScreen = document.getElementById('gameover-screen');
  const gameoverReason = document.getElementById('gameover-reason');
  const finalScore = document.getElementById('final-score');
  const finalBest = document.getElementById('final-best');
  const retryBtn = document.getElementById('retry-btn');

  // Web Audio API sound effects (point scored, collision/game over, subtle roll/balance cue)
  class SoundEngine {
    constructor() {
      this.ctx = null;
      this.lastRollTime = 0;
    }

    init() {
      try {
        if (!this.ctx) {
          const AudioCtx = window.AudioContext || window.webkitAudioContext;
          if (AudioCtx) {
            this.ctx = new AudioCtx();
          }
        }
        if (this.ctx && this.ctx.state === 'suspended') {
          this.ctx.resume().catch(function () {});
        }
      } catch (err) {}
    }

    playRoll(speed) {
      this.init();
      if (!this.ctx) return;
      const nowMs = performance.now();
      if (speed < 35 || nowMs - this.lastRollTime < 120) return;
      this.lastRollTime = nowMs;

      try {
        const now = this.ctx.currentTime;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'sine';
        const freq = Math.min(240, 85 + speed * 0.22);
        osc.frequency.setValueAtTime(freq, now);
        gain.gain.setValueAtTime(0.014, now);
        gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.065);
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(now);
        osc.stop(now + 0.07);
      } catch (err) {}
    }

    playPoint() {
      this.init();
      if (!this.ctx) return;
      try {
        const now = this.ctx.currentTime;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'square';
        osc.frequency.setValueAtTime(587.33, now);
        osc.frequency.setValueAtTime(880, now + 0.055);
        gain.gain.setValueAtTime(0.07, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(now);
        osc.stop(now + 0.15);
      } catch (err) {}
    }

    playHit() {
      this.init();
      if (!this.ctx) return;
      try {
        const now = this.ctx.currentTime;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(150, now);
        osc.frequency.exponentialRampToValueAtTime(38, now + 0.22);
        gain.gain.setValueAtTime(0.14, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(now);
        osc.stop(now + 0.25);
      } catch (err) {}
    }
  }

  const sound = new SoundEngine();

  // Persistent Best Score via localStorage
  let bestScore = 0;
  let score = 0;
  try {
    bestScore = parseInt(localStorage.getItem(STORAGE_KEY) || '0', 10) || 0;
  } catch (err) {
    bestScore = 0;
  }

  function syncBestScoreUI() {
    startBest.textContent = String(bestScore);
    hudBest.textContent = String(bestScore);
    finalBest.textContent = String(bestScore);
  }
  syncBestScoreUI();

  function updateBestScore(candidateScore) {
    if (candidateScore > bestScore) {
      bestScore = candidateScore;
      try {
        localStorage.setItem(STORAGE_KEY, String(bestScore));
      } catch (err) {}
      syncBestScoreUI();
    }
  }

  // Responsive Canvas Sizing
  let width = window.innerWidth;
  let height = window.innerHeight;

  function handleResize() {
    width = canvas.width = Math.max(320, window.innerWidth);
    height = canvas.height = Math.max(240, window.innerHeight);
  }
  window.addEventListener('resize', handleResize);
  handleResize();

  // Game State & Notebook Tilt Baseline Calibration
  let gameState = 'START'; // 'START' | 'PLAYING' | 'GAMEOVER'
  let tiltForceX = 0;
  let tiltForceY = 0;

  // Baseline reference values recorded automatically when entering gameplay
  let baselineBeta = null;
  let baselineGamma = null;
  let baselineAccelX = null;
  let baselineAccelY = null;
  let hasOrientationReading = false;

  const marble = {
    x: width * 0.1,
    y: height * 0.5,
    vx: 0,
    vy: 0,
    radius: 15
  };

  let pillars = [];

  function createPillarSet(xPos, index) {
    const gapHeight = Math.max(116, 172 - index * 2);
    const pillarWidth = 44;
    const margin = 42;
    const minTop = margin;
    const maxTop = Math.max(minTop + 24, height - gapHeight - margin);
    const topHeight = Math.floor(Math.random() * (maxTop - minTop + 1)) + minTop;
    const bottomY = topHeight + gapHeight;
    const bottomHeight = Math.max(20, height - bottomY);

    return {
      x: xPos,
      width: pillarWidth,
      topY: 0,
      topH: topHeight,
      bottomY: bottomY,
      bottomH: bottomHeight,
      passed: false
    };
  }

  function buildEndlessCourse() {
    pillars = [];
    const firstX = Math.max(150, width * 0.25);
    const spacing = Math.max(195, Math.min(265, width * 0.24));
    const count = Math.max(8, Math.ceil((width * 2.5) / spacing));
    for (let i = 0; i < count; i++) {
      pillars.push(createPillarSet(firstX + i * spacing, i));
    }
  }

  function captureNeutralTiltBaseline() {
    baselineBeta = null;
    baselineGamma = null;
    baselineAccelX = null;
    baselineAccelY = null;
    tiltForceX = 0;
    tiltForceY = 0;
  }

  function startGame() {
    sound.init();
    score = 0;
    hudScore.textContent = '0';
    syncBestScoreUI();

    marble.x = Math.max(36, width * 0.08);
    marble.y = height * 0.5;
    marble.vx = 0;
    marble.vy = 0;

    buildEndlessCourse();
    captureNeutralTiltBaseline();

    gameState = 'PLAYING';
    startScreen.classList.add('hidden');
    gameoverScreen.classList.add('hidden');
    hud.classList.remove('hidden');
    controlHint.classList.remove('hidden');
  }

  function triggerGameOver(reasonText) {
    if (gameState === 'GAMEOVER') return;
    gameState = 'GAMEOVER';
    tiltForceX = 0;
    tiltForceY = 0;
    marble.vx = 0;
    marble.vy = 0;

    sound.playHit();
    updateBestScore(score);

    gameoverReason.textContent = reasonText;
    finalScore.textContent = String(score);
    syncBestScoreUI();

    hud.classList.add('hidden');
    controlHint.classList.add('hidden');
    gameoverScreen.classList.remove('hidden');
  }

  playBtn.addEventListener('click', startGame);
  retryBtn.addEventListener('click', startGame);

  // Android Horizontal Orientation Control (Notebook balance analogy)
  window.addEventListener('deviceorientation', function (event) {
    if (event.beta === null && event.gamma === null) return;
    hasOrientationReading = true;

    const beta = typeof event.beta === 'number' ? event.beta : 0;
    const gamma = typeof event.gamma === 'number' ? event.gamma : 0;

    if (baselineBeta === null || baselineGamma === null) {
      baselineBeta = beta;
      baselineGamma = gamma;
    }

    // In horizontal/landscape mode on Android, gamma & beta shifts act like tilting a board
    const deltaGamma = gamma - baselineGamma;
    const deltaBeta = beta - baselineBeta;

    const nx = Math.max(-1, Math.min(1, deltaGamma / 18));
    const ny = Math.max(-1, Math.min(1, deltaBeta / 18));

    if (gameState === 'PLAYING') {
      tiltForceX = nx;
      tiltForceY = ny;
    }
  }, { passive: true });

  // DeviceMotionEvent acceleration fallback / supplement for Android motion
  window.addEventListener('devicemotion', function (event) {
    if (hasOrientationReading) return;
    const acc = event.accelerationIncludingGravity || event.acceleration;
    if (!acc || (acc.x === null && acc.y === null)) return;

    const ax = typeof acc.x === 'number' ? acc.x : 0;
    const ay = typeof acc.y === 'number' ? acc.y : 0;

    if (baselineAccelX === null || baselineAccelY === null) {
      baselineAccelX = ax;
      baselineAccelY = ay;
    }

    const dx = ax - baselineAccelX;
    const dy = ay - baselineAccelY;

    if (gameState === 'PLAYING') {
      tiltForceX = Math.max(-1, Math.min(1, -dy / 4.5));
      tiltForceY = Math.max(-1, Math.min(1, dx / 4.5));
    }
  }, { passive: true });

  // Draw crisp 2D Pixel Art solid white rectangular pillar (no glow, no borders)
  function drawPixelPillar(x, y, w, h) {
    const px = Math.round(x);
    const py = Math.round(y);
    const pw = Math.max(1, Math.round(w));
    const ph = Math.max(1, Math.round(h));

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(px, py, pw, ph);
  }

  // Draw solid vibrant green marble with 3D sphere shading and grounded shadow (no glow or trail)
  function drawMarble(x, y, r) {
    // Grounded contact shadow directly beneath the marble
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(x + 2, y + r * 0.78, r * 0.85, r * 0.25, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.fill();
    ctx.restore();

    // 3D-shaded sphere body
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    const sphereGrad = ctx.createRadialGradient(
      x - r * 0.35,
      y - r * 0.35,
      r * 0.08,
      x,
      y,
      r
    );
    sphereGrad.addColorStop(0, '#bbf7d0');
    sphereGrad.addColorStop(0.28, '#22c55e');
    sphereGrad.addColorStop(0.72, '#15803d');
    sphereGrad.addColorStop(1, '#052e16');
    ctx.fillStyle = sphereGrad;
    ctx.fill();

    // Specular highlight dot
    ctx.beginPath();
    ctx.arc(x - r * 0.32, y - r * 0.32, r * 0.2, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.fill();
  }

  let lastFrameTime = performance.now();

  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min((now - lastFrameTime) / 1000, 0.05);
    lastFrameTime = now;

    // Pure black background (#000000) with zero background clutter
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, width, height);

    if (gameState === 'PLAYING') {
      // Notebook balance physics: no auto-advance, pure tilt acceleration + low friction inertia
      const balanceAcceleration = 860;
      marble.vx += tiltForceX * balanceAcceleration * dt;
      marble.vy += tiltForceY * balanceAcceleration * dt;

      // Low friction allows smooth sliding and realistic overshoot if over-tilted
      const lowFrictionDamping = Math.pow(0.82, dt * 10);
      marble.vx *= lowFrictionDamping;
      marble.vy *= lowFrictionDamping;

      marble.x += marble.vx * dt;
      marble.y += marble.vy * dt;

      const speed = Math.hypot(marble.vx, marble.vy);
      sound.playRoll(speed);

      // Boundary check: going off any edge/floor triggers immediate Game Over
      if (
        marble.x - marble.radius <= 0 ||
        marble.x + marble.radius >= width ||
        marble.y - marble.radius <= 0 ||
        marble.y + marble.radius >= height
      ) {
        triggerGameOver('Went out of bounds on the board!');
        return;
      }

      // Render pillars and check collisions / gap scoring
      for (let i = 0; i < pillars.length; i++) {
        const p = pillars[i];
        drawPixelPillar(p.x, p.topY, p.width, p.topH);
        drawPixelPillar(p.x, p.bottomY, p.width, p.bottomH);

        const withinX =
          marble.x + marble.radius > p.x &&
          marble.x - marble.radius < p.x + p.width;

        const hitTop = withinX && marble.y - marble.radius < p.topH;
        const hitBottom = withinX && marble.y + marble.radius > p.bottomY;

        if (hitTop || hitBottom) {
          triggerGameOver('Touched a white pixel obstacle!');
          return;
        }

        // Award +1 point when passing through an obstacle gap
        if (!p.passed && marble.x - marble.radius > p.x + p.width) {
          p.passed = true;
          score += 1;
          hudScore.textContent = String(score);
          sound.playPoint();
        }
      }

      // Recycle passed obstacle sets far behind to keep the course endless
      if (pillars.length > 0 && pillars[0].x + pillars[0].width < marble.x - width * 0.6) {
        let maxRight = 0;
        for (let i = 0; i < pillars.length; i++) {
          if (pillars[i].x > maxRight) {
            maxRight = pillars[i].x;
          }
        }
        const spacing = Math.max(195, Math.min(265, width * 0.24));
        pillars.shift();
        pillars.push(createPillarSet(maxRight + spacing, score + pillars.length));
      }

      drawMarble(marble.x, marble.y, marble.radius);
    } else if (gameState === 'GAMEOVER') {
      for (let i = 0; i < pillars.length; i++) {
        const p = pillars[i];
        drawPixelPillar(p.x, p.topY, p.width, p.topH);
        drawPixelPillar(p.x, p.bottomY, p.width, p.bottomH);
      }
      drawMarble(marble.x, marble.y, marble.radius);
    }
  }

  requestAnimationFrame(frame);
})();