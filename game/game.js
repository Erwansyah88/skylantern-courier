"use strict";
/* ============================================================
   SKYLANTERN COURIER — Dawn Over the Archipelago
   A complete offline flight game in one canvas.

   You fly a little mail plane at dawn. Thread the golden
   lantern rings strung over the islands, mind your fuel and
   the gusty crosswind, then land on the Lantern Island strip.
   Every ring you thread lights one more lantern on the island.

   Controls
     W / S ....... throttle up / down
     Left/Right .. bank (turn)
     Up/Down ..... climb / dive
     Shift ....... boost          Space ... air-brake
     Mouse ....... gentle steer   P ....... pause
     M ........... sound on/off   R ....... restart

   Screenshot scenes (deterministic poses, used for the
   entry screenshots; harmless in normal play):
     ?scene=ring | runway | climb | dusk
   ============================================================ */

const canvas = document.getElementById("sky");
const ctx = canvas.getContext("2d");
const W = canvas.width;
const H = canvas.height;
const titleCard = document.getElementById("title-card");
const endCard = document.getElementById("end-card");
const endTitle = document.getElementById("end-title");
const endDetail = document.getElementById("end-detail");
const toast = document.getElementById("toast");
const params = new URLSearchParams(location.search);
const SCENE = params.get("scene") || "";

/* ---------- small helpers ---------- */

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/* Deterministic pseudo-random stream so the archipelago is
   the same on every visit (and in every screenshot). */
let seed = 20261219;
function rnd() {
  seed = (seed * 1103515245 + 12345) % 2147483648;
  return seed / 2147483648;
}
function rr(lo, hi) {
  return lo + rnd() * (hi - lo);
}

/* ---------- the world ---------- */
/* World units are metres. x east, y north, alt up.
   Heading 0 = north, growing clockwise (compass style). */

const RUNWAY = {
  x: 0,
  y: 2600,
  heading: 0,          // strip runs south -> north
  length: 620,
  width: 46,
};

const islands = [];
const palms = [];
const houses = [];
const clouds = [];
const birds = [];
const stars = [];

function buildWorld() {
  seed = 20261219;
  islands.length = 0;
  palms.length = 0;
  houses.length = 0;
  clouds.length = 0;
  birds.length = 0;
  stars.length = 0;

  // Lantern Island itself, under the runway.
  islands.push({ x: 0, y: 2600, rx: 520, ry: 900, hue: 0, peak: 26 });
  // A necklace of islands curving away to the east and west.
  const spots = [
    [-1500, 1500, 620, 420], [1400, 1700, 700, 460],
    [-2600, 2900, 820, 520], [2500, 3200, 900, 560],
    [-900, 4300, 760, 500], [1200, 4700, 840, 540],
    [-3400, 800, 700, 440], [3600, 900, 760, 480],
    [0, 6200, 1100, 640], [-2200, 5600, 800, 500],
    [2400, 5900, 860, 520], [-4200, 4200, 900, 560],
    [4400, 4500, 940, 580], [600, -600, 680, 430],
    [-1800, -900, 760, 470], [2200, -700, 720, 450],
  ];
  for (const [x, y, rx, ry] of spots) {
    islands.push({ x, y, rx, ry, hue: rr(-14, 14), peak: rr(40, 130) });
  }
  // Palms and little lantern houses scattered on the islands.
  for (const isl of islands) {
    const nPalms = Math.round(isl.rx / 55);
    for (let i = 0; i < nPalms; i++) {
      const a = rr(0, Math.PI * 2);
      const d = Math.sqrt(rnd()) * 0.82;
      palms.push({
        x: isl.x + Math.cos(a) * isl.rx * d,
        y: isl.y + Math.sin(a) * isl.ry * d,
        s: rr(0.7, 1.35),
        lean: rr(-0.22, 0.22),
      });
    }
    const nHouses = Math.round(isl.rx / 150);
    for (let i = 0; i < nHouses; i++) {
      const a = rr(0, Math.PI * 2);
      const d = Math.sqrt(rnd()) * 0.62;
      houses.push({
        x: isl.x + Math.cos(a) * isl.rx * d,
        y: isl.y + Math.sin(a) * isl.ry * d,
        s: rr(0.8, 1.3),
        warm: rr(0.55, 1),
      });
    }
  }
  for (let i = 0; i < 46; i++) {
    clouds.push({
      x: rr(-5200, 5200),
      y: rr(-1600, 7600),
      alt: rr(330, 620),
      s: rr(0.7, 2.1),
      drift: rr(1.5, 4.5),
    });
  }
  for (let i = 0; i < 7; i++) {
    birds.push({
      x: rr(-1800, 1800),
      y: rr(600, 4200),
      alt: rr(140, 300),
      phase: rr(0, Math.PI * 2),
      speed: rr(9, 15),
    });
  }
  for (let i = 0; i < 130; i++) {
    stars.push({ x: rnd() * W, y: rnd() * H * 0.42, s: rr(0.6, 1.9), tw: rr(0, 6) });
  }
}

/* The lantern-ring course: a gentle S over the water that
   finishes lined up with the runway. */
function buildCourse() {
  const pts = [
    [0, 500, 150], [420, 1050, 175], [950, 1500, 205],
    [760, 2050, 230], [120, 2350, 215], [-620, 2150, 190],
    [-980, 1650, 165], [-560, 1250, 145], [0, 1500, 130],
    [0, 2050, 105],
  ];
  return pts.map(([x, y, alt], i) => ({
    x, y, alt,
    radius: 34,
    done: false,
    index: i,
    pulse: rr(0, Math.PI * 2),
  }));
}

/* ---------- game state ---------- */

const G = {
  mode: "title",        // title | flying | paused | ended
  time: 0,
  plane: null,
  rings: [],
  score: 0,
  lanterns: 0,
  message: "",
  messageUntil: 0,
  shake: 0,
  trail: [],
  sparks: [],
  wind: 0,
  best: Number(localStorage.getItem("skylantern-best") || 0),
};

function freshPlane() {
  return {
    x: 0,
    y: -350,
    alt: 150,
    heading: 0,
    pitch: 0,           // radians, + climb
    roll: 0,            // radians, + bank right
    speed: 52,          // m/s
    throttle: 0.62,
    fuel: 100,
    vsi: 0,
    stalled: false,
  };
}

function resetFlight() {
  buildWorld();
  G.plane = freshPlane();
  G.rings = buildCourse();
  G.score = 0;
  G.lanterns = 0;
  G.time = 0;
  G.trail = [];
  G.sparks = [];
  G.shake = 0;
}

function say(text, seconds = 2.6) {
  toast.textContent = text;
  toast.classList.add("show");
  G.messageUntil = G.time + seconds;
}

/* ---------- sound (all synthesised, no files) ---------- */

