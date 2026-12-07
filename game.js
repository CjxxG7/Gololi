"use strict";

/* =================================
   GOLOLI GAME ENGINE
================================= */

const canvas = document.getElementById("gameCanvas");
const ctx = canvas.getContext("2d");

const $ = id => document.getElementById(id);

let gameState = "START";

let screenWidth = 0;
let screenHeight = 0;
let dpr = 1;

const WORLD_HEIGHT = 720;

let worldWidth = 1280;
let cameraX = 0;

let score = 0;

let bestScore = 0;

try {
    bestScore = Number(
        localStorage.getItem("gololi_best_score") || 0
    );
} catch (e) {
    bestScore = 0;
}

$("bestDisplay").textContent = bestScore;
$("menuBest").textContent = bestScore;

/* =================================
   PHYSICS SETTINGS
================================= */

const physics = {
    acceleration: 950,
    friction: 2.2,
    maxSpeed: 650,
    deadZone: 2.5,
    maxTilt: 25,
    sensitivity: 1.0
};

const ball = {
    x: 260,
    y: WORLD_HEIGHT / 2,

    vx: 0,
    vy: 0,

    radius: 24,

    // Forward movement is world X.
    // Side movement is world Y.
};

/* =================================
   SENSOR SYSTEM
================================= */

let sensorAvailable = false;
let sensorListening = false;

let sensorX = 0;
let sensorY = 0;

let neutralX = 0;
let neutralY = 0;

let calibrationSamples = [];
let calibrationTime = 0;
let calibrating = false;

let currentTiltX = 0;
let currentTiltY = 0;

function getScreenAngle() {

    if (screen.orientation &&
        typeof screen.orientation.angle === "number") {
        return screen.orientation.angle;
    }

    return window.orientation || 0;
}

function convertSensorAxes(beta, gamma) {

    const angle = getScreenAngle();
    const radians = angle * Math.PI / 180;

    // Convert device axes into screen-relative axes.
    const x = gamma * Math.cos(radians)
             + beta * Math.sin(radians);

    const y = -gamma * Math.sin(radians)
             + beta * Math.cos(radians);

    return { x, y };
}

function handleOrientation(event) {

    if (event.beta === null || event.gamma === null) {
        return;
    }

    const axes = convertSensorAxes(
        event.beta,
        event.gamma
    );

    sensorX = axes.x;
    sensorY = axes.y;

    sensorAvailable = true;

    if (calibrating) {

        calibrationSamples.push({
            x: sensorX,
            y: sensorY
        });

        const elapsed = performance.now() - calibrationTime;

        if (elapsed >= 700) {

            const samples = calibrationSamples;

            neutralX = samples.reduce(
                (sum, p) => sum + p.x, 0
            ) / samples.length;

            neutralY = samples.reduce(
                (sum, p) => sum + p.y, 0
            ) / samples.length;

            calibrating = false;

            calibrationSamples = [];

            currentTiltX = 0;
            currentTiltY = 0;

            $("sensorStatus").textContent =
                "TILT YOUR PHONE TO MOVE";
        }
    }
}

function startSensor() {

    if (sensorListening) {
        return Promise.resolve(true);
    }

    return new Promise(async resolve => {

        if (!("DeviceOrientationEvent" in window)) {
            resolve(false);
            return;
        }

        try {

            if (typeof DeviceOrientationEvent.requestPermission === "function") {

                const permission =
                    await DeviceOrientationEvent.requestPermission();

                if (permission !== "granted") {
                    resolve(false);
                    return;
                }
            }

            window.addEventListener(
                "deviceorientation",
                handleOrientation,
                true
            );

            sensorListening = true;

            // Wait briefly for the first sensor reading.
            setTimeout(() => {
                resolve(sensorAvailable);
            }, 500);

        } catch (error) {

            console.error("Sensor error:", error);
            resolve(false);
        }
    });
}

/* =================================
   CALIBRATION
================================= */

function startCalibration() {

    calibrationSamples = [];
    calibrationTime = performance.now();

    calibrating = true;

    currentTiltX = 0;
    currentTiltY = 0;

    $("sensorStatus").textContent =
        "KEEP PHONE STILL - CALIBRATING...";
}

