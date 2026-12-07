let canvas, ctx;
let gameState = 'START';
let score = 0;
let bestScore = parseInt(localStorage.getItem('gololi_best_score') || '0', 10);

let tiltX = 0;
let tiltY = 0;
let cameraX = 0;

const ball = {
    x: 150,
    y: 150,
    vx: 0,
    vy: 0,
    radius: 14,
    innerRadius: 5,
    friction: 0.985,
    accelMultiplier: 0.4
};

let obstacles = [];
const gapHeight = 140;
const obstacleSpacing = 280;

// UI DOM Elements
const startScreen = document.getElementById('startScreen');
const gameOverScreen = document.getElementById('gameOverScreen');
const howToModal = document.getElementById('howToModal');
const landscapeOverlay = document.getElementById('landscapeOverlay');
const gameHUD = document.getElementById('gameHUD');
const hudScore = document.getElementById('hudScore');
const menuBestScore = document.getElementById('menuBestScore');
const finalScore = document.getElementById('finalScore');
const finalBestScore = document.getElementById('finalBestScore');
const gameOverReason = document.getElementById('gameOverReason');

const btnPlay = document.getElementById('btnPlay');
const btnHowToPlay = document.getElementById('btnHowToPlay');
const btnCloseModal = document.getElementById('btnCloseModal');
const btnTryAgain = document.getElementById('btnTryAgain');

window.onload = function() {
    canvas = document.getElementById('gameCanvas');
    ctx = canvas.getContext('2d');

    resizeCanvas();
    window.addEventListener('resize', resizeCanvas);
    window.addEventListener('orientationchange', resizeCanvas);

    menuBestScore.innerText = bestScore;

    btnPlay.addEventListener('click', requestSensorAndStart);
    btnHowToPlay.addEventListener('click', () => howToModal.classList.remove('hidden'));
    btnCloseModal.addEventListener('click', () => howToModal.classList.add('hidden'));
    btnTryAgain.addEventListener('click', startGame);

    setupFallbackTouchControls();
    requestAnimationFrame(gameLoop);
};

function resizeCanvas() {
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
    checkOrientation();
}

function checkOrientation() {
    const isPortrait = window.innerHeight > window.innerWidth;
    if (isPortrait && gameState === 'PLAYING') {
        landscapeOverlay.classList.remove('hidden');
    } else {
        landscapeOverlay.classList.add('hidden');
    }
}

async function requestSensorAndStart() {
    if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
        try {
            const permission = await DeviceOrientationEvent.requestPermission();
            if (permission === 'granted') {
                window.addEventListener('deviceorientation', handleOrientation, true);
            }
        } catch (err) {
            console.warn('DeviceOrientation permission error:', err);
        }
    } else {
        window.addEventListener('deviceorientation', handleOrientation, true);
    }

    startGame();
}

function handleOrientation(event) {
    let beta = event.beta || 0;   // Front/Back tilt [-180, 180]
    let gamma = event.gamma || 0; // Left/Right tilt [-90, 90]

    if (window.innerWidth > window.innerHeight) {
        // Horizontal / Landscape calibration
        tiltX = gamma / 15;               // Roll left/right
        tiltY = (beta - 25) / 15;         // Pitch front/back (offsetting standard ~25 deg holding angle)
    } else {
        tiltX = gamma / 15;
        tiltY = beta / 15;
    }
}

// Touch drag fallback control for testing on devices without active motion sensors
function setupFallbackTouchControls() {
    let touchStartX = 0;
    let touchStartY = 0;

    window.addEventListener('touchstart', (e) => {
        if (gameState !== 'PLAYING') return;
        touchStartX = e.touches[0].clientX;
        touchStartY = e.touches[0].clientY;
    }, { passive: true });

    window.addEventListener('touchmove', (e) => {
        if (gameState !== 'PLAYING') return;
        let deltaX = e.touches[0].clientX - touchStartX;
        let deltaY = e.touches[0].clientY - touchStartY;
        tiltX = Math.max(-2, Math.min(2, deltaX / 25));
        tiltY = Math.max(-2, Math.min(2, deltaY / 25));
    }, { passive: true });

    window.addEventListener('touchend', () => {
        tiltX = 0;
        tiltY = 0;
    }, { passive: true });
}

function generateInitialCourse() {
    obstacles = [];
    let startX = 420;
    for (let i = 0; i < 60; i++) {
        const minH = 50;
        const maxH = Math.max(minH + 20, canvas.height - gapHeight - minH);
        const topH = Math.floor(Math.random() * (maxH - minH + 1)) + minH;

        obstacles.push({
            x: startX + (i * obstacleSpacing),
            width: 55,
            topHeight: topH,
            bottomY: topH + gapHeight,
            passed: false
        });
    }
}

function startGame() {
    if (screen.orientation && screen.orientation.lock) {
        screen.orientation.lock('landscape').catch(() => {});
    }

    ball.x = 160;
    ball.y = canvas.height / 2;
    ball.vx = 0;
    ball.vy = 0;
    cameraX = 0;

    generateInitialCourse();

    score = 0;
    hudScore.innerText = '0';
    gameState = 'PLAYING';

    startScreen.classList.add('hidden');
    gameOverScreen.classList.add('hidden');
    gameHUD.classList.remove('hidden');

    checkOrientation();
}

