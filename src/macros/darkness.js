import { settings, macroSettings, save } from "../core/settings.js";
// Punchcards (DU1) i wejście do Starmetal Alloy.

const hasCard = id => window.getLevelableTier("pu", id, true) === true;

/** Koszt legendarnej karty w wyborach — tak samo jak liczy gra (pu.update). */
function legendaryCost(id) {
  const P = window.player;
  if (id === 401) return P.bl?.noxDefeated ? 3 : 5;
  if (id === 402) return 2;
  if (id === 403) return window.hasUpgrade("mr", 15) ? 8 : 9;
  return Infinity;
}

// Układy kart: gotowe zestawy priorytetów (SMA / Eclipse / legendarna) do przełączania jednym wyborem.
const CK_LAYOUTS = {
  ad1: { name: "AD1: rozpad — Carbon-14 i Magnesium-28 (trawa + prestiż)", leg: "403",
    sma: "301 501 502 504 505 506 108 206 102 205 204 309 201 306 101 203 111 209 212 300 302 110",
    eclipse: "307 501 503 505 108 206 102 211 502 112 304 200 303 309 215 114 214 201 101" },
  ad1d1: { name: "AD1: rozkręcanie D1 — Aniciffo, bez kart radioaktywnych", leg: "403",
    sma: "301 309 111 209 212 300 302 110 203 101 201 306",
    eclipse: "108 112 304 200 307 303 309 215 114 214 211 206 201 101" },
  tcaps: { name: "Time capsules (Eclipse) — chmury + Grass Jump", leg: "403",
    sma: "301 309 111 209 212 300 302 110 203 101 201 306",
    eclipse: "307 114 215 112 308 113 213 309 108 206" },
  ad1hr: { name: "AD1: hope (SMA, fun points — 300) + rage (Eclipse, grassjumpers — 308)", leg: "403",
    sma: "300 301 302 309 111 209 212 110 203 101 201 306",
    eclipse: "308 113 213 307 108 206 201 112 304 200 303 309 215 114 214 211 101" },
  blood: { name: "Blood — Humanity (401), bez Aniciffo", leg: "401",
    sma: "301 309 111 209 212 300 302 110 203 101 201 306",
    eclipse: "108 112 304 200 307 303 309 215 114 214 211 206 201 101" },
  shards: { name: "Eclipse Shards — bez AD1", leg: "",
    sma: "302 300 111 209 110 212 301 309 203 101 201 306",
    eclipse: "108 112 304 200 303 211 206 307 201 101" },
  gj: { name: "Grass Jump — bez AD1", leg: "",
    sma: "302 300 111 209 110 212 301 309 203 101 201 306",
    eclipse: "113 213 308 307 108 206 201" },
};

export const casinoKiller = {
  id: "casino-killer",
  name: "Casino Killer",
  group: "Darkness: D1 + AD1",
  every: 0.05,
  description:
    "Zamiast wylosowanych kart aktywuje kolejne brakujące karty z listy priorytetów dla bieżącego biegu (SMA / Eclipse), " +
    "kilka naraz, jeśli wyborów starczy. Koszty jak w grze: zwykłe 1, radioaktywne 3 (503/505/506: 2), legendarne 401: 5 (po Noxie 3), " +
    "402: 2, 403: 9 (z Mind V: 8). „Układ” to gotowy zestaw list — przełączasz jednym wyborem; „Własny” używa pól poniżej. " +
    "Z Aniciffo (403) w układzie makro nie bierze żadnej karty, dopóki go nie przyzwie (gra wymaga biegu bez kart).",
  params: [
    { key: "layout", label: "Układ kart", type: "select", default: "custom",
      options: [...Object.entries(CK_LAYOUTS).map(([k, v]) => [k, v.name]), ["custom", "Własny (pola poniżej)"]] },
    { key: "cSma", label: "Własny: priorytet w SMA", type: "text", default: "" },
    { key: "cEclipse", label: "Własny: priorytet w Eclipse", type: "text", default: "" },
    { key: "cLeg", label: "Własny: legendarna (401 / 402 / 403, pusto = żadna)", type: "text", default: "" },
    { key: "aniFirst", label: "Aniciffo: nie bierz żadnej karty, dopóki go nie przyzwiesz (7 resetów LE w Eclipse / 10 poza)", type: "bool", default: true },
    { key: "fillRest", label: "Po wyczerpaniu listy: bierz pozostałe dostępne karty (najniższy poziom najpierw)", type: "bool", default: true },
  ],
  available: g => g.layerActive("pu") && Boolean(window.layers.pu?.clickables?.[10]),
  run(ctx) {
    const pu = window.player.pu;
    const inEclipse = Boolean(window.player.pet?.legPetTimers?.[0]?.active);
    const inSMA = Boolean(window.player.sma?.inStarmetalChallenge) && !inEclipse;
    const mode = inEclipse ? "eclipse" : inSMA ? "sma" : null;
    if (!mode) { ctx.status("poza SMA i Eclipse — wybory czekają na bieg"); return; }
    // Układ: gotowy albo własny. Własne pola puste → stare listy (sprzed układów), żeby nic się nie zmieniło po aktualizacji.
    const L = CK_LAYOUTS[ctx.p.layout] ?? {
      sma: ctx.p.cSma || (ctx.p.smaProfile === "se" ? ctx.p.se : ctx.p.sma) || "",
      eclipse: ctx.p.cEclipse || (ctx.p.eclProfile === "gj" ? ctx.p.gj : ctx.p.eclipse) || "",
      leg: ctx.p.cLeg || ctx.p.legendary || "",
    };
    const wanted = ctx.parseIds(L[mode]).filter(id => (id < 400 || (id > 400 && id < 600)) && window.player.pu.levelables[id]);
    const maxPerRun = 10;

    const activated = [];
    let note = "";
    const legWanted = ctx.parseIds(L.leg).filter(id => id > 400 && id < 500);
    const takeLeg = id => {
      const cost = legendaryCost(id);
      if (pu.storedSelections.lt(cost)) return `legendarna ${id} wylosowana — zbieram ${window.formatWhole(pu.storedSelections)}/${cost} wyborów`;
      const prev = pu.selectedPunchcards[4];
      pu.selectedPunchcards[4] = id; pu.selectionIndex = 4; pu.selectionCost = new window.Decimal(cost);
      if (ctx.click("pu", 10, { refresh: true }) && hasCard(id)) { activated.push(id); ctx.did(); ctx.log(`Legendarna ${id} aktywowana`); return null; }
      pu.selectedPunchcards[4] = prev;
      return `przycisk nieaktywny dla ${id}`;
    };
    // Aniciffo (403) da się wybrać tylko w biegu, w którym nie wzięto jeszcze żadnej karty (du.noPunchcards),
    // po 7 resetach LE w Eclipse albo 10 poza nim. Do tego momentu trzymamy wszystkie wybory — każda karta przekreśla 403.
    const P = window.player;
    if (ctx.p.aniFirst && legWanted.includes(403) && !hasCard(403) && P.du?.noPunchcards
        && P.s?.pylonBuilt && P.bl?.noxDefeated && window.hasUpgrade("wel", 21)
        && (P.pet.legPetTimers[0].active || window.hasUpgrade("ani", 16))) {
      const need = P.pet.legPetTimers[0].active ? 7 : 10, cost = legendaryCost(403);
      if (!P.du.aniciffoSummon) return ctx.status(`Aniciffo: czekam bez kart — resety LE ${Number(P.le.resetAmount)}/${need}, wybory ${window.formatWhole(pu.storedSelections)}/${cost}`);
      if (pu.storedSelections.lt(cost)) return ctx.status(`Aniciffo przyzwany — zbieram wybory ${window.formatWhole(pu.storedSelections)}/${cost}`);
      const r = takeLeg(403);
      if (r) return ctx.status(r);
    }
    // Legendarna z układu (401/402) — przed zwykłymi kartami, gdy tylko da się ją wybrać.
    for (const id of legWanted) {
      if (id === 403 || hasCard(id)) continue;
      const card = window.layers.pu.levelables[id];
      if (!card || !window.run(card.canSelect, card)) continue;
      const r = takeLeg(id);
      if (r) return ctx.status(`${mode}: ${r}`);
    }
    while (activated.length < maxPerRun) {
      let missing = wanted.filter(id => !hasCard(id));
      const selectable = id => { const c = window.layers.pu.levelables[id]; return c && window.run(c.canSelect, c); };
      if (ctx.p.fillRest && !missing.some(selectable)) {
        // Lista wyczerpana (albo reszta niedostępna) — dobieramy pozostałe dostępne karty: zwykłe i radioaktywne,
        // najpierw o najniższym poziomie (najwięcej zyskują na XP). Legendarnych nie ruszamy.
        const extra = Object.keys(window.player.pu.levelables).map(Number)
          .filter(id => id > 0 && (id < 400 || (id > 500 && id < 600)) && !hasCard(id) && !missing.includes(id) && selectable(id))
          .sort((a, b) => Number(window.getLevelableAmount("pu", a)) - Number(window.getLevelableAmount("pu", b)));
        missing = [...missing, ...extra];
      }
      if (!missing.length) { note = "wszystkie dostępne karty są aktywne"; break; }
      if (pu.storedSelections.lt(1)) { note = `czekam na wybór (${window.player.universe})`; break; }
      const legOk = () => true;
      const cardCost = id => (id > 400 && id < 500) ? legendaryCost(id) : id > 500 ? ([503, 505, 506].includes(id) ? 2 : 3) : 1;
      const next = missing.find(id => {
        const card = window.layers.pu.levelables[id];
        if (!card || !legOk(id) || !window.run(card.canSelect, card)) return false;
        // Karty spoza listy (dobieranie): nie czekamy na droższą — bierzemy pierwszą, na którą już nas stać.
        return wanted.includes(id) || pu.storedSelections.gte(cardCost(id));
      });
      if (next === undefined) { note = `karty ${missing.join(", ")} niedostępne`; break; }
      const leg = next > 400 && next < 500;
      // Karty radioaktywne (5xx): zwykły slot, ale droższe — 3 wybory (503/505/506: 2), jak liczy gra.
      const cost = leg ? legendaryCost(next) : next > 500 ? ([503, 505, 506].includes(next) ? 2 : 3) : 1;
      if (pu.storedSelections.lt(cost)) { note = `czekam na ${cost} wybory dla ${next} (mam ${window.formatWhole(pu.storedSelections)})`; break; }

      const slot = leg ? 4 : 0;
      const prev = { card: pu.selectedPunchcards[slot], index: pu.selectionIndex, cost: pu.selectionCost };
      pu.selectedPunchcards[slot] = next;
      pu.selectionIndex = slot;
      pu.selectionCost = new window.Decimal(cost);
      if (!ctx.click("pu", 10, { refresh: true }) || !hasCard(next)) {
        // Nie udało się — nie zostawiamy podmienionej karty w wyborze.
        pu.selectedPunchcards[slot] = prev.card;
        pu.selectionIndex = prev.index;
        pu.selectionCost = prev.cost;
        window.updateClickableTemp("pu");
        note = `przycisk nieaktywny dla ${next}`;
        break;
      }
      activated.push(next);
      ctx.did();
    }
    if (activated.length) ctx.status(`${mode}: aktywowano ${activated.join(", ")}` + (note ? ` · ${note}` : ""));
    else ctx.status(`${mode}: ${note}`);
  },
};