function getDeadZone(value) {

    const absolute = Math.abs(value);

    if (absolute < physics.deadZone) {
        return 0;
    }

    const adjusted = absolute - physics.deadZone;

    return Math.sign(value) *
        Math.min(adjusted / physics.maxTilt, 1);
}

/* =================================
   COURSE GENERATION
================================= */

let obstacles = [];

const GAP_HEIGHT = 260;
const OBSTACLE_WIDTH = 85;
const OBSTACLE_SPACING = 420;

function generateObstacle(x) {

    const margin = 55;

    const available =
        WORLD_HEIGHT - GAP_HEIGHT - margin * 2;

    const topHeight =
        margin + Math.random() * available;

    return {
        x: x,
        width: OBSTACLE_WIDTH,
        topHeight: topHeight,
        bottomY: topHeight + GAP_HEIGHT,
        passed: false
    };
}

function generateCourse() {

    obstacles = [];

    for (let i = 0; i < 10; i++) {

        obstacles.push(
            generateObstacle(680 + i * OBSTACLE_SPACING)
        );
    }
}

function maintainCourse() {

    const last = obstacles[obstacles.length - 1];

    if (!last) return;

    if (last.x < ball.x + worldWidth * 2) {

        obstacles.push(
            generateObstacle(last.x + OBSTACLE_SPACING)
        );
    }

    // Remove obstacles far behind the camera.
    obstacles = obstacles.filter(
        obs => obs.x + obs.width > cameraX - 300
    );
}

/* =================================
   START GAME
================================= */

async function startGame() {

    if (window.innerHeight > window.innerWidth) {

        $("orientationScreen").classList.remove("hidden");
        return;
    }

    $("orientationScreen").classList.add("hidden");

    // Ask the browser to lock landscape when supported.
    if (screen.orientation &&
        screen.orientation.lock) {

        try {
            await screen.orientation.lock("landscape");
        } catch (error) {
            console.log("Orientation lock unavailable.");
        }
    }

    $("startScreen").classList.add("hidden");
    $("gameOverScreen").classList.add("hidden");
    $("howScreen").classList.add("hidden");

    $("hud").classList.remove("hidden");
    $("sensorStatus").classList.remove("hidden");

    ball.x = 260;
    ball.y = WORLD_HEIGHT / 2;

    ball.vx = 0;
    ball.vy = 0;

    cameraX = 0;

    score = 0;

    $("scoreDisplay").textContent = "0";

    generateCourse();

    gameState = "PLAYING";

    const ready = await startSensor();

    if (!ready) {

        triggerGameOver(
            "Motion sensors are unavailable. Please use a supported mobile browser and allow sensor access."
        );

        return;
    }

    startCalibration();
}

/* =================================
   PHYSICS ENGINE
================================= */

function updatePhysics(dt) {

    if (calibrating || !sensorAvailable) {
        return;
    }

    // Sensor displacement relative to calibrated position.
    const rawX = sensorX - neutralX;
    const rawY = sensorY - neutralY;

    const normalizedX = getDeadZone(rawX);
    const normalizedY = getDeadZone(rawY);

    /*
       Forward control = X.
       Side control = Y.

       If your device reports a reversed axis,
       change the sign of that axis here.
    */

    const targetX =
        normalizedX * physics.sensitivity;

    const targetY =
        normalizedY * physics.sensitivity;

    // Smooth sensor input.
    const smoothing = 1 - Math.exp(-10 * dt);

    currentTiltX +=
        (targetX - currentTiltX) * smoothing;

    currentTiltY +=
        (targetY - currentTiltY) * smoothing;

    // Apply acceleration from tilt.
    ball.vx +=
        currentTiltX * physics.acceleration * dt;

    ball.vy +=
        currentTiltY * physics.acceleration * dt;

    // Frame-rate independent friction.
    const frictionFactor =
        Math.exp(-physics.friction * dt);

    ball.vx *= frictionFactor;
    ball.vy *= frictionFactor;

    // Limit speed.
    ball.vx = Math.max(
        -physics.maxSpeed,
        Math.min(physics.maxSpeed, ball.vx)
    );

    ball.vy = Math.max(
        -physics.maxSpeed,
        Math.min(physics.maxSpeed, ball.vy)
    );

    // Move marble.
    ball.x += ball.vx * dt;
    ball.y += ball.vy * dt;

    // Camera follows marble.
    const targetCamera =
        Math.max(0, ball.x - worldWidth * 0.38);

    cameraX +=
        (targetCamera - cameraX) *
        (1 - Math.exp(-4 * dt));

    maintainCourse();

    // Fall detection.
    if (
        ball.y - ball.radius < 0 ||
        ball.y + ball.radius > WORLD_HEIGHT
    ) {

        triggerGameOver("You fell off the track!");
        return;
    }

    // Obstacle collision and scoring.
    for (const obs of obstacles) {

        if (checkCollision(ball, obs)) {

            triggerGameOver("You hit an obstacle!");
            return;
        }

        if (
            !obs.passed &&
            ball.x > obs.x + obs.width
        ) {

            obs.passed = true;

            score++;

            $("scoreDisplay").textContent = score;
        }
    }
}