const AudioBox = {
  ctx: null,
  engine: null,
  engineGain: null,
  windGain: null,
  muted: false,

  start() {
    if (this.ctx) {
      if (this.ctx.state === "suspended") this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    const c = this.ctx;

    // Little puttering engine: two detuned saws through a lowpass.
    this.engineGain = c.createGain();
    this.engineGain.gain.value = 0.0;
    const filter = c.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 420;
    this.engine = c.createOscillator();
    this.engine.type = "sawtooth";
    this.engine.frequency.value = 72;
    const sub = c.createOscillator();
    sub.type = "square";
    sub.frequency.value = 36;
    const subGain = c.createGain();
    subGain.gain.value = 0.5;
    this.engine.connect(filter);
    sub.connect(subGain);
    subGain.connect(filter);
    filter.connect(this.engineGain);
    this.engineGain.connect(c.destination);
    this.engine.start();
    sub.start();
    this.sub = sub;

    // Wind: filtered noise whose gain follows airspeed.
    const len = c.sampleRate * 2;
    const buffer = c.createBuffer(1, len, c.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const noise = c.createBufferSource();
    noise.buffer = buffer;
    noise.loop = true;
    const band = c.createBiquadFilter();
    band.type = "bandpass";
    band.frequency.value = 700;
    band.Q.value = 0.6;
    this.windGain = c.createGain();
    this.windGain.gain.value = 0.0;
    noise.connect(band);
    band.connect(this.windGain);
    this.windGain.connect(c.destination);
    noise.start();
  },

  update(speed, throttle) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const rpm = 58 + throttle * 64 + speed * 0.22;
    this.engine.frequency.setTargetAtTime(rpm, t, 0.08);
    this.sub.frequency.setTargetAtTime(rpm / 2, t, 0.08);
    this.engineGain.gain.setTargetAtTime(0.035 + throttle * 0.045, t, 0.1);
    this.windGain.gain.setTargetAtTime(clamp((speed - 30) / 900, 0, 0.09), t, 0.15);
  },

  silence() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.engineGain.gain.setTargetAtTime(0, t, 0.1);
    this.windGain.gain.setTargetAtTime(0, t, 0.1);
  },

  chime(step = 0) {
    if (!this.ctx || this.muted) return;
    const c = this.ctx;
    const notes = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5];
    const base = notes[clamp(step, 0, notes.length - 1)];
    for (const [mult, gain, delay] of [[1, 0.16, 0], [2, 0.07, 0.02], [3, 0.03, 0.05]]) {
      const osc = c.createOscillator();
      const g = c.createGain();
      osc.type = "sine";
      osc.frequency.value = base * mult;
      const t0 = c.currentTime + delay;
      g.gain.setValueAtTime(0, t0);
      g.gain.linearRampToValueAtTime(gain, t0 + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.1);
      osc.connect(g);
      g.connect(c.destination);
      osc.start(t0);
      osc.stop(t0 + 1.2);
    }
  },

  thud() {
    if (!this.ctx || this.muted) return;
    const c = this.ctx;
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(120, c.currentTime);
    osc.frequency.exponentialRampToValueAtTime(38, c.currentTime + 0.35);
    g.gain.setValueAtTime(0.3, c.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + 0.4);
    osc.connect(g);
    g.connect(c.destination);
    osc.start();
    osc.stop(c.currentTime + 0.45);
  },
};

/* ---------- input ---------- */

const keys = new Set();
const mouse = { x: 0.5, y: 0.5, active: false };

addEventListener("keydown", (e) => {
  const k = e.key.toLowerCase();
  if (["arrowup", "arrowdown", "arrowleft", "arrowright", " "].includes(k)) {
    e.preventDefault();
  }
  keys.add(k);
  if (k === "m") {
    AudioBox.muted = !AudioBox.muted;
    if (AudioBox.muted) AudioBox.silence();
    say(AudioBox.muted ? "Sound off" : "Sound on", 1.4);
  }
  if (k === "p" && (G.mode === "flying" || G.mode === "paused")) {
    G.mode = G.mode === "flying" ? "paused" : "flying";
    if (G.mode === "paused") AudioBox.silence();
    say(G.mode === "paused" ? "Paused — P to resume" : "Back in the air", 1.6);
  }
  if (k === "r" && G.mode !== "title") startFlight();
  if ((k === "enter" || k === " ") && G.mode === "title") startFlight();
});
addEventListener("keyup", (e) => keys.delete(e.key.toLowerCase()));
canvas.addEventListener("mousemove", (e) => {
  const r = canvas.getBoundingClientRect();
  mouse.x = (e.clientX - r.left) / r.width;
  mouse.y = (e.clientY - r.top) / r.height;
  mouse.active = true;
});
canvas.addEventListener("mouseleave", () => { mouse.active = false; });

function startFlight() {
  resetFlight();
  G.mode = "flying";
  titleCard.hidden = true;
  endCard.hidden = true;
  AudioBox.start();
  say("Thread the golden rings — then land on Lantern Island!", 3.4);
}
document.getElementById("start-button").addEventListener("click", startFlight);
document.getElementById("again-button").addEventListener("click", startFlight);

/* ---------- flight model ---------- */

function nextRing() {
  return G.rings.find((r) => !r.done) || null;
}

function update(dt) {
  const p = G.plane;
  G.time += dt;

  // Crosswind gusts that breathe in and out.
  G.wind = Math.sin(G.time * 0.23) * 4.5 + Math.sin(G.time * 0.71) * 2.0;

  // --- controls ---
  let rollTarget = 0;
  let pitchTarget = 0;
  if (keys.has("arrowleft") || keys.has("a")) rollTarget -= 0.85;
  if (keys.has("arrowright") || keys.has("d")) rollTarget += 0.85;
  if (keys.has("arrowup")) pitchTarget += 0.34;
  if (keys.has("arrowdown")) pitchTarget -= 0.38;
  if (mouse.active && rollTarget === 0 && pitchTarget === 0) {
    rollTarget = clamp((mouse.x - 0.5) * 1.7, -0.8, 0.8);
    pitchTarget = clamp((0.5 - mouse.y) * 0.62, -0.34, 0.34);
  }
  if (keys.has("w")) p.throttle = clamp(p.throttle + dt * 0.55, 0, 1);
  if (keys.has("s")) p.throttle = clamp(p.throttle - dt * 0.55, 0, 1);

  p.roll = lerp(p.roll, rollTarget, 1 - Math.pow(0.0018, dt));
  p.pitch = lerp(p.pitch, pitchTarget, 1 - Math.pow(0.004, dt));

  // --- energy: thrust, drag, gravity along the flight path ---
  const boost = keys.has("shift") && p.fuel > 0 ? 1.45 : 1;
  const brake = keys.has(" ") ? 0.55 : 1;
  const thrust = p.throttle * 26 * boost * (p.fuel > 0 ? 1 : 0);
  const drag = 0.0042 * p.speed * p.speed * (brake < 1 ? 2.1 : 1);
  const gravity = Math.sin(p.pitch) * 21;
  p.speed = clamp(p.speed + (thrust - drag - gravity) * dt, 12, 118);

  // Stall: too slow and the nose drops, lift fades.
  p.stalled = p.speed < 30;
  const lift = clamp(p.speed / 46, 0.25, 1.15);
  p.vsi = Math.sin(p.pitch) * p.speed * lift - (p.stalled ? 9 : 0);

  // Bank turns the plane; a stalled wing barely turns at all.
  const turnRate = Math.tan(p.roll) * 9.81 / Math.max(p.speed, 24);
  p.heading = wrapAngle(p.heading + turnRate * dt * lift);

  p.x += Math.sin(p.heading) * p.speed * dt + G.wind * dt * 0.55;
  p.y += Math.cos(p.heading) * p.speed * dt;
  p.alt += p.vsi * dt;

  // Fuel burns with throttle; boost drinks it.
  p.fuel = clamp(p.fuel - dt * (0.55 + p.throttle * 1.5) * (boost > 1 ? 2.2 : 1), 0, 100);
  if (p.fuel <= 0 && p.throttle > 0) {
    p.throttle = 0;
    say("Out of fuel — glide her home!", 3);
  }

  // Contrail ribbon.
  G.trail.push({ x: p.x, y: p.y, alt: p.alt - 1.5, age: 0 });
  if (G.trail.length > 90) G.trail.shift();
  for (const t of G.trail) t.age += dt;

  // Clouds drift, birds flap along.
  for (const c of clouds) {
    c.x += c.drift * dt;
    if (c.x > 5600) c.x = -5600;
  }
  for (const b of birds) {
    b.x += Math.sin(G.time * 0.3 + b.phase) * b.speed * dt;
    b.y += Math.cos(G.time * 0.23 + b.phase) * b.speed * 0.6 * dt;
  }
  for (const s of G.sparks) {
    s.age += dt;
    s.x += s.vx * dt;
    s.y += s.vy * dt;
    s.alt += s.vz * dt;
    s.vz -= 26 * dt;
  }
  G.sparks = G.sparks.filter((s) => s.age < 1.4);
  G.shake = Math.max(0, G.shake - dt * 2.2);
  if (G.time > G.messageUntil) toast.classList.remove("show");

  checkRings();
  checkGround();
  AudioBox.update(p.speed, p.throttle);
}