function gameLoop() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    if (gameState === 'PLAYING') {
        updatePhysics();
        drawWorld();
    } else {
        drawPixelGrid();
    }

    requestAnimationFrame(gameLoop);
}

function updatePhysics() {
    ball.vx += tiltX * ball.accelMultiplier;
    ball.vy += tiltY * ball.accelMultiplier;

    ball.vx *= ball.friction;
    ball.vy *= ball.friction;

    ball.x += ball.vx;
    ball.y += ball.vy;

    // Camera smoothly tracks horizontal progress
    if (ball.x - cameraX > canvas.width * 0.4) {
        cameraX = ball.x - canvas.width * 0.4;
    } else if (ball.x - cameraX < canvas.width * 0.15 && cameraX > 0) {
        cameraX = Math.max(0, ball.x - canvas.width * 0.15);
    }

    // Boundary limits
    if (ball.y - ball.radius < 0 || ball.y + ball.radius > canvas.height || (ball.x - ball.radius < cameraX - 40)) {
        triggerGameOver("Fell off the screen boundary!");
        return;
    }

    // Collision & score checking
    for (let obs of obstacles) {
        if (checkBallObstacleCollision(ball, obs)) {
            triggerGameOver("Hit a obstacle wall!");
            return;
        }

        if (!obs.passed && ball.x > obs.x + obs.width) {
            obs.passed = true;
            score++;
            hudScore.innerText = score;
        }
    }
}

function checkBallObstacleCollision(b, obs) {
    if (circleRectCollision(b.x, b.y, b.radius, obs.x, 0, obs.width, obs.topHeight)) return true;
    if (circleRectCollision(b.x, b.y, b.radius, obs.x, obs.bottomY, obs.width, canvas.height - obs.bottomY)) return true;
    return false;
}

function circleRectCollision(cx, cy, r, rx, ry, rw, rh) {
    const closestX = Math.max(rx, Math.min(cx, rx + rw));
    const closestY = Math.max(ry, Math.min(cy, ry + rh));
    const distanceX = cx - closestX;
    const distanceY = cy - closestY;
    return (distanceX * distanceX + distanceY * distanceY) < (r * r);
}

function drawWorld() {
    ctx.save();
    ctx.translate(-Math.round(cameraX), 0);

    drawPixelGrid();
    drawObstacles();
    drawBall();

    ctx.restore();
}

function drawBall() {
    ctx.save();

    ctx.shadowColor = '#FF0055';
    ctx.shadowBlur = 10;

    // Red ball body
    ctx.fillStyle = '#FF3355';
    ctx.beginPath();
    ctx.arc(Math.round(ball.x), Math.round(ball.y), ball.radius, 0, Math.PI * 2);
    ctx.fill();

    // Pixel shadow overlay
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#B30024';
    ctx.beginPath();
    ctx.arc(Math.round(ball.x) + 2, Math.round(ball.y) + 2, ball.radius - 3, 0, Math.PI * 2);
    ctx.fill();

    // Inner white dot
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(Math.round(ball.x) - 2, Math.round(ball.y) - 2, ball.innerRadius, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
}

function drawObstacles() {
    ctx.fillStyle = '#FFFFFF';
    ctx.strokeStyle = '#DDDDDD';
    ctx.lineWidth = 3;

    obstacles.forEach(obs => {
        const pxX = Math.round(obs.x);
        const pxWidth = Math.round(obs.width);
        const pxTopH = Math.round(obs.topHeight);
        const pxBotY = Math.round(obs.bottomY);
        const pxBotH = Math.round(canvas.height - obs.bottomY);

        // Top white rectangle
        ctx.fillRect(pxX, 0, pxWidth, pxTopH);
        ctx.strokeRect(pxX, 0, pxWidth, pxTopH);

        // Bottom white rectangle
        ctx.fillRect(pxX, pxBotY, pxWidth, pxBotH);
        ctx.strokeRect(pxX, pxBotY, pxWidth, pxBotH);

        // Pixel caps
        ctx.fillStyle = '#E6E6E6';
        ctx.fillRect(pxX - 2, pxTopH - 10, pxWidth + 4, 10);
        ctx.fillRect(pxX - 2, pxBotY, pxWidth + 4, 10);
        ctx.fillStyle = '#FFFFFF';
    });
}

function drawPixelGrid() {
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.04)';
    ctx.lineWidth = 1;
    const gridSize = 40;

    const startX = Math.floor(cameraX / gridSize) * gridSize;
    const endX = startX + canvas.width + gridSize;

    for (let x = startX; x < endX; x += gridSize) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, canvas.height);
        ctx.stroke();
    }
    for (let y = 0; y < canvas.height; y += gridSize) {
        ctx.beginPath();
        ctx.moveTo(startX, y);
        ctx.lineTo(endX, y);
        ctx.stroke();
    }
}

function triggerGameOver(reason) {
    gameState = 'GAMEOVER';

    if (score > bestScore) {
        bestScore = score;
        localStorage.setItem('gololi_best_score', bestScore);
    }

    finalScore.innerText = score;
    finalBestScore.innerText = bestScore;
    menuBestScore.innerText = bestScore;
    gameOverReason.innerText = reason;

    gameHUD.classList.add('hidden');
    gameOverScreen.classList.remove('hidden');
}