// Hive (UB) potrafi zostać zapauzowany na stałe: gra pauzuje go chwilowo przy Eclipse (umiejętność legendarnego peta)
// i przy walce w Black Heart. Gdy te dwie pauzy się nałożą, po obu gra przywraca „pauzę” jako stan zapamiętany.
// To makro odpauzowuje Hive tylko wtedy, gdy żadna z tych chwilowych pauz nie powinna już trwać.
export const hiveUnpause = {
  id: "hive-unpause",
  name: "Pilnuj, żeby Hive nie wisiał na pauzie",
  group: "Hive",
  every: 5,
  description:
    "Gra chwilowo pauzuje Hive (β) w czasie Eclipse i walki w Black Heart, a gdy obie pauzy się nałożą, Hive zostaje " +
    "zapauzowany na stałe. Makro odpauzowuje go, gdy Eclipse nie trwa i nie toczy się walka w Black Heart. " +
    "Wyłącz je, jeśli sam chcesz trzymać Hive na pauzie.",
  available: () => Boolean(window.player?.uni?.UB && window.player.pol?.unlockHive >= 2 && typeof window.pauseUniverse === "function"),
  run(ctx) {
    const P = window.player;
    if (!P.uni.UB.paused) { ctx.status("Hive działa"); return; }
    const eclipse = Boolean(P.pet?.legPetTimers?.[0]?.active);
    const bhFight = P.subtabs?.bh?.stuff === "bullet";
    if (eclipse || bhFight) { ctx.status(`Hive na pauzie przez ${eclipse ? "Eclipse" : "walkę w Black Heart"} — czekam`); return; }
    window.pauseUniverse("UB", "unpause");
    P.uni.UB.lastPaused = false;
    ctx.did();
    ctx.log("odpauzowano Hive");
    ctx.status("odpauzowano Hive");
  },
};

