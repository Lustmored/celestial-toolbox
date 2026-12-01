// Iridite: bot walki statkami — poluje na wrogów i omija zagrożenia, sterując wyłącznie wirtualnymi klawiszami WASD.
// Strzela autoshoot gry (player.ir.autoShoot); bot niczego nie dodaje ani nie zmienia w stanie gry poza wciśniętymi klawiszami.

const Hunter = (() => {
  const CFG = { horizon: 40, margin: 14, turnFrames: 12, standoffMax: 260, scan: 700, allowMouse: false, aimNear: 1500, aimFar: 400, softW: 80, softR: 8, orbW: 3000, autoUpgrade: true, chaseAcc: 0.2, crossW: 400, crossR: 450, dashPen: 25000 };
  const KEYS = ['KeyW', 'KeyA', 'KeyS', 'KeyD'];
  const KIND = { 0: 'rot', 1: 'rot', 2: 'rot', 4: 'rot', 6: 'rot', 9: 'rot', 10: 'rot', 5: 'omni', 8: 'omni', 11: 'omni', 3: 'mouse', 7: 'mouse' };
  let enabled = false, watchdog = null, target = null, lastPlan = null;
  const getArena = () => (typeof window.arena !== 'undefined' && window.arena) ? window.arena : (typeof arena !== 'undefined' && arena ? arena : null);
  const wrapD = (d, size) => { d %= size; return d > size / 2 ? d - size : d < -size / 2 ? d + size : d; };
  const angDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
  const alive = e => { try { return e.health.gt ? e.health.gt(0) : e.health > 0; } catch (_) { return true; } };
  // Bossowie bywają z `healthMax` zamiast `maxHealth` (np. Ritual Spirit) — bez tego wynik był NaN i boss nigdy nie zostawał celem.
  const hpFrac = e => { try { const m = e.maxHealth ?? e.healthMax; const f = Math.min(1, (e.health.div ? e.health.div(m) : new Decimal(e.health).div(m)).toNumber()); return Number.isFinite(f) ? f : 1; } catch (_) { return 1; } };
  const release = a => { if (a && a.keys) for (const k of KEYS) a.keys[k] = false; };
  const grid9 = []; for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) grid9.push([i, j]);
  const ROT_CANDS = [];
  for (const t2 of [-1, 0, 1]) ROT_CANDS.push([0, 0, 0, t2]);
  for (const dur of [8, 18, 32]) for (const tu of [-1, 0, 1]) for (const th of [-1, 0, 1]) for (const t2 of [-1, 0, 1]) ROT_CANDS.push([tu, th, dur, t2]);
  const ring16 = Array.from({ length: 16 }, (_, i) => i * Math.PI / 8);
  // emulate a mouse move through the game's own window 'pointermove' listener (arena.js 1565)
  // Celowanie: ustawiamy stan myszy areny (współrzędne canvasa, środek = statek) — to samo, co robi handler
  // pointermove gry, ale niezależne od tego, gdzie jest prawdziwy kursor. Ruch prawdziwej myszy nad grą nadpisze to na klatkę.
  const mouseTo = (a, dx, dy) => { a.mouseX = a.canvasWidth / 2 + dx; a.mouseY = a.canvasHeight / 2 + dy; };

  // ---- per-ship-class controllers: cands = action set, init/step = the game's own movement formulas, apply = inputs
  const CTRL = {
    rot: { // c = [turn, thrust, dur, thrust2]: przez `dur` klatek manewr (dowolny skręt + ciąg), potem powrót do celu
      // (skręt w stronę celu + ciąg thrust2). Dzięki temu bot może odbić w bok/tył i wrócić, zamiast cofać się po linii pocisku.
      cands: () => ROT_CANDS,
      init: s => ({ x: 0, y: 0, ang: s.angle || 0, vel: s.velocity || 0 }),
      step(q, [turn, thr, dur, thr2], t, c) {
        const s = c.s;
        let tr = turn, th = thr;
        if (t > dur) { // faza powrotu: obracaj się do (przewidywanej) pozycji celu
          th = thr2; tr = 0;
          if (c.target) {
            const bx = c.tx + (c.target.vx || 0) * t - q.x, by = c.ty + (c.target.vy || 0) * t - q.y;
            const d = angDiff(Math.atan2(by, bx), q.ang);
            tr = Math.abs(d) < s.rotationSpeed ? 0 : Math.sign(d);
          }
        }
        if (th) q.vel += th * (s.acceleration + c.ms * 0.1);
        else q.vel = q.vel > 0 ? Math.max(0, q.vel - s.deceleration) : Math.min(0, q.vel + s.deceleration);
        q.ang += tr * s.rotationSpeed;
        const mv = s.maxVelocity + c.ms; q.vel = Math.max(-mv, Math.min(mv, q.vel));
        q.x += Math.cos(q.ang) * q.vel; q.y += Math.sin(q.ang) * q.vel;
      },
      aimCost(q, [turn, thr, dur, thr2], bearing, d, c) {
        let w = d < c.range * 1.2 ? CFG.aimNear : CFG.aimFar;
        if (c.st == 10 && c.a.awaitingShotCharge) w *= 3;  // railgun fires 21 frames after charging starts: hold aim
        let aim = Math.abs(angDiff(bearing, q.ang)) * w;
        // sniper (4) auto-aims and auto-turns only while NO movement key is held (arena.js 1761, 2282)
        if (c.st == 4) { if (dur == 0 && !thr2 && c.tDist < 600) aim = 0; else aim += 60; }
        return aim;
      },
      apply(a, [turn, thr, dur, thr2], c) {
        let tr = turn, th = thr;
        if (dur == 0) {
          th = thr2; tr = 0;
          if (c.target) { const d = angDiff(c.aimAng, c.s.angle || 0); tr = Math.abs(d) < c.s.rotationSpeed ? 0 : Math.sign(d); }
          if (c.st == 4 && !thr2) tr = 0; // sniper: niech gra sama celuje
        }
        a.keys.KeyA = tr < 0; a.keys.KeyD = tr > 0; a.keys.KeyW = th > 0; a.keys.KeyS = th < 0;
      },
      horizon: 55,
    },
    omni: { // c = [A(-1)/D(+1), W(-1)/S(+1)]; lerp 0.16 toward maxSpeed, x0.995 (arena.js 2481-2542)
      cands: () => grid9,
      init: s => ({ x: 0, y: 0, vx: s.vx || 0, vy: s.vy || 0 }),
      step(q, [ix, iy, dash, dang], t, c) {
        // Marcel (11): dash = impuls (36 + 3,5·ruch)·dashSpeed w stronę kursora, potem 16 klatek wyhamowania ×0,96 (arena.js 1640, 2502)
        if (dash && t == 1) { q.vx = Math.cos(dang) * c.dashSp; q.vy = Math.sin(dang) * c.dashSp; q.dash = 16; }
        if (q.dash > 0) { q.dash--; q.vx *= 0.96; q.vy *= 0.96; }
        else {
          const mx = (c.s.maxVelocity || 3.5) + c.ms, len = Math.hypot(ix, iy) || 1;
          q.vx += ((ix ? ix / len * mx : 0) - q.vx) * 0.16; q.vy += ((iy ? iy / len * mx : 0) - q.vy) * 0.16;
          q.vx *= 0.995; q.vy *= 0.995;
        }
        q.x += q.vx; q.y += q.vy;
      },
      aimCost: () => 0, // gun/laser/knife follow the mouse, independent of movement
      horizon: 50, // bomby krzyżowe Aniciffo wybuchają po 45 klatkach — horyzont musi je obejmować
      apply(a, [ix, iy, dash, dang], c) {
        if (dash && typeof a.marcelDash === 'function') a.marcelDash(a.canvasWidth / 2 + Math.cos(dang) * 200, a.canvasHeight / 2 + Math.sin(dang) * 200);
        a.keys.KeyA = ix < 0; a.keys.KeyD = ix > 0; a.keys.KeyW = iy < 0; a.keys.KeyS = iy > 0;
        if (CFG.allowMouse && c.target) { const k = Math.min(1, 300 / (c.tDist || 1)); mouseTo(a, Math.cos(c.aimAng) * c.tDist * k, Math.sin(c.aimAng) * c.tDist * k); }
      },
    },
    mouse: { // rammers 3 (roll) / 7 (dash): no key input; cand = cursor point [dx, dy] relative to the ship (arena.js 2203-2263)
      cands(c) {
        const pts = [];
        for (const r of [150, 300]) for (const h of ring16) pts.push([Math.cos(h) * r, Math.sin(h) * r]);
        // Stinger: kursor dokładnie na przewidywanej pozycji celu (dash leci do punktu kursora)
        for (const e of c.aimTargets || []) for (const lead of [10, 20, 30]) pts.push([e.x + e.vx * lead, e.y + e.vy * lead]);
        return pts;
      },
      init: s => ({ x: 0, y: 0, vx: s.vx || 0, vy: s.vy || 0 }),
      step(q, [px, py], t, c) {
        const h = Math.atan2(py, px);
        if (c.st == 3) {
          const sp = Math.min(1, Math.max(0, (Math.hypot(px, py) - 100) / 200));
          q.vx += Math.cos(h) * sp * c.ms / 5; q.vy += Math.sin(h) * sp * c.ms / 5;
        } else if (t == 1) { // dash: prędkość max(12, dystans/30) w stronę punktu, potem wyhamowanie
          const sp = Math.max(12, Math.hypot(px, py) / 30);
          q.vx = Math.cos(h) * sp; q.vy = Math.sin(h) * sp;
        }
        q.x += q.vx; q.y += q.vy; q.vx *= c.s.deceleration; q.vy *= c.s.deceleration;
      },
      aimCost: () => 0,
      apply(a, [px, py]) { release(a); mouseTo(a, px, py); },
    },
  };

  // Zagrożenia z niestandardową trajektorią. Zwraca { any, frozen, start() } — start() daje funkcję (q, t, inv) → koszt,
  // ze stanem na jeden symulowany manewr (np. czy cios po dashu bossa już padł).
  const HIT = t => 1e5 / (1 + t * 0.1);
  // Czas lotu noża Marcela na odległość d (arena.js 1687 i 2681): start 16+ruch, ×0,9/kl. do 36 kl., 10 kl. postoju,
  // potem +1,5/kl. do 26 + 1,5·ruch. Liczba klatek (z limitem 140 = życie noża).
  // Punkt przechwycenia dla noża: ruch celu symulowany jak w SB_updateMovement (a·=dax, v+=a, v·=dv), a jeśli cel
  // przyspiesza (np. ⁸Li), zakładamy, że co klatkę kieruje przyspieszenie na statek. Zwraca [x, y] względem statku.
  const KNIFE_D = new Map();
  function knifeDist(ms) {
    const k = Math.round((ms || 0) * 100);
    if (KNIFE_D.has(k)) return KNIFE_D.get(k);
    const out = [0]; let x = 0, v = 16 + (ms || 0), ph = 0, pt = 0; const vmax = 26 + 1.5 * (ms || 0);
    for (let t = 1; t <= 140; t++) {
      pt++;
      if (ph === 0) { v *= 0.9; if (pt >= 36 || v < 0.1) { ph = 1; pt = 0; v = 0; } }
      else if (ph === 1) { if (pt >= 10) { ph = 2; pt = 0; } }
      else v = Math.min(vmax, v + 1.5);
      x += v; out.push(x);
    }
    KNIFE_D.set(k, out); return out;
  }
  function knifeIntercept(e, x, y, ms) {
    const K = knifeDist(ms);
    let vx = e.vx || 0, vy = e.vy || 0;
    const am = Math.hypot(e.ax || 0, e.ay || 0), dv = e.dvx ?? 1, da = e.dax ?? 1, r = (e.radius || 18) * 0.6;
    // ⁶⁰Co: namierzanie (dashState 1) — prawie stoi (v·0,82/kl.), po dashTimer klatkach szarża 19 px/kl. w stronę dashAng
    let wind = e.dashState === 1 ? (e.dashTimer || 0) : -1;
    for (let t = 1; t < K.length; t++) {
      if (wind >= 0) {
        if (wind > 0) { vx *= 0.82; vy *= 0.82; wind--; }
        else { vx = Math.cos(e.dashAng || 0) * 19; vy = Math.sin(e.dashAng || 0) * 19; wind = -1; }
      } else if (am > 0.01 && e.dashState !== 2) { const d = Math.hypot(x, y) || 1; vx += -x / d * am * da; vy += -y / d * am * da; }
      vx *= dv; vy *= (e.dvy ?? dv); x += vx; y += vy;
      if (K[t] + r >= Math.hypot(x, y)) return [x, y];
    }
    return null;
  }
  function knifeTof(d, ms) {
    let x = 0, v = 16 + (ms || 0), ph = 0, pt = 0; const vmax = 26 + 1.5 * (ms || 0);
    for (let t = 1; t <= 140; t++) {
      pt++;
      if (ph === 0) { v *= 0.9; if (pt >= 36 || v < 0.1) { ph = 1; pt = 0; v = 0; } }
      else if (ph === 1) { if (pt >= 10) { ph = 2; pt = 0; } }
      else v = Math.min(vmax, v + 1.5);
      x += v; if (x >= d) return t;
    }
    return 140;
  }
  function buildSpecial(a, s, rel, shipR) {
    const W = a.width, H = a.height, beams = [], rings = [], slashes = [], rushes = [], knives = [];
    let frozen = false;
    const knifePath = (b, delay, N) => { // replika SB_projectiles.marcelKnife.tick + ruch pocisku
      const [x0, y0] = rel(b); let x = x0, y = y0, sp = b.currentSpeed || 0, ph = b.knifePhase || 0, pt = b.phaseTimer || 0;
      const out = [[x, y]];
      for (let t = 1; t <= N; t++) {
        if (delay > 0) { delay--; out.push([x, y]); continue; }
        pt++;
        if (ph === 0) { sp *= 0.9; if (pt >= 20 || sp < 0.8) { ph = 1; pt = 0; sp = 0; } }
        else if (ph === 1) { if (pt >= 10) { ph = 2; pt = 0; } }
        else sp = Math.min(b.maxSpeed || 24, sp + 2);
        x += Math.cos(b.ang) * sp; y += Math.sin(b.ang) * sp; out.push([x, y]);
      }
      return out;
    };
    const N = 60;
    for (const b of a.bullets) if ((b.isKnife || b.type === 'marcelKnife') && b.fromEnemy && !b._hitPlayer) knives.push({ p: knifePath(b, b.suspended ? 1e9 : 0, N), r: (b.radius || 7) + shipR + CFG.margin });
    for (const e of a.enemies) {
      if (e._pausedBoss) continue;
      const [ex, ey] = rel(e);
      for (const bomb of e.gridBombs || []) { // krzyż dwóch nieskończonych wiązek przez bombę; aktywny 20 klatek po zapłonie
        if (bomb.hitPlayer && !(bomb.fuse > 0)) continue;
        const [bx, by] = rel(bomb), t0 = bomb.fuse > 0 ? bomb.fuse + 1 : 1, t1 = bomb.fuse > 0 ? bomb.fuse + 20 : bomb.detonating;
        beams.push({ bx, by, vx: bomb.vx || 0, vy: bomb.vy || 0, ang: bomb.angle || 0, t0, t1, hw: 14 + 14 + CFG.margin });
      }
      for (const w of e.shockwaves || []) { // rozszerzający się pierścień; dash (prędkość ≥ 16) przez niego przelatuje
        if (w.hitPlayer || w.passedShip) continue;
        const [wx, wy] = rel(w);
        rings.push({ wx, wy, r: w.radius, sp: w.speed || 0, life: w.life ?? 999, max: w.maxRadius ?? 1e9, hw: (w.thickness || 20) / 2 + 14 + CFG.margin / 2 });
      }
      for (const k of e.suspendedKnives || []) knives.push({ p: knifePath(k, Math.max(0, (e.attackTimer || 0) - 1), N), r: (k.radius || 7) + shipR + CFG.margin });
      if (e.currentAttack === 'timeStop' && e.frozenPlayerPos) frozen = true;
      // Aniciffo: dash z cięciem — namierzanie do klatki 27 licznika, potem lot 48 px/kl. (×0,988); cios przy zbliżeniu < 110
      // albo na końcu (licznik 11): trafia, gdy statek < 215 px i w łuku ±1,5 rad przed bossem.
      if (e.currentAttack === 'dashSlash' && e.attackTimer > 10 && !e.slashHit)
        slashes.push({ ex, ey, vx: e.vx || 0, vy: e.vy || 0, timer: e.attackTimer, aim: e.aimAng || 0, launched: e.attackTimer <= 26, speed: 48, launchAt: 27, decay: 0.988 });
      // Klon Marcela: szarża 42 px/kl. po namierzaniu (licznik 33) — groźny sam kontakt z ciałem
      if (e.currentAttack === 'dash' && e.attackTimer > 14 && e.boss)
        rushes.push({ ex, ey, vx: e.vx || 0, vy: e.vy || 0, timer: e.attackTimer, aim: e.aimAng || 0, launched: e.attackTimer <= 32, r: (e.radius || 32) + shipR + CFG.margin });
    }
    const any = beams.length + rings.length + slashes.length + rushes.length + knives.length > 0;
    const start = () => {
      const sl = slashes.map(o => ({ ...o, x: o.ex, y: o.ey, done: false }));
      const ru = rushes.map(o => ({ ...o, x: o.ex, y: o.ey }));
      return (q, t, inv, acc) => {
        let cost = 0;
        const hit = h => { cost += h; if (acc) acc.hit += h; };
        const sp = Math.hypot(q.vx || 0, q.vy || 0);
        for (const b of beams) {
          const dec = (1 - Math.pow(0.92, Math.min(t, 40))) / 0.08, px = b.bx + b.vx * dec, py = b.by + b.vy * dec;
          if (t < b.t0 || t > b.t1 || inv) continue;
          const dx = q.x - px, dy = q.y - py, ca = Math.cos(b.ang), sa = Math.sin(b.ang);
          const p1 = Math.abs(-dx * sa + dy * ca), p2 = Math.abs(dx * ca + dy * sa), d = Math.min(p1, p2) - b.hw;
          if (d < 0) hit(HIT(t)); else cost += CFG.softW * Math.exp(-d / CFG.softR);
        }
        for (const r of rings) {
          if (t > r.life) continue;
          const R = r.r + r.sp * t; if (R > r.max) continue;
          const d = Math.abs(Math.hypot(q.x - r.wx, q.y - r.wy) - R) - r.hw;
          if (d < 0 && !inv && sp < 16) hit(HIT(t));
        }
        for (const k of knives) {
          const p = k.p[Math.min(t, k.p.length - 1)], d = Math.hypot(q.x - p[0], q.y - p[1]) - k.r;
          if (!inv) { if (d < 0) hit(HIT(t)); else cost += CFG.softW * Math.exp(-d / CFG.softR); }
        }
        for (const o of sl) { // symulacja bossa klatka po klatce (licznik maleje o 1/kl.)
          if (o.done) continue;
          const timer = o.timer - t;
          if (!o.launched) {
            o.vx *= 0.8; o.vy *= 0.8;
            if (timer + 1 === o.launchAt) { o.aim = Math.atan2(q.y - o.y, q.x - o.x); o.vx = Math.cos(o.aim) * o.speed; o.vy = Math.sin(o.aim) * o.speed; o.launched = true; }
          } else if (timer > 10) { o.vx *= o.decay; o.vy *= o.decay; }
          o.x += o.vx; o.y += o.vy;
          if (o.launched && timer <= 26 && timer > 10) {
            const dx = q.x - o.x, dy = q.y - o.y, d = Math.hypot(dx, dy);
            if (d < 110 || timer === 11) {
              o.done = true;
              if (!inv && d < 215 + CFG.margin && Math.abs(angDiff(Math.atan2(dy, dx), o.aim)) < 1.5 + 0.1) hit(HIT(t));
            }
          }
          if (timer <= 10) o.done = true;
        }
        for (const o of ru) {
          const timer = o.timer - t;
          if (timer <= 14) continue;
          if (!o.launched) { o.vx *= 0.84; o.vy *= 0.84; if (timer + 1 === 33) { o.aim = Math.atan2(q.y - o.y, q.x - o.x); o.vx = Math.cos(o.aim) * 42; o.vy = Math.sin(o.aim) * 42; o.launched = true; } }
          else { o.vx *= 0.96; o.vy *= 0.96; }
          o.x += o.vx; o.y += o.vy;
          if (!inv && Math.hypot(q.x - o.x, q.y - o.y) < o.r) hit(HIT(t));
        }
        return cost;
      };
    };
    return { any, frozen, start };
  }

  function hunterTick() {
    const a = getArena();
    if (!a || !a.ship || !a.running) return;
    const st = window.player.ir.shipType, s = a.ship, kind = KIND[st] || 'rot', ctl = CTRL[kind], ram = kind == 'mouse';
    // not driven: menus (upgrade choice/pause), mobile controls (game ignores keys), mouse-only ships unless allowed
    if (!enabled || window.player.ir.menu != 0 || window.player.ir.mobileControls > 0) return release(a);
    const W = a.width, H = a.height, ms = a.shipStats.moveSpeed || 0, shipR = ram ? s.radius : 12; // hitbox: arena.js 2921/2972
    const rel = o => [wrapD(o.x - s.x, W), wrapD(o.y - s.y, H)];

    // ---- common core 1: threats in ship-relative wrapped coords
    const T = [];
    const add = (o, r, w, vx, vy, chase) => {
      const [x, y] = rel(o);
      if (Math.hypot(x, y) - r < CFG.scan) T.push({ x, y, vx: vx || 0, vy: vy || 0, r: r + shipR + CFG.margin, w, chase, damp: o.dvx || 0.975 });
    };
    // Wrogowie (np. Delta Ship) potrafią nagle przyspieszyć w stronę statku — zakładamy najgorszy przypadek:
    // pościg z przyspieszeniem CFG.chaseAcc/klatkę zamiast ruchu jednostajnego.
    if (!ram) { // rammers WANT body contact (they take 1/50 body damage)
      for (const e of a.enemies) if (!e.attached && !e._pausedBoss) add(e, e.radius || 20, 1, e.vx, e.vy, CFG.chaseAcc > 0);
      for (const e of a.asteroids) if (!e._pausedBoss) add(e, e.radius || e.size || 20, 1, e.vx, e.vy);
    }
    for (const b of a.bullets) {
      if (!(b.fromEnemy || b.vampireSpear) || b._hitPlayer) continue;
      if (b.isKnife || b.type === 'marcelKnife') continue; // noże Marcela mają własny tor (zwalniają, stoją, przyspieszają) — w buildSpecial
      let vx = b.vx || 0, vy = b.vy || 0;
      if (b.homing) { // pursuit assumption: homing bullets keep their speed but head straight at us
        const [x, y] = rel(b), d = Math.hypot(x, y) || 1, sp = Math.hypot(vx, vy);
        vx = -x / d * sp; vy = -y / d * sp;
      }
      add(b, typeof b.radius === 'number' ? b.radius : (b.homing ? 10 : 6), 1, vx, vy);
    }
    for (const g of a.gammaTrails || []) if (g.timer > 0) add(g, g.radius || 20, 0.6);
    for (const w of a.warnings || []) { // telegraphed line attacks: ray from (x,y) along ang
      if (typeof w.ang !== 'number' || !w.length) continue;
      for (let d = 0; d <= w.length; d += 30) add({ x: w.x + Math.cos(w.ang) * d, y: w.y + Math.sin(w.ang) * d }, (w.width || 2) / 2 + 4, 0.4);
    }

    // ---- Ataki specjalne bossów/wrogów labiryntu, których nie ma w arena.bullets (msb.js, msb2.js):
    const SP = buildSpecial(a, s, rel, shipR);

    // ---- XP orby: lecą do statku 2 px/klatkę i znikają po 600 klatkach (arena.js 2939-2958, 3086-3092).
    // Gdy bot ucieka, orby nie nadążają i przepadają — więc w ocenie manewru karzemy utratę orbów.
    const O = [];
    for (const o of a.xpOrbs || []) {
      if (o.picked) continue;
      const [x, y] = rel(o);
      O.push({ x, y, timer: o.timer, d: Math.hypot(x, y) });
    }
    O.sort((p, q) => p.d - q.d); O.length = Math.min(O.length, 20);

    // ---- common core 2: target = nearest/weakest enemy (with hysteresis); asteroids as fallback
    const TR = (() => { const bs = st == 8 ? 1e9 : st == 5 ? 14 + ms : st == 11 ? 16 + ms : ({ 4: 25, 6: 20, 9: 12, 10: 20 }[st] || 10) * (ms || 1);
      return st == 8 ? 750 : st == 4 ? 600 : Math.min(bs * 60, 900); })();
    // Nietykalny (np. faza bossa) zostaje celem awaryjnym — statek trzyma go na muszce, by strzelać od razu po fazie.
    let pool = a.enemies.filter(e => alive(e) && !e._pausedBoss);
    if (!pool.length) pool = a.asteroids.filter(alive);
    // cel poza zasięgiem broni jest dużo mniej atrakcyjny niż ten, do którego można strzelać od razu
    // Marcel (11): nóż zwalnia (×0,9/kl.), staje na 10 klatek i dopiero potem przyspiesza — szybkie, kluczące cele (np. ⁸Li,
    // do ~15 px/kl.) są praktycznie nie do trafienia z daleka. Kara za prędkość celu, żeby bot nie kręcił się za nimi w kółko.
    const spdPen = e => st == 11 ? Math.hypot(e.vx || 0, e.vy || 0) * 45 : 0;
    const tScore = e => { const [x, y] = rel(e); const d = Math.hypot(x, y); return d * (0.6 + 0.4 * hpFrac(e)) + Math.max(0, d - TR) * 3 + spdPen(e) + (e.invulnerable || e._invulnerable ? 5000 : 0); };
    let best = null, bestS = Infinity;
    for (const e of pool) { const sc = tScore(e); if (sc < bestS) { bestS = sc; best = e; } }
    if (!(target && pool.includes(target) && tScore(target) < bestS * 1.25)) target = best;

    const bSpeed = st == 8 ? 1e9 : st == 5 ? 14 + ms : st == 11 ? 16 + ms : ({ 4: 25, 6: 20, 9: 12, 10: 20 }[st] || 10) * (ms || 1);
    // Marcel: szybka strefa noża to ~150 px (faza hamowania); dalej nóż stoi i rusza od nowa — zasięg efektywny ~450 px.
    const range = st == 8 ? 750 : st == 4 ? 600 : st == 11 ? 450 : Math.min(bSpeed * 60, 900); // bullets live 60 frames
    const c = { a, s, st, ms, target, range, tDist: 0, aimAng: s.angle || 0,
      dashSp: (36 + (a.shipStats.moveSpeed || 1) * 3.5) * (a.shipStats.dashSpeed || 1) };
    if (ram) c.aimTargets = pool.slice().sort((p, q) => tScore(p) - tScore(q)).slice(0, 3)
      .map(e => { const [x, y] = rel(e); return { x, y, vx: e.vx || 0, vy: e.vy || 0 }; });
    let tx = 0, ty = 0, standoff = 0;
    if (target) {
      [tx, ty] = rel(target); c.tx = tx; c.ty = ty; c.tDist = Math.hypot(tx, ty);
      // wyprzedzenie = czas lotu pocisku; dla noża Marcela liczony z jego faz (2 iteracje: czas → nowa odległość → czas)
      const lead = Math.min(60, c.tDist / bSpeed);
      c.aimAng = Math.atan2(ty + (target.vy || 0) * lead, tx + (target.vx || 0) * lead);
      if (st == 11) { const ip = knifeIntercept(target, tx, ty, ms); if (ip) c.aimAng = Math.atan2(ip[1], ip[0]); }
      standoff = ram ? 0 : (target.radius || target.size || 20) + (st == 11 ? 110 : Math.min(range * 0.5, CFG.standoffMax));
    }

    // ---- common core 3: simulate every candidate action, score danger + standoff + aim, apply the cheapest
    const N = ctl.horizon || CFG.horizon;
    let bestC = null, bestCost = Infinity;
    // Kontynuacja poprzedniego planu (MPC z pamięcią): bez tego bot co klatkę zmienia zdanie i „drga” na A/D.
    let cands = ctl.cands(c);
    // Marcel: dash jako manewr ratunkowy — 16 kierunków; daje ~21 klatek nietykalności (shipHitInvuln 350 ms)
    // i przelatuje przez fale uderzeniowe. Kosztuje Soul Energy, więc w ocenie ma karę i wygrywa tylko, gdy inaczej będzie trafienie.
    const canDash = st == 11 && kind == 'omni' && !SP.frozen && typeof a.marcelDash === 'function' &&
      window.player.ir.soulEnergy?.gte?.(window.player.ir.dashCost) &&
      Date.now() - (s.lastDash || 0) >= (s.dashCooldown || 1000) / (a.shipStats.attackSpeed || 1) && !(s.dashFrames > 0) &&
      // „Souled Energy”: Soul Energy to cel wyzwania — żadnego dasha
      !window.inChallenge?.("anl", 16);
    const dashCands = canDash && (SP.any || T.length) ? ring16.map(h => [Math.sign(Math.round(Math.cos(h) * 2)), Math.sign(Math.round(Math.sin(h) * 2)), 1, h]) : [];
    const invNow = Math.ceil((a.shipHitInvuln || 0) / (1000 / 60));
    let contPlan = null;
    if (kind == 'rot' && lastPlan && lastPlan[2] > 1) { contPlan = [lastPlan[0], lastPlan[1], lastPlan[2] - 1, lastPlan[3]]; cands = cands.concat([contPlan]); }
    // Strzelcy w pobliżu: do kosztu dochodzi „bycie między wrogami” (ostrzał z dwóch stron, którego pocisków jeszcze nie ma).
    const shooters = ram ? [] : a.enemies.filter(e => alive(e) && !e._pausedBoss).map(e => { const [x, y] = rel(e); return { x, y, vx: e.vx || 0, vy: e.vy || 0 }; })
      .filter(e => Math.hypot(e.x, e.y) < CFG.crossR + 300);
    const crossCost = (qx, qy, t) => {
      let n = 0, sx = 0, sy = 0;
      for (const e of shooters) {
        const dx = e.x + e.vx * t - qx, dy = e.y + e.vy * t - qy, d = Math.hypot(dx, dy);
        if (d > CFG.crossR || d < 1) continue;
        const w = 1 - d / CFG.crossR; n += w; sx += dx / d * w; sy += dy / d * w;
      }
      return n > 1 ? CFG.crossW * (n - Math.hypot(sx, sy)) : 0; // 0 gdy wszyscy z jednej strony, rośnie, gdy otaczają
    };
    let bestHit = 0;
    const evalCands = list => { for (const cand of list) {
      const isDash = kind == 'omni' && cand[2] === 1;
      const q = ctl.init(s); let cost = isDash ? CFG.dashPen : 0, aimSum = 0;
      const inv = Math.max(invNow, isDash ? 21 : 0);
      const spc = SP.start(), acc = { hit: 0 };
      const sim = T.map(th => th.chase ? { x: th.x, y: th.y, vx: th.vx, vy: th.vy } : null);
      const orbs = O.map(o => ({ x: o.x, y: o.y, timer: o.timer, got: false }));
      for (let t = 1; t <= N; t++) {
        ctl.step(q, cand, t, c);
        for (const o of orbs) {
          if (o.got) continue;
          const dx = q.x - o.x, dy = q.y - o.y, d = Math.hypot(dx, dy);
          if (d < 30) { o.got = true; continue; }
          if (d > 5) { o.x += dx / d * 2; o.y += dy / d * 2; }
        }
        cost += spc(q, t, t <= inv, acc);
        for (let i = 0; i < T.length; i++) {
          if (t <= inv) break; // nietykalność (dash / świeże trafienie) — zwykłe zagrożenia nic nie robią
          const th = T[i], m = sim[i];
          let px, py;
          if (m) {
            const dx = q.x - m.x, dy = q.y - m.y, dd = Math.hypot(dx, dy) || 1;
            m.vx = (m.vx + dx / dd * CFG.chaseAcc) * th.damp; m.vy = (m.vy + dy / dd * CFG.chaseAcc) * th.damp;
            m.x += m.vx; m.y += m.vy; px = m.x; py = m.y;
          } else { px = th.x + th.vx * t; py = th.y + th.vy * t; }
          const d = Math.hypot(px - q.x, py - q.y) - th.r;
          if (d < 0) { const h = th.w * 1e5 / (1 + t * 0.1); cost += h; acc.hit += h; }
          else cost += th.w * CFG.softW * Math.exp(-d / CFG.softR) / (1 + t * 0.05);
        }
        if (target && ram) { const ex = tx + (target.vx || 0) * t - q.x, ey = ty + (target.vy || 0) * t - q.y; q.minD = Math.min(q.minD ?? 1e9, Math.hypot(ex, ey)); }
        if (target && ctl.aimCost) {
          const ex = tx + (target.vx || 0) * t - q.x, ey = ty + (target.vy || 0) * t - q.y;
          aimSum += ctl.aimCost(q, cand, Math.atan2(ey, ex), Math.hypot(ex, ey), c);
        }
      }
      if (shooters.length > 1) cost += crossCost(q.x, q.y, N);
      if (target) {
        const ex = tx + (target.vx || 0) * N - q.x, ey = ty + (target.vy || 0) * N - q.y, d = Math.hypot(ex, ey);
        // poza zasięgiem: podlatuj (orby nie osłabiają przyciągania), w zasięgu: trzymaj dystans, orby mają pierwszeństwo
        const out = Math.max(0, d - c.range * 0.9);
        // Marcel: nóż trafia pewnie tylko z bliska (pierwsze ~150 px lotu) — mocniej ciągnie do celu
        const kD = st == 11 ? 3 : 1;
        cost += ram ? 2 * (q.minD ?? d) : (O.length ? 0.3 : 1) * kD * Math.abs(d - standoff) + 2 * kD * out + aimSum / N; // taranowanie: liczy się najbliższe podejście do celu // celowanie liczone średnio po całym horyzoncie
      }
      // XP to priorytet: każdy niezebrany orb ciągnie statek do siebie (liniowo z odległością, mocniej gdy orb zaraz zniknie),
      // a zebrany w horyzoncie daje premię. Waga dominuje nad celowaniem i dystansem do wroga.
      for (const o of orbs) {
        const urg = 1 + Math.max(0, 600 - o.timer) / 200;
        if (o.got) { cost -= CFG.orbW * urg; continue; }
        const d = Math.max(0, Math.hypot(q.x - o.x, q.y - o.y) - 30);
        cost += CFG.orbW * urg * (d / 250);
        if (d > 2 * (o.timer - N)) cost += CFG.orbW * urg; // nie zdąży dolecieć — przepadnie
      }
      if (cand === contPlan) cost *= 0.9; // premia za trzymanie się planu
      if (cost < bestCost) { bestCost = cost; bestC = cand; bestHit = acc.hit; }
    } };
    evalCands(cands);
    // Dash rozważamy tylko wtedy, gdy najlepszy zwykły manewr i tak kończy się trafieniem w najbliższych ~30 klatkach
    // (inaczej bot marnowałby Soul Energy np. na szybsze zbieranie orbów XP).
    if (dashCands.length && bestHit >= CFG.dashPen) evalCands(dashCands);
    lastPlan = kind == 'rot' ? bestC : null;
    ctl.apply(a, bestC, c);
  }

  // ---- Automatyczny wybór ulepszenia po level upie (klikalne ir: levelUpUpgrade_*):
  // 1) najwyższa rzadkość, 2) przy remisie XP, 3) potem: prędkość ruchu > atak > rozmiar pocisku > zasoby > obrona > regen.
  const upgPrio = id => {
    const k = id.toLowerCase();
    if (k.includes('xp') || k.startsWith('dropgain')) return 0;
    if (k.includes('movespeed') || k.includes('mobility') || k.includes('speedparagon')) return 1;
    if (k.startsWith('attack')) return 2;
    if (k.includes('bulletsize')) return 3;
    if (k.includes('gain') || k.includes('loot')) return 4;
    if (k.includes('defense') || k.includes('damagereduction')) return 5;
    if (k.includes('healthregen')) return 6;
    return 7;
  };
  // Tryb „push”: statek do przebijania ściany. XP tylko przyspiesza dojście do ściany (liczba ulepszeń na 20 poziomów jest
  // stała), więc XP i zasoby idą na sam koniec niezależnie od rzadkości; reszta: rzadkość, potem obrażenia > obrona > regen.
  const pushPrio = id => {
    const k = id.toLowerCase();
    if (k.startsWith('attack')) return 0;
    if (k.includes('defense') || k.includes('damagereduction') || k.includes('maxhp') || k.includes('health') && !k.includes('regen')) return 1;
    if (k.includes('healthregen')) return 2;
    if (k.includes('bulletsize')) return 3;
    if (k.includes('movespeed') || k.includes('mobility') || k.includes('speedparagon')) return 4;
    return 5;
  };
  const isJunk = id => { const k = id.toLowerCase(); return k.includes('xp') || k.startsWith('dropgain') || k.includes('gain') || k.includes('loot'); };
  let lastPickNote = '';
  function autoPick() {
    const a = getArena();
    if (!enabled || !CFG.autoUpgrade || !a || window.player.ir.menu != 1 || !a.upgradeChoices || !a.upgradeChoices.length) return;
    const R = window.UPGRADE_RARITIES || (typeof UPGRADE_RARITIES !== 'undefined' ? UPGRADE_RARITIES : null);
    const P = window.UPGRADE_POOL || (typeof UPGRADE_POOL !== 'undefined' ? UPGRADE_POOL : null);
    if (!R || !P) return;
    let bi = -1, bk = null;
    const soulChal = Boolean(window.inChallenge?.("anl", 16));
    a.upgradeChoices.forEach((id, i) => {
      const u = P[id]; if (!u) return;
      const rs = -(R[u.rarity] ? R[u.rarity].score : 0);
      let key = CFG.upgMode === 'push' ? [isJunk(id) ? 1 : 0, rs, pushPrio(id)] : [0, rs, upgPrio(id)];
      // Wyzwanie labiryntu „Souled Energy”: cel 200 Soul Energy, a limit bazowo 100 — najpierw pojemność, potem przyrost.
      if (soulChal) { const k = id.toLowerCase(); key = [k.includes('soulenergycap') || k.includes('soulparagon') ? -2 : k.includes('soulenergygain') ? -1 : key[0], key[1], key[2]]; }
      if (!bk || key[0] < bk[0] || (key[0] == bk[0] && (key[1] < bk[1] || (key[1] == bk[1] && key[2] < bk[2])))) { bk = key; bi = i; }
    });
    if (bi < 0) return;
    a.selectedUpgradeIndex = bi;
    lastPickNote = a.upgradeChoices[bi];
    // To samo co kliknięcie „Confirm”, ale bez odświeżania tmp wszystkich klikalnych ir — ich style() rzucają błędy,
    // gdy lista wyborów jest już pusta (stąd TypeError „upg is undefined” w konsoli).
    const conf = window.layers?.ir?.clickables?.levelUpUpgrade_confirm;
    if (conf && conf.canClick.call(conf)) conf.onClick.call(conf);
  }

  // Game loop = setInterval(() => this.update(), 1000/60) (arena.js 1420): `update` is looked up on the instance each
  // frame, so an own-property wrapper runs in sync. `arena` is re-created by SB_enterRun and nulled by SB_exitRun,
  // so a watchdog re-installs the wrapper on whatever instance is current.
  function hook() {
    const a = getArena();
    if (!a || a.__hunterHooked) return;
    const orig = Object.getPrototypeOf(a).update;
    a.update = function () {
      try { hunterTick(); } catch (e) { release(this); console.warn('[hunter]', e); }
      return orig.call(this);
    };
    a.__hunterHooked = true;
  }
  function start() { enabled = true; hook(); if (!watchdog) watchdog = setInterval(() => { hook(); try { autoPick(); } catch (e) { console.warn('[hunter] upgrade', e); } }, 250); }
  function stop() {
    enabled = false; target = null;
    if (watchdog) { clearInterval(watchdog); watchdog = null; }
    const a = getArena();
    if (a) { release(a); if (a.__hunterHooked) { delete a.update; delete a.__hunterHooked; } }
  }
  return { start, stop, hunterTick, CFG, get lastPick() { return lastPickNote; }, get enabled() { return enabled; } };
})();

