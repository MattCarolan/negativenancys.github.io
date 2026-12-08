(() => {
  'use strict';

  const gameUrl = new URL('./', document.currentScript.src);
  if (location.origin !== gameUrl.origin) {
    location.replace(gameUrl.href);
    return;
  }

  const homeUrl = new URL('../', gameUrl);
  const referrer = new URL(document.referrer || gameUrl.href);
  const fromHunt = location.hash === '#acorn-reward' && referrer.origin === homeUrl.origin &&
    (referrer.pathname === homeUrl.pathname || referrer.pathname === new URL('index.html', homeUrl).pathname);
  if (fromHunt) {
    cloudHopAccess.unlock();
    history.replaceState(null, '', gameUrl.href);
  }

  if (!cloudHopAccess.isUnlocked() && !fromHunt) {
    document.getElementById('cloud-hop-locked').hidden = false;
    addEventListener('pageshow', event => {
      if (event.persisted && cloudHopAccess.isUnlocked()) location.reload();
    });
    return;
  }
  document.getElementById('cloud-hop-game').hidden = false;

  const HEIGHT = 620;
  const TAKEOFF = 532;
  const PIPER_RECORD = 100_000;
  const COLOR_SCORE = 50_000;
  const NO_DURATION = .66;
  const BEST_KEY = 'negative-nancys.cloud-hop.best.v1';
  const GRAVITY = 1710;
  const BOUNCE = 683;
  const STEER_SPEED = 286;
  const GOLD = '#ffe3a1';
  const number = new Intl.NumberFormat('en');
  const $ = id => document.getElementById(id);
  const canvas = $('sky');
  const ctx = canvas.getContext('2d');
  const overlay = $('overlay');
  const title = $('overlay-title');
  const instructions = $('instructions');
  const start = $('start');
  const pause = $('pause');
  const spin = $('spin');
  const meter = $('meter');
  const powerMeter = $('power');
  const powerLabel = $('power-label');
  const scoreLabel = $('score');
  const recordName = $('record-name');
  const recordScore = $('record-score');
  const personalBest = $('personal-best');
  const portrait = document.querySelector('.portrait img');
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

  const meadow = new Image();
  meadow.src = new URL('../assets/home.jpg', document.currentScript.src).href;
  const grumpySprite = new URL('nancy-grumpy.png', gameUrl).href;
  const joyfulSprite = new Image();
  joyfulSprite.fetchPriority = 'low';
  joyfulSprite.src = new URL('nancy-hop.png', gameUrl).href;
  const nancy = new Image();
  nancy.alt = '';
  nancy.src = grumpySprite;
  portrait.src = grumpySprite;
  Object.assign(nancy.style, {
    position: 'absolute',
    top: '0',
    left: '0',
    pointerEvents: 'none',
    transformOrigin: '0 0',
    filter: 'drop-shadow(0 2px 1px #3c23453d)',
  });
  canvas.after(nancy);

  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const mix = (a, b, t) => a + (b - a) * t;
  const range = (min, max) => mix(min, max, Math.random());
  const cycle = (value, period) => ((value % period) + period) % period;
  const ramp = (color1, color2, t) => `rgb(${color1.map((c, i) => Math.round(mix(c, color2[i], t))).join(' ')})`;

  let width = 500;
  let scaleX = 1;
  let scaleY = 1;
  let cssScaleX = 1;
  let cssScaleY = 1;
  let mode = 'ready';
  let previousTime = 0;
  let sceneryTime = 0;
  let player;
  let clouds;
  let puffs;
  let route;
  let camera;
  let runTime;
  let score;
  let power;
  let highestLanding;
  let lastScore;
  let lastPower;
  let noUntil;
  let best = loadBest();
  let spinRequested = false;
  const keys = new Set();
  const pointers = new Map();
  const movement = new Map([['ArrowLeft', 'left'], ['KeyA', 'left'], ['ArrowRight', 'right'], ['KeyD', 'right']]);

  function loadBest() {
    try {
      const value = Number(localStorage.getItem(BEST_KEY));
      return Number.isSafeInteger(value) && value > 0 ? value : 0;
    } catch { return 0; }
  }

  function storeBest() {
    try { localStorage.setItem(BEST_KEY, String(best)); } catch { /* A private browser can block storage. */ }
  }

  function updateRecord() {
    recordName.textContent = best > PIPER_RECORD ? 'You' : 'Piper';
    recordScore.textContent = number.format(Math.max(PIPER_RECORD, best));
    personalBest.textContent = number.format(best);
  }

  function updateHud() {
    if (score !== lastScore) {
      scoreLabel.textContent = number.format(score);
      const sprite = score >= COLOR_SCORE ? joyfulSprite.src : grumpySprite;
      if (nancy.src !== sprite) {
        nancy.src = sprite;
        portrait.src = sprite;
      }
      lastScore = score;
    }
    if (power !== lastPower) {
      powerMeter.value = power;
      powerLabel.textContent = power === 100 ? 'Ready!' : `${power}%`;
      meter.classList.toggle('ready', power === 100);
      lastPower = power;
    }
    const spinDisabled = mode !== 'running' || power !== 100;
    if (spin.disabled !== spinDisabled) spin.disabled = spinDisabled;
  }

  function makeCloud(x, y, size, drift = 0, kind = 'still') {
    return { x, y, size, drift, kind, phase: range(0, Math.PI * 2), squash: 0 };
  }

  function reset() {
    player = { x: width * .49, y: TAKEOFF, vx: 0, vy: 0, facing: 1, boost: 0, squash: 0 };
    clouds = [
      makeCloud(player.x, TAKEOFF, 143),
      makeCloud(player.x, TAKEOFF - 87, 126),
      makeCloud(player.x + 69, TAKEOFF - 178, 116),
      makeCloud(player.x - 16, TAKEOFF - 269, 110),
      makeCloud(player.x - 100, TAKEOFF - 356, 102),
    ];
    route = clouds.at(-1);
    puffs = [];
    camera = 0;
    runTime = 0;
    score = 0;
    power = 0;
    noUntil = 0;
    highestLanding = TAKEOFF;
    spinRequested = false;
    lastScore = lastPower = -1;
    extendRoute();
    updateHud();
  }

  function extendRoute() {
    while (route.y > camera - 260) {
      const difficulty = clamp((TAKEOFF - route.y) / 10500, 0, 1);
      const size = range(96, 124) - difficulty * 49;
      const gap = range(79 + difficulty * 11, 96 + difficulty * 19);
      const jump = range(57, 115 + difficulty * 9);
      const boundary = size / 2 + 13;
      const direction = Math.random() < .5 ? -1 : 1;
      let x = route.x + direction * jump;
      if (x < boundary || x > width - boundary) x = route.x - direction * jump;
      x = clamp(x, boundary, width - boundary);
      const drift = difficulty > .18 && Math.random() < .12 + difficulty * .24 ? range(10, 23) : 0;
      route = makeCloud(x, route.y - gap, size, drift, drift ? 'drift' : 'still');
      clouds.push(route);

      if (width > 460 && Math.random() < .46 - difficulty * .18) {
        const side = clamp(width - x + range(-30, 30), 59, width - 59);
        if (Math.abs(side - x) > 125) clouds.push(makeCloud(side, route.y + range(-23, 23), range(60, 98), 0, 'side'));
      }
    }
  }

  function cloudX(cloud) {
    const limit = cloud.size / 2 + 7;
    return clamp(cloud.x + Math.sin(runTime * 1.7 + cloud.phase) * cloud.drift, limit, width - limit);
  }

  function scatter(x, y, color, count) {
    if (reducedMotion.matches) return;
    for (let i = 0; i < count; i++) {
      const life = range(.22, .7);
      puffs.push({ x, y, vx: range(-113, 113), vy: range(-91, 20), life, maxLife: life, size: range(2, 6), color });
    }
  }

  function begin() {
    const resuming = mode === 'paused';
    setMode('running');
    if (!resuming) {
      reset();
      player.vy = -BOUNCE;
      scatter(player.x, player.y, '#fffaf0', 12);
    }
    canvas.focus({ preventScroll: true });
  }

  function setMode(next) {
    mode = next;
    keys.clear();
    pointers.clear();
    spinRequested = false;
    document.querySelectorAll('.is-held').forEach(button => button.classList.remove('is-held'));
    overlay.hidden = next === 'running';
    nancy.hidden = next === 'over';
    overlay.classList.toggle('in-run', next === 'paused');
    pause.disabled = next === 'ready' || next === 'over';
    pause.title = pause.ariaLabel = next === 'paused' ? 'Resume game' : 'Pause game';
    pause.firstElementChild.textContent = next === 'paused' ? '\u25b6' : '\u2161';
    updateHud();
  }

  function togglePause(focus = true) {
    if (mode === 'paused') {
      begin();
    } else if (mode === 'running') {
      setMode('paused');
      title.textContent = 'Taking a breather?';
      instructions.textContent = 'Your next cloud is waiting.';
      start.textContent = 'Keep climbing';
      if (focus) start.focus({ preventScroll: true });
    }
  }

  function finish() {
    const personal = score > best;
    const newRecord = personal && score > PIPER_RECORD;
    if (personal) {
      best = score;
      storeBest();
      updateRecord();
    }
    setMode('over');
    title.textContent = newRecord ? 'New sky record!' : 'Back to earth!';
    instructions.textContent = `${number.format(score)} points${personal && !newRecord ? ' \u00b7 New personal best!' : ''}`;
    start.textContent = 'Climb again';
    start.focus({ preventScroll: true });
  }

  function directionHeld(way) {
    return [...keys].some(code => movement.get(code) === way) || [...pointers.values()].includes(way);
  }

  function step(dt) {
    runTime += dt;
    const direction = Number(directionHeld('right')) - Number(directionHeld('left'));
    const targetSpeed = direction * STEER_SPEED;
    player.vx = mix(player.vx, targetSpeed, Math.min(1, dt * (direction ? 17 : 23)));
    if (direction) player.facing = direction;
    player.x = clamp(player.x + player.vx * dt, 19, width - 19);
    player.squash = Math.max(0, player.squash - dt * 6);

    if (spinRequested && power === 100) {
      player.boost = .68;
      player.vy = Math.min(player.vy, -1015);
      power = 0;
      scatter(player.x, player.y - 38, GOLD, 23);
    }
    spinRequested = false;
    player.boost = Math.max(0, player.boost - dt);
    if (player.boost > 0 && Math.random() < dt * 24) scatter(player.x, player.y - 25, GOLD, 1);

    const previousY = player.y;
    player.vy += (player.boost > .43 ? GRAVITY * .57 : GRAVITY) * dt;
    player.y += player.vy * dt;

    if (player.vy > 0) {
      let landing = null;
      for (const cloud of clouds) {
        if (previousY > cloud.y || player.y < cloud.y || Math.abs(player.x - cloudX(cloud)) > cloud.size * .47 + 11) continue;
        if (!landing || cloud.y < landing.y) landing = cloud;
      }
      if (landing) {
        player.y = landing.y;
        player.vy = -BOUNCE;
        player.squash = landing.squash = 1;
        if (landing.y < highestLanding - 1) {
          highestLanding = landing.y;
          if (power < 100) {
            power = Math.min(100, power + 20);
            noUntil = runTime + NO_DURATION;
          }
        }
        scatter(player.x, player.y, '#fffaf0', 8);
      }
    }

    const peak = Math.max(score, Math.floor((TAKEOFF - player.y) * 2));
    if (score < COLOR_SCORE && peak >= COLOR_SCORE) {
      scatter(player.x, player.y - 70, '#fff1a7', 16);
      scatter(player.x, player.y - 34, '#fdb4e2', 12);
    }
    score = peak;
    camera = Math.min(camera, player.y - HEIGHT * .455);
    extendRoute();
    clouds = clouds.filter(cloud => cloud.y < camera + HEIGHT + 90);
    for (const cloud of clouds) cloud.squash = Math.max(0, cloud.squash - dt * 5);
    for (const puff of puffs) {
      puff.x += puff.vx * dt;
      puff.y += puff.vy * dt;
      puff.vy += 160 * dt;
      puff.life -= dt;
    }
    puffs = puffs.filter(puff => puff.life > 0);

    if (player.y > camera + HEIGHT + 80) finish();
    updateHud();
  }

  const palettes = [
    [[93, 170, 220], [193, 226, 247], [251, 217, 202]],
    [[115, 136, 220], [194, 174, 241], [252, 194, 174]],
    [[47, 72, 153], [128, 120, 208], [239, 172, 198]],
    [[28, 31, 86], [66, 73, 147], [160, 119, 194]],
  ];

  function sparkle(x, y, size, fill) {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.moveTo(x, y - size);
    ctx.quadraticCurveTo(x + size * .2, y - size * .17, x + size, y);
    ctx.quadraticCurveTo(x + size * .16, y + size * .22, x, y + size);
    ctx.quadraticCurveTo(x - size * .2, y + size * .18, x - size, y);
    ctx.quadraticCurveTo(x - size * .18, y - size * .15, x, y - size);
    ctx.fill();
  }

  function cloudShape() {
    ctx.beginPath();
    ctx.moveTo(-.42, .04);
    ctx.bezierCurveTo(-.57, .03, -.51, -.12, -.38, -.12);
    ctx.bezierCurveTo(-.35, -.22, -.22, -.24, -.16, -.18);
    ctx.bezierCurveTo(-.10, -.34, .11, -.32, .17, -.20);
    ctx.bezierCurveTo(.26, -.24, .37, -.19, .38, -.12);
    ctx.bezierCurveTo(.52, -.12, .58, .015, .44, .055);
    ctx.bezierCurveTo(.29, .099, -.26, .085, -.42, .04);
    ctx.closePath();
  }

  function distantCloud(x, y, size, alpha) {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(x, y);
    ctx.scale(size, size * .43);
    cloudShape();
    ctx.fillStyle = '#fff7f6';
    ctx.fill();
    ctx.restore();
  }

  function sky() {
    const rise = -camera;
    const phase = clamp(rise / 2350, 0, palettes.length - 1);
    const layer = Math.min(palettes.length - 2, Math.floor(phase));
    const palette = palettes[layer].map((color, i) => ramp(color, palettes[layer + 1][i], phase - layer));
    const gradient = ctx.createLinearGradient(0, 0, 0, HEIGHT);
    gradient.addColorStop(0, palette[0]);
    gradient.addColorStop(.69, palette[1]);
    gradient.addColorStop(1, palette[2]);
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, width, HEIGHT);

    const orbX = width * .78;
    const orbY = 142 + Math.sin(rise / 1000) * 22;
    const glow = ctx.createRadialGradient(orbX, orbY, 24, orbX, orbY, 128);
    glow.addColorStop(0, phase > 2 ? '#ffefc795' : '#fff5cdbe');
    glow.addColorStop(1, '#fff5cd00');
    ctx.fillStyle = glow;
    ctx.fillRect(orbX - 130, orbY - 130, 260, 260);
    ctx.fillStyle = '#fff3d9c9';
    ctx.beginPath();
    ctx.arc(orbX, orbY, 30, 0, Math.PI * 2);
    ctx.fill();

    for (let i = 0; i < 57; i++) {
      const x = cycle(i * 77.31 + 35, width);
      const y = cycle(i * 58.37 + camera * -.12, HEIGHT + 38) - 18;
      const light = .15 + (i % 4) * .11 + phase * .11;
      ctx.globalAlpha = light;
      if (i % 7 === 0) sparkle(x, y, 2.4 + i % 4, '#fff7df');
      else {
        ctx.fillStyle = '#fff7df';
        ctx.fillRect(x, y, i % 2 + 1, i % 2 + 1);
      }
    }
    ctx.globalAlpha = 1;

    const breeze = reducedMotion.matches ? 0 : sceneryTime;
    for (let i = 0; i < 12; i++) {
      const x = cycle(i * 179.3 + breeze * (2 + i % 3), width + 230) - 115;
      const y = cycle(i * 94.7 + rise * (.11 + i % 3 * .08), HEIGHT + 100) - 32;
      distantCloud(x, y, 130 + i % 5 * 52, .19 + i % 3 * .13);
    }

    const forestY = HEIGHT * .67 + rise * .43;
    if (forestY < HEIGHT && meadow.naturalWidth) {
      const oldWidth = Math.max(width, 480);
      const oldHeight = oldWidth * meadow.naturalHeight / meadow.naturalWidth;
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, forestY, width, HEIGHT - forestY);
      ctx.clip();
      ctx.drawImage(meadow, (width - oldWidth) / 2, forestY - oldHeight * .29, oldWidth, oldHeight);
      const mist = ctx.createLinearGradient(0, forestY, 0, forestY + 155);
      mist.addColorStop(0, palette[1]);
      mist.addColorStop(.28, '#d8e9f5cc');
      mist.addColorStop(1, '#efe3ff05');
      ctx.fillStyle = mist;
      ctx.fillRect(0, forestY, width, HEIGHT - forestY);
      ctx.restore();
      distantCloud(width * .13, forestY + 35, 265, .67);
      distantCloud(width * .91, forestY + 42, 240, .58);
    }
  }

  function drawCloud(cloud) {
    const y = cloud.y - camera;
    if (y < -30 || y > HEIGHT + 35) return;
    ctx.save();
    ctx.translate(cloudX(cloud), y + 5 + cloud.squash * 3);
    ctx.scale(cloud.size * (1 + cloud.squash * .075), 65 - cloud.squash * 11);

    ctx.save();
    ctx.translate(0, .085);
    cloudShape();
    ctx.fillStyle = cloud.kind === 'drift' ? '#6453ab74' : '#6779af77';
    ctx.fill();
    ctx.restore();

    const shade = ctx.createLinearGradient(0, -.28, 0, .1);
    shade.addColorStop(0, '#fffefb');
    shade.addColorStop(.47, cloud.kind === 'drift' ? '#f5e9ff' : '#fff6fa');
    shade.addColorStop(1, cloud.kind === 'drift' ? '#d5b4ea' : '#c8d7f8');
    cloudShape();
    ctx.fillStyle = shade;
    ctx.fill();
    ctx.lineWidth = .015;
    ctx.strokeStyle = '#fffbffab';
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(-.37, -.053);
    ctx.quadraticCurveTo(-.28, -.13, -.2, -.093);
    ctx.moveTo(.065, -.2);
    ctx.quadraticCurveTo(.12, -.19, .144, -.145);
    ctx.lineWidth = .019;
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#ffffffd9';
    ctx.stroke();
    ctx.restore();
  }

  function drawSpinTrail(x, y) {
    ctx.save();
    ctx.translate(x - player.facing * 27, y - 75);
    ctx.rotate(-.18 * player.facing);
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      const angle = reducedMotion.matches ? i * 1.5 : runTime * 18 + i * 1.5;
      ctx.ellipse(0, 0, 31 + i * 7, 6 + i * 2, 0, angle, angle + 3.4);
      ctx.strokeStyle = i === 1 ? '#f6ac66dc' : '#fff0b5e6';
      ctx.lineWidth = 3 - i * .65;
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawNancy(x, y, idle = false) {
    const boosting = !idle && player.boost > 0;
    const squash = player.squash * .09;
    const tilt = idle ? 0 : clamp(player.vx / 2600, -.13, .13);
    const whirl = boosting && !reducedMotion.matches ? Math.sin(runTime * 33) * .095 : 0;
    nancy.style.transform =
      `translate(${x * cssScaleX}px, ${y * cssScaleY}px) rotate(${tilt + whirl}rad) ` +
      `scale(${player.facing * (1 + squash)}, ${1 - squash}) ` +
      `translate(${-60 * cssScaleX}px, ${-106 * cssScaleY}px)`;
    if (boosting) drawSpinTrail(x, y);
  }

  function drawNoBubble(x, y) {
    const remaining = noUntil - runTime;
    if (remaining <= 0) return;

    const side = x + 104 > width ? -1 : 1;
    const centerX = clamp(x + side * 43, 29, width - 29);
    const centerY = Math.max(85, y - 117);
    const motion = !reducedMotion.matches;
    const scale = motion ? 1 + .1 * Math.sin(clamp((NO_DURATION - remaining) / .15, 0, 1) * Math.PI) : 1;

    ctx.save();
    ctx.translate(centerX, centerY);
    ctx.scale(scale, scale);
    ctx.globalAlpha = motion ? Math.min(1, remaining / .12) : 1;
    ctx.beginPath();
    const tailBase = side === 1 ? -6 : 17;
    ctx.moveTo(-15, -16);
    ctx.lineTo(15, -16);
    ctx.quadraticCurveTo(27, -16, 27, 0);
    ctx.quadraticCurveTo(27, 16, 17, 16);
    ctx.lineTo(tailBase, 16);
    ctx.lineTo(-side * 18, 25);
    ctx.lineTo(tailBase - 11, 16);
    ctx.lineTo(-17, 16);
    ctx.quadraticCurveTo(-27, 16, -27, 0);
    ctx.quadraticCurveTo(-27, -16, -15, -16);
    ctx.closePath();
    ctx.fillStyle = '#fff9ec';
    ctx.strokeStyle = '#553a6d';
    ctx.lineWidth = 1.8;
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#362450';
    ctx.font = '800 20px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('No!', 0, 1);
    ctx.restore();
  }

  function paint() {
    ctx.setTransform(scaleX, 0, 0, scaleY, 0, 0);
    sky();
    for (const cloud of clouds) drawCloud(cloud);
    for (const puff of puffs) {
      ctx.globalAlpha = puff.life / puff.maxLife;
      sparkle(puff.x, puff.y - camera, puff.size, puff.color);
    }
    ctx.globalAlpha = 1;
    if (mode === 'ready') {
      drawNancy(width * .49, TAKEOFF, true);
    } else if (mode !== 'over') {
      drawNancy(player.x, player.y - camera);
      drawNoBubble(player.x, player.y - camera);
    }
  }

  function resize() {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const formerWidth = width;
    width = clamp(HEIGHT * rect.width / rect.height, 330, 930);
    const ratio = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(rect.width * ratio);
    canvas.height = Math.round(rect.height * ratio);
    scaleX = canvas.width / width;
    scaleY = canvas.height / HEIGHT;
    cssScaleX = rect.width / width;
    cssScaleY = rect.height / HEIGHT;
    nancy.style.width = `${108 * cssScaleX}px`;
    nancy.style.height = `${108 * cssScaleY}px`;
    if (mode === 'ready') reset();
    else if (formerWidth !== width) {
      player.x = clamp(player.x * width / formerWidth, 19, width - 19);
      for (const cloud of clouds) cloud.x *= width / formerWidth;
      for (const puff of puffs) puff.x *= width / formerWidth;
    }
    paint();
  }

  function loop(time) {
    const elapsed = Math.min(Math.max(0, time - (previousTime || time)) / 1000, .045);
    previousTime = time;
    if (mode === 'running') {
      let remaining = elapsed;
      while (remaining > 0 && mode === 'running') {
        const dt = Math.min(remaining, 1 / 112);
        step(dt);
        remaining -= dt;
      }
    }
    if (mode === 'ready' || mode === 'running') {
      sceneryTime += elapsed;
      paint();
    }
    requestAnimationFrame(loop);
  }

  function bindDirection(button, way) {
    button.addEventListener('pointerdown', event => {
      if (mode !== 'running' || event.button !== 0) return;
      event.preventDefault();
      pointers.set(event.pointerId, way);
      button.setPointerCapture(event.pointerId);
      button.classList.add('is-held');
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      button.addEventListener(type, event => {
        pointers.delete(event.pointerId);
        if (![...pointers.values()].includes(way)) button.classList.remove('is-held');
      });
    }
  }

  document.addEventListener('keydown', event => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if ((event.code === 'Escape' || event.code === 'KeyP') && (mode === 'running' || mode === 'paused')) {
      event.preventDefault();
      if (!event.repeat) togglePause();
      return;
    }
    if (mode !== 'running') return;
    if (movement.has(event.code)) {
      event.preventDefault();
      keys.add(event.code);
    } else if (event.code === 'Space' && !event.target.closest('button')) {
      event.preventDefault();
      if (!event.repeat) spinRequested = true;
    }
  });
  document.addEventListener('keyup', event => keys.delete(event.code));
  start.addEventListener('click', begin);
  pause.addEventListener('click', () => togglePause());
  spin.addEventListener('click', () => { if (mode === 'running') spinRequested = true; });
  bindDirection($('left'), 'left');
  bindDirection($('right'), 'right');
  addEventListener('blur', () => { if (mode === 'running') togglePause(false); });
  document.addEventListener('visibilitychange', () => { if (document.hidden && mode === 'running') togglePause(false); });

  canvas.tabIndex = -1;
  updateRecord();
  reset();
  resize();
  new ResizeObserver(resize).observe(canvas);
  requestAnimationFrame(loop);
})();
