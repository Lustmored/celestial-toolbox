// AD1: zbieranie latającej radiacji (cząsteczki z onClick, jak złote ciasteczka).
// Zwykła radiacja (dark, kolorowa, ascended) to czysty zysk — zbierana zawsze.
// Radiacje „prestiżowe” (time, space, mind, heart, hope, rage) robią reset (np. time: czas Eclipse → 1 s, dark i kolorowa
// radiacja oraz buyables Aniciffo → 0), więc każdą włącza się osobno. Deadly radiation z walk w labiryncie — klikana (chroni drużynę).
const SKIP = /deadlyRadiation|clock\.png/;
const DISCO = ["red", "orange", "yellow", "green", "blue", "violet"];
const PLAIN = /(dark|red|orange|yellow|green|blue|violet|ascended)Radiation\.png/;
const RESET = { time: /time\d\.png/, space: /space\.png/, mind: /mind\.png/, heart: /heart\.png/, hope: /hope\.png/, rage: /rage\.png/ };
const order = img => { const m = /time(\d)\.png/.exec(img); return m ? Number(m[1]) : 0; };

const PASSIVE = {
  space: () => window.hasMilestone("hor", 14),
  time: () => window.hasMilestone("rar", 14),
  heart: () => window.hasMilestone("hor", 15),
  mind: () => window.hasMilestone("rar", 15),
};