// Space Energy (DU1): reset Space Energy → kupno ulepszeń i buyabli Normality → reset… Normality przybywa pasywnie.
// Klika ten sam reset co gracz (ds 11) i kupuje to, co gracz mógłby kupić — nic nie dodaje.
export const spaceLoop = {
  id: "space-loop",
  name: "Space Energy: reset + Normality",
  group: "Darkness: D1 + AD1",
  every: 0,
  description:
    "Po każdym resecie Space Energy odkupuje ulepszenia Normality (I–IV…) i buyable Normality (najtańsze najpierw). " +
    "Sprawdza stan w każdej klatce gry. Domyślnie resetuje Space Energy na szczycie tempa zysku (SE/s od ostatniego " +
    "resetu) — u Ciebie wychodzi to ok. 1 s; same resety co klatkę dają ~8× mniej, bo Normality nie zdąży odrosnąć. " +
    "Do wyboru też „co klatkę” i „co stały czas”. Opcjonalnie kupuje buyable Space Energy/Space i robi resety Normality.",
  params: [
    { key: "buyN", label: "Kupuj ulepszenia i buyable Normality", type: "bool", default: true },
    { key: "buyDs", label: "Kupuj też buyable Space Energy / Space (zawsze w profilu SE w Casino Killer)", type: "bool", default: false },
    { key: "seFrac", label: "Buyable za Space Energy (długość…spissitude): pojedynczy zakup maks. % posiadanej SE", type: "number", default: 5, min: 0, max: 100, step: 1 },
    { key: "seWindow", label: "…i tylko przez pierwsze N s przebiegu SMA (0 = cały przebieg)", type: "number", default: 120, min: 0, step: 10 },
    { key: "reset", label: "Rób reset Space Energy", type: "bool", default: true },
    { key: "mode", label: "Kiedy resetować", type: "select", default: "peak",
      options: [["tick", "co klatkę (najszybciej)"], ["peak", "na szczycie tempa zysku"], ["time", "co stały czas"]] },
    { key: "patience", label: "Cierpliwość (kolejne spadki tempa)", type: "number", default: 2, min: 1, step: 1 },
    { key: "minSec", label: "Min. czas między resetami (s)", type: "number", default: 0.1, min: 0, step: 0.05 },
    { key: "fixedSec", label: "Stały czas resetu (s, tryb „co stały czas”)", type: "number", default: 1, min: 0.05, step: 0.05 },
    { key: "nReset", label: "Rób też resety Normality (szczyt tempa)", type: "bool", default: false },
  ],
  available: g => g.layerActive("ds") && Boolean(window.layers.ds?.clickables?.[11]),
  run(ctx) {
    const P = window.player, D = window.Decimal, st = ctx.state, now = Date.now();
    let bought = 0;
    const buyCheapest = (layer, ids, maxFrac = null) => {
      for (let guard = 0; guard < 500; guard++) {
        let best = null;
        for (const id of ids) {
          const B = window.layers[layer].buyables?.[id], t = window.tmp[layer].buyables?.[id];
          if (!B || !t || !t.unlocked) continue;
          let cost, cur;
          try { cost = new D(B.cost.call(B)); cur = new D(B.currency ? B.currency.call(B) : 0); } catch (e) { continue; }
          const lim = B.purchaseLimit ? new D(B.purchaseLimit.call(B)) : null;
          if (lim && new D(P[layer].buyables[id]).gte(lim)) continue;
          if (cur.lt(cost)) continue;
          if (maxFrac?.[id] != null && cost.gt(cur.mul(maxFrac[id]))) continue; // nie przepalaj waluty, która liczy się do zapasu
          if (!best || cost.lt(best.cost)) best = { id, cost };
        }
        if (!best) break;
        const before = new D(P[layer].buyables[best.id]);
        window.buyBuyable(layer, best.id);
        if (new D(P[layer].buyables[best.id]).lte(before)) break;
        bought++;
      }
    };
    // Tryb „co klatkę”: najpierw reset, potem od razu odkup — kolejna klatka rośnie już z kupionymi buyable.
    // Mind VII (mr 17): poza Eclipse gra daje co sekundę 10% SE z resetu — reset (zerujący Normality) przestaje się opłacać.
    const sePassive = window.hasUpgrade("mr", 17) && !P.pet?.legPetTimers?.[0]?.active;
    if (ctx.p.reset && !sePassive && ctx.p.mode === "tick" && new D(P.ds.spaceEnergyToGet).gte(1) && ctx.click("ds", 11, { refresh: true })) {
      st.n_resets = (st.n_resets || 0) + 1; ctx.did();
    }
    if (ctx.p.buyN) {
      for (const id of Object.keys(window.layers.dn.upgrades || {})) {
        if (isNaN(id) || window.hasUpgrade("dn", id)) continue;
        const u = window.tmp.dn.upgrades?.[id];
        if (u && u.unlocked && window.canAffordUpgrade("dn", id)) { window.buyUpgrade("dn", id); if (window.hasUpgrade("dn", id)) bought++; }
      }
      buyCheapest("dn", [11, 12, 13, 14, 15]);
    }
    const seProfile = settings().macros?.["casino-killer"]?.params?.smaProfile === "se";
    if (ctx.p.buyDs || seProfile) {
      // Buyable 11–14 płacą Space Energy, z której liczy się zapas przy wyjściu z SMA — kupujemy je tylko za ułamek SE.
      // …i tylko na początku przebiegu SMA: później SE trzeba już zbierać na zapas, a zakupy przestają się zwracać.
      const inSMA = Boolean(P.sma?.inStarmetalChallenge) && !P.pet?.legPetTimers?.[0]?.active;
      if (inSMA && !st.smaIn) st.smaStart = now;
      st.smaIn = inSMA;
      const early = !ctx.p.seWindow || (inSMA && st.smaStart && (now - st.smaStart) / 1000 < ctx.p.seWindow);
      const f = early ? Math.max(0, Math.min(1, ctx.p.seFrac / 100)) : 0;
      buyCheapest("ds", Object.keys(window.layers.ds.buyables || {}).filter(k => !isNaN(k)).map(Number), { 11: f, 12: f, 13: f, 14: f });
    }
    if (bought) ctx.did(bought);

    // opcjonalny reset Normality na szczycie tempa
    if (ctx.p.nReset) {
      const g = new D(P.dn.normalityToGet), ns = st.n ??= {};
      ns.t0 ??= now;
      const s = (now - ns.t0) / 1000, r = s > 0 ? g.div(s) : new D(0);
      if (s >= 1 && g.gte(1) && ns.best && r.lt(new D(ns.best)) && ctx.click("dn", 11, { refresh: true })) { ns.t0 = now; ns.best = 0; }
      else if (!ns.best || r.gt(new D(ns.best))) ns.best = r.toString();
    }

    if (ctx.p.mode === "tick") {
      st.t0 ??= now;
      if (now - (st.sLast || 0) > 1000) {
        const s = (now - st.t0) / 1000;
        ctx.status(`resety co klatkę: ${st.n_resets || 0} w ${s.toFixed(0)} s · SE ${window.format(P.ds.spaceEnergy)}`);
        st.sLast = now;
      }
      return;
    }
    const gain = new D(P.ds.spaceEnergyToGet);
    st.t0 ??= now;
    if (st.lastGain && gain.lt(new D(st.lastGain).mul(0.5))) { st.t0 = now; st.bestRate = 0; st.down = 0; } // reset z zewnątrz
    st.lastGain = gain.toString();
    const sec = (now - st.t0) / 1000;
    const rate = sec > 0 ? gain.div(sec) : new D(0);
    let why = "";
    if (ctx.p.reset && !sePassive && sec >= ctx.p.minSec && gain.gte(1)) {
      if (ctx.p.mode === "time") { if (sec >= ctx.p.fixedSec) why = "czas"; }
      else if (st.bestRate && rate.lt(new D(st.bestRate))) { st.down = (st.down || 0) + 1; if (st.down >= ctx.p.patience) why = "szczyt tempa"; }
      else st.down = 0;
    }
    if (!st.bestRate || rate.gt(new D(st.bestRate))) st.bestRate = rate.toString();
    if (why && ctx.click("ds", 11, { refresh: true })) {
      ctx.did();
      st.t0 = now; st.bestRate = 0; st.lastGain = null; st.down = 0;
      ctx.status(`reset (${why}) po ${sec.toFixed(1)} s, +${window.format(gain)} SE · kupiono ${bought}`);
      return;
    }
    ctx.status(`+${window.format(gain)} SE po ${sec.toFixed(1)} s · kupiono ${bought}`);
  },
};

