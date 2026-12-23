// HexMaps: il disegno sullo schermo, a ogni mossa della mappa: caselle in vista, griglia, sagoma del mouse, attesa, percorso; e la scena per l'export.
// Le forme stanno in shapes.js, i pennelli in brushes.js. Qui restano le cose che dipendono dallo schermo.
(function () {
  "use strict";
  const HM = window.HM, { H, st, geo, border, visible, P, frameOff, PC, pathHex, yHex, halfHex, regionMask } = HM;
  const { MAXVIS, curLevel, resLevel, minVisLevel, mpp, mono, ink, ICON_MIN, byElev, paintFills, waterFill, paintIcons, paintTowns, paintScene, paintSample, canvasMedium, svgMedium } = HM;

  // di un livello con tante caselle (una L7 ha 390.625 L3) si guardano solo quelle in vista
  const margin = L => 1.3 * H.lv(L).dist / mpp() + 20;
  const polyline = (x, pts) => pts.forEach((p, i) => i ? x.lineTo(p.x, p.y) : x.moveTo(p.x, p.y));
  const segments = (x, segs) => { for (const [a, b] of segs) polyline(x, [P(a), P(b)]); };

  // l'intera scena della mappa a esagoni per l'export: stesso ordine di disegno dello schermo
  function sceneSvg() {
    const R = st.res; let L = resLevel(); while (R.lv[L].hexes.length > MAXVIS) L++; // un file con centinaia di migliaia di caselle non si apre
    const lvd = R.lv[L], M = svgMedium(L, lvd), hs = lvd.hexes;
    M.out.push(`<g stroke="${mono() ? "#000" : "#fff"}" stroke-opacity="${mono() ? ".22" : ".6"}" stroke-width="${M.n(H.lv(L).dist * 0.012)}">`);
    paintFills(M, L, hs); M.out.push("</g>"); paintScene(M, L, lvd, hs);
    return { L, body: M.out.join("\n"), vw: M.n(M.w), vh: M.n(M.hh), w: M.w, hh: M.hh };
  }
  // campione di una copertura per la legenda, come immagine
  const samples = {};
  function glyphURL(k) {
    const id = k + (mono() ? "m" : "c"); if (samples[id]) return samples[id];
    const c = document.createElement("canvas"); c.width = c.height = 48; paintSample(canvasMedium(c.getContext("2d"), 0), k);
    return samples[id] = c.toDataURL();
  }

  // ---------------------------------------------------------------- la mappa ricostruita
  // solo le caselle in vista. all = tutte, per chi le cerca per numero (fiumi, strade)
  function crop(lvd, L) {
    if (lvd.hexes.length < 20000) return lvd;
    const v = visible(L, MAXVIS), hexes = []; if (!v) return null;
    for (const [q, r] of v) { const i = lvd.idx.get(H.key(q, r)); if (i !== undefined) hexes.push(lvd.hexes[i]); }
    return { ...lvd, hexes, all: lvd.hexes, seen: new Set(hexes) };
  }
  // bordi delle caselle solo se sono abbastanza grandi: sotto gli 8 px la mappa si legge come un mosaico
  function hexLines(x, M, L, hs) {
    if (M.px(L) < 8) return;
    x.lineWidth = 0.5; x.strokeStyle = byElev() ? ink().edge : "rgba(255,255,255,.5)";
    x.beginPath(); for (const h of hs) halfHex(x, geo(L, h.q, h.r));
    x.stroke();
  }
  function drawResult(x) {
    const R = st.res, L = curLevel();
    R.waiting = 0; if (L > R.Lsel) return; // solo il livello scelto: se non c'e', niente al suo posto
    let full = R.lv[L];
    if (L < R.Lmin) {
      if (!R.tiles) { drawDetail(x, L, [R]); return; }
      if (!visible(L, MAXVIS)) return;
      const { lvd, parts, missing } = R.tiles.show(L); drawMissing(x, L, missing); if (!lvd) { drawDetail(x, L, parts); return; }
      full = lvd;
    }
    const lvd = crop(full, L); if (!lvd) return;
    const M = canvasMedium(x, margin(L)), vis = lvd.hexes.filter(h => M.on(L, h));
    paintFills(M, L, vis); hexLines(x, M, L, vis); paintScene(M, L, lvd, vis);
  }
  // i pezzi in vista ancora da calcolare: intanto la mappa della zona intera, al suo livello piu' fine, sotto un velo tratteggiato
  function drawMissing(x, L, cells) {
    if (!cells.length) return;
    const R = st.res, B = R.Lmin, top = cells[0].L, want = new Set(cells.map(c => H.key(c.q, c.r))), M = canvasMedium(x, margin(B));
    const under = (h => { const [q, r] = top > B ? H.ancestor(B, h.q, h.r, top) : [h.q, h.r]; return want.has(H.key(q, r)); });
    x.save(); x.beginPath(); for (const c of cells) pathHex(x, geo(c.L, c.q, c.r)); x.clip();
    const lvd = R.lv[B], hs = top >= B ? lvd.hexes.filter(h => M.on(B, h) && under(h)) : lvd.hexes.filter(h => M.on(B, h)); paintFills(M, B, hs); paintScene(M, B, lvd, hs);
    x.restore(); x.save(); x.beginPath(); for (const c of cells) pathHex(x, geo(c.L, c.q, c.r));
    x.fillStyle = "rgba(201,162,39,.10)"; x.fill(); x.setLineDash([6, 6]); x.lineWidth = 1; x.strokeStyle = "rgba(201,162,39,.7)"; x.stroke(); x.restore();
  }
  // sotto il livello piu' fine del motore (L1-L2) le caselle stanno in blocchi compatti (detail.js): si aprono solo quelli in vista
  function drawDetail(x, L, parts) {
    const F = parts[0], whole = F === st.res; if (!F || !F.fill) return;
    const seen = visible(L, MAXVIS), row = new Map(), all = []; if (!seen) return;
    for (const [q, r] of seen) { // per ogni riga, da dove a dove si vede
      const w = row.get(r); if (w) { w[0] = Math.min(w[0], q); w[1] = Math.max(w[1], q); } else row.set(r, [q, q]);
    }
    const M = canvasMedium(x, margin(L)), small = whole && F.Lsel < 4 && L < F.Lsel, inRow = h => { const w = row.get(h.r); return w && h.q >= w[0] && h.q <= w[1]; };
    const inZone = h => { const [a, b] = H.ancestor(L, h.q, h.r, F.Lsel); return a == F.sel.q && b == F.sel.r; };
    for (const [q, r] of visible(4, 1e5) || []) {
      const R = whole ? F : st.res.tiles.partAt(4, q, r), lvd = R && HM.openBlock(R, q, r, L); if (lvd) for (const h of lvd.hexes) if (inRow(h) && M.on(L, h) && (!small || inZone(h))) all.push(h);
    }
    paintFills(M, L, all); hexLines(x, M, L, all);
    if (byElev()) {
      waterFill(M, L, all.filter(h => h.cov == 7 || h.cov == 9));
      if (M.px(L) >= ICON_MIN) paintIcons(M, { hexes: all }, L); else M.dots(L, all);
    }
    if (st.show.towns) paintTowns(M, L, { hexes: all });
    if (st.show.hedges) for (const l of parts.flatMap(p => p.fill ? p.fill.lines : [])) {
      const hedge = l.k == "siepe"; x.beginPath(); polyline(x, l.ll.map(P));
      x.setLineDash(hedge ? [2, 3] : []); x.lineWidth = hedge ? 3 : 4; x.strokeStyle = hedge ? "#1d5a2a" : "#4a4038"; x.stroke(); x.setLineDash([]);
    }
  }

  // ---------------------------------------------------------------- il disegno completo
  // la mappa si dipinge su una tela a parte: se cambia solo cio' che le sta sopra (light: mouse, attesa) si ricopia e basta
  let OC = null;
  function layer(x, light) {
    const { width, height } = x.canvas, keep = light && OC && OC.width == width && OC.height == height;
    if (!OC) OC = document.createElement("canvas");
    if (OC.width != width || OC.height != height) { OC.width = width; OC.height = height; }
    if (!keep) {
      const o = OC.getContext("2d"); o.setTransform(1, 0, 0, 1, 0, 0); o.clearRect(0, 0, width, height); o.setTransform(x.getTransform());
      drawResult(o); HM.legend();
    }
    x.save(); x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = st.opacity; x.drawImage(OC, 0, 0); x.restore();
  }
  function draw(x, s, light) {
    x.clearRect(0, 0, s.x, s.y); HM.frame();
    const ready = st.res && st.step == 7, L = curLevel();
    if (ready) layer(x, light);
    if (!light) HM.levelUI(L); // dopo il disegno: sa se le caselle in vista erano troppe
    if (st.gridOn) drawGrid(x, HM.baseKey() == "sat" && !ready ? "rgba(245,245,245," : "rgba(15,15,15,");
    if (st.tpl) drawTpl(x);
    if (st.hover) drawHover(x);
    // cornice della zona scelta: appena piu' spessa del bordo delle caselle, scura
    if (!st.res && st.sel) {
      x.save(); x.beginPath(); segments(x, border(st.sel)); x.lineJoin = "round"; x.lineWidth = 1.8; x.strokeStyle = "#0a0a0a"; x.stroke(); x.restore();
    }
    drawWait(x); if (st.route) drawRoute(x);
    tripMarks(x);
  }
  // griglia snella: solo le Y negli incroci di tre caselle (bracci lunghi st.yArm del lato), e piu' marcato il confine delle regioni di 25 caselle
  function drawGrid(x, gInk) {
    const L = Math.max(curLevel(), minVisLevel()), vis = visible(L, 9000); if (!vis) return; // la griglia vuota resta leggibile anche da lontano
    const [OX, OY] = frameOff();
    x.lineWidth = 0.9; x.strokeStyle = gInk + "0.55)"; x.beginPath(); for (const [q, r] of vis) yHex(x, geo(L, q, r), st.yArm); x.stroke();
    if (L >= 10) return;
    x.strokeStyle = gInk + "0.9)"; x.beginPath();
    for (const [q, r] of vis) {
      const g = geo(L, q, r), m = regionMask(g); if (!m) continue;
      HM.proj(g); if (g.bad) continue;
      for (let k = 0; k < 6; k++) {
        if (!(m & (1 << k))) continue;
        const a = g.p6[k], b = g.p6[(k + 1) % 6], at = t => [a[0] + (b[0] - a[0]) * t - OX, a[1] + (b[1] - a[1]) * t - OY]; // il tratto centrale del lato
        x.moveTo(...at(0.32)); x.lineTo(...at(0.68));
      }
    }
    x.stroke();
  }
  // etichetta scura con testo bianco accanto a un punto
  function tag(x, p, text, font, dx, dy, pad, h, alpha) {
    x.font = font; x.textBaseline = "middle"; const w = x.measureText(text).width;
    x.fillStyle = `rgba(15,15,15,${alpha})`; x.fillRect(p.x + dx, p.y + dy, w + 2 * pad, h);
    x.fillStyle = "#fff"; x.fillText(text, p.x + dx + pad, p.y + dy + h / 2);
  }
  // modalita' Ricostruisci: la zona che si ricostruirebbe. Solo la forma reale (il contorno frastagliato dei 25 figli; a L1 l'esagono stesso), tratteggiata con
  // alone chiaro, e un'etichetta con livello e area
  function drawTpl(x) {
    const T = st.tpl, at = st.pin || st.mouse; x.save(); x.lineJoin = "round"; x.beginPath();
    if (T.segs.length) segments(x, T.segs); else { polyline(x, T.hex.map(P)); x.closePath(); }
    x.lineWidth = 3.4; x.strokeStyle = "rgba(255,255,255,.7)"; x.stroke();
    x.setLineDash([6, 4]); x.lineWidth = 1.6; x.strokeStyle = "#111"; x.stroke(); x.setLineDash([]);
    if (at) tag(x, P(at), `Zona L${T.L} · ${H.lv(T.L).area}`, "600 12px Inter, system-ui, sans-serif", 14, 10, 6, 20, ".78");
    x.restore();
  }
  // Ispeziona: la casella sotto il mouse, con copertura e quota in una riga
  function drawHover(x) {
    const { L, h, text, at } = st.hover; x.save(); x.lineJoin = "round"; x.beginPath(); pathHex(x, geo(L, h.q, h.r));
    x.lineWidth = 5; x.strokeStyle = "rgba(255,255,255,.9)"; x.stroke(); x.lineWidth = 2.4; x.strokeStyle = "#c9a227"; x.stroke();
    tag(x, P(at), text, "600 13px Inter, system-ui, sans-serif", 16, 14, 7, 22, ".86"); x.restore();
  }
  // attesa: le caselle dell'area calcolata si accendono a onde finche' non arriva il rilievo
  function drawWait(x) {
    const t = st.plan && st.plan.top; if (!t || !st.gen || st.live || st.gen.res) return;
    const L = Math.max(1, t.L - 1), ph = (performance.now() - st.gen.t0) / 1000;
    for (const [q, r] of H.descendants(t.L, t.q, t.r, L)) {
      const k = Math.sin(ph * 3 - Math.hypot(q, r) * 0.9);
      x.beginPath(); pathHex(x, geo(L, q, r)); x.fillStyle = `rgba(201,162,39,${(0.10 + 0.22 * Math.max(0, k)).toFixed(3)})`; x.fill();
    }
    x.save(); x.setLineDash([8, 6]); x.lineDashOffset = -ph * 30; x.lineWidth = 2; x.strokeStyle = "#c9a227";
    x.beginPath(); segments(x, border(t)); x.stroke(); x.restore();
  }

  // ---------------------------------------------------------------- itinerario
  const PCOL = i => i == 0 ? "#2e9e4f" : "#e0a35a"; // colori delle tappe del viaggio (A, intermedie, B)
  const PACE_COL = { lenta: "#ff8a3d", ostacolo: "#ff2d2d", normale: "#ffffff" };
  function drawRoute(x) {
    x.lineCap = x.lineJoin = "round";
    for (const leg of st.route.legs) {
      if (leg.path.length < 2) continue;
      const pts = leg.path.map(p => PC(geo(leg.L, p.q, p.r)));
      x.lineWidth = 7; x.strokeStyle = "rgba(0,0,0,.55)"; x.setLineDash(leg.kind == "linea" ? [10, 8] : []); x.beginPath(); polyline(x, pts); x.stroke();
      for (let k = 1; k < pts.length; k++) {
        x.lineWidth = 4; x.strokeStyle = PACE_COL[leg.path[k].pace] || PACE_COL.normale; x.beginPath(); polyline(x, [pts[k - 1], pts[k]]); x.stroke();
      }
      x.setLineDash([]);
    }
    x.lineCap = "butt";
  }
  function tripMarks(x) {
    const n = st.trip.pts.length; x.font = "700 11px Inter, system-ui, sans-serif"; x.textAlign = "center"; x.textBaseline = "middle";
    st.trip.pts.forEach((p, i) => {
      if (!p.ll) return;
      const q = P(p.ll), end = i == n - 1; x.beginPath(); x.arc(q.x, q.y, 9, 0, 7); x.fillStyle = end && i ? "#d23b2f" : PCOL(i); x.fill();
      x.lineWidth = 2; x.strokeStyle = "#fff"; x.stroke(); x.fillStyle = "#fff"; x.fillText(i == 0 ? "A" : end ? "B" : String(i), q.x, q.y + 0.5);
    });
    x.textAlign = "start";
  }

  Object.assign(HM, { PCOL, draw, glyphURL, sceneSvg });
})();
