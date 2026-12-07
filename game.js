/**
 * GOLOLI GAME ENGINE - PURE GYRO/ACCELEROMETER TILT PHYSICS
 * Ball rests still at start and moves ONLY when the player tilts the phone!
 */

let canvas, ctx;
let gameState = 'START'; // 'START', 'PLAYING', 'GAMEOVER'
let score = 0;
let bestScore = parseInt(localStorage.getItem('gololi_best_score') || '0', 10);

// Sensor tilt angles
let tiltX = 0; 
let tiltY = 0; 

// World camera / course position
let cameraX = 0;

// Ball physical object
const ball = {
    x: 100,
    y: 150,
    vx: 0,
    vy: 0,
    radius: 15,
    innerRadius: 6,
    friction: 0.985, // Very slippery floor friction
    accelMultiplier: 0.35
};

// Static world obstacles (obstacles stay fixed in space; player drives through them)
let obstacles = [];
const gapHeight = 130;
const obstacleSpacing = 280;

// UI references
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
    window.addEventListener('orientationchange', checkOrientation);

    menuBestScore.innerText = bestScore;

    btnPlay.addEventListener('click', startGame);
    btnHowToPlay.addEventListener('click', () => howToModal.classList.remove('hidden'));
    btnCloseModal.addEventListener('click', () => howToModal.classList.add('hidden'));
    btnTryAgain.addEventListener('click', startGame);

    setupTiltSensors();
    checkOrientation();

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

function setupTiltSensors() {
    if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
        btnPlay.addEventListener('click', async () => {
            try {
                const permissionState = await DeviceOrientationEvent.requestPermission();
                if (permissionState === 'granted') {
                    window.addEventListener('deviceorientation', handleOrientation);
                }
            } catch (e) {
                console.warn("Sensor permission request failed:", e);
            }
        }, { once: true });
    } else {
        window.addEventListener('deviceorientation', handleOrientation);
    }
}

function handleOrientation(event) {
    let b = event.beta || 0; 
    let g = event.gamma || 0;

    // In landscape mode: 
    // Inclinating front/back (beta) moves up/down or back/forward
    // Inclinating left/right (gamma) rolls left/right
    if (window.innerWidth > window.innerHeight) {
        tiltX = g / 20;               // Left/Right tilt
        tiltY = (b - 30) / 20;        // Front/Back tilt (offsetting normal holding posture)
    } else {
        tiltX = g / 20;
        tiltY = b / 20;
    }
}

function generateInitialCourse() {
    obstacles = [];
    let startX = 400;
    for (let i = 0; i < 50; i++) {
        const minH = 60;
        const maxH = canvas.height - gapHeight - minH;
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

    // Place ball AT REST near starting area
    ball.x = 150;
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
    // Ball acceleration ONLY comes from phone tilt (No automatic forces!)
    ball.vx += tiltX * ball.accelMultiplier;
    ball.vy += tiltY * ball.accelMultiplier;

    // Apply low friction (slippery floor)
    ball.vx *= ball.friction;
    ball.vy *= ball.friction;

    // Update Ball coordinates
    ball.x += ball.vx;
    ball.y += ball.vy;

    // Smooth horizontal scrolling camera follows ball progress
    if (ball.x - cameraX > canvas.width * 0.4) {
        cameraX = ball.x - canvas.width * 0.4;
    } else if (ball.x - cameraX < canvas.width * 0.15 && cameraX > 0) {
        cameraX = Math.max(0, ball.x - canvas.width * 0.15);
    }

    // Boundary collision check (Fell off top/bottom screen edges or went too far back)
    if (ball.y - ball.radius < 0 || ball.y + ball.radius > canvas.height || (ball.x - ball.radius < cameraX - 50)) {
        triggerGameOver("Umedondoka nje ya sakafu au skrini!");
        return;
    }

    // Check collision with obstacles & calculate score
    for (let obs of obstacles) {
        if (checkBallObstacleCollision(ball, obs)) {
            triggerGameOver("Umegonga kihunzi!");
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
    // Top pipe box
    if (circleRectCollision(b.x, b.y, b.radius, obs.x, 0, obs.width, obs.topHeight)) {
        return true;
    }
    // Bottom pipe box
    if (circleRectCollision(b.x, b.y, b.radius, obs.x, obs.bottomY, obs.width, canvas.height - obs.bottomY)) {
        return true;
    }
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

    // Red glow
    ctx.shadowColor = '#FF0055';
    ctx.shadowBlur = 10;

    // Outer Red Marble Body
    ctx.fillStyle = '#FF3355';
    ctx.beginPath();
    ctx.arc(Math.round(ball.x), Math.round(ball.y), ball.radius, 0, Math.PI * 2);
    ctx.fill();

    // Pixel Art Shadow
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#B30024';
    ctx.beginPath();
    ctx.arc(Math.round(ball.x) + 2, Math.round(ball.y) + 2, ball.radius - 3, 0, Math.PI * 2);
    ctx.fill();

    // Inner White Center Dot (Matches your exact spec)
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

        // Draw Top White Obstacle
        ctx.fillRect(pxX, 0, pxWidth, pxTopH);
        ctx.strokeRect(pxX, 0, pxWidth, pxTopH);

        // Draw Bottom White Obstacle
        ctx.fillRect(pxX, pxBotY, pxWidth, pxBotH);
        ctx.strokeRect(pxX, pxBotY, pxWidth, pxBotH);

        // Pixel Border Highlights
        ctx.fillStyle = '#E6E6E6';
        ctx.fillRect(pxX - 3, pxTopH - 12, pxWidth + 6, 12);
        ctx.fillRect(pxX - 3, pxBotY, pxWidth + 6, 12);
        ctx.fillStyle = '#FFFFFF';
    });
}

function drawPixelGrid() {
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.05)';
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
