// HexMaps: disegno della mappa a esagoni.
// Le FORME (caselle, simboli, acqua, campi, fiumi, strade, pendenze, corrente, abitati) sono descritte una volta sola, qui; due «pennelli»
// le dipingono: canvasMedium (lo schermo) e svgMedium (l'export). Un'icona nuova o cambiata appare quindi in tutti e due.
// Il pennello porta con se' solo lo spazio (pixel dello schermo oppure metri della griglia); misure e colori stanno nelle forme, in frazioni della casella.
// Restano solo sul canvas, perche' dipendono dallo schermo: griglia, sagoma del mouse, bordi delle caselle, pallini, dettaglio fine, percorso.
(function () {
  "use strict";
  const HM = window.HM, { H, $, st, map, geo, border, visible, P, frameOff, PC, onScreen, pathHex, yHex, halfHex, regionMask, hexPts, viewPad, curLevel, resLevel, mpp, COV, TER, PACE, isWater, settle } = HM;

  // ---------------------------------------------------------------- tavolozze: la quota dice il colore
  // ---- stile B (prova A/B): il colore dice la quota (scala assoluta), le icone dicono cosa c'e' sopra; l'acqua resta azzurra
  const HYPSO_SETS = {
    attuale: [[0, [120, 170, 110]], [100, [160, 195, 120]], [250, [205, 215, 140]], [500, [225, 205, 150]], [800, [205, 170, 125]], [1200, [175, 135, 105]], [1800, [200, 190, 185]], [2500, [245, 245, 245]]],
    classica: [[0, [176, 216, 224]], [50, [150, 200, 160]], [200, [120, 180, 110]], [400, [195, 210, 120]], [700, [230, 200, 120]], [1100, [195, 145, 85]], [1700, [140, 95, 60]], [2500, [235, 232, 228]]],
    // seppia: stessa regola delle altre tavolozze (colore = quota). Dal giallo carta (0 m, il minimo: non bianco) al marrone inchiostro desaturato (2500 m).
    // Rosso e verde scendono insieme a ogni passo: si legge anche con il filtro luce blu all'80-90%, che toglie quasi tutto il blu
    seppia: [[0, [238, 221, 163]], [100, [218, 198, 141]], [250, [196, 172, 118]], [450, [170, 143, 96]], [700, [141, 113, 75]], [1100, [110, 86, 57]], [1700, [76, 59, 40]], [2500, [44, 34, 25]]]
  };
  let HYPSO = HYPSO_SETS.attuale;
  // tavolozze per tema: una regola sola per tutte (anche la seppia): col tema scuro le tinte scendono del 20% di luminosita'
  // SEPPIA (v0.21): tutta la mappa a esagoni in un solo colore, toni seppia. La quota usa la tavolozza seppia; tutto il resto (acqua, fiumi,
  // icone, strade, pendenze, abitati) passa per lo stesso filtro: luminosita' → rampa dal marrone inchiostro al giallo carta (gli estremi della tavolozza)
  const SEPIA = [[44, 34, 25], [92, 72, 48], [141, 113, 75], [190, 163, 112], [238, 221, 163]];
  const SEPIA_LUT = (() => { const o = new Uint8ClampedArray(256 * 3); for (let v = 0; v < 256; v++) { const t = v / 255 * 4, k = Math.min(3, Math.floor(t)), f = t - k;
    for (let c = 0; c < 3; c++) o[v * 3 + c] = Math.round(SEPIA[k][c] + (SEPIA[k + 1][c] - SEPIA[k][c]) * f); } return o; })();
  function inkCanvas(cv) { const x = cv.getContext("2d"), im = x.getImageData(0, 0, cv.width, cv.height), d = im.data;
    for (let i = 0; i < d.length; i += 4) { const v = Math.max(0, Math.min(255, Math.round(0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]))) * 3; d[i] = SEPIA_LUT[v]; d[i + 1] = SEPIA_LUT[v + 1]; d[i + 2] = SEPIA_LUT[v + 2]; }
    x.putImageData(im, 0, 0); return cv; }
  const INK_DEFS = `<filter id="ink" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values="0.2126 0.7152 0.0722 0 0 0.2126 0.7152 0.0722 0 0 0.2126 0.7152 0.0722 0 0 0 0 0 1 0"/><feComponentTransfer>${["R", "G", "B"].map((n, c) => `<feFunc${n} type="table" tableValues="${SEPIA.map(s => (s[c] / 255).toFixed(3)).join(" ")}"/>`).join("")}</feComponentTransfer></filter>`;
  document.body.insertAdjacentHTML("beforeend", `<svg width="0" height="0" style="position:absolute" aria-hidden="true">${INK_DEFS}</svg>`);
  // tavolozza scelta (Naturale, Classica, Seppia); col tema scuro le tinte scendono del 20% di luminosita'. Una regola sola per tutte
  function setPalette(name, dark) { const base = HYPSO_SETS[name]; HYPSO = dark ? base.map(([e, c]) => [e, c.map(x => Math.round(x * 0.8))]) : base; }
  const rgb = c => `rgb(${c.join(",")})`;
  function hypso(e) { if (e <= HYPSO[0][0]) return HYPSO[0][1]; for (let k = 1; k < HYPSO.length; k++) if (e < HYPSO[k][0]) { const [e0, a] = HYPSO[k - 1], [e1, b] = HYPSO[k], t = (e - e0) / (e1 - e0); return a.map((v, i) => Math.round(v + (b[i] - v) * t)); } return HYPSO[HYPSO.length - 1][1]; }
  // acqua: il colore resta quello della quota (il mare, che quota non ha, un grigio azzurro chiaro); sopra va il tratteggio blu
  function hexColorB(h) { const t = h.n || 1; if (h.cnt[9] / t >= 0.5) return "#dde7ee";
    return rgb(hypso(h.elev)); }
  function hexColor(h, L) {
    if (st.style == "B" && st.view == "cov") return hexColorB(h);
    if (st.view == "pace") return PACE[h.pace][2];
    if (st.view == "elev") { const R = st.res, t = Math.max(0, Math.min(1, (h.elev - R.eMin) / Math.max(1, R.eMax - R.eMin))); const c = [[46, 110, 80], [200, 200, 140], [170, 120, 80], [245, 245, 245]], k = Math.min(2, Math.floor(t * 3)), f = t * 3 - k; return `rgb(${c[k].map((v, i) => Math.round(v + (c[k + 1][i] - v) * f)).join(",")})`; }
    if (st.view == "ter") return TER[h.ter][1];
    return COV[h.cov][1];
  }
  const hexColorD = (h, L) => { if (st.style != "B") return COV[h.cov][1]; if (h.cov == 9) return "#dde7ee";
    if (h.elev === undefined) { const R = st.res, Lm = R.Lmin, [q, r] = L < Lm ? H.ancestor(L, h.q, h.r, Lm) : [h.q, h.r], i = R.lv[Lm].idx.get(H.key(q, r)); h.elev = i === undefined ? 0 : R.lv[Lm].hexes[i].elev; }
    return rgb(hypso(h.elev)); };

  // ================================================================ FORME (descritte una volta, per tutti i pennelli)
  // Un percorso e' una lista di comandi: ["M",x,y] ["L",x,y] ["Q",cx,cy,x,y] ["O",x,y,r] (cerchio) ["R",x,y,larg,alt] ["Z"]; lo stile e' {fill, stroke, w, dash, cap, join}.
  // UN SOLO METRO: LA CASELLA (v0.23). Ogni misura e' una frazione della distanza tra due centri (M.cell): simboli, righe dell'acqua e dei campi, fiumi,
  // strade, pendenze. Lo zoom ingrandisce tutto insieme e il rapporto con la casella non cambia mai.
  // SIMBOLI: disegnati in un cerchio di raggio 1, che nella casella e' il cerchio inscritto meno un margine del 14%; toccano il cerchio e hanno aree simili
  const FIT = 0.43, ICON_MIN = 12; // raggio del simbolo / casella (0,5 = cerchio inscritto); sotto i 12 px per casella il simbolo diventa un pallino
  const O = (x, y, r) => ["O", x, y, r];
  const poly = (c, y, s, pts) => pts.map(([a, b], i) => [i ? "L" : "M", c + a * s, y + b * s]).concat([["Z"]]);
  // PATTERN (acqua e campi): righe che passano da una casella all'altra senza salti, perche' i passi dividono il reticolo degli esagoni:
  // colonne a 1 casella, file a 0,866, sfalsate di mezza. Un colore solo, un tratto solo per tutte le caselle
  const ROW = Math.sqrt(3) / 8; // passo delle righe: un quarto della distanza tra due file di caselle
  const WATER = { col: "#1f5a9e", w: 0.045, amp: 0.032, per: 0.25 }, FIELD = { col: "#b0660f", w: 0.034, an: [Math.PI / 3, -Math.PI / 3], sp: ROW };
  function waterCmds(d, [cx, cy], out) { const R = d / Math.sqrt(3), q = WATER.per * d / 2;
    for (let k = -2; k <= 2; k++) { const y = k * ROW * d, hw = Math.abs(y) <= R / 2 ? d / 2 : (R - Math.abs(y)) * Math.sqrt(3), z = x => cy + y + WATER.amp * d * (1 - 2 * Math.abs(((x / q) % 2 + 2) % 2 - 1));
      out.push(["M", cx - hw, z(-hw)]); for (let j = Math.floor(-hw / q) + 1; j * q < hw; j++) out.push(["L", cx + j * q, z(j * q)]); out.push(["L", cx + hw, z(hw)]); } }
  // righe parallele (angolo an, passo sp) tagliate sul contorno convesso pts; la riga 0 passa per il centro della casella
  function lineCmds(pts, [cx, cy], an, sp, out) { const nx = -Math.sin(an), ny = Math.cos(an), pr = pts.map(([a, b]) => (a - cx) * nx + (b - cy) * ny), lo = Math.min(...pr), hi = Math.max(...pr);
    for (let k = Math.ceil(lo / sp + 1e-6); k * sp < hi - sp * 1e-6; k++) { const v = k * sp, hit = [];
      for (let i = 0; i < pts.length; i++) { const j = (i + 1) % pts.length; if ((pr[i] < v) == (pr[j] < v)) continue; const t = (v - pr[i]) / (pr[j] - pr[i]); hit.push([pts[i][0] + (pts[j][0] - pts[i][0]) * t, pts[i][1] + (pts[j][1] - pts[i][1]) * t]); }
      if (hit.length == 2) out.push(["M", ...hit[0]], ["L", ...hit[1]]); } }
  // abitati: stessa taglia, forme diverse. Citta' = torre tra due case; Villaggio = una casa
  const TOWN = [[-.84, .54], [-.84, -.02], [-.57, -.3], [-.3, -.02], [-.3, -.5], [0, -1], [.3, -.5], [.3, -.02], [.57, -.3], [.84, -.02], [.84, .54]], HOUSE = [[-.66, .7], [-.66, -.14], [0, -.92], [.66, -.14], [.66, .7]];
  const house = (M, c, y, s, town) => M.path(poly(c, y, s, town ? TOWN : HOUSE), { fill: town ? "#8e1f17" : "#6e2a2a", stroke: "#fff", w: s * .1, join: "round" });
  // icone per classe di copertura (una funzione per classe). Firma: (pennello, x, y, raggio del cerchio)
  const GLYPH = {
    0: (M, c, y, s) => house(M, c, y, s, false),
    // frutteto: chioma tonda con i frutti
    2: (M, c, y, s) => { M.path([["R", c - s * .1, y + s * .2, s * .2, s * .76]], { fill: "#5b3a1e" }); M.path([O(c, y - s * .3, s * .66)], { fill: "#4f8a2e" });
      M.path([[-.3, -.48], [.3, -.28], [-.06, -.02], [.1, -.68]].map(([a, b]) => O(c + a * s, y + b * s, s * .12)), { fill: "#c0392b" }); },
    // prato: tre ciuffi
    3: (M, c, y, s) => M.path([[-.5, .62], [.5, .62], [0, -.14]].flatMap(([a, b]) => [["M", c + (a - .32) * s, y + (b - .5) * s], ["L", c + a * s, y + b * s], ["L", c + (a + .32) * s, y + (b - .5) * s], ["M", c + a * s, y + b * s], ["L", c + a * s, y + (b - .72) * s]]), { stroke: "#3f7a22", w: s * .13, cap: "round", join: "round" }),
    // landa: cespugli sparsi
    4: (M, c, y, s) => M.path([[0, 0], [0, -.74], [.64, -.37], [.64, .37], [0, .74], [-.64, .37], [-.64, -.37]].map(([a, b], i) => O(c + a * s, y + b * s, s * (i % 2 ? .24 : .17))), { fill: "#7d5a3c" }),
    // bosco: triangolo in piedi
    5: (M, c, y, s) => M.path(poly(c, y, s, [[0, -1], [.64, .77], [-.64, .77]]), { fill: "#1f5a2c" }),
    // roccia: semicerchio, come una collinetta
    8: (M, c, y, s) => { const q = .92, b = .42, n = 24; M.path(poly(c, y, s, Array.from({ length: n + 1 }, (_, i) => [-q * Math.cos(Math.PI * i / n), b - q * Math.sin(Math.PI * i / n)])), { fill: "#666" }); }
  };
  const ekey = (a, b) => a < b ? a + "," + b : b + "," + a;

  // ---------------------------------------------------------------- scene: cosa si disegna e dove (uguale per canvas e SVG)
  // caselle: un riempimento per colore
  function paintFills(M, L, hs) { const groups = new Map();
    for (const h of hs) { const c = hexColor(h, L); (groups.get(c) || groups.set(c, []).get(c)).push(h); }
    for (const [c, list] of groups) M.fill(L, list, c); }
  // acqua: righe blu a zigzag sopra il colore della quota (solo nello stile Quota); da lontano, dove le righe non si leggono, una velatura dello stesso blu
  function waterFill(M, L, hs) { if (!hs.length) return; const d = M.cell(L); if (M.px(L) < 7) { M.fill(L, hs, "rgba(31,90,158,.24)"); return; }
    const out = []; for (const h of hs) waterCmds(d, M.center(L, h.q, h.r), out); M.path(out, { stroke: WATER.col, w: WATER.w * d }); }
  function paintWater(M, L, hs) { if (st.style == "B" && st.view == "cov") waterFill(M, L, hs.filter(isWater)); }
  // campi: tratteggio incrociato color ocra, un colore solo
  function fieldFill(M, L, hs) { const d = M.cell(L), out = []; for (const h of hs) { const pts = M.hexPts(L, h.q, h.r); if (!pts) continue; const c = M.center(L, h.q, h.r); for (const an of FIELD.an) lineCmds(pts, c, an, FIELD.sp * d, out); }
    if (out.length) M.path(out, { stroke: FIELD.col, w: FIELD.w * d }); }
  // icone: una per casella, quella della classe prevalente; dove c'e' un abitato resta solo l'abitato (paintTowns)
  function paintIcons(M, lvd, L) { if (M.px(L) < ICON_MIN) return; const s = FIT * M.cell(L), fields = [], rest = [];
    for (const h of lvd.hexes) { if (!M.on(L, h) || (h.cnt ? isWater(h) : h.cov == 7 || h.cov == 9)) continue; (h.cov == 1 ? fields : rest).push(h); }
    fieldFill(M, L, fields);
    for (const h of rest) { if (h.cov == 0 ? !st.show.towns : st.show.towns && settle(h, L)) continue; const f = GLYPH[h.cov]; if (f) f(M, ...M.center(L, h.q, h.r), s); } }
  // fiumi: da centro a centro casella lungo la discesa; niente fiumi nell'acqua (v0.21) e verso il mare il fiume si ferma alla costa (meta' tratto)
  function riverSegs(M, L, lvd, thr) { const segs = [];
    lvd.hexes.forEach((h, i) => { if (h.riv < thr || !h.down || h.cov == 9 || isWater(h)) return;
      const dn = h.down.ll ? null : lvd.hexes[h.down.i], a = M.center(L, h.q, h.r); let b = dn ? M.center(L, dn.q, dn.r) : M.ll(h.down.ll);
      if (dn && isWater(dn)) b = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      segs.push({ a, b, nav: !!h.nav, h, dn, ek: dn ? ekey(i, h.down.i) : null }); });
    return segs; }
  // fiumi: stesso azzurro e stesso spessore; i non navigabili tratteggiati
  function paintRivers(M, L, segs) { const d = M.cell(L), w = M.line(.065 * d, L);
    for (const nav of [false, true]) { const c = segs.filter(s => s.nav === nav).flatMap(s => [["M", ...s.a], ["L", ...s.b]]); if (c.length) M.path(c, { stroke: "#3d8fd6", w, cap: "round", dash: nav ? null : [w * 2.4, w * 1.9] }); } }
  // due sole classi: strada (c 2-3) bianca continua e sentiero (c 1, solo se acceso e ai livelli piccoli) bianco tratteggiato. Alle scale grandi restano solo
  // le strade piu' importanti. Sullo stesso tratto di un fiume la strada si sposta di lato
  function paintRoads(M, L, lvd, rivE) { const d = M.cell(L), w = M.line(.06 * d, L), cm = { 1: [], 2: [] };
    for (const [a, b, c] of lvd.roads) { if (c == 1 && (!st.show.paths || L >= 6)) continue; if (c == 2 && L >= 7) continue; const ha = lvd.hexes[a], hb = lvd.hexes[b];
      if (!M.on(L, ha) && !M.on(L, hb)) continue; const p = M.center(L, ha.q, ha.r), q = M.center(L, hb.q, hb.r); let ox = 0, oy = 0;
      if (rivE.has(ekey(a, b))) { const dx = q[0] - p[0], dy = q[1] - p[1], l = Math.hypot(dx, dy) || 1, o = w * 1.9; ox = -dy / l * o; oy = dx / l * o; }
      cm[c == 1 ? 1 : 2].push(["M", p[0] + ox, p[1] + oy], ["L", q[0] + ox, q[1] + oy]); }
    if (cm[1].length) M.path(cm[1], { stroke: "#ffffff", w: w * .75, dash: [w * 2, w * 2] }); if (cm[2].length) M.path(cm[2], { stroke: "#ffffff", w, cap: "round" }); }
  // abitati: solo dove l'abitato e' la classe della casella (regola di densita', settle); il nome della citta' e' un toponimo
  function paintTowns(M, L, lvd) { if (M.px(L) <= 6) return; const s = FIT * M.cell(L); M.open("towns");
    for (const h of lvd.hexes) { const k = settle(h, L); if (!k || !M.on(L, h)) continue; const c = M.center(L, h.q, h.r); house(M, c[0], c[1], s, !!h.town); if (h.town && h.name) M.label(h, c, s); }
    M.close("towns"); }
  // ---- LATI TRA DUE CASELLE (v0.23): PENDENZA = una linea sul lato; CORRENTE = un triangolino pieno che dice da che parte si scende
  // Pendenza (ipotesi): salto di quota media / distanza tra i centri. Intralcio dal 20% (Tobler: a piedi gia' ~2,5 km/h) = linea tratteggiata,
  // Ostacolo dal 40% (servono mani o un sentiero) = linea piena. A livelli grandi la media appiattisce: e' coerente con la scala
  const SLOPE_COL = "#9b2d1f", FLOW_COL = "#1f5fae", SLOPE = [0.40, 0.20];
  const edgeOf = (h, o) => H.EDGE_NB.findIndex(([a, b]) => h.q + a == o.q && h.r + b == o.r); // lato di h condiviso con la vicina o (-1 = non vicine)
  function slopeEdges(M, L, lvd) { const d = H.lv(L).dist, out = [];
    // niente pendenze con l'acqua (mare e laghi non hanno una quota di terra) ne' con caselle parziali al bordo della zona (media falsata)
    const ns = lvd.hexes.map(h => h.n || 0).sort((a, b) => a - b), full = 0.6 * (ns[Math.floor(ns.length * 0.75)] || 0), wet = h => (h.cnt[7] + h.cnt[9]) / (h.n || 1) >= 0.3;
    lvd.hexes.forEach((h, i) => { if (!M.on(L, h) || wet(h) || h.n < full) return;
      H.EDGE_NB.forEach(([dq, dr], k) => { const j = lvd.idx.get(H.key(h.q + dq, h.r + dr)); if (j === undefined) return; const o = lvd.hexes[j]; // un lato una volta: dalla casella alta
        if (o.elev >= h.elev || wet(o) || o.n < full) return; const c = SLOPE.findIndex(v => (h.elev - o.elev) / d >= v); if (c >= 0) out.push({ h, o, k, c, ek: ekey(i, j) }); }); });
    return out; }
  function paintSlopes(M, L, edges) { const d = M.cell(L), cm = [[], []];
    for (const { h, k, c } of edges) { const p = M.corners(L, h.q, h.r); cm[c].push(["M", ...p[k]], ["L", ...p[(k + 1) % 6]]); }
    // tratteggio: 7 parti uguali per lato (4 piene, 3 vuote): comincia e finisce sempre pieno, sui vertici
    const t = d / Math.sqrt(3) / 7; if (cm[1].length) M.path(cm[1], { stroke: SLOPE_COL, w: M.line(.05 * d, L), dash: [t, t] }); if (cm[0].length) M.path(cm[0], { stroke: SLOPE_COL, w: M.line(.075 * d, L), cap: "round" }); }
  // il triangolo sta nella casella che riceve la discesa: base al centro del lato, punta verso il suo centro. Uno per lato; prende il colore di cio' che
  // accompagna (fiume o pendenza). Se sul lato ci sono tutti e due vale il verso del fiume, che e' quello vero dell'acqua
  function paintFlow(M, L, segs, edges) { const d = M.cell(L), done = new Set(), cm = { [FLOW_COL]: [], [SLOPE_COL]: [] };
    const tri = (h, o, k, col) => { if (k < 0) return; const p = M.corners(L, h.q, h.r), a = p[k], b = p[(k + 1) % 6], c = M.center(L, o.q, o.r), mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, l = Math.hypot(c[0] - mx, c[1] - my) || 1, ux = (c[0] - mx) / l, uy = (c[1] - my) / l, w = .115 * d, t = .17 * d;
      cm[col].push(["M", mx - uy * w, my + ux * w], ["L", mx + uy * w, my - ux * w], ["L", mx + ux * t, my + uy * t], ["Z"]); };
    for (const s of segs) if (s.dn && !isWater(s.dn) && M.on(L, s.h)) { done.add(s.ek); tri(s.h, s.dn, edgeOf(s.h, s.dn), FLOW_COL); }
    for (const e of edges) if (!done.has(e.ek)) tri(e.h, e.o, e.k, SLOPE_COL);
    for (const col in cm) if (cm[col].length) M.path(cm[col], { fill: col, stroke: "rgba(255,255,255,.75)", w: .018 * d, join: "round" }); }
  // linee e segni sopra le caselle, nell'ordine: pendenze, fiumi, strade, verso della discesa, abitati (uguale per schermo ed export)
  function paintElements(M, L, lvd) { const px = M.px(L), segs = st.show.rivers ? riverSegs(M, L, lvd, M.thr(L)) : [], edges = st.show.slope && st.view == "cov" && px >= 10 ? slopeEdges(M, L, lvd) : [];
    paintSlopes(M, L, edges); paintRivers(M, L, segs); if (st.show.roads) paintRoads(M, L, lvd, new Set(segs.map(s => s.ek).filter(Boolean)));
    if (px >= ICON_MIN) paintFlow(M, L, segs, edges); if (st.show.towns) paintTowns(M, L, lvd); }

  // ================================================================ PENNELLO CANVAS (schermo)
  // mg = margine in pixel oltre lo schermo entro cui una casella si disegna
  function canvasMedium(x, mg) {
    const M = {
      px: L => H.lv(L).dist / mpp(), cell: L => H.lv(L).dist / mpp(),
      line: (v, L) => Math.max(v, Math.min(1.6, Math.max(1, M.px(L) * .3))), // caselle piccole: la linea non scende sotto 1-1,6 px, altrimenti sparirebbe
      on: (L, h) => onScreen(geo(L, h.q, h.r), mg),
      center: (L, q, r) => { const p = PC(geo(L, q, r)); return [p.x, p.y]; },
      ll: ll => { const p = P(ll); return [p.x, p.y]; },
      hexPts: (L, q, r) => hexPts(geo(L, q, r)),
      corners: (L, q, r) => geo(L, q, r).v.map(ll => M.ll(ll)),
      fill(L, hs, color) { x.beginPath(); for (const h of hs) pathHex(x, geo(L, h.q, h.r)); x.fillStyle = color; x.fill(); },
      path(cmds, s) { x.beginPath();
        for (const c of cmds) switch (c[0]) { case "M": x.moveTo(c[1], c[2]); break; case "L": x.lineTo(c[1], c[2]); break; case "Q": x.quadraticCurveTo(c[1], c[2], c[3], c[4]); break;
          case "O": x.moveTo(c[1] + c[3], c[2]); x.arc(c[1], c[2], c[3], 0, 7); break; case "R": x.rect(c[1], c[2], c[3], c[4]); break; case "Z": x.closePath(); }
        if (s.fill) { x.fillStyle = s.fill; x.fill(); }
        if (s.stroke) { x.lineWidth = s.w; x.strokeStyle = s.stroke; x.lineCap = s.cap || "butt"; x.lineJoin = s.join || "miter"; x.setLineDash(s.dash || []); x.stroke(); x.setLineDash([]); } },
      open() { }, close() { },
      thr(L) { let Lvis = 1; while (Lvis < 10 && H.lv(Lvis).dist / mpp() < 10) Lvis++; return 25 * Math.pow(6, Math.max(L, Lvis) - 5); },
      label(h, c, r) { x.font = "italic 600 12px Georgia, serif"; x.textBaseline = "middle"; x.lineWidth = 3; x.strokeStyle = "rgba(0,0,0,.65)"; x.strokeText(h.name, c[0] + r + 4, c[1]); x.fillStyle = "#fff"; x.fillText(h.name, c[0] + r + 4, c[1]); }
    };
    return M;
  }

  // ================================================================ PENNELLO SVG (export): metri della griglia, y verso nord, spessori in proporzione alla casella
  // Forme, colori e proporzioni sono quelli dello schermo: le misure sono frazioni della casella. px = 30 e' solo la soglia di leggibilita' (tutto acceso)
  function svgMedium(L, lvd) {
    const dist = H.lv(L).dist, out = [], prec = dist < 4 ? 3 : dist < 40 ? 2 : 1, n = v => String(+v.toFixed(prec));
    let mx = 1e18, Mx = -1e18, my = 1e18, My = -1e18;
    for (const h of lvd.hexes) for (const [a, b] of H.cornersXY(L, h.q, h.r)) { mx = Math.min(mx, a); Mx = Math.max(Mx, a); my = Math.min(my, b); My = Math.max(My, b); }
    const pad = dist * 0.6, X = a => a - mx + pad, Y = b => My - b + pad, w = Mx - mx + 2 * pad, hh = My - my + 2 * pad;
    const pts = (L2, q, r) => H.cornersXY(L2, q, r).map(([a, b]) => [X(a), Y(b)]), ptsD = p => "M" + p.map(c => n(c[0]) + " " + n(c[1])).join("L") + "Z";
    const M = {
      out, w, hh, n,
      px: () => 30, cell: L2 => H.lv(L2).dist, line: v => v,
      on: () => true,
      center: (L2, q, r) => { const [a, b] = H.toXY(L2, q, r); return [X(a), Y(b)]; },
      ll: ll => { const [a, b] = H.fwd(ll[0], ll[1]); return [X(a), Y(b)]; },
      hexPts: pts, corners: pts,
      fill(L2, hs, color) { for (const h of hs) out.push(`<path d="${ptsD(pts(L2, h.q, h.r))}" fill="${color}"><title>${H.id(L2, h.q, h.r)}</title></path>`); },
      path(cmds, s) { const d = cmds.map(c => c[0] == "Z" ? "Z" : c[0] == "O" ? `M${n(c[1] + c[3])} ${n(c[2])}A${n(c[3])} ${n(c[3])} 0 1 0 ${n(c[1] - c[3])} ${n(c[2])}A${n(c[3])} ${n(c[3])} 0 1 0 ${n(c[1] + c[3])} ${n(c[2])}` :
          c[0] == "R" ? `M${n(c[1])} ${n(c[2])}h${n(c[3])}v${n(c[4])}h${n(-c[3])}Z` : c[0] + c.slice(1).map(n).join(" ")).join("");
        out.push(`<path d="${d}" fill="${s.fill || "none"}"${s.stroke ? ` stroke="${s.stroke}" stroke-width="${n(s.w)}"${s.cap ? ` stroke-linecap="${s.cap}"` : ""}${s.join ? ` stroke-linejoin="${s.join}"` : ""}${s.dash ? ` stroke-dasharray="${s.dash.map(n).join(" ")}"` : ""}` : ""}/>`); },
      open(k) { if (k == "towns") out.push(`<g font-family="Georgia, serif" font-size="${n(dist * 0.42)}">`); },
      close(k) { if (k == "towns") out.push("</g>"); },
      thr: L2 => 25 * Math.pow(6, L2 - 5),
      label(h, c, r) { const fs = dist * 0.42; out.push(`<text x="${n(c[0] + r * 1.6 + dist * 0.05)}" y="${n(c[1] + fs * .35)}" font-style="italic" fill="#111" stroke="#fff" stroke-width="${n(fs * .18)}" paint-order="stroke">${HM.esc(h.name)}</text>`); }
    };
    return M;
  }
  // l'intera scena della mappa a esagoni per l'export: stesso ordine di disegno dello schermo (caselle, acqua, icone, fiumi, strade, abitati)
  function sceneSvg() {
    const R = st.res, L = resLevel(), lvd = R.lv[L], dist = H.lv(L).dist, M = svgMedium(L, lvd), hs = lvd.hexes;
    M.out.push(`<g stroke="#fff" stroke-opacity=".6" stroke-width="${M.n(dist * 0.012)}">`); paintFills(M, L, hs); M.out.push("</g>");
    paintWater(M, L, hs);
    if (st.style == "B" && st.view == "cov") paintIcons(M, lvd, L);
    paintElements(M, L, lvd);
    return { L, body: M.out.join("\n"), vw: M.n(M.w), vh: M.n(M.hh), w: M.w, hh: M.hh };
  }

  // ================================================================ SOLO CANVAS: pallini, bordi, dettaglio fine
  let OC = null; function offCanvas(x) { if (!OC) OC = document.createElement("canvas"); if (OC.width != x.canvas.width || OC.height != x.canvas.height) { OC.width = x.canvas.width; OC.height = x.canvas.height; } return OC; }
  // campione per la legenda: il simbolo (o il pattern, in un esagono) come sulla mappa
  const glyphCache = {}; function glyphURL(k) { if (!glyphCache[k]) { const c = document.createElement("canvas"); c.width = c.height = 40; const x = c.getContext("2d"), M = canvasMedium(x, 0);
      if (k == 1 || k == 7) { const d = 34, S = k == 7 ? WATER : FIELD, hx = [0, 1, 2, 3, 4, 5].map(i => [20 + d / Math.sqrt(3) * Math.cos(Math.PI / 6 + i * Math.PI / 3), 20 + d / Math.sqrt(3) * Math.sin(Math.PI / 6 + i * Math.PI / 3)]), cm = [];
        M.path(hx.map((p, i) => [i ? "L" : "M", ...p]).concat([["Z"]]), { fill: "#f2efe6" }); if (k == 7) waterCmds(d, [20, 20], cm); else for (const an of FIELD.an) lineCmds(hx, [20, 20], an, FIELD.sp * d, cm); M.path(cm, { stroke: S.col, w: S.w * d * 1.2 }); }
      else { M.path([O(20, 20, 20)], { fill: "#f2efe6" }); GLYPH[k](M, 20, 20, 17); } glyphCache[k] = c.toDataURL(); } return glyphCache[k]; }
  // caselle troppo piccole per un simbolo: un pallino del colore della copertura
  function drawDots(x, lvd, L, M, px) { if (px < 3) return; const r = Math.max(1, px * 0.3), by = new Map();
    for (const h of lvd.hexes) { if (h.cov == 7 || h.cov == 9 || (h.cnt && isWater(h))) continue; const g = geo(L, h.q, h.r); if (!onScreen(g, M)) continue; const c = COV[h.cov][1]; (by.get(c) || by.set(c, []).get(c)).push(PC(g)); }
    for (const [c, list] of by) { x.fillStyle = c; x.beginPath(); for (const p of list) { x.moveTo(p.x + r, p.y); x.arc(p.x, p.y, r, 0, 7); } x.fill(); } }
  const symbols = (x, M, lvd, L, mg) => { const px = M.px(L); if (px >= ICON_MIN) paintIcons(M, lvd, L); else drawDots(x, lvd, L, mg, px); };

  // ---------------------------------------------------------------- disegno del risultato (canvas)
  function drawResult(x, s) {
    const R = st.res, L = resLevel(), lvd = R.lv[L], view = viewPad(L), mg = 1.3 * H.lv(L).dist / mpp() + 20, M = canvasMedium(x, mg);
    // riempimenti raggruppati per colore: un solo fill per colore invece di uno per casella
    // sotto, le aree piu' larghe (fasce, generate.js): dove il livello L non e' stato calcolato si vedono le loro caselle piu' fini.
    // I simboli solo se sono al massimo un livello piu' grandi: oltre, un albero grande come lo schermo confonderebbe; li' l'acqua e' una velatura
    for (const b of R.bands) { if (b === lvd.band) break; const Lb = b.Lmin, Mb = canvasMedium(x, 1.3 * H.lv(Lb).dist / mpp() + 20), hs = b.lv[Lb].hexes.filter(h => Mb.on(Lb, h)); paintFills(Mb, Lb, hs); if (st.style != "B" || st.view != "cov") continue;
      if (Lb - L > 1) { Mb.fill(Lb, hs.filter(isWater), "rgba(31,90,158,.24)"); continue; }
      const g = lvd.band.sel, [aq, ar] = Lb >= g.L ? H.ancestor(g.L, g.q, g.r, Lb) : [], bare = hs.filter(h => Lb >= g.L ? h.q != aq || h.r != ar : H.ancestor(Lb, h.q, h.r, g.L).join() != g.q + "," + g.r);
      paintWater(Mb, Lb, bare); symbols(x, Mb, { hexes: bare, idx: b.lv[Lb].idx }, Lb, 60); }
    const vis = lvd.hexes.filter(h => M.on(L, h));
    paintFills(M, L, vis);
    paintWater(M, L, vis);
    // bordi delle caselle solo se le caselle sono abbastanza grandi: sotto gli 8 px la mappa si legge come un mosaico
    if (H.lv(L).dist / mpp() >= 8) { x.lineWidth = 0.5; x.strokeStyle = "rgba(255,255,255,0.5)"; x.beginPath(); for (const h of vis) halfHex(x, geo(L, h.q, h.r)); x.stroke(); }
    const detOn = R.detail && (curLevel() <= 3 || curLevel() < R.Lmin);
    if (detOn) drawDetail(x, view);
    // icone e pallini del motore dove il dettaglio fine non c'e' (ancora in download, o OSM non risponde): prima sparivano del tutto
    // appena partiva il dettaglio fine, e le caselle restavano vuote, «senza dati»
    let lvi = lvd; if (detOn && L <= 4) { const hs = lvd.hexes.filter(h => { const [a, b] = H.ancestor(L, h.q, h.r, 4); return !R.detail[H.id(4, a, b)]; }); lvi = { hexes: hs, idx: lvd.idx }; } else if (detOn) lvi = { hexes: [], idx: lvd.idx };
    if (st.style == "B" && st.view == "cov" && lvi.hexes.length) symbols(x, M, lvi, L, mg);
    paintElements(M, L, lvd);
  }
  // dettaglio fine L1-L3 su una casella L4 (i dati stanno in generate.js): si ridisegnano le caselle L4 in vista
  function drawDetail(x, view) {
    const L = Math.max(1, curLevel()), mg = 1.3 * H.lv(L).dist / mpp() + 20, v4 = viewPad(4), M = canvasMedium(x, mg);
    const seen = new Set(), F = st.res.fine;
    for (const d of Object.values(st.res.detail)) { const lvd = d.lv[L]; if (!lvd) continue; const c = H.center(4, d.q, d.r); if (!v4.contains(c)) continue;
      const small = F.Lsel < 4 && L < F.Lsel, inZone = h => { const [a, b] = H.ancestor(L, h.q, h.r, F.Lsel); return a == F.sel.q && b == F.sel.r; };
      const groups = new Map(); for (const h of lvd.hexes) { if (!onScreen(geo(L, h.q, h.r), mg) || (small && !inZone(h))) continue; const col = hexColorD(h, L); (groups.get(col) || groups.set(col, []).get(col)).push(h); }
      for (const [col, list] of groups) M.fill(L, list, col);
      if (st.style == "B") { const hs = small ? lvd.hexes.filter(inZone) : lvd.hexes;
        const wet = hs.filter(h => (h.cov == 7 || h.cov == 9) && M.on(L, h)); waterFill(M, L, wet); symbols(x, M, { hexes: hs }, L, mg); }
      if (L <= 2) { x.lineWidth = 0.4; x.strokeStyle = "rgba(255,255,255,.45)"; x.beginPath(); for (const h of lvd.hexes) { const g = geo(L, h.q, h.r); if (onScreen(g, mg)) halfHex(x, g); } x.stroke(); }
      if (st.show.hedges) for (const l of d.lines) { if (seen.has(l.id)) continue; seen.add(l.id); x.beginPath(); l.ll.forEach((p, j) => { const pp = P(p); j ? x.lineTo(pp.x, pp.y) : x.moveTo(pp.x, pp.y); });
        if (l.k == "siepe") { x.setLineDash([2, 3]); x.lineWidth = 3; x.strokeStyle = "#1d5a2a"; } else { x.setLineDash([]); x.lineWidth = 4; x.strokeStyle = "#4a4038"; } x.stroke(); x.setLineDash([]); } }
  }

  // ---------------------------------------------------------------- il disegno completo, a ogni mossa della mappa
  function draw(x, s) {
    x.clearRect(0, 0, s.x, s.y); HM.frame();
    const L = curLevel(), ink = HM.baseKey() == "sat" && !(st.res && st.step == 7) ? "rgba(245,245,245," : "rgba(15,15,15,";
    HM.levelUI(L);
    // 1. risultato storico a esagoni
    if (st.res && st.step == 7) { const oc = offCanvas(x), ox = oc.getContext("2d"); ox.setTransform(1, 0, 0, 1, 0, 0); ox.clearRect(0, 0, oc.width, oc.height); ox.setTransform(x.getTransform());
      drawResult(ox, s); x.save(); x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = st.opacity; x.drawImage(oc, 0, 0); x.restore(); HM.legend(); }
    // 2. griglia: caselle del livello corrente e confini esatti dei loro padri
    if (st.gridOn) {
      const vis = visible(L, 9000);
      if (vis) { const [OX, OY] = frameOff();
        // griglia snella: solo le Y negli incroci di tre caselle (bracci lunghi st.yArm del lato)
        x.lineWidth = 0.9; x.strokeStyle = ink + "0.55)"; x.beginPath(); for (const [q, r] of vis) yHex(x, geo(L, q, r), st.yArm); x.stroke();
        if (L < 10) { // confine della regione (i 25 figli di un padre): il tratto centrale di ogni lato di confine, piu' spesso
          x.lineWidth = 0.9; x.strokeStyle = ink + "0.9)"; x.beginPath();
          for (const [q, r] of vis) { const g = geo(L, q, r), m = regionMask(g); if (!m) continue; HM.proj(g); if (g.bad) continue; const v = g.p6;
            for (let k = 0; k < 6; k++) { if (!(m & (1 << k))) continue; const a = v[k], b = v[(k + 1) % 6];
              x.moveTo(a[0] + (b[0] - a[0]) * 0.32 - OX, a[1] + (b[1] - a[1]) * 0.32 - OY); x.lineTo(a[0] + (b[0] - a[0]) * 0.68 - OX, a[1] + (b[1] - a[1]) * 0.68 - OY); } }
          x.stroke();
        }
      }
    }
    // 2b. griglia nascosta: la casella centrata sotto il mouse e il contorno dei suoi 25 figli
    if (st.tpl) drawTpl(x);
    // 3. zona scelta e casella sotto il mouse
    // doppio tratto (scuro sotto, acceso sopra): si legge su sfondi chiari e scuri
    const outline = (h, col, w, dash) => { if (!h) return; const segs = border(h); x.save(); x.beginPath();
      for (const [a, b] of segs) { const pa = P(a), pb = P(b); x.moveTo(pa.x, pa.y); x.lineTo(pb.x, pb.y); }
      x.lineJoin = "round"; x.setLineDash(dash || []); x.lineWidth = w; x.strokeStyle = col; x.stroke(); x.restore(); };
    // cornice della zona: appena piu' spessa del bordo delle caselle, scura
    if (!st.res) outline(st.sel, "#0a0a0a", 1.8);
    drawWait(x);
    // 4. percorso
    if (st.route) drawRoute(x);
    tripMarks(x);
  }
  const PCOL = i => i == 0 ? "#2e9e4f" : "#e0a35a"; // colori delle tappe del viaggio (A, intermedie, B)
  function drawTpl(x) { const T = st.tpl; x.save(); x.lineJoin = "round";
    // solo la forma reale (il contorno frastagliato dei 25 figli; a L1 l'esagono stesso), tratteggiata con alone chiaro: l'esagono di riferimento confondeva
    x.beginPath(); if (T.segs.length) for (const [a, b] of T.segs) { const pa = P(a), pb = P(b); x.moveTo(pa.x, pa.y); x.lineTo(pb.x, pb.y); } else { T.hex.forEach((c, i) => { const p = P(c); i ? x.lineTo(p.x, p.y) : x.moveTo(p.x, p.y); }); x.closePath(); }
    x.lineWidth = 3.4; x.strokeStyle = "rgba(255,255,255,.7)"; x.stroke(); x.setLineDash([6, 4]); x.lineWidth = 1.6; x.strokeStyle = "#111"; x.stroke();
    // etichetta: livello e area della zona che il doppio clic ricostruirebbe (la taglia non dipende dallo zoom)
    const at = st.pin || st.mouse; if (at) { const p = P(at), t = `Zona L${T.L} · ${H.lv(T.L).area}`; x.setLineDash([]); x.font = "600 12px Inter, system-ui, sans-serif"; x.textBaseline = "middle";
      const w = x.measureText(t).width; x.fillStyle = "rgba(15,15,15,.78)"; x.fillRect(p.x + 14, p.y + 10, w + 12, 20); x.fillStyle = "#fff"; x.fillText(t, p.x + 20, p.y + 20); }
    x.restore(); }
  // animazione d'attesa: le caselle dell'area calcolata si accendono a onde finche' non arriva il rilievo
  function drawWait(x) { const t = st.plan && st.plan.top; if (!t || !st.gen || st.live || st.gen.res) return; const L = Math.max(1, t.L - 1), ph = (performance.now() - st.gen.t0) / 1000;
    for (const [q, r] of H.descendants(t.L, t.q, t.r, L)) { const g = geo(L, q, r), c = H.center(L, q, r), k = Math.sin(ph * 3 - Math.hypot(q, r) * 0.9);
      x.beginPath(); pathHex(x, g); x.fillStyle = `rgba(201,162,39,${(0.10 + 0.22 * Math.max(0, k)).toFixed(3)})`; x.fill(); }
    x.save(); x.setLineDash([8, 6]); x.lineDashOffset = -ph * 30; x.lineWidth = 2; x.strokeStyle = "#c9a227"; x.beginPath(); for (const [a, b] of border(t)) { const pa = P(a), pb = P(b); x.moveTo(pa.x, pa.y); x.lineTo(pb.x, pb.y); } x.stroke(); x.restore(); }
  function drawRoute(x) {
    x.lineCap = x.lineJoin = "round";
    for (const Rt of st.route.legs) { if (Rt.path.length < 2) continue; const pts = Rt.path.map(p => PC(geo(Rt.L, p.q, p.r)));
      x.lineWidth = 7; x.strokeStyle = "rgba(0,0,0,.55)"; x.setLineDash(Rt.kind == "linea" ? [10, 8] : []); x.beginPath(); pts.forEach((p, j) => j ? x.lineTo(p.x, p.y) : x.moveTo(p.x, p.y)); x.stroke();
      for (let k = 1; k < pts.length; k++) { const b = Rt.path[k]; x.lineWidth = 4; x.strokeStyle = b.pace == "lenta" ? "#ff8a3d" : b.pace == "ostacolo" ? "#ff2d2d" : "#ffffff"; x.beginPath(); x.moveTo(pts[k - 1].x, pts[k - 1].y); x.lineTo(pts[k].x, pts[k].y); x.stroke(); }
      x.setLineDash([]); }
    x.lineCap = "butt";
  }
  function tripMarks(x) {
    const n = st.trip.pts.length, list = st.trip.pts.map((p, i) => [p.ll, i == 0 ? "A" : i == n - 1 ? "B" : String(i), i == n - 1 && i ? "#d23b2f" : PCOL(i)]);
    x.font = "700 11px Inter, system-ui, sans-serif"; x.textAlign = "center"; x.textBaseline = "middle";
    for (const [p, t, c] of list) { if (!p) continue; const q = P(p); x.beginPath(); x.arc(q.x, q.y, 9, 0, 7); x.fillStyle = c; x.fill(); x.lineWidth = 2; x.strokeStyle = "#fff"; x.stroke(); x.fillStyle = "#fff"; x.fillText(t, q.x, q.y + 0.5); }
    x.textAlign = "start";
  }

  Object.assign(HM, { PCOL, draw, drawResult, hypso, rgb, setPalette, inkCanvas, INK_DEFS, SEPIA, hexColor, glyphURL, sceneSvg, canvasMedium, svgMedium, GLYPH, FIELD, WATER, FIT, lineCmds, waterCmds });
})();
