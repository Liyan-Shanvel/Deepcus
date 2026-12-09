/* The Focus creature, alive. Port of Shanvel's "Hyphen mark, alive" design (claude.ai artifact).
   Pure SVG drawn every frame: outline measured from the mark, spikes sway, eyes sit on a sphere,
   springs drive every move. mount(el) returns { setMood(name|null), poke() }. */
const Creature = (() => {
  const P = [700,700,700,700,700,700,700,700,700,700,700,700,700,700,691.8,638.2,589.1,542.7,499.9,460.7,425.1,393.1,364.7,339.4,316.1,294.6,279,274.1,277.7,284.6,292.2,300.6,309.9,319.4,329.1,339.1,348.2,354.6,357.6,357.1,352.9,343.6,327.6,304.9,279.6,256,236.4,223.5,219.4,221.6,226.3,232.1,238.1,244.4,251.5,259.4,267.4,275.9,284.7,292.6,298.6,302.2,303.4,302.2,298.4,291.4,280.7,265.4,247.9,231.5,216.8,203.2,190.7,180.6,174.5,173.2,175.8,180.6,186.9,194.1,201.8,209.8,218.1,227.5,238,248.8,259,267.6,273.8,277.6,279.4,279.1,276.3,271.6,265,256.1,245.7,235.2,225.5,216.5,208.1,200.6,193.9,187.2,181.4,177.1,175.7,178.8,187,198.3,211.9,227.5,245.3,265.7,289.4,316.6,347.4,381.9,419.8,461.4,506.6,555.5,606.95,662.95,700,700,700,700,700,700,700,700,700,700,700,700,700,700,700,700,700,700,700,700,700,700,700,700,700,700,700,700,700,700,700,700,700,700,700,700,700,700,700,700,700,700,700,700,700,700,700,700,700,700,700,700,700,700,700,700];
  const V = [27, 48, 75, 106], N = P.length;
  const EYES = [{ x: 177, y: 358.5 }, { x: 300, y: 330.5 }], REST = { x: 0.829, y: -0.561 };
  const MOODS = {
    idle:      { gx: 0.829, gy: -0.561, eye: 1, pup: 1, lid: 0, tilt: 0, cheek: 0, tx: 0, ty: 0, rot: 0, scl: 1, spike: 1, sway: 1, ripple: 0, breath: 1, bob: 0, bobHz: 1, wob: 0, sacc: 1, blink: 1 },
    curious:   { gx: 0.12, gy: -0.05, eye: 1.1, pup: 0.95, lid: 0, tilt: 0, cheek: 0, tx: 12, ty: -12, rot: -5, scl: 1.02, spike: 1.06, sway: 1.1, ripple: 0, breath: 0.8, bob: 0, bobHz: 1, wob: 2, sacc: 0.6, blink: 1 },
    happy:     { gx: 0.3, gy: -0.3, eye: 1.02, pup: 0, lid: 0, tilt: 0, cheek: 0.62, tx: 4, ty: -4, rot: 0, scl: 1.01, spike: 1.07, sway: 1.4, ripple: 0, breath: 0.6, bob: 9, bobHz: 1.25, wob: 3, sacc: 0, blink: 0 },
    thinking:  { gx: -0.72, gy: -0.66, eye: 0.97, pup: 0.9, lid: 0.2, tilt: 0, cheek: 0, tx: 0, ty: 0, rot: 3, scl: 1, spike: 1, sway: 0.4, ripple: 1, breath: 0.7, bob: 0, bobHz: 1, wob: 1, sacc: 0, blink: 0.6 },
    surprised: { gx: 0, gy: -0.08, eye: 1.16, pup: 0.55, lid: 0, tilt: 0, cheek: 0, tx: 8, ty: -10, rot: -2, scl: 1.03, spike: 1.2, sway: 0.25, ripple: 0, breath: 0.3, bob: 0, bobHz: 1, wob: 0, sacc: 0, blink: 0.2 },
    sleepy:    { gx: 0.25, gy: 0.55, eye: 1, pup: 0.95, lid: 0.6, tilt: 8, cheek: 0.1, tx: -6, ty: 14, rot: 4, scl: 0.99, spike: 0.86, sway: 0.5, ripple: 0, breath: 2.2, bob: 0, bobHz: 0.25, wob: 2.5, sacc: 0, blink: 0.25 },
    shy:       { gx: 0.62, gy: -0.6, eye: 1.04, pup: 1, lid: 0.12, tilt: 0, cheek: 0.16, tx: -78, ty: 104, rot: 7, scl: 0.97, spike: 0.92, sway: 0.7, ripple: 0, breath: 0.7, bob: 0, bobHz: 1, wob: 1, sacc: 0.5, blink: 1.4 }
  };
  const SHUFFLE = ['idle', 'curious', 'idle', 'happy', 'thinking', 'idle', 'surprised', 'sleepy', 'idle', 'shy'];

  // spike shape: split each spike into a base line plus its bump, so it can sway on its own
  const base = [], exc = [], win = [], seg = [];
  for (let k = 0; k < N; k++) {
    let g = -1;
    for (let i = 0; i < V.length - 1; i++) if (k >= V[i] && k <= V[i + 1]) g = i;
    if (g >= 0) {
      const a = V[g], b = V[g + 1], u = (k - a) / (b - a);
      base[k] = P[a] + (P[b] - P[a]) * u; win[k] = Math.sin(Math.PI * u); seg[k] = g + 1;
    } else {
      const v = k < V[0] ? V[0] : V[V.length - 1], d = Math.min(1, Math.abs(k - v) / 12);
      base[k] = P[v]; win[k] = d * d * (3 - 2 * d); seg[k] = k < V[0] ? 0 : 4;
    }
    exc[k] = P[k] - base[k];
  }

  let uid = 0;
  function mount(host) {
    const id = 'cr' + (++uid), NS = 'http://www.w3.org/2000/svg';
    const eye = i => `<g data-e="${i}"><circle r="51" fill="#000"/><circle fill="#fff"/><g><circle r="90" fill="#fff"/></g><circle fill="#fff"/></g>`;
    host.innerHTML = `<svg viewBox="0 0 600 600" width="100%" height="100%" aria-hidden="true" style="display:block">
      <defs><linearGradient id="${id}g" gradientUnits="userSpaceOnUse" x1="0" y1="60" x2="0" y2="600"><stop offset="0" stop-color="#2E2E2E"/><stop offset="1" stop-color="#0F0F0F"/></linearGradient>
      <mask id="${id}k" maskUnits="userSpaceOnUse" x="-400" y="-400" width="1400" height="1400"><rect x="-400" y="-400" width="1400" height="1400" fill="#fff"/>${eye(0)}${eye(1)}</mask></defs>
      <g><path fill="url(#${id}g)" mask="url(#${id}k)"/></g></svg>`;
    const svg = host.firstElementChild, body = svg.querySelector('svg > g'), path = body.firstElementChild;
    const E = [0, 1].map(i => { const g = svg.querySelector(`[data-e="${i}"]`), c = g.children; return { g, r: c[0], pup: c[1], lidG: c[2], lid: c[2].firstElementChild, cheek: c[3] }; });

    let s0 = 1 * 9301 + 49297;
    const rand = () => { s0 = (s0 * 9301 + 49297) % 233280; return s0 / 233280; };
    const phase = [0, 1.7, 3.1, 4.4, 5.6].map(p => p + rand() * 0.8);
    const sp = {};
    for (const k of Object.keys(MOODS.idle)) sp[k] = { x: MOODS.idle[k], v: 0, t: MOODS.idle[k], w: 9, z: 0.72 };
    for (const k of ['tx', 'ty', 'rot', 'scl']) { sp[k].w = 7; sp[k].z = 0.5; }
    for (const k of ['gx', 'gy']) { sp[k].w = 20; sp[k].z = 0.86; }
    sp.sq = { x: 0, v: 0, t: 0, w: 14, z: 0.32 };
    let t = 0, bobPhase = 0, nextSacc = 1 + rand() * 2, jit = { x: 0, y: 0 };
    let nextBlink = 1.5 + rand() * 3, blinkAt = -10, dbl = false;
    let mood = 'idle', auto = 'idle', nextShuffle = 2 + rand() * 2, forced = null, pokeUntil = -1, ptr = null, ptrAt = -10;
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

    addEventListener('pointermove', e => {
      const r = host.getBoundingClientRect(); if (!r.width) return;
      ptr = { x: (e.clientX - r.left) / r.width * 600, y: (e.clientY - r.top) / r.height * 600 }; ptrAt = t;
    }, { passive: true });

    function pick() {
      if (t < pokeUntil) return 'surprised';
      if (forced) return forced;
      if (t > nextShuffle) {
        let n = SHUFFLE[Math.floor(rand() * SHUFFLE.length)];
        if (n === auto) n = 'idle';
        auto = n;
        nextShuffle = t + (n === 'idle' ? 2.5 : n === 'surprised' ? 1.6 : 3.2) + rand() * 2;
      }
      return auto;
    }

    function step(dt) {
      t += dt;
      const name = pick();
      if (name !== mood) { if (name === 'surprised') sp.sq.v += 1.6; if (name === 'happy') sp.sq.v -= 0.8; mood = name; }
      const M = MOODS[name];
      for (const k of Object.keys(M)) sp[k].t = M[k];
      if (t > nextSacc) {                     // quick glances, then back
        const r = rand(), a = M.sacc;
        if (r < 0.4) jit = { x: 0, y: 0 };
        else if (r < 0.6) jit = { x: -M.gx * a, y: -M.gy * a };
        else if (r < 0.8) jit = { x: (-0.9 - M.gx) * a * 0.8, y: (0.1 - M.gy) * a * 0.8 };
        else jit = { x: (rand() - 0.5) * 0.5 * a, y: (0.6 - M.gy) * a * 0.6 };
        nextSacc = t + 1.2 + rand() * 2.6;
      }
      let gx = M.gx + jit.x, gy = M.gy + jit.y;
      if (ptr && t - ptrAt < 2.5 && name !== 'happy' && name !== 'thinking') {
        const dx = ptr.x - 238, dy = ptr.y - 345, d = Math.hypot(dx, dy), k = Math.min(1, d / 260) / (d || 1);
        gx = dx * k; gy = dy * k;
      }
      sp.gx.t = gx; sp.gy.t = gy;
      if (t > nextBlink && M.blink > 0) { blinkAt = t; dbl = rand() < 0.18; nextBlink = t + (2.2 + rand() * 4) / M.blink; }
      if (dbl && t - blinkAt > 0.3) { blinkAt = t; dbl = false; }
      let left = dt;
      while (left > 1e-6) {
        const h = Math.min(1 / 120, left); left -= h;
        for (const k in sp) { const q = sp[k]; q.v += (-2 * q.z * q.w * q.v - q.w * q.w * (q.x - q.t)) * h; q.x += q.v * h; }
      }
      bobPhase += dt * sp.bobHz.x * Math.PI * 2;
    }

    function draw() {
      const s = {}; for (const k in sp) s[k] = sp[k].x;
      const calm = reduce ? 0.25 : 1;
      const sway = [0, 0, 0, 0, 0], amp = [1, 1, 1, 1, 1];
      for (let i = 0; i < 5; i++) {
        const ph = phase[i];
        sway[i] = calm * (s.sway * (1.6 * Math.sin(1.3 * t + ph) + 0.6 * Math.sin(2.9 * t + ph * 1.7)) + s.ripple * 2.6 * Math.sin(5.2 * t - 1.2 * i));
        amp[i] = s.spike * (1 + calm * (0.03 * s.sway * Math.sin(1.9 * t + ph) + s.ripple * 0.07 * Math.sin(5.2 * t - 1.2 * i + 0.7)));
      }
      sway[0] = 0; sway[4] = 0;
      const breath = 1 + calm * 0.012 * s.breath * Math.sin(Math.PI * 2 * t / 3.4);
      const pts = [];
      for (let k = 0; k < N; k++) {
        const g = seg[k]; let e = exc[k];
        if (sway[g]) {
          const q = k - sway[g] * win[k], i0 = Math.floor(q), f = q - i0;
          const a = seg[i0] === g ? exc[i0] : 0, b = seg[i0 + 1] === g ? exc[i0 + 1] : 0;
          e = a + (b - a) * f;
        }
        const r = base[k] * breath + e * amp[g], th = -Math.PI + k / N * Math.PI * 2;
        pts.push([270 + r * Math.cos(th), 410 + r * Math.sin(th)]);
      }
      let d = 'M' + pts[0][0].toFixed(1) + ' ' + pts[0][1].toFixed(1);
      for (let i = 0; i < N; i++) {
        const p0 = pts[(i - 1 + N) % N], p1 = pts[i], p2 = pts[(i + 1) % N], p3 = pts[(i + 2) % N];
        d += 'C' + (p1[0] + (p2[0] - p0[0]) / 6).toFixed(1) + ' ' + (p1[1] + (p2[1] - p0[1]) / 6).toFixed(1) + ' ' +
          (p2[0] - (p3[0] - p1[0]) / 6).toFixed(1) + ' ' + (p2[1] - (p3[1] - p1[1]) / 6).toFixed(1) + ' ' + p2[0].toFixed(1) + ' ' + p2[1].toFixed(1);
      }
      path.setAttribute('d', d + 'Z');
      const bob = -Math.abs(Math.sin(bobPhase)) * s.bob, wob = Math.sin(bobPhase * 0.5 + 0.3) * s.wob;
      const tx = s.tx, ty = s.ty + bob + calm * 1.5 * s.breath * Math.sin(Math.PI * 2 * t / 3.4);
      body.setAttribute('transform', `translate(${tx.toFixed(2)} ${ty.toFixed(2)}) translate(120 600) rotate(${(s.rot + wob).toFixed(2)}) scale(${(s.scl * (1 + s.sq * 0.6)).toFixed(4)} ${(s.scl * (1 - s.sq)).toFixed(4)}) translate(-120 -600)`);
      const hx = s.gx - REST.x, hy = s.gy - REST.y, gl = Math.hypot(s.gx, s.gy), gk = gl > 1 ? 1 / gl : 1;
      let open = 1; const bt = t - blinkAt;
      if (bt >= 0 && bt < 0.26) { const p = bt / 0.26, c = p < 0.45 ? Math.sin(p / 0.45 * Math.PI / 2) : Math.cos((p - 0.45) / 0.55 * Math.PI / 2); open = 1 - 0.94 * c; }
      const mid = { x: 238.5, y: 344.5 };
      EYES.forEach((P0, i) => {
        const ex = mid.x + (P0.x - mid.x) * (1 - 0.05 * Math.abs(hx)) + hx * 7, ey = P0.y + hy * 5;
        const fore = 1 - 0.05 * hx * hx - 0.05 * (i === 0 ? Math.max(0, hx) : Math.max(0, -hx));
        const R = 51 * s.eye, lidEdge = -R - 1 + Math.max(0, s.lid) * (2 * R + 2), cheekEdge = R + 1 - Math.max(0, s.cheek) * (2 * R + 2);
        const o = E[i];
        o.g.setAttribute('transform', `translate(${ex.toFixed(2)} ${ey.toFixed(2)}) scale(${fore.toFixed(3)} ${Math.max(0.04, open).toFixed(3)})`);
        o.r.setAttribute('r', R.toFixed(2));
        o.pup.setAttribute('cx', (s.gx * gk * 37 * s.eye).toFixed(2)); o.pup.setAttribute('cy', (s.gy * gk * 37 * s.eye).toFixed(2));
        o.pup.setAttribute('r', Math.max(0, 22 * s.pup).toFixed(2));
        o.lid.setAttribute('cy', (lidEdge - 90).toFixed(2)); o.lidG.setAttribute('transform', `rotate(${(i === 0 ? -s.tilt : s.tilt).toFixed(2)})`);
        o.cheek.setAttribute('cy', (cheekEdge + R * 1.04).toFixed(2)); o.cheek.setAttribute('r', (R * 1.04).toFixed(2));
      });
    }

    let last = performance.now();
    const loop = now => {
      requestAnimationFrame(loop);
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      if (document.hidden) return;
      step(dt); draw();
    };
    step(0); draw(); requestAnimationFrame(loop);
    return {
      setMood: m => { forced = m && MOODS[m] ? m : null; },
      poke: () => { pokeUntil = t + 0.9; sp.sq.v += 2.2; blinkAt = t + 0.55; }
    };
  }
  return { mount };
})();
