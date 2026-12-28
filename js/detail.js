// HexMaps: le caselle piu' piccole (L1 e L2, 2,56 e 64 m2) su tutta l'area. Si calcolano TUTTE, a blocchi di una casella L4 (15.625 caselle L1), e si
// tengono compatte: un byte l'una, o un numero solo se il blocco e' tutto uguale. I livelli sopra partono da qui (applySource). Il disegno apre solo
// i blocchi in vista.
(function () {
  "use strict";
  const HM = window.HM, { H, D, NC, covOf } = HM;

  // ---------------------------------------------------------------- forme di OpenStreetMap, filtrate
  // Codici: 0-11 le classi di COV; HOUSE abitato solo vicino al nucleo storico del motore; FARM casa rurale (solo su terra aperta);
  // 20+k terra aperta di classe k, solo se il motore non dice bosco o palude
  const HOUSE = 30, FARM = 31, is = (re, v) => re.test(v || "");
  // linee: corsi d'acqua [codice, larghezza in metri], oppure siepi e mura, che si disegnano a parte
  function lineCode(t) {
    const water = { river: 10, stream: 3, brook: 1.5, rivulet: 1.5 }[t.waterway]; if (water) return [7, water];
    if (t.barrier == "hedge" || t.natural == "tree_row") return ["siepe"];
    return t.barrier == "city_wall" || t.historic == "city_walls" || (t.barrier == "wall" && t.historic) ? ["mura"] : null;
  }
  // aree: vale la prima regola che riconosce la forma. null = la forma si ignora
  const AREAS = [
    [t => (t.historic && t.historic != "memorial") || t.amenity == "place_of_worship", 0],
    [t => is(/^(church|chapel|cathedral|basilica|castle|monastery|tower|fort)$/, t.building), 0],
    [t => is(/^(farm|farmhouse|barn|farm_auxiliary|stable|cowshed)$/, t.building), FARM], [t => t.building, HOUSE],
    // v0.19: ghiaccio e sabbia spenti (non dimostrabili per il passato); invasi artificiali fuori; la zona umida OSM e' acqua, come nel motore
    [t => is(/^(glacier|beach|sand|dune)$/, t.natural), null], [t => t.water == "reservoir" || is(/^(reservoir|basin)$/, t.landuse), null],
    [t => is(/^(water|wetland)$/, t.natural) || t.waterway == "riverbank", 7], [t => t.natural == "wood" || t.landuse == "forest", 5],
    [t => is(/^(bare_rock|scree|cliff|shingle)$/, t.natural), 8], [t => is(/^(heath|scrub)$/, t.natural), 24],
    [t => t.natural == "grassland" || is(/^(meadow|grass|village_green|pasture)$/, t.landuse), 23],
    [t => is(/^(vineyard|orchard|olive_grove)$/, t.landuse) || t.leisure == "garden", 22],
    [t => is(/^(farmland|farmyard|allotments)$/, t.landuse), 21], [t => is(/^(residential|retail|commercial|religious)$/, t.landuse), HOUSE]
  ];
  function areaCode(t) { const rule = AREAS.find(([test]) => test(t)); return rule && rule[1] !== null ? [rule[1]] : null; }
  // chi sta sopra quando due forme si coprono: terra aperta, bosco, palude e roccia, case, acqua, luoghi storici e case rurali
  const PRIO = c => c >= 20 && c < 30 ? 1 : c == 5 ? 2 : c == 6 || c == 8 || c == 10 || c == 11 ? 3 : c == HOUSE ? 4 : c == 7 ? 5 : 6;
  // forme in metri della griglia, in ordine di precedenza, col loro riquadro
  function readForms(els) {
    const shapes = [], lines = [];
    for (const e of els || []) {
      const t = e.tags || {}, way = e.type == "way", water = t.waterway && !t.water && t.waterway != "riverbank";
      const rings = way ? (e.geometry ? [e.geometry] : []) : (e.members || []).filter(m => m.geometry && m.role != "inner").map(m => m.geometry);
      for (const g of rings) {
        const a = g[0], z = g[g.length - 1], closed = g.length > 3 && a.lat == z.lat && a.lon == z.lon;
        const line = !closed || (way && !!(water || t.barrier || t.natural == "tree_row")), c = (line ? lineCode : areaCode)(t); if (!c) continue;
        if (typeof c[0] == "string") { lines.push({ k: c[0], ll: g.map(p => [p.lat, p.lon]) }); continue; }
        const s = { code: c[0], w: c[1], line, pts: g.map(p => H.fwd(p.lat, p.lon)), x0: 1e12, x1: -1e12, y0: 1e12, y1: -1e12 }, m = line ? c[1] : 0;
        for (const [x, y] of s.pts) { s.x0 = Math.min(s.x0, x - m); s.x1 = Math.max(s.x1, x + m); s.y0 = Math.min(s.y0, y - m); s.y1 = Math.max(s.y1, y + m); }
        shapes.push(s);
      }
    }
    return { shapes: shapes.sort((a, b) => PRIO(a.code) - PRIO(b.code)), lines };
  }

  // ---------------------------------------------------------------- blocchi
  // caselle L1 di un blocco, nell'ordine dei discendenti: 25 di fila fanno una L2, 625 una L3. Gli scarti dal centro sono uguali per ogni blocco (la
  // griglia e' lineare)
  const OFF = H.descendants(4, 0, 0, 1), NB1 = OFF.length, DX = new Float64Array(NB1), DY = new Float64Array(NB1); let EXT = 0;
  OFF.forEach(([q, r], i) => { [DX[i], DY[i]] = H.toXY(1, q, r); EXT = Math.max(EXT, Math.abs(DX[i]), Math.abs(DY[i])); }); EXT += 5;
  const blocksOf = F => F.Lsel <= 4 ? [H.ancestor(F.Lsel, F.sel.q, F.sel.r, 4)] : H.descendants(F.Lsel, F.sel.q, F.sel.r, 4);
  // la pagina respira tra una fetta e l'altra. MessageChannel e non setTimeout: in una scheda nascosta setTimeout aspetta un secondo ogni volta
  const chan = new MessageChannel(), waiting = []; chan.port1.onmessage = () => waiting.shift()();
  const breathe = () => new Promise(r => { waiting.push(r); chan.port2.postMessage(0); });

  // le forme di un blocco, dipinte su una tela da 75 cm per pixel: colore = codice (rosso) e due controlli (verde e blu) che nessuna mescolanza di due
  // codici rispetta. Fino alla v0.32 il controllo era uno solo, lineare: sui confini tra due forme uscivano classi inventate.
  // Restituisce la funzione che da' il codice sotto un punto (metri dal centro del blocco), o -1
  const G1 = c => (c * 225 + 115) % 256, B1 = c => (c * 151 + 166) % 256;
  const RES = 0.75, SIDE = Math.ceil(2 * EXT / RES), TRY = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [2, 2], [-2, -2]];
  function formPainter(shapes) {
    if (!shapes.length) return () => null;
    const cv = new OffscreenCanvas(SIDE, SIDE);
    const x = cv.getContext("2d", { willReadFrequently: true }); x.lineCap = x.lineJoin = "round";
    return (cx, cy) => {
      const x0 = cx - EXT, y1 = cy + EXT, mine = shapes.filter(s => s.x1 >= x0 && s.x0 <= cx + EXT && s.y1 >= cy - EXT && s.y0 <= y1); if (!mine.length) return null;
      x.clearRect(0, 0, SIDE, SIDE);
      for (const s of mine) {
        x.fillStyle = x.strokeStyle = `rgb(${s.code},${G1(s.code)},${B1(s.code)})`; x.beginPath();
        s.pts.forEach(([a, b], j) => { if (j) x.lineTo((a - x0) / RES, (y1 - b) / RES); else x.moveTo((a - x0) / RES, (y1 - b) / RES); });
        if (s.line) { x.lineWidth = s.w / RES; x.stroke(); } else x.fill();
      }
      const img = x.getImageData(0, 0, SIDE, SIDE).data;
      return (dx, dy) => {
        const a = (cx + dx - x0) / RES, b = (y1 - cy - dy) / RES;
        for (const [tx, ty] of TRY) {
          const px = Math.round(a + tx), py = Math.round(b + ty); if (px < 0 || py < 0 || px >= SIDE || py >= SIDE) continue;
          const o = (py * SIDE + px) * 4; if (img[o + 3] < 250) return -1;
          const c = img[o]; if (img[o + 1] == G1(c) && img[o + 2] == B1(c)) return c;
        }
        return -1;
      };
    };
  }
  // una cella del rilievo e' vicina al nucleo abitato del motore (200 m)? Le risposte si ricordano
  function nearBuilt(S) {
    const { W, H: Hh, built } = S, R = Math.ceil(200 / S.cm), seen = new Uint8Array(W * Hh); // 0 = non ancora guardata, 1 = no, 2 = si'
    const look = i => {
      const r0 = (i / W) | 0, c0 = i % W;
      for (let r = Math.max(0, r0 - R); r <= Math.min(Hh - 1, r0 + R); r++)
        for (let c = Math.max(0, c0 - R); c <= Math.min(W - 1, c0 + R); c++) if (built[r * W + c]) return 2;
      return 1;
    };
    return i => (seen[i] = seen[i] || look(i)) == 2;
  }
  // la classe del motore in un punto (px, py in celle del rilievo), tra le 4 celle vicine: bordi morbidi invece di quadrati
  const w = new Float64Array(NC);
  function softClass(cov, W, Hh, px, py) {
    const u = px - 0.5, v = py - 0.5, c0 = Math.min(W - 1, Math.max(0, Math.floor(u))), r0 = Math.min(Hh - 1, Math.max(0, Math.floor(v)));
    const c1 = Math.min(W - 1, c0 + 1), r1 = Math.min(Hh - 1, r0 + 1), a = cov[r0 * W + c0], b = cov[r0 * W + c1], c = cov[r1 * W + c0], d = cov[r1 * W + c1];
    if (a == b && a == c && a == d) return a;
    const tx = u - Math.floor(u), ty = v - Math.floor(v); let cl = a; w[a] = w[b] = w[c] = w[d] = 0;
    w[a] += (1 - tx) * (1 - ty); w[b] += tx * (1 - ty); w[c] += (1 - tx) * ty; w[d] += tx * ty;
    if (w[b] > w[cl]) cl = b;
    if (w[c] > w[cl]) cl = c;
    if (w[d] > w[cl]) cl = d;
    return cl;
  }
  // la forma di OpenStreetMap corregge la classe del motore cl
  function applyCode(code, cl, near) {
    if (cl == 9 && HexWorld.world) return cl; // dove il mare e' salito le case di oggi sono sott'acqua
    if (code < 20) return code;
    if (code == HOUSE) return near() ? 0 : cl;
    if (code == FARM) return cl >= 1 && cl <= 4 ? 0 : cl;
    return cl == 5 || cl == 6 ? cl : code - 20;
  }
  // riempie tutta la zona di F (la fascia piu' fine: motore e rilievo). els = forme OSM (null: solo le regole)
  async function fillFine(F, els, onProg) {
    const S = F.S, W = S.W, Hh = S.H, g = F.A.grid, cov = Uint8Array.from({ length: W * Hh }, (_, i) => covOf(S, i)), list = blocksOf(F), blocks = new Map();
    const { shapes, lines } = readForms(els), formsAt = formPainter(shapes), near = nearBuilt(S), out = new Uint8Array(NB1); let tY = performance.now(), hit = 0;
    const pix = (a, b) => { const [la, lo] = H.inv(a, b); return [D.lon2px(lo, g.z) - g.px0, D.lat2py(la, g.z) - g.py0]; }; // metri della griglia -> celle del rilievo
    for (let k = 0; k < list.length; k++) {
      const [q, r] = list[k], [cx, cy] = H.toXY(4, q, r), codeAt = formsAt(cx, cy), cnt = new Uint16Array(25 * NC); let same = true;
      // su 200 m il passaggio dai metri alle celle e' lineare
      const [fx, fy] = pix(cx, cy), [ex, ey] = pix(cx + 100, cy), [nx, ny] = pix(cx, cy + 100);
      const ax = (ex - fx) / 100, ay = (ey - fy) / 100, bx = (nx - fx) / 100, by = (ny - fy) / 100;
      for (let i = 0; i < NB1; i++) {
        const px = fx + DX[i] * ax + DY[i] * bx, py = fy + DX[i] * ay + DY[i] * by, code = codeAt ? codeAt(DX[i], DY[i]) : -1;
        let cl = softClass(cov, W, Hh, px, py);
        if (code >= 0) {
          hit++;
          cl = applyCode(code, cl, () => near(Math.min(Hh - 1, Math.max(0, Math.floor(py))) * W + Math.min(W - 1, Math.max(0, Math.floor(px)))));
        }
        out[i] = cl; if (cl != out[0]) same = false;
        cnt[((i / 625) | 0) * NC + cl]++;
      }
      blocks.set(H.key(q, r), { q, r, c1: same ? out[0] : out.slice(), cnt });
      if (performance.now() - tY > 40) { onProg(k / list.length); await breathe(); tY = performance.now(); }
    }
    const n = list.length * NB1; return { blocks, lines, n, osm: els ? els.length : 0, hit: hit / n, open: new Map(), openN: 0 };
  }

  // ---------------------------------------------------------------- lettura dei blocchi
  // quote di copertura di una casella L3 o L4 contate sulle sue caselle L1 (null se fuori dalla zona)
  function fineCount(R, L, q, r) {
    if (!R.fill || L < 3 || L > 4) return null;
    const [a, b] = H.ancestor(L, q, r, 4), k = R.fill.blocks.get(H.key(a, b)), out = new Array(NC).fill(0); if (!k) return null;
    if (L == 4) { for (let i = 0; i < k.cnt.length; i++) out[i % NC] += k.cnt[i] / NB1; return out; }
    const j = H.children(a, b).findIndex(c => c[0] == q && c[1] == r); return out.map((_, c) => k.cnt[j * NC + c] / 625);
  }
  // le caselle di un blocco a un livello (1, 2 o 3), aperte solo quando servono; oltre 300.000 aperte si chiudono le piu' vecchie
  const ONE = Array.from({ length: NC }, (_, k) => { const a = new Float32Array(NC); a[k] = 1; return a; });
  function openBlock(R, q4, r4, L) {
    const f = R.fill, b = f && f.blocks.get(H.key(q4, r4)); if (!b) return null;
    const id = L * 8796093022208 + H.key(q4, r4), old = f.open.get(id); if (old) { f.open.delete(id); f.open.set(id, old); return old; }
    const step = 25 ** (L - 1), at = i => typeof b.c1 == "number" ? b.c1 : b.c1[i], hexes = [], idx = new Map(), k = 5 ** (4 - L), lvd = { hexes, idx };
    H.descendants(4, 0, 0, L).forEach(([dq, dr], i) => {
      const h = { q: q4 * k + dq, r: r4 * k + dr, n: 1 }; idx.set(H.key(h.q, h.r), i); hexes.push(h); if (L == 1) { h.cov = at(i); h.cnt = ONE[h.cov]; return; }
      h.cnt = new Float32Array(NC); for (let j = i * step; j < (i + 1) * step; j++) h.cnt[at(j)] += 1 / step;
      let m = 1; for (let c = 1; c < NC; c++) if (h.cnt[c] > h.cnt[m]) m = c;
      h.cov = h.cnt[0] >= 0.4 ? 0 : m;
    });
    f.open.set(id, lvd); f.openN += hexes.length;
    for (const [i, o] of f.open) { if (f.openN < 300000 || o === lvd) break; f.open.delete(i); f.openN -= o.hexes.length; }
    return lvd;
  }
  // le forme di OpenStreetMap di tutta la zona, in una domanda sola
  const zoneForms = b => { const m = 0.0015; return D.fine(b.S - m, b.W - m, b.N + m, b.E + m).catch(() => null); };
  Object.assign(HM, { fillFine, fineCount, openBlock, zoneForms });
})();