export const radiationCollector = {
  id: "ad1-radiation",
  name: "AD1: zbieranie radiacji latającej po ekranie",
  group: "Darkness: D1 + AD1",
  every: 0.2,
  description:
    "Klika zwykłą radiację (dark, kolorowa, ascended), gdy tylko się pojawi. Radiacje z resetem (time, space, mind, heart, hope, rage) " +
    "tylko te, które włączysz — każda z nich resetuje część postępu. W trybie automatycznym sam decyduje: radiację z resetem " +
    "zbiera, gdy reset da co najmniej ustawiony % tego, co masz, a gdy zysk spadnie poniżej połowy progu — wyłącza jej pojawianie się " +
    "w grze (Particle Toggle), żeby nie zaśmiecała ekranu. Pomija radiację z labiryntu i zegar Marcela.",
  params: [
    { key: "time", label: "Time radiation (reset: czas Eclipse → 1 s, dark/kolorowa radiacja i buyables Aniciffo → 0)", type: "bool", default: false },
    { key: "space", label: "Space radiation (reset)", type: "bool", default: false },
    { key: "mind", label: "Mind radiation (reset)", type: "bool", default: false },
    { key: "heart", label: "Heart radiation (reset)", type: "bool", default: false },
    { key: "hope", label: "Hope radiation (reset Starmetal)", type: "bool", default: false },
    { key: "rage", label: "Rage radiation (reset Starmetal ×60)", type: "bool", default: false },
    { key: "discoPct", label: "Wyzwanie Discolored: kolor zbieraj, gdy przyrośnie o ≥ tyle % (bo zeruje niższe i dark radiation)", type: "number", default: 100, min: 1, step: 10 },
    { key: "deadly", label: "Labirynt: klikaj deadly radiation (niekliknięta zadaje 100 obrażeń magicznych postaci w BH)", type: "bool", default: true },
    { key: "smart", label: "Tryb automatyczny: sam włącza/wyłącza radiacje z resetem wg zysku (i ich pojawianie się w grze — Particle Toggle)", type: "bool", default: true },
    { key: "passiveOff", label: "…bez resetów radiacji, które gra już daje pasywnie (1%/s z kamieni milowych essence)", type: "bool", default: true },
    { key: "smartPct", label: "…włącz, gdy reset da ≥ tyle % posiadanej ilości (wyłącza poniżej połowy tego progu)", type: "number", default: 10, min: 0.1, step: 1 },
    { key: "peak", label: "Hope/rage: klikaj na szczycie tempa (zysk z resetu ÷ czas od poprzedniego), a nie od razu", type: "bool", default: true },
    { key: "patience", label: "…tyle sekund bez nowego rekordu tempa", type: "number", default: 3, min: 1, step: 1 },
    { key: "minSec", label: "…ale nie wcześniej niż po (s)", type: "number", default: 6, min: 0, step: 1 },
  ],
  available: () => typeof window.particles === "object",
  run(ctx) {
    // Tryb automatyczny: dla każdej radiacji z resetem liczymy zysk względny = (ile da reset) ÷ (ile masz).
    // Powyżej progu — zbieramy i gra ją pokazuje; poniżej połowy progu — wyłączamy jej pojawianie się (toggle gry).
    const want = {}, smartNotes = [];
    for (const k of Object.keys(RESET)) want[k] = Boolean(ctx.p[k]);
    if (ctx.p.smart) {
      const LAYER = { time: "tr", space: "sr", mind: "mr", heart: "hr", hope: "hor", rage: "rar" };
      const on = (ctx.state.smartOn ??= {}), rels = {}, amounts = {}, gets = {};
      for (const [k, l] of Object.entries(LAYER)) {
        const R = window.player[l]?.radiation;
        if (!R || R.toGet === undefined) { want[k] = false; continue; }
        // Pasywny przyrost 1%/s z kamieni milowych essence (Hope 5: space, Rage 5: time, Hope 7: heart, Rage 7: mind):
        // gra sama dokłada co sekundę 1% „na reset”, bez zerowania czegokolwiek — resety tej radiacji wyłączamy.
        // (wyzwania labiryntu Discolored / Nuclear Meltdown wyłączają pasywne przyrosty — wtedy resety normalnie)
        if (ctx.p.passiveOff && PASSIVE[k]?.() && window.player.ani?.passiveGeneration !== false) {
          on[k] = false; want[k] = false;
          if (R.toggle) R.toggle = false;
          smartNotes.push(`${k} pasywnie`);
          continue;
        }
        const get = new window.Decimal(R.toGet), have = new window.Decimal(R.amount ?? 0);
        const rel = have.gt(0) ? get.div(have).toNumber() * 100 : (get.gt(0) ? Infinity : 0);
        const thr = on[k] ? ctx.p.smartPct / 2 : ctx.p.smartPct;
        on[k] = rel >= thr;
        want[k] = on[k];
        if (R.toggle !== on[k]) R.toggle = on[k];
        rels[k] = rel; amounts[k] = Number(have); gets[k] = Number(get);
        if (get.gt(0)) smartNotes.push(`${k} ${on[k] ? "✓" : "✗"} ${rel === Infinity ? "∞" : rel < 1 ? rel.toFixed(2) : rel.toFixed(0)}%`);
      }
      // Pary, które się wzajemnie kasują — zbieramy tylko jedną naraz:
      //  • time ↔ heart (Eclipse): reset time zeruje dark radiation (z niej liczy się heart), reset heart zeruje chmury
      //    i buyables Vaporizera (one przyspieszają zegar Eclipse, z którego liczy się time);
      //  • space ↔ mind (SMA): oba resety robią to samo — zerują dark radiation (baza mind) i space w D1 (baza space).
      // Wybór sprawdzany co tick: przechodzimy na drugą, gdy jej zysk względny jest ≥ 1,5× większy (histereza przeciw
      // miganiu). Liczniki kliknięć mind/heart gra trzyma, więc przełączenie w trakcie niczego nie traci.
      const pick = (ctx.state.pairPick ??= {});
      for (const [a, b] of [["time", "heart"], ["space", "mind"]]) {
        const key = a + "/" + b;
        if (!(on[a] && on[b])) pick[key] = on[a] ? a : on[b] ? b : null;
        else if (!pick[key] || !on[pick[key]]) pick[key] = rels[a] >= rels[b] ? a : b;
        else { const o = pick[key] === a ? b : a; if (rels[o] >= rels[pick[key]] * 1.5) pick[key] = o; }
        if (on[a] && on[b]) {
          const other = pick[key] === a ? b : a;
          want[other] = false;
          const R = window.player[LAYER[other]]?.radiation;
          if (R && R.toggle) R.toggle = false;
          smartNotes.push(`${pick[key]} zamiast ${other}`);
        }
      }
    }
    // Hope/rage: zysk z kliknięcia rośnie z fun points / grassjumpers, które kliknięcie zeruje. Śledzimy tempo
    // (zysk ÷ czas od poprzedniego resetu) i klikamy, gdy od `patience` s nie pobiło rekordu. Cząsteczka żyje 5 s,
    // pojawia się co 6 s — jeśli szczyt wypadnie w przerwie, klikamy pierwszą następną.
    const now = Date.now() / 1000, st = ctx.state, peakOk = {};
    const SRC = { hope: () => window.player.hor?.radiation?.toGet, rage: () => window.player.rar?.radiation?.toGet };
    const notes = [];
    for (const k of ["hope", "rage"]) {
      if (!want[k]) continue;
      if (!ctx.p.peak) { peakOk[k] = true; continue; }
      const g = Number(SRC[k]() ?? 0);
      const s = (st[k] ??= { t0: now, best: 0, bestT: now, last: 0 });
      if (g < s.last * 0.5) Object.assign(s, { t0: now, best: 0, bestT: now }); // reset z zewnątrz (ręczny klik, LE itp.)
      s.last = g;
      const el = now - s.t0, rate = el > 0 ? g / el : 0;
      if (rate > s.best * 1.0001) { s.best = rate; s.bestT = now; }
      peakOk[k] = g > 1 && el >= ctx.p.minSec && now - s.bestT >= ctx.p.patience;
      notes.push(`${k} ${window.format(g)} po ${el.toFixed(0)} s` + (peakOk[k] ? " → szczyt" : ""));
    }
    const list = [];
    const discolored = Boolean(window.inChallenge?.("anl", 11)), discoCands = [];
    for (const id of Object.keys(window.particles ?? {})) {
      const p = window.particles[id];
      if (!p || typeof p.onClick !== "function") continue;
      const img = String(p.image ?? "");
      if (!img.includes("resources/radiation/")) continue;
      // Deadly radiation z walk w labiryncie (BH, bitwa Marcela): niekliknięta zadaje obrażenia przy zniknięciu, kliknięcie ją
      // po prostu usuwa — więc klikamy. Ta z wyzwania labiryntu ma ten sam obrazek, ale bez onClick (szkodzi tylko najechanie) — tej nie.
      if (/deadlyRadiation/.test(img)) { if (ctx.p.deadly) list.unshift(p); continue; }
      if (SKIP.test(img)) continue;
      const kind = Object.keys(RESET).find(k => RESET[k].test(img));
      if (kind ? !want[kind] : !PLAIN.test(img)) continue;
      // Wyzwanie „Discolored”: zebranie koloru zeruje wszystkie niższe (łącznie z dark radiation). Kolory zbieramy od góry
      // (violet → … → red), tylko gdy stać nas na niego i jego przyrost jest wart utraty niższych — patrz discoPick niżej.
      if (!kind && discolored) { const col = DISCO.find(c => img.includes(c + "Radiation.png")); if (col) { discoCands.push({ p, col }); continue; } }
      if ((kind === "hope" || kind === "rage") && !peakOk[kind]) continue;
      list.push(p);
    }
    if (discoCands.length) {
      // Najwyższy kolor, na który stać (niższa waluta ≥ koszt) i który przyrośnie o ≥ discoPct% tego, co masz.
      // Gdy dark radiation już osiągnęło cel wyzwania — żadnych kolorów (zerowałyby postęp).
      const R = window.player.ani.radiation, D = window.Decimal;
      const goal = window.layers.anl?.challenges?.[11]?.goal?.();
      const done = goal && new D(window.player.ani.darkRadiation).gte(goal);
      let pick = null;
      for (let i = DISCO.length - 1; i >= 0 && !done; i--) {
        const col = DISCO[i], c = discoCands.find(x => x.col === col);
        if (!c || !R[col]) continue;
        const low = i === 0 ? window.player.ani.darkRadiation : R[DISCO[i - 1]].amount;
        if (new D(low).lt(R[col].cost)) continue;
        const have = new D(R[col].amount), get = new D(R[col].toGet);
        if (have.gt(0) && get.lt(have.mul(ctx.p.discoPct / 100))) continue;
        pick = c.p; break;
      }
      if (pick) list.unshift(pick); // kolor najpierw, dark po nim (kolor i tak zeruje dark)
      notes.push("Discolored" + (done ? ": cel osiągnięty — bez kolorów" : pick ? ` → ${discoCands.find(x => x.p === pick).col}` : ""));
    }
    list.sort((a, b) => order(String(a.image)) - order(String(b.image)));
    // Mind i heart: gra robi reset tylko, gdy licznik jest DOKŁADNIE równy wymaganiu (eq). Kilka kliknięć w jednym ticku
    // potrafi przeskoczyć wartość i licznik utyka powyżej (np. 43/25). Klikamy więc po jednej i nigdy ponad wymaganie.
    const COUNTER = { mind: "mr", heart: "hr" };
    const usedCounter = {};
    let n = 0;
    for (const p of list) {
      if (!window.particles[p.id]) continue;
      const kind = Object.keys(COUNTER).find(k => RESET[k].test(String(p.image)));
      if (kind) {
        const L = window.player[COUNTER[kind]];
        if (usedCounter[kind] || !L || new window.Decimal(L.particleClick).gte(L.particleClickReq)) continue;
        usedCounter[kind] = true;
      }
      const pk = ["hope", "rage"].find(k => RESET[k].test(String(p.image)));
      try { window.run(p.onClick, p); n++; } catch (e) { /* cząsteczka zniknęła */ continue; }
      if (pk && st[pk]) Object.assign(st[pk], { t0: now, best: 0, bestT: now, last: 0 });
    }
    if (n) ctx.did(n);
    const parts = [n ? `zebrano ${n}` : "", smartNotes.join(", "), notes.join(" · ")].filter(Boolean);
    if (parts.length) ctx.status(parts.join(" · "));
  },
};

