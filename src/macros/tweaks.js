// Poprawki wyglądu gry (bez wpływu na rozgrywkę).
import { macroSettings } from "../core/settings.js";
import { perfCfg } from "../core/scheduler.js";

const BH_SKILL_BUTTONS = ["Skill-Buy-Level", "Skill-Level-Increase", "Skill-Level-Decrease"];
const ACTIVE = { backgroundColor: "#1f8a3c", border: "3px solid #8af5a8", color: "#ffffff", fontWeight: "bold" };

function patch() {
  const cl = window.layers.bh?.clickables;
  if (!cl) return false;
  for (const id of BH_SKILL_BUTTONS) {
    const b = cl[id];
    if (!b || b.__ctbOrigStyle) continue;
    const orig = b.style;
    b.__ctbOrigStyle = orig;
    b.style = function () {
      const look = { ...(typeof orig === "function" ? orig.call(this) : orig) };
      let can = false;
      try { can = typeof this.canClick === "function" ? this.canClick() : Boolean(this.canClick); } catch {}
      return can ? { ...look, ...ACTIVE } : { ...look, opacity: "0.6" };
    };
  }
  return true;
}

function unpatch() {
  const cl = window.layers.bh?.clickables;
  if (!cl) return;
  for (const id of BH_SKILL_BUTTONS) {
    const b = cl[id];
    if (b?.__ctbOrigStyle) { b.style = b.__ctbOrigStyle; delete b.__ctbOrigStyle; }
  }
}

export const bhSkillButtons = {
  id: "tweak-bh-skill-buttons",
  name: "BH: wyraźne przyciski skilli",
  group: "Wygląd",
  toggle: true, // bez pętli: tylko włącz/wyłącz
  description:
    "W Black Heart wyróżnia na zielono aktywne przyciski „Increase Level Cap” oraz zwiększania/zmniejszania poziomu " +
    "umiejętności, a nieaktywne przyciemnia. Tylko wygląd, bez wpływu na grę.",
  available: () => Boolean(window.layers.bh?.clickables),
  onEnable() { patch(); },
  onDisable() { unpatch(); },
};

// Laboratory: wchodzi do laboratorium (przycisk „Enter the Laboratory”), gdy minie cooldown.
// Domyślnie tylko w przerwie między walkami (Auto Enter gry czeka 30 s po walce), żeby nie przerywać farmy.
export const labAutoEnter = {
  id: "lab-auto-enter",
  name: "Laboratory: wejście po cooldownie",
  group: "Black Heart",
  every: 0.5,
  description:
    "Klika „Enter the Laboratory”, gdy cooldown laboratorium dobiegnie końca. Domyślnie czeka, aż skończy się bieżąca walka " +
    "w BH (Auto Enter gry wznawia farmę 30 s po walce, więc laboratorium wskoczy w tę przerwę). Opcjonalnie przerywa trwającą walkę.",
  params: [
    { key: "interrupt", label: "Przerywaj trwającą walkę w BH", type: "bool", default: false },
  ],
  available: g => g.layerActive("laboratory") && Boolean(window.layers.laboratory?.clickables?.enter),
  run(ctx) {
    const L = window.player.laboratory, stage = window.player.bh.currentStage;
    if (new window.Decimal(L.cooldown).gt(0)) { ctx.status(`cooldown: ${window.formatTime(L.cooldown)}`); return; }
    if (stage === "laboratory") { ctx.status("w laboratorium"); return; }
    if (stage && stage !== "none" && !ctx.p.interrupt) { ctx.status(`gotowe — czekam na koniec walki (${stage})`); return; }
    const C = window.layers.laboratory.clickables.enter;
    if (C.canClick.call(C)) { C.onClick.call(C); ctx.did(); ctx.log("Wejście do laboratorium"); ctx.status("wszedłem do laboratorium"); }
  },
};

