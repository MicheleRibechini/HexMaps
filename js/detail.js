// HexMaps: le caselle piu' piccole (L1 e L2, 2,56 e 64 m2) su tutta l'area. Si calcolano TUTTE, a blocchi di una casella L4 (15.625 caselle L1), e si tengono compatte: un byte l'una,
// o un numero solo se il blocco e' tutto uguale. I livelli sopra partono da qui (applySource). Il disegno apre solo i blocchi in vista.
(function () {
  "use strict";
  const HM = window.HM, { H, D, NC, covOf } = HM;
  // ---------------------------------------------------------------- forme di OpenStreetMap, filtrate
  // codici: 0-11 le classi di COV; 30 abitato solo vicino al nucleo storico del motore; 31 casa rurale (solo su terra aperta); 20+k aperto, solo se il motore non dice bosco o palude
  function osmCode(t, isLine) {
    if (isLine) { const w = t.waterway; if (w == "river") return [7, 10]; if (w == "stream") return [7, 3]; if (w == "brook" || w == "rivulet") return [7, 1.5];
      if (t.barrier == "hedge" || t.natural == "tree_row") return ["siepe"]; if (t.barrier == "city_wall" || t.historic == "city_walls" || t.barrier == "wall" && t.historic) return ["mura"]; return null; }
    if (t.historic && t.historic != "memorial" || t.amenity == "place_of_worship" || /^(church|chapel|cathedral|basilica|castle|monastery|tower|fort)$/.test(t.building || "")) return [0];
    if (t.building) return /^(farm|farmhouse|barn|farm_auxiliary|stable|cowshed)$/.test(t.building) ? [31] : [30];
    // v0.19: ghiaccio e sabbia spenti (non dimostrabili per il passato); la zona umida OSM e' acqua, come nel motore
    if (t.natural == "glacier" || /^(beach|sand|dune)$/.test(t.natural || "")) return null;
    if (t.water == "reservoir" || t.landuse == "reservoir" || t.landuse == "basin") return null; // invasi artificiali: fuori
    if (t.natural == "water" || t.waterway == "riverbank") return [7];
    if (t.natural == "wetland") return [7];
    if (t.natural == "wood" || t.landuse == "forest") return [5];
    if (/^(bare_rock|scree|cliff|shingle)$/.test(t.natural || "")) return [8];
    if (/^(heath|scrub)$/.test(t.natural || "")) return [24];
    if (t.natural == "grassland" || /^(meadow|grass|village_green|pasture)$/.test(t.landuse || "")) return [23];
    if (/^(vineyard|orchard|olive_grove)$/.test(t.landuse || "") || t.leisure == "garden") return [22];
    if (/^(farmland|farmyard|allotments)$/.test(t.landuse || "")) return [21];
    if (/^(residential|retail|commercial|religious)$/.test(t.landuse || "")) return [30];
    return null;
  }
  const PRIO = c => c >= 20 && c < 30 ? 1 : c == 5 ? 2 : c == 6 || c == 8 || c == 10 || c == 11 ? 3 : c == 30 ? 4 : c == 7 ? 5 : 6;
  // caselle L1 di un blocco, nell'ordine dei discendenti: 25 di fila fanno una L2, 625 una L3. Gli scarti dal centro sono uguali per ogni blocco (la griglia e' lineare)
  const OFF = H.descendants(4, 0, 0, 1), NB1 = OFF.length, DX = new Float64Array(NB1), DY = new Float64Array(NB1); let EXT = 0;
  OFF.forEach(([q, r], i) => { [DX[i], DY[i]] = H.toXY(1, q, r); EXT = Math.max(EXT, Math.abs(DX[i]), Math.abs(DY[i])); }); EXT += 5;
  const RES = 0.75, SIDE = Math.ceil(2 * EXT / RES); // tela delle forme: 75 cm per pixel, colore = codice, con controllo per scartare i bordi sfumati
  // la pagina respira tra una fetta e l'altra. MessageChannel e non setTimeout: in una scheda nascosta setTimeout aspetta un secondo ogni volta
  const chan = new MessageChannel(), waiting = []; chan.port1.onmessage = () => waiting.shift()(); const breathe = () => new Promise(r => { waiting.push(r); chan.port2.postMessage(0); });

  // forme OSM in metri della griglia, in ordine di precedenza, col loro riquadro
  function readForms(els) { const shapes = [], lines = [];
    for (const e of els || []) { const t = e.tags || {};
      const rings = e.type == "way" ? (e.geometry ? [e.geometry] : []) : (e.members || []).filter(m => m.geometry && m.role != "inner").map(m => m.geometry);
      for (const g of rings) { const closed = g.length > 3 && g[0].lat == g[g.length - 1].lat && g[0].lon == g[g.length - 1].lon, isLine = !closed || (e.type == "way" && (t.waterway && !t.water && t.waterway != "riverbank" || t.barrier || t.natural == "tree_row"));
        const c = osmCode(t, isLine); if (!c) continue;
        if (isLine && typeof c[0] == "string") { lines.push({ k: c[0], ll: g.map(p => [p.lat, p.lon]) }); continue; }
        const s = { code: c[0], w: c[1], line: isLine, pts: g.map(p => H.fwd(p.lat, p.lon)), x0: 1e12, x1: -1e12, y0: 1e12, y1: -1e12 }, m = isLine ? c[1] : 0;
        for (const [a, b] of s.pts) { s.x0 = Math.min(s.x0, a - m); s.x1 = Math.max(s.x1, a + m); s.y0 = Math.min(s.y0, b - m); s.y1 = Math.max(s.y1, b + m); } shapes.push(s); } }
    shapes.sort((a, b) => PRIO(a.code) - PRIO(b.code)); return { shapes, lines }; }
  const blocksOf = F => F.Lsel <= 4 ? [H.ancestor(F.Lsel, F.sel.q, F.sel.r, 4)] : H.descendants(F.Lsel, F.sel.q, F.sel.r, 4);

  // riempie tutta la zona di F (la fascia piu' fine: motore e rilievo). els = forme OSM (null: solo le regole)
  async function fillFine(F, els, onProg) {
    const S = F.S, W = S.W, Hh = S.H, g = F.A.grid, cov = new Uint8Array(W * Hh), list = blocksOf(F), blocks = new Map(), { shapes, lines } = readForms(els); let tY = performance.now(), hit = 0;
    for (let i = 0; i < cov.length; i++) cov[i] = covOf(S, i);
    // vicinanza al nucleo abitato del motore (200 m): 0 = non ancora guardato
    const near = Math.ceil(200 / S.cm), core = shapes.length ? new Uint8Array(W * Hh) : null, nearCore = i => { if (core[i]) return core[i] == 2; const r0 = (i / W) | 0, c0 = i % W; let ok = false;
      for (let r = Math.max(0, r0 - near); r <= Math.min(Hh - 1, r0 + near) && !ok; r++) for (let c = Math.max(0, c0 - near); c <= Math.min(W - 1, c0 + near); c++) if (S.built[r * W + c]) { ok = true; break; }
      core[i] = ok ? 2 : 1; return ok; };
    let x = null; if (shapes.length) { const cv = document.createElement("canvas"); cv.width = cv.height = SIDE; x = cv.getContext("2d", { willReadFrequently: true }); x.lineCap = x.lineJoin = "round"; }
    const w = new Float64Array(NC), out = new Uint8Array(NB1), pix = (a, b) => { const [la, lo] = H.inv(a, b); return [D.lon2px(lo, g.z) - g.px0, D.lat2py(la, g.z) - g.py0]; };
    for (let k = 0; k < list.length; k++) { const [q, r] = list[k], [cx, cy] = H.toXY(4, q, r), x0 = cx - EXT, y1 = cy + EXT;
      const mine = shapes.filter(s => s.x1 >= x0 && s.x0 <= cx + EXT && s.y1 >= cy - EXT && s.y0 <= y1); let img = null;
      if (mine.length) { x.clearRect(0, 0, SIDE, SIDE);
        for (const s of mine) { const col = `rgb(${s.code},${255 - s.code},77)`; x.beginPath(); s.pts.forEach(([a, b], j) => j ? x.lineTo((a - x0) / RES, (y1 - b) / RES) : x.moveTo((a - x0) / RES, (y1 - b) / RES));
          if (s.line) { x.lineWidth = s.w / RES; x.strokeStyle = col; x.stroke(); } else { x.fillStyle = col; x.fill(); } }
        img = x.getImageData(0, 0, SIDE, SIDE).data; }
      const codeAt = (a, b) => { for (let t = 0; t < 7; t++) { const px = Math.round(a + TRY[t][0]), py = Math.round(b + TRY[t][1]); if (px < 0 || py < 0 || px >= SIDE || py >= SIDE) continue;
        const o = (py * SIDE + px) * 4; if (img[o + 3] < 250) return -1; if (img[o + 2] == 77 && img[o] + img[o + 1] == 255) return img[o]; } return -1; };
      // dai metri della griglia alle celle del rilievo: su 200 m il passaggio e' lineare
      const [fx, fy] = pix(cx, cy), [ex, ey] = pix(cx + 100, cy), [nx, ny] = pix(cx, cy + 100), ax = (ex - fx) / 100, ay = (ey - fy) / 100, bx = (nx - fx) / 100, by = (ny - fy) / 100, cnt = new Uint16Array(25 * NC); let same = true;
      for (let i = 0; i < NB1; i++) { const px = fx + DX[i] * ax + DY[i] * bx, py = fy + DX[i] * ay + DY[i] * by, at = Math.min(Hh - 1, Math.max(0, Math.floor(py))) * W + Math.min(W - 1, Math.max(0, Math.floor(px)));
        // la classe del motore tra le 4 celle vicine (bordi morbidi invece di quadrati)
        const u = px - 0.5, v = py - 0.5, c0 = Math.min(W - 1, Math.max(0, Math.floor(u))), r0 = Math.min(Hh - 1, Math.max(0, Math.floor(v))), c1 = Math.min(W - 1, c0 + 1), r1 = Math.min(Hh - 1, r0 + 1), a = cov[r0 * W + c0], b = cov[r0 * W + c1], c = cov[r1 * W + c0], d = cov[r1 * W + c1]; let cl = a;
        if (a != b || a != c || a != d) { const tx = u - Math.floor(u), ty = v - Math.floor(v); w[a] = w[b] = w[c] = w[d] = 0; w[a] += (1 - tx) * (1 - ty); w[b] += tx * (1 - ty); w[c] += (1 - tx) * ty; w[d] += tx * ty; if (w[b] > w[cl]) cl = b; if (w[c] > w[cl]) cl = c; if (w[d] > w[cl]) cl = d; }
        if (img) { const code = codeAt((cx + DX[i] - x0) / RES, (y1 - cy - DY[i]) / RES); if (code >= 0) { hit++;
          if (code < 20) cl = code; else if (code == 30) cl = nearCore(at) ? 0 : cl; else if (code == 31) cl = cl >= 1 && cl <= 4 ? 0 : cl; else cl = cl == 5 || cl == 6 ? cl : code - 20; } }
        out[i] = cl; if (cl != out[0]) same = false; cnt[((i / 625) | 0) * NC + cl]++; }
      blocks.set(H.key(q, r), { q, r, c1: same ? out[0] : out.slice(), cnt });
      if (performance.now() - tY > 40) { onProg(k / list.length); await breathe(); tY = performance.now(); } }
    return { blocks, lines, n: list.length * NB1, osm: els ? els.length : 0, hit: hit / (list.length * NB1), open: new Map(), openN: 0 }; }
  const TRY = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [2, 2], [-2, -2]];

  // quote di copertura di una casella L3 o L4 contate sulle sue caselle L1 (null se fuori dalla zona)
  function fineCount(R, L, q, r) { if (!R.fill || L < 3 || L > 4) return null; const [a, b] = H.ancestor(L, q, r, 4), k = R.fill.blocks.get(H.key(a, b)); if (!k) return null;
    const out = new Array(NC).fill(0); if (L == 4) { for (let i = 0; i < k.cnt.length; i++) out[i % NC] += k.cnt[i] / NB1; return out; }
    const j = H.children(a, b).findIndex(c => c[0] == q && c[1] == r); for (let c = 0; c < NC; c++) out[c] = k.cnt[j * NC + c] / 625; return out; }
  // le caselle di un blocco a un livello (1, 2 o 3), aperte solo quando servono; oltre 300.000 aperte si chiudono le piu' vecchie
  const ONE = Array.from({ length: NC }, (_, k) => { const a = new Float32Array(NC); a[k] = 1; return a; });
  function openBlock(R, q4, r4, L) { const f = R.fill, b = f && f.blocks.get(H.key(q4, r4)); if (!b) return null; const id = L * 8796093022208 + H.key(q4, r4); let lvd = f.open.get(id);
    if (lvd) { f.open.delete(id); f.open.set(id, lvd); return lvd; }
    const step = 25 ** (L - 1), at = i => typeof b.c1 == "number" ? b.c1 : b.c1[i], hexes = [], idx = new Map(), k = 5 ** (4 - L); let cells = [[0, 0]]; for (let l = 4; l > L; l--) cells = cells.flatMap(c => H.children(c[0], c[1]));
    cells.forEach(([dq, dr], i) => { const h = { q: q4 * k + dq, r: r4 * k + dr, n: 1 }; if (L == 1) { h.cov = at(i); h.cnt = ONE[h.cov]; }
      else { h.cnt = new Float32Array(NC); for (let j = i * step; j < (i + 1) * step; j++) h.cnt[at(j)] += 1 / step; let m = 1; for (let c = 1; c < NC; c++) if (h.cnt[c] > h.cnt[m]) m = c; h.cov = h.cnt[0] >= 0.4 ? 0 : m; }
      idx.set(H.key(h.q, h.r), i); hexes.push(h); });
    lvd = { hexes, idx }; f.open.set(id, lvd); f.openN += hexes.length; for (const [i, o] of f.open) { if (f.openN < 300000 || o === lvd) break; f.open.delete(i); f.openN -= o.hexes.length; }
    return lvd; }
  // le forme di OpenStreetMap di tutta la zona, in una domanda sola
  const zoneForms = b => { const m = 0.0015; return D.fine(b.S - m, b.W - m, b.N + m, b.E + m).catch(() => null); };
  Object.assign(HM, { fillFine, fineCount, openBlock, zoneForms });
})();
