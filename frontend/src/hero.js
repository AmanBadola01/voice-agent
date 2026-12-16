// Vocari hero animation engine: equaliser skyline + entrance motion.
// Framework-free on purpose; App.jsx mounts it once via initHero().
// Returns a cleanup function so React StrictMode remounts stay safe.
const DOT = 3;
const GAP = 2;
const PITCH = DOT + GAP;
const MAX_EXTRA = 3;
const SPEAK_X = 0.5;

function hash(n) {
  const s = Math.sin(n * 12.9898) * 43758.5453;
  return s - Math.floor(s);
}

// City-skyline profile: [x0, x1, height in dots] in normalized width.
// Gaps between towers read as short stubs.
const SKYLINE = [
  [0.0, 0.06, 10], [0.065, 0.13, 16], [0.135, 0.17, 6],
  [0.175, 0.26, 22], [0.265, 0.3, 5], [0.305, 0.375, 14],
  [0.38, 0.43, 22], [0.435, 0.47, 4], [0.475, 0.55, 18],
  [0.555, 0.6, 10], [0.605, 0.68, 22], [0.685, 0.73, 7],
  [0.735, 0.82, 17], [0.825, 0.865, 5], [0.87, 0.945, 15],
  [0.95, 1.01, 10],
];

function skylineHeight(u) {
  for (const [x0, x1, h] of SKYLINE) {
    if (u >= x0 && u < x1) return h;
  }
  return 2;
}

function dotColor(row) {
  // Lower rows melt into the pale sky base; upper rows stay white.
  const t = Math.min(1, row / 6);
  const lo = [234, 247, 250]; // #EAF7FA, matches the sky base
  const hi = [255, 255, 255];
  const c = lo.map((v, i) => Math.round(v + (hi[i] - v) * t));
  return `rgba(${c[0]},${c[1]},${c[2]},0.95)`;
}

function phraseLevel(t) {
  let cursor = 0.2;
  let i = 0;
  while (cursor < t + 5) {
    const phraseLen = 1.6 + hash(i) * 1.2;
    const pauseLen = 0.2 + hash(i + 100) * 0.3;
    if (t >= cursor && t < cursor + phraseLen) {
      const local = t - cursor;
      const syll = local * 6;
      const burst = Math.pow(Math.max(0, Math.sin(syll * Math.PI) * 0.55 + 0.45), 1.6);
      const env = 0.55 + 0.45 * Math.sin(local * 0.9 + hash(i) * 6);
      return Math.min(1, burst * env);
    }
    cursor += phraseLen + pauseLen;
    i++;
  }
  return 0;
}

function columnLevel(t, colIndex, colX, headX) {
  const ripple = Math.abs(colX - headX) / 520;
  const lvl = phraseLevel(Math.max(0, t - ripple - 0.05));
  const band = 0.45 + 0.55 * Math.sin(t * 1.35 + colIndex * 0.41);
  const nudge = 0.85 + 0.15 * hash(colIndex * 0.19 + Math.floor(t * 3));
  return lvl * band * nudge;
}

export function initHero() {
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const svg = document.getElementById('eqSvg');
  const eqWrap = document.getElementById('eqWrap');
  const micRing = document.getElementById('micRing');
  const micBtn = document.getElementById('micBtn');
  if (!svg || !eqWrap) return () => {};

  const columns = [];
  let totalDots = 0;
  let rafId = 0;
  let clock = null;
  let anim = null;

  function buildEq() {
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    columns.length = 0;
    totalDots = 0;
    const w = window.innerWidth;
    const h = eqWrap.clientHeight || 180;
    svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    const cols = Math.max(40, Math.floor(w / PITCH));
    const baseY = h * 0.94;

    for (let c = 0; c < cols; c++) {
      const x = c * PITCH;
      const baseline = baseY;
      const u = cols <= 1 ? 0 : c / (cols - 1);
      const tower = skylineHeight(u);
      const rest = Math.max(1, tower + Math.floor(hash(c * 1.7) * 4) - 1);
      const rects = [];
      for (let r = 0; r < rest + MAX_EXTRA; r++) {
        const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
        rect.setAttribute('width', DOT);
        rect.setAttribute('height', DOT);
        rect.setAttribute('rx', 0.5);
        rect.setAttribute('x', x);
        rect.setAttribute('fill', dotColor(r));
        rect.dataset.row = String(r);
        // Bottom rows dissolve: the wave field fades out, no hard lower edge.
        rect.dataset.alpha = r <= 0 ? '0' : r === 1 ? '0.35' : r === 2 ? '0.7' : '1';
        rect.style.opacity = r < rest ? rect.dataset.alpha : '0';
        const y = baseline - (r + 1) * PITCH;
        rect.setAttribute('y', y);
        svg.appendChild(rect);
        rects.push(rect);
        totalDots++;
      }
      columns.push({ x, baseline, rest, rects });
    }
  }

  function applyVoice(t) {
    const headX = window.innerWidth * SPEAK_X;
    let peak = 0;
    columns.forEach((col, i) => {
      const lvl = columnLevel(t, i, col.x + DOT / 2, headX);
      peak = Math.max(peak, lvl);
      const extra = Math.round(lvl * MAX_EXTRA);
      const show = col.rest + extra;
      col.rects.forEach((rect, r) => {
        rect.style.opacity = r < show ? rect.dataset.alpha : '0';
      });
    });
    const glow = reduced ? 0 : peak;
    if (micRing && micBtn) {
      micRing.style.opacity = String(0.15 + glow * 0.85);
      micRing.style.borderColor = `rgba(70, 220, 236, ${0.2 + glow * 0.75})`;
      micRing.style.transform = `scale(${1 + glow * 0.35})`;
      micBtn.style.boxShadow = `0 0 ${12 + glow * 28}px rgba(70, 220, 236, ${0.25 + glow * 0.55})`;
    }
  }

  function layoutStatic() {
    columns.forEach((col) => {
      col.rects.forEach((rect, r) => {
        rect.style.opacity = r < col.rest ? rect.dataset.alpha : '0';
      });
    });
    if (micRing) micRing.style.opacity = '0';
    if (micBtn) micBtn.style.boxShadow = 'none';
  }

  function onResize() {
    buildEq();
    layoutStatic();
  }

  buildEq();
  window.addEventListener('resize', onResize);

  if (!reduced) {
    document.getElementById('nav')?.classList.add('nav--in');
    document.getElementById('title')?.classList.add('hero__title--in');
    document.getElementById('sub')?.classList.add('hero__sub--in');
    document.getElementById('actions')?.classList.add('hero__actions--in');
    eqWrap.classList.add('stage__eq--in');
    document.getElementById('silhouette')?.classList.add('stage__silhouette--in');
    document.getElementById('cardAgent')?.classList.add('card--in-left');
    document.getElementById('cardChat')?.classList.add('card--in-right');

    clock = document.createElement('div');
    clock.style.display = 'none';
    document.body.appendChild(clock);
    anim = clock.animate([{ opacity: 1 }, { opacity: 1 }], {
      duration: 1e9,
      iterations: Infinity,
    });

    const tick = () => {
      const t = (anim.currentTime || 0) / 1000;
      if (t >= 1.1) applyVoice(t - 1.1);
      else layoutStatic();
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
  } else {
    layoutStatic();
  }

  console.info('[Vocari hero] equaliser dots:', totalDots);

  return () => {
    cancelAnimationFrame(rafId);
    window.removeEventListener('resize', onResize);
    try {
      anim?.cancel();
    } catch {
      /* already gone */
    }
    if (clock) clock.remove();
  };
}
