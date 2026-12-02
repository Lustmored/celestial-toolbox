import { setEnabled } from "../core/scheduler.js";

// Tav's Domain → Alternate Infinities: jednorazowe rozdzielenie zasobów.
// Gra przelicza wybraną alt-infinity w sposób ciągły (player.tad.altSelection): co sekundę zużywa „koszt” ze źródeł
// i dodaje „gain”. Zysk jest proporcjonalny do zużycia, więc „po równo” = po równo zużytego źródła / zdobytego celu.
//  1) T1 (Broken / Shattered / Fragmented) z Infinitum: każda po pct/3 % Infinitum ze stanu początkowego.
//  2) T2 (Corrupted ← S+F, Disfigured ← F+B, Distorted ← B+S): zawsze ta T2, która zyskała najmniej, dopóki jej oba źródła
//     mają > leftPct % stanu z początku etapu.
//  3) T3 (Infected / Infested ← wszystkie T2): na zmianę wg mniejszego zysku, dopóki każda T2 ma > leftPct %.
// Na koniec wybór „none”, podsumowanie w konsoli i makro samo się wyłącza.
const T1 = ["broken", "shattered", "fragmented"];
const T2 = { corrupted: ["shattered", "fragmented"], disfigured: ["fragmented", "broken"], distorted: ["broken", "shattered"] };
const T3 = ["infected", "infested"];
const NAMES = { broken: "Broken", shattered: "Shattered", fragmented: "Fragmented", corrupted: "Corrupted", disfigured: "Disfigured",
  distorted: "Distorted", infected: "Infected", infested: "Infested" };

const D = x => new window.Decimal(x);
let watch = { key: "", val: null, t: 0 };