// Softcapy w nagłówkach: linia „SOFTCAP…” zwraca "" poniżej progu, więc znika i cała zakładka skacze
// przy każdym szybkim resecie. Podmieniamy pusty wynik na niełamliwą spację — linia trzyma wysokość.
const SC_RE = /oftcap|hardcap/i;
let scPatched = [];

function scWalk(node, fnode) {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node) && node[0] === "raw-html" && typeof node[1] === "function" && !node[1].__ctbOrig && SC_RE.test(String(node[1]))) {
    const orig = node[1];
    // <sup> (np. SOFTCAP²) podnosi wysokość linii — line-height:0 trzyma ją jak pustą.
    const wrapped = function (...a) {
      const r = orig.apply(this, a);
      if (r === "" || r == null) return "&nbsp;";
      return typeof r === "string" ? r.replace(/<sup>/gi, "<sup style='line-height:0'>") : r;
    };
    wrapped.__ctbOrig = orig;
    node[1] = wrapped;
    if (fnode && typeof fnode[1] === "function") fnode[1] = wrapped;
    scPatched.push([node, fnode, orig]);
    return;
  }
  for (const k of Object.keys(node)) {
    const v = node[k];
    if (v && typeof v === "object" && !(v instanceof window.Decimal)) scWalk(v, fnode && typeof fnode === "object" ? fnode[k] : undefined);
  }
}

export const stableSoftcaps = {
  id: "tweak-stable-softcaps",
  name: "Nieruchome linie softcapów",
  group: "Wygląd",
  toggle: true,
  description:
    "Linie „SOFTCAP…/HARDCAP…” w nagłówkach zakładek nie znikają poniżej progu, tylko zostają jako pusta linia. " +
    "Dzięki temu przy szybkich resetach (np. Space w SMA) przyciski nie skaczą góra-dół. Tylko wygląd.",
  available: () => Boolean(window.layers && window.funcs),
  onEnable() {
    for (const L of Object.keys(window.layers)) {
      const l = window.layers[L], f = window.funcs?.[L];
      if (Array.isArray(l.tabFormat)) scWalk(l.tabFormat, f?.tabFormat);
      if (l.microtabs) scWalk(l.microtabs, f?.microtabs);
    }
  },
  onDisable() {
    for (const [node, fnode, orig] of scPatched) {
      node[1] = orig;
      if (fnode && typeof fnode[1] === "function") fnode[1] = orig;
    }
    scPatched = [];
  },
};

// Które osiągnięcia leżą w zakładkach, które gracz faktycznie widzi (zakładka ma przycisk i jest odblokowana).
let visCache = null, visAt = 0;
function visibleAch() {
  if (visCache && Date.now() - visAt < 10000) return visCache;
  const L = window.layers.achievements, out = new Set();
  const buttons = new Set();
  const findBtns = n => { if (!Array.isArray(n)) return; if (n[0] === "category-button" && Array.isArray(n[1])) buttons.add(String(n[1][2])); n.forEach(findBtns); };
  findBtns(L.tabFormat);
  for (const [k, tab] of Object.entries(L.microtabs?.stars ?? {})) {
    if (!buttons.has(String(k)) || !window.tmp.achievements?.microtabs?.stars?.[k]?.unlocked) continue;
    const walk = n => { if (!Array.isArray(n)) return; if (n[0] === "achievement") out.add(+n[1]); n.forEach(walk); };
    walk(tab.content);
  }
  visCache = out; visAt = Date.now();
  return out;
}

