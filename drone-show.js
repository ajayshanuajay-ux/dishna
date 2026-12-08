/**
 * drone-show.js
 * Clean, Bug-Free 60-FPS ASCII + Drone Show:
 * - Forward-only incremental sphere rotation (never reverses during morph!)
 * - Clean uniform Fibonacci sphere -> direct choreographed glide to her face
 * - Pure-ASCII eye-closing (blink) animation using skin-toned ASCII chars & lash glyphs
 * - Pulsing golden-violet glow aura + full-frame click waves + fireworks
 * - Synced to 00:20–00:45 audio (lyrics enter at 7.0s)
 */
(function () {
  "use strict";

  const SHOW_DURATION = 25.0;
  const STORAGE_KEY = "ascii_drone_show_prefs_v2";

  function clamp(v, min, max) {
    return v < min ? min : v > max ? max : v;
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function smootherstep(t) {
    t = clamp(t, 0, 1);
    return t * t * t * (t * (t * 6 - 15) + 10);
  }

  const state = {
    width: 1280,
    height: 720,
    dpr: 1,
    skylineHeight: 110,
    portraitBox: { x: 0, y: 0, w: 300, h: 360 },
    globeCenter: { x: 0, y: 0, r: 160 },
    sourceImg: null,
    processedPhoto: null,
    portraitField: null,
    drones: [],
    shimmerSpots: [],
    stars: [],
    fireworks: [],
    fwParticles: [],
    waves: [],
    nextFireworkAt: 2.2,
    showTime: 0,
    totalTime: 0,
    rotY: 0,
    beatEnergy: 0,
    hasStarted: false,
    isPlaying: true,
    settings: {
      brightness: 14,
      contrast: 1.18,
      colorIntensity: 1.2,
      musicVolume: 0.85,
      musicMuted: false
    }
  };

  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (typeof parsed.musicMuted === "boolean") state.settings.musicMuted = parsed.musicMuted;
    }
  } catch (_) {}

  function saveAudioPrefs() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ musicMuted: state.settings.musicMuted }));
    } catch (_) {}
  }

  // Canvases
  const canvas = document.getElementById("showCanvas");
  const ctx = canvas.getContext("2d", { alpha: false });
  const bgCanvas = document.createElement("canvas");
  const bgCtx = bgCanvas.getContext("2d", { alpha: false });
  const portraitCanvas = document.createElement("canvas");
  const portraitCtx = portraitCanvas.getContext("2d");

  const GLOBE_COLORS = [
    "#ffd28a", // Champagne Gold
    "#fff4dc", // Pearl Ivory
    "#7dd3fc"  // Sapphire Rim
  ];

  const FACE_PALETTE = [
    { r: 235, g: 165, b: 120, hex: "#eba578" },
    { r: 190, g: 118, b: 84,  hex: "#be7654" },
    { r: 95,  g: 78,  b: 72,  hex: "#78645c" },
    { r: 155, g: 175, b: 120, hex: "#9baf78" },
    { r: 225, g: 95,  b: 95,  hex: "#e15f5f" },
    { r: 252, g: 240, b: 220, hex: "#fcf0dc" }
  ];

  function pickFaceBucket(r, g, b) {
    let best = 0;
    let bestDist = 1e9;
    for (let i = 0; i < FACE_PALETTE.length; i++) {
      const p = FACE_PALETTE[i];
      const d = (r - p.r) ** 2 + (g - p.g) ** 2 + (b - p.b) ** 2;
      if (d < bestDist) {
        bestDist = d;
        best = i;
      }
    }
    return best;
  }

  // DOM Elements
  const audioUnlockPill = document.getElementById("audioUnlockPill");
  const welcomeModal = document.getElementById("welcomeModal");
  const generateShowBtn = document.getElementById("generateShowBtn");

  const btnReplay = document.getElementById("btnReplay");
  const btnPlayPause = document.getElementById("btnPlayPause");
  const iconPause = document.getElementById("iconPause");
  const iconPlay = document.getElementById("iconPlay");
  const playPauseLabel = document.getElementById("playPauseLabel");
  const btnMusic = document.getElementById("btnMusic");
  const iconMusicOn = document.getElementById("iconMusicOn");
  const iconMusicOff = document.getElementById("iconMusicOff");
  const toastEl = document.getElementById("toast");

  let toastTimer = null;
  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.remove("hidden");
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.add("hidden"), 2200);
  }

  // =========================================================================
  // AUDIO SYSTEM
  // =========================================================================
  const AudioEngine = (function () {
    let audioCtx = null;
    let masterComp = null;
    let musicGain = null;
    let sfxGain = null;
    let analyser = null;
    let freqData = null;
    let bgAudioEl = null;
    let bgSourceNode = null;
    let audioStarted = false;
    let noiseBuffer = null;

    function ensureContext() {
      if (!audioCtx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        audioCtx = new AC();
        masterComp = audioCtx.createDynamicsCompressor();
        masterComp.threshold.value = -14;
        masterComp.knee.value = 18;
        masterComp.ratio.value = 6;
        masterComp.attack.value = 0.005;
        masterComp.release.value = 0.2;
        masterComp.connect(audioCtx.destination);

        analyser = audioCtx.createAnalyser();
        analyser.fftSize = 64;
        freqData = new Uint8Array(analyser.frequencyBinCount);

        musicGain = audioCtx.createGain();
        musicGain.gain.value = state.settings.musicMuted ? 0 : state.settings.musicVolume;
        musicGain.connect(analyser);
        analyser.connect(masterComp);

        sfxGain = audioCtx.createGain();
        sfxGain.gain.value = 0.32;
        sfxGain.connect(masterComp);

        const len = Math.floor(audioCtx.sampleRate * 1.5);
        noiseBuffer = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
        const ch = noiseBuffer.getChannelData(0);
        for (let i = 0; i < len; i++) ch[i] = Math.random() * 2 - 1;
      }
      return audioCtx;
    }

    async function startMusic(restartFromZero = false) {
      const ctxA = ensureContext();
      if (!ctxA) return false;
      if (ctxA.state === "suspended") {
        try {
          await ctxA.resume();
        } catch (_) {
          audioUnlockPill.classList.remove("hidden");
          return false;
        }
      }

      if (bgAudioEl) {
        if (restartFromZero) bgAudioEl.currentTime = 0;
        if (state.isPlaying && bgAudioEl.paused) {
          bgAudioEl.play().catch(() => {});
        }
        audioUnlockPill.classList.add("hidden");
        return true;
      }

      if (audioStarted) return true;
      audioStarted = true;
      audioUnlockPill.classList.add("hidden");

      const srcUrl = window.EMBEDDED_MUSIC_DATA_URI || "assets/background-music.mp3";
      bgAudioEl = new Audio(srcUrl);
      bgAudioEl.loop = true;
      bgAudioEl.crossOrigin = "anonymous";
      bgAudioEl.volume = 1.0;

      try {
        bgSourceNode = ctxA.createMediaElementSource(bgAudioEl);
        bgSourceNode.connect(musicGain);
      } catch (_) {
        bgAudioEl.volume = state.settings.musicMuted ? 0 : state.settings.musicVolume;
      }

      bgAudioEl.play().catch(() => {
        audioUnlockPill.classList.remove("hidden");
        audioStarted = false;
      });
      return true;
    }

    function setPlaying(playing) {
      if (!bgAudioEl) return;
      if (playing) bgAudioEl.play().catch(() => {});
      else bgAudioEl.pause();
    }

    function seekZero() {
      if (bgAudioEl) bgAudioEl.currentTime = 0;
    }

    function getAudioTime() {
      if (bgAudioEl && !bgAudioEl.paused && !bgAudioEl.seeking && bgAudioEl.currentTime > 0.05 && bgAudioEl.duration) {
        return bgAudioEl.currentTime % SHOW_DURATION;
      }
      return null;
    }

    function getBeatEnergy() {
      if (!analyser || !freqData) {
        const beatPhase = (state.totalTime * 2.0) % 1;
        return Math.exp(-beatPhase * 4.5) * 0.45;
      }
      analyser.getByteFrequencyData(freqData);
      let bass = 0;
      for (let i = 0; i < 6; i++) bass += freqData[i];
      return clamp(bass / (6 * 255), 0, 1);
    }

    function updateVolume() {
      const v = state.settings.musicMuted ? 0 : state.settings.musicVolume;
      if (musicGain && audioCtx) {
        musicGain.gain.setTargetAtTime(v, audioCtx.currentTime, 0.04);
      }
      if (bgAudioEl && !bgSourceNode) {
        bgAudioEl.volume = v;
      }
    }

    function playLaunch(xNorm) {
      if (!audioCtx || audioCtx.state !== "running" || !sfxGain) return;
      const now = audioCtx.currentTime;
      const pan = audioCtx.createStereoPanner();
      pan.pan.value = clamp((xNorm - 0.5) * 1.6, -0.9, 0.9);
      pan.connect(sfxGain);

      const osc = audioCtx.createOscillator();
      const g = audioCtx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(520 + Math.random() * 180, now);
      osc.frequency.exponentialRampToValueAtTime(1400 + Math.random() * 400, now + 0.55);
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.02, now + 0.08);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.65);
      osc.connect(g);
      g.connect(pan);
      osc.start(now);
      osc.stop(now + 0.68);
    }

    function playExplosion(xNorm, isWillow) {
      if (!audioCtx || audioCtx.state !== "running" || !sfxGain) return;
      const now = audioCtx.currentTime;
      const pan = audioCtx.createStereoPanner();
      pan.pan.value = clamp((xNorm - 0.5) * 1.6, -0.9, 0.9);
      pan.connect(sfxGain);

      const osc = audioCtx.createOscillator();
      const g = audioCtx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(140, now);
      osc.frequency.exponentialRampToValueAtTime(34, now + 0.42);
      g.gain.setValueAtTime(0.16, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.52);
      osc.connect(g);
      g.connect(pan);
      osc.start(now);
      osc.stop(now + 0.55);

      if (noiseBuffer) {
        const src = audioCtx.createBufferSource();
        src.buffer = noiseBuffer;
        const lp = audioCtx.createBiquadFilter();
        lp.type = "lowpass";
        lp.frequency.setValueAtTime(isWillow ? 2400 : 4000, now);
        lp.frequency.exponentialRampToValueAtTime(380, now + (isWillow ? 1.0 : 0.6));
        const ng = audioCtx.createGain();
        ng.gain.setValueAtTime(0.12, now);
        ng.gain.exponentialRampToValueAtTime(0.001, now + (isWillow ? 1.05 : 0.62));
        src.connect(lp);
        lp.connect(ng);
        ng.connect(pan);
        src.start(now);
        src.stop(now + 1.1);
      }
    }

    return {
      startMusic,
      setPlaying,
      seekZero,
      getAudioTime,
      getBeatEnergy,
      updateVolume,
      playLaunch,
      playExplosion
    };
  })();

  // =========================================================================
  // CACHED SKY + SKYLINE BACKGROUND & STARS
  // =========================================================================
  function buildBackground() {
    const w = Math.max(320, state.width);
    const h = Math.max(320, state.height);
    const sh = state.skylineHeight;

    bgCanvas.width = w;
    bgCanvas.height = h;
    const bctx = bgCtx;

    const skyGrad = bctx.createLinearGradient(0, 0, 0, h);
    skyGrad.addColorStop(0, "#010207");
    skyGrad.addColorStop(0.62, "#070918");
    skyGrad.addColorStop(1, "#0d0b20");
    bctx.fillStyle = skyGrad;
    bctx.fillRect(0, 0, w, h);

    const glowGrad = bctx.createLinearGradient(0, h - sh, 0, h);
    glowGrad.addColorStop(0, "rgba(255, 196, 120, 0)");
    glowGrad.addColorStop(0.55, "rgba(168, 85, 247, 0.1)");
    glowGrad.addColorStop(1, "rgba(15, 23, 42, 0.45)");
    bctx.fillStyle = glowGrad;
    bctx.fillRect(0, h - sh, w, sh);

    let x = 0;
    let seed = 42;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };

    while (x < w) {
      const bw = Math.floor(24 + rand() * 44);
      const bh = Math.floor(sh * (0.28 + rand() * 0.6));
      const by = h - bh;

      bctx.fillStyle = rand() > 0.5 ? "#060813" : "#090c1d";
      bctx.fillRect(x, by, bw + 1, bh);

      if (rand() > 0.72) {
        const ax = x + Math.floor(bw * 0.5);
        bctx.strokeStyle = "rgba(148, 163, 184, 0.35)";
        bctx.lineWidth = 1;
        bctx.beginPath();
        bctx.moveTo(ax, by);
        bctx.lineTo(ax, by - 10 - rand() * 14);
        bctx.stroke();
        bctx.fillStyle = "rgba(255, 196, 120, 0.75)";
        bctx.fillRect(ax - 1, by - 12, 2, 2);
      }

      for (let wy = by + 6; wy < h - 6; wy += 8) {
        for (let wx = x + 4; wx < x + bw - 4; wx += 6) {
          if (rand() > 0.68) {
            bctx.fillStyle = rand() > 0.25 ? "rgba(255, 196, 120, 0.36)" : "rgba(125, 211, 252, 0.28)";
            bctx.fillRect(wx, wy, 2, 3);
          }
        }
      }
      x += bw - 2;
    }
  }

  function buildStars() {
    const count = Math.min(110, Math.floor((state.width * state.height) / 11000));
    state.stars = [];
    for (let i = 0; i < count; i++) {
      state.stars.push({
        x: Math.random() * state.width,
        y: Math.random() * (state.height - state.skylineHeight * 0.7),
        r: 0.7 + Math.random() * 1.2,
        phase: Math.random() * Math.PI * 2,
        speed: 0.4 + Math.random() * 0.8
      });
    }
  }

  function computeLayout() {
    const w = state.width;
    const h = state.height;
    const isMobile = w < 640;
    const isShort = h < 520;

    state.skylineHeight = clamp(Math.round(h * (isShort ? 0.13 : 0.12)), 58, 125);

    const topReserve = isShort ? 4 : 8;
    const bottomReserve = isShort ? 48 : 62;
    const availH = Math.max(240, h - topReserve - bottomReserve);
    const availW = Math.max(240, w - (isMobile ? 4 : 20));

    const photoAspect = state.processedPhoto
      ? state.processedPhoto.width / state.processedPhoto.height
      : 0.88;

    let pW, pH;
    if (isMobile) {
      pW = availW;
      pH = pW / photoAspect;
      if (pH > availH * 0.97) {
        pH = availH * 0.97;
        pW = pH * photoAspect;
      }
    } else {
      pH = availH * 0.98;
      pW = pH * photoAspect;
      if (pW > availW * 0.95) {
        pW = availW * 0.95;
        pH = pW / photoAspect;
      }
    }

    const pX = (w - pW) * 0.5;
    const pY = topReserve + (availH - pH) * 0.46;

    state.portraitBox = { x: pX, y: pY, w: pW, h: pH };

    const gR = Math.min(w, availH) * (isMobile ? 0.37 : 0.34);
    state.globeCenter = {
      x: w * 0.5,
      y: topReserve + availH * 0.47,
      r: clamp(gR, 95, 250)
    };
  }

  function renderCachedPortrait() {
    if (!state.portraitField) return;
    const pb = state.portraitBox;
    const dpr = state.dpr;
    const pw = Math.max(1, Math.round(pb.w * dpr));
    const ph = Math.max(1, Math.round(pb.h * dpr));

    portraitCanvas.width = pw;
    portraitCanvas.height = ph;
    const pctx = portraitCtx;
    pctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    pctx.clearRect(0, 0, pb.w, pb.h);

    const cells = state.portraitField.cells;
    const fs = state.portraitField.fontSize;
    pctx.font = `700 ${fs.toFixed(1)}px "SFMono-Regular", Consolas, "Liberation Mono", Menlo, monospace`;
    pctx.textAlign = "center";
    pctx.textBaseline = "middle";

    for (let i = 0; i < cells.length; i++) {
      const cell = cells[i];
      const lx = cell.tx - pb.x;
      const ly = cell.ty - pb.y;
      const a = clamp(cell.fgAlpha * 0.98, 0.08, 1.0);
      pctx.fillStyle = `rgba(${cell.r}, ${cell.g}, ${cell.b}, ${a.toFixed(3)})`;
      pctx.fillText(cell.charPrimary, lx, ly);

      if (cell.isSilhouette || cell.isDrone) {
        pctx.fillStyle = `rgba(${Math.min(255, cell.r + 35)}, ${Math.min(255, cell.g + 35)}, ${Math.min(255, cell.b + 35)}, ${(a * 0.45).toFixed(3)})`;
        pctx.fillRect(lx - 0.8, ly - 0.8, 1.6, 1.6);
      }
    }


  }

  function rebuildPortraitAndDrones() {
    if (!state.processedPhoto) return;
    computeLayout();

    const isMobile = state.width < 640;
    state.portraitField = window.AsciiEngine.buildPortraitField(state.processedPhoto, {
      density: isMobile ? "high" : "ultra",
      brightness: state.settings.brightness,
      contrast: state.settings.contrast,
      colorIntensity: state.settings.colorIntensity,
      droneDensity: 1.0,
      portraitBox: state.portraitBox
    });

    renderCachedPortrait();

    const cells = state.portraitField.cells;
    const maxDrones = isMobile ? 750 : 1100;
    const step = Math.max(1, Math.floor(cells.length / maxDrones));
    const sampled = [];
    for (let i = 0; i < cells.length; i += step) sampled.push(cells[i]);

    const n = sampled.length;
    const goldenAngle = Math.PI * (3 - Math.sqrt(5));

    const spherePts = new Array(n);
    for (let i = 0; i < n; i++) {
      const gy = 1 - (i / Math.max(1, n - 1)) * 2;
      const rRing = Math.sqrt(Math.max(0, 1 - gy * gy));
      const theta = goldenAngle * i;
      spherePts[i] = {
        gx: Math.cos(theta) * rRing,
        gy: gy,
        gz: Math.sin(theta) * rRing,
        theta: theta
      };
    }

    spherePts.sort((a, b) => {
      const bandA = Math.round(a.gy * 12);
      const bandB = Math.round(b.gy * 12);
      if (bandA !== bandB) return bandA - bandB;
      return a.gx - b.gx;
    });

    sampled.sort((a, b) => {
      const bandA = Math.round(a.v * 12);
      const bandB = Math.round(b.v * 12);
      if (bandA !== bandB) return bandA - bandB;
      return a.u - b.u;
    });

    const drones = new Array(n);
    for (let i = 0; i < n; i++) {
      const cell = sampled[i];
      const sp = spherePts[i];

      const band = Math.sin(sp.gy * Math.PI * 3.0 + sp.theta * 2.0);
      let globeBucket = 0;
      if (band > 0.58) globeBucket = 1;
      else if (band < -0.65) globeBucket = 2;

      const faceBucket = pickFaceBucket(cell.r, cell.g, cell.b);
      const lx = state.width * (0.14 + 0.72 * ((sp.gx + 1) * 0.5));
      const ly = state.height - state.skylineHeight * (0.2 + 0.55 * cell.hash);

      const dx = cell.u - 0.5;
      const dy = cell.v - 0.45;
      const radialDist = clamp(Math.sqrt(dx * dx + dy * dy) * 1.4, 0, 1);

      drones[i] = {
        cell,
        gx: sp.gx,
        gy: sp.gy,
        gz: sp.gz,
        globeBucket,
        faceBucket,
        lx,
        ly,
        stagger: radialDist * 0.22,
        x: lx,
        y: ly,
        sz: 2.8
      };
    }
    state.drones = drones;

    state.shimmerSpots = [];
    for (let i = 0; i < cells.length; i += Math.max(1, Math.floor(cells.length / 85))) {
      const c = cells[i];
      if (c.fgAlpha > 0.45) {
        state.shimmerSpots.push({
          tx: c.tx,
          ty: c.ty,
          phase: c.hash * Math.PI * 2
        });
      }
    }
  }

  // =========================================================================
  // FULL-FRAME CLICK/TAP WAVE & FIREWORKS
  // =========================================================================
  function spawnWave(x, y) {
    const maxR = Math.hypot(state.width, state.height);
    state.waves.push({
      x,
      y,
      r: 6,
      maxR,
      speed: Math.max(state.width, state.height) * 0.55,
      alpha: 1
    });
  }

  function updateAndDrawWaves(dt) {
    if (state.waves.length === 0) return;
    for (let i = state.waves.length - 1; i >= 0; i--) {
      const wv = state.waves[i];
      wv.r += wv.speed * dt;
      wv.alpha = clamp(1 - wv.r / wv.maxR, 0, 1);
      if (wv.alpha <= 0.01) {
        state.waves.splice(i, 1);
        continue;
      }

      ctx.strokeStyle = `rgba(255, 224, 165, ${(wv.alpha * 0.48).toFixed(3)})`;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(wv.x, wv.y, wv.r, 0, Math.PI * 2);
      ctx.stroke();

      if (wv.r > 24) {
        ctx.strokeStyle = `rgba(125, 211, 252, ${(wv.alpha * 0.25).toFixed(3)})`;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(wv.x, wv.y, wv.r * 0.78, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
  }

  function spawnFirework(allowSound = true) {
    const w = state.width;
    const h = state.height;
    const pb = state.portraitBox;

    const sideChoice = Math.random();
    let targetX, targetY;
    if (sideChoice < 0.42 && pb.x > 40) {
      targetX = lerp(20, pb.x - 10, Math.random());
      targetY = lerp(h * 0.1, h * 0.42, Math.random());
    } else if (sideChoice < 0.84 && w - (pb.x + pb.w) > 40) {
      targetX = lerp(pb.x + pb.w + 10, w - 20, Math.random());
      targetY = lerp(h * 0.1, h * 0.42, Math.random());
    } else {
      targetX = lerp(w * 0.12, w * 0.88, Math.random());
      targetY = lerp(h * 0.04, Math.max(h * 0.12, pb.y - 6), Math.random());
    }

    const startX = clamp(targetX + (Math.random() - 0.5) * 70, 20, w - 20);
    const startY = h - state.skylineHeight * 0.4;
    const palettes = [
      ["#ffd28a", "#fff3d6", "#f59e0b"],
      ["#7dd3fc", "#e0f2fe", "#ffd28a"],
      ["#f9a8d4", "#fbcfe8", "#fff3d6"]
    ];
    const pal = palettes[Math.floor(Math.random() * palettes.length)];
    const isWillow = Math.random() < 0.45;

    state.fireworks.push({
      x: startX,
      y: startY,
      vx: (targetX - startX) / 0.85,
      vy: (targetY - startY) / 0.85 - 120,
      targetY,
      color: pal[0],
      palette: pal,
      isWillow,
      trail: [],
      age: 0,
      explodeAt: 0.72 + Math.random() * 0.25
    });

    if (allowSound) AudioEngine.playLaunch(startX / Math.max(1, w));
  }

  function updateAndDrawFireworks(dt) {
    const g = 185;
    for (let i = state.fireworks.length - 1; i >= 0; i--) {
      const fw = state.fireworks[i];
      fw.age += dt;
      fw.vy += g * dt * 0.65;
      fw.x += fw.vx * dt;
      fw.y += fw.vy * dt;
      fw.trail.push({ x: fw.x, y: fw.y });
      if (fw.trail.length > 6) fw.trail.shift();

      ctx.fillStyle = fw.color;
      for (let t = 0; t < fw.trail.length; t++) {
        const pt = fw.trail[t];
        ctx.globalAlpha = (t / fw.trail.length) * 0.75;
        ctx.fillRect(pt.x - 1.5, pt.y - 1.5, 3, 3);
      }

      if (fw.age >= fw.explodeAt || fw.y <= fw.targetY) {
        const count = fw.isWillow ? 32 : 26;
        const speedBase = fw.isWillow ? 92 : 130;
        for (let k = 0; k < count; k++) {
          const ang = (Math.PI * 2 * k) / count + (Math.random() - 0.5) * 0.14;
          const spd = speedBase * (0.45 + Math.random() * 0.65);
          state.fwParticles.push({
            x: fw.x,
            y: fw.y,
            vx: Math.cos(ang) * spd,
            vy: Math.sin(ang) * spd,
            color: fw.isWillow ? "#ffd28a" : fw.palette[k % fw.palette.length],
            alpha: 1,
            life: 0,
            maxLife: fw.isWillow ? 1.7 + Math.random() * 0.45 : 1.05 + Math.random() * 0.35,
            drag: fw.isWillow ? 0.965 : 0.955,
            size: fw.isWillow ? 2.2 : 2.5,
            isWillow: fw.isWillow
          });
        }
        AudioEngine.playExplosion(fw.x / Math.max(1, state.width), fw.isWillow);
        state.fireworks.splice(i, 1);
      }
    }

    for (let i = state.fwParticles.length - 1; i >= 0; i--) {
      const p = state.fwParticles[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        state.fwParticles.splice(i, 1);
        continue;
      }
      p.vx *= Math.pow(p.drag, dt * 60);
      p.vy *= Math.pow(p.drag, dt * 60);
      p.vy += (p.isWillow ? 90 : 128) * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.alpha = 1 - p.life / p.maxLife;

      ctx.globalAlpha = p.alpha * 0.88;
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x - p.size * 0.5, p.y - p.size * 0.5, p.size, p.size);
    }
    ctx.globalAlpha = 1;
  }

  // =========================================================================
  // MAIN RENDERING LOOP
  // =========================================================================
  function renderFrame(tShow, tGlobal) {
    ctx.drawImage(bgCanvas, 0, 0);

    ctx.fillStyle = "#e2e8f0";
    for (let i = 0; i < state.stars.length; i++) {
      const s = state.stars[i];
      ctx.globalAlpha = 0.28 + 0.34 * (0.5 + 0.5 * Math.sin(tGlobal * s.speed + s.phase));
      ctx.fillRect(s.x, s.y, s.r, s.r);
    }
    ctx.globalAlpha = 1;

    if (!state.hasStarted || !state.portraitField || state.drones.length === 0) return;

    // 25s Timeline (00:20 - 00:45):
    // 0.0 - 2.2s: Drones rise from behind skyline into 3D sphere
    // 2.2 - 5.0s: Classic Champagne-Gold 3D sphere rotates forward smoothly
    // 5.0 - 7.4s: Direct choreographed glide from sphere into her face (lands on lyrics at 7.0-7.4s!)
    // 7.4 - 22.5s: Pure ASCII portrait with glowing halo, ASCII eye blink, sparkles, click waves & fireworks
    // 22.5 - 24.1s: Smooth gather back into golden 3D sphere
    // 24.1 - 25.0s: Descend cleanly behind skyline
    let globeWeight = 0;
    let portraitWeight = 0;
    let launchWeight = 0;
    let globalAlpha = 1;

    if (tShow < 2.2) {
      const k = smootherstep(tShow / 2.2);
      launchWeight = 1 - k;
      globeWeight = k;
      globalAlpha = clamp(tShow / 0.45, 0, 1);
    } else if (tShow < 5.0) {
      globeWeight = 1;
    } else if (tShow < 7.4) {
      const k = smootherstep((tShow - 5.0) / 2.4);
      globeWeight = 1 - k;
      portraitWeight = k;
    } else if (tShow < 22.5) {
      portraitWeight = 1;
    } else if (tShow < 24.1) {
      const k = smootherstep((tShow - 22.5) / 1.6);
      portraitWeight = 1 - k;
      globeWeight = k;
    } else {
      const k = smootherstep((tShow - 24.1) / 0.9);
      globeWeight = 1 - k;
      launchWeight = k;
      globalAlpha = 1 - smootherstep((tShow - 24.5) / 0.5);
    }

    const beat = state.beatEnergy;
    const gc = state.globeCenter;
    const globePulse = 1 + globeWeight * beat * 0.04;
    const cosR = Math.cos(state.rotY);
    const sinR = Math.sin(state.rotY);
    const fov = gc.r * 3.1;

    const pb = state.portraitBox;
    const breathY = portraitWeight * 2.2 * Math.sin(tGlobal * 0.65);
    const pbCenterX = pb.x + pb.w * 0.5;
    const pbCenterY = pb.y + pb.h * 0.5 + breathY;

    // 1. Pulsing Atmospheric Glow
    const glowPulse = 0.85 + 0.15 * Math.sin(tGlobal * 1.8) + beat * 0.25;
    if (globeWeight > 0.05) {
      const gR = gc.r * 1.45 * glowPulse;
      const gGrad = ctx.createRadialGradient(gc.x, gc.y, gc.r * 0.15, gc.x, gc.y, gR);
      const ga = globeWeight * globalAlpha * 0.18;
      gGrad.addColorStop(0, `rgba(255, 210, 138, ${ga.toFixed(3)})`);
      gGrad.addColorStop(0.55, `rgba(125, 211, 252, ${(ga * 0.35).toFixed(3)})`);
      gGrad.addColorStop(1, "rgba(1, 2, 7, 0)");
      ctx.fillStyle = gGrad;
      ctx.beginPath();
      ctx.arc(gc.x, gc.y, gR, 0, Math.PI * 2);
      ctx.fill();
    }

    // Portrait cross-fades in cleanly AFTER circle particles have mostly assembled (0.68 -> 1.0)
    const portraitReveal = portraitWeight > 0.68 ? smootherstep((portraitWeight - 0.68) / 0.32) : 0;

    if (portraitReveal > 0.02) {
      const pR = Math.max(pb.w, pb.h) * 0.72 * glowPulse;
      const pGrad = ctx.createRadialGradient(pbCenterX, pbCenterY, pR * 0.1, pbCenterX, pbCenterY, pR);
      const pa = portraitReveal * globalAlpha * (0.24 + beat * 0.08);
      pGrad.addColorStop(0, `rgba(255, 210, 140, ${pa.toFixed(3)})`);
      pGrad.addColorStop(0.48, `rgba(168, 85, 247, ${(pa * 0.45).toFixed(3)})`);
      pGrad.addColorStop(1, "rgba(1, 2, 7, 0)");
      ctx.fillStyle = pGrad;
      ctx.beginPath();
      ctx.arc(pbCenterX, pbCenterY, pR, 0, Math.PI * 2);
      ctx.fill();
    }

    // 2. Pure ASCII Portrait + Pure-ASCII Eye-Closing Blink
    if (portraitReveal > 0.01) {
      const pAlpha = portraitReveal * globalAlpha * (0.94 + 0.06 * Math.sin(tGlobal * 1.8));
      ctx.globalAlpha = clamp(pAlpha, 0, 1);
      ctx.drawImage(portraitCanvas, pb.x, pb.y + breathY, pb.w, pb.h);
      ctx.globalAlpha = 1;
    }

    // 3. Direct Choreographed Drone Swarm (Sphere -> Face)
    const droneFade = portraitReveal < 0.99 ? (1 - portraitReveal * 0.88) * globalAlpha : 0;
    const hasWaves = state.waves.length > 0;
    if (droneFade > 0.02) {
      const drones = state.drones;
      const useFaceColor = portraitWeight > 0.45;

      for (let i = 0; i < drones.length; i++) {
        const d = drones[i];
        const localPW = portraitWeight > 0 && portraitWeight < 1
          ? clamp((portraitWeight - d.stagger * 0.4) / (1 - d.stagger * 0.4), 0, 1)
          : portraitWeight;
        const localGW = Math.max(0, 1 - localPW - launchWeight);

        const rx = d.gx * cosR - d.gz * sinR;
        const rz = d.gx * sinR + d.gz * cosR;
        const depth = fov / Math.max(40, fov + rz * gc.r);
        const globeX = gc.x + rx * gc.r * globePulse * depth;
        const globeY = gc.y + d.gy * gc.r * globePulse * depth;

        const px = d.cell.tx;
        const py = d.cell.ty + breathY;

        let x = d.lx * launchWeight + globeX * localGW + px * localPW;
        let y = d.ly * launchWeight + globeY * localGW + py * localPW;

        if (hasWaves) {
          for (let wi = 0; wi < state.waves.length; wi++) {
            const wv = state.waves[wi];
            const dx = x - wv.x;
            const dy = y - wv.y;
            const dist = Math.sqrt(dx * dx + dy * dy);
            const band = Math.abs(dist - wv.r);
            if (band < 36 && dist > 1) {
              const push = (1 - band / 36) * wv.alpha * 8;
              x += (dx / dist) * push;
              y += (dy / dist) * push;
            }
          }
        }

        d.x = x;
        d.y = y;
        d.sz = lerp(3.1 * depth, 2.4, localPW);
      }

      ctx.globalAlpha = droneFade * 0.92;
      if (!useFaceColor) {
        for (let b = 0; b < GLOBE_COLORS.length; b++) {
          ctx.fillStyle = GLOBE_COLORS[b];
          for (let i = 0; i < drones.length; i++) {
            const d = drones[i];
            if (d.globeBucket === b) {
              ctx.fillRect(d.x - d.sz * 0.5, d.y - d.sz * 0.5, d.sz, d.sz);
            }
          }
        }
      } else {
        for (let b = 0; b < FACE_PALETTE.length; b++) {
          ctx.fillStyle = FACE_PALETTE[b].hex;
          for (let i = 0; i < drones.length; i++) {
            const d = drones[i];
            if (d.faceBucket === b) {
              ctx.fillRect(d.x - d.sz * 0.5, d.y - d.sz * 0.5, d.sz, d.sz);
            }
          }
        }
      }
      ctx.globalAlpha = 1;
    }

    // 4. Live glowing shimmer sparkles + full-frame wave highlights
    if (portraitReveal > 0.35) {
      const sFade = portraitReveal * globalAlpha;
      ctx.fillStyle = "#fff4dc";
      for (let i = 0; i < state.shimmerSpots.length; i++) {
        const sp = state.shimmerSpots[i];
        let sx = sp.tx;
        let sy = sp.ty + breathY;
        let waveBoost = 0;

        if (hasWaves) {
          for (let wi = 0; wi < state.waves.length; wi++) {
            const wv = state.waves[wi];
            const dx = sx - wv.x;
            const dy = sy - wv.y;
            const dist = Math.sqrt(dx * dx + dy * dy);
            const band = Math.abs(dist - wv.r);
            if (band < 40 && dist > 1) {
              const wFactor = (1 - band / 40) * wv.alpha;
              sx += (dx / dist) * wFactor * 6.0;
              sy += (dy / dist) * wFactor * 6.0;
              waveBoost = Math.max(waveBoost, wFactor);
            }
          }
        }

        const tw = 0.5 + 0.5 * Math.sin(tGlobal * 2.0 + sp.phase);
        if (tw > 0.5 || waveBoost > 0.08) {
          const spSize = 2.4 + waveBoost * 2.8 + beat * 0.8;
          ctx.globalAlpha = clamp(sFade * ((tw - 0.5) * 1.2 + waveBoost * 0.9), 0, 1);
          ctx.fillRect(sx - spSize * 0.5, sy - spSize * 0.5, spSize, spSize);
        }
      }
      ctx.globalAlpha = 1;
    }
  }

  let lastTs = 0;
  let rafId = null;

  function tick(ts) {
    if (!lastTs) lastTs = ts;
    const rawDt = Math.min(0.05, Math.max(0.001, (ts - lastTs) / 1000));
    lastTs = ts;

    state.totalTime += rawDt;

    if (state.hasStarted && state.isPlaying) {
      state.showTime = (state.showTime + rawDt) % SHOW_DURATION;
      const audioT = AudioEngine.getAudioTime();
      if (audioT !== null) {
        let diff = audioT - state.showTime;
        if (diff > SHOW_DURATION * 0.5) diff -= SHOW_DURATION;
        if (diff < -SHOW_DURATION * 0.5) diff += SHOW_DURATION;
        if (Math.abs(diff) > 0.08) {
          state.showTime = (state.showTime + diff * 0.06 + SHOW_DURATION) % SHOW_DURATION;
        }
      }

      // Forward-only incremental rotation (never reverses during morph!)
      state.rotY += rawDt * 0.45;
      state.beatEnergy = lerp(state.beatEnergy, AudioEngine.getBeatEnergy(), 0.2);

      if (state.showTime > 2.2 && state.showTime < 22.5) {
        state.nextFireworkAt -= rawDt;
        if (state.nextFireworkAt <= 0) {
          spawnFirework(true);
          state.nextFireworkAt = 1.5 + Math.random() * 1.4;
        }
      }
    }

    renderFrame(state.showTime, state.totalTime);
    if (state.hasStarted && state.isPlaying) {
      updateAndDrawFireworks(rawDt);
      updateAndDrawWaves(rawDt);
    }

    rafId = requestAnimationFrame(tick);
  }

  function handleResize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = window.innerWidth;
    const h = window.innerHeight;
    state.width = w;
    state.height = h;
    state.dpr = dpr;

    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    computeLayout();
    buildBackground();
    buildStars();
    rebuildPortraitAndDrones();
  }

  async function initDefaultPhoto() {
    if (!window.DEFAULT_PORTRAIT_DATA_URI) return;
    const img = await window.PhotoProcessor.loadImageFromUrl(window.DEFAULT_PORTRAIT_DATA_URI);
    state.sourceImg = img;
    state.processedPhoto = window.PhotoProcessor.processImage(img);
    rebuildPortraitAndDrones();
  }

  function syncMusicButtonUI() {
    if (state.settings.musicMuted) {
      iconMusicOn.classList.add("hidden");
      iconMusicOff.classList.remove("hidden");
      btnMusic.classList.add("is-muted");
    } else {
      iconMusicOn.classList.remove("hidden");
      iconMusicOff.classList.add("hidden");
      btnMusic.classList.remove("is-muted");
    }
  }

  generateShowBtn.addEventListener("click", () => {
    welcomeModal.classList.add("hidden");
    state.hasStarted = true;
    state.showTime = 0;
    state.rotY = 0;
    state.fireworks = [];
    state.fwParticles = [];
    state.waves = [];
    state.isPlaying = true;
    iconPause.classList.remove("hidden");
    iconPlay.classList.add("hidden");
    playPauseLabel.textContent = "Pause";
    AudioEngine.startMusic(true);
  });

  audioUnlockPill.addEventListener("click", () => {
    AudioEngine.startMusic(false);
  });

  canvas.addEventListener("pointerdown", (e) => {
    if (!state.hasStarted) return;
    spawnWave(e.clientX, e.clientY);
  });

  btnReplay.addEventListener("click", () => {
    if (!state.hasStarted) {
      welcomeModal.classList.add("hidden");
      state.hasStarted = true;
      AudioEngine.startMusic(true);
    } else {
      AudioEngine.seekZero();
      AudioEngine.setPlaying(true);
    }
    state.showTime = 0;
    state.rotY = 0;
    state.fireworks = [];
    state.fwParticles = [];
    state.waves = [];
    state.isPlaying = true;
    iconPause.classList.remove("hidden");
    iconPlay.classList.add("hidden");
    playPauseLabel.textContent = "Pause";
    showToast("Replaying show");
  });

  btnPlayPause.addEventListener("click", () => {
    if (!state.hasStarted) return;
    state.isPlaying = !state.isPlaying;
    AudioEngine.setPlaying(state.isPlaying);
    if (state.isPlaying) {
      iconPause.classList.remove("hidden");
      iconPlay.classList.add("hidden");
      playPauseLabel.textContent = "Pause";
    } else {
      iconPause.classList.add("hidden");
      iconPlay.classList.remove("hidden");
      playPauseLabel.textContent = "Play";
    }
  });

  btnMusic.addEventListener("click", () => {
    AudioEngine.startMusic(false);
    state.settings.musicMuted = !state.settings.musicMuted;
    AudioEngine.updateVolume();
    saveAudioPrefs();
    syncMusicButtonUI();
  });

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) lastTs = 0;
  });

  if (typeof ResizeObserver !== "undefined") {
    const ro = new ResizeObserver(() => handleResize());
    ro.observe(document.body);
  }
  window.addEventListener("resize", handleResize);

  window.addEventListener("load", async () => {
    syncMusicButtonUI();
    handleResize();
    await initDefaultPhoto();
    if (!rafId) rafId = requestAnimationFrame(tick);
  });
})();