// Punchcards: „Level Up” w kolekcji dla każdej karty, która ma XP na następny poziom (tak jak przycisk gry, łącznie z bulk).
export const punchcardLevelUp = {
  id: "punchcard-levelup",
  name: "Punchcards: Level Up w kolekcji",
  group: "Darkness: D1 + AD1",
  every: 0.5,
  description: "Awansuje każdą kartę w kolekcji, która ma XP na kolejny poziom (jak przycisk „Level Up” gry, wielokrotnie). Przydatne przy Blood Drain.",
  params: [],
  available: g => g.layerActive("pu") && Boolean(window.layers.pu?.levelables),
  run(ctx) {
    const L = window.layers.pu.levelables, pl = window.player.pu.levelables;
    const ups = [];
    for (const k of Object.keys(pl)) {
      const id = Number(k);
      if (!id || !L[id]?.xpReq) continue;
      let n = 0;
      for (; n < 1000; n++) {
        const req = new window.Decimal(window.run(L[id].xpReq, L[id]));
        if (req.lte(0) || window.getLevelableXP("pu", id).lt(req)) break;
        window.addLevelableXP("pu", id, req.neg());
        window.addLevelables("pu", id, 1);
      }
      if (n) ups.push(`${id}+${n}`);
    }
    if (ups.length) { window.updateLevelableTemp?.("pu"); ctx.did(ups.length); ctx.log("Level Up: " + ups.join(", ")); }
  },
};

// Eclipse: autopilot całego biegu (Dark Universe 1 z aktywną umiejętnością Eclipse).
// Fazy: grind (resety LE + boostery + Dark Grass) → chmury (kupno ulepszeń Vaporizera, m.in. bulk boosterów)
// → grind → finał (chmury pod Vaporized Eclipse = ×ES przy wyjściu) → wyjście.
const grassAutomated = () => window.hasUpgrade("dn", 13) || window.hasMilestone("db", 16) || window.hasMilestone("rar", 14);
const ecl = { phase: "grind", lastProg: 0, phaseStart: 0, lastDv15: 0, active: false };
const clk = (layer, id) => {
  const C = window.layers[layer]?.clickables?.[id];
  if (!C) return false;
  try { if (C.unlocked && !window.run(C.unlocked, C)) return false; if (!window.run(C.canClick, C)) return false; } catch { return false; }
  C.onClick.call(C);
  return true;
};
const buyMax = (layer, id) => {
  const b = window.layers[layer]?.buyables?.[id];
  if (!b) return 0;
  const before = Number(window.getBuyableAmount(layer, id));
  if (new window.Decimal(before).gte(b.purchaseLimit())) return 0;
  if (!b.canAfford.call(b)) return 0;
  b.buy.call(b, true);
  return Number(window.getBuyableAmount(layer, id)) - before;
};
const buyOne = (layer, id) => {
  const b = window.layers[layer]?.buyables?.[id];
  if (!b) return false;
  const before = Number(window.getBuyableAmount(layer, id));
  if (new window.Decimal(before).gte(b.purchaseLimit()) || !b.canAfford.call(b)) return false;
  b.buy.call(b);
  return Number(window.getBuyableAmount(layer, id)) > before;
};
/** Chmury: na zmianę Transpiration (16) i Vaporized Clouds (11), pojedynczo. Zwraca, czy kupiono 16. */
// Heart Upgrade I (hr 11): gra sama (i za darmo) kupuje wszystkie buyables Vaporizera — wtedy nie dublujemy zakupów.
const dvAuto = () => Boolean(window.hasUpgrade?.("hr", 11));
const growClouds = () => {
  if (dvAuto()) return false;
  let got16 = false;
  for (let g = 0; g < 400; g++) {
    const a = buyOne("dv", 16), b = buyOne("dv", 11);
    got16 ||= a;
    if (!a && !b) break;
  }
  return got16;
};
const dvUpgradesLeft = () => [11, 12, 13, 14].filter(id => {
  const u = window.layers.dv?.upgrades?.[id];
  return u && window.run(u.unlocked, u) && !window.hasUpgrade("dv", id);
});

// Karty dostępne tylko w Eclipse: canSelect wymaga aktywnej umiejętności Eclipse (bez negacji).
const ECL_ONLY = /(^|[^!])player\.pet\.legPetTimers\[0\]\.active/;
const eclOnly = id => { try { return ECL_ONLY.test(String(window.layers.pu.levelables[id].canSelect)); } catch { return false; } };
/** Pod koniec Eclipse: resztę wyborów na karty spoza listy Casino Killera — najpierw tylko-Eclipse, potem najniższy poziom, potem najmniej XP. */
function spendLeftoverCards(ctx) {
  const P = window.player, pu = P.pu;
  if (!pu || pu.storedSelections.lt(1)) return [];
  const ck = settings().macros?.["casino-killer"];
  if (ck?.enabled) {
    const key = ck.params?.eclProfile === "gj" ? "gj" : "eclipse";
    const missing = ctx.parseIds(ck.params?.[key] ?? "").filter(id => id < 400 && pu.levelables[id] && !hasCard(id)
      && window.run(window.layers.pu.levelables[id].canSelect, window.layers.pu.levelables[id]));
    if (missing.length) return []; // najpierw lista Casino Killera
  }
  const out = [];
  for (let guard = 0; guard < 30 && pu.storedSelections.gte(1); guard++) {
    const cands = Object.keys(pu.levelables).map(Number).filter(id => id >= 100 && id < 400 && !hasCard(id) && (() => {
      const c = window.layers.pu.levelables[id]; try { return c && window.run(c.canSelect, c); } catch { return false; } })());
    if (!cands.length) break;
    const key = id => [eclOnly(id) ? 0 : 1, Number(window.getLevelableAmount("pu", id)), Number(window.getLevelableXP("pu", id))];
    cands.sort((a, b) => { const x = key(a), y = key(b); return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]; });
    const id = cands[0];
    const prev = { card: pu.selectedPunchcards[0], index: pu.selectionIndex, cost: pu.selectionCost };
    pu.selectedPunchcards[0] = id; pu.selectionIndex = 0; pu.selectionCost = new window.Decimal(1);
    if (!ctx.click("pu", 10, { refresh: true }) || !hasCard(id)) {
      pu.selectedPunchcards[0] = prev.card; pu.selectionIndex = prev.index; pu.selectionCost = prev.cost;
      break;
    }
    out.push(id);
  }
  return out;
}