// Osiągnięcia z complete() trzeba w tej grze kliknąć w zakładce, żeby dały nagrodę — robimy to za gracza.
export const claimAchievements = {
  id: "claim-achievements",
  name: "Odbieraj spełnione osiągnięcia",
  group: "Inne",
  every: 2,
  description:
    "Część osiągnięć gra przyznaje dopiero po kliknięciu ich w zakładce Achievements (świecą się, ale nagroda nie działa). " +
    "Makro odbiera je automatycznie, gdy tylko warunek jest spełniony — tak jak kliknięcie, nic ponad to. " +
    "Tylko z zakładek osiągnięć, które już widzisz.",
  available: () => Boolean(window.layers?.achievements?.achievements),
  run(ctx) {
    const A = window.layers.achievements.achievements;
    for (const id of Object.keys(A)) {
      if (isNaN(+id) || window.hasAchievement("achievements", id)) continue;
      if (!visibleAch().has(+id)) continue;
      let ok = false;
      try { ok = A[id].complete && window.run(A[id].complete, A[id]); } catch {}
      if (ok) { window.completeAchievement("achievements", id); ctx.log(`Odebrano: ${A[id].name}`); ctx.did(); }
    }
  },
};

// Wyskakujące obrazki kart przy dobieraniu (cząsteczki nad dowolną zakładką) — przy wielu dobraniach naraz zasłaniają grę.
// Wspólny filtr wyskakujących efektów (makeParticles / makeShinies) — kilka przełączników, jedno opakowanie.
const fxFilters = new Map();
const fxOrig = {};
function fxSync() {
  for (const fn of ["makeParticles", "makeShinies"]) {
    if (fxFilters.size && !fxOrig[fn] && typeof window[fn] === "function") {
      const orig = fxOrig[fn] = window[fn];
      window[fn] = function (...a) {
        const text = a[3]?.text ?? a[2]?.text;
        if (typeof text === "string") for (const f of fxFilters.values()) if (f(fn, text)) return;
        return orig.apply(this, a);
      };
    } else if (!fxFilters.size && fxOrig[fn]) {
      window[fn] = fxOrig[fn]; delete fxOrig[fn];
    }
  }
}
export const hideCardParticles = {
  id: "tweak-hide-card-particles",
  name: "Ukryj wyskakujące karty przy dobieraniu",
  group: "Wygląd",
  toggle: true,
  description: "Dobieranie kart (ręczne i makrem) nie pokazuje wylatujących obrazków kart. Tylko wygląd.",
  available: () => typeof window.makeParticles === "function",
  onEnable() { fxFilters.set("cards", (fn, t) => fn === "makeParticles" && t.includes("resources/cards/")); fxSync(); },
  onDisable() { fxFilters.delete("cards"); fxSync(); },
};
export const hideSlotParticles = {
  id: "tweak-hide-slot-particles",
  name: "Ukryj wyskakujące teksty nagród ze slotów",
  group: "Wygląd",
  toggle: true,
  description: "Obrót slotów nie pokazuje latających napisów „+X chips / shards” ani „Lucky!/Jackpot!”. Nagrody bez zmian.",
  available: () => typeof window.makeParticles === "function",
  onEnable() {
    fxFilters.set("slots", (fn, t) => /^\+\S+ (red chips|blue chips|yellow chips|evolution shards|paragon shards)\.$/.test(t) || /^(Lucky|Jackpot)!/.test(t));
    fxSync();
  },
  onDisable() { fxFilters.delete("slots"); fxSync(); },
};

