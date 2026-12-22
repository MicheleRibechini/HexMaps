// HexMaps: disegno della mappa a esagoni.
// Le FORME (caselle, simboli, acqua, campi, fiumi, strade, pendenze, corrente, abitati) sono descritte una volta sola, qui; due «pennelli»
// le dipingono: canvasMedium (lo schermo) e svgMedium (l'export). Un'icona nuova o cambiata appare quindi in tutti e due.
// Il pennello porta con se' solo lo spazio (pixel dello schermo oppure metri della griglia); misure e colori stanno nelle forme, in frazioni della casella.
// Restano solo sul canvas, perche' dipendono dallo schermo: griglia, sagoma del mouse, bordi delle caselle, pallini, dettaglio fine, percorso.
(function () {
  "use strict";
  const HM = window.HM, { H, $, st, map, geo, border, visible, P, frameOff, PC, onScreen, pathHex, yHex, halfHex, regionMask, hexPts, basis, viewPad, curLevel, resLevel, minVisLevel, mpp, COV, TER, PACE, isWater, settle } = HM;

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
  function setPalette(name, dark) { st.pal = name; for (const k in glyphCache) delete glyphCache[k]; const base = HYPSO_SETS[name] || HYPSO_SETS.attuale; HYPSO = dark ? base.map(([e, c]) => [e, c.map(x => Math.round(x * 0.8))]) : base; }
  const rgb = c => `rgb(${c.join(",")})`;
  function hypso(e) { if (e <= HYPSO[0][0]) return HYPSO[0][1]; for (let k = 1; k < HYPSO.length; k++) if (e < HYPSO[k][0]) { const [e0, a] = HYPSO[k - 1], [e1, b] = HYPSO[k], t = (e - e0) / (e1 - e0); return a.map((v, i) => Math.round(v + (b[i] - v) * t)); } return HYPSO[HYPSO.length - 1][1]; }
  // INCHIOSTRI (v0.24). «mono» = carta topografica in bianco e nero: ogni cosa si riconosce dalla FORMA, mai dal colore (acqua ondulata, strade diritte a doppia
  // linea, simboli pieni). E' lo schema predefinito mentre si lavora sulla leggibilita'. Le altre tavolozze usano le stesse forme dei simboli, a colori
  const BLACK = "#111", INKS = {
    mono: { water: BLACK, field: BLACK, city: BLACK, vil: BLACK, trunk: BLACK, crown: BLACK, fruit: "#fff", grass: BLACK, heath: BLACK, wood: BLACK, rock: BLACK, river: BLACK, road: BLACK, slope: BLACK, flow: BLACK, edge: "rgba(0,0,0,.22)", contour: "rgba(0,0,0,.55)" },
    color: { water: "#1f5a9e", field: "#b0660f", city: "#8e1f17", vil: "#6e2a2a", trunk: "#5b3a1e", crown: "#4f8a2e", fruit: "#c0392b", grass: "#3f7a22", heath: "#7d5a3c", wood: "#1f5a2c", rock: "#666", river: "#3d8fd6", road: "#fff", slope: "#9b2d1f", flow: "#1f5fae", edge: "rgba(255,255,255,.5)", contour: "rgba(70,45,20,.5)" } };
  const mono = () => st.pal == "mono", ink = () => mono() ? INKS.mono : INKS.color;
  // toni di grigio per copertura, solo quando le caselle sono troppo piccole per un simbolo (retino, dal piu' chiaro al piu' scuro)
  const TONE = { 0: "#000", 1: "#e2e2e2", 2: "#c4c4c4", 3: "#f6f6f6", 4: "#d2d2d2", 5: "#5a5a5a", 6: "#aaa", 7: "#9a9a9a", 8: "#7c7c7c", 9: "#9a9a9a" };
  // acqua: il colore resta quello della quota (il mare, che quota non ha, un grigio azzurro chiaro); sopra va il tratteggio blu
  // bianco e nero, prova B (v0.25): la casella si scurisce con la quota. Scala assoluta (stessa quota, stesso grigio in ogni mappa); si ferma a un grigio medio, cosi' i segni neri restano leggibili
  const SHADE = [[0, 255], [100, 246], [250, 234], [500, 217], [1000, 191], [1700, 163], [2500, 140]];
  function greyOf(e) { let k = 0; while (k < SHADE.length - 2 && e > SHADE[k + 1][0]) k++; const [a, u] = SHADE[k], [b, v] = SHADE[k + 1], g = Math.round((u + (v - u) * Math.max(0, Math.min(1, (e - a) / (b - a)))) / 3) * 3; return `rgb(${g},${g},${g})`; }
  function hexColorB(h) { if (mono()) return st.shade && !(h.cnt[9] / (h.n || 1) >= .5) ? greyOf(h.elev) : "#fff"; const t = h.n || 1; if (h.cnt[9] / t >= 0.5) return "#dde7ee";
    return rgb(hypso(h.elev)); }
  function hexColor(h, L) {
    if (st.style == "B" && st.view == "cov") return hexColorB(h);
    if (st.view == "pace") return PACE[h.pace][2];
    if (st.view == "elev") { const R = st.res, t = Math.max(0, Math.min(1, (h.elev - R.eMin) / Math.max(1, R.eMax - R.eMin))); const c = [[46, 110, 80], [200, 200, 140], [170, 120, 80], [245, 245, 245]], k = Math.min(2, Math.floor(t * 3)), f = t * 3 - k; return `rgb(${c[k].map((v, i) => Math.round(v + (c[k + 1][i] - v) * f)).join(",")})`; }
    if (st.view == "ter") return TER[h.ter][1];
    return COV[h.cov][1];
  }
  const hexColorD = (h, L) => { if (st.style != "B") return COV[h.cov][1]; if (mono() && (!st.shade || h.cov == 9)) return "#fff"; if (h.cov == 9) return "#dde7ee";
    if (h.elev === undefined) { const R = st.res, Lm = R.Lmin, [q, r] = L < Lm ? H.ancestor(L, h.q, h.r, Lm) : [h.q, h.r], i = R.lv[Lm].idx.get(H.key(q, r)); h.elev = i === undefined ? 0 : R.lv[Lm].hexes[i].elev; }
    return mono() ? greyOf(h.elev) : rgb(hypso(h.elev)); };

  // ================================================================ FORME (descritte una volta, per tutti i pennelli)
  // Un percorso e' una lista di comandi: ["M",x,y] ["L",x,y] ["Q",cx,cy,x,y] ["O",x,y,r] (cerchio) ["R",x,y,larg,alt] ["Z"]; lo stile e' {fill, stroke, w, dash, cap, join}.
  // UN SOLO METRO: LA CASELLA (v0.23). Ogni misura e' una frazione della distanza tra due centri (M.cell): simboli, righe dell'acqua e dei campi, fiumi,
  // strade, pendenze. Lo zoom ingrandisce tutto insieme e il rapporto con la casella non cambia mai.
  // SIMBOLI (v0.24): stesso INGOMBRO per tutti, cioe' stessa area (circa 1,3 r²) dentro lo stesso cerchio di raggio r = st.fit della casella. Il cerchio e' piccolo apposta:
  // attorno al simbolo restano liberi il corridoio delle linee e il bordo con pendenze e Corrente. Fino alla v0.23 il simbolo toccava il cerchio inscritto e li copriva
  const ICON_MIN = 12; // sotto i 12 px per casella il simbolo diventa un pallino (o un retino di grigi)
  const O = (x, y, r) => ["O", x, y, r];
  const poly = (c, y, s, pts) => pts.map(([a, b], i) => [i ? "L" : "M", c + a * s, y + b * s]).concat([["Z"]]);
  // TRAME (acqua e campi): un disegno solo, in frazioni di casella, ripetuto in ogni casella e gia' tagliato sull'esagono. I passi dividono il reticolo delle
  // caselle (colonne a 1, file a 0,866 sfalsate di mezza), quindi il disegno passa da una casella all'altra senza salti. Elenco di segmenti [x1, y1, x2, y2], y verso nord
  const ROW = Math.sqrt(3) / 2, HX = [0, 1, 2, 3, 4, 5].map(i => [Math.cos(Math.PI / 6 + i * Math.PI / 3) / Math.sqrt(3), Math.sin(Math.PI / 6 + i * Math.PI / 3) / Math.sqrt(3)]);
  function clip(x1, y1, x2, y2, out) { let a = 0, b = 1; // taglio di un segmento sull'esagono (sei semipiani a distanza 0,5 dal centro)
    for (let k = 0; k < 6; k++) { const nx = Math.cos(k * Math.PI / 3), ny = Math.sin(k * Math.PI / 3), d0 = x1 * nx + y1 * ny - .5, d1 = x2 * nx + y2 * ny - .5; if (d0 > 0 && d1 > 0) return; if (d0 > 0) a = Math.max(a, d0 / (d0 - d1)); else if (d1 > 0) b = Math.min(b, d0 / (d0 - d1)); }
    if (b - a > 1e-6) out.push([x1 + (x2 - x1) * a, y1 + (y2 - y1) * a, x1 + (x2 - x1) * b, y1 + (y2 - y1) * b]); }
  const TEX = {
    // acqua: due righe a zigzag per fila (v0.25: la meta' di prima, piu' larghe)
    water: { w: .042, segs: (() => { const o = [], q = .125, am = .045; for (let r = -2; r <= 2; r++) for (let j = -5; j < 5; j++) { const y = r * ROW / 2, z = i => y + (i % 2 ? am : -am); clip(j * q, z(j), (j + 1) * q, z(j + 1), o); } return o; })() },
    // campi: strisce di solchi obliqui con una capezzagna vuota tra l'una e l'altra. Tutto ruotato di 30° (v0.25; dritto sembrava artificiale) e con la meta' dei solchi: a 30° il
    // reticolo delle caselle si ripete ogni ROW di traverso e ogni mezza casella di lungo, quindi strisce larghe ROW/2 e passo 1/6 continuano senza salti da una casella all'altra
    solchi: { w: .034, segs: (() => { const o = [], C = ROW, S = .5, cw = ROW / 2, g = .09, sp = 1 / 6, rise = .22, p = (u, v) => [u * C - v * S, u * S + v * C]; for (let c = -2; c < 2; c++) for (let k = -6; k <= 6; k++) clip(...p(c * cw + g / 2, k * sp - rise / 2), ...p((c + 1) * cw - g / 2, k * sp + rise / 2), o); return o; })() } };
  // abitati: stesso ingombro, forme diverse. Citta' = torre tra due case; Villaggio = una casa
  const TOWN = [[-.9, .76], [-.9, .16], [-.62, -.13], [-.34, .16], [-.34, -.29], [0, -.77], [.34, -.29], [.34, .16], [.62, -.13], [.9, .16], [.9, .76]], HOUSE = [[-.6, .75], [-.6, -.05], [0, -.75], [.6, -.05], [.6, .75]];
  const house = (M, c, y, s, town) => M.path(poly(c, y, s, town ? TOWN : HOUSE), { fill: town ? ink().city : ink().vil });
  // icone per classe di copertura (una funzione per classe). Firma: (pennello, x, y, raggio). Mai un bordo attorno. Ogni forma e' centrata sul suo ingombro: meta' sopra e meta' sotto il centro della casella
  const GLYPH = {
    0: (M, c, y, s) => house(M, c, y, s, false),
    // frutteto: chioma tonda con i frutti
    2: (M, c, y, s) => { M.path([["R", c - s * .11, y + s * .2, s * .22, s * .74]], { fill: ink().trunk }); M.path([O(c, y - s * .3, s * .62)], { fill: ink().crown });
      M.path([[-.28, -.42], [.28, -.3], [-.02, -.02], [.06, -.66]].map(([a, b]) => O(c + a * s, y + b * s, s * .12)), { fill: ink().fruit }); },
    // prato: tre ciuffi, fili staccati alla base (uniti sembravano frecce in giu')
    3: (M, c, y, s) => M.path([[-.44, .68], [.44, .68], [0, 0]].flatMap(([a, b]) => [[-.13, -.35, .5], [0, 0, .68], [.13, .35, .5]].flatMap(([p, q, t]) => [["M", c + (a + p) * s, y + b * s], ["L", c + (a + q) * s, y + (b - t) * s]])), { stroke: ink().grass, w: s * .13, cap: "round", join: "round" }),
    // landa: cespugli sparsi
    4: (M, c, y, s) => M.path([[0, 0], [0, -.76], [.66, -.38], [.66, .38], [0, .76], [-.66, .38], [-.66, -.38]].map(([a, b], i) => O(c + a * s, y + b * s, s * (i % 2 ? .24 : .17))), { fill: ink().heath }),
    // bosco: triangolo stretto e alto, come un abete (v0.25: equilatero sembrava una montagna)
    5: (M, c, y, s) => M.path(poly(c, y, s, [[0, -1], [.55, 1], [-.55, 1]]), { fill: ink().wood }),
    // roccia: semicerchio, come una collinetta
    8: (M, c, y, s) => { const q = .91, b = .46, n = 24; M.path(poly(c, y, s, Array.from({ length: n + 1 }, (_, i) => [-q * Math.cos(Math.PI * i / n), b - q * Math.sin(Math.PI * i / n)])), { fill: ink().rock }); }
  };
  const ekey = (a, b) => a < b ? a + "," + b : b + "," + a;

  // ---------------------------------------------------------------- scene: cosa si disegna e dove (uguale per canvas e SVG)
  // caselle: un riempimento per colore
  function paintFills(M, L, hs) { const groups = new Map();
    for (const h of hs) { const c = hexColor(h, L); (groups.get(c) || groups.set(c, []).get(c)).push(h); }
    for (const [c, list] of groups) M.fill(L, list, c); }
  // acqua: righe a zigzag sopra il colore della quota (solo nello stile Quota); da lontano, dove le righe non si leggono, una velatura
  function waterFill(M, L, hs) { if (!hs.length) return; if (M.px(L) < ICON_MIN) { M.fill(L, hs, mono() ? st.shade ? "#5e5e5e" : TONE[7] : "rgba(31,90,158,.24)"); return; } M.tex(L, hs, TEX.water, ink().water); }
  function paintWater(M, L, hs) { if (st.style == "B" && st.view == "cov") waterFill(M, L, hs.filter(isWater)); }
  // SIMBOLO AL CENTRO, SEMPRE (v0.25): sono le linee a girargli attorno. hasSym: la casella ha un simbolo al centro?
  const hasSym = (h, L) => !(h.cnt ? isWater(h) : h.cov == 7 || h.cov == 9) && (st.show.towns && (h.cov == 0 || !!settle(h, L)) || h.cov > 1 && !!GLYPH[h.cov]);
  const ringR = () => Math.max(.31, st.fit + .09); // raggio del giro attorno al simbolo, in frazioni di casella
  // tratto di linea dentro una casella, da un lato (p) a un altro (q), punti gia' in pixel. rho = 0: dritto per il centro; altrimenti gira attorno al centro a distanza rho dalla
  // parte piu' corta (se i due lati sono opposti la parte dipende dalla casella, sempre uguale) ed esce perpendicolare al lato, cosi' continua liscio nella casella accanto. p o q nullo: comincia o finisce li'
  function bend(c, p, q, rho, flip) { if (!rho) return [p, c, q].filter(Boolean); const pol = v => [Math.atan2(v[1] - c[1], v[0] - c[0]), Math.hypot(v[0] - c[0], v[1] - c[1])];
    if (!p || !q) { const a = pol(p || q)[0], e = [c[0] + rho * Math.cos(a), c[1] + rho * Math.sin(a)]; return p ? [p, e] : [e, q]; }
    const [a, ra] = pol(p), [b, rb] = pol(q); let d = b - a; while (d > Math.PI) d -= 2 * Math.PI; while (d <= -Math.PI) d += 2 * Math.PI; if (Math.abs(d) > Math.PI - .2) { d = Math.abs(d); if (flip) d -= 2 * Math.PI; }
    return Array.from({ length: 17 }, (_, i) => { const t = i / 16, th = a + d * t * t * (3 - 2 * t), r = rho + ((t < .5 ? ra : rb) - rho) * Math.abs(2 * t - 1) ** 3; return [c[0] + r * Math.cos(th), c[1] + r * Math.sin(th)]; }); }
  const poly2 = (pts, out) => pts.forEach((p, i) => out.push([i ? "L" : "M", p[0], p[1]])), flipOf = h => ((h.q * 7 + h.r * 13) & 1) == 1;
  // icone: una per casella, quella della classe prevalente; dove c'e' un abitato resta solo l'abitato (paintTowns)
  function paintIcons(M, lvd, L, riv = []) { if (M.px(L) < ICON_MIN) return; const fields = [], rest = [];
    for (const h of lvd.hexes) { if (!M.on(L, h)) continue; if (hasSym(h, L)) rest.push(h); else if (h.cov == 1 && !(h.cnt && isWater(h))) fields.push(h); }
    if (fields.length) M.tex(L, fields, TEX.solchi, ink().field);
    if (mono()) { const by = {}; for (const s of riv) if (s.h.cov == 1 && !hasSym(s.h, L)) poly2(s.pts, by[hexColor(s.h, L)] = by[hexColor(s.h, L)] || []); for (const c in by) M.path(by[c], { stroke: c, w: .2 * M.cell(L), join: "round" }); } // i solchi si aprono dove passa un fiume
    for (const h of rest) { if (st.show.towns && settle(h, L)) continue; const b = M.basis(L, h.q, h.r); if (b) GLYPH[h.cov](M, b[0], b[1], st.fit * Math.hypot(b[2], b[3])); } }
  // fiumi: da centro a centro casella lungo la discesa; niente fiumi nell'acqua (v0.21) e verso il mare il fiume si ferma alla costa (meta' tratto)
  function riverSegs(M, L, lvd, thr) { const segs = [];
    lvd.hexes.forEach((h, i) => { if (h.riv < thr || !h.down || h.cov == 9 || isWater(h)) return;
      const dn = h.down.ll ? null : lvd.hexes[h.down.i], a = M.center(L, h.q, h.r); let b = dn ? M.center(L, dn.q, dn.r) : M.ll(h.down.ll);
      if (dn && isWater(dn)) b = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      segs.push({ a, b, nav: !!h.nav, h, dn, ek: dn ? ekey(i, h.down.i) : null }); });
    return segs; }
  // i fiumi casella per casella: ogni affluente entra dal suo lato ed esce da quello della discesa. Il ramo piu' grosso prende lo spessore del tratto a valle
  function riverPieces(M, L, segs) { const d = M.cell(L), out = [], own = new Map(), into = new Map(), mid = s => { const x = s.b[0] - s.a[0], y = s.b[1] - s.a[1], l = Math.hypot(x, y) || 1; return [s.a[0] + x / l * d / 2, s.a[1] + y / l * d / 2]; };
    for (const s of segs) { own.set(s.h, s); if (s.dn && !isWater(s.dn)) (into.get(s.dn) || into.set(s.dn, []).get(s.dn)).push(s); }
    for (const h of new Set([...own.keys(), ...into.keys()])) { if (!M.on(L, h)) continue; const o = own.get(h), ins = (into.get(h) || []).sort((a, b) => b.h.riv - a.h.riv), c = M.center(L, h.q, h.r), rho = hasSym(h, L) ? ringR() * d : 0, q = o && mid(o);
      if (!ins.length) out.push({ h, nav: o.nav, pts: bend(c, null, q, rho) }); ins.forEach((s, i) => out.push({ h, nav: i || !o ? s.nav : o.nav, pts: bend(c, mid(s), q, rho, flipOf(h)) })); }
    return out; }
  // linea ondulata lungo una spezzata (acqua in bianco e nero): onde intere, ampiezza zero ai capi, cosi' i tratti si saldano
  function wave(pts, d, out) { const cum = [0]; for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])); const l = cum[cum.length - 1]; if (!l) return; const n = Math.max(1, Math.round(l / (.33 * d))), N = n * 12; let k = 1;
    for (let i = 0; i <= N; i++) { const s = l * i / N; while (k < pts.length - 1 && cum[k] < s) k++; const a = pts[k - 1], b = pts[k], g = cum[k] - cum[k - 1] || 1, t = (s - cum[k - 1]) / g, o = .036 * d * Math.sin(2 * Math.PI * n * (i / N - 1)); out.push([i ? "L" : "M", a[0] + (b[0] - a[0]) * t - (b[1] - a[1]) / g * o, a[1] + (b[1] - a[1]) * t + (b[0] - a[0]) / g * o]); } }
  // fiumi. A colori: stesso azzurro e spessore, i non navigabili tratteggiati. In bianco e nero la forma dice «acqua» (linea ondulata) e lo spessore dice se si naviga
  function paintRivers(M, L, segs, riv) { const d = M.cell(L), w = M.line(.065 * d, L), bw = mono();
    for (const nav of [false, true]) { const c = [], wavy = bw && M.px(L) >= ICON_MIN; if (riv) { for (const s of riv) if (s.nav === nav) wavy ? wave(s.pts, d, c) : poly2(s.pts, c); } else for (const s of segs) if (s.nav === nav) c.push(["M", ...s.a], ["L", ...s.b]);
      if (c.length) M.path(c, { stroke: ink().river, w: bw ? M.line((nav ? .08 : .035) * d, L) : w, cap: "round", join: "round", dash: nav || bw ? null : [w * 2.4, w * 1.9] }); } }
  // due sole classi: strada (c 2-3) continua e sentiero (c 1, solo se acceso e ai livelli piccoli) tratteggiato. Alle scale grandi restano solo
  // le strade piu' importanti. Sullo stesso tratto di un fiume la strada si sposta di lato
  const roadList = (M, L, lvd) => st.show.roads ? lvd.roads.filter(([a, b, c]) => !(c == 1 && (!st.show.paths || L >= 6)) && !(c == 2 && L >= 7) && (M.on(L, lvd.hexes[a]) || M.on(L, lvd.hexes[b]))) : [];
  // in bianco e nero la strada e' la doppia linea delle carte topografiche: corpo bianco tra due righe nere, sempre diritta; agli incroci il corpo resta aperto
  function paintRoads(M, L, lvd, roads, rivE, riv) { const d = M.cell(L), w = M.line(.06 * d, L), cm = { 1: [], 2: [] }, twin = mono() && M.px(L) >= ICON_MIN;
    const arms = new Map(), arm = (h, p, c) => { if (M.on(L, h)) (arms.get(h) || arms.set(h, []).get(h)).push({ p, c }); };
    for (const [a, b, c] of roads) { const ha = lvd.hexes[a], hb = lvd.hexes[b], p = M.center(L, ha.q, ha.r), q = M.center(L, hb.q, hb.r), dx = q[0] - p[0], dy = q[1] - p[1], l = Math.hypot(dx, dy) || 1, o = rivE.has(ekey(a, b)) ? w * (twin ? 2.3 : 1.9) : 0, nx = -dy / l * o, ny = dx / l * o, k = c == 1 ? 1 : 2;
      if (!riv) { cm[k].push(["M", p[0] + nx, p[1] + ny], ["L", q[0] + nx, q[1] + ny]); continue; }
      const m = [(p[0] + q[0]) / 2 + nx, (p[1] + q[1]) / 2 + ny]; arm(ha, m, k); arm(hb, m, k); }
    // dentro ogni casella: al centro se e' libera; attorno al simbolo, collegando ogni braccio al successivo; fino alle case se c'e' un abitato. Dove passa anche un fiume il giro e' piu' largo
    const wetH = new Set((riv || []).map(s => s.h));
    for (const [h, as] of arms) { const c = M.center(L, h.q, h.r), sym = hasSym(h, L), fl = flipOf(h), town = sym && st.show.towns && (h.cov == 0 || settle(h, L)), rho = (sym ? ringR() + (wetH.has(h) && !town ? .1 : 0) : wetH.has(h) ? .17 : 0) * d;
      if (!rho || town || as.length == 1) { for (const a of as) poly2(bend(c, a.p, null, town ? (st.fit + .02) * d : sym ? rho : 0), cm[a.c]); continue; }
      const ang = a => Math.atan2(a.p[1] - c[1], a.p[0] - c[0]), link = (a, b, k) => poly2(bend(c, a.p, b.p, rho, fl), cm[k]);
      const chain = (l, k) => { l.sort((a, b) => ang(a) - ang(b)); let g = -1, at = 0; l.forEach((a, i) => { const e = (ang(l[(i + 1) % l.length]) - ang(a) + 2 * Math.PI) % (2 * Math.PI); if (e > g) { g = e; at = i; } }); for (let i = 1; i < l.length; i++) link(l[(at + i) % l.length], l[(at + i + 1) % l.length], k); };
      const main = as.filter(a => a.c == 2), small = as.filter(a => a.c == 1); if (main.length > 1) chain(main, 2); else if (main.length) poly2(bend(c, main[0].p, null, rho), cm[2]);
      if (!main.length) chain(small, 1); else for (const a of small) { let b = main[0], bd = 9; for (const m of main) { const e = Math.abs(((ang(m) - ang(a) + 3 * Math.PI) % (2 * Math.PI)) - Math.PI); if (e < bd) { bd = e; b = m; } } link(a, b, 1); } }
    if (cm[1].length) M.path(cm[1], { stroke: ink().road, w: twin ? w * .45 : w * .75, dash: twin ? [w * 1.3, w] : [w * 2, w * 2] }); if (cm[2].length) { M.path(cm[2], { stroke: ink().road, w: twin ? .1 * d : w, cap: "round" }); if (twin) M.path(cm[2], { stroke: "#fff", w: .06 * d, cap: "round" }); } }
  // CURVE DI LIVELLO (v0.24): la quota senza colore, come sulle carte topografiche. Dalle quote medie delle caselle di questo livello (triangoli tra tre centri vicini);
  // equidistanza: il passo tondo che divide in circa dieci il dislivello del livello e che lascia al massimo tre curve tra due caselle vicine (sulle montagne viste da
  // lontano sarebbero una macchia nera). Le quote si ammorbidiscono con le sei caselle attorno, solo per il disegno: senza, le curve fanno spigoli a ogni casella
  const STEPM = [5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000], DIRS = [[1, 0], [0, 1], [-1, 1], [-1, 0], [0, -1], [1, -1]];
  function contourStep(lvd) { if (lvd.cstep) return lvd.cstep; const df = [], el = [], pc = (a, p) => a.length ? a.sort((x, y) => x - y)[Math.floor((a.length - 1) * p)] : 0;
    for (const h of lvd.hexes) { const e0 = isWater(h) ? 0 : Math.max(0, h.elev); let s = 2 * e0, n = 2; for (const [dq, dr] of DIRS) { const i = lvd.idx.get(H.key(h.q + dq, h.r + dr)); if (i === undefined) continue; const o = lvd.hexes[i], e = isWater(o) && o.cnt[9] ? 0 : Math.max(0, o.elev); s += e; n++; }
      h.es = isWater(h) ? Math.max(0, h.elev) : s / n; if (h.n && !isWater(h)) el.push(h.es); }
    for (const h of lvd.hexes) for (const [dq, dr] of DIRS.slice(0, 3)) { const i = lvd.idx.get(H.key(h.q + dq, h.r + dr)); if (i !== undefined) df.push(Math.abs(lvd.hexes[i].es - h.es)); }
    const want = Math.max((pc(el, .98) - pc(el, .02)) / 10, pc(df, .97) / 3); return lvd.cstep = STEPM.find(s => s >= want) || 2000; }
  function paintContours(M, L, lvd) { const s = contourStep(lvd), d = M.cell(L), thin = [], bold = [];
    const edge = (p, q, z) => { const t = (z - p[2]) / (q[2] - p[2]); return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]; };
    for (const h of lvd.hexes) { if (!M.on(L, h)) continue; const nb = (dq, dr) => { const i = lvd.idx.get(H.key(h.q + dq, h.r + dr)); return i === undefined ? null : lvd.hexes[i]; }, P3 = o => [...M.center(L, o.q, o.r), o.es];
      const c = nb(0, 1); if (!c) continue; for (const b of [nb(1, 0), nb(-1, 1)]) { if (!b) continue; const v = [P3(h), P3(b), P3(c)].sort((x, y) => x[2] - y[2]); if (v[0][2] == v[2][2]) continue;
        for (let k = Math.max(1, Math.ceil(v[0][2] / s)); k * s < v[2][2]; k++) { const z = k * s; if (z <= v[0][2]) continue; const p = edge(v[0], v[2], z), q = z < v[1][2] ? edge(v[0], v[1], z) : v[2][2] > v[1][2] ? edge(v[1], v[2], z) : v[1]; (k % 5 ? thin : bold).push(["M", ...p], ["L", q[0], q[1]]); } } }
    const w = M.line(.012 * d, L) * (M.px(L) < 40 ? .5 : 1); if (thin.length) M.path(thin, { stroke: ink().contour, w, cap: "round" }); if (bold.length) M.path(bold, { stroke: ink().contour, w: w * 2.2, cap: "round" }); }
  // abitati: solo dove l'abitato e' la classe della casella (regola di densita', settle); il nome della citta' e' un toponimo
  function paintTowns(M, L, lvd) { if (M.px(L) <= 6) return; M.open("towns");
    for (const h of lvd.hexes) { const k = settle(h, L); if (!k || !M.on(L, h)) continue; const c = M.basis(L, h.q, h.r); if (!c) continue; const s = st.fit * Math.hypot(c[2], c[3]); house(M, c[0], c[1], s, !!h.town); if (h.town && h.name) M.label(h, c, s); }
    M.close("towns"); }
  // ---- LATI TRA DUE CASELLE (v0.23): PENDENZA = una linea sul lato; CORRENTE = un triangolino pieno che dice da che parte si scende
  // Pendenza (ipotesi): salto di quota media / distanza tra i centri. Intralcio dal 20% (Tobler: a piedi gia' ~2,5 km/h) = linea tratteggiata,
  // Ostacolo dal 40% (servono mani o un sentiero) = linea piena. A livelli grandi la media appiattisce: e' coerente con la scala
  const SLOPE = [0.40, 0.20];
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
    const t = d / Math.sqrt(3) / 7; if (cm[1].length) M.path(cm[1], { stroke: ink().slope, w: M.line(.05 * d, L), dash: [t, t] }); if (cm[0].length) M.path(cm[0], { stroke: ink().slope, w: M.line(.075 * d, L), cap: "round" }); }
  // il triangolo sta nella casella che riceve la discesa: base al centro del lato, punta verso il suo centro. Uno per lato; prende il colore di cio' che
  // accompagna (fiume o pendenza). Se sul lato ci sono tutti e due vale il verso del fiume, che e' quello vero dell'acqua
  function paintFlow(M, L, segs, edges) { const d = M.cell(L), done = new Set(), cm = { flow: [], slope: [] };
    const tri = (h, o, k, col, big) => { if (k < 0) return; const p = M.corners(L, h.q, h.r), a = p[k], b = p[(k + 1) % 6], c = M.center(L, o.q, o.r), mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, l = Math.hypot(c[0] - mx, c[1] - my) || 1, ux = (c[0] - mx) / l, uy = (c[1] - my) / l, w = (big ? .13 : .1) * d, t = (big ? .19 : .14) * d; // sui navigabili piu' grande, o in bianco e nero sparisce nella linea
     
      cm[col].push(["M", mx - uy * w, my + ux * w], ["L", mx + uy * w, my - ux * w], ["L", mx + ux * t, my + uy * t], ["Z"]); };
    for (const s of segs) if (s.dn && !isWater(s.dn) && M.on(L, s.h)) { done.add(s.ek); tri(s.h, s.dn, edgeOf(s.h, s.dn), "flow", s.nav && mono()); }
    for (const e of edges) if (!done.has(e.ek)) tri(e.h, e.o, e.k, "slope");
    for (const col in cm) if (cm[col].length) M.path(cm[col], { fill: ink()[col] }); }
  // LA SCENA DI UN LIVELLO, uguale per schermo ed export. riv = fiumi casella per casella, solo dove si vedono i simboli (altrimenti linee da centro a centro).
  // Ordine: acqua, curve di livello, campi e simboli, pendenze, fiumi, strade, verso della discesa, abitati
  function paintScene(M, L, lvd, vis) { const px = M.px(L), plain = st.style == "B" && st.view == "cov", segs = st.show.rivers ? riverSegs(M, L, lvd, M.thr(L)) : [], edges = st.show.slope && st.view == "cov" && px >= 10 ? slopeEdges(M, L, lvd) : [], roads = roadList(M, L, lvd), riv = plain && px >= ICON_MIN ? riverPieces(M, L, segs) : null;
    paintWater(M, L, vis); if (plain && st.show.contour && !(mono() && st.shade) && px >= 6) paintContours(M, L, lvd);
    if (plain) { if (px >= ICON_MIN) paintIcons(M, lvd, L, riv); else M.dots(L, vis); }
    if (px < 1.5) return; // da cosi' lontano le linee coprirebbero tutto
    paintSlopes(M, L, edges); paintRivers(M, L, segs, riv); paintRoads(M, L, lvd, roads, new Set(segs.map(s => s.ek).filter(Boolean)), riv);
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
      basis: (L, q, r) => basis(geo(L, q, r)),
      tex(L, hs, T, color) { let d = 0; x.beginPath(); for (const h of hs) { const b = basis(geo(L, h.q, h.r)); if (!b) continue; d = d || Math.hypot(b[2], b[3]); for (const s of T.segs) { x.moveTo(b[0] + s[0] * b[2] + s[1] * b[4], b[1] + s[0] * b[3] + s[1] * b[5]); x.lineTo(b[0] + s[2] * b[2] + s[3] * b[4], b[1] + s[2] * b[3] + s[3] * b[5]); } }
        x.lineWidth = Math.max(.5, T.w * d); x.strokeStyle = color; x.lineCap = "round"; x.stroke(); x.lineCap = "butt"; },
      dots(L, hs) { drawDots(x, { hexes: hs }, L, mg, M.px(L)); },
      corners: (L, q, r) => geo(L, q, r).v.map(ll => M.ll(ll)),
      // a gruppi di 500, e sotto i 3 px un quadratino al posto dell'esagono: un tracciato solo con 15.000 caselle minuscole fermava la pagina per un secondo
      fill(L, hs, color) { x.fillStyle = color; const px = M.px(L); if (px < 3) { const s = Math.max(1, px * 1.08), o = s / 2; for (const h of hs) { const p = PC(geo(L, h.q, h.r)); x.fillRect(p.x - o, p.y - o, s, s); } return; }
        for (let i = 0; i < hs.length; i += 500) { x.beginPath(); for (let j = i; j < Math.min(hs.length, i + 500); j++) pathHex(x, geo(L, hs[j].q, hs[j].r)); x.fill(); } },
      path(cmds, s) { x.beginPath();
        for (const c of cmds) switch (c[0]) { case "M": x.moveTo(c[1], c[2]); break; case "L": x.lineTo(c[1], c[2]); break; case "Q": x.quadraticCurveTo(c[1], c[2], c[3], c[4]); break;
          case "O": x.moveTo(c[1] + c[3], c[2]); x.arc(c[1], c[2], c[3], 0, 7); break; case "R": x.rect(c[1], c[2], c[3], c[4]); break; case "Z": x.closePath(); }
        if (s.fill) { x.fillStyle = s.fill; x.fill(); }
        if (s.stroke) { x.lineWidth = s.w; x.strokeStyle = s.stroke; x.lineCap = s.cap || "butt"; x.lineJoin = s.join || "miter"; x.setLineDash(s.dash || []); x.stroke(); x.setLineDash([]); } },
      open() { }, close() { },
      thr(L) { let Lvis = 1; while (Lvis < 10 && H.lv(Lvis).dist / mpp() < 10) Lvis++; return 25 * Math.pow(6, Math.max(L, Lvis) - 5); },
      label(h, c, r) { x.font = "italic 600 12px Georgia, serif"; x.textBaseline = "middle"; x.lineJoin = "round"; x.lineWidth = 3; x.strokeStyle = mono() ? "#fff" : "rgba(0,0,0,.65)"; x.strokeText(h.name, c[0] + r + 4, c[1]); x.fillStyle = mono() ? "#111" : "#fff"; x.fillText(h.name, c[0] + r + 4, c[1]); }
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
      corners: pts,
      basis: (L2, q, r) => { const [a, b] = H.toXY(L2, q, r), d = H.lv(L2).dist; return [X(a), Y(b), d, 0, 0, -d]; },
      // una trama si scrive una volta sola (defs) e ogni casella la richiama: il file resta piccolo
      tex(L2, hs, T, color) { const id = "t" + (++M.nt), d = H.lv(L2).dist; out.push(`<defs><path id="${id}" d="${T.segs.map(s => `M${s[0].toFixed(4)} ${(-s[1]).toFixed(4)}L${s[2].toFixed(4)} ${(-s[3]).toFixed(4)}`).join("")}"/></defs><g fill="none" stroke="${color}" stroke-width="${T.w}" stroke-linecap="round">`);
        for (const h of hs) { const [a, b] = H.toXY(L2, h.q, h.r); out.push(`<use href="#${id}" transform="translate(${n(X(a))} ${n(Y(b))}) scale(${n(d)})"/>`); } out.push("</g>"); },
      nt: 0, dots() { },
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
    M.out.push(`<g stroke="${mono() ? "#000" : "#fff"}" stroke-opacity="${mono() ? ".22" : ".6"}" stroke-width="${M.n(dist * 0.012)}">`); paintFills(M, L, hs); M.out.push("</g>");
    paintScene(M, L, lvd, hs);
    return { L, body: M.out.join("\n"), vw: M.n(M.w), vh: M.n(M.hh), w: M.w, hh: M.hh };
  }

  // ================================================================ SOLO CANVAS: pallini, bordi, dettaglio fine
  let OC = null; function offCanvas(x) { if (!OC) OC = document.createElement("canvas"); if (OC.width != x.canvas.width || OC.height != x.canvas.height) { OC.width = x.canvas.width; OC.height = x.canvas.height; } return OC; }
  // campione per la legenda: il simbolo (o il pattern, in un esagono) come sulla mappa
  const glyphCache = {}; function glyphURL(k) { const id = k; if (!glyphCache[id]) { const c = document.createElement("canvas"); c.width = c.height = 48; const x = c.getContext("2d"), M = canvasMedium(x, 0), paper = mono() ? "#fff" : "#f2efe6";
      if (k == 1 || k == 7) { const d = 41, T = k == 7 ? TEX.water : TEX.solchi; M.path(HX.map(([a, b], i) => [i ? "L" : "M", 24 + a * d, 24 - b * d]).concat([["Z"]]), { fill: paper });
        M.path(T.segs.flatMap(s => [["M", 24 + s[0] * d, 24 - s[1] * d], ["L", 24 + s[2] * d, 24 - s[3] * d]]), { stroke: k == 7 ? ink().water : ink().field, w: T.w * d * 1.3 }); }
      else { M.path([O(24, 24, 24)], { fill: paper }); GLYPH[k](M, 24, 24, 17); } glyphCache[id] = c.toDataURL(); } return glyphCache[id]; }
  // caselle troppo piccole per un simbolo: un pallino del colore della copertura
  function drawDots(x, lvd, L, M, px) { if (mono() && st.shade) return; if (mono()) { const by = {}; for (const h of lvd.hexes) if (!(h.cov == 7 || h.cov == 9 || (h.cnt && isWater(h)))) (by[TONE[h.cov]] = by[TONE[h.cov]] || []).push(h); const Q = canvasMedium(x, M); for (const c in by) Q.fill(L, by[c].filter(h => Q.on(L, h)), c); return; }
    if (px < 3) return; const r = Math.max(1, px * 0.3), by = new Map();
    for (const h of lvd.hexes) { if (h.cov == 7 || h.cov == 9 || (h.cnt && isWater(h))) continue; const g = geo(L, h.q, h.r); if (!onScreen(g, M)) continue; const c = COV[h.cov][1]; (by.get(c) || by.set(c, []).get(c)).push(PC(g)); }
    for (const [c, list] of by) { x.fillStyle = c; x.beginPath(); for (const p of list) { x.moveTo(p.x + r, p.y); x.arc(p.x, p.y, r, 0, 7); } x.fill(); } }
  // ---------------------------------------------------------------- disegno del risultato (canvas)
  function drawResult(x, s) {
    const R = st.res, L = curLevel(); if (L < R.Lmin) { drawDetail(x, L); return; } if (L > R.Lsel) return; // solo il livello scelto: se non c'e', niente al suo posto
    const lvd = R.lv[L], mg = 1.3 * H.lv(L).dist / mpp() + 20, M = canvasMedium(x, mg), vis = lvd.hexes.filter(h => M.on(L, h));
    // riempimenti raggruppati per colore: un solo fill per colore invece di uno per casella
    paintFills(M, L, vis);
    // bordi delle caselle solo se le caselle sono abbastanza grandi: sotto gli 8 px la mappa si legge come un mosaico
    if (M.px(L) >= 8) hexLines(x, L, vis);
    paintScene(M, L, lvd, vis);
  }
  const hexLines = (x, L, hs) => { x.lineWidth = 0.5; x.strokeStyle = st.style == "B" && st.view == "cov" ? ink().edge : "rgba(255,255,255,.5)"; x.beginPath(); for (const h of hs) halfHex(x, geo(L, h.q, h.r)); x.stroke(); };
  // dettaglio fine sotto il livello piu' fine del motore (L1-L2, i dati stanno in generate.js): le caselle L4 gia' calcolate e in vista
  function drawDetail(x, L) {
    const mg = 1.3 * H.lv(L).dist / mpp() + 20, v4 = viewPad(4), M = canvasMedium(x, mg), plain = st.style == "B" && st.view == "cov";
    const seen = new Set(), F = st.res.fine;
    for (const d of Object.values(st.res.detail || {})) { const lvd = d.lv[L]; if (!lvd) continue; const c = H.center(4, d.q, d.r); if (!v4.contains(c)) continue;
      const small = F.Lsel < 4 && L < F.Lsel, inZone = h => { const [a, b] = H.ancestor(L, h.q, h.r, F.Lsel); return a == F.sel.q && b == F.sel.r; }, hs = lvd.hexes.filter(h => M.on(L, h) && (!small || inZone(h)));
      const groups = new Map(); for (const h of hs) { const col = hexColorD(h, L); (groups.get(col) || groups.set(col, []).get(col)).push(h); }
      for (const [col, list] of groups) M.fill(L, list, col);
      if (M.px(L) >= 8) hexLines(x, L, hs);
      if (plain) { waterFill(M, L, hs.filter(h => h.cov == 7 || h.cov == 9)); if (M.px(L) >= ICON_MIN) paintIcons(M, { hexes: hs }, L); else M.dots(L, hs); }
      if (st.show.hedges) for (const l of d.lines) { if (seen.has(l.id)) continue; seen.add(l.id); x.beginPath(); l.ll.forEach((p, j) => { const pp = P(p); j ? x.lineTo(pp.x, pp.y) : x.moveTo(pp.x, pp.y); });
        if (l.k == "siepe") { x.setLineDash([2, 3]); x.lineWidth = 3; x.strokeStyle = "#1d5a2a"; } else { x.setLineDash([]); x.lineWidth = 4; x.strokeStyle = "#4a4038"; } x.stroke(); x.setLineDash([]); } }
  }

  // ---------------------------------------------------------------- il disegno completo, a ogni mossa della mappa
  function draw(x, s, light) {
    x.clearRect(0, 0, s.x, s.y); HM.frame();
    const L = curLevel(), gInk = HM.baseKey() == "sat" && !(st.res && st.step == 7) ? "rgba(245,245,245," : "rgba(15,15,15,";
    if (!light) HM.levelUI(L);
    // 1. risultato storico a esagoni
    if (st.res && st.step == 7) { const keep = light && OC && OC.width == x.canvas.width && OC.height == x.canvas.height, oc = offCanvas(x), ox = oc.getContext("2d"); if (!keep) { ox.setTransform(1, 0, 0, 1, 0, 0); ox.clearRect(0, 0, oc.width, oc.height); ox.setTransform(x.getTransform());
      drawResult(ox, s); HM.legend(); } x.save(); x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = st.opacity; x.drawImage(oc, 0, 0); x.restore(); }
    // 2. griglia: caselle del livello corrente e confini esatti dei loro padri
    if (st.gridOn) {
      const L = Math.max(curLevel(), minVisLevel()), vis = visible(L, 9000); // la griglia vuota resta leggibile anche da lontano
      if (vis) { const [OX, OY] = frameOff();
        // griglia snella: solo le Y negli incroci di tre caselle (bracci lunghi st.yArm del lato)
        x.lineWidth = 0.9; x.strokeStyle = gInk + "0.55)"; x.beginPath(); for (const [q, r] of vis) yHex(x, geo(L, q, r), st.yArm); x.stroke();
        if (L < 10) { // confine della regione (i 25 figli di un padre): il tratto centrale di ogni lato di confine, piu' spesso
          x.lineWidth = 0.9; x.strokeStyle = gInk + "0.9)"; x.beginPath();
          for (const [q, r] of vis) { const g = geo(L, q, r), m = regionMask(g); if (!m) continue; HM.proj(g); if (g.bad) continue; const v = g.p6;
            for (let k = 0; k < 6; k++) { if (!(m & (1 << k))) continue; const a = v[k], b = v[(k + 1) % 6];
              x.moveTo(a[0] + (b[0] - a[0]) * 0.32 - OX, a[1] + (b[1] - a[1]) * 0.32 - OY); x.lineTo(a[0] + (b[0] - a[0]) * 0.68 - OX, a[1] + (b[1] - a[1]) * 0.68 - OY); } }
          x.stroke();
        }
      }
    }
    // 2b. griglia nascosta: la casella centrata sotto il mouse e il contorno dei suoi 25 figli
    if (st.tpl) drawTpl(x); if (st.hover) drawHover(x);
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
  // Ispeziona: la casella sotto il mouse, con copertura e quota in una riga
  function drawHover(x) { const { L, h, text, at } = st.hover, g = geo(L, h.q, h.r); x.save(); x.lineJoin = "round"; x.beginPath(); pathHex(x, g); x.lineWidth = 5; x.strokeStyle = "rgba(255,255,255,.9)"; x.stroke(); x.lineWidth = 2.4; x.strokeStyle = "#c9a227"; x.stroke();
    const p = P(at); x.font = "600 13px Inter, system-ui, sans-serif"; x.textBaseline = "middle"; const w = x.measureText(text).width; x.fillStyle = "rgba(15,15,15,.86)"; x.fillRect(p.x + 16, p.y + 14, w + 14, 22); x.fillStyle = "#fff"; x.fillText(text, p.x + 23, p.y + 25); x.restore(); }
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

  Object.assign(HM, { PCOL, draw, drawResult, hypso, rgb, setPalette, inkCanvas, INK_DEFS, SEPIA, hexColor, glyphURL, sceneSvg, canvasMedium, svgMedium, GLYPH, TEX, contourStep, mono, greyOf });
})();