function checkRings() {
  const p = G.plane;
  const ring = nextRing();
  if (!ring) return;
  const dx = p.x - ring.x;
  const dy = p.y - ring.y;
  const dz = p.alt - ring.alt;
  const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
  if (dist < ring.radius) {
    ring.done = true;
    G.lanterns += 1;
    const centred = dist < ring.radius * 0.45;
    const points = centred ? 250 : 150;
    G.score += points;
    AudioBox.chime(G.lanterns - 1);
    burst(ring.x, ring.y, ring.alt, centred ? 46 : 30);
    const left = G.rings.filter((r) => !r.done).length;
    if (left === 0) {
      say("Every lantern lit! Line up on the runway and land ✈", 3.6);
    } else {
      say(
        (centred ? "Dead centre! +" : "Through the ring! +") +
          points + " · " + left + " ring" + (left === 1 ? "" : "s") + " to go",
        2.4,
      );
    }
  }
}

function burst(x, y, alt, n) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    const sp = 6 + Math.random() * 20;
    G.sparks.push({
      x, y, alt,
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp,
      vz: (Math.random() - 0.3) * 16,
      age: 0,
      hue: 32 + Math.random() * 22,
    });
  }
}

function islandHeightAt(x, y) {
  let h = 0;
  for (const isl of islands) {
    const dx = (x - isl.x) / isl.rx;
    const dy = (y - isl.y) / isl.ry;
    const d2 = dx * dx + dy * dy;
    if (d2 < 1) h = Math.max(h, isl.peak * (1 - d2) * (1 - d2));
  }
  return h;
}

function checkGround() {
  const p = G.plane;
  // On the strip?
  const along = p.y - (RUNWAY.y - RUNWAY.length / 2);
  const across = Math.abs(p.x - RUNWAY.x);
  const onStrip = along > -30 && along < RUNWAY.length && across < RUNWAY.width;
  const ground = onStrip ? 2 : islandHeightAt(p.x, p.y);

  if (p.alt > ground + 2.2) return;

  const gentle = p.vsi > -7.5;
  const aligned = Math.abs(wrapAngle(p.heading - RUNWAY.heading)) < 0.35;
  const slowEnough = p.speed < 62;

  if (onStrip && gentle && aligned && slowEnough) {
    const ringsBonus = G.lanterns * 100;
    const fuelBonus = Math.round(p.fuel) * 4;
    const softBonus = p.vsi > -3 ? 300 : 120;
    G.score += ringsBonus + fuelBonus + softBonus;
    endFlight(
      true,
      (p.vsi > -3 ? "A feather landing" : "Down safe") +
        " on Lantern Island. " + G.lanterns + " of " + G.rings.length +
        " lanterns lit, " + Math.round(p.fuel) + "% fuel to spare.",
    );
  } else if (onStrip) {
    endFlight(false, !aligned
      ? "You came in sideways across the strip and nosed into the grass."
      : !slowEnough
        ? "Too hot! You floated the whole strip and ran into the palms."
        : "A heavy arrival — the undercarriage folded like a deckchair.");
  } else if (ground > 3) {
    endFlight(false, "You clipped the island hillside in the dawn gloom.");
  } else {
    endFlight(false, "A splashdown in the lagoon. The mail is soggy, the pilot is fine.");
  }
}

function endFlight(won, detail) {
  G.mode = "ended";
  G.shake = won ? 0.25 : 1;
  AudioBox.thud();
  AudioBox.silence();
  if (won && G.score > G.best) {
    G.best = G.score;
    localStorage.setItem("skylantern-best", String(G.best));
  }
  endTitle.textContent = won ? "Delivered! 🏮" : "Flight over";
  endDetail.textContent =
    detail + "  Score " + G.score.toLocaleString() +
    (G.best ? " · best " + G.best.toLocaleString() : "") + ".";
  endCard.hidden = false;
  toast.classList.remove("show");
}

/* ---------- projection ---------- */

const FOCAL = 920;

function projector() {
  const p = G.plane;
  const sinH = Math.sin(p.heading);
  const cosH = Math.cos(p.heading);
  const camAlt = p.alt + 7;
  const horizonY = H * 0.54 + p.pitch * H * 0.85;
  return {
    horizonY,
    project(x, y, alt) {
      const dx = x - p.x;
      const dy = y - p.y;
      const fwd = dx * sinH + dy * cosH;
      const right = dx * cosH - dy * sinH;
      if (fwd < 6) return null;
      const s = FOCAL / fwd;
      return {
        x: W / 2 + right * s,
        y: horizonY - (alt - camAlt) * s,
        s,
        fwd,
      };
    },
  };
}

/* ---------- scenery painting ---------- */

function drawSky(pr) {
  const p = G.plane;
  const grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, "#1c2a5e");
  grad.addColorStop(0.34, "#4a3a7d");
  grad.addColorStop(0.52, "#c65d7b");
  grad.addColorStop(0.63, "#ff9e5e");
  grad.addColorStop(0.72, "#ffd98c");
  grad.addColorStop(1, "#2c5f7c");
  ctx.fillStyle = grad;
  ctx.fillRect(-80, -80, W + 160, H + 160);

  // Fading stars up top.
  for (const st of stars) {
    const a = 0.25 + 0.55 * Math.abs(Math.sin(G.time * 0.7 + st.tw));
    ctx.fillStyle = "rgba(255,246,220," + (a * 0.8).toFixed(3) + ")";
    ctx.beginPath();
    ctx.arc(st.x, st.y, st.s, 0, Math.PI * 2);
    ctx.fill();
  }

  // The rising sun, roughly east: it slides across the sky
  // as you turn, which makes it a handy compass.
  const sunBearing = wrapAngle(Math.PI / 2 - p.heading);
  if (Math.abs(sunBearing) < 1.5) {
    const sx = W / 2 + Math.tan(sunBearing) * FOCAL * 0.72;
    const sy = pr.horizonY - 46;
    const glow = ctx.createRadialGradient(sx, sy, 8, sx, sy, 300);
    glow.addColorStop(0, "rgba(255,236,180,0.95)");
    glow.addColorStop(0.18, "rgba(255,190,110,0.55)");
    glow.addColorStop(1, "rgba(255,150,90,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(sx - 300, sy - 300, 600, 600);
    ctx.fillStyle = "#fff3cf";
    ctx.beginPath();
    ctx.arc(sx, sy, 34, 0, Math.PI * 2);
    ctx.fill();
  }

  // Far mountain silhouettes on the horizon.
  ctx.fillStyle = "rgba(70,52,105,0.55)";
  ctx.beginPath();
  ctx.moveTo(-80, pr.horizonY + 2);
  for (let x = -80; x <= W + 80; x += 40) {
    const ridge =
      Math.sin((x + p.heading * 620) * 0.004) * 26 +
      Math.sin((x + p.heading * 620) * 0.011) * 13;
    ctx.lineTo(x, pr.horizonY - 16 - Math.abs(ridge));
  }
  ctx.lineTo(W + 80, pr.horizonY + 2);
  ctx.closePath();
  ctx.fill();
}