// Błąd gry: część celestialitów (M-26, ⇑Ι – strzały; M-A2, ⇑Δ – trucizna) trzyma licznik w actions[0].variables.bullets,
// a pętla efektów BH traktuje każdą zmienną jako statystykę (bhTemp[...].bullets.mul) → wyjątek w każdej klatce, walka staje.
// Dodatkowo gra przypisuje `variables` przez referencję do definicji BHC, więc zabłąkane `bullets` przechodzi na kolejne
// celestiality (np. F-00 w laboratorium) i przetrwa zapis. Poprawka: licznik trzymany poza `variables` i zerowany przy spawnie.
let bulletsOrig = null;
let bulletsTimer = null;
const ARROW_IDS = ["m26", "majorEnas"];
const POISON_IDS = ["ma2", "majorDeka"];
const getBHC = () => { try { return window.BHC ?? (0, eval)("typeof BHC !== 'undefined' ? BHC : undefined"); } catch { return undefined; } };
function bulletsClean() {
  const c = window.player?.bh?.celestialite;
  for (const a of Object.values(c?.actions ?? {})) if (a?.variables && "bullets" in a.variables) {
    if ([...ARROW_IDS, ...POISON_IDS].includes(c.id) && c.__ctbBullets == null) c.__ctbBullets = Number(a.variables.bullets) || undefined;
    delete a.variables.bullets;
  }
  for (const def of Object.values(getBHC() ?? {})) {
    if (!def || typeof def !== "object" || !def.actions) continue;
    for (const a of Object.values(def.actions)) if (a?.variables && typeof a.variables === "object" && "bullets" in a.variables) delete a.variables.bullets;
  }
}
export const fixM26 = {
  id: "fix-m26",
  name: "Poprawka błędu: liczniki celestialitów zawieszają walkę",
  group: "Inne",
  toggle: true,
  description:
    "Naprawia błąd gry, przez który walka z M-26 / ⇑Ι (Arrow Resupply) albo M-A2 / ⇑Δ (Increased Toxicity) wywala się " +
    "w każdej klatce („bhTemp[…] is undefined”), a zabłąkany licznik potrafi przejść na kolejne walki (np. F-00). " +
    "Licznik jest trzymany poza zmiennymi efektów i zerowany przy pojawieniu się nowego celestialita – mechanika bez zmian.",
  available: () => Boolean(getBHC()?.m26?.actions),
  onEnable() {
    const B = getBHC();
    if (bulletsOrig) return;
    bulletsOrig = { defs: {}, spawn: null };
    const cel = () => window.player.bh.celestialite;
    const log = (txt) => { const c = cel(); window.bhLog?.("<span style='color: #8b0e7a'>" + window.run(B[c.id].name, B[c.id]) + txt); };
    for (const id of ARROW_IDS) {
      const A = B[id]?.actions; if (!A?.[0]?.properties?.["multi-hit"] || !A[1]?.onTrigger) continue;
      bulletsOrig.defs[id] = { a: A[0].properties["multi-hit"], t: A[1].onTrigger };
      A[0].properties["multi-hit"] = function () { const c = cel(); c.__ctbBullets ??= 3; return [c.__ctbBullets, 200]; };
      A[1].onTrigger = function () { const c = cel(); c.__ctbBullets = (c.__ctbBullets ?? 3) + 1; log(" increases its arrow count."); };
    }
    for (const id of POISON_IDS) {
      const A = B[id]?.actions; if (!A?.[0]?.effects?.regenAdd || !A[1]?.onTrigger) continue;
      bulletsOrig.defs[id] = { a: A[0].effects.regenAdd, t: A[1].onTrigger };
      const base = () => { const c = cel(); c.__ctbBullets ??= c.luck.toNumber(); return c.__ctbBullets; };
      A[0].effects.regenAdd = function () { return window.Decimal.mul(-1, base()); };
      A[1].onTrigger = function () { const c = cel(); c.__ctbBullets = base() * 1.3; log(" increases its poison slash's toxicity."); };
    }
    if (typeof window.celestialiteSpawn === "function") {
      bulletsOrig.spawn = window.celestialiteSpawn;
      const orig = bulletsOrig.spawn;
      window.celestialiteSpawn = function (...args) {
        const c = window.player?.bh?.celestialite; if (c) delete c.__ctbBullets;
        const r = orig.apply(this, args);
        bulletsClean();
        return r;
      };
    }
    bulletsClean();
    bulletsTimer = setInterval(bulletsClean, 1000);
  },
  onDisable() {
    if (!bulletsOrig) return;
    const B = getBHC();
    for (const [id, o] of Object.entries(bulletsOrig.defs)) {
      const A = B[id].actions;
      if (A[0].properties?.["multi-hit"]) A[0].properties["multi-hit"] = o.a; else A[0].effects.regenAdd = o.a;
      A[1].onTrigger = o.t;
    }
    if (bulletsOrig.spawn) window.celestialiteSpawn = bulletsOrig.spawn;
    clearInterval(bulletsTimer); bulletsTimer = null;
    bulletsOrig = null;
  },
};