const applyParams = p => {
  Hunter.CFG.margin = Number(p.margin) || 0;
  Hunter.CFG.aimNear = (Number(p.aggression) || 0) * 15;
  Hunter.CFG.aimFar = (Number(p.aggression) || 0) * 4;
  Hunter.CFG.allowMouse = p.mouseAim !== false;
  Hunter.CFG.orbW = (p.orbPriority ?? 100) * 30;
  Hunter.CFG.autoUpgrade = p.autoUpgrade ?? true;
  Hunter.CFG.upgMode = p.upgMode || 'xp';
  Hunter.CFG.chaseAcc = (p.chase ?? 100) / 100 * 0.2;
  Hunter.CFG.crossW = (p.cross ?? 100) * 4;
};

export const shipHunter = {
  id: "ship-hunter",
  name: "Walka statkami: bot (polowanie + uniki)",
  group: "A2 / Alt Universe 2",
  toggle: true,
  description:
    "Podczas walki statkiem sam steruje WASD: wybiera najbliższego/najsłabszego wroga, ustawia się przodem do niego " +
    "w zasięgu strzału (cofa się na S, nie odwracając się od celu) i omija pociski, asteroidy oraz kontakt z wrogami, " +
    "przewidując ich ruch ~40 klatek naprzód. Strzela autoshoot gry — musi być włączony. Gdy coś wciśniesz sam, " +
    "bot i tak nadpisze klawisze w następnej klatce, więc do ręcznego latania wyłącz przełącznik. " +
    "Pilnuje XP: nie ucieka tak daleko, żeby orby XP zdążyły zniknąć. Po level upie sam wybiera ulepszenie: najwyższa rzadkość, " +
    "przy remisie XP, potem prędkość ruchu > atak > rozmiar pocisku > zasoby > obrona > regeneracja. " +
    "Build „Przebijanie ściany” pomija XP i zasoby (biorą je tylko, gdy nie ma nic innego): rzadkość, potem atak > obrona/HP > regen > pocisk > ruch. " +
    "Statki bez sterowania WASD (lecą/toczą się w stronę kursora) bot prowadzi wirtualnym kursorem — nie ruszaj wtedy myszką nad grą. " +
    "Nie działa przy sterowaniu mobilnym.",
  params: [
    { key: "aggression", label: "Agresja celowania (0–200, więcej = mocniej trzyma cel na muszce)", type: "number", default: 100, min: 0, step: 10 },
    { key: "margin", label: "Margines bezpieczeństwa (px)", type: "number", default: 14, min: 0, step: 2 },
    { key: "chase", label: "Ostrożność wobec szarżujących wrogów (0–200; 100 = zakłada przyspieszenie jak Delta Ship)", type: "number", default: 100, min: 0, step: 10 },
    { key: "cross", label: "Unikanie bycia między wrogami (0–200)", type: "number", default: 100, min: 0, step: 10 },
    { key: "orbPriority", label: "Priorytet zbierania XP (0–200)", type: "number", default: 100, min: 0, step: 10 },
    { key: "autoUpgrade", label: "Sam wybieraj ulepszenia po level upie", type: "bool", default: true },
    { key: "upgMode", label: "Build ulepszeń", type: "select", default: "xp",
      options: [["xp", "Expienie (rzadkość, przy remisie XP)"], ["push", "Przebijanie ściany (obrażenia/obrona, XP i zasoby na końcu)"]] },
    { key: "mouseAim", label: "Celuj kursorem w statkach, które strzelają/lecą w stronę myszki", type: "bool", default: true },
  ],
  available: () => Boolean(window.player?.ir),
  onEnable(ctx) { applyParams(ctx.p); this._p = ctx.p; this._t = setInterval(() => applyParams(this._p), 1000); Hunter.start(); },
  onDisable() { clearInterval(this._t); Hunter.stop(); },
};
export { Hunter };
