// HexMaps: le VIE (prova v0.44): quanto e' facile passare da una casella alla vicina, uno per verso. Solo cause GEOGRAFICHE e solo dati del motore;
// strade, briganti e luoghi di storia si aggiungono a mano. Nomi provvisori: stanno solo in WAY.
// Si guarda la fascia di terra tra i due centri (la losanga che ha per punte i centri e gli estremi del lato comune) e si fa la MEDIA delle caselle
// del livello sotto: cosi' da lontano vale la media degli ostacoli e da vicino l'ostacolo che si vede. Soglie = ipotesi da tarare
(function () {
  "use strict";
  const HM = window.HM, { H } = HM;
  const WAY = { slow: ["Ostacolata", "#c8322b"], fast: ["Veloce", "#2f8f4e"] };
  const HALF = 0.5, STEEP = 40; // Ostacolata se almeno meta' della fascia e' ostacolo; una pendenza media del 20% vale mezzo ostacolo, dal 40% intero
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
  // la vicina dove scende l'acqua di h
  const downTo = (h, o, all) => { const d = h.down; return !!d && (d.i !== undefined ? all[d.i] === o : d.q === o.q && d.r === o.r); };
  // il passaggio da h a o attraverso il lato k: {out, back, why}. out = da h a o, back = al contrario; null = normale; undefined = niente da dire (mare)
  function way(L, h, o, k, all) {
    const kids = BAND[k].strip.map(([q, r, w]) => [cell(L - 1, 5 * h.q + q, 5 * h.r + r), w]), fine = L > 1 && kids.every(c => c[0]), sum = { bosco: 0, pendio: 0, acqua: 0 };
    let tot = 0, sea = 0, nav = false;
    for (const [c, w] of fine ? kids : [[h, 1], [o, 1]]) {
      const f = i => c.cnt[i] / (c.n || 1), wood = f(5), water = f(7), rock = f(8), dry = 1 - f(9); tot += w; sea += w * f(9); nav = nav || !!c.nav;
      sum.bosco += w * wood; sum.acqua += w * water; sum.pendio += w * (rock + Math.max(0, dry - wood - water - rock) * Math.min(1, c.slope / STEEP));
    }
    if (sea / tot > .5) return undefined;
    // lungo un fiume navigabile: Veloce a scendere, Ostacolata a risalire
    if (h.nav && o.nav) { if (downTo(h, o, all)) return { out: "fast", back: "slow", why: "fiume" }; if (downTo(o, h, all)) return { out: "slow", back: "fast", why: "fiume" }; }
    if (fine && nav && cut(L, h, BAND[k])) return { out: "slow", back: "slow", why: "fiume da passare" };
    const land = tot - sea, share = (sum.bosco + sum.pendio + sum.acqua) / land; if (share < HALF) return null;
    const why = Object.keys(sum).sort((a, b) => sum[b] - sum[a])[0]; return { out: "slow", back: "slow", why: `${why} ${Math.round(sum[why] / land * 100)}%` };
  }
  // caselle tagliate dal bordo della zona: la media sarebbe falsata
  const whole = (h, full) => h && h.n >= full;
  const fullOf = hexes => { const ns = hexes.map(h => h.n || 0).sort((a, b) => a - b); return .6 * (ns[Math.floor(ns.length * .75)] || 0); };

  // i segni: una barra sul lato, divisa in due per il lungo. La meta' dentro una casella vale per chi esce da quella casella
  function paintWays(M, L, lvd) {
    const all = lvd.all || lvd.hexes, full = fullOf(lvd.hexes), d = M.cell(L), t = .055 * d, cm = { slow: [], fast: [] }, white = [];
    const bar = (p, c, a, b, w) => {
      const l = Math.hypot(c[0] - (a[0] + b[0]) / 2, c[1] - (a[1] + b[1]) / 2) || 1, nx = (c[0] - (a[0] + b[0]) / 2) / l * w, ny = (c[1] - (a[1] + b[1]) / 2) / l * w;
      p.push(["M", ...a], ["L", ...b], ["L", b[0] + nx, b[1] + ny], ["L", a[0] + nx, a[1] + ny], ["Z"]);
    };
    for (const h of lvd.hexes) {
      if (!M.on(L, h) || !whole(h, full)) continue;
      for (let k = 0; k < 3; k++) { // tre lati su sei: gli altri li fa la vicina
        const [dq, dr] = H.EDGE_NB[k], o = all[lvd.idx.get(H.key(h.q + dq, h.r + dr))], w = whole(o, full) && way(L, h, o, k, all); if (!w) continue;
        const v = M.corners(L, h.q, h.r), p = v[k], q = v[(k + 1) % 6], at = f => [p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f];
        const ch = M.center(L, h.q, h.r), co = M.center(L, o.q, o.r);
        for (const c of [ch, co]) bar(white, c, at(.17), at(.83), t * 1.35);
        bar(cm[w.out], ch, at(.2), at(.8), t); bar(cm[w.back], co, at(.2), at(.8), t);
      }
    }
    if (white.length) M.path(white, { fill: "#fff" });
    for (const k in cm) if (cm[k].length) M.path(cm[k], { fill: WAY[k][1] });
  }
  // per la scheda di una casella: dove si esce veloci o ostacolati, e perche'
  function waysOf(L, h) {
    const R = HM.partAt(L, h.q, h.r), lvd = R && R.lv[L]; if (!lvd) return [];
    return H.EDGE_NB.flatMap(([dq, dr], k) => {
      const o = cell(L, h.q + dq, h.r + dr), w = o && way(L, h, o, k, lvd.hexes); return w ? [`${WAY[w.out][0]} verso ${SIDES[k]} (${w.why})`] : [];
    });
  }
  Object.assign(HM, { WAY, paintWays, waysOf });
})();