// Rytuał daje 2 Shards of Ascension, gdy walka trwała < 90 s (licznik player.cbs.ritualDuration), inaczej 1.
// Przy zamulonej karcie / pracy w tle walka trwa dłużej niż powinna — przełącznik trzyma licznik poniżej progu w trakcie walki.
let ritualClampTimer = null;
export const ritualTwoShards = {
  id: "tweak-ritual-two-shards",
  name: "Ritual: zawsze 2 Shards of Ascension",
  group: "Inne",
  toggle: true,
  description: "W trakcie walki z duchem rytuału trzyma licznik czasu walki poniżej 90 s, więc wygrana zawsze daje 2 Shards of Ascension (zamiast 1 przy dłuższej walce).",
  available: () => Boolean(window.player?.cbs && "ritualDuration" in window.player.cbs),
  onEnable() {
    ritualClampTimer ??= setInterval(() => {
      const P = window.player;
      if (P?.ir?.inBattle && P.ir.battleStage === "ascensionRitual" && Number(P.cbs.ritualDuration) > 60) P.cbs.ritualDuration = 60;
    }, 500);
  },
  onDisable() { clearInterval(ritualClampTimer); ritualClampTimer = null; },
};

// Wydajność: gra co tick przelicza wszystkie wartości pomocnicze (updateTemp ≈ połowa czasu ticka) i liczy logikę.
let tempOrig = null;
export const perfTweak = {
  id: "tweak-perf",
  name: "Wydajność: rzadsze przeliczanie i dzielenie ticków",
  group: "Inne",
  toggle: true,
  description:
    "Gra robi przy słabszej płynności ~10 ticków/s zamiast 20, a część mechanik (np. zysk singularities z resetu) zależy od liczby kroków logiki. " +
    "Opcje: przeliczanie wartości pomocniczych (updateTemp, ~połowa czasu ticka) tylko co N-ty tick — więcej ticków/s; " +
    "spóźniony tick liczony w kilku krokach po 50 ms. Czas gry się nie zmienia. W testach: updateTemp co 2. tick ≈ +10% singularities, " +
    "interfejs może reagować o tick później.",
  params: [
    { key: "tempEvery", label: "updateTemp co N-ty tick (1 = jak w grze)", type: "number", default: 2, min: 1, max: 5, step: 1 },
    { key: "split", label: "Maks. kroków logiki na spóźniony tick (1 = jak w grze; w testach nic nie dało)", type: "number", default: 1, min: 1, max: 4, step: 1 },
  ],
  available: () => typeof window.updateTemp === "function",
  onEnable(ctx) {
    perfCfg.split = Number(ctx?.p?.split ?? 1);
    if (tempOrig) return;
    tempOrig = window.updateTemp;
    let n = 0;
    window.updateTemp = function () {
      const p = macroSettings(perfTweak).params;
      perfCfg.split = Number(p.split ?? 1);
      // Wywołania z makr (w trakcie ticku toolboxa) zawsze liczą od razu.
      if (window.__ctbInTick || (++n % Math.max(1, Number(p.tempEvery ?? 2))) === 0) return tempOrig.apply(this, arguments);
    };
  },
  onDisable() {
    perfCfg.split = 1;
    if (tempOrig) { window.updateTemp = tempOrig; tempOrig = null; }
  },
};

// Pasek wydajności (FPS/TPS) przy dolnej krawędzi ekranu — rysuje go panel, ten przełącznik tylko go pokazuje.
export const perfBar = {
  id: "perf-bar",
  name: "Pasek wydajności (FPS/TPS) na dole ekranu",
  group: "Inne",
  toggle: true,
  description: "Pokazuje stały dymek z FPS, tickami gry na sekundę (cel: 20), najdłuższą przerwą między tickami i % CPU gry oraz toolboxa.",
  available: () => true,
  onEnable() { const el = document.getElementById("ctb-perf"); if (el) el.style.display = ""; },
  onDisable() { const el = document.getElementById("ctb-perf"); if (el) el.style.display = "none"; },
};