/* =================================
   COLLISION DETECTION
================================= */

function circleRectCollision(
    cx, cy, radius,
    rx, ry, rw, rh
) {

    const closestX = Math.max(
        rx,
        Math.min(cx, rx + rw)
    );

    const closestY = Math.max(
        ry,
        Math.min(cy, ry + rh)
    );

    const dx = cx - closestX;
    const dy = cy - closestY;

    return dx * dx + dy * dy < radius * radius;
}

function checkCollision(b, obs) {

    const topCollision = circleRectCollision(
        b.x, b.y, b.radius,
        obs.x, 0,
        obs.width, obs.topHeight
    );

    const bottomCollision = circleRectCollision(
        b.x, b.y, b.radius,
        obs.x, obs.bottomY,
        obs.width,
        WORLD_HEIGHT - obs.bottomY
    );

    return topCollision || bottomCollision;
}

/* =================================
   DRAWING
================================= */

function drawBackground() {

    ctx.fillStyle = "#000000";

    ctx.fillRect(
        cameraX,
        0,
        worldWidth + 100,
        WORLD_HEIGHT
    );

    ctx.strokeStyle = "rgba(255,255,255,0.045)";
    ctx.lineWidth = 1;

    const gridSize = 64;

    const startX =
        Math.floor(cameraX / gridSize) * gridSize;

    for (
        let x = startX;
        x < cameraX + worldWidth + gridSize;
        x += gridSize
    ) {

        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, WORLD_HEIGHT);
        ctx.stroke();
    }

    for (
        let y = 0;
        y <= WORLD_HEIGHT;
        y += gridSize
    ) {

        ctx.beginPath();
        ctx.moveTo(startX, y);
        ctx.lineTo(cameraX + worldWidth + gridSize, y);
        ctx.stroke();
    }
}

function drawObstacles() {

    obstacles.forEach(obs => {

        ctx.fillStyle = "#FFFFFF";
        ctx.strokeStyle = "#D5D5D5";
        ctx.lineWidth = 3;

        // Top wall.
        ctx.fillRect(
            obs.x, 0,
            obs.width, obs.topHeight
        );

        ctx.strokeRect(
            obs.x, 0,
            obs.width, obs.topHeight
        );

        // Bottom wall.
        ctx.fillRect(
            obs.x,
            obs.bottomY,
            obs.width,
            WORLD_HEIGHT - obs.bottomY
        );

        ctx.strokeRect(
            obs.x,
            obs.bottomY,
            obs.width,
            WORLD_HEIGHT - obs.bottomY
        );

        // Pixel-style wall caps.
        ctx.fillStyle = "#CCCCCC";

        ctx.fillRect(
            obs.x - 4,
            obs.topHeight - 14,
            obs.width + 8,
            14
        );

        ctx.fillRect(
            obs.x - 4,
            obs.bottomY,
            obs.width + 8,
            14
        );
    });
}

function drawBall() {

    ctx.save();

    // Outer glow.
    ctx.shadowColor = "#FF3355";
    ctx.shadowBlur = 18;

    ctx.fillStyle = "#FF3355";

    ctx.beginPath();

    ctx.arc(
        ball.x,
        ball.y,
        ball.radius,
        0,
        Math.PI * 2
    );

    ctx.fill();

    ctx.shadowBlur = 0;

    // Dark red shading.
    ctx.fillStyle = "#B30024";

    ctx.beginPath();

    ctx.arc(
        ball.x + 5,
        ball.y + 5,
        ball.radius - 5,
        0,
        Math.PI * 2
    );

    ctx.fill();

    // Highlight.
    ctx.fillStyle = "#FFFFFF";

    ctx.beginPath();

    ctx.arc(
        ball.x - 7,
        ball.y - 8,
        7,
        0,
        Math.PI * 2
    );

    ctx.fill();

    ctx.restore();
}