export const tavAltSplit = {
  id: "tav-alt-split",
  name: "Tav's Domain: rozdziel Infinitum → T1 → T2 → T3 (jednorazowo)",
  group: "Infinity (U2)",
  every: 0.2,
  description:
    "Po włączeniu: (1) wydaje pct% Infinitum po równo na Broken, Shattered i Fragmented; (2) przerabia całe T1 po równo na " +
    "Corrupted, Disfigured i Distorted; (3) całe T2 po równo na Infected i Infested. „Całe” = do zostania leftPct% stanu z początku etapu " +
    "(gra zużywa zasoby wykładniczo, ~10%/s, więc do zera nigdy nie dochodzi). Na koniec ustawia wybór na „none” i samo się wyłącza. " +
    "Wyłączenie w trakcie przerywa i też ustawia „none”. U2 musi działać (nie może być zapauzowane).",
  params: [
    { key: "pct", label: "Ile % Infinitum wydać na T1 (łącznie)", type: "number", default: 90, min: 1, max: 99, step: 1 },
    { key: "leftPct", label: "Etapy 2–3: kończ, gdy źródło spadnie do % stanu początkowego", type: "number", default: 1, min: 0.1, max: 50, step: 0.1 },
    { key: "stallSec", label: "Przerwij, gdy przez tyle sekund nic się nie zmienia", type: "number", default: 20, min: 5, step: 5 },
  ],
  available: () => Boolean(window.player?.tad?.altInfinities),
  onEnable(ctx) { ctx.state.job = null; watch = { key: "", val: null, t: 0 }; ctx.persist(); },
  onDisable(ctx) {
    if (ctx.state.job && window.player?.tad) window.player.tad.altSelection = "none";
    ctx.state.job = null; ctx.persist();
  },
  run(ctx) {
    const P = window.player, tad = P.tad, A = tad.altInfinities, F = window.format;
    const amt = k => D(A[k].amount);
    let job = ctx.state.job;
    const finish = msg => {
      tad.altSelection = "none";
      const sum = [...T1, ...Object.keys(T2), ...T3].map(k => `${NAMES[k]} ${F(amt(k))}`).join(", ");
      ctx.log(`${msg}. Stan: Infinitum ${F(tad.infinitum)}; ${sum}`);
      ctx.status(msg); ctx.did();
      ctx.state.job = null; ctx.persist();
      setEnabled(tavAltSplit, false);
    };
    // Brak postępu (np. zapauzowane U2 albo brak Infinities) → przerwij zamiast wisieć.
    const stalled = (key, val) => {
      const now = Date.now(), v = String(val);
      if (watch.key !== key || watch.val !== v) { watch = { key, val: v, t: now }; return false; }
      return now - watch.t > ctx.p.stallSec * 1000;
    };

    if (!job) {
      const i0 = D(tad.infinitum);
      if (i0.lte(0)) return finish("Brak Infinitum — nic do zrobienia");
      job = ctx.state.job = { phase: 1, k: 0, i0: String(i0), base: null };
      ctx.log(`Start: Infinitum ${F(i0)}, na T1 idzie ${ctx.p.pct}%`); ctx.persist();
    }

    if (job.phase === 1) {
      const i0 = D(job.i0), share = ctx.p.pct / 100 / 3;
      while (job.k < 3 && D(tad.infinitum).lte(i0.mul(1 - share * (job.k + 1)))) job.k++;
      if (job.k >= 3) {
        job.phase = 2; job.base = Object.fromEntries([...T1, ...Object.keys(T2)].map(k => [k, String(amt(k))]));
        ctx.log("Etap 1 gotowy → T2"); ctx.persist();
      } else {
        const sel = T1[job.k];
        tad.altSelection = sel;
        if (stalled("1" + sel, tad.infinitum)) return finish(`Przerwano: ${NAMES[sel]} nie rośnie (U2 zapauzowane? za mało Infinities?)`);
        const left = D(tad.infinitum).sub(i0.mul(1 - share * (job.k + 1)));
        return ctx.status(`1/3: ${NAMES[sel]} (${job.k + 1}/3), zostało do wydania ${F(left.max(0))} Infinitum`);
      }
    }

    if (job.phase === 2) {
      const b = job.base, ok = k => amt(k).gt(D(b[k]).mul(ctx.p.leftPct / 100)) && amt(k).gte(1);
      const cands = Object.entries(T2).filter(([, src]) => src.every(ok)).map(([k]) => k);
      if (!cands.length) {
        job.phase = 3; job.base = Object.fromEntries([...Object.keys(T2), ...T3].map(k => [k, String(amt(k))]));
        ctx.log("Etap 2 gotowy → T3"); ctx.persist();
      } else {
        const gained = k => amt(k).sub(D(b[k]));
        const sel = cands.reduce((x, y) => (gained(y).lt(gained(x)) ? y : x));
        tad.altSelection = sel;
        if (stalled("2" + sel, A[T2[sel][0]].amount)) return finish(`Przerwano: ${NAMES[sel]} nie rośnie`);
        return ctx.status(`2/3: T1 → ${NAMES[sel]} (` + Object.keys(T2).map(k => `${NAMES[k]} +${F(gained(k).max(0))}`).join(", ") + ")");
      }
    }

    if (job.phase === 3) {
      const b = job.base;
      const srcOk = Object.keys(T2).every(k => amt(k).gt(D(b[k]).mul(ctx.p.leftPct / 100)) && amt(k).gte(1e9));
      if (!srcOk) return finish("Gotowe: Infinitum → T1 → T2 → T3");
      const gained = k => amt(k).sub(D(b[k]));
      const sel = gained(T3[1]).lt(gained(T3[0])) ? T3[1] : T3[0];
      tad.altSelection = sel;
      if (stalled("3" + sel, A.corrupted.amount)) return finish(`Przerwano: ${NAMES[sel]} nie rośnie`);
      return ctx.status(`3/3: T2 → ${NAMES[sel]} (` + T3.map(k => `${NAMES[k]} +${F(gained(k).max(0))}`).join(", ") + ")");
    }
  },
};