// Tryb Time Capsules: wszystko naraz w pętli — reset LE, boostery, trawa, ulepszenia i buyables chmur, Time buyables —
// a reset kapsuł, gdy tempo kapsuł/s (od ostatniego resetu) minie szczyt. Reset kapsuł zeruje chmury, ich buyables,
// trawę i boostery, więc po nim pętla sama zaczyna od nowa.
const tcSt = { t0: 0, best: 0, bestT: 0 };
// Aniciffo Upgrade (ani 19): booster nie resetuje generatorów — wtedy kupujemy zawsze i od razu.
const boostFree = () => Boolean(window.hasUpgrade?.("ani", 19));
const buyTimeBuyables = () => {
  let n = 0;
  // dt 13 „Running Out of Time” spowalnia zegar Eclipse. Z kartą 403 zegar rośnie, a time radiation liczy się z √(czasu Eclipse),
  // więc wtedy ten buyable tylko szkodzi — pomijamy go.
  const up = !!window.getLevelableTier("pu", 403, true);
  for (let g = 0; g < 2000; g++) {
    const ids = [11, 12, 13, 14, 15, 16].filter(id => {
      if (id === 13 && up) return false;
      const b = window.layers.dt?.buyables?.[id];
      if (!b || window.tmp.dt.buyables[id]?.unlocked === false) return false;
      return new window.Decimal(window.getBuyableAmount("dt", id)).lt(b.purchaseLimit()) && b.canAfford.call(b);
    });
    if (!ids.length) break;
    const id = ids.reduce((a, b) => (Number(window.layers.dt.buyables[a].cost()) <= Number(window.layers.dt.buyables[b].cost()) ? a : b));
    if (!buyOne("dt", id)) break; n++;
  }
  return n;
};
function tcLoop(ctx, P, now, did, timeLeft, timerUp) {
  const D = window.Decimal;
  if (!tcSt.t0 || ecl.phase !== "tc") { Object.assign(tcSt, { t0: now, best: 0, bestT: now }); ecl.phase = "tc"; }
  if (clk("le", 13)) did.push(`reset LE (${Number(P.le.resetAmount)})`);
  const bulk = window.hasUpgrade("dv", 13), b0 = Number(P.db.boosters);
  const bulkReady = Number(P.db.boosterBulk) >= ctx.p.bulkMin || now - (ecl.lastBoost ?? 0) >= ctx.p.bulkWait;
  if ((boostFree() || (bulk ? bulkReady : b0 < ctx.p.single)) && clk("db", 11) && Number(P.db.boosters) > b0) { ecl.lastBoost = now; did.push(`boostery ${b0}→${Number(P.db.boosters)}`); }
  if (!grassAutomated()) for (const id of [11, 12, 13, 14, 15, 16]) if (buyMax("dgr", id)) did.push(`grass ${id}`);
  for (const id of dvUpgradesLeft()) if (window.canAffordUpgrade("dv", id)) { window.buyUpgrade("dv", id); did.push(`dv upg ${id}`); }
  if (!P.dv.producingClouds) clk("dv", 11);
  growClouds();
  for (let g = 0; g < (dvAuto() ? 0 : 1000); g++) {
    const ids = [12, 13, 14].filter(id => {
      const b = window.layers.dv.buyables[id];
      return b && new D(window.getBuyableAmount("dv", id)).lt(b.purchaseLimit()) && b.canAfford.call(b);
    });
    if (!ids.length) break;
    const id = ids.reduce((a, b) => (Number(window.layers.dv.buyables[a].cost()) <= Number(window.layers.dv.buyables[b].cost()) ? a : b));
    if (!buyOne("dv", id)) break;
  }
  const nT = buyTimeBuyables(); if (nT) did.push(`Time buyables +${nT}`);

  const toGet = Number(P.dt.timeCapsulesToGet), el = now - tcSt.t0, rate = el > 0 ? toGet / el : 0;
  if (rate > tcSt.best) { tcSt.best = rate; tcSt.bestT = now; }
  const ending = !timerUp && timeLeft <= ctx.p.finalAt;
  const canTc = window.run(window.layers.dt.clickables[11].canClick, window.layers.dt.clickables[11]);
  // Reset kapsuł zeruje sporo (dark grass, boostery, chmury…). Gdy daje mniej niż tcSkipPct% posiadanych kapsuł — pomijamy go.
  const have = Number(P.dt.timeCapsules), negligible = have > 0 && toGet < have * ctx.p.tcSkipPct / 100;
  if (canTc && toGet >= 1 && !negligible && (ending || (el >= ctx.p.tcMin && now - tcSt.bestT >= ctx.p.tcPatience))) {
    clk("dt", 11);
    did.push(`reset kapsuł +${window.formatWhole(toGet)} (${el.toFixed(0)} s)`);
    ctx.log(`Time Capsules +${window.formatWhole(toGet)} po ${el.toFixed(0)} s`);
    Object.assign(tcSt, { t0: now, best: 0, bestT: now });
  }
  if (ending) {
    // Koniec czasu: ostatni reset kapsuł (już zrobiony wyżej, jeśli się dało), potem zwykły finał pod Eclipse Shards —
    // reset kapsuł zeruje Vaporized Eclipse, więc shardy podbijamy dopiero po nim.
    ecl.phase = "final"; ecl.phaseStart = ecl.lastDv15 = ecl.lastDv16 = now;
    did.push("finał: shardy");
  }
  if (did.length) ctx.did(did.length);
  const left = timerUp ? "" : ` · czas ${window.formatTime(timeLeft)}`;
  ctx.status(`kapsuły · ${window.formatWhole(P.dt.timeCapsules)} (+${window.formatWhole(toGet)} za ${el.toFixed(0)} s${negligible ? `, < ${ctx.p.tcSkipPct}% — bez resetu` : ""})${left}${did.length ? " · " + did.join(", ") : ""}`);
}

export const eclipseRun = {
  id: "eclipse-run",
  name: "Eclipse: autopilot biegu",
  group: "Darkness: D1 + AD1",
  every: 0.1,
  description:
    "Prowadzi cały bieg Eclipse. 1) Grind: reset Light Extractora (Eclipse Shards), gdy tylko się da; boostery (pojedynczo do limitu, " +
    "z bulkiem bez limitu); Dark Grass buyables, dopóki gra ich nie automatyzuje. 2) Gdy postęp stanie, a brakuje ulepszeń Vaporizera: " +
    "(po wymaksowaniu trawy) produkcja chmur: Transpiration i Vaporized Clouds na zmianę, aż Transpiration stanie (max 100), ulepszenia " +
    "(m.in. bulk boosterów), reszta buyables raz/dwa, potem stop i chmury na 0. 3) Dalej grind. " +
    "4) Finał (postęp znów stoi albo kończy się czas Eclipse): chmury pod Vaporized Eclipse (×ES przy wyjściu) i wyjście. " +
    "Karty punchcard wybiera Casino Killer (profil Eclipse); w finale, gdy jego lista jest pełna, resztę wyborów makro wydaje na karty " +
    "tylko-Eclipse, potem o najniższym poziomie, potem z najmniejszym XP (podbijanie kart spoza listy). " +
    "Tryb Time Capsules: pętla — reset LE, boostery, trawa, ulepszenia i buyables chmur, Time buyables — i reset kapsuł, gdy tempo " +
    "kapsuł/s minie szczyt; na koniec czasu Eclipse ostatni reset kapsuł, a potem zwykły finał pod Eclipse Shards i wyjście.",
  params: [
    { key: "mode", label: "Cel biegu", type: "select", default: "es",
      options: [["es", "Eclipse Shards (chmury → finał pod Vaporized Eclipse)"], ["tc", "Time Capsules (pętla: chmury → reset kapsuł)"]] },
    { key: "tcPatience", label: "Kapsuły: reset, gdy tempo (kapsuły/s od ostatniego resetu) spada przez (s)", type: "number", default: 3, min: 0.5, step: 0.5 },
    { key: "tcSkipPct", label: "Kapsuły: nie resetuj, gdy reset da mniej niż tyle % posiadanych kapsuł", type: "number", default: 1, min: 0, step: 0.5 },
    { key: "tcMin", label: "Kapsuły: najkrótszy odstęp między resetami (s)", type: "number", default: 5, min: 0, step: 1 },
    { key: "single", label: "Boostery pojedynczo: do ilu", type: "number", default: 16, min: 0, step: 1 },
    { key: "stall", label: "Przed chmurami: postęp stoi, gdy brak resetu i nowych boosterów przez (s)", type: "number", default: 5, min: 1, step: 1 },
    { key: "stall2", label: "Przed finałem: postęp stoi, gdy brak resetu i nowych boosterów przez (s)", type: "number", default: 12, min: 1, step: 1 },
    { key: "grassTarget", label: "Trawa wystarczy do chmur od (Dark Grass, np. 1e130)", type: "text", default: "1e130" },
    { key: "grassQuiet", label: "…albo gdy nic z trawy nie kupiono przez (s)", type: "number", default: 4, min: 0.5, step: 0.5 },
    { key: "bulkMin", label: "Bulk boosterów: kupuj paczkę od (szt.)", type: "number", default: 20, min: 1, step: 1 },
    { key: "bulkWait", label: "Bulk boosterów: najdłużej czekaj na paczkę (s)", type: "number", default: 3, min: 0, step: 0.5 },
    { key: "cloudStall", label: "Chmury: Transpiration się zatrzymała, gdy brak zakupu przez (s)", type: "number", default: 3, min: 1, step: 1 },
    { key: "cloudMax", label: "Faza chmur: maks. czas (s)", type: "number", default: 90, min: 5, step: 5 },
    { key: "finalAt", label: "Finał najpóźniej, gdy czasu Eclipse zostało (s)", type: "number", default: 90, min: 0, step: 10 },
    { key: "finalStall", label: "Finał: wyjdź, gdy Vaporized Eclipse nie rośnie przez (s)", type: "number", default: 5, min: 1, step: 1 },
    { key: "exit", label: "Wychodź z Eclipse po finale (inaczej czeka na koniec czasu)", type: "bool", default: true },
    { key: "endCards", label: "Finał: resztę wyborów na karty spoza listy Casino Killera (tylko-Eclipse → najniższy poziom → najmniej XP)", type: "bool", default: true },
  ],
  available: () => Boolean(window.layers.le?.clickables?.[13] && window.layers.dv?.clickables?.[13]),
  run(ctx) {
    const P = window.player, now = performance.now() / 1000;
    const inEcl = P.sma?.inStarmetalChallenge && P.pet?.legPetTimers?.[0]?.active;
    // Chmury przetrwają wyjście z Eclipse, a przyspieszają upływ jego czasu (1,2^log10 chmur) — następny Eclipse
    // wypaliłby się w kilka sekund. Poza Eclipse i na jego starcie: stop produkcji i chmury na 0.
    const cloudsLeft = () => P.dv && (P.dv.producingClouds || new window.Decimal(P.dv.clouds).gt(0));
    if (!inEcl) {
      ecl.active = false;
      if (cloudsLeft()) { clk("dv", 12); clk("dv", 13); ctx.did(); ctx.log("Chmury po Eclipse wyzerowane"); }
      return ctx.status("poza Eclipse");
    }
    if (!ecl.active) {
      if (cloudsLeft()) { clk("dv", 12); clk("dv", 13); }
      Object.assign(ecl, { keepClouds: false, phase: "grind", lastProg: now, phaseStart: now, lastDv15: now, lastDv16: now, lastGrass: now, active: true });
    }
    const did = [];
    const timeLeft = Number(P.pet.legPetTimers[0].current);
    const timerUp = window.getLevelableTier?.("pu", 403, true); // z tą kartą czas rośnie, Eclipse nie kończy się sam

    if (ctx.p.mode === "tc" && ecl.phase !== "final") return tcLoop(ctx, P, now, did, timeLeft, timerUp);

    if (ecl.phase === "grind") {
      if (timerUp && ecl.keepClouds && !P.dv.producingClouds) clk("dv", 11);
      if (clk("le", 13)) { ecl.lastProg = now; did.push(`reset LE (${Number(P.le.resetAmount)})`); }
      const bulk = window.hasUpgrade("dv", 13);
      const b0 = Number(P.db.boosters);
      // Z bulkiem: większe paczki (każdy reset boosterów zeruje generatory), ale nie dłużej niż bulkWait.
      const bulkReady = Number(P.db.boosterBulk) >= ctx.p.bulkMin || now - (ecl.lastBoost ?? 0) >= ctx.p.bulkWait;
      if ((boostFree() || (bulk ? bulkReady : b0 < ctx.p.single)) && clk("db", 11) && Number(P.db.boosters) > b0) {
        ecl.lastProg = ecl.lastBoost = now; did.push(`boostery ${b0}→${Number(P.db.boosters)}`);
      }
      if (!grassAutomated()) for (const id of [11, 12, 13, 14, 15, 16]) if (buyMax("dgr", id)) { ecl.lastGrass = now; did.push(`grass ${id}`); }
      // Trawa musi być wymaksowana przed chmurami (Transpiration skaluje się z trawą).
      const grassDone = grassAutomated() || new window.Decimal(P.dgr.grass).gte(ctx.p.grassTarget) || now - (ecl.lastGrass ?? 0) > ctx.p.grassQuiet;
      const upgLeft = dvUpgradesLeft().length > 0;
      const stallFor = upgLeft ? ctx.p.stall : ctx.p.stall2; // po chmurach boostery w bulku rosną wolniej
      // Pierwsze chmury: od razu, gdy trawy wystarczy i nie czeka reset LE.
      const cloudNow = upgLeft && grassDone && new window.Decimal(P.dgr.grass).gte(ctx.p.grassTarget) && !window.run(window.layers.le.clickables[13].canClick, window.layers.le.clickables[13]);
      const stalled = cloudNow || (now - ecl.lastProg > stallFor && grassDone);
      if (!timerUp && timeLeft <= ctx.p.finalAt) { ecl.phase = "final"; ecl.phaseStart = ecl.lastDv15 = ecl.lastDv16 = now; }
      else if (stalled) {
        ecl.phase = dvUpgradesLeft().length ? "cloud" : "final";
        ecl.phaseStart = ecl.lastDv15 = ecl.lastDv16 = now;
      }
    } else if (ecl.phase === "cloud") {
      if (!P.dv.producingClouds) clk("dv", 11);
      for (const id of dvUpgradesLeft()) if (window.canAffordUpgrade("dv", id)) { window.buyUpgrade("dv", id); did.push(`dv upg ${id}`); }
      if (growClouds()) ecl.lastDv16 = now;
      const n16 = Number(window.getBuyableAmount("dv", 16));
      const grown = n16 >= 100 || now - (ecl.lastDv16 ?? ecl.phaseStart) > ctx.p.cloudStall;
      // Transpiration stanęła: kończymy fazę (gdy ulepszeń nie stać — wrócimy po kolejnym resecie, z większą trawą).
      if (grown || now - ecl.phaseStart > ctx.p.cloudMax) {
        // Ulepszenia 2–4 (12–14) są tanie (wzrost ×1,2–1,3) i pomagają w dalszym grindzie: kupujemy najtańsze do oporu.
        let n24 = 0;
        for (let g = 0; g < (dvAuto() ? 0 : 1000); g++) {
          const ids = [12, 13, 14].filter(id => {
            const b = window.layers.dv.buyables[id];
            return b && new window.Decimal(window.getBuyableAmount("dv", id)).lt(b.purchaseLimit()) && b.canAfford.call(b);
          });
          if (!ids.length) break;
          const id = ids.reduce((a, b) => (Number(window.layers.dv.buyables[a].cost()) <= Number(window.layers.dv.buyables[b].cost()) ? a : b));
          if (!buyOne("dv", id)) break; n24++;
        }
        for (let k = 0; k < 2; k++) buyOne("dv", 15);
        if (n24) did.push(`chmury 2–4 +${n24}`);
        // Stop i chmury na 0 (zdejmuje nerf i szybszy upływ czasu). Z kartą 403 czas Eclipse rośnie — chmury go przyspieszają,
        // a od czasu Eclipse zależy m.in. time radiation w AD1 — więc wtedy produkcja zostaje włączona.
        if (!timerUp) { clk("dv", 12); clk("dv", 13); } else ecl.keepClouds = true;
        ecl.phase = "grind"; ecl.lastProg = now; did.push(`chmury: koniec (Transpiration ${n16})`);
      }
    } else if (ecl.phase === "final") {
      // Bez resetu LE w finale — wyzerowałby trawę, a Transpiration skaluje się z trawą.
      if (ctx.p.endCards) { const cards = spendLeftoverCards(ctx); if (cards.length) did.push(`karty ${cards.join(", ")}`); }
      if (!P.dv.producingClouds) clk("dv", 11);
      // Najpierw rozkręcamy chmury (16/11 na zmianę), potem wszystko w Vaporized Eclipse.
      if (growClouds()) ecl.lastDv16 = now;
      const n16 = Number(window.getBuyableAmount("dv", 16));
      const grown = n16 >= 100 || now - (ecl.lastDv16 ?? ecl.phaseStart) > ctx.p.cloudStall;
      if (grown) {
        const n15 = buyMax("dv", 15);
        if (n15) { ecl.lastDv15 = now; did.push(`Vaporized Eclipse +${n15}`); }
      } else ecl.lastDv15 = now;
      const doneBuying = grown && now - ecl.lastDv15 > ctx.p.finalStall;
      if (ctx.p.exit && doneBuying && clk("le", 14)) {
        ecl.active = false; ctx.did(); ctx.log("Eclipse: wyjście");
        return ctx.status("wyszedłem z Eclipse");
      }
    }
    if (did.length) ctx.did(did.length);
    const left = timerUp ? "" : ` · czas ${window.formatTime(timeLeft)}`;
    ctx.status(`${ecl.phase} · resety ${Number(P.le.resetAmount)} · ES ${window.formatWhole(P.le.eclipseShardsToGetTrue)} · boostery ${Number(P.db.boosters)}${left}${did.length ? " · " + did.join(", ") : ""}`);
  },
};

// Dark Grass: zbieranie działek (siatka 5×5). Rośnie losowa działka o wartość trawy, aż do limitu działki —
// częste zbieranie nic nie traci, a nie pozwala działkom stać pełnym.
export const darkGrassPicker = {
  id: "dark-grass-picker",
  name: "Dark Grass: zbieranie działek",
  group: "Darkness: D1 + AD1",
  every: 0.2,
  description: "Zbiera wszystkie niepuste działki Dark Grass (siatka 5×5), w SMA i w Eclipse.",
  params: [],
  available: () => Boolean(window.layers.dgr?.grid && window.player.dgr),
  run(ctx) {
    const G = window.layers.dgr.grid;
    let n = 0;
    for (let c = 1; c <= 5; c++) for (let r = 1; r <= 5; r++) {
      const id = Number(`${c}0${r}`);
      const v = window.getGridData("dgr", id);
      if (v && new window.Decimal(v).gt(0)) { G.onClick.call(G, v, id); n++; }
    }
    if (n) ctx.did(n);
  },
};

// Funify (D1, z kartą Jocus 300): reset Funify, gdy wymaganie spełnione, i buyables za Fun Points (najtańszy najpierw).
// Gra automatyzuje to później (Hope: kamień 14 — funify bez resetu, 17 — buyables), wtedy makro tylko odpuszcza.
export const funifyLoop = {
  id: "funify-loop",
  name: "Funify: resety i buyables",
  group: "Darkness: D1 + AD1",
  every: 0.25,
  description:
    "Z aktywną kartą Jocus (300): robi reset Funify, gdy masz wymagane punkty — chyba że akurat da się zrobić reset LE " +
    "(ten ma pierwszeństwo, bo daje wybory kart). Kupuje buyables Funify za Fun Points, zawsze najtańszy i tylko do ustawionego % " +
    "posiadanych punktów — hope radiation liczy się z Fun Points, więc duże zakupy szarpią jej przyrost. " +
    "Gdy gra automatyzuje Funify (kamienie milowe Hope 14 / 17), makro odpowiednią część pomija.",
  params: [
    { key: "reset", label: "Resety Funify", type: "bool", default: true },
    { key: "buy", label: "Buyables Funify", type: "bool", default: true },
    { key: "pct", label: "…tylko gdy kosztują ≤ tyle % posiadanych Fun Points (stabilna farma hope radiation)", type: "number", default: 5, min: 0.1, max: 100, step: 1 },
  ],
  available: () => Boolean(window.layers.funify?.clickables?.[11]),
  run(ctx) {
    const P = window.player, D = window.Decimal;
    if (!window.getLevelableTier?.("pu", 300, true)) return ctx.status("czekam na kartę Jocus (300)");
    const did = [];
    const autoReset = window.hasMilestone("hor", 14), autoBuy = window.hasMilestone("hor", 17);
    if (ctx.p.reset && !autoReset) {
      const leReady = P.du.points.gte(P.le.starmetalAlloyReq) && !P.pet.legPetTimers[0].active;
      const c = window.layers.funify.clickables[11];
      if (!leReady && !P.le.universeResetSafety && c.canClick()) { c.onClick(); did.push(`reset Funify → ${window.formatWhole(P.funify.funify)}`); }
    }
    if (ctx.p.buy && !autoBuy) {
      const L = window.layers.funify.buyables;
      let n = 0;
      for (let g = 0; g < 2000; g++) {
        const cap = new D(P.funify.funPoints).mul(ctx.p.pct / 100);
        const ok = [11, 12, 13, 14, 15, 16].filter(id => L[id] && new D(window.getBuyableAmount("funify", id)).lt(L[id].purchaseLimit()) &&
          L[id].canAfford.call(L[id]) && new D(L[id].cost()).lte(cap));
        if (!ok.length) break;
        const id = ok.reduce((a, b) => (Number(L[a].cost()) <= Number(L[b].cost()) ? a : b));
        L[id].buy.call(L[id]); n++;
      }
      if (n) did.push(`buyables +${n}`);
    }
    if (did.length) ctx.did(did.length);
    ctx.status(`Funify ${window.formatWhole(P.funify.funify)} · ${window.format(P.funify.funPoints)} FP` + (did.length ? " · " + did.join(", ") : "") +
      (autoReset ? " · resety robi gra" : "") + (autoBuy ? " · buyables kupuje gra" : ""));
  },
};

