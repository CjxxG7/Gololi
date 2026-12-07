let canvas, ctx;
let gameState = 'START';
let score = 0;
let bestScore = parseInt(localStorage.getItem('gololi_best_score') || '0', 10);

// Fixed virtual height keeps scale consistent across mobile and desktop screens
const VIRTUAL_HEIGHT = 720;
let virtualWidth = 1280;
let viewScale = 1;

let tiltX = 0;
let tiltY = 0;
let cameraX = 0;

const ball = {
    x: 260,
    y: VIRTUAL_HEIGHT / 2,
    vx: 0,
    vy: 0,
    radius: 26,
    innerRadius: 9,
    friction: 0.985,
    accelMultiplier: 0.65
};

let obstacles = [];
const gapHeight = 230;
const obstacleSpacing = 440;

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

window.onload = function () {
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

    requestAnimationFrame(gameLoop);
};

function resizeCanvas() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cssWidth = window.innerWidth;
    const cssHeight = window.innerHeight;

    canvas.width = Math.max(1, Math.floor(cssWidth * dpr));
    canvas.height = Math.max(1, Math.floor(cssHeight * dpr));

    viewScale = canvas.height / VIRTUAL_HEIGHT;
    virtualWidth = canvas.width / viewScale;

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
    let beta = event.beta || 0;
    let gamma = event.gamma || 0;

    if (window.innerWidth > window.innerHeight) {
        tiltX = gamma / 15;
        tiltY = (beta - 25) / 15;
    } else {
        tiltX = gamma / 15;
        tiltY = beta / 15;
    }
}

function generateInitialCourse() {
    obstacles = [];
    const startX = 680;
    for (let i = 0; i < 60; i++) {
        const minH = 80;
        const maxH = VIRTUAL_HEIGHT - gapHeight - minH;
        const topH = Math.floor(Math.random() * (maxH - minH + 1)) + minH;

        obstacles.push({
            x: startX + (i * obstacleSpacing),
            width: 96,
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

    // Marble starts completely still
    ball.x = 260;
    ball.y = VIRTUAL_HEIGHT / 2;
    ball.vx = 0;
    ball.vy = 0;
    tiltX = 0;
    tiltY = 0;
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
    ctx.save();
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.scale(viewScale, viewScale);

    if (gameState === 'PLAYING') {
        updatePhysics();
        drawWorld();
    } else {
        drawPixelGrid();
    }

    ctx.restore();
    requestAnimationFrame(gameLoop);
}

function updatePhysics() {
    ball.vx += tiltX * ball.accelMultiplier;
    ball.vy += tiltY * ball.accelMultiplier;

    ball.vx *= ball.friction;
    ball.vy *= ball.friction;

    ball.x += ball.vx;
    ball.y += ball.vy;

    if (ball.x - cameraX > virtualWidth * 0.4) {
        cameraX = ball.x - virtualWidth * 0.4;
    } else if (ball.x - cameraX < virtualWidth * 0.15 && cameraX > 0) {
        cameraX = Math.max(0, ball.x - virtualWidth * 0.15);
    }

    if (ball.y - ball.radius < 0 || ball.y + ball.radius > VIRTUAL_HEIGHT || (ball.x - ball.radius < cameraX - 60)) {
        triggerGameOver("Fell off the screen boundary!");
        return;
    }

    for (let obs of obstacles) {
        if (checkBallObstacleCollision(ball, obs)) {
            triggerGameOver("Hit an obstacle wall!");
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
    if (circleRectCollision(b.x, b.y, b.radius, obs.x, obs.bottomY, obs.width, VIRTUAL_HEIGHT - obs.bottomY)) return true;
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
    ctx.shadowBlur = 16;

    ctx.fillStyle = '#FF3355';
    ctx.beginPath();
    ctx.arc(Math.round(ball.x), Math.round(ball.y), ball.radius, 0, Math.PI * 2);
    ctx.fill();

    ctx.shadowBlur = 0;
    ctx.fillStyle = '#B30024';
    ctx.beginPath();
    ctx.arc(Math.round(ball.x) + 4, Math.round(ball.y) + 4, ball.radius - 5, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(Math.round(ball.x) - 4, Math.round(ball.y) - 4, ball.innerRadius, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
}

function drawObstacles() {
    ctx.fillStyle = '#FFFFFF';
    ctx.strokeStyle = '#DDDDDD';
    ctx.lineWidth = 4;

    obstacles.forEach(obs => {
        const pxX = Math.round(obs.x);
        const pxWidth = Math.round(obs.width);
        const pxTopH = Math.round(obs.topHeight);
        const pxBotY = Math.round(obs.bottomY);
        const pxBotH = Math.round(VIRTUAL_HEIGHT - obs.bottomY);

        ctx.fillRect(pxX, 0, pxWidth, pxTopH);
        ctx.strokeRect(pxX, 0, pxWidth, pxTopH);

        ctx.fillRect(pxX, pxBotY, pxWidth, pxBotH);
        ctx.strokeRect(pxX, pxBotY, pxWidth, pxBotH);

        ctx.fillStyle = '#E6E6E6';
        ctx.fillRect(pxX - 4, pxTopH - 18, pxWidth + 8, 18);
        ctx.fillRect(pxX - 4, pxBotY, pxWidth + 8, 18);
        ctx.fillStyle = '#FFFFFF';
    });
}

function drawPixelGrid() {
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.05)';
    ctx.lineWidth = 1;
    const gridSize = 64;

    const startX = Math.floor(cameraX / gridSize) * gridSize;
    const endX = startX + virtualWidth + gridSize;

    for (let x = startX; x < endX; x += gridSize) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, VIRTUAL_HEIGHT);
        ctx.stroke();
    }
    for (let y = 0; y < VIRTUAL_HEIGHT; y += gridSize) {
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