// A1 / Funify — challenge Numbness: pętla resetów apathy.
// Po każdym resecie odkupuje Feature (cp 11–17) i ulepszenia anonymity, kupuje ulepszenia Apathy oraz wybrane
// buyables za numbness, a reset apathy robi na szczycie tempa (apathy z resetu ÷ czas od poprzedniego resetu).
// Klika te same przyciski co gracz.

const NUMB_BUYABLES = [
  { id: 81, key: "doubler", label: "Numbness Doubler" },
  { id: 88, key: "reducer", label: "Challenge Reducer" },
  { id: 89, key: "booster", label: "Apathy Booster" },
  // tanie +1% wykładnika warstw — kupowane tylko, gdy kosztują ≤ 1% posiadanego numbness (nie podbierają na Reducer)
  { id: 82, key: "minor", label: "Perk Raiser", cheap: true },
  { id: 83, key: "minor", label: "Fundamental Anonymity", cheap: true },
  { id: 84, key: "minor", label: "Repli-Leaf", cheap: true },
  { id: 85, key: "minor", label: "Repli-Tree", cheap: true },
  { id: 86, key: "minor", label: "Repli-Grass", cheap: true },
  { id: 87, key: "minor", label: "Grass-Skipper", cheap: true },
];

const D = () => window.Decimal;
const has = (l, id) => window.hasUpgrade(l, id);

function buyUpgradesOf(layer, ids) {
  let n = 0;
  for (const id of ids) {
    if (has(layer, id)) continue;
    const t = window.tmp[layer]?.upgrades?.[id];
    if (!t || t.unlocked === false) continue;
    if (!window.canAffordUpgrade(layer, id)) continue;
    window.buyUpgrade(layer, id);
    if (has(layer, id)) n++;
  }
  return n;
}

function upgradeIds(layer, filter = () => true) {
  return Object.keys(window.layers[layer]?.upgrades || {}).filter(x => !isNaN(x)).map(Number).filter(filter).sort((a, b) => a - b);
}


// Automatyzacja gry w A1 (Cantepocalypse) — te same warunki co w automate()/update() gry.
function gameAuto() {
  const ms = (l, id) => Boolean(window.hasMilestone?.(l, id)), up = (l, id) => Boolean(window.hasUpgrade?.(l, id));
  const fear = window.inChallenge("fu", 11), numb = window.inChallenge("fu", 12);
  const open = !fear && (!numb || up("en", 18)); // „The Best QoL”: Numbness nie wyłącza automatyzacji
  return {
    cp: ms("s", 17) && open,          // Feature (cp 11–19)
    an: ms("s", 17) && open,          // ulepszenia anonymity
    rg: ms("s", 16) && open,          // buyables Repli-Grass
    rgGrow: open,                     // Repli-Grass rośnie sam (bez najeżdżania)
    pr: ms("gs", 13),                 // buyables perków — gra kupuje zawsze
    rt: ms("gs", 16),                 // buyables Repli-Trees — gra kupuje zawsze
    gs: ms("s", 16) && !fear && !numb, // Grass-Skip: w challenge'ach zawsze wyłączone
    fuUpg: up("en", 16),              // ulepszenia Funify 11–20 i Apathy 101–116
    fuBuy: up("en", 16),              // buyables fu 71–74, 81–92 (za darmo) i pasywny Grass-Skip
  };
}