// AD1: buyables Aniciffo za Dark Radiation (11–14) — najtańszy najpierw, po jednym (zbalansowanie efektów).
// Z ulepszeniem „ani 23” zakupy są darmowe, więc wtedy od razu maks. Opcjonalnie buyables za kamienie (21–24, 31–34).
const buyCheapest = (ids, max = 2000) => {
  const L = window.layers.ani, D = window.Decimal;
  const free = window.hasUpgrade("ani", 23);
  let n = 0;
  if (free) {
    for (const id of ids) {
      const B = L.buyables[id];
      if (!B || window.tmp.ani.buyables[id]?.unlocked === false) continue;
      const before = new D(window.getBuyableAmount("ani", id));
      if (before.gte(B.purchaseLimit()) || !B.canAfford.call(B)) continue;
      B.buy.call(B, true);
      n += Number(new D(window.getBuyableAmount("ani", id)).sub(before));
    }
    return n;
  }
  for (let g = 0; g < max; g++) {
    const ok = ids.filter(id => {
      const B = L.buyables[id];
      return B && window.tmp.ani.buyables[id]?.unlocked !== false
        && new D(window.getBuyableAmount("ani", id)).lt(B.purchaseLimit()) && B.canAfford.call(B);
    });
    if (!ok.length) break;
    const id = ok.reduce((a, b) => (Number(L.buyables[a].cost()) <= Number(L.buyables[b].cost()) ? a : b));
    L.buyables[id].buy.call(L.buyables[id]); n++;
  }
  return n;
};

export const aniciffoBuyables = {
  id: "ad1-buyables",
  name: "AD1: buyables za Dark Radiation (i opcjonalnie za kamienie)",
  group: "Darkness: D1 + AD1",
  every: 0.5,
  description:
    "Kupuje buyables Aniciffo za Dark Radiation (11–14): zawsze najtańszy, po jednym, żeby efekty rosły równo " +
    "(z darmowymi zakupami od razu do oporu). Opcjonalnie to samo za Temporal i Cosmic Stones.",
  params: [
    { key: "stones", label: "Kupuj też za Temporal/Cosmic Stones (21–24, 31–34)", type: "bool", default: false },
  ],
  available: () => Boolean(window.layers.ani?.buyables?.[11]),
  run(ctx) {
    // Z ulepszeniem „ani 23” gra sama kupuje 11–14 (za darmo) — wtedy zostają tylko kamienie.
    let n = window.hasUpgrade("ani", 23) ? 0 : buyCheapest([11, 12, 13, 14]);
    if (ctx.p.stones) n += buyCheapest([21, 22, 23, 24]) + buyCheapest([31, 32, 33, 34]);
    if (n) { ctx.did(n); ctx.status(`kupiono ${n}`); }
  },
};

// AD1: zakupy w Decay (11–59), Time Radiation (11–19) i Space Radiation (1–4).
// Na każdą walutę budżet = X% stanu z początku ticku; kupujemy po jednym poziomie, zawsze ten, który kosztuje najmniej
// względem swojej waluty, dopóki mieści się w budżecie. Dzięki temu efekty rosną równo, a waluta nie skacze.
// Gdy gra sama kupuje (Rage 3: time, Hope 3: space), dana warstwa jest pomijana.
const AD1_LAYERS = {
  dec: { label: "Decay", auto: () => false },
  tr: { label: "Time radiation", auto: () => window.hasMilestone("rar", 13) },
  sr: { label: "Space radiation", auto: () => window.hasMilestone("hor", 13) },
};
export const ad1RadiationBuyables = {
  id: "ad1-rad-buyables",
  name: "AD1: buyables Decay / Time / Space (budżet % waluty)",
  group: "Darkness: D1 + AD1",
  every: 1,
  description:
    "Kupuje buyables we wszystkich zakładkach Decay (za decay, stability, electrony, alpha particles) oraz Time i Space radiation. " +
    "Na każdą walutę co sekundę wydaje najwyżej ustawiony % jej stanu, po jednym poziomie, najpierw najtańszy względem waluty — " +
    "żadna waluta nie spada skokowo. Warstwy, które gra kupuje sama (kamienie milowe Rage 3 / Hope 3), pomija.",
  params: [
    { key: "dec", label: "Decay (wszystkie zakładki)", type: "bool", default: true },
    { key: "tr", label: "Time radiation", type: "bool", default: true },
    { key: "sr", label: "Space radiation", type: "bool", default: true },
    { key: "pct", label: "Budżet na sekundę: % stanu time i space radiation", type: "number", default: 10, min: 0.1, max: 100, step: 1 },
    { key: "pctDS", label: "…decay i stability: % na sekundę (posiadana ilość zasila Mind IX, Heart IX i kartę 502)", type: "number", default: 10, min: 0.1, max: 100, step: 1 },
    { key: "pctEA", label: "…ale electrony i alpha particles: % na sekundę (ich pasywne efekty w AD1 nic nie dają — 100 = kupuj do oporu)", type: "number", default: 100, min: 0.1, max: 100, step: 1 },
  ],
  available: () => Boolean(window.layers.dec?.buyables),
  run(ctx) {
    const D = window.Decimal, out = [];
    let total = 0;
    for (const [layer, cfg] of Object.entries(AD1_LAYERS)) {
      if (!ctx.p[layer]) continue;
      const L = window.layers[layer]?.buyables;
      if (!L) continue;
      if (cfg.auto()) { out.push(`${cfg.label}: kupuje gra`); continue; }
      const ids = Object.keys(L).filter(k => !isNaN(k) && L[k]?.currency && L[k]?.cost);
      const budget = new Map(); // waluta (funkcja pay) → pozostały budżet; klucz po currency() z początku ticku
      const keyOf = B => B.pay.toString();
      let n = 0;
      for (let g = 0; g < 2000; g++) {
        let best = null;
        for (const id of ids) {
          const B = L[id];
          if (window.tmp[layer]?.buyables?.[id]?.unlocked === false) continue;
          if (B.purchaseLimit && new D(window.getBuyableAmount(layer, id)).gte(B.purchaseLimit.call(B))) continue;
          const have = new D(B.currency.call(B)), cost = new D(B.cost.call(B));
          if (have.lte(0) || cost.gt(have)) continue;
          const k = keyOf(B);
          if (!budget.has(k)) budget.set(k, have.mul((/electrons|alphaParticles/.test(k) ? ctx.p.pctEA : /dec\.(decay|stability)/.test(k) ? ctx.p.pctDS : ctx.p.pct) / 100));
          if (cost.gt(budget.get(k))) continue;
          const rel = cost.div(have).toNumber();
          if (!best || rel < best.rel) best = { id, B, cost, k, rel };
        }
        if (!best) break;
        const before = new D(window.getBuyableAmount(layer, best.id));
        best.B.buy.call(best.B);
        if (!new D(window.getBuyableAmount(layer, best.id)).gt(before)) break;
        budget.set(best.k, budget.get(best.k).sub(best.cost));
        n++;
      }
      if (n) out.push(`${cfg.label} +${n}`);
      total += n;
    }
    if (total) ctx.did(total);
    ctx.status(out.join(" · ") || "nic w budżecie");
  },
};
