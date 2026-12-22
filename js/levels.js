// HexMaps: i LIVELLI. Decide quali caselle riempire (planZone), passa dal risultato del motore agli esagoni (hexify), unisce le fasce (mergeBands) e
// ricava i livelli alti dai bassi (applySource). Le caselle L1 e L2 le riempie detail.js.
(function () {
  "use strict";
  const HM = window.HM, { H, D, st, NC, covOf, terOf, COV, fineCount } = HM;

  // ---------------------------------------------------------------- quali caselle
  // PRIMA LE CASELLE, POI I DATI (v0.24). La mappa ha il livello scelto e tutti quelli sotto, fino a L1, su tutta l'area (v0.31): L1 si calcola per
  // intero e i livelli sopra ne sono la media. Si puo' fare fino a L7 (244 milioni di caselle L1). Da L8 in su sarebbero miliardi: il calcolo si fa
  // a FASCE annidate attorno al centro, ognuna col suo rilievo, e L1 copre solo la fascia piu' piccola. Una casella L1 da sola non e' una mappa:
  // vale come una mappa L10 centrata li'
  const FULL = 7, SPAN = 3; // zona piu' grande coperta per intero; livelli sotto la casella piu' grande di una fascia
  const pixels = (L, cm) => H.lv(L).areaM2 / (cm * cm); // quante celle del rilievo stanno in una casella
  function planZone(sel) {
    const c = H.center(sel.L, sel.q, sel.r), cm13 = 156543.034 * Math.cos(c[0] * Math.PI / 180) / 8192;
    let floor = 1; while (floor < 10 && pixels(floor, cm13) < 6) floor++; // il livello piu' fine che il rilievo regge: L3 o L4, sotto riempie detail.js
    const full = sel.L > 1 && sel.L <= FULL, Lbot = Math.min(10, floor), Ltop = sel.L == 1 ? 10 : Math.max(sel.L, Lbot);
    // la casella di livello T che contiene la zona, o quella al suo centro se la zona e' piu' grande
    const cell = T => {
      if (T >= sel.L) { const [q, r] = H.ancestor(sel.L, sel.q, sel.r, T); return { L: T, q, r }; }
      const k = 5 ** (sel.L - T); return { L: T, q: sel.q * k, r: sel.r * k };
    };
    const bands = full ? [{ top: cell(Ltop), bot: Lbot }] : [];
    for (let b = Lbot; !full; b += SPAN) {
      const t = Math.min(Ltop, b + SPAN); bands.push({ top: cell(t), bot: Math.min(b, Math.max(Lbot, t - SPAN)) });
      if (t >= Ltop) break;
    }
    const nFine = Lbot <= 4 ? Lbot - 1 : 0, sets = [];
    for (let L = Lbot - nFine; L <= Ltop; L++) {
      const top = L < Lbot ? bands[0].top : [...bands].reverse().find(b => b.bot <= L && L <= b.top.L).top;
      sets.push({ L, top, n: 25 ** (top.L - L) });
    }
    return { full, Lbot, Ltop, bands, sets, nFine, top: bands[0].top, main: Math.max(0, bands.findIndex(b => b.top.L >= sel.L)) };
  }
  // unisce le fasce in una mappa sola: per ogni livello vale la fascia che copre piu' terreno. main = la fascia della zona (passi 1-7, riepilogo),
  // fine = la piu' fine (dettaglio)
  function mergeBands(bands, info) {
    const by = [...bands].sort((a, b) => b.Lsel - a.Lsel), lv = {};
    for (const b of by) for (let L = b.Lmin; L <= b.Lsel; L++) if (!lv[L]) { lv[L] = b.lv[L]; lv[L].band = b; }
    const top = by[0], fine = by[by.length - 1], main = bands[Math.min(info.mainAt, bands.length - 1)];
    return {
      ...info, bands: by, main, fine, lv, S: main.S, A: main.A, T: main.T, sel: top.sel, Lsel: top.Lsel, Lmin: fine.Lmin,
      eMin: Math.min(...by.map(b => b.eMin)), eMax: Math.max(...by.map(b => b.eMax)), rasters: {}
    };
  }

  // classe, terreno e marcia di una casella dai suoi dati
  function classify(h) {
    const t = h.n || 1, f = k => h.cnt[k] / t; let best = 1, bv = -1;
    for (let k = 1; k < NC; k++) if (h.cnt[k] > bv) { bv = h.cnt[k]; best = k; } // la piu' presente; l'abitato e' un simbolo (settle)
    h.cov = best; h.ter = terOf(h.slope);
    // marcia (ipotesi): strada = Normale; acqua o roccia = Ostacolo; bosco, palude o pendenza oltre il 20% (Tobler: ~2,5 km/h in salita) = Lenta
    if (f(7) + f(9) >= 0.5 || f(10) >= 0.5) h.pace = "ostacolo";
    else if (h.road >= 2) h.pace = "normale";
    else if (h.slope >= 45 || f(8) >= 0.5) h.pace = "ostacolo";
    else h.pace = h.slope >= 20 || f(5) + f(6) >= 0.5 ? "lenta" : "normale";
  }

  // ---------------------------------------------------------------- DA DOVE VENGONO I LIVELLI ALTI (prova A/B, pannello Debug)
  // A «rilievo»: ogni livello dal rilievo della sua fascia. B «figli»: dal basso verso l'alto, una casella con tutti e 25 i figli prende la loro
  // media, e il rilievo resta solo dove i figli non ci sono. Si media cio' che si puo' mediare (copertura, quota, pendenza, abitanti); fiumi, strade
  // e verso dell'acqua sono una rete e restano quelli del livello. I valori del rilievo si tengono da parte (h.rel): si passa da A a B e ritorno
  // senza ricalcolare
  const KEEP = ["cnt", "elev", "slope", "pop", "town", "townPop", "cov", "ter", "pace"];
  const KEEP1 = ["cnt", "cov", "pace"]; // al livello piu' basso cambia solo la copertura
  // media dei 25 figli di h, o null se ne manca uno o se la casella e' gia' la loro somma (stessa fascia)
  function fromKids(h, lvd, low) {
    const kids = H.children(h.q, h.r).map(([q, r]) => low.hexes[low.idx.get(H.key(q, r))]);
    if (kids.some(k => !k || !k.n) || (low.band === lvd.band && !kids.some(k => k.rel))) return null;
    const cnt = new Array(NC).fill(0), o = { elev: 0, slope: 0, pop: 0, town: undefined, townPop: undefined };
    for (const k of kids) {
      for (let c = 0; c < NC; c++) cnt[c] += k.cnt[c] / k.n / 25;
      o.elev += k.elev / 25; o.slope += k.slope / 25; o.pop += k.pop || 0;
      if (k.town) { o.town = true; if (!(o.townPop >= k.townPop)) o.townPop = k.townPop; }
    }
    return { cnt, o };
  }
  function levelFromKids(R, L) {
    const lvd = R.lv[L], low = R.lv[L - 1], first = L == R.Lmin, buf = new Float32Array(lvd.hexes.length * NC);
    const cmp = { L, n: 0, cov: 0, elev: 0, slope: 0, of: lvd.hexes.length }; // confronto A/B per il pannello Debug
    for (const h of lvd.hexes) {
      const cnt = first && fineCount(R, L, h.q, h.r), m = first ? cnt && { cnt, o: {} } : fromKids(h, lvd, low); if (!m) continue; // first: dalle caselle L1
      h.rel = {}; for (const k of first ? KEEP1 : KEEP) h.rel[k] = h[k];
      const at = cmp.n * NC; for (let c = 0; c < NC; c++) buf[at + c] = m.cnt[c] * h.n;
      h.cnt = buf.subarray(at, at + NC); Object.assign(h, m.o); classify(h);
      cmp.n++; if (h.cov != h.rel.cov) cmp.cov++;
      if (!first) { cmp.elev += Math.abs(h.elev - h.rel.elev); cmp.slope += h.slope - h.rel.slope; }
    }
    if (cmp.n) { cmp.elev /= cmp.n; cmp.slope /= cmp.n; R.cmp.push(cmp); }
  }
  function applySource(R) {
    if (!R) return;
    R.cmp = [];
    for (let L = R.Lmin; L <= R.Lsel; L++) for (const h of R.lv[L].hexes) if (h.rel) { Object.assign(h, h.rel); h.rel = null; }
    if (st.src == "figli") for (let L = R.Lmin; L <= R.Lsel; L++) levelFromKids(R, L);
  }

  // ---------------------------------------------------------------- DAL MOTORE AGLI ESAGONI
  // Gira nella pagina ma a fette da 40 ms: tra una e l'altra la pagina respira e le caselle calcolate si vedono comparire.
  // pix = per ogni cella del rilievo, il numero della casella dove cade (-1 = fuori)
  const RGB = COV.map(c => [1, 3, 5].map(i => parseInt(c[1].slice(i, i + 2), 16)));
  // livello piu' basso: le caselle si creano vuote prima di guardare il rilievo; ogni pixel va poi alla sua (quelli fuori dall'insieme non contano)
  async function lowest(S, sel, L, lats, lngs, live, breathe) {
    const { W, H: Hh } = S, idx = new Map(), pix = new Int32Array(W * Hh).fill(-1), img = document.createElement("canvas"); img.width = W; img.height = Hh;
    const hexes = H.descendants(sel.L, sel.q, sel.r, L).map(([q, r], i) => { idx.set(H.key(q, r), i); return { q, r }; });
    const x = img.getContext("2d"), row = x.createImageData(W, 1), d = row.data; let shown = 0;
    for (let r = 0; r < Hh; r++) {
      for (let c = 0; c < W; c++) {
        const [q, rr] = H.fromLatLng(L, lats[r], lngs[c]), i = pix[r * W + c] = idx.get(H.key(q, rr)) ?? -1, o = c * 4;
        if (i < 0) { d[o + 3] = 0; continue; }
        const b = RGB[covOf(S, r * W + c)], f = 0.8 + 0.2 * ((i * 7919) % 5) / 4; d[o] = b[0] * f; d[o + 1] = b[1] * f; d[o + 2] = b[2] * f; d[o + 3] = 255;
      }
      x.putImageData(row, 0, r); if (performance.now() - shown > 60) { shown = performance.now(); live.now("cells", { img, f: r / Hh }); }
      await breathe(0.6 * r / Hh);
    }
    live.now("cells", { img, f: 1 }); return { hexes, idx, pix };
  }
  // livello sopra: i padri delle caselle di prev
  function parents(prev) {
    const idx = new Map(), hexes = [], pix = new Int32Array(prev.pix.length);
    const up = Int32Array.from(prev.hexes, h => {
      const [q, r] = H.parent(h.q, h.r), k = H.key(q, r); let i = idx.get(k); if (i === undefined) { i = hexes.length; hexes.push({ q, r }); idx.set(k, i); }
      return i;
    });
    for (let i = 0; i < pix.length; i++) pix[i] = prev.pix[i] < 0 ? -1 : up[prev.pix[i]];
    return { hexes, idx, pix };
  }
  // medie, coperture, strada, fiume piu' grosso e verso della discesa di ogni casella
  function stats(S, { hexes, pix }, lats, lngs) {
    const W = S.W, n = hexes.length, cnt = new Float32Array(n * NC), brg = new Uint8Array(n), tot = new Float32Array(n), nav = new Uint8Array(n);
    const el = new Float64Array(n), sl = new Float64Array(n), road = new Uint8Array(n), riv = new Float32Array(n), rivPix = new Int32Array(n).fill(-1);
    for (let i = 0; i < pix.length; i++) {
      const h = pix[i]; if (h < 0) continue;
      cnt[h * NC + covOf(S, i)]++; tot[h]++; el[h] += S.A.dem[i]; sl[h] += Math.tan(S.slope[i] * Math.PI / 180) * 100;
      if (S.bridge[i]) brg[h] = 1;
      if (S.road[i] > road[h]) road[h] = S.road[i];
      if (S.stream[i] && !S.sea[i]) { const a = S.acc[i] * S.ckm; if (a > riv[h]) { riv[h] = a; rivPix[h] = i; } }
      if (S.nav[i] && S.stream[i]) nav[h] = 1;
    }
    // fiume: si segue l'acqua dal punto di bacino massimo fino a uscire dalla casella
    const exit = j => {
      let i = rivPix[j], steps = 0; if (i < 0) return null;
      while (S.recv[i] >= 0 && pix[i] == j && steps < 20000) { i = S.recv[i]; steps++; }
      return pix[i] == j ? null : pix[i] >= 0 ? { i: pix[i] } : { ll: [lats[(i / W) | 0], lngs[i % W]] };
    };
    hexes.forEach((h, j) => {
      const t = tot[j] || 1; h.n = tot[j]; h.cnt = cnt.subarray(j * NC, j * NC + NC); h.bridge = brg[j]; h.elev = el[j] / t; h.slope = sl[j] / t;
      h.road = road[j]; h.riv = riv[j]; h.nav = nav[j]; classify(h); h.down = exit(j);
    });
  }
  // abitanti e citta' dentro ogni casella
  function people(S, { hexes, pix }) {
    for (const nd of S.nodes) {
      const h = pix[nd.r * S.W + nd.c]; if (h < 0) continue;
      const x = hexes[h]; x.pop = (x.pop || 0) + nd.pop; if (nd.cls != "town") continue;
      x.town = true; if (!x.townPop || nd.pop > x.townPop) x.townPop = nd.pop;
    }
  }
  // strade: sequenze di caselle lungo i percorsi del motore, centro-centro: [casella, casella, classe]
  function roads(S, { hexes, pix }) {
    const seg = new Map(), W = S.W;
    for (const p of (S.paths || [])) {
      let last = -1;
      for (let k = 0; k < p.p.length; k += 2) {
        const i = p.p[k] * W + p.p[k + 1], h = pix[i]; if (h < 0 || !S.land[i]) { last = -1; continue; }
        if (last >= 0 && h != last) { const key = Math.min(h, last) * 1e7 + Math.max(h, last); seg.set(key, Math.max(seg.get(key) || 0, p.cl || 1)); }
        last = h;
      }
    }
    const out = [...seg].map(([k, c]) => [Math.floor(k / 1e7), k % 1e7, c]);
    // una strada sulla casella anche se il percorso la attraversa solo in parte
    for (const [a, b, c] of out) { if (c > hexes[a].road) hexes[a].road = c; if (c > hexes[b].road) hexes[b].road = c; }
    hexes.forEach(h => { if (h.road >= 2 && h.pace == "lenta") h.pace = "normale"; });
    return out;
  }
  async function hexify(S, A, sel, T, Lwant, live, onProg) {
    let tY = performance.now();
    const breathe = async f => { if (performance.now() - tY < 40) return; onProg(f); await new Promise(r => setTimeout(r, 0)); tY = performance.now(); };
    const { W, H: Hh, cm } = S, { z, px0, py0 } = A.grid, want = Math.max(1, Lwant || 1), lv = {};
    let Lmin = Math.min(sel.L, Math.max(sel.L - 1, want)); while (Lmin > want && pixels(Lmin - 1, cm) >= 6) Lmin--;
    if (pixels(Lmin, cm) < 4) Lmin = sel.L; // area troppo grossolana anche per i figli
    const lats = Float64Array.from({ length: Hh }, (_, r) => D.py2lat(py0 + r + 0.5, z));
    const lngs = Float64Array.from({ length: W }, (_, c) => D.px2lon(px0 + c + 0.5, z));
    lv[Lmin] = await lowest(S, sel, Lmin, lats, lngs, live, breathe);
    for (let L = Lmin + 1; L <= sel.L; L++) lv[L] = parents(lv[L - 1]);
    let eMin = 1e9, eMax = -1e9;
    for (let L = Lmin; L <= sel.L; L++) {
      await breathe(0.6 + 0.4 * (L - Lmin) / (sel.L - Lmin + 1));
      stats(S, lv[L], lats, lngs); people(S, lv[L]); lv[L].roads = roads(S, lv[L]);
      for (const h of lv[L].hexes) { eMin = Math.min(eMin, h.elev); eMax = Math.max(eMax, h.elev); }
    }
    for (let L = Lmin + 1; L <= sel.L; L++) lv[L].pix = null;
    S.slope = null; // servivano solo qui
    return { S, A, T, sel, Lmin, Lsel: sel.L, lv, eMin, eMax };
  }

  Object.assign(HM, { FULL, planZone, mergeBands, applySource, hexify });
})();
