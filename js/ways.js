// HexMaps: le VIE (in prova): dove il passaggio tra due caselle SMENTISCE le caselle. Solo cause geografiche e solo dati del motore; strade, briganti e
// luoghi di storia si aggiungono a mano. Si guarda la fascia di terra tra i due centri (la losanga che ha per punte i centri e gli estremi del lato
// comune) e si fa la MEDIA delle caselle del livello sotto. Sbarrata = due caselle aperte con in mezzo un ostacolo; Varco = due caselle difficili con
// in mezzo un passaggio. Se il passaggio e' come le caselle, il disegno lo dice gia' e non c'e' segno. Soglie = ipotesi da tarare
(function () {
  "use strict";
  const HM = window.HM, { H } = HM;
  const WAY = { shut: ["Sbarrata", "#c8322b"], gap: ["Varco", "#2f8f4e"] };
  const HALF = 0.5, STEEP = 40; // difficile = almeno meta' e' ostacolo; una pendenza media del 20% vale mezzo ostacolo, dal 40% intero
  const APART = 0.15; // di quanto il passaggio deve staccarsi dalle due caselle: vicino alla soglia non e' una smentita
  const LOWEST = 4; // sotto non c'e' un livello da leggere: L1 e L2 stanno a parte (detail.js)
  const SIDES = ["nord-est", "nord-ovest", "ovest", "sud-ovest", "sud-est", "est"]; // il lato k di EDGE_NB

  // per ogni lato, in coordinate dei figli: quali caselle stanno nella fascia (e quanto contano: meta' quelle sul bordo) e quali nelle due caselle
  const BAND = H.EDGE_NB.map(([dq, dr]) => {
    const xy = (q, r) => [q + r / 2, r * Math.sqrt(3) / 2], [ux, uy] = xy(dq, dr), strip = [], both = new Map();
    for (let q = -6; q <= 6; q++) for (let r = -6; r <= 6; r++) {
      const [x, y] = xy(q, r), t = Math.abs((x * ux + y * uy) / 5 - .5) * 2, v = Math.abs(y * ux - x * uy) / (2.5 / Math.sqrt(3)), e = 1 - t - v;
      if (e > -1e-6) strip.push([q, r, e < 1e-6 ? .5 : 1]);
    }
    for (const [q, r] of H.children(0, 0)) { both.set(H.key(q, r), [q, r]); both.set(H.key(q + 5 * dq, r + 5 * dr), [q + 5 * dq, r + 5 * dr]); }
    return { strip, both, end: H.key(5 * dq, 5 * dr) };
  });

  // la casella (q, r) del livello L, dalla zona o dal suo pezzo
  function cell(L, q, r) {
    const R = HM.partAt(L, q, r), lvd = R && R.lv[L], i = lvd ? lvd.idx.get(H.key(q, r)) : undefined; return i === undefined ? null : lvd.hexes[i];
  }
  // un fiume navigabile separa i due centri? Si prova ad andare dall'uno all'altro sulle caselle piccole senza passarlo
  function cut(L, h, { both, end }) {
    const seen = new Set([H.key(0, 0)]), todo = [[0, 0]];
    for (const [q, r] of todo) for (const [a, b] of H.NB) {
      const k = H.key(q + a, r + b); if (k == end) return false;
      if (seen.has(k) || !both.has(k)) continue;
      seen.add(k); const c = cell(L - 1, 5 * h.q + q + a, 5 * h.r + r + b); if (!c || !c.nav) todo.push([q + a, r + b]);
    }
    return true;
  }
  // quanta parte di un gruppo di caselle [casella, peso] e' ostacolo, per causa; sea = quanta e' mare
  function weigh(group) {
    const sum = { bosco: 0, pendio: 0, acqua: 0 }; let tot = 0, sea = 0;
    for (const [c, w] of group) {
      const f = i => c.cnt[i] / (c.n || 1), wood = f(5), water = f(7), rock = f(8), dry = 1 - f(9); tot += w; sea += w * f(9);
      sum.bosco += w * wood; sum.acqua += w * water; sum.pendio += w * (rock + Math.max(0, dry - wood - water - rock) * Math.min(1, c.slope / STEEP));
    }
    const land = Math.max(1e-9, tot - sea), why = Object.keys(sum).sort((a, b) => sum[b] - sum[a])[0];
    return { sea: sea / tot, share: (sum.bosco + sum.pendio + sum.acqua) / land, why, part: Math.round(sum[why] / land * 100) };
  }
  // il passaggio tra h e o attraverso il lato k: [segno, perche'] o null
  function way(L, h, o, k) {
    const kids = BAND[k].strip.map(([q, r, w]) => [cell(L - 1, 5 * h.q + q, 5 * h.r + r), w]); if (kids.some(c => !c[0])) return null;
    const a = weigh([[h, 1]]), b = weigh([[o, 1]]), m = weigh(kids), lo = Math.min(a.share, b.share), hi = Math.max(a.share, b.share);
    if (Math.max(m.sea, a.sea, b.sea) > .5) return null;
    if (hi < HALF && kids.some(c => c[0].nav) && cut(L, h, BAND[k])) return ["shut", "fiume da passare"];
    if (hi < HALF && m.share >= Math.max(HALF, hi + APART)) return ["shut", `${m.why} ${m.part}%`];
    return lo >= HALF && m.share < Math.min(HALF, lo - APART) ? ["gap", `ostacoli solo ${Math.round(m.share * 100)}%`] : null;
  }
  // caselle tagliate dal bordo della zona: la media sarebbe falsata. Quante celle ha almeno una casella intera, livello per livello
  const FULLS = new WeakMap(), whole = (h, full) => h && h.n >= full;
  function fullOf(hexes) {
    if (!FULLS.has(hexes)) { const ns = hexes.map(h => h.n || 0).sort((a, b) => a - b); FULLS.set(hexes, .6 * (ns[Math.floor(ns.length * .75)] || 0)); }
    return FULLS.get(hexes);
  }

  // il segno: una barra sul lato, bordata di bianco
  function paintWays(M, L, lvd) {
    if (L < LOWEST) return;
    const all = lvd.all || lvd.hexes, full = fullOf(lvd.hexes), d = M.cell(L), cm = { shut: [], gap: [] };
    for (const h of lvd.hexes) {
      if (!M.on(L, h) || !whole(h, full)) continue;
      for (let k = 0; k < 3; k++) { // tre lati su sei: gli altri li fa la vicina
        const [dq, dr] = H.EDGE_NB[k], o = all[lvd.idx.get(H.key(h.q + dq, h.r + dr))], w = whole(o, full) && way(L, h, o, k); if (!w) continue;
        const v = M.corners(L, h.q, h.r), p = v[k], q = v[(k + 1) % 6], at = f => [p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f];
        cm[w[0]].push(["M", ...at(.2)], ["L", ...at(.8)]);
      }
    }
    for (const k in cm) if (cm[k].length) { M.path(cm[k], { stroke: "#fff", w: .17 * d, cap: "round" }); M.path(cm[k], { stroke: WAY[k][1], w: .11 * d, cap: "round" }); }
  }
  // per la scheda di una casella: quali lati hanno un segno, e perche'
  function waysOf(L, h) {
    if (L < LOWEST) return [];
    const R = HM.partAt(L, h.q, h.r), lvd = R && R.lv[L], full = lvd ? fullOf(lvd.hexes) : 0; if (!lvd || !whole(h, full)) return [];
    return H.EDGE_NB.flatMap(([dq, dr], k) => {
      const o = cell(L, h.q + dq, h.r + dr), w = whole(o, full) && way(L, h, o, k); return w ? [`${WAY[w[0]][0]} verso ${SIDES[k]} (${w[1]})`] : [];
    });
  }
  Object.assign(HM, { WAY, fullOf, paintWays, waysOf });
})();
