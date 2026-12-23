// Motore di HexMaps, gente: popolazione dal clima e dal terreno, siti di citta' e villaggi, terra aperta, strade.
// Come in engine-land.js, ogni passo legge lo stato comune C e ci aggiunge cio' che ha calcolato.
function HM_ENGINE_PEOPLE({ DR, DC, DD, Heap, Buckets, sortIdx, topK, boxBlur, gauss, distT, interp, ramp }) {
  // quota di terra aperta secondo gli abitanti per km² (ipotesi)
  const OPEN_CURVE = [[0, .10], [5, .15], [15, .30], [30, .50], [60, .67], [120, .80]], quota = d => interp(OPEN_CURVE, d);
  const PMAX = 55; // abitanti per km² dove niente frena, nel 1300 (tarato sull'Europa)

  // POPOLAZIONE DAL CLIMA E DAL TERRENO (v0.30): quanta gente regge un km² nel 1300. Tre freni, ognuno tra 0 e 1: acqua, calore, pendenza.
  // Vale ovunque
  function population(C) {
    const { T, S, W, H, N, cm, ckm, arid, warm, slope, wet, land, nland, moist, log } = C;
    // acqua: tutto sopra 0,5 di aridita', niente sotto 0,1. La terra umida lungo i fiumi si coltiva anche nel deserto (Nilo)
    const farmable = i => wet[i] ? 1 : Math.max(0, Math.min(1, (arid[i] - 0.1) / 0.4));
    // calore: niente sotto 3 °C di media, pieno tra 12 e 18, 40% sopra i 26 (suoli lavati, malattie). Nella piana irrigata di una terra secca
    // vale il doppio: il fiume porta acqua e limo ogni anno
    const heat = i => ramp(warm[i], 3, 12) * (1 - 0.6 * ramp(warm[i], 18, 26)), cap = new Float32Array(N);
    for (let i = 0; i < N; i++) if (land[i])
      cap[i] = PMAX * (wet[i] && arid[i] < 0.5 ? 2 * ramp(warm[i], 3, 12) : farmable(i) * heat(i)) * Math.exp(-((slope[i] / 12) ** 2));
    const near = gauss(cap, W, H, Math.max(1, 3000 / cm)); // la gente dei dintorni (3 km), non della cella
    let all = 0, urban = 0;
    for (let i = 0; i < N; i++) if (land[i]) { all += cap[i] * ckm; urban += cap[i] * ckm * Math.min(0.2, 0.004 * near[i]); }
    const dMean = nland ? all / (nland * ckm) : 0, uMean = all ? 100 * urban / all : 0;
    S.T = { ...T, d: Math.round(dMean * 10) / 10, u: Math.round(uMean) };
    log(`Popolazione da clima e terreno: ${S.T.d.toLocaleString("it")} abitanti per km², ${S.T.u}% in città`);
    // idoneita' ai campi, e quante celle si aprono in tutto
    const suit = new Float32Array(N); let open = 0;
    for (let i = 0; i < N; i++) {
      suit[i] = Math.exp(-((slope[i] / 8) ** 2)) * moist[i] * land[i] * farmable(i) * heat(i);
      if (land[i]) open += quota(near[i]) * farmable(i) * Math.min(1, 2 * heat(i));
    }
    Object.assign(C, { suit, urban, rural: all - urban, dMean, uMean, nopen: Math.floor(open), qa: nland ? open / nland : 0 });
  }

  // quanto un posto e' buono per abitarci: piano, difendibile, vicino a terra buona, acqua, confluenze, fiumi navigabili, mare
  function sites(C) {
    const { W, H, N, cm, ckm, dem, slope, wet, core, land, nav, sea, stream, acc, recv, suit } = C;
    const farm = boxBlur(suit, W, H, 2500 / cm), demM = boxBlur(dem, W, H, 1000 / cm);
    const big = new Uint8Array(N), conf = new Uint8Array(N), up = new Uint8Array(N), site = C.site = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      big[i] = stream[i] && acc[i] * ckm >= 10 ? 1 : 0;
      if (stream[i] && acc[i] * ckm >= 50 && recv[i] >= 0) up[recv[i]]++;
    }
    for (let i = 0; i < N; i++) if (up[i] >= 2 && acc[i] * ckm >= 100) conf[i] = 1; // confluenze
    const dWat = distT(big, W, H), dConf = distT(conf, W, H), dNav = distT(nav, W, H), dSea = distT(sea, W, H);
    const pull = (d, i, m) => Math.exp(-d[i] * cm / m); // attrazione che svanisce con la distanza
    for (let i = 0; i < N; i++) {
      if (!land[i] || core[i]) continue;
      const build = slope[i] < 5 ? 1 : Math.exp(-(((slope[i] - 5) / 4) ** 2)), defend = Math.min(1, Math.max(0, (dem[i] - demM[i]) / 15));
      const bonus = (1 + 0.6 * pull(dConf, i, 1000)) * (1 + 0.5 * pull(dNav, i, 800)) * (1 + 0.4 * pull(dSea, i, 1000));
      site[i] = (0.4 + 0.6 * build) * (0.7 + 0.3 * defend) * farm[i] * (0.5 + 0.5 * pull(dWat, i, 500)) * bonus * (wet[i] ? 0.6 : 1);
    }
  }

  // i centri che il pezzo riceve dall'area che lo contiene: li' la cella e' piu' grossa, qui ognuno va nel sito migliore dentro quella cella
  function placeGiven({ W, H, land, site, from: { nodes, snap } }) {
    return nodes.map(n => {
      let b = -1, bs = -1;
      for (let r = Math.max(0, n.r - snap); r <= Math.min(H - 1, n.r + snap); r++) for (let c = Math.max(0, n.c - snap); c <= Math.min(W - 1, n.c + snap); c++) {
        const i = r * W + c, s = land[i] ? site[i] : -0.5; if (s > bs) { bs = s; b = i; }
      }
      const r = (b / W) | 0, c = b % W; return { x: c, y: r, r, c, cls: n.cls, pop: n.pop };
    });
  }

  // citta' e villaggi nei siti migliori
  function settlements(C) {
    sites(C); if (C.from) { C.nodes = placeGiven(C); return; }
    const { K, W, H, N, cm, land, site, urban, rural } = C;
    // distanza minima di ~2 km. Villaggio medio ~180 ab (ipotesi; Domesday ~20 famiglie)
    const cand = [], nWant = Math.round(rural / K.vil), sp = Math.max(2, Math.round(2000 / cm)), taken = new Uint8Array(N);
    for (const i of topK(site, land, Math.min(N, Math.max(nWant * 400, 20000)))) {
      if (cand.length >= nWant) break;
      if (taken[i]) continue;
      const r = (i / W) | 0, c = i % W;
      for (let dr = -sp; dr <= sp; dr++) for (let dc = -sp; dc <= sp; dc++) {
        const rr = r + dr, cc = c + dc; if (rr >= 0 && cc >= 0 && rr < H && cc < W) taken[rr * W + cc] = 1;
      }
      cand.push({ i, r, c, sc: site[i] });
    }
    // citta': quante (rank-size con taglia minima 2.000 ab, ipotesi) e quali (miglior punteggio, almeno 10 km l'una dall'altra)
    const harmonic = n => { let s = 0; for (let k = 1; k <= n; k++) s += 1 / k; return s; };
    let nT = 0; for (let n = 1; n < 60 && urban / harmonic(n) / n >= K.minTown; n++) nT = n;
    cand.sort((a, b) => b.sc - a.sc || a.i - b.i); const towns = [], minD = K.town * 1000 / cm;
    for (const c of cand) {
      if (towns.length >= nT) break;
      if (towns.every(t => Math.hypot(t.r - c.r, t.c - c.c) >= minD)) { c.town = true; towns.push(c); }
    }
    const Hn = harmonic(towns.length); towns.forEach((t, k) => t.pop = urban / Hn / (k + 1));
    const vil = cand.filter(c => !c.town), sum = vil.reduce((a, c) => a + c.sc, 0) || 1; vil.forEach(c => c.pop = rural * c.sc / sum);
    C.nodes = cand.map(c => ({ x: c.c, y: c.r, r: c.r, c: c.c, cls: c.town ? "town" : "village", pop: c.pop }));
  }

  // APERTURA: quale terra si apre, dalla gente vicina e dalla fatica per arrivarci. Restituisce la funzione che apre, dato il costo del cammino
  function opener(C) {
    const { K, W, H, N, cm, slope, wet, core, land, moist, nodes, nopen, due, frame } = C;
    // un pezzo riceve la spinta ad aprire dall'area che lo contiene: conta anche la gente che abita fuori dal pezzo
    const given = C.from && C.from.pot, popr = new Float32Array(N); for (const n of nodes) popr[n.r * W + n.c] += n.pop;
    const g1 = !given && gauss(popr, W, H, 1500 / cm), g2 = !given && gauss(popr, W, H, 6000 / cm);
    // distanza dal centro abitato piu' vicino: in linea d'aria (senza costo) o a fatica (costo medio tra le due celle, per la distanza)
    const dij = cost => {
      const d = new Float64Array(N).fill(Infinity), hq = new Buckets(); let np = 0;
      for (const n of nodes) { const i = n.r * W + n.c; d[i] = 0; hq.push(0, i); }
      while (hq.size) {
        if ((++np & 2047) == 0 && due()) frame("reach", i => d[i] < Infinity && land[i] ? 1 : 0);
        const i = hq.pop(), dk = hq.lastKey; if (dk > d[i]) continue;
        const r = (i / W) | 0, c = i % W, ci = cost ? cost[i] : 0;
        for (let k = 0; k < 8; k++) {
          const rr = r + DR[k], cc = c + DC[k]; if (rr < 0 || cc < 0 || rr >= H || cc >= W) continue;
          const j = rr * W + cc, nd = dk + DD[k] * (cost ? (ci + cost[j]) / 2 : 1); if (nd < d[j]) { d[j] = nd; hq.push(nd, j); }
        }
      }
      return d;
    };
    const de = !given && dij(null);
    return cost => {
      const dc = !given && dij(cost), pot = given || new Float32Array(N), score = new Float32Array(N), rank = new Uint32Array(N), op = new Uint8Array(N);
      if (!given) for (let i = 0; i < N; i++) pot[i] = (g1[i] + 0.15 * g2[i]) * Math.exp(-Math.max(0, dc[i] - de[i]) * cm / (K.fatica * 1000));
      const lv = Float32Array.from(pot.filter((_, i) => i % 7 == 0 && land[i])).sort(), p99 = lv[Math.floor(lv.length * 0.99)] || 1;
      for (let i = 0; i < N; i++) {
        const soil = core[i] ? 0 : wet[i] ? 0.9 : moist[i];
        score[i] = Math.exp(-((slope[i] / 8) ** 2)) * Math.sqrt(Math.max(0, pot[i] / p99)) * land[i] * soil;
      }
      const ord = sortIdx(score, false); for (let k = 0; k < N; k++) rank[ord[k]] = k;
      for (let i = 0; i < N; i++) op[i] = rank[i] < nopen && land[i] && !core[i] ? 1 : 0;
      return { op, rank, score, pot };
    };
  }

  // chi si collega con chi: grafo di Gabriel sulla triangolazione di Delaunay. Dipende solo dai centri: si calcola una volta
  function links(nodes) {
    const edges = []; if (nodes.length <= 2 || typeof d3 == "undefined") return edges;
    const { triangles: t, halfedges: he } = d3.Delaunay.from(nodes, n => n.x, n => n.y);
    const inside = (a, b, p) => {
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, rr = ((a.x - b.x) ** 2 + (a.y - b.y) ** 2) / 4;
      return (p.x - mx) ** 2 + (p.y - my) ** 2 < rr * 0.998;
    };
    for (let e = 0; e < t.length; e++) {
      if (he[e] >= 0 && he[e] < e) continue;
      const a = t[e], b = t[e % 3 == 2 ? e - 2 : e + 1], o1 = t[e % 3 == 0 ? e + 2 : e - 1];
      let ok = !inside(nodes[a], nodes[b], nodes[o1]);
      if (ok && he[e] >= 0) { const e2 = he[e], o2 = t[e2 % 3 == 0 ? e2 + 2 : e2 - 1]; ok = !inside(nodes[a], nodes[b], nodes[o2]); }
      if (ok) edges.push([a, b]);
    }
    return edges;
  }

  // coppie di citta' vicine: triangolazione delle sole citta' (in fila se sono allineate)
  function townPairs(nodes) {
    const TI = [], pairs = []; nodes.forEach((n, i) => { if (n.cls == "town") TI.push(i); });
    if (TI.length <= 2) return TI.length == 2 ? [TI] : [];
    const { triangles: t, halfedges: he } = d3.Delaunay.from(TI.map(i => nodes[i]), n => n.x, n => n.y);
    for (let e = 0; e < t.length; e++) if (!(he[e] >= 0 && he[e] < e)) pairs.push([TI[t[e]], TI[t[e % 3 == 2 ? e - 2 : e + 1]]]);
    if (pairs.length) return pairs;
    const row = [...TI].sort((a, b) => nodes[a].x - nodes[b].x || nodes[a].y - nodes[b].y);
    return row.slice(1).map((b, k) => [row[k], b]);
  }

  // strade maestre: il percorso piu' facile tra citta' vicine sulla rete dei collegamenti locali. Cosi' le principali formano assi continui da
  // citta' a citta', non brevi tratti tra villaggi grossi. Restituisce i numeri dei collegamenti, o null con meno di due citta'
  function mainRoads(nodes, paths) {
    const pairs = townPairs(nodes); if (!pairs.length) return null;
    const main = new Set(), adj = nodes.map(() => []);
    paths.forEach((p, k) => { adj[p.a].push([p.b, k]); adj[p.b].push([p.a, k]); });
    for (const [from, to] of pairs) {
      const dd = new Float64Array(nodes.length).fill(Infinity), via = new Int32Array(nodes.length).fill(-1), hq = new Heap();
      dd[from] = 0; hq.push(0, from);
      while (hq.size) {
        const u = hq.pop(), du = hq.lastKey; if (du > dd[u]) continue;
        if (u == to) break;
        for (const [v, k] of adj[u]) { const nd = du + paths[k].c; if (nd < dd[v]) { dd[v] = nd; via[v] = k; hq.push(nd, v); } }
      }
      if (!isFinite(dd[to])) continue;
      let v = to; while (v != from && via[v] >= 0) { const k = via[v]; main.add(k); v = paths[k].a == v ? paths[k].b : paths[k].a; }
    }
    return main;
  }

  // il percorso piu' facile tra due centri A e B, cercato in un riquadro attorno a loro. I vettori di lavoro si riusano da un percorso all'altro
  function pathFinder(W) {
    const hq = new Heap(4096); let dist = new Float64Array(0), prev = new Int32Array(0);
    return (A, B, cost, { r0, r1, c0, c1 }) => {
      const ww = c1 - c0 + 1, hh = r1 - r0 + 1, sz = ww * hh;
      if (dist.length < sz) { dist = new Float64Array(2 * sz); prev = new Int32Array(2 * sz); }
      dist.fill(Infinity, 0, sz); prev.fill(-1, 0, sz); hq.clear();
      const from = (A.r - r0) * ww + (A.c - c0), to = (B.r - r0) * ww + (B.c - c0); dist[from] = 0; hq.push(0, from);
      while (hq.size) {
        const i = hq.pop(), dk = hq.lastKey; if (dk > dist[i]) continue;
        if (i == to) break;
        const r = (i / ww) | 0, c = i % ww, ci = cost[(r + r0) * W + c + c0];
        for (let k = 0; k < 8; k++) {
          const rr = r + DR[k], cc = c + DC[k]; if (rr < 0 || cc < 0 || rr >= hh || cc >= ww) continue;
          const j = rr * ww + cc, nd = dk + DD[k] * (ci + cost[(rr + r0) * W + cc + c0]) / 2;
          if (nd < dist[j]) { dist[j] = nd; prev[j] = i; hq.push(nd, j); }
        }
      }
      const p = []; let i = to;
      while (i >= 0) { p.push(((i / ww) | 0) + r0, (i % ww) + c0); if (i == from) break; i = prev[i]; }
      return { p, c: dist[to] };
    };
  }

  // quante celle hanno cambiato costo dentro un riquadro (somme cumulate)
  function changes(cost, old, W, H) {
    const W1 = W + 1, sum = new Uint32Array(W1 * (H + 1));
    for (let r = 0; r < H; r++) {
      let s = 0;
      for (let c = 0; c < W; c++) { const i = r * W + c; if (cost[i] != old[i]) s++; sum[(r + 1) * W1 + c + 1] = sum[r * W1 + c + 1] + s; }
    }
    return ({ r0, r1, c0, c1 }) => sum[(r1 + 1) * W1 + c1 + 1] - sum[r0 * W1 + c1 + 1] - sum[(r1 + 1) * W1 + c0] + sum[r0 * W1 + c0];
  }

  // le strade di un pezzo: quelle dell'area che lo contiene, con la loro classe, ritracciate qui da dove entrano a dove escono (o al loro centro)
  function givenRoads({ W, H, N, cm, ckm, stream, acc, nodes, from }, baseCost, find) {
    const m = Math.round(800 / cm), near = p => p.n >= 0 ? nodes[p.n] : p;
    return op => {
      const road = new Uint8Array(N), bridge = new Uint8Array(N), paths = [], cost = new Float32Array(N);
      for (let i = 0; i < N; i++) cost[i] = baseCost[i] * (op[i] ? 0.7 : 1.3);
      for (const { a, b, cl } of [...from.roads].sort((x, y) => y.cl - x.cl)) {
        const A = near(a), B = near(b); if (A.r == B.r && A.c == B.c) continue;
        const { p } = find(A, B, cost, {
          r0: Math.max(0, Math.min(A.r, B.r) - m), r1: Math.min(H - 1, Math.max(A.r, B.r) + m),
          c0: Math.max(0, Math.min(A.c, B.c) - m), c1: Math.min(W - 1, Math.max(A.c, B.c) + m)
        });
        paths.push({ p, cl });
        for (let j = 0; j < p.length; j += 2) {
          const i = p[j] * W + p[j + 1]; road[i] = Math.max(road[i], cl); cost[i] = Math.min(cost[i], 0.4); // due strade vicine si uniscono
          if (cl == 3 && stream[i] && acc[i] * ckm >= 100) bridge[i] = 1;
        }
      }
      return { road, bridge, roadStats: { edges: paths.length, roads: paths.filter(p => p.cl > 1).length }, paths };
    };
  }

  // STRADE: restituisce la funzione che, data la terra aperta, traccia i percorsi e ne decide la classe (3 maestra, 2 strada, 1 sentiero)
  function roadBuilder(C, baseCost) {
    const { K, W, H, N, cm, ckm, stream, acc, nodes, dMean, uMean, due, live } = C, edges = C.from ? [] : links(nodes), find = pathFinder(W), m = 15;
    let cost0 = null, paths0 = null;
    if (C.from) return givenRoads(C, baseCost, find);
    return op => {
      const road = new Uint8Array(N), bridge = new Uint8Array(N), roadStats = { edges: edges.length, roads: 0 }, paths = [];
      if (!edges.length) return { road, bridge, roadStats, paths };
      const cost = new Float32Array(N); for (let i = 0; i < N; i++) cost[i] = baseCost[i] * (op[i] ? 0.7 : 1.3); // si passa meglio nell'aperto
      // un percorso si ricalcola solo se nel suo riquadro e' cambiato almeno un costo dal giro prima: negli ultimi giri quasi nessuno
      const changed = cost0 ? changes(cost, cost0, W, H) : () => 1;
      let fresh = [], first = true; const flush = () => { live("roads", { first, lines: fresh }); fresh = []; first = false; };
      edges.forEach(([a, b], k) => {
        if (due()) flush();
        const A = nodes[a], B = nodes[b], L = Math.hypot(A.x - B.x, A.y - B.y) * cm / 1000;
        const box = {
          r0: Math.max(0, Math.min(A.r, B.r) - m), r1: Math.min(H - 1, Math.max(A.r, B.r) + m),
          c0: Math.max(0, Math.min(A.c, B.c) - m), c1: Math.min(W - 1, Math.max(A.c, B.c) + m)
        };
        const { p, c } = changed(box) == 0 ? paths0[k] : find(A, B, cost, box);
        paths.push({ w: A.pop * B.pop / (1 + L) ** 2, p, L, c, a, b }); fresh.push(Int32Array.from(p));
      });
      flush(); cost0 = cost; paths0 = paths;
      // investimento: si costruisce una strada solo dove il traffico la ripaga. La quota di collegamenti che diventano strade cresce con
      // densita' e citta' (ipotesi); il resto sono sentieri
      const share = Math.min(0.9, Math.max(0.05, K.roads * Math.min(0.6, Math.max(0.12, 0.08 + dMean / 150 + uMean / 80))));
      const ws = paths.map(p => p.w).sort((a, b) => b - a), top = f => ws[Math.max(0, Math.floor(ws.length * f) - 1)];
      const wRoad = top(share), wMain = top(share * 0.3), main = mainRoads(nodes, paths);
      paths.forEach((p, k) => {
        p.cl = (main ? main.has(k) : p.w >= wMain) ? 3 : p.w >= wRoad ? 2 : 1; if (p.cl > 1) roadStats.roads++;
        for (let j = 0; j < p.p.length; j += 2) {
          const i = p.p[j] * W + p.p[j + 1]; road[i] = Math.max(road[i], p.cl);
          if (p.cl == 3 && stream[i] && acc[i] * ckm >= 100) bridge[i] = 1;
        }
      });
      return { road, bridge, roadStats, paths };
    };
  }

  // APERTURA E STRADE, in ciclo: apri, traccia le strade, riapri con le strade, finche' l'aperto cambia meno dell'1% (al massimo 5 giri)
  function openAndRoads(C) {
    const { N, slope, wet, acc, ckm, land, nopen, log } = C, baseCost = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const climb = ((Math.tan(slope[i] * Math.PI / 180) * 100 / 8) ** 2) * 0.5;
      baseCost[i] = 1 + climb + (wet[i] ? 2 : 0) + (acc[i] * ckm >= 130 ? 6 : 0) + (land[i] ? 0 : 80);
    }
    const open = opener(C), build = roadBuilder(C, baseCost);
    log("Apertura 1"); let O = open(baseCost);
    log("Strade"); let RD = build(O.op), iter = 1;
    for (; iter < 5 && !C.from; iter++) { // in un pezzo la spinta ad aprire e' gia' decisa: un giro basta
      log("Apertura " + (iter + 1)); const cost = new Float32Array(N), old = O.op; let ch = 0;
      for (let i = 0; i < N; i++) cost[i] = RD.road[i] >= 2 ? Math.min(baseCost[i], 0.6) : baseCost[i];
      O = open(cost); for (let i = 0; i < N; i++) if (O.op[i] != old[i]) ch++;
      log(`  celle cambiate: ${(ch / nopen * 100).toFixed(1)}%`);
      RD = build(O.op); if (ch < 0.01 * nopen) break;
    }
    RD.roadStats.giri = iter + 1; Object.assign(C, O, RD);
  }

  return { population, settlements, openAndRoads };
}