function drawSea(pr) {
  const p = G.plane;
  const grad = ctx.createLinearGradient(0, pr.horizonY, 0, H);
  grad.addColorStop(0, "#e88a63");
  grad.addColorStop(0.16, "#7d6a9b");
  grad.addColorStop(0.42, "#2e6b8a");
  grad.addColorStop(1, "#174a68");
  ctx.fillStyle = grad;
  ctx.fillRect(-80, pr.horizonY, W + 160, H - pr.horizonY + 80);

  // Sun glitter path.
  const sunBearing = wrapAngle(Math.PI / 2 - p.heading);
  if (Math.abs(sunBearing) < 1.2) {
    const sx = W / 2 + Math.tan(sunBearing) * FOCAL * 0.72;
    const glitter = ctx.createLinearGradient(sx - 130, 0, sx + 130, 0);
    glitter.addColorStop(0, "rgba(255,190,110,0)");
    glitter.addColorStop(0.5, "rgba(255,205,130,0.34)");
    glitter.addColorStop(1, "rgba(255,190,110,0)");
    ctx.fillStyle = glitter;
    ctx.beginPath();
    ctx.moveTo(sx - 26, pr.horizonY);
    ctx.lineTo(sx + 26, pr.horizonY);
    ctx.lineTo(sx + 190, H + 40);
    ctx.lineTo(sx - 190, H + 40);
    ctx.closePath();
    ctx.fill();
  }

  // Wave sparkles scrolling under the plane.
  ctx.strokeStyle = "rgba(255,225,190,0.28)";
  ctx.lineWidth = 1.6;
  const spacing = 130;
  const baseRow = Math.floor(p.y / spacing);
  for (let row = 0; row < 26; row++) {
    const wy = (baseRow + row) * spacing;
    for (let col = -7; col <= 7; col++) {
      const wx = Math.round(p.x / spacing) * spacing + col * spacing +
        ((row * 53) % 70);
      const pt = pr.project(wx, wy, 0);
      if (!pt || pt.y > H + 30) continue;
      const len = clamp(pt.s * 9, 2, 46);
      ctx.beginPath();
      ctx.moveTo(pt.x - len / 2, pt.y);
      ctx.lineTo(pt.x + len / 2, pt.y);
      ctx.stroke();
    }
  }
}

function drawIslands(pr) {
  const sorted = islands
    .map((isl) => ({ isl, d: Math.hypot(isl.x - G.plane.x, isl.y - G.plane.y) }))
    .sort((a, b) => b.d - a.d);
  for (const { isl, d } of sorted) {
    if (d > 9000) continue;
    // Island outline as a projected ring of points.
    const outline = [];
    let visible = false;
    for (let i = 0; i < 22; i++) {
      const a = (i / 22) * Math.PI * 2;
      const wobble = 1 + Math.sin(a * 3 + isl.x * 0.01) * 0.13;
      const pt = pr.project(
        isl.x + Math.cos(a) * isl.rx * wobble,
        isl.y + Math.sin(a) * isl.ry * wobble,
        0,
      );
      outline.push(pt);
      if (pt) visible = true;
    }
    if (!visible) continue;
    const centre = pr.project(isl.x, isl.y, isl.peak * 0.55);
    const path = (scale, lift) => {
      ctx.beginPath();
      let started = false;
      for (let i = 0; i < outline.length; i++) {
        const pt = outline[i];
        if (!pt) { started = false; continue; }
        const a = (i / outline.length) * Math.PI * 2;
        const inner = pr.project(
          isl.x + Math.cos(a) * isl.rx * scale,
          isl.y + Math.sin(a) * isl.ry * scale,
          lift,
        );
        if (!inner) { started = false; continue; }
        if (!started) { ctx.moveTo(inner.x, inner.y); started = true; }
        else ctx.lineTo(inner.x, inner.y);
      }
      ctx.closePath();
    };
    // Shallows, sand, then green.
    ctx.fillStyle = "rgba(94,196,190,0.5)";
    path(1.14, 0);
    ctx.fill();
    ctx.fillStyle = "#e8c98f";
    path(1.0, 0);
    ctx.fill();
    const green = ctx.createLinearGradient(0, (centre ? centre.y : 0) - 60, 0, H);
    green.addColorStop(0, "hsl(" + (128 + isl.hue) + ",42%,34%)");
    green.addColorStop(1, "hsl(" + (142 + isl.hue) + ",46%,22%)");
    ctx.fillStyle = green;
    path(0.9, isl.peak * 0.24);
    ctx.fill();
    // Peak shading.
    if (centre && isl.peak > 55) {
      ctx.fillStyle = "rgba(38,84,58,0.75)";
      path(0.42, isl.peak * 0.62);
      ctx.fill();
    }
  }
}