function drawWorld() {

    ctx.save();

    ctx.translate(-cameraX, 0);

    drawBackground();
    drawObstacles();
    drawBall();

    ctx.restore();
}

/* =================================
   RESIZE AND RESPONSIVE CANVAS
================================= */

function resizeCanvas() {

    const rect = canvas.getBoundingClientRect();

    screenWidth = rect.width;
    screenHeight = rect.height;

    dpr = Math.min(
        window.devicePixelRatio || 1,
        2
    );

    canvas.width = Math.round(screenWidth * dpr);
    canvas.height = Math.round(screenHeight * dpr);

    // Maintain the game world aspect ratio.
    worldWidth =
        WORLD_HEIGHT * screenWidth / screenHeight;

    checkOrientation();
}

function checkOrientation() {

    const portrait =
        window.innerHeight > window.innerWidth;

    if (
        portrait &&
        (gameState === "PLAYING" ||
         gameState === "START")
    ) {

        $("orientationScreen").classList.remove("hidden");

    } else {

        $("orientationScreen").classList.add("hidden");
    }
}

window.addEventListener("resize", resizeCanvas);

window.addEventListener("orientationchange", () => {
    setTimeout(resizeCanvas, 200);
});

if (screen.orientation) {
    screen.orientation.addEventListener?.(
        "change",
        () => setTimeout(resizeCanvas, 200)
    );
}

/* =================================
   GAME OVER
================================= */

function triggerGameOver(reason) {

    if (gameState !== "PLAYING") return;

    gameState = "GAME_OVER";

    if (score > bestScore) {

        bestScore = score;

        try {
            localStorage.setItem(
                "gololi_best_score",
                bestScore
            );
        } catch (e) {
            console.warn("Could not save best score.");
        }
    }

    $("finalScore").textContent = score;
    $("finalBest").textContent = bestScore;

    $("menuBest").textContent = bestScore;
    $("bestDisplay").textContent = bestScore;

    $("gameOverReason").textContent = reason;

    $("hud").classList.add("hidden");
    $("sensorStatus").classList.add("hidden");

    $("gameOverScreen").classList.remove("hidden");
}

/* =================================
   GAME LOOP
================================= */

let previousTime = 0;

function gameLoop(timestamp) {

    if (!previousTime) {
        previousTime = timestamp;
    }

    // Delta time, limited to avoid huge jumps after tab suspension.
    const dt = Math.min(
        (timestamp - previousTime) / 1000,
        0.033
    );

    previousTime = timestamp;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    ctx.clearRect(
        0, 0,
        screenWidth,
        screenHeight
    );

    if (gameState === "PLAYING") {

        updatePhysics(dt);

        // Fit the virtual world into the screen.
        const scale = screenHeight / WORLD_HEIGHT;

        ctx.save();

        ctx.scale(scale, scale);

        drawWorld();

        ctx.restore();

    } else {

        ctx.fillStyle = "#000000";

        ctx.fillRect(
            0, 0,
            screenWidth,
            screenHeight
        );
    }

    requestAnimationFrame(gameLoop);
}

/* =================================
   BUTTON EVENTS
================================= */

$("playButton").addEventListener(
    "click",
    startGame
);

$("howButton").addEventListener(
    "click",
    () => $("howScreen").classList.remove("hidden")
);

$("closeHow").addEventListener(
    "click",
    () => $("howScreen").classList.add("hidden")
);

$("retryButton").addEventListener(
    "click",
    startGame
);

$("menuButton").addEventListener(
    "click",
    () => {

        gameState = "START";

        $("gameOverScreen").classList.add("hidden");
        $("hud").classList.add("hidden");
        $("sensorStatus").classList.add("hidden");

        $("startScreen").classList.remove("hidden");

        checkOrientation();
    }
);

/* =================================
   INITIALIZE
================================= */

resizeCanvas();

requestAnimationFrame(gameLoop);