// Grass Jump (D1) — tylko w Eclipse. Z kartą 308 grassjumpers rosną same (∝ liczba skoków), a z nich liczy się rage radiation.
// Kliknięcie rage zeruje grassjumpers i buyables GJ (nie liczbę skoków), więc po każdym trzeba je odkupić.
export const grassJumpLoop = {
  id: "grass-jump-loop",
  name: "Grass Jump: skoki i buyables",
  group: "Darkness: D1 + AD1",
  every: 0.25,
  description:
    "W Eclipse: robi Grass Jump, gdy dark grass dobije do wymagania — chyba że akurat da się zrobić reset LE (ten ma pierwszeństwo). " +
    "Z kartą Grass Jump (308) kupuje buyables GJ za grassjumpers, zawsze najtańszy. Gdy gra sama kupuje buyables GJ (kamień milowy Rage 14), makro je pomija.",
  params: [
    { key: "jump", label: "Rób Grass Jump", type: "bool", default: true },
    { key: "buy", label: "Kupuj buyables GJ (z kartą 308)", type: "bool", default: true },
  ],
  available: () => Boolean(window.layers.dgj?.clickables?.[11]),
  run(ctx) {
    const P = window.player, D = window.Decimal;
    if (!P.pet?.legPetTimers?.[0]?.active) return ctx.status("poza Eclipse — Grass Jump działa tylko w Eclipse");
    const did = [];
    const has308 = Boolean(window.getLevelableTier?.("pu", 308, true));
    const autoBuy = window.hasMilestone("rar", 17) && has308;
    if (ctx.p.jump && !P.le.universeResetSafety) {
      const leReady = P.du.points.gte(P.le.starmetalAlloyReq);
      const c = window.layers.dgj.clickables[11];
      if (!leReady && c.canClick()) { c.onClick(); did.push(`skok → ${window.formatWhole(P.dgj.grassJump)}`); }
    }
    if (ctx.p.buy && has308 && !autoBuy) {
      const L = window.layers.dgj.buyables;
      let n = 0;
      for (let g = 0; g < 3000; g++) {
        const ok = [11, 12, 13, 14, 15, 16].filter(id => L[id] && window.tmp.dgj.buyables[id]?.unlocked !== false &&
          new D(window.getBuyableAmount("dgj", id)).lt(L[id].purchaseLimit()) && L[id].canAfford.call(L[id]));
        if (!ok.length) break;
        const id = ok.reduce((a, b) => (Number(L[a].cost()) <= Number(L[b].cost()) ? a : b));
        const before = window.getBuyableAmount("dgj", id);
        L[id].buy.call(L[id]);
        if (!new D(window.getBuyableAmount("dgj", id)).gt(before)) break;
        n++;
      }
      if (n) did.push(`buyables +${n}`);
    }
    if (did.length) ctx.did(did.length);
    ctx.status(`skoki ${window.formatWhole(P.dgj.grassJump)} · ${window.format(P.dgj.grassJumpers)} GJ-ers (+${window.format(P.dgj.grassJumpersGain)}/s)` +
      (has308 ? "" : " · bez karty 308 grassjumpers nie rosną") + (did.length ? " · " + did.join(", ") : "") + (autoBuy ? " · buyables kupuje gra" : ""));
  },
};

// Przyciski wyboru układu Casino Killera w zakładce „ENTER” SMA (nad przyciskami wejścia). Układ i tak ustawia się
// przy wejściu do runu, więc to najwygodniejsze miejsce. Wstrzykujemy wiersz raw-html na początek treści zakładki.
function ckSettings() { return macroSettings(casinoKiller); }
function ckPickerHtml() {
  const cur = ckSettings().params.layout;
  const opts = [...Object.entries(CK_LAYOUTS).map(([k, v]) => [k, v.name.split(" — ")[0].split(" (")[0]]), ["custom", "Własny"]];
  const btn = ([k, label]) => `<button onclick="window.__ctbCkLayout('${k}')" style="margin:3px;padding:6px 10px;border-radius:8px;` +
    `font-family:monospace;font-size:13px;cursor:pointer;border:2px solid ${k === cur ? "#8af5a8" : "#555"};` +
    `background:${k === cur ? "#1f8a3c" : "#222"};color:#fff;${k === cur ? "font-weight:bold;" : ""}">${label}</button>`;
  return `<div style="max-width:620px;margin:8px auto 0"><div style="color:#ffffffbf;font-family:monospace;font-size:13px">` +
    `Casino Killer — układ kart na następny run:</div>${opts.map(btn).join("")}</div>`;
}
let ckPatched = null;
export const ckLayoutPicker = {
  id: "tweak-ck-picker",
  name: "Casino Killer: wybór układu w zakładce ENTER (SMA)",
  group: "Darkness: D1 + AD1",
  toggle: true,
  description: "Dodaje nad przyciskami wejścia do SMA/Eclipse (zakładka ENTER) rząd przycisków z układami kart Casino Killera. " +
    "Kliknięcie zmienia ustawienie „Układ kart” — tak jak w panelu toolboxa.",
  available: () => Boolean(window.layers.sma?.microtabs?.stuff?.ENTER),
  onEnable() {
    window.__ctbCkLayout = k => {
      ckSettings().params.layout = k; save();
      document.querySelectorAll(`select[data-ctb-param="casino-killer:layout"]`).forEach(s => { s.value = k; });
    };
    const tab = window.layers.sma.microtabs.stuff.ENTER, ftab = window.funcs?.sma?.microtabs?.stuff?.ENTER;
    if (tab.__ctbOrig) return;
    const orig = tab.content;
    const wrapped = function (...a) { const r = orig.apply(this, a); return [["raw-html", ckPickerHtml()], ...r]; };
    tab.__ctbOrig = orig; tab.content = wrapped;
    if (ftab && typeof ftab.content === "function") ftab.content = wrapped;
    ckPatched = { tab, ftab, orig };
  },
  onDisable() {
    if (!ckPatched) return;
    const { tab, ftab, orig } = ckPatched;
    tab.content = orig; delete tab.__ctbOrig;
    if (ftab && typeof ftab.content === "function") ftab.content = orig;
    ckPatched = null;
  },
};