// Space Battle: arena ma `position: fixed` (stałe miejsce na ekranie), a treść zakładki przewija się w #layerHolder,
// więc przy przewijaniu przyciski chowają się pod walką. Przesuwamy arenę o przewinięcie, żeby jechała razem ze stroną.
// W trybie pełnoekranowym (boss) arena zostaje na miejscu.
const arenaScroll = { raf: 0 };
export const arenaFollowScroll = {
  id: "tweak-arena-scroll",
  name: "Space Battle: arena przewija się razem ze stroną",
  group: "Wygląd",
  toggle: true,
  description: "Okno walki statkiem przesuwa się razem z przewijaną zakładką, zamiast wisieć w miejscu i zasłaniać przyciski. Tylko wygląd.",
  available: () => Boolean(document.getElementById("layerHolder")),
  onEnable() {
    const step = () => {
      arenaScroll.raf = requestAnimationFrame(step);
      const a = document.getElementById("space-arena");
      if (!a) return;
      let fs = false;
      try { fs = Boolean(window.eval("typeof arena !== 'undefined' && arena && arena._fullscreen")); } catch { /* brak areny */ }
      const h = document.getElementById("layerHolder");
      const m = fs || !h ? "0px" : `${-h.scrollTop}px`;
      if (a.style.marginTop !== m) a.style.marginTop = m;
    };
    cancelAnimationFrame(arenaScroll.raf); step();
  },
  onDisable() {
    cancelAnimationFrame(arenaScroll.raf); arenaScroll.raf = 0;
    const a = document.getElementById("space-arena"); if (a) a.style.marginTop = "";
  },
};