export const numbnessLoop = {
  id: "numbness-loop",
  name: "Numbness/Fear: resety apathy + zakupy",
  group: "A1 / Funify",
  every: 0.25,
  description:
    "Działa w challenge'ach Numbness i Fear (w Fear tylko zakupy A1 i zbieranie Repli-Grass, bez apathy). Po każdym resecie odkupuje Feature I–VII i ulepszenia anonymity, kupuje buyables perków, " +
    "Repli-Trees, Repli-Grass i Grass-Skip, zbiera Repli-Grass, kupuje ulepszenia " +
    "Apathy oraz wybrane buyables za numbness (najtańszy najpierw), a reset apathy robi na szczycie tempa: gdy apathy z resetu " +
    "÷ czas od poprzedniego resetu przez kilka sekund nie przebija najlepszej wartości.",
  params: [
    { key: "features", label: "Odkupuj Feature I–VII", type: "bool", default: true },
    { key: "anonymity", label: "Kupuj ulepszenia anonymity", type: "bool", default: true },
    { key: "apathyUpg", label: "Kupuj ulepszenia Apathy", type: "bool", default: true },
    { key: "a1Buy", label: "Kupuj buyables: perki, Repli-Trees, Repli-Grass, Grass-Skip", type: "bool", default: true },
    { key: "a1Pct", label: "…ale tylko za ≤ tyle % posiadanej waluty na zakup (poza perkami)", type: "number", default: 5, min: 0.1, step: 1 },
    { key: "grass", label: "Zbieraj Repli-Grass (najechanie na pola siatki)", type: "bool", default: true },
    { key: "doubler", label: "Kupuj Numbness Doubler", type: "bool", default: true },
    { key: "reducer", label: "Kupuj Challenge Reducer", type: "bool", default: true },
    { key: "booster", label: "Kupuj Apathy Booster", type: "bool", default: true },
    { key: "minor", label: "Kupuj Numbness 2–7 (≤ 1% numbness, bez limitu po wymaksowaniu Doubler/Reducer/Booster)", type: "bool", default: true },
    { key: "reset", label: "Rób reset apathy", type: "bool", default: true },
    { key: "holdAn", label: "Nie resetuj, dopóki nie są kupione wszystkie ulepszenia anonymity (np. XII po Singularity)", type: "bool", default: true },
    { key: "gsDo", label: "Rób Grass-Skip (eksperymentalne)", type: "bool", default: false },
    { key: "gsMin", label: "…gdy da co najmniej tyle skipów", type: "number", default: 1, min: 1, step: 1 },
    { key: "gsHold", label: "Po Grass-Skip wstrzymaj resety apathy na (s)", type: "number", default: 120, min: 0, step: 10 },
    { key: "patience", label: "Szczyt tempa: tyle sekund poniżej najlepszego", type: "number", default: 3, min: 1, step: 1 },
    { key: "minSec", label: "Min. czas runu przed resetem (s)", type: "number", default: 10, min: 1, step: 1 },
  ],
  available: () => Boolean(window.player?.fu && (window.inChallenge?.("fu", 12) || window.inChallenge?.("fu", 11))),
  run(ctx) {
    const P = window.player, Dec = D(), st = ctx.state, now = Date.now() / 1000;
    if (new Dec(P.fu.funifyPause).gt(0)) { ctx.status("reset w toku…"); return; }
    let bought = 0;
    // Co gra już automatyzuje (warunki przepisane z jej automate()) — tego makro nie rusza.
    const A = gameAuto();
    if (ctx.p.features && !A.cp) bought += buyUpgradesOf("cp", [11, 12, 13, 14, 15, 16, 17]);
    if (ctx.p.anonymity && window.layers.an && !A.an) bought += buyUpgradesOf("an", upgradeIds("an"));
    if (ctx.p.apathyUpg) bought += buyUpgradesOf("fu", upgradeIds("fu", id => id > 100 && id < 200 && !(A.fuUpg && id <= 116)));

    // Automatyzacja tych warstw jest w Numbness wyłączona — kupujemy ich buyables jak gracz (najtańszy najpierw).
    if (ctx.p.a1Buy) {
      for (const layer of ["pr", "rt", "rg", "gs"].filter(l => !A[l])) {
        const L = window.layers[layer]?.buyables;
        if (!L || window.tmp[layer]?.layerShown === false) continue;
        const ids = Object.keys(L).filter(x => !isNaN(x));
        for (let guard = 0; guard < 200; guard++) {
          let best = null;
          for (const id of ids) {
            const B = L[id], t = window.tmp[layer].buyables[id];
            if (!t || t.unlocked === false || !B.currency || !B.cost) continue;
            // koszt i waluta liczone na świeżo (tmp bywa nieaktualne w trakcie serii zakupów)
            const cost = new Dec(B.cost.call(B)), have = new Dec(B.currency.call(B));
            if (!have.gte(cost) || cost.lte(0)) continue;
            if (B.purchaseLimit && window.getBuyableAmount(layer, id).gte(B.purchaseLimit.call(B))) continue;
            // linia oszczędności: do spodu tylko za perk points (liniowe); replicanti, anonymity itd. — max X%
            const linear = layer === "pr" && B.currency.call(B) === window.player.pr.perkPoints;
            if (!linear && cost.gt(have.mul(ctx.p.a1Pct / 100))) continue;
            if (!best || cost.lt(best.cost)) best = { id, cost, B };
          }
          if (!best) break;
          const before = window.getBuyableAmount(layer, best.id);
          best.B.buy.call(best.B); // kup jeden poziom, jak kliknięcie
          const after = new Dec(best.B.currency.call(best.B));
          if (after.lt(0) || after.isNan?.()) { ctx.log(`STOP: ${layer} ${best.id} zszedł z waluty poniżej zera`); ctx.p.a1Buy = false; break; }
          if (!window.getBuyableAmount(layer, best.id).gt(before)) break;
          bought++;
        }
      }
    }
    // Repli-Grass rośnie w Numbness tylko przez „zbieranie” — najechanie myszą na pole siatki (onHover gry).
    if (ctx.p.grass && !A.rgGrow && window.layers.rg?.grid && window.tmp.rg?.layerShown !== false) {
      const G = window.layers.rg.grid;
      for (let r = 1; r <= G.rows; r++) for (let c = 1; c <= G.cols; c++) {
        const id = r * 100 + c;
        if (new Dec(window.getGridData("rg", id)).gt(1)) G.onHover(window.getGridData("rg", id), id);
      }
    }

    const mainMaxed = NUMB_BUYABLES.filter(b => !b.cheap).every(b => {
      const L = window.layers.fu.buyables[b.id];
      return L?.purchaseLimit && window.getBuyableAmount("fu", b.id).gte(L.purchaseLimit.call(L));
    });
    // FEAR: ta sama ręczna automatyzacja A1 (Feature, anonymity, buyables, Repli-Grass), ale bez apathy i numbness.
    if (!window.inChallenge("fu", 12)) {
      if (bought) { ctx.did(bought); window.updateTemp?.(); }
      ctx.status(`FEAR: zakupy A1` + (bought ? ` · kupiono ${bought}` : "") + ` · replicanti ${window.format(P.cp.replicantiPoints)} · GS ${window.formatWhole(P.gs.grassSkip)}`);
      return;
    }

    // buyables za numbness: najtańszy dostępny, aż nic nie da się kupić.
    // Enhancement „A lot of Automation” (en 16): gra sama kupuje fu 71–74 i 81–92 za darmo — wtedy nic tu nie robimy.
    const en16 = A.fuBuy;
    for (let guard = 0; guard < (en16 ? 0 : 100); guard++) {
      let best = null;
      for (const b of NUMB_BUYABLES) {
        if (!ctx.p[b.key]) continue;
        const t = window.tmp.fu.buyables?.[b.id], L = window.layers.fu.buyables[b.id];
        if (!t || t.unlocked === false || !L) continue;
        if (L.purchaseLimit && window.getBuyableAmount("fu", b.id).gte(L.purchaseLimit.call(L))) continue;
        const cost = new Dec(t.cost);
        if (new Dec(P.fu.numb).lt(cost)) continue;
        // limit 1% obowiązuje tylko, dopóki któryś z głównych buyables (Doubler/Reducer/Booster) jest do dokupienia
        if (b.cheap && !mainMaxed && cost.gt(new Dec(P.fu.numb).mul(0.01))) continue;
        if (!best || cost.lt(best.cost)) best = { ...b, cost };
      }
      if (!best) break;
      const before = window.getBuyableAmount("fu", best.id);
      window.buyBuyable("fu", best.id);
      if (!window.getBuyableAmount("fu", best.id).gt(before)) break;
      bought++;
      if (!best.cheap) ctx.log(`${best.label} → ${window.formatWhole(window.getBuyableAmount("fu", best.id))}`);
    }
    if (bought) { ctx.did(bought); window.updateTemp?.(); }

    // reset apathy na szczycie tempa
    st.t0 ??= now; st.best ??= 0; st.below ??= 0;
    const gain = new Dec(P.fu.apathyToGet), sec = now - st.t0;
    const C = window.layers.fu.clickables?.[32];
    const can = C && C.canClick.call(C);
    // Grass-Skip robiony przez makro (opcjonalnie): ten sam przycisk co gracz
    const GSC = window.layers.gs?.clickables?.[11];
    // z en 16 Grass-Skip przybywa pasywnie bez resetu — reset tylko by szkodził
    if (ctx.p.gsDo && !en16 && GSC && window.tmp.gs?.layerShown !== false && new Dec(P.gs.grassSkipPause ?? 0).lte(0)
        && GSC.canClick.call(GSC) && new Dec(P.gs.grassSkipToGet).gte(ctx.p.gsMin)) {
      const n = new Dec(P.gs.grassSkipToGet);
      GSC.onClick.call(GSC);
      ctx.did(); ctx.log(`Grass-Skip +${window.format(n)}`);
      ctx.status(`Grass-Skip +${window.format(n)}`);
      return;
    }

    // Grass-Skip (albo inny reset w trakcie runu) zeruje replicanti: apathy z resetu nagle spada. To nie jest „szczyt minął”
    // — zaczynamy śledzić szczyt od nowa (czas runu liczy się dalej), żeby nie zresetować apathy zaraz po GS.
    const gsNow = Number(P.gs?.grassSkip ?? 0);
    if ((st.gs !== undefined && gsNow !== st.gs) || (st.lastGain && gain.lt(new Dec(st.lastGain).mul(0.5)))) {
      st.best = 0; st.below = 0; st.hold = now + ctx.p.gsHold;
      ctx.log(`Grass-Skip/reset w runie — wstrzymuję resety apathy na ${ctx.p.gsHold} s`);
    }
    st.gs = gsNow; st.lastGain = gain.toString();
    if (now < (st.hold ?? 0)) {
      ctx.status(`odbudowa po Grass-Skip: jeszcze ${Math.ceil(st.hold - now)} s · +${window.format(gain)} apathy`);
      return;
    }
    if (now - (st.sample ?? 0) >= 1) {
      st.sample = now;
      const R = can && sec > 0 ? gain.toNumber() / sec : 0;
      if (R > st.best) { st.best = R; st.below = 0; } else if (can) st.below++;
    }
    const rate = st.best * 60;
    const anMissing = ctx.p.holdAn && window.layers.an ? upgradeIds("an").filter(id => !has("an", id)) : [];
    if (anMissing.length && ctx.p.reset) {
      ctx.status(`długi run: czekam na ulepszenia anonymity (brakuje ${anMissing.length}) · +${window.format(gain)} apathy · anonymity ${window.format(P.an.anonymity)}`);
      return;
    }
    if (ctx.p.reset && can && sec >= ctx.p.minSec && st.best > 0 && st.below >= ctx.p.patience) {
      C.onClick.call(C);
      ctx.did();
      st.runs = (st.runs || 0) + 1;
      ctx.log(`reset apathy: +${window.format(gain)} po ${sec.toFixed(0)} s`);
      st.t0 = now; st.best = 0; st.below = 0; st.lastGain = null;
      ctx.status(`reset #${st.runs}: +${window.format(gain)} apathy (${rate.toFixed(0)}/min)`);
      return;
    }
    ctx.status(`run ${sec.toFixed(0)} s · +${window.format(gain)} apathy` + (st.best ? ` · najlepiej ${rate.toFixed(0)}/min` : "") + (bought ? ` · kupiono ${bought}` : ""));
  },
};