function drawRunway(pr) {
  const hw = RUNWAY.width / 2;
  const y0 = RUNWAY.y - RUNWAY.length / 2;
  const y1 = RUNWAY.y + RUNWAY.length / 2;
  const corners = [
    pr.project(RUNWAY.x - hw, y0, 2),
    pr.project(RUNWAY.x + hw, y0, 2),
    pr.project(RUNWAY.x + hw, y1, 2),
    pr.project(RUNWAY.x - hw, y1, 2),
  ];
  if (corners.some((c) => !c)) return;
  ctx.beginPath();
  corners.forEach((c, i) => (i ? ctx.lineTo(c.x, c.y) : ctx.moveTo(c.x, c.y)));
  ctx.closePath();
  ctx.fillStyle = "#3c414d";
  ctx.fill();
  ctx.strokeStyle = "rgba(255,240,210,0.85)";
  ctx.lineWidth = 2;
  ctx.stroke();

  // Threshold piano keys + centreline dashes.
  ctx.fillStyle = "#f6efdd";
  for (let i = -2; i <= 2; i++) {
    const a = pr.project(RUNWAY.x + i * 7 - 2, y0 + 8, 2.4);
    const b = pr.project(RUNWAY.x + i * 7 + 2, y0 + 46, 2.4);
    if (a && b) ctx.fillRect(a.x, b.y, Math.max(1.5, b.x - a.x), a.y - b.y);
  }
  for (let y = y0 + 80; y < y1 - 40; y += 64) {
    const a = pr.project(RUNWAY.x, y, 2.4);
    const b = pr.project(RUNWAY.x, y + 34, 2.4);
    if (a && b) {
      ctx.strokeStyle = "rgba(246,239,221,0.9)";
      ctx.lineWidth = clamp(a.s * 1.1, 1, 7);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
  }
  // Edge lights twinkling amber.
  for (let y = y0; y <= y1; y += 62) {
    for (const side of [-1, 1]) {
      const pt = pr.project(RUNWAY.x + side * (hw + 3), y, 3);
      if (!pt) continue;
      const tw = 0.65 + 0.35 * Math.sin(G.time * 3 + y * 0.05);
      ctx.fillStyle = "rgba(255,190,90," + tw.toFixed(2) + ")";
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, clamp(pt.s * 0.85, 1.2, 5), 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // Little tower + windsock beside the threshold.
  const tower = pr.project(RUNWAY.x + 85, y0 + 60, 0);
  if (tower) {
    const th = clamp(tower.s * 34, 4, 120);
    ctx.fillStyle = "#f2e4c8";
    ctx.fillRect(tower.x - th * 0.14, tower.y - th, th * 0.28, th);
    ctx.fillStyle = "#31456e";
    ctx.fillRect(tower.x - th * 0.22, tower.y - th * 1.14, th * 0.44, th * 0.16);
    ctx.fillStyle = "rgba(255,205,120,0.95)";
    ctx.fillRect(tower.x - th * 0.18, tower.y - th * 1.1, th * 0.36, th * 0.09);
  }
}

function drawPalmsAndHouses(pr) {
  // Houses first (warm windows), then palms in front.
  for (const h of houses) {
    const pt = pr.project(h.x, h.y, islandHeightAt(h.x, h.y) * 0.8);
    if (!pt || pt.fwd > 2600) continue;
    const s = clamp(pt.s * h.s, 0.4, 26);
    ctx.fillStyle = "#e9d9b8";
    ctx.fillRect(pt.x - s * 0.55, pt.y - s * 0.62, s * 1.1, s * 0.62);
    ctx.fillStyle = "#a34a32";
    ctx.beginPath();
    ctx.moveTo(pt.x - s * 0.68, pt.y - s * 0.62);
    ctx.lineTo(pt.x, pt.y - s * 1.05);
    ctx.lineTo(pt.x + s * 0.68, pt.y - s * 0.62);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "rgba(255,196,96," + (0.55 + h.warm * 0.45).toFixed(2) + ")";
    ctx.fillRect(pt.x - s * 0.14, pt.y - s * 0.44, s * 0.28, s * 0.3);
  }
  for (const palm of palms) {
    const baseAlt = islandHeightAt(palm.x, palm.y) * 0.8;
    const pt = pr.project(palm.x, palm.y, baseAlt);
    if (!pt || pt.fwd > 2200) continue;
    const s = clamp(pt.s * palm.s, 0.5, 34);
    const topX = pt.x + palm.lean * s * 2.4;
    const topY = pt.y - s * 2.5;
    ctx.strokeStyle = "#6d4a2c";
    ctx.lineWidth = clamp(s * 0.16, 1, 5);
    ctx.beginPath();
    ctx.moveTo(pt.x, pt.y);
    ctx.quadraticCurveTo(pt.x + palm.lean * s, pt.y - s * 1.4, topX, topY);
    ctx.stroke();
    ctx.strokeStyle = "#2e7d4f";
    ctx.lineWidth = clamp(s * 0.13, 1, 4);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + palm.lean * 3;
      ctx.beginPath();
      ctx.moveTo(topX, topY);
      ctx.quadraticCurveTo(
        topX + Math.cos(a) * s * 0.85,
        topY + Math.sin(a) * s * 0.4 - s * 0.35,
        topX + Math.cos(a) * s * 1.25,
        topY + Math.sin(a) * s * 0.55 + s * 0.3,
      );
      ctx.stroke();
    }
  }
}

function drawRings(pr) {
  const target = nextRing();
  // Far rings first so the near one paints over them.
  const sorted = [...G.rings].sort((a, b) =>
    Math.hypot(b.x - G.plane.x, b.y - G.plane.y) -
    Math.hypot(a.x - G.plane.x, a.y - G.plane.y));
  for (const ring of sorted) {
    const pt = pr.project(ring.x, ring.y, ring.alt);
    if (!pt) continue;
    const r = ring.radius * pt.s;
    if (r < 2) continue;
    const isTarget = ring === target;
    const pulse = 1 + Math.sin(G.time * 2.6 + ring.pulse) * 0.045;

    if (isTarget) {
      const glow = ctx.createRadialGradient(pt.x, pt.y, r * 0.4, pt.x, pt.y, r * 1.9);
      glow.addColorStop(0, "rgba(255,205,110,0.34)");
      glow.addColorStop(1, "rgba(255,170,80,0)");
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, r * 1.9, 0, Math.PI * 2);
      ctx.fill();
    }
    // Lantern beads around the hoop.
    const beads = 18;
    for (let i = 0; i < beads; i++) {
      const a = (i / beads) * Math.PI * 2 + G.time * (isTarget ? 0.35 : 0.08);
      const bx = pt.x + Math.cos(a) * r * pulse;
      const by = pt.y + Math.sin(a) * r * pulse;
      const br = clamp(r * 0.085, 1.4, 11);
      ctx.fillStyle = ring.done
        ? "rgba(140,230,190,0.75)"
        : isTarget
          ? "#ffd98c"
          : "rgba(255,214,150,0.62)";
      ctx.beginPath();
      ctx.arc(bx, by, br, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "rgba(255,120,60,0.9)";
      ctx.beginPath();
      ctx.arc(bx, by, br * 0.42, 0, Math.PI * 2);
      ctx.fill();
    }
    // The hoop itself.
    ctx.strokeStyle = ring.done
      ? "rgba(140,230,190,0.55)"
      : isTarget ? "#ffbe5a" : "rgba(255,190,110,0.55)";
    ctx.lineWidth = clamp(r * 0.055, 1.6, 9);
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, r * pulse, 0, Math.PI * 2);
    ctx.stroke();
    if (isTarget && r > 26) {
      ctx.fillStyle = "rgba(255,243,214,0.95)";
      ctx.font = "800 " + clamp(r * 0.3, 13, 30) + "px 'Avenir Next', sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(String(ring.index + 1), pt.x, pt.y + r * 0.11);
    }
  }
}

function drawClouds(pr) {
  const sorted = [...clouds].sort((a, b) =>
    Math.hypot(b.x - G.plane.x, b.y - G.plane.y) -
    Math.hypot(a.x - G.plane.x, a.y - G.plane.y));
  for (const c of sorted) {
    const pt = pr.project(c.x, c.y, c.alt);
    if (!pt || pt.fwd > 7000) continue;
    const s = c.s * pt.s * 26;
    if (s < 4) continue;
    const puffs = [[0, 0, 1], [-0.85, 0.14, 0.72], [0.85, 0.12, 0.78], [-0.4, -0.24, 0.66], [0.45, -0.2, 0.6]];
    for (const [ox, oy, os] of puffs) {
      const g = ctx.createRadialGradient(
        pt.x + ox * s, pt.y + oy * s - s * 0.18, s * 0.1,
        pt.x + ox * s, pt.y + oy * s, s * os,
      );
      g.addColorStop(0, "rgba(255,240,224,0.88)");
      g.addColorStop(0.65, "rgba(250,205,190,0.5)");
      g.addColorStop(1, "rgba(240,180,190,0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(pt.x + ox * s, pt.y + oy * s, s * os, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function drawBirds(pr) {
  ctx.strokeStyle = "rgba(40,34,66,0.85)";
  ctx.lineWidth = 2.2;
  ctx.lineCap = "round";
  for (const b of birds) {
    const pt = pr.project(b.x, b.y, b.alt);
    if (!pt || pt.fwd > 1600) continue;
    const s = clamp(pt.s * 2.6, 2, 20);
    const flap = Math.sin(G.time * 9 + b.phase * 4) * s * 0.55;
    ctx.beginPath();
    ctx.moveTo(pt.x - s, pt.y - flap);
    ctx.quadraticCurveTo(pt.x - s * 0.4, pt.y + s * 0.22, pt.x, pt.y);
    ctx.quadraticCurveTo(pt.x + s * 0.4, pt.y + s * 0.22, pt.x + s, pt.y - flap);
    ctx.stroke();
  }
}

function drawTrailAndSparks(pr) {
  for (const t of G.trail) {
    const pt = pr.project(t.x, t.y, t.alt);
    if (!pt) continue;
    const a = clamp(0.34 - t.age * 0.16, 0, 0.34);
    if (a <= 0) continue;
    ctx.fillStyle = "rgba(255,246,230," + a.toFixed(3) + ")";
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, clamp(pt.s * (1.6 + t.age * 3), 1, 17), 0, Math.PI * 2);
    ctx.fill();
  }
  for (const s of G.sparks) {
    const pt = pr.project(s.x, s.y, s.alt);
    if (!pt) continue;
    const a = clamp(1 - s.age / 1.4, 0, 1);
    ctx.fillStyle = "hsla(" + s.hue + ",100%,68%," + a.toFixed(2) + ")";
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, clamp(pt.s * 0.85, 1.2, 7), 0, Math.PI * 2);
    ctx.fill();
  }
}

/* ---------- the little mail plane (chase view) ---------- */

function drawPlane() {
  const p = G.plane;
  const bob = Math.sin(G.time * 2.1) * 3 + (p.stalled ? Math.sin(G.time * 31) * 2.4 : 0);
  const cx = W / 2;
  const cy = H * 0.665 + bob - p.pitch * 46;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(p.roll * 0.92);
  const s = 1.06;

  // Soft shadow-glow under the airframe.
  ctx.fillStyle = "rgba(20,16,44,0.28)";
  ctx.beginPath();
  ctx.ellipse(0, 58 * s, 215 * s, 26 * s, 0, 0, Math.PI * 2);
  ctx.fill();

  // Main wing (high-wing monoplane), slight dihedral.
  const wingGrad = ctx.createLinearGradient(-230, 0, 230, 0);
  wingGrad.addColorStop(0, "#d8542e");
  wingGrad.addColorStop(0.5, "#ff8a4a");
  wingGrad.addColorStop(1, "#d8542e");
  ctx.fillStyle = wingGrad;
  ctx.beginPath();
  ctx.moveTo(-232 * s, -34 * s);
  ctx.quadraticCurveTo(-120 * s, -52 * s, -34 * s, -46 * s);
  ctx.lineTo(34 * s, -46 * s);
  ctx.quadraticCurveTo(120 * s, -52 * s, 232 * s, -34 * s);
  ctx.quadraticCurveTo(236 * s, -16 * s, 224 * s, -10 * s);
  ctx.quadraticCurveTo(110 * s, -24 * s, 30 * s, -22 * s);
  ctx.lineTo(-30 * s, -22 * s);
  ctx.quadraticCurveTo(-110 * s, -24 * s, -224 * s, -10 * s);
  ctx.quadraticCurveTo(-236 * s, -16 * s, -232 * s, -34 * s);
  ctx.closePath();
  ctx.fill();
  // Cream wing stripes + roundels.
  ctx.fillStyle = "#fff1d4";
  for (const side of [-1, 1]) {
    ctx.save();
    ctx.translate(side * 168 * s, -31 * s);
    ctx.rotate(side * 0.055);
    ctx.fillRect(-34 * s, -6 * s, 68 * s, 11 * s);
    ctx.restore();
    ctx.beginPath();
    ctx.arc(side * 196 * s, -27 * s, 13 * s, 0, Math.PI * 2);
    ctx.fillStyle = "#31456e";
    ctx.fill();
    ctx.beginPath();
    ctx.arc(side * 196 * s, -27 * s, 7.5 * s, 0, Math.PI * 2);
    ctx.fillStyle = "#ffd98c";
    ctx.fill();
    ctx.fillStyle = "#fff1d4";
  }
  // Wingtip lanterns: red port, green starboard.
  for (const [side, colour] of [[-1, "#ff5a4e"], [1, "#4ee08a"]]) {
    const g = ctx.createRadialGradient(side * 232 * s, -26 * s, 1, side * 232 * s, -26 * s, 26 * s);
    g.addColorStop(0, colour);
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(side * 232 * s, -26 * s, 26 * s, 0, Math.PI * 2);
    ctx.fill();
  }
  // Wing struts.
  ctx.strokeStyle = "rgba(70,40,30,0.85)";
  ctx.lineWidth = 4.5 * s;
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(side * 26 * s, 26 * s);
    ctx.lineTo(side * 108 * s, -26 * s);
    ctx.stroke();
  }

  // Fuselage, seen from behind-above.
  const bodyGrad = ctx.createLinearGradient(-40, 0, 40, 0);
  bodyGrad.addColorStop(0, "#b8431f");
  bodyGrad.addColorStop(0.38, "#ff9a52");
  bodyGrad.addColorStop(0.62, "#ffb877");
  bodyGrad.addColorStop(1, "#b8431f");
  ctx.fillStyle = bodyGrad;
  ctx.beginPath();
  ctx.moveTo(0, -88 * s);
  ctx.quadraticCurveTo(30 * s, -70 * s, 34 * s, -18 * s);
  ctx.quadraticCurveTo(36 * s, 34 * s, 20 * s, 74 * s);
  ctx.quadraticCurveTo(10 * s, 92 * s, 0, 94 * s);
  ctx.quadraticCurveTo(-10 * s, 92 * s, -20 * s, 74 * s);
  ctx.quadraticCurveTo(-36 * s, 34 * s, -34 * s, -18 * s);
  ctx.quadraticCurveTo(-30 * s, -70 * s, 0, -88 * s);
  ctx.closePath();
  ctx.fill();
  // Cream cheatline down the spine.
  ctx.fillStyle = "rgba(255,241,212,0.92)";
  ctx.beginPath();
  ctx.moveTo(-7 * s, -84 * s);
  ctx.lineTo(7 * s, -84 * s);
  ctx.lineTo(4.5 * s, 88 * s);
  ctx.lineTo(-4.5 * s, 88 * s);
  ctx.closePath();
  ctx.fill();

  // Canopy with the pilot's scarf fluttering.
  const canopyGrad = ctx.createLinearGradient(-24, -70, 24, -18);
  canopyGrad.addColorStop(0, "#bfe6f2");
  canopyGrad.addColorStop(0.55, "#5d93b8");
  canopyGrad.addColorStop(1, "#2c4f78");
  ctx.fillStyle = canopyGrad;
  ctx.beginPath();
  ctx.ellipse(0, -42 * s, 23 * s, 31 * s, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "rgba(255,255,255,0.55)";
  ctx.beginPath();
  ctx.ellipse(-8 * s, -56 * s, 7 * s, 15 * s, -0.35, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#e23b3b";
  ctx.lineWidth = 6 * s;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(6 * s, -20 * s);
  const flutter = Math.sin(G.time * 11) * 7;
  ctx.quadraticCurveTo(30 * s, -6 * s + flutter, 52 * s, 6 * s - flutter);
  ctx.stroke();

  // Propeller blur at the nose.
  const propA = 0.16 + p.throttle * 0.2;
  ctx.fillStyle = "rgba(240,240,245," + propA.toFixed(2) + ")";
  ctx.beginPath();
  ctx.ellipse(0, -90 * s, 86 * s, 13 * s, Math.sin(G.time * 47) * 0.14, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#5a3423";
  ctx.beginPath();
  ctx.arc(0, -90 * s, 9 * s, 0, Math.PI * 2);
  ctx.fill();

  // Tailplane + rudder with a lantern emblem.
  ctx.fillStyle = "#e06434";
  ctx.beginPath();
  ctx.moveTo(-86 * s, 66 * s);
  ctx.quadraticCurveTo(0, 52 * s, 86 * s, 66 * s);
  ctx.quadraticCurveTo(88 * s, 80 * s, 76 * s, 84 * s);
  ctx.quadraticCurveTo(0, 72 * s, -76 * s, 84 * s);
  ctx.quadraticCurveTo(-88 * s, 80 * s, -86 * s, 66 * s);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "#c74e28";
  ctx.beginPath();
  ctx.moveTo(-5 * s, 34 * s);
  ctx.quadraticCurveTo(0, 20 * s, 5 * s, 34 * s);
  ctx.lineTo(7 * s, 88 * s);
  ctx.lineTo(-7 * s, 88 * s);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "#ffd98c";
  ctx.beginPath();
  ctx.arc(0, 62 * s, 8.5 * s, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#ff7a3c";
  ctx.beginPath();
  ctx.arc(0, 62 * s, 4.2 * s, 0, Math.PI * 2);
  ctx.fill();

  // Fixed gear with cream spats.
  for (const side of [-1, 1]) {
    ctx.strokeStyle = "#4a3226";
    ctx.lineWidth = 5 * s;
    ctx.beginPath();
    ctx.moveTo(side * 18 * s, 34 * s);
    ctx.lineTo(side * 44 * s, 66 * s);
    ctx.stroke();
    ctx.fillStyle = "#fff1d4";
    ctx.beginPath();
    ctx.ellipse(side * 46 * s, 66 * s, 11 * s, 17 * s, side * 0.18, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#2c2c34";
    ctx.beginPath();
    ctx.ellipse(side * 46 * s, 76 * s, 8 * s, 9 * s, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/* ---------- HUD: instruments lit, always readable ---------- */

function panel(x, y, w, h, r = 14) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fillStyle = "rgba(13,19,42,0.66)";
  ctx.fill();
  ctx.strokeStyle = "rgba(255,214,150,0.42)";
  ctx.lineWidth = 1.4;
  ctx.stroke();
}

function gauge(cx, cy, r, frac, label, value, unit, colour) {
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(10,15,34,0.78)";
  ctx.fill();
  ctx.strokeStyle = "rgba(255,214,150,0.55)";
  ctx.lineWidth = 2;
  ctx.stroke();
  // Tick ring.
  ctx.strokeStyle = "rgba(255,240,214,0.75)";
  for (let i = 0; i <= 10; i++) {
    const a = Math.PI * 0.75 + (i / 10) * Math.PI * 1.5;
    const inner = i % 5 === 0 ? r - 11 : r - 7;
    ctx.lineWidth = i % 5 === 0 ? 2.4 : 1.3;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner);
    ctx.lineTo(cx + Math.cos(a) * (r - 3), cy + Math.sin(a) * (r - 3));
    ctx.stroke();
  }
  // Coloured arc + needle.
  const a0 = Math.PI * 0.75;
  const a1 = a0 + clamp(frac, 0, 1) * Math.PI * 1.5;
  ctx.strokeStyle = colour;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(cx, cy, r - 15, a0, a1);
  ctx.stroke();
  ctx.strokeStyle = "#fff3d6";
  ctx.lineWidth = 3;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(cx + Math.cos(a1) * (r - 19), cy + Math.sin(a1) * (r - 19));
  ctx.stroke();
  ctx.fillStyle = "#ffd98c";
  ctx.beginPath();
  ctx.arc(cx, cy, 4.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.textAlign = "center";
  ctx.fillStyle = "#fff3d6";
  ctx.font = "800 21px 'Avenir Next', sans-serif";
  ctx.fillText(value, cx, cy + r * 0.52);
  ctx.fillStyle = "#d9c9a8";
  ctx.font = "700 10.5px 'Avenir Next', sans-serif";
  ctx.fillText(label + " · " + unit, cx, cy + r * 0.52 + 15);
}

function drawCompass() {
  const p = G.plane;
  const deg = ((p.heading * 180) / Math.PI + 360) % 360;
  const cx = W / 2;
  panel(cx - 215, 16, 430, 46, 23);
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(cx - 215, 16, 430, 46, 23);
  ctx.clip();
  ctx.textAlign = "center";
  for (let d = -60; d <= 60; d += 5) {
    const heading = Math.round((deg + d) / 5) * 5;
    const offset = ((heading - deg + 540) % 360) - 180;
    const x = cx + offset * 3.4;
    const norm = ((heading % 360) + 360) % 360;
    const cardinals = { 0: "N", 45: "NE", 90: "E", 135: "SE", 180: "S", 225: "SW", 270: "W", 315: "NW" };
    if (cardinals[norm] !== undefined) {
      ctx.fillStyle = norm === 0 ? "#ff9d5c" : "#fff3d6";
      ctx.font = "800 19px 'Avenir Next', sans-serif";
      ctx.fillText(cardinals[norm], x, 47);
    } else if (norm % 30 === 0) {
      ctx.fillStyle = "#cdbd97";
      ctx.font = "700 12px 'Avenir Next', sans-serif";
      ctx.fillText(String(norm / 10).padStart(2, "0"), x, 45);
    } else {
      ctx.fillStyle = "rgba(230,214,180,0.6)";
      ctx.fillRect(x - 1, 26, 2, 9);
    }
  }
  ctx.restore();
  // Lubber line + digital heading.
  ctx.fillStyle = "#ffb45e";
  ctx.beginPath();
  ctx.moveTo(cx - 7, 14);
  ctx.lineTo(cx + 7, 14);
  ctx.lineTo(cx, 26);
  ctx.closePath();
  ctx.fill();
  panel(cx - 44, 66, 88, 30, 9);
  ctx.fillStyle = "#fff3d6";
  ctx.font = "800 17px 'Avenir Next', sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(String(Math.round(deg)).padStart(3, "0") + "°", cx, 87);
}

function drawMinimap() {
  const p = G.plane;
  const x = W - 196;
  const y = H - 398;
  const size = 178;
  panel(x, y, size, size, 16);
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x, y, size, size, 16);
  ctx.clip();
  ctx.fillStyle = "#1d4d6b";
  ctx.fillRect(x, y, size, size);
  const scale = size / 7600;
  const mx = (wx) => x + size / 2 + (wx - p.x) * scale;
  const my = (wy) => y + size / 2 - (wy - p.y) * scale;
  for (const isl of islands) {
    ctx.fillStyle = "#3d7a52";
    ctx.beginPath();
    ctx.ellipse(mx(isl.x), my(isl.y), isl.rx * scale, isl.ry * scale, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  // Runway tick.
  ctx.strokeStyle = "#f6efdd";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(mx(RUNWAY.x), my(RUNWAY.y - RUNWAY.length / 2));
  ctx.lineTo(mx(RUNWAY.x), my(RUNWAY.y + RUNWAY.length / 2));
  ctx.stroke();
  // Rings.
  const target = nextRing();
  for (const ring of G.rings) {
    ctx.fillStyle = ring.done ? "#7fe3b0" : ring === target ? "#ffbe5a" : "rgba(255,214,150,0.65)";
    ctx.beginPath();
    ctx.arc(mx(ring.x), my(ring.y), ring === target ? 5.5 : 3.6, 0, Math.PI * 2);
    ctx.fill();
  }
  // Plane arrow.
  ctx.save();
  ctx.translate(x + size / 2, y + size / 2);
  ctx.rotate(p.heading);
  ctx.fillStyle = "#fff3d6";
  ctx.beginPath();
  ctx.moveTo(0, -10);
  ctx.lineTo(6.5, 8);
  ctx.lineTo(0, 4.5);
  ctx.lineTo(-6.5, 8);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  ctx.restore();
  ctx.fillStyle = "#d9c9a8";
  ctx.font = "700 10.5px 'Avenir Next', sans-serif";
  ctx.textAlign = "left";
  ctx.fillText("ARCHIPELAGO", x + 12, y + 18);
  ctx.fillStyle = "#ffb45e";
  ctx.fillText("N ↑", x + size - 34, y + 18);
}

function drawHUD() {
  const p = G.plane;
  drawCompass();

  // Speed (knots) left, altitude (feet) right.
  const knots = p.speed * 1.944;
  gauge(96, H - 112, 74, knots / 230, "AIRSPEED", String(Math.round(knots)), "KT",
    p.stalled ? "#ff6a5e" : "#7fd4c1");
  const feet = Math.max(0, p.alt * 3.281);
  gauge(W - 96, H - 112, 74, feet / 1600, "ALTITUDE", String(Math.round(feet)), "FT", "#ffb45e");
  // Vertical speed readout under the altimeter.
  panel(W - 158, H - 30, 124, 22, 8);
  ctx.fillStyle = p.vsi >= 0 ? "#9fe8c0" : "#ffb0a0";
  ctx.font = "800 13px 'Avenir Next', sans-serif";
  ctx.textAlign = "center";
  ctx.fillText((p.vsi >= 0 ? "▲ " : "▼ ") + Math.abs(Math.round(p.vsi * 196.85)) + " ft/min", W - 96, H - 15);

  // Mission card, top-left.
  panel(18, 16, 252, 118);
  ctx.textAlign = "left";
  ctx.fillStyle = "#ffcf87";
  ctx.font = "800 11px 'Avenir Next', sans-serif";
  ctx.fillText("🏮  LANTERN RUN", 34, 40);
  ctx.fillStyle = "#fff3d6";
  ctx.font = "800 25px 'Avenir Next', sans-serif";
  ctx.fillText(G.score.toLocaleString(), 34, 70);
  ctx.fillStyle = "#d9c9a8";
  ctx.font = "700 12px 'Avenir Next', sans-serif";
  ctx.fillText("score" + (G.best ? " · best " + G.best.toLocaleString() : ""), 34, 88);
  // Lantern pips.
  for (let i = 0; i < G.rings.length; i++) {
    const px = 40 + i * 21;
    const lit = G.rings[i].done;
    ctx.fillStyle = lit ? "#ffbe5a" : "rgba(255,214,150,0.28)";
    ctx.beginPath();
    ctx.ellipse(px, 112, 6.5, 8.5, 0, 0, Math.PI * 2);
    ctx.fill();
    if (lit) {
      ctx.fillStyle = "#fff3d6";
      ctx.beginPath();
      ctx.ellipse(px, 112, 2.6, 4, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Fuel + throttle, bottom-left of the speed gauge stack.
  panel(18, H - 262, 156, 58);
  ctx.fillStyle = "#d9c9a8";
  ctx.font = "800 10.5px 'Avenir Next', sans-serif";
  ctx.fillText("FUEL", 32, H - 240);
  ctx.fillText("THROTTLE", 32, H - 218);
  const bar = (y, frac, colour) => {
    ctx.fillStyle = "rgba(255,240,214,0.18)";
    ctx.beginPath();
    ctx.roundRect(86, y - 9, 74, 10, 5);
    ctx.fill();
    ctx.fillStyle = colour;
    ctx.beginPath();
    ctx.roundRect(86, y - 9, Math.max(4, 74 * clamp(frac, 0, 1)), 10, 5);
    ctx.fill();
  };
  bar(H - 240, p.fuel / 100, p.fuel < 22 ? "#ff6a5e" : "#ffbe5a");
  bar(H - 218, p.throttle, "#7fd4c1");

  // Wind sock readout, top-right.
  panel(W - 212, 16, 194, 52);
  ctx.fillStyle = "#ffcf87";
  ctx.font = "800 10.5px 'Avenir Next', sans-serif";
  ctx.fillText("CROSSWIND", W - 196, 38);
  ctx.fillStyle = "#fff3d6";
  ctx.font = "800 18px 'Avenir Next', sans-serif";
  const windKt = Math.abs(Math.round(G.wind * 1.944));
  ctx.fillText((G.wind >= 0 ? "→ " : "← ") + windKt + " kt", W - 196, 60);

  drawMinimap();
  drawTargetGuide();

  if (p.stalled && G.mode === "flying") {
    const blink = Math.sin(G.time * 9) > -0.2;
    if (blink) {
      panel(W / 2 - 92, H * 0.3, 184, 40, 12);
      ctx.fillStyle = "#ff8a76";
      ctx.font = "900 21px 'Avenir Next', sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("⚠ STALL", W / 2, H * 0.3 + 28);
    }
  }
  if (G.mode === "paused" && !SCENE) {
    ctx.fillStyle = "rgba(10,14,34,0.45)";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#fff3d6";
    ctx.font = "900 44px 'Avenir Next', sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("PAUSED", W / 2, H / 2);
    ctx.font = "700 16px 'Avenir Next', sans-serif";
    ctx.fillStyle = "#d9c9a8";
    ctx.fillText("Press P to keep flying", W / 2, H / 2 + 34);
  }
}

function drawTargetGuide() {
  const p = G.plane;
  const ring = nextRing();
  const target = ring || { x: RUNWAY.x, y: RUNWAY.y - 200, alt: 30 };
  const dx = target.x - p.x;
  const dy = target.y - p.y;
  const dist = Math.hypot(dx, dy);
  const bearing = Math.atan2(dx, dy);
  const rel = wrapAngle(bearing - p.heading);

  // Centre reticle.
  ctx.strokeStyle = "rgba(255,243,214,0.85)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(W / 2, H * 0.46, 15, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(W / 2 - 26, H * 0.46);
  ctx.lineTo(W / 2 - 19, H * 0.46);
  ctx.moveTo(W / 2 + 19, H * 0.46);
  ctx.lineTo(W / 2 + 26, H * 0.46);
  ctx.stroke();

  // Arrow around the reticle pointing at the target,
  // with the distance under it.
  const ax = W / 2 + Math.sin(rel) * 58;
  const ay = H * 0.46 - Math.cos(rel) * 58;
  ctx.save();
  ctx.translate(ax, ay);
  ctx.rotate(rel);
  ctx.fillStyle = ring ? "#ffbe5a" : "#7fe3b0";
  ctx.beginPath();
  ctx.moveTo(0, -11);
  ctx.lineTo(7.5, 8);
  ctx.lineTo(0, 3.5);
  ctx.lineTo(-7.5, 8);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  panel(W / 2 - 62, H * 0.46 + 74, 124, 28, 9);
  ctx.fillStyle = "#fff3d6";
  ctx.font = "800 14px 'Avenir Next', sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(
    (ring ? "Ring " + (ring.index + 1) + " · " : "Runway · ") +
      (dist >= 1000 ? (dist / 1000).toFixed(1) + " km" : Math.round(dist) + " m"),
    W / 2,
    H * 0.46 + 93,
  );
}

/* ---------- frame ---------- */

function render() {
  const p = G.plane;
  const pr = projector();
  ctx.clearRect(0, 0, W, H);
  ctx.save();
  // The world rolls gently against the plane's bank, and
  // shudders a touch on a heavy arrival.
  const shakeX = G.shake ? (Math.random() - 0.5) * G.shake * 14 : 0;
  const shakeY = G.shake ? (Math.random() - 0.5) * G.shake * 10 : 0;
  ctx.translate(W / 2 + shakeX, H * 0.52 + shakeY);
  ctx.rotate(-p.roll * 0.42);
  ctx.translate(-W / 2, -H * 0.52);

  drawSky(pr);
  drawSea(pr);
  drawIslands(pr);
  drawRunway(pr);
  drawPalmsAndHouses(pr);
  drawTrailAndSparks(pr);
  drawRings(pr);
  drawBirds(pr);
  drawClouds(pr);
  ctx.restore();

  drawPlane();
  if (G.mode !== "title") drawHUD();
}

let lastStamp = performance.now();
function frame(now) {
  const dt = clamp((now - lastStamp) / 1000, 0, 0.05);
  lastStamp = now;
  if (G.mode === "flying") update(dt);
  else {
    G.time += dt;
    if (G.time > G.messageUntil) toast.classList.remove("show");
    // Title-screen attract mode: a slow, stately circuit.
    if (G.mode === "title") {
      const p = G.plane;
      p.heading = wrapAngle(p.heading + dt * 0.055);
      p.roll = lerp(p.roll, 0.34, dt);
      p.x += Math.sin(p.heading) * p.speed * dt;
      p.y += Math.cos(p.heading) * p.speed * dt;
      p.alt = 168 + Math.sin(G.time * 0.24) * 22;
      for (const c of clouds) c.x += c.drift * dt;
    }
  }
  render();
  requestAnimationFrame(frame);
}

/* ---------- deterministic screenshot scenes ---------- */

function poseScene(name) {
  resetFlight();
  const p = G.plane;
  titleCard.hidden = true;
  G.mode = "flying";
  if (name === "ring") {
    // Banking toward ring 3 with two lanterns already lit.
    p.x = 560; p.y = 1180; p.alt = 196; p.heading = 0.62;
    p.roll = 0.42; p.pitch = 0.06; p.speed = 64; p.throttle = 0.74;
    G.rings[0].done = true;
    G.rings[1].done = true;
    G.lanterns = 2;
    G.score = 500;
  } else if (name === "runway") {
    // Short final, lined up on the strip, every lantern lit.
    p.x = 6; p.y = 1930; p.alt = 46; p.heading = 0.015;
    p.roll = -0.05; p.pitch = -0.09; p.speed = 41; p.throttle = 0.34;
    p.fuel = 46;
    for (const r of G.rings) r.done = true;
    G.lanterns = G.rings.length;
    G.score = 2350;
  } else if (name === "climb") {
    // Climbing out over the lagoon toward the first rings.
    p.x = -240; p.y = 120; p.alt = 138; p.heading = 0.3;
    p.roll = -0.3; p.pitch = 0.17; p.speed = 58; p.throttle = 0.88;
  } else if (name === "dusk") {
    // High over the eastern islands, sun on the nose.
    p.x = 1500; p.y = 2350; p.alt = 330; p.heading = 1.18;
    p.roll = 0.24; p.pitch = 0.03; p.speed = 71; p.throttle = 0.8;
    G.rings[0].done = true;
    G.rings[1].done = true;
    G.rings[2].done = true;
    G.lanterns = 3;
    G.score = 750;
  }
  // Freeze the clock at a photogenic moment and lay a
  // contrail behind the plane so the still feels alive.
  G.time = 42.5;
  for (let i = 0; i < 26; i++) {
    const back = i * 14;
    G.trail.push({
      x: p.x - Math.sin(p.heading) * back,
      y: p.y - Math.cos(p.heading) * back,
      alt: p.alt - 1.5 - i * 0.22,
      age: i * 0.05,
    });
  }
  G.mode = "paused";
  render();
}

/* ---------- boot ---------- */

resetFlight();
if (SCENE) {
  poseScene(SCENE);
} else {
  G.mode = "title";
  requestAnimationFrame(frame);
}
