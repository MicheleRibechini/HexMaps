// HexMaps: disegno della mappa a esagoni (v0.22).
// Le FORME (caselle, icone delle coperture, tratteggio dell'acqua, fiumi, strade, abitati) sono descritte una volta sola, qui; due «pennelli»
// le dipingono: canvasMedium (lo schermo) e svgMedium (l'export). Un'icona nuova o cambiata appare quindi in tutti e due.
// Il pennello porta con se' lo spazio (pixel dello schermo oppure metri della griglia) e lo stile delle linee (spessori, colori, tratteggi).
// Restano solo sul canvas, perche' dipendono dallo schermo: griglia, sagoma del mouse, bordi delle caselle, pallini, pendenze, frecce, dettaglio fine, percorso.
(function () {
  "use strict";
  const HM = window.HM, { H, $, st, map, geo, border, visible, P, frameOff, PC, onScreen, pathHex, yHex, halfHex, regionMask, hexPts, viewPad, curLevel, selLevel, resLevel, mpp, COV, TER, PACE, isWater, settle, reqRedraw } = HM;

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
    if (st.iconMode == "col" && H.lv(curLevel()).dist / mpp() < 16 && h.cov != 7) return COV[h.cov][1]; return rgb(hypso(h.elev)); }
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
  // Le misure delle icone sono pensate in pixel di schermo e moltiplicate per M.u (unita' per pixel del pennello: canvas 1; SVG la taglia della casella / 30).
  const O = (x, y, r) => ["O", x, y, r];
  // acqua: righe leggermente a zigzag (motivo di 12×6 px che si ripete)
  const WATER = { w: 12, h: 6, pts: [[0, 3.6], [3, 2.2], [6, 3.6], [9, 2.2], [12, 3.6]], col: "#1f5a9e", lw: 1.2 };
  const HATCH_CSS = `url('data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${WATER.w}" height="${WATER.h}"><polyline points="${WATER.pts.map(p => p.join(",")).join(" ")}" fill="none" stroke="${WATER.col}" stroke-width="${WATER.lw}"/></svg>`)}')`;
  // abitato: una casa (citta' grande, villaggio piccolo)
  function house(M, c, r, fill) { const [x, y] = c;
    M.path([["M", x - r, y + r * .8], ["L", x - r, y - r * .15], ["L", x, y - r], ["L", x + r, y - r * .15], ["L", x + r, y + r * .8], ["Z"]], { fill, stroke: "#fff", w: M.houseW(r) }); }
  // direzione dei tratti del campo: (q - r) mod 3 colora la griglia esagonale con 3 colori, due vicine non hanno mai la stessa direzione
  const fieldDir = h => (((h.q - h.r) % 3) + 3) % 3, FIELD_AN = [0, Math.PI / 2, Math.PI / 4];
  // righe parallele alternate chiaro/scuro (grano), centrate in (c, y), raggio rad, angolo an, passo sp; ritagliate sul contorno poly
  function hatchField(M, c, y, rad, an, sp, poly) { const ux = Math.cos(an), uy = Math.sin(an), nx = -uy, ny = ux, light = [], dark = [];
    for (let k = -Math.ceil(rad / sp); k * sp <= rad; k++) { const ox = c + nx * k * sp, oy = y + ny * k * sp; ((k & 1) ? dark : light).push(["M", ox - ux * rad, oy - uy * rad], ["L", ox + ux * rad, oy + uy * rad]); }
    const w = Math.max(M.u, sp * .42);
    M.clip(poly, () => { M.path(light, { stroke: "#e8c95e", w }); M.path(dark, { stroke: "#8f6d14", w }); }); }
  // icone per classe di copertura (impianto: si possono cambiare qui, una funzione per classe). Firma: (pennello, x, y, raggio, direzione)
  const GLYPH = {
    0: (M, c, y, s) => M.path([["M", c - s, y + s * .8], ["L", c - s, y - s * .1], ["L", c, y - s], ["L", c + s, y - s * .1], ["L", c + s, y + s * .8], ["Z"]], { fill: "#7a2a22" }),
    // campo (v0.21): tratti dorati dritti, chiaro e scuro alternati, come il grano; nella mappa riempiono la casella (fieldHatch)
    1: (M, c, y, s, dir = 0) => hatchField(M, c, y, s * 1.3, FIELD_AN[dir], s * .34, [[c - s * .85, y - s * .85], [c + s * .85, y - s * .85], [c + s * .85, y + s * .85], [c - s * .85, y + s * .85]]),
    2: (M, c, y, s) => { M.path([["R", c - s * .1, y + s * .1, s * .2, s * .8]], { fill: "#5b3a1e" }); M.path([O(c, y - s * .2, s * .62)], { fill: "#4f8a2e" });
      M.path([[-.3, -.35], [.28, -.1], [0, .12], [.1, -.55]].map(([dx, dy]) => O(c + dx * s, y + dy * s, s * .12)), { fill: "#c0392b" }); },
    3: (M, c, y, s) => M.path([-0.55, 0.55].flatMap(d => [["M", c + d * s - s * .3, y - s * .3], ["L", c + d * s, y + s * .4], ["L", c + d * s + s * .3, y - s * .3]]), { stroke: "#3f7a22", w: 1.3 * M.u }),
    4: (M, c, y, s) => M.path([[-.6, -.3], [.1, -.6], [.6, .1], [-.2, .4], [.4, .7]].map(([dx, dy]) => O(c + dx * s, y + dy * s, s * .14)), { fill: "#7d5a3c" }),
    // bosco (v0.21): triangolo verde alto, senza tronco
    5: (M, c, y, s) => M.path([["M", c, y - s], ["L", c + s * .42, y + s * .8], ["L", c - s * .42, y + s * .8], ["Z"]], { fill: "#1f5a2c" }),
    6: (M, c, y, s) => M.path([-.45, .45].flatMap(d => [["M", c - s * .9, y + d * s], ["L", c + s * .9, y + d * s]]).concat([["M", c, y - s * .45], ["L", c, y - s], ["M", c, y - s * .45], ["L", c - s * .35, y - s * .9], ["M", c, y - s * .45], ["L", c + s * .35, y - s * .9]]), { stroke: "#1f6f8a", w: 1.3 * M.u }),
    10: (M, c, y, s) => M.path([0, 1, 2].flatMap(k => { const an = k * Math.PI / 3; return [["M", c - Math.cos(an) * s * .8, y - Math.sin(an) * s * .8], ["L", c + Math.cos(an) * s * .8, y + Math.sin(an) * s * .8]]; }), { stroke: "#4a7fa0", w: 1.4 * M.u }),
    11: (M, c, y, s) => M.path([-.45, .1, .65].flatMap(d => [["M", c - s * .9, y + d * s], ["Q", c - s * .45, y + d * s - s * .35, c, y + d * s], ["Q", c + s * .45, y + d * s + s * .35, c + s * .9, y + d * s]]), { stroke: "#a8873a", w: 1.4 * M.u }),
    // roccia (v0.21): triangolo basso a base larga
    8: (M, c, y, s) => M.path([["M", c - s, y + s * .55], ["L", c, y - s * .35], ["L", c + s, y + s * .55], ["Z"]], { fill: "#666" })
  };
  // il campo riempie la casella: righe a 0.7 della casella, ritagliate sul suo contorno
  function fieldHatch(M, L, h, px) { const pts = M.hexPts(L, h.q, h.r); if (!pts) return; const c = M.center(L, h.q, h.r);
    hatchField(M, c[0], c[1], px * 0.7 * M.u, FIELD_AN[fieldDir(h)], Math.max(3, px * 0.09) * M.u, pts); }
  const ekey = (a, b) => a < b ? a + "," + b : b + "," + a;

  // ---------------------------------------------------------------- scene: cosa si disegna e dove (uguale per canvas e SVG)
  // caselle: un riempimento per colore
  function paintFills(M, L, hs) { const groups = new Map();
    for (const h of hs) { const c = hexColor(h, L); (groups.get(c) || groups.set(c, []).get(c)).push(h); }
    for (const [c, list] of groups) M.fill(L, list, c); }
  // acqua: tratteggio blu sopra il colore della quota (solo nello stile Quota)
  function paintWater(M, L, hs) { if (!(st.style == "B" && st.view == "cov")) return; const w = hs.filter(isWater); if (w.length) M.hatch(L, w); }
  // icone: una per casella, quella della classe prevalente (l'abitato lo disegna paintTowns); agg = icone di un livello piu' grosso, il campo resta un'icona
  function paintIcons(M, lvd, L, px, agg) {
    if (px < 16) return; const s = Math.min(9, px * 0.18) * M.u;
    for (const h of lvd.hexes) { if (!M.on(L, h)) continue; const c = M.center(L, h.q, h.r);
      if (h.cnt ? isWater(h) : h.cov == 7 || h.cov == 9) continue;
      // classe 0 = edifici del dettaglio fine: si disegna la casa del Villaggio
      const k = h.cov; if (k == 0 && !st.show.towns) continue; if (k == 1 && !agg) { fieldHatch(M, L, h, px); continue; } const f = GLYPH[k]; if (f) f(M, c[0], c[1], s, fieldDir(h)); }
  }
  // fiumi: da centro a centro casella lungo la discesa; niente fiumi nell'acqua (v0.21) e verso il mare il fiume si ferma alla costa (meta' tratto)
  function riverSegs(M, L, lvd, thr) { const segs = [];
    lvd.hexes.forEach((h, i) => { if (h.riv < thr || !h.down || h.cov == 9 || isWater(h)) return;
      const dn = h.down.ll ? null : lvd.hexes[h.down.i], a = M.center(L, h.q, h.r); let b = dn ? M.center(L, dn.q, dn.r) : M.ll(h.down.ll);
      if (dn && isWater(dn)) b = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      segs.push({ a, b, nav: !!h.nav, riv: h.riv, ek: h.down.ll ? null : ekey(i, h.down.i) }); });
    return segs; }
  // restituisce i lati dove una strada segue un fiume (la strada si sposta di lato)
  function paintRivers(M, L, lvd) { const segs = riverSegs(M, L, lvd, M.thr(L)); M.rivers(segs, L); return new Set(segs.map(s => s.ek).filter(Boolean)); }
  // due sole classi: strada (c 2-3) e sentiero (c 1, solo se acceso e ai livelli piccoli). Alle scale grandi restano solo le strade piu' importanti
  function paintRoads(M, L, lvd, rivE) { const segs = [];
    for (const [a, b, c] of lvd.roads) { if (c == 1 && (!st.show.paths || L >= 6)) continue; if (c == 2 && L >= 7) continue; const ha = lvd.hexes[a], hb = lvd.hexes[b];
      segs.push({ a: M.center(L, ha.q, ha.r), b: M.center(L, hb.q, hb.r), c, ek: ekey(a, b) }); }
    M.roads(segs, rivE, L); }
  // abitati: una casa solo dove l'abitato e' la classe della casella (regola di densita', settle); il nome della citta' resta come toponimo
  function paintTowns(M, L, lvd) { M.open("towns");
    for (const h of lvd.hexes) { if (!settle(h, L)) continue; const c = M.center(L, h.q, h.r), r = M.townR(h, L);
      if (r) house(M, c, r, h.town ? "#8e1f17" : "#6e2a2a");
      if (h.town && h.name) M.label(h, c, r); }
    M.close("towns"); }

  // ================================================================ PENNELLO CANVAS (schermo)
  let HATCH = null; // il motivo dell'acqua come immagine che si ripete
  function waterPattern(x) { if (!HATCH) { const c = document.createElement("canvas"); c.width = WATER.w; c.height = WATER.h; const y = c.getContext("2d"); y.strokeStyle = WATER.col; y.lineWidth = WATER.lw; y.lineJoin = "round";
      y.beginPath(); WATER.pts.forEach((p, i) => i ? y.lineTo(p[0], p[1]) : y.moveTo(p[0], p[1])); y.stroke(); HATCH = c; } return x.createPattern(HATCH, "repeat"); }
  // mg = margine in pixel oltre lo schermo entro cui una casella si disegna
  function canvasMedium(x, mg) {
    const lw = L => Math.max(1, Math.min(2.2, M.px(L) * 0.45)); // spessore costante sullo schermo; con caselle piccolissime le linee si assottigliano
    const M = {
      u: 1, x,
      px: L => H.lv(L).dist / mpp(),
      on: (L, h) => onScreen(geo(L, h.q, h.r), mg),
      center: (L, q, r) => { const p = PC(geo(L, q, r)); return [p.x, p.y]; },
      ll: ll => { const p = P(ll); return [p.x, p.y]; },
      hexPts: (L, q, r) => hexPts(geo(L, q, r)),
      fill(L, hs, color) { x.beginPath(); for (const h of hs) pathHex(x, geo(L, h.q, h.r)); x.fillStyle = color; x.fill(); },
      hatch(L, hs) { x.beginPath(); for (const h of hs) pathHex(x, geo(L, h.q, h.r)); x.fillStyle = waterPattern(x); x.fill(); },
      path(cmds, s) { x.beginPath();
        for (const c of cmds) switch (c[0]) { case "M": x.moveTo(c[1], c[2]); break; case "L": x.lineTo(c[1], c[2]); break; case "Q": x.quadraticCurveTo(c[1], c[2], c[3], c[4]); break;
          case "O": x.moveTo(c[1] + c[3], c[2]); x.arc(c[1], c[2], c[3], 0, 7); break; case "R": x.rect(c[1], c[2], c[3], c[4]); break; case "Z": x.closePath(); }
        if (s.fill) { x.fillStyle = s.fill; x.fill(); }
        if (s.stroke) { x.lineWidth = s.w; x.strokeStyle = s.stroke; x.lineCap = s.cap || "butt"; x.lineJoin = s.join || "miter"; x.setLineDash(s.dash || []); x.stroke(); } },
      clip(poly, fn) { x.save(); x.beginPath(); poly.forEach((p, i) => i ? x.lineTo(p[0], p[1]) : x.moveTo(p[0], p[1])); x.closePath(); x.clip(); fn(); x.restore(); },
      open() { }, close() { },
      // fiumi: stesso azzurro e stesso spessore; i non navigabili tratteggiati
      thr(L) { let Lvis = 1; while (Lvis < 10 && H.lv(Lvis).dist / mpp() < 10) Lvis++; return 25 * Math.pow(6, Math.max(L, Lvis) - 5); },
      rivers(segs, L) { x.lineCap = "round"; x.strokeStyle = "#3d8fd6"; x.lineWidth = lw(L);
        for (const nav of [false, true]) { x.setLineDash(nav ? [] : [5, 3]); x.beginPath(); for (const s of segs) if (s.nav === nav) { x.moveTo(s.a[0], s.a[1]); x.lineTo(s.b[0], s.b[1]); } x.stroke(); }
        x.setLineDash([]); x.lineCap = "butt"; },
      // un colore solo, niente bordo: strada bianca continua, sentiero bianco tratteggiato; sullo stesso tratto del fiume la strada e' spostata di lato
      roads(segs, rivE, L) { const w = lw(L); x.strokeStyle = "#ffffff";
        for (const cl of [1, 2]) { x.lineWidth = cl == 2 ? w : Math.max(1, w * 0.8); x.setLineDash(cl == 1 ? [4, 4] : []); x.beginPath();
          for (const s of segs) { if (cl == 1 ? s.c != 1 : s.c < 2) continue; let ox = 0, oy = 0;
            if (rivE.has(s.ek)) { const dx = s.b[0] - s.a[0], dy = s.b[1] - s.a[1], l = Math.hypot(dx, dy) || 1, o = w * 1.5 + 2; ox = -dy / l * o; oy = dx / l * o; }
            x.moveTo(s.a[0] + ox, s.a[1] + oy); x.lineTo(s.b[0] + ox, s.b[1] + oy); }
          x.stroke(); x.setLineDash([]); } },
      townR(h, L) { const px = M.px(L); if (px <= 6) return 0; return h.town ? Math.max(5, Math.min(px * 0.3, 4 + Math.sqrt(h.townPop) / 12)) : Math.max(2.5, Math.min(px * 0.16, 7)); },
      houseW: r => Math.max(1, r * .28),
      label(h, c, r) { x.font = "italic 600 12px Georgia, serif"; x.textBaseline = "middle"; x.lineWidth = 3; x.strokeStyle = "rgba(0,0,0,.65)"; x.strokeText(h.name, c[0] + r + 4, c[1]); x.fillStyle = "#fff"; x.fillText(h.name, c[0] + r + 4, c[1]); }
    };
    return M;
  }

  // ================================================================ PENNELLO SVG (export): metri della griglia, y verso nord, spessori in proporzione alla casella
  // Una casella = 30 «pixel» virtuali: le icone e il tratteggio dell'acqua hanno la stessa forma e le stesse proporzioni che sullo schermo a 30 px per casella
  function svgMedium(L, lvd) {
    const dist = H.lv(L).dist, u = dist / 30, out = [], defs = [], prec = dist < 4 ? 3 : dist < 40 ? 2 : 1, n = v => String(+v.toFixed(prec));
    let mx = 1e18, Mx = -1e18, my = 1e18, My = -1e18, clipN = 0, hatched = false;
    for (const h of lvd.hexes) for (const [a, b] of H.cornersXY(L, h.q, h.r)) { mx = Math.min(mx, a); Mx = Math.max(Mx, a); my = Math.min(my, b); My = Math.max(My, b); }
    const pad = dist * 0.6, X = a => a - mx + pad, Y = b => My - b + pad, w = Mx - mx + 2 * pad, hh = My - my + 2 * pad;
    const pts = (L2, q, r) => H.cornersXY(L2, q, r).map(([a, b]) => [X(a), Y(b)]), ptsD = p => "M" + p.map(c => n(c[0]) + " " + n(c[1])).join("L") + "Z";
    const M = {
      u, out, w, hh, n,
      px: () => 30,
      on: () => true,
      center: (L2, q, r) => { const [a, b] = H.toXY(L2, q, r); return [X(a), Y(b)]; },
      ll: ll => { const [a, b] = H.fwd(ll[0], ll[1]); return [X(a), Y(b)]; },
      hexPts: pts,
      fill(L2, hs, color) { for (const h of hs) out.push(`<path d="${ptsD(pts(L2, h.q, h.r))}" fill="${color}"><title>${H.id(L2, h.q, h.r)}</title></path>`); },
      hatch(L2, hs) { hatched = true; out.push(`<path d="${hs.map(h => ptsD(pts(L2, h.q, h.r))).join("")}" fill="url(#wh)"/>`); },
      path(cmds, s) { const d = cmds.map(c => c[0] == "Z" ? "Z" : c[0] == "O" ? `M${n(c[1] + c[3])} ${n(c[2])}A${n(c[3])} ${n(c[3])} 0 1 0 ${n(c[1] - c[3])} ${n(c[2])}A${n(c[3])} ${n(c[3])} 0 1 0 ${n(c[1] + c[3])} ${n(c[2])}` :
          c[0] == "R" ? `M${n(c[1])} ${n(c[2])}h${n(c[3])}v${n(c[4])}h${n(-c[3])}Z` : c[0] + c.slice(1).map(n).join(" ")).join("");
        out.push(`<path d="${d}" fill="${s.fill || "none"}"${s.stroke ? ` stroke="${s.stroke}" stroke-width="${n(s.w)}"${s.cap ? ` stroke-linecap="${s.cap}"` : ""}${s.join ? ` stroke-linejoin="${s.join}"` : ""}${s.dash ? ` stroke-dasharray="${s.dash.map(n).join(" ")}"` : ""}` : ""}/>`); },
      clip(poly, fn) { const id = "k" + (++clipN); out.push(`<clipPath id="${id}"><path d="${ptsD(poly)}"/></clipPath><g clip-path="url(#${id})">`); fn(); out.push("</g>"); },
      open(k) { if (k == "towns") out.push(`<g font-family="Georgia, serif" font-size="${n(dist * 0.42)}">`); },
      close(k) { if (k == "towns") out.push("</g>"); },
      thr: L2 => 25 * Math.pow(6, L2 - 5),
      rivers(segs, L2) { const thr = M.thr(L2); out.push(`<g stroke-linecap="round" fill="none">`);
        for (const s of segs) out.push(`<line x1="${n(s.a[0])}" y1="${n(s.a[1])}" x2="${n(s.b[0])}" y2="${n(s.b[1])}" stroke="${s.nav ? "#123a7a" : "#3b78c4"}" stroke-width="${n(dist * Math.min(0.22, 0.05 + Math.log10(s.riv / thr + 1) * 0.06))}"/>`);
        out.push("</g>"); },
      roads(segs) { out.push(`<g stroke-linecap="round">`);
        for (const s of segs) out.push(`<line x1="${n(s.a[0])}" y1="${n(s.a[1])}" x2="${n(s.b[0])}" y2="${n(s.b[1])}" stroke="${s.c >= 2 ? "#9b6438" : "#c9a47a"}" stroke-width="${n(dist * (s.c >= 2 ? 0.1 : 0.04))}"${s.c == 1 ? ` stroke-dasharray="${n(dist * .1)} ${n(dist * .1)}"` : ""}/>`);
        out.push("</g>"); },
      townR: h => dist * (h.town ? 0.16 : 0.1),
      houseW: r => r * .25,
      label(h, c, r) { const fs = dist * 0.42; out.push(`<text x="${n(c[0] + r * 1.6 + dist * 0.05)}" y="${n(c[1] + fs * .35)}" font-style="italic" fill="#111" stroke="#fff" stroke-width="${n(fs * .18)}" paint-order="stroke">${HM.esc(h.name)}</text>`); },
      defs: () => hatched ? `<pattern id="wh" patternUnits="userSpaceOnUse" width="${n(WATER.w * u)}" height="${n(WATER.h * u)}"><polyline points="${WATER.pts.map(p => n(p[0] * u) + "," + n(p[1] * u)).join(" ")}" fill="none" stroke="${WATER.col}" stroke-width="${n(WATER.lw * u)}" stroke-linejoin="round"/></pattern>` : ""
    };
    return M;
  }
  // l'intera scena della mappa a esagoni per l'export: stesso ordine di disegno dello schermo (caselle, acqua, icone, fiumi, strade, abitati)
  function sceneSvg() {
    const R = st.res, L = resLevel(), lvd = R.lv[L], dist = H.lv(L).dist, M = svgMedium(L, lvd), hs = lvd.hexes;
    M.out.push(`<g stroke="#fff" stroke-opacity=".6" stroke-width="${M.n(dist * 0.012)}">`); paintFills(M, L, hs); M.out.push("</g>");
    paintWater(M, L, hs);
    if (st.style == "B" && st.view == "cov") paintIcons(M, lvd, L, M.px(L));
    if (st.show.rivers) paintRivers(M, L, lvd);
    if (st.show.roads) paintRoads(M, L, lvd, new Set());
    if (st.show.towns) paintTowns(M, L, lvd);
    return { L, body: M.out.join("\n"), defs: M.defs(), vw: M.n(M.w), vh: M.n(M.hh), w: M.w, hh: M.hh };
  }

  // ================================================================ SOLO CANVAS: pallini, pendenze, frecce, bordi, dettaglio fine
  let OC = null; function offCanvas(x) { if (!OC) OC = document.createElement("canvas"); if (OC.width != x.canvas.width || OC.height != x.canvas.height) { OC.width = x.canvas.width; OC.height = x.canvas.height; } return OC; }
  const glyphCache = {}; function glyphURL(k) { if (!glyphCache[k]) { const c = document.createElement("canvas"); c.width = c.height = 28; const x = c.getContext("2d"); x.fillStyle = "#f2efe6"; x.fillRect(0, 0, 28, 28); GLYPH[k](canvasMedium(x, 0), 14, 14, 10); glyphCache[k] = c.toDataURL(); } return glyphCache[k]; }
  // caselle troppo piccole per un'icona: agg = icone del primo livello piu' grosso dove ci stanno (una ogni 25, 625... caselle);
  // dot = un pallino del colore della copertura al centro di ogni casella; col = sotto soglia il colore passa alla copertura; fit = nessuna icona
  function iconsSmall(x, L) { const R = st.res; let Lc = L; while (Lc < R.Lsel && H.lv(Lc).dist / mpp() < 16) Lc++;
    if (Lc > L && R.lv[Lc] && H.lv(Lc).dist / mpp() >= 16) paintIcons(canvasMedium(x, 1.3 * H.lv(Lc).dist / mpp() + 20), R.lv[Lc], Lc, H.lv(Lc).dist / mpp(), true); }
  function drawDots(x, lvd, L, M, px) { if (px < 3) return; const r = Math.max(1, px * 0.22), by = new Map();
    for (const h of lvd.hexes) { if (h.cov == 7 || h.cov == 9) continue; const g = geo(L, h.q, h.r); if (!onScreen(g, M)) continue; const c = COV[h.cov][1]; (by.get(c) || by.set(c, []).get(c)).push(PC(g)); }
    for (const [c, list] of by) { x.fillStyle = c; x.beginPath(); for (const p of list) { x.moveTo(p.x + r, p.y); x.arc(p.x, p.y, r, 0, 7); } x.fill(); } }
  // ---- pendenza tra caselle vicine (ipotesi): salto di quota media / distanza tra i centri.
  // Soglie dal testo HexMaps (SlopeStep): Intralcio dal 20% (Tobler: a piedi gia' ~2,5 km/h, marcia Lenta), Ostacolo dal 40% (servono mani o un sentiero).
  // Un colore solo, due forme: Intralcio = tratteggio sottile senza denti, Ostacolo = linea piena con denti.
  // I denti stanno dalla parte alta e puntano verso il basso, come le scarpate delle carte. A livelli grandi la media appiattisce: e' coerente con la scala.
  const SLOPE_COL = "#9b2d1f", SLOPE = [[0.40, SLOPE_COL, []], [0.20, SLOPE_COL, [3, 3]]];
  function slopeClass(a, b, d) { const s = Math.abs(a - b) / d; for (let k = 0; k < SLOPE.length; k++) if (s >= SLOPE[k][0]) return k; return -1; }
  function drawSlopes(x, lvd, L, M, px) {
    if (px < 10) return; const d = H.lv(L).dist, segs = [[], []];
    // niente pendenze con l'acqua (mare e laghi non hanno una quota di terra) ne' con caselle parziali al bordo della zona (media falsata)
    const ns = lvd.hexes.map(h => h.n || 0).sort((a, b) => a - b), full = ns[Math.floor(ns.length * 0.75)] || 0, wet = h => { const t = h.n || 1; return (h.cnt[7] + h.cnt[9]) / t >= 0.3; };
    for (const h of lvd.hexes) { const g = geo(L, h.q, h.r); if (!onScreen(g, M) || wet(h) || h.n < 0.6 * full) continue;
      for (let k = 0; k < 6; k++) { const [dq, dr] = H.EDGE_NB[k], j = lvd.idx.get(H.key(h.q + dq, h.r + dr)); if (j === undefined) continue; const o = lvd.hexes[j];
        if (o.elev >= h.elev || wet(o) || o.n < 0.6 * full) continue; const c = slopeClass(h.elev, o.elev, d); if (c < 0) continue; segs[c].push([g, k, o]); } } // un lato una volta: dalla casella alta
    x.save(); x.lineCap = "butt";
    for (let c = 1; c >= 0; c--) { if (!segs[c].length) continue; const [, col, dash] = SLOPE[c];
      x.strokeStyle = col; x.fillStyle = col; x.lineWidth = c == 0 ? 2.2 : 1.4; x.setLineDash(dash); x.beginPath(); const teeth = [], lows = [];
      for (const [g, k, o] of segs[c]) { const a = P(g.v[k]), b = P(g.v[(k + 1) % 6]), pc = PC(geo(L, o.q, o.r)); const ax = a.x + (b.x - a.x) * .1, ay = a.y + (b.y - a.y) * .1, bx = a.x + (b.x - a.x) * .9, by = a.y + (b.y - a.y) * .9;
        x.moveTo(ax, ay); x.lineTo(bx, by); const len = Math.hypot(bx - ax, by - ay), n = Math.max(1, Math.floor(len / (c == 0 ? 7 : 11))), mx = (ax + bx) / 2, my = (ay + by) / 2;
        let nx = pc.x - mx, ny = pc.y - my; const nl = Math.hypot(nx, ny) || 1; nx /= nl; ny /= nl; const ux = (bx - ax) / len, uy = (by - ay) / len, t = c == 0 ? 4.5 : 3.5;
        // Intralcio (v0.20): sotto la linea, dalla parte bassa, un secondo tratteggio staccato e lungo la meta', distante quanto i denti dell'Ostacolo
        if (c == 1) { const o = 4.5, h2 = len * 0.25; lows.push([mx - ux * h2 + nx * o, my - uy * h2 + ny * o, mx + ux * h2 + nx * o, my + uy * h2 + ny * o]); }
        if (c == 0) for (let i = 0; i < n; i++) { const f = (i + .5) / n, cx = ax + (bx - ax) * f, cy = ay + (by - ay) * f; teeth.push([cx - ux * t * .55, cy - uy * t * .55, cx + ux * t * .55, cy + uy * t * .55, cx + nx * t, cy + ny * t]); } }
      x.stroke(); if (lows.length) { x.lineWidth = 1.1; x.beginPath(); for (const [a1, a2, b1, b2] of lows) { x.moveTo(a1, a2); x.lineTo(b1, b2); } x.stroke(); }
      x.setLineDash([]); x.beginPath(); for (const [a1, a2, b1, b2, c1, c2] of teeth) { x.moveTo(a1, a2); x.lineTo(b1, b2); x.lineTo(c1, c2); x.closePath(); } x.fill(); }
    x.restore();
  }
  // verso della corrente: un ">" vicino a ogni lato da cui l'acqua esce (uno per corso d'acqua), mai nel mare
  function riverArrows(x, lvd, L, mg, thr) { const z = 5;
    for (const h of lvd.hexes) { if (!h.exits || h.cov == 9) continue; const g = geo(L, h.q, h.r); if (!onScreen(g, mg)) continue; const pc = P(g.c);
      for (const ex of h.exits) { if (ex.a < thr) continue; const va = P(g.v[ex.k]), vb = P(g.v[(ex.k + 1) % 6]), mx = (va.x + vb.x) / 2, my = (va.y + vb.y) / 2, ang = Math.atan2(my - pc.y, mx - pc.x);
        const cx = pc.x + (mx - pc.x) * 0.72, cy = pc.y + (my - pc.y) * 0.72;
        x.beginPath(); x.moveTo(cx - z * Math.cos(ang - 0.7), cy - z * Math.sin(ang - 0.7)); x.lineTo(cx, cy); x.lineTo(cx - z * Math.cos(ang + 0.7), cy - z * Math.sin(ang + 0.7));
        x.lineWidth = 1.6; x.strokeStyle = "#1f5fae"; x.stroke(); } } }

  // ---------------------------------------------------------------- disegno del risultato (canvas)
  function drawResult(x, s) {
    const R = st.res, L = resLevel(), lvd = R.lv[L], view = viewPad(L), mg = 1.3 * H.lv(L).dist / mpp() + 20, M = canvasMedium(x, mg);
    // riempimenti raggruppati per colore: un solo fill per colore invece di uno per casella
    const vis = [], rv = st.reveal, rp = rv ? (performance.now() - rv.t0) / rv.dur : 2; // caselle che compaiono a gruppi, in ordine sparso
    for (const h of lvd.hexes) { if (!onScreen(geo(L, h.q, h.r), mg)) continue; if (rp < 1 && ((h.q * 7919 + h.r * 104729) >>> 0) % 997 / 997 > rp) continue; vis.push(h); }
    paintFills(M, L, vis);
    if (rp < 1) { reqRedraw(); return; } if (rv) st.reveal = null;
    paintWater(M, L, vis);
    // bordi delle caselle solo se le caselle sono abbastanza grandi: sotto gli 8 px la mappa si legge come un mosaico
    if (H.lv(L).dist / mpp() >= 8) { x.lineWidth = 0.5; x.strokeStyle = "rgba(255,255,255,0.5)"; x.beginPath(); for (const h of vis) halfHex(x, geo(L, h.q, h.r)); x.stroke(); }
    const detOn = R.detail && (curLevel() <= 3 || curLevel() < R.Lmin);
    if (detOn) drawDetail(x, view);
    const px = H.lv(L).dist / mpp();
    // icone e pallini del motore dove il dettaglio fine non c'e' (ancora in download, o OSM non risponde): prima sparivano del tutto
    // appena partiva il dettaglio fine, e le caselle restavano vuote, «senza dati»
    let lvi = lvd; if (detOn && L <= 4) { const hs = lvd.hexes.filter(h => { const [a, b] = H.ancestor(L, h.q, h.r, 4); return !R.detail[H.id(4, a, b)]; }); lvi = { hexes: hs, idx: lvd.idx }; } else if (detOn) lvi = { hexes: [], idx: lvd.idx };
    if (st.style == "B" && st.view == "cov" && lvi.hexes.length) { if (px >= 16) paintIcons(M, lvi, L, px); else if (st.iconMode == "agg") iconsSmall(x, L); else if (st.iconMode == "dot") drawDots(x, lvi, L, mg, px); }
    // strade e fiumi: spessore costante sullo schermo a ogni zoom (non scala con le caselle)
    if (st.show.slope && st.view == "cov") drawSlopes(x, lvd, L, mg, px);
    // prima i fiumi, poi le strade sopra (niente ponti come segno: dove una strada passa un fiume si vedono le due linee incrociate)
    let rivE = new Set();
    if (st.show.rivers) { rivE = paintRivers(M, L, lvd); if (px > 22) riverArrows(x, lvd, L, mg, M.thr(L)); }
    if (st.show.roads) paintRoads(M, L, lvd, rivE);
    if (st.show.towns) paintTowns(M, L, lvd);
  }
  // dettaglio fine L1-L3 su una casella L4 (i dati stanno in generate.js): si ridisegnano le caselle L4 in vista
  function drawDetail(x, view) {
    const L = Math.max(1, curLevel()), mg = 1.3 * H.lv(L).dist / mpp() + 20, v4 = viewPad(4), M = canvasMedium(x, mg);
    const seen = new Set();
    for (const d of Object.values(st.res.detail)) { const lvd = d.lv[L]; if (!lvd) continue; const c = H.center(4, d.q, d.r); if (!v4.contains(c)) continue;
      const small = st.res.Lsel < 4 && L < st.res.Lsel, inZone = h => { const [a, b] = H.ancestor(L, h.q, h.r, st.res.Lsel); return a == st.res.sel.q && b == st.res.sel.r; };
      const groups = new Map(); for (const h of lvd.hexes) { if (!onScreen(geo(L, h.q, h.r), mg) || (small && !inZone(h))) continue; const col = hexColorD(h, L); (groups.get(col) || groups.set(col, []).get(col)).push(h); }
      for (const [col, list] of groups) M.fill(L, list, col);
      if (st.style == "B") { const hs = small ? lvd.hexes.filter(inZone) : lvd.hexes;
        const wet = hs.filter(h => (h.cov == 7 || h.cov == 9) && M.on(L, h)); if (wet.length) M.hatch(L, wet);
        const pxd = H.lv(L).dist / mpp(); if (pxd >= 16 || st.iconMode != "dot") paintIcons(M, { hexes: hs }, L, pxd); else drawDots(x, { hexes: hs }, L, mg, pxd); }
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
  function drawWait(x) { const t = st.plan && st.plan.top; if (!t || !st.gen || st.demLay) return; const L = Math.max(1, t.L - 1), ph = (performance.now() - st.gen.t0) / 1000;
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

  Object.assign(HM, { PCOL, draw, drawResult, hypso, rgb, setPalette, inkCanvas, INK_DEFS, SEPIA, hexColor, glyphURL, HATCH_CSS, sceneSvg, canvasMedium, svgMedium, paintIcons, GLYPH, fieldDir });
})();