// Tło zakładek AD1 to obraz 3840×2160 (resources/ad1bg.png, ~33 MB po zdekodowaniu). Firefox zwalnia zdekodowane obrazy,
// których chwilę nie rysował, więc po powrocie do zakładki dekoduje go od nowa — a w tym czasie pod spodem jest pusta
// (biała) strona: jasny błysk. Gra co tick ustawia zmienną --background na <body>; dokładamy pod obraz drugą warstwę
// — ciemny gradient — który rysuje się natychmiast, więc zamiast błysku widać przez moment ciemne tło.
let bgOrig = null;
// Duże obrazki tła zmniejszamy raz do szerokości BG_MAX_W i podstawiamy jako blob, rozciągnięty do oryginalnego rozmiaru
// (wygląd ten sam — oryginał i tak jest rozmyty — a dekodowanie i pamięć kilka razy mniejsze). Do czasu przeliczenia: oryginał.
const BG_MAX_W = 1920, bgCache = new Map();
function smallBg(src) {
  const c = bgCache.get(src);
  if (c) return c.css ?? null;
  const entry = { css: null };
  bgCache.set(src, entry);
  const img = new Image();
  img.onload = () => {
    const W = img.naturalWidth, H = img.naturalHeight;
    if (W <= BG_MAX_W) return;
    const w = BG_MAX_W, h = Math.round(H * BG_MAX_W / W);
    const cv = document.createElement("canvas");
    cv.width = w; cv.height = h;
    const g = cv.getContext("2d");
    g.imageSmoothingQuality = "high";
    g.drawImage(img, 0, 0, w, h);
    cv.toBlob(b => { if (b) entry.css = `url(${URL.createObjectURL(b)}) 0 0 / ${W}px ${H}px`; }, "image/png");
  };
  img.src = src;
  return null;
}
const BG_FALLBACK = ", linear-gradient(#0b0710, #0b0710)";
export const bgNoFlash = {
  id: "tweak-bg-no-flash",
  name: "Tła-obrazki: bez jasnego błysku i lżejsze",
  group: "Wygląd",
  toggle: true,
  description:
    "Gdy zakładka ma tło z obrazka (np. AD1 w SMA), pod obrazek podkłada ciemny kolor. Przy wejściu na zakładkę przeglądarka " +
    "musi czasem zdekodować obrazek od nowa — zamiast białego błysku widać wtedy przez chwilę ciemne tło. Do tego obrazki szersze " +
    "niż 1920 px (tło AD1 ma 3840×2160) zmniejsza raz do 1920 px i rozciąga z powrotem — wygląda tak samo, a zajmuje ~4× mniej pamięci. Tylko wygląd.",
  available: () => Boolean(document.body),
  onEnable() {
    const st = document.body.style;
    if (bgOrig) return;
    bgOrig = st.setProperty;
    st.setProperty = function (name, value, prio) {
      if (name === "--background" && typeof value === "string" && value.includes("url(") && !value.includes(BG_FALLBACK)) {
        value = value.replace(/url\((['"]?)([^)'"]+)\1\)/g, (m, q, src) => smallBg(src) ?? m) + BG_FALLBACK;
      }
      return bgOrig.call(this, name, value, prio);
    };
  },
  onDisable() {
    if (!bgOrig) return;
    document.body.style.setProperty = bgOrig;
    bgOrig = null;
  },
};

// Dymki „+X Dark Radiation”, „+X Red Radiation…”, „N/25 Clicked!” itp. przy zbieraniu radiacji w AD1.
// Ostrzeżenia zostają: obrażenia od deadly radiation, „/10 to radiation resources”, „Reset Failed!”.
export const hideRadiationText = {
  id: "tweak-hide-radiation-text",
  name: "Ukryj dymki o zebranej radiacji (AD1)",
  group: "Wygląd",
  toggle: true,
  description: "Zbieranie radiacji w AD1 (ręczne i makrem) nie pokazuje dymków „+X … Radiation” ani liczników „N/25 Clicked!”. " +
    "Ostrzeżenia (obrażenia w labiryncie, „/10 to radiation resources”, „Reset Failed!”) zostają. Tylko wygląd.",
  available: () => typeof window.makeShinies === "function",
  onEnable() {
    fxFilters.set("radiation", (fn, t) => fn === "makeShinies" && (/^<small>\+\S+ [A-Za-z]+ Radiation/.test(t) || /Clicked!<\/small>$/.test(t)));
    fxSync();
  },
  onDisable() { fxFilters.delete("radiation"); fxSync(); },
};

// Błąd gry: po Ascend legendarnego Eclipse (501) jego poziom wraca do 0, a trzy miejsca sprawdzają tylko poziom
// (`getLevelableAmount("pet", 501) >= 1`), choć reszta gry uznaje „poziom > 0 albo ascensja > 0”. Wyrównujemy:
// przycisk wejścia w Eclipse (sma 12), umiejętność Eclipse Drain (BHA.eclipse_drain), utwór w jukeboksie (jukebox 13).
const ECL_UNLOCK = () => window.getLevelableAmount("pet", 501).gte(1) || window.getLevelableTier("pet", 501).gt(0);
let eclFixOrig = null;
export const fixEclipseAscend = {
  id: "fix-eclipse-ascend",
  name: "Poprawki gry: Eclipse (po Ascend; zakładka w Singularity Pets)",
  group: "Inne",
  toggle: true,
  description:
    "Po Ascend legendarnego peta Eclipse jego poziom spada do 0, a gra chowa wtedy przycisk wejścia w Eclipse, umiejętność " +
    "Eclipse Drain i utwór w jukeboksie — choć resztę funkcji Eclipse uznaje (sprawdza też ascensję). Ta poprawka " +
    "odblokowuje te trzy miejsca, gdy Eclipse ma ascensję ≥ 1. Do tego zakładka „Eclipse” w Singularity Pets sprawdza zły " +
    "Shard Research (XIX „Boost orb gain” zamiast „Unlocks eclipse points”) — poprawka pokazuje ją po tym właściwym.",
  available: () => Boolean(window.layers?.sma?.clickables?.[12] || window.layers?.sp),
  onEnable() {
    if (eclFixOrig) return;
    const targets = [
      [window.layers.sma.clickables[12]], [window.funcs?.sma?.clickables?.[12]],
      [window.layers.jukebox?.clickables?.[13]], [window.funcs?.jukebox?.clickables?.[13]],
      [window.BHA.eclipse_drain],
    ].map(([o]) => o).filter(o => o && typeof o.unlocked === "function");
    eclFixOrig = targets.map(o => [o, o.unlocked]);
    for (const [o, orig] of eclFixOrig) o.unlocked = function () { return ECL_UNLOCK() || orig.call(this); };
    // Drugi błąd: zakładka „Eclipse” w Singularity Pets sprawdza Shard Research ev8 31 („Boost orb gain”),
    // a eclipse points odblokowuje ev8 29 („Unlocks eclipse points”) — punkty rosną, ale zakładki nie widać.
    for (const o of [window.layers.sp?.microtabs?.stuff?.Eclipse, window.funcs?.sp?.microtabs?.stuff?.Eclipse]) {
      if (!o || typeof o.unlocked !== "function") continue;
      const orig = o.unlocked;
      eclFixOrig.push([o, orig]);
      o.unlocked = function () { return window.hasUpgrade("ev8", 29) || orig.call(this); };
    }
  },
  onDisable() {
    if (!eclFixOrig) return;
    for (const [o, orig] of eclFixOrig) o.unlocked = orig;
    eclFixOrig = null;
  },
};

// Błąd gry: „Pour” na studniach światła (wel 2001–2004) odejmuje light bez ponownego sprawdzenia, czy go starcza —
// szybkie kliknięcia kilku studni w jednej klatce schodzą poniżej zera, a log(ujemnego light) daje NaN i grę blokuje.
let pourOrig = null;
export const fixWellPour = {
  id: "fix-well-pour",
  name: "Poprawka gry: Pour na studniach bez ujemnego light (NaN)",
  group: "Inne",
  toggle: true,
  description:
    "Przycisk „Pour” przy studniach światła sprawdza koszt na podstawie stanu sprzed kliknięcia, więc kilka szybkich kliknięć " +
    "potrafi zejść z light poniżej zera — gra liczy z tego logarytm i staje z komunikatem o NaN. Poprawka sprawdza koszt " +
    "w chwili kliknięcia (tak jak gra powinna) i pilnuje, żeby light nigdy nie było ujemne.",
  available: () => Boolean(window.layers?.wel?.clickables?.[2001]),
  onEnable() {
    if (pourOrig) return;
    pourOrig = [];
    for (const id of [2001, 2002, 2003, 2004]) for (const src of [window.layers.wel.clickables, window.funcs?.wel?.clickables]) {
      const c = src?.[id]; if (!c || typeof c.onClick !== "function") continue;
      const orig = c.onClick; pourOrig.push([c, orig]);
      c.onClick = function () {
        const f = window.player.wel.fountains[id - 2000];
        if (!window.player.wel.light.gte(f.lightReq)) return; // nie stać — nic nie rób
        return orig.call(this);
      };
    }
    // na wszelki wypadek: gdyby light jednak spadło poniżej zera (np. inna ścieżka), wracamy do 0 przed liczeniem logarytmów
    pourOrig.guard = setInterval(() => { const P = window.player?.wel; if (P?.light?.lt?.(0)) P.light = new window.Decimal(0); }, 50);
  },
  onDisable() {
    if (!pourOrig) return;
    for (const [c, orig] of pourOrig) c.onClick = orig;
    clearInterval(pourOrig.guard);
    pourOrig = null;
  },
};
