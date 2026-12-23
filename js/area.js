// L'area da ricostruire: rilievo, clima, conche sotto il livello del mare, fiumi che entrano da fuori. E' l'input del motore (loadArea).
(function (G) {
  "use strict";
  const D = G.HexData, { tile, demGrid, lon2px, lat2py, px2lon, py2lat } = D;
  const LATMAX = 85; // le tessere finiscono a 85,05 gradi
  const cellSize = (lat, z) => 156543.034 * Math.cos(lat * Math.PI / 180) / 2 ** z; // lato di una cella in metri
  // le celle di una griglia g entro R celle da (r0, c0): si ferma e dice true appena test(cella, riga, colonna) e' vero
  function someNear(g, r0, c0, R, test) {
    for (let r = Math.max(0, r0 - R); r <= Math.min(g.h - 1, r0 + R); r++)
      for (let c = Math.max(0, c0 - R); c <= Math.min(g.w - 1, c0 + R); c++) if (test(r * g.w + c, r, c)) return true;
    return false;
  }

  // ---------------------------------------------------------------- CONCHE SOTTO IL LIVELLO DEL MARE (v0.27): mar Morto, Death Valley, Turpan, Qattara
  // Nel rilievo largo una regione sotto 0,3 m che non tocca il bordo e' terra se misura tra 500 e 25.000 km² e non scende oltre 600 m: la terra
  // emersa piu' bassa del mondo e' a -430 m circa, quindi piu' giu' e' fondale (Marmara -1.300 m). Sotto i 500 km² (o 30 celle) sono pezzi di fiordi
  // e porti staccati dalla cella grossa; sopra i 25.000 sono mari chiusi (Caspio). Un mare chiuso dentro il riquadro (Marmara) resta mare.
  // Entro 15 km dal mare aperto puo' essere un golfo con lo stretto piu' sottile della cella (Limfjord, Eubea): si lascia com'e'.
  // Con celle oltre 5 km il rilievo largo non distingue: non si guarda.
  // Maschera low: 1 = conca, 2 = il suo fondo, 3 = mare certo
  const LOW = 0.3, lowOf = g => g.low = g.low || new Uint8Array(g.w * g.h);
  function floorSea(g) { for (let i = 0; i < g.dem.length; i++) if (!(g.low && g.low[i] && g.low[i] < 3) && g.dem[i] < -5) g.dem[i] = -5; }
  // le regioni sotto LOW, una per volta: each(celle, quota minima, tocca il bordo)
  function lowParts(g, each) {
    const { w, h, dem } = g, seen = new Uint8Array(w * h);
    for (let s = 0; s < dem.length; s++) {
      if (seen[s] || dem[s] > LOW) continue;
      const comp = [s]; seen[s] = 1; let min = 0, edge = false;
      for (let k = 0; k < comp.length; k++) {
        const i = comp[k], r = (i / w) | 0, c = i % w; if (dem[i] < min) min = dem[i];
        if (!r || !c || r == h - 1 || c == w - 1) edge = true;
        someNear(g, r, c, 1, j => { if (!seen[j] && dem[j] <= LOW) { seen[j] = 1; comp.push(j); } });
      }
      each(comp, min, edge);
    }
  }
  // il fondo della conca (il 2% piu' basso) e' il punto dove l'acqua si ferma: da li' non esce
  function markLow(g, comp) {
    const low = lowOf(g), bottom = Float32Array.from(comp, i => g.dem[i]).sort()[Math.floor(comp.length * 0.02)];
    for (const i of comp) low[i] = g.dem[i] <= bottom ? 2 : 1;
  }
  // conche e mari chiusi del rilievo largo C
  function basins(C, cm) {
    if (cm > 5000) return;
    const parts = [], open = new Uint8Array(C.w * C.h), R = Math.ceil(15000 / cm);
    lowParts(C, (comp, min, edge) => {
      const km2 = comp.length * cm * cm / 1e6, dry = km2 <= 25000 && min > -600;
      if (edge || km2 > 25000 || min < -600) for (const i of comp) open[i] = 1;
      if (!edge && comp.length >= 30 && km2 >= 500) parts.push([comp, dry]);
    });
    for (const [comp, dry] of parts) {
      if (!dry) { const low = lowOf(C); for (const i of comp) low[i] = 3; continue; }
      if (comp.some(i => someNear(C, (i / C.w) | 0, i % C.w, R, j => open[j]))) continue;
      markLow(C, comp); (C.closed = C.closed || []).push(comp);
    }
  }
  // riporta le conche dal rilievo largo C a quello della zona g: vale cio' che dice piu' di meta' delle celle. toC: cella di g -> [riga, colonna] in C
  function basinsHere(g, C, toC, log) {
    if (!C.low) return;
    let dry = false;
    lowParts(g, comp => {
      let land = 0, sea = 0;
      for (const i of comp) {
        const [r, c] = toC(i), v = r >= 0 && c >= 0 && r < C.h && c < C.w ? C.low[r * C.w + c] : 0;
        if (v == 3) sea++; else if (v) land++;
      }
      if (land * 2 > comp.length) { markLow(g, comp); dry = true; } else if (sea * 2 > comp.length) { const low = lowOf(g); for (const i of comp) low[i] = 3; }
    });
    if (dry) log("Conca sotto il livello del mare, chiusa: è terra, non mare.");
  }

  // ---------------------------------------------------------------- fiumi da lontano
  // somma verso valle: ogni cella passa la sua acqua a quella dove scende
  function downhill(own, hc) {
    const acc = own.slice();
    for (let k = 0; k < acc.length; k++) { const i = hc.order[k]; if (hc.recv[i] >= 0) acc[hc.recv[i]] += acc[i]; }
    return acc;
  }
  // FIUMI DEL MONDO (v0.29): la stessa regola su tutto il pianeta (64 tessere, celle da ~20 km all'equatore), una volta per sessione. Serve a chi
  // nasce lontano: Nilo, Danubio, Po a valle. L'acqua si ferma nel mare e nelle conche sotto lo zero. acc = km² equivalenti
  const WZ = 3; let world = null;
  async function computeWorld(hydro) {
    const n = 2 ** WZ, S = 256 * n, dem = new Float32Array(S * S), sink = new Uint8Array(S * S);
    await Promise.all([...Array(n * n).keys()].map(async i => {
      const x = i % n, y = (i / n) | 0, t = await tile(WZ, x, y);
      for (let r = 0; r < 256; r++) dem.set(t.subarray(r * 256, r * 256 + 256), (y * 256 + r) * S + x * 256);
    }));
    for (let i = 0; i < dem.length; i++) if (dem[i] <= 0) { sink[i] = 2; dem[i] = Math.max(dem[i], -5); }
    const own = await G.HexClimate.worldFlow(dem, S, WZ), hc = await hydro(dem, S, S, sink);
    for (let i = 0; i < own.length; i++) own[i] *= (40075 * Math.cos(py2lat(((i / S) | 0) + 0.5, WZ) * Math.PI / 180) / S) ** 2;
    return { z: WZ, px0: 0, py0: 0, w: S, h: S, acc: downhill(own, hc), recv: hc.recv, world: true };
  }
  const worldRivers = hydro => world = world || computeWorld(hydro).catch(e => { world = null; throw e; });

  // fiumi che entrano: dove una cella del rilievo grosso B con almeno min km² scende dentro il riquadro g. Il punto d'ingresso e' la cella di bordo
  // piu' bassa entro reach metri; per i fiumi del mondo contano anche 1,5 m in piu' per ogni km di distanza. Restituisce [[cella, km²]]
  function inflows(B, g, cm, min, reach) {
    if (!B) return [];
    const f = 2 ** (g.z - B.z), turn = B.w * f, res = new Map(), R = Math.round(reach / cm), H = g.h - 1, W = g.w - 1;
    // centro di una cella di B nelle celle di g: [riga, colonna]
    const at = i => {
      let x = (B.px0 + i % B.w + .5) * f - g.px0; if (B.world) x -= Math.round((x - g.w / 2) / turn) * turn;
      return [(B.py0 + ((i / B.w) | 0) + .5) * f - g.py0, x];
    };
    const inside = ([r, c]) => r >= 0 && c >= 0 && r < g.h && c < g.w, clamp = (v, hi) => Math.min(hi, Math.max(0, Math.round(v)));
    for (let i = 0; i < B.acc.length; i++) {
      const km2 = B.acc[i], j = B.recv[i]; if (km2 < min || j < 0) continue;
      const b = at(j); if (!inside(b) || inside(at(i))) continue;
      const r0 = clamp(b[0], H), c0 = clamp(b[1], W); let best = -1, bz = Infinity;
      const see = (r, c) => {
        if (Math.abs(c - c0) > R) return;
        const k = r * g.w + c, z = g.dem[k] + (B.world ? 0.0015 * cm * Math.hypot(r - r0, c - c0) : 0);
        if (z < bz && !(B.world && g.dem[k] <= 0.3)) { bz = z; best = k; }
      };
      for (let r = Math.max(0, r0 - R); r <= Math.min(H, r0 + R); r++) {
        if (r > 0 && r < H) { see(r, 0); see(r, W); } else for (let c = Math.max(0, c0 - R); c <= Math.min(W, c0 + R); c++) see(r, c);
      }
      if (best >= 0) res.set(best, Math.max(res.get(best) || 0, km2));
    }
    return [...res.entries()];
  }
  // una conca chiusa trattiene solo l'acqua che l'aria puo' toglierle: se ne arriva di piu' si riempie e il fiume prosegue (Fayum accanto al Nilo);
  // se no l'acqua si ferma li' (mar Morto). Dice se almeno una trabocca
  function overflow(C, acc, clim) {
    const { here, evap, Q0 } = G.HexClimate; let over = false;
    for (const comp of C.closed) {
      let q = 0, m = comp[0]; for (const i of comp) { if (C.low[i] == 2) q += acc[i]; if (C.dem[i] < C.dem[m]) m = i; }
      const k = here(clim, py2lat(C.py0 + ((m / C.w) | 0), C.z), px2lon(C.px0 + m % C.w, C.z), 0);
      if (q > comp.length * Math.max(0, evap(k.T) - k.P) / Q0) { over = true; for (const i of comp) C.low[i] = 1; }
    }
    return over;
  }
  // rilievo largo attorno alla zona: conche, e fiumi che entrano. big = promessa dei fiumi del mondo (o null)
  async function context(A, g, C, big, hydro, log) {
    const lat = A.lat, cm = cellSize(lat, C.z), ck = cm * cm / 1e6, fz = 2 ** (g.z - C.z);
    const toC = i => [Math.floor((g.py0 + ((i / g.w) | 0)) / fz) - C.py0, Math.floor((g.px0 + i % g.w) / fz) - C.px0];
    basins(C, cm); basinsHere(g, C, toC, log); A.low = g.low; floorSea(g); floorSea(C);
    // i fiumi che nascono fuori anche dal rilievo largo arrivano dal mondo intero, con la stessa regola. Attorno all'ingresso l'acqua non esce
    const far = big ? inflows(await big, C, cm, 5000, 60000) : [], shut = far.length ? new Uint8Array(C.w * C.h) : null, R = Math.round(60000 / cm);
    for (const [i] of far) someNear(C, (i / C.w) | 0, i % C.w, R, (j, r, c) => { if (!r || !c || r == C.h - 1 || c == C.w - 1) shut[j] = 1; });
    const drain = () => hydro(C.dem, C.w, C.h, C.low, shut), clim = A.clim && await G.HexClimate.forGrid(C);
    let hc = await drain(); const own = clim ? G.HexClimate.cells(clim, C.dem).flow : new Float32Array(C.w * C.h).fill(1);
    for (const [i, k] of far) own[i] += k / ck;
    let acc = downhill(own, hc); if (clim && C.closed && overflow(C, acc, clim)) { hc = await drain(); acc = downhill(own, hc); }
    // il fondo di una conca resta tale nella zona solo se lo e' ancora nel rilievo largo
    if (g.low && C.low) for (let i = 0; i < g.low.length; i++) if (g.low[i] == 2 && !someNear(C, ...toC(i), 3, j => C.low[j] == 2)) g.low[i] = 1;
    for (let k = 0; k < acc.length; k++) acc[k] *= ck;
    A.inflow = inflows({ ...C, acc, recv: hc.recv }, g, A.cm, 300, 5000); if (!A.inflow.length) return;
    const flows = [...A.inflow].sort((a, b) => b[1] - a[1]).slice(0, 5).map(x => Math.round(G.HexClimate.cubicMetres(x[1])).toLocaleString("it") + " m³/s");
    log(`Fiumi in entrata: ${A.inflow.length}, i maggiori ${flows.join(", ")}`);
  }

  // UN PEZZO DENTRO UN'AREA GIA' CALCOLATA (v0.34). P = il ritaglio dell'area che lo contiene (tiles.js), piu' grossolana: griglia, acqua raccolta
  // (acc, km²), dove scola (recv), mare (sea), conche (low), centri, strade, spinta ad aprire (pot). Cosi' due pezzi vicini ricevono le stesse cose e
  // si toccano senza strappi, e il fiume che arriva da lontano ha tutta la sua acqua
  function inherit(A, g, P) {
    const f = 2 ** (g.z - P.z), at = (r, c) => [(P.py0 + r + 0.5) * f - g.py0, (P.px0 + c + 0.5) * f - g.px0], cell = 156543.034 * Math.cos(A.lat * Math.PI / 180) / 2 ** P.z;
    const row = i => Math.floor((g.py0 + ((i / g.w) | 0) + 0.5) / f) - P.py0, col = i => Math.floor((g.px0 + i % g.w + 0.5) / f) - P.px0;
    // sotto 0,3 m: mare solo dove lo e' anche per l'area grande, se no terra bassa (o conca chiusa)
    lowParts(g, comp => {
      const low = lowOf(g), k = comp.some(i => someNear(P, row(i), col(i), 1, j => P.sea[j])) ? 3 : 1;
      for (const i of comp) { const r = row(i), c = col(i), in_ = P.low && r >= 0 && c >= 0 && r < P.h && c < P.w; low[i] = k == 1 && in_ && P.low[r * P.w + c] == 2 ? 2 : k; }
    });
    A.low = g.low; floorSea(g); A.shut = 3 * cell; A.inflow = inflows(P, g, A.cm, 5, 3 * cell);
    // centri e strade: posizioni nelle celle del pezzo. Una strada entra da un lato ed esce da un altro, o finisce in un centro
    const put = (r, c) => { const [y, x] = at(r, c); return { r: Math.round(y - 0.5), c: Math.round(x - 0.5) }; };
    const inside = p => p.r >= 0 && p.c >= 0 && p.r < g.h && p.c < g.w;
    const clip = p => ({ r: Math.max(0, Math.min(g.h - 1, p.r)), c: Math.max(0, Math.min(g.w - 1, p.c)), n: -1 });
    const nodes = P.nodes.map(n => ({ ...put(n.r, n.c), cls: n.cls, pop: n.pop })).filter(inside);
    const num = new Map(nodes.map((n, i) => [n.r * g.w + n.c, i])), roads = [];
    for (const { p, cl } of P.paths) {
      let a = null, b = null; const end = q => ({ ...q, n: num.has(q.r * g.w + q.c) ? num.get(q.r * g.w + q.c) : -1 });
      const close = () => { if (a && b) roads.push({ a, b, cl }); a = b = null; };
      for (let k = 0; k < p.length; k += 2) {
        const q = put(p[k], p[k + 1]); if (!inside(q)) { if (a) { b = clip(q); close(); } continue; }
        if (!a) a = k ? clip(put(p[k - 2], p[k - 1])) : end(q);
        b = end(q);
      }
      close();
    }
    const pot = new Float32Array(g.w * g.h);
    for (let r = 0; r < g.h; r++) for (let c = 0; c < g.w; c++) {
      const y = Math.max(0, Math.min(P.h - 1.001, (g.py0 + r + 0.5) / f - P.py0 - 0.5)), x = Math.max(0, Math.min(P.w - 1.001, (g.px0 + c + 0.5) / f - P.px0 - 0.5));
      const j = (y | 0) * P.w + (x | 0), v = y % 1, u = x % 1;
      pot[r * g.w + c] = (P.pot[j] * (1 - u) + P.pot[j + 1] * u) * (1 - v) + (P.pot[j + P.w] * (1 - u) + P.pot[j + P.w + 1] * u) * v;
    }
    A.from = { nodes, roads, pot, snap: Math.max(1, Math.round(f / 2)) };
  }

  // ---------------------------------------------------------------- l'area intera
  // zoom del rilievo: il piu' fine che sta in maxPx celle di lato. Non serve una cella piu' fine di cmWant, ma il motore vuole almeno ~220 celle
  function pickZoom({ W, E, S, N }, maxPx, cmWant) {
    const wide = z => lon2px(E, z) - lon2px(W, z), tall = z => lat2py(S, z) - lat2py(N, z); let z = 13;
    while (z > 3 && (wide(z) > maxPx || tall(z) > maxPx)) z--;
    while (cmWant && z > 3 && cellSize((S + N) / 2, z - 1) <= cmWant && wide(z - 1) >= 220) z--;
    return z;
  }
  // zoom del rilievo largo: tre livelli sopra, al massimo 36 tessere. L10 (zoom 4): contesto a zoom 3
  function pickWide(z, { W, E, S, N }) {
    const least = Math.min(5, z - 1), side = v => Math.ceil(v / 256 + 1); let zc = Math.max(least, z - 3);
    while (zc > least && side(lon2px(E, zc) - lon2px(W, zc)) * side(lat2py(S, zc) - lat2py(N, zc)) > 36) zc--;
    return zc;
  }
  async function climate(A, g, lat, lng, log) {
    try {
      A.clim = await G.HexClimate.forGrid({ ...A.grid, w: g.w, h: g.h }); const r10 = v => Math.round(v / 10) * 10;
      const k = G.HexClimate.here(A.clim, lat, lng, g.dem[(g.h >> 1) * g.w + (g.w >> 1)]);
      log(`Clima stimato al centro: pioggia ${r10(k.P)} mm l'anno, ${Math.round(k.T)} °C, ${r10(k.Q)} mm scorrono nei fiumi.`);
    } catch (e) { log("Clima non stimato, uso quello della Toscana: " + e.message); }
  }
  // b: {W,E,S,N} in gradi. opt: {maxPx, cmWant, onWide, hydro, hydroWorld}; hydro e' hydroCore in un worker, cosi' la pagina non si ferma.
  // Restituisce l'input del motore + la geometria della griglia
  async function loadArea(b, opt, log, onTile) {
    const mx = (b.E - b.W) * 0.08, my = (b.N - b.S) * 0.08, box = { W: b.W - mx, E: b.E + mx, S: Math.max(-LATMAX, b.S - my), N: Math.min(LATMAX, b.N + my) };
    const { W, E, S, N } = box, lat = (S + N) / 2; if (N - S < 1e-6) throw new Error("qui non c'è rilievo: i dati si fermano a 85° di latitudine");
    const z = pickZoom(box, opt.maxPx || 760, opt.cmWant); log(`Scarico il rilievo (zoom ${z})…`);
    const g = await demGrid(z, W, S, E, N, onTile), cm = cellSize(lat, z);
    const A = { w: g.w, h: g.h, cm, lat, dem: g.dem, inflow: [], grid: { z, px0: g.px0, py0: g.py0 } };
    log(`Griglia ${g.w}×${g.h} celle da ${cm.toFixed(0)} m.`); await climate(A, g, lat, (W + E) / 2, log);
    if (opt.within) {
      inherit(A, g, opt.within); if (!opt.within.villages) delete A.from;
      if (A.clim) Object.assign(A, G.HexClimate.cells(A.clim, g.dem)); return A;
    }
    // contesto largo e grossolano, 2 gradi attorno alla zona: piu' lontano ci pensano i fiumi del mondo
    const pad = 2, wide = { W: W - pad, E: E + pad, S: S - pad, N: N + pad }, zc = pickWide(z, wide), lim = v => Math.max(-80, Math.min(80, v));
    const noWorld = e => { log("Grandi fiumi da lontano non disponibili: " + e.message); return null; };
    const big = A.clim && zc > WZ ? worldRivers(opt.hydroWorld || G.hydroCore).catch(noWorld) : null;
    log(`Scarico il rilievo largo per i fiumi da monte (zoom ${zc})…`);
    try {
      const C = await demGrid(zc, wide.W, Math.min(79, lim(wide.S)), wide.E, Math.max(-79, lim(wide.N)), opt.onWide);
      await context(A, g, C, big, opt.hydro || G.hydroCore, log);
    } catch (e) { floorSea(g); log("Contesto per i fiumi non disponibile: " + e.message); }
    if (A.clim) Object.assign(A, G.HexClimate.cells(A.clim, g.dem));
    return A;
  }
  Object.assign(D, { loadArea, worldRivers });
})(window);
