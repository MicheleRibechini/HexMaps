// HexMaps: passi mostrati come immagini sul posto (rilievo, acque, siti, apertura, copertura, strade) e passo «Mappa» (resa cartografica a pixel).
// Non sono la mappa a esagoni (quella e' in draw.js): qui si costruiscono immagini dai dati del motore (S), e il calcolo dal vivo (liveLayer).
(function () {
  "use strict";
  const HM = window.HM, { H, D, st, map, COV, NC, covOf } = HM;
  // ---------------------------------------------------------------- passaggi (immagini sul posto)
  const STEPS = [
    ["1 Partenza", "Rilievo di oggi e, se attive, località OSM (punti neri)."],
    ["2 Acque", "Fiumi solo dall'altimetria. Blu scuro navigabile, verde acqua umido, verde scuro palude."],
    ["3 Insediamenti", "Punteggio di sito (chiaro = migliore). Città in rosso, villaggi in bruno."],
    ["4 Dove si apre", "Ordine in cui si apre la terra: giallo per primo, viola resta bosco."],
    ["5 Copertura", "Campi, colture, prati, landa, bosco, palude."],
    ["6 Strade", "Strade tra città, strade e ponti (rosso). Sulla mappa finale diventano tutte «strada»."],
    ["7 Mappa", "La mappa storica disegnata come una carta."],
    ["8 Esagoni", "La mappa storica a esagoni. Clic su una casella per i dettagli."]];
  // ---- IL CALCOLO DAL VIVO (v0.23): una tela sola sopra la mappa, per tutta la durata del calcolo. Ogni fotogramma e' lo stato vero del ciclo in corso
  // (pezzi di rilievo arrivati, acqua che riempie, fiumi che scendono, terra raggiunta dai villaggi, strade tracciate, coperture assegnate, caselle), non
  // un'animazione a calcolo finito. I messaggi del motore passano da una coda: se arrivano a raffica (i fiumi) si vedono uno dopo l'altro mentre il
  // motore e' gia' oltre; se la coda si allunga si saltano i piu' vecchi, cosi' il disegno non resta mai indietro di piu' di mezzo secondo
  const LIVE = { flood: [[0, 0, 0, 0], [96, 170, 224, 95]], rivers: [[0, 0, 0, 0], [38, 98, 190, 255]], reach: [[0, 0, 0, 0], [232, 190, 70, 120]], cover: COV.map(c => [1, 3, 5].map(i => parseInt(c[1].slice(i, i + 2), 16)).concat(235)) };
  function liveLayer(b, W, Hh, opacity) {
    const k = Math.min(1, 1100 / Math.max(W, Hh)) * (Math.max(W, Hh) < 550 ? 2 : 1), cv = document.createElement("canvas"); cv.width = Math.round(W * k); cv.height = Math.round(Hh * k);
    const x = cv.getContext("2d"), base = document.createElement("canvas"); base.width = cv.width; base.height = cv.height; const bx = base.getContext("2d"); bx.imageSmoothingEnabled = x.imageSmoothingEnabled = false;
    const lay = L.svgOverlay(cv, b, { pane: "live", opacity, interactive: false }).addTo(map), q = []; let raf = 0, last = 0, dead = false;
    const small = (w, h, px) => { const t = document.createElement("canvas"); t.width = w; t.height = h; const c = t.getContext("2d"), im = c.createImageData(w, h); px(im.data); c.putImageData(im, 0, 0); return t; };
    const sweep = f => { const y = f * cv.height; x.fillStyle = "rgba(201,162,39,.9)"; x.fillRect(0, y - 1, cv.width, 2); };
    const ops = {
      mask({ kind, m, w, h }) { const pal = LIVE[kind], t = small(w, h, d => { for (let i = 0; i < m.length; i++) d.set(pal[m[i]], i * 4); }), s = Math.ceil(Math.max(W / w, Hh / h) - 1e-9); x.drawImage(base, 0, 0); x.drawImage(t, 0, 0, w * s * k, h * s * k); if (kind == "rivers" || kind == "cover") lay.keep = t; },
      row({ f }) { x.drawImage(base, 0, 0); sweep(f); },
      roads({ first, lines }) { if (first) x.drawImage(base, 0, 0); x.strokeStyle = "#7a4a22"; x.lineWidth = 1.6; x.lineJoin = "round"; x.beginPath();
        for (const p of lines) for (let i = 0; i < p.length; i += 2) { const a = (p[i + 1] + .5) * k, c = (p[i] + .5) * k; i ? x.lineTo(a, c) : x.moveTo(a, c); } x.stroke(); },
      base({ img }) { bx.clearRect(0, 0, cv.width, cv.height); bx.drawImage(img, 0, 0, cv.width, cv.height); x.clearRect(0, 0, cv.width, cv.height); x.drawImage(base, 0, 0); },
      // un pezzo del rilievo, appena scaricato
      tile({ img, tx, ty }) { bx.drawImage(img, tx * k, ty * k, img.width * k, img.height * k); x.drawImage(base, 0, 0); },
      // le caselle: righe [r0, r1) gia' assegnate, colorate con la copertura e un tono diverso per casella
      cells({ img, f }) { x.drawImage(base, 0, 0); x.drawImage(img, 0, 0, cv.width, cv.height); if (f < 1) sweep(f); }
    };
    const run = () => { raf = 0; if (dead) return; const t = performance.now(); if (q.length && t - last > 38) { last = t; while (q.length > 14) { const i = q.findIndex(o => o[0] == "mask" || o[0] == "row"); if (i < 0) break; q.splice(i, 1); } const [op, a] = q.shift(); ops[op](a); } if (q.length) raf = requestAnimationFrame(run); };
    return { push(op, a) { q.push([op, a]); if (!raf) raf = requestAnimationFrame(run); }, now(op, a) { while (q.length) { const [o, v] = q.shift(); if (o == "base" || o == "tile") ops[o](v); } ops[op](a); }, remove() { dead = true; cancelAnimationFrame(raf); map.removeLayer(lay); }, W, H: Hh };
  }
  function shade(S) {
    if (S.sh) return S.sh; const { W, H: Hh, cm } = S, d = S.A.dem, sh = new Float32Array(W * Hh), az = 315 * Math.PI / 180, al = 40 * Math.PI / 180;
    for (let r = 0; r < Hh; r++) for (let c = 0; c < W; c++) { const i = r * W + c, dzdx = (d[r * W + Math.min(W - 1, c + 1)] - d[r * W + Math.max(0, c - 1)]) / (2 * cm) * 6, dzdy = (d[Math.min(Hh - 1, r + 1) * W + c] - d[Math.max(0, r - 1) * W + c]) / (2 * cm) * 6;
      const s = Math.atan(Math.hypot(dzdx, dzdy)), a = Math.atan2(dzdy, -dzdx); sh[i] = Math.max(0, Math.cos(Math.PI / 2 - al) * Math.cos(s) + Math.sin(Math.PI / 2 - al) * Math.sin(s) * Math.cos(az - Math.PI / 2 - a)); }
    return S.sh = sh;
  }
  const hx = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)), P9 = COV.map(c => hx(c[1]));
  const rasterStep = step => { const m = st.res.main; return rasterOf(step, m.S, m.lv[m.Lmin].pix).toDataURL("image/png"); };
  // immagine di un passo; pix (caselle della zona) puo' mancare: durante il calcolo si disegna tutta l'area
  function rasterOf(step, S, pix) {
    const { W, H: Hh } = S, sh = shade(S), sc = Math.max(1, Math.min(4, Math.round(1600 / Math.max(W, Hh))));
    const cv = document.createElement("canvas"); cv.width = W * sc; cv.height = Hh * sc; const x = cv.getContext("2d"), im = x.createImageData(W, Hh), Dt = im.data;
    let smax = 0; if (step == 2) for (let i = 0; i < S.site.length; i++) smax = Math.max(smax, S.site[i]);
    for (let i = 0; i < W * Hh; i++) { const o = i * 4, s = sh[i], g = 0.55 * s + 0.45; let col;
      if (step == 0) col = [255 * g, 255 * g, 255 * g];
      else if (step == 1) { col = [255 * g, 255 * g, 255 * g]; if (S.wet[i]) col = [95, 168, 156]; if (S.core[i]) col = [40, 110, 90]; if (S.rivers[i] || S.openW[i]) col = [59, 111, 181]; if (S.nav[i]) col = [20, 55, 120]; }
      else if (step == 2) { const v = Math.sqrt(S.site[i] / (smax || 1)); col = S.land[i] ? [60 + 190 * v * g, 60 + 170 * v * g, 70 + 90 * v * g] : [59, 111, 181]; }
      else if (step == 3) { const v = S.land[i] ? Math.min(1, S.rank[i] / S.nland) : 0; col = S.land[i] ? [253 - 185 * v, 231 - 230 * v, 37 + 47 * v] : [59, 111, 181]; if (S.land[i] && Math.abs(S.rank[i] / S.nland - S.qa) < 0.003) col = [255, 255, 255]; }
      else { const b = P9[covOf(S, i)], sf = 0.72 + 0.28 * s; col = [b[0] * sf, b[1] * sf, b[2] * sf]; if (S.nav[i]) col = [20, 55, 120];
        if (step == 5) { if (S.road[i] == 1 && st.show.paths) col = [190, 150, 110]; if (S.road[i] == 2) col = [140, 89, 51]; if (S.road[i] == 3) col = [77, 26, 8]; if (S.bridge[i]) col = [255, 51, 51]; } }
      Dt[o] = col[0]; Dt[o + 1] = col[1]; Dt[o + 2] = col[2]; Dt[o + 3] = !pix || pix[i] >= 0 ? 255 : 70; }
    const t = document.createElement("canvas"); t.width = W; t.height = Hh; t.getContext("2d").putImageData(im, 0, 0); x.imageSmoothingEnabled = false; x.drawImage(t, 0, 0, W * sc, Hh * sc);
    if (step == 0) { x.fillStyle = "#000"; for (const p of S.A.places || []) { x.beginPath(); x.arc(p.x * sc, p.y * sc, (p.cls == "city" ? 4 : p.cls == "town" ? 3 : p.cls == "village" ? 1.8 : 1) * sc / 1.5 + 0.5, 0, 7); x.fill(); } }
    if (step == 2) { for (const n of S.nodes) { x.beginPath(); x.arc((n.x + .5) * sc, (n.y + .5) * sc, Math.max(1.2, Math.sqrt(n.pop) / 9) * sc / 1.5, 0, 7); x.fillStyle = n.cls == "town" ? "rgba(190,30,30,.9)" : "rgba(122,46,46,.65)"; x.fill(); }
      x.strokeStyle = "#000"; x.lineWidth = 1.2; for (const n of S.deserted) { const px = (n.x + .5) * sc, py = (n.y + .5) * sc; x.beginPath(); x.moveTo(px - 3, py - 3); x.lineTo(px + 3, py + 3); x.moveTo(px + 3, py - 3); x.lineTo(px - 3, py + 3); x.stroke(); } }
    if (step == 1 || step == 5) arrows(S, x, sc);
    return cv;
  }
  function arrows(S, x, sc) {
    const { W, H: Hh, acc, recv, stream, ckm } = S, B = Math.max(24, Math.round(9000 / S.cm)), best = new Map();
    for (let r = 0; r < Hh; r++) for (let c = 0; c < W; c++) { const i = r * W + c; if (!stream[i] || acc[i] * ckm < 800) continue; const k = ((r / B) | 0) * 1000 + ((c / B) | 0); if (!best.has(k) || acc[i] > acc[best.get(k)]) best.set(k, i); }
    x.fillStyle = "#fff"; x.strokeStyle = "#0b2550"; x.lineWidth = 1.5;
    for (const i of best.values()) { let j = i, n = 0; while (n < 4 && recv[j] >= 0) { j = recv[j]; n++; } if (j == i) continue;
      const y0 = ((i / W) | 0) + .5, x0 = i % W + .5, y1 = ((j / W) | 0) + .5, x1 = j % W + .5, a = Math.atan2(y1 - y0, x1 - x0), Lr = Math.max(8, sc * 4), px = x0 * sc, py = y0 * sc;
      x.beginPath(); x.moveTo(px + Math.cos(a) * Lr, py + Math.sin(a) * Lr); x.lineTo(px + Math.cos(a + 2.5) * Lr * .8, py + Math.sin(a + 2.5) * Lr * .8); x.lineTo(px + Math.cos(a - 2.5) * Lr * .8, py + Math.sin(a - 2.5) * Lr * .8); x.closePath(); x.fill(); x.stroke(); }
  }
  // ---------------------------------------------------------------- passaggio "Mappa": resa cartografica (stile carta, non pixel)
  const MPAL = ["#e2cfc8", "#f4efd3", "#e3d6ea", "#d6ebb5", "#e8dcbd", "#b3d19c", "#c3dfd5", "#aad3df", "#e9e4dc", "#aad3df", "#f3f8fa", "#f1e6c2"].map(hx);
  function mapRender() {
    const R = st.res.main, S = R.S, { W, H: Hh } = S, N = W * Hh, pix = R.lv[R.Lmin].pix, sh = shade(S), sc = Math.max(2, Math.min(5, Math.round(2600 / Math.max(W, Hh))));
    // filtro di moda 3x3: niente pixel isolati; acque e abitati restano dove sono
    const cov = new Uint8Array(N); for (let i = 0; i < N; i++) cov[i] = covOf(S, i);
    const sm = new Uint8Array(cov), cnt = new Uint8Array(NC);
    for (let pass = 0; pass < 2; pass++) { const src = new Uint8Array(sm);
      for (let r = 1; r < Hh - 1; r++) for (let c = 1; c < W - 1; c++) { const i = r * W + c; if (src[i] == 7 || src[i] == 9 || src[i] == 0) continue; cnt.fill(0);
        for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) cnt[src[i + dr * W + dc]]++;
        let b = src[i]; for (let k = 1; k < NC; k++) if (k != 7 && k != 9 && cnt[k] > cnt[b]) b = k; if (cnt[b] >= 5) sm[i] = b; } }
    const t = document.createElement("canvas"); t.width = W; t.height = Hh; const tx = t.getContext("2d"), im = tx.createImageData(W, Hh), Dt = im.data;
    for (let i = 0; i < N; i++) { const o = i * 4, b = MPAL[sm[i]], f = sm[i] == 7 || sm[i] == 9 ? 1 : 0.78 + 0.3 * sh[i];
      Dt[o] = Math.min(255, b[0] * f); Dt[o + 1] = Math.min(255, b[1] * f); Dt[o + 2] = Math.min(255, b[2] * f); Dt[o + 3] = pix[i] >= 0 ? 255 : 90; }
    tx.putImageData(im, 0, 0);
    const cv = document.createElement("canvas"); cv.width = W * sc; cv.height = Hh * sc; const x = cv.getContext("2d");
    x.imageSmoothingEnabled = true; x.imageSmoothingQuality = "high"; x.drawImage(t, 0, 0, W * sc, Hh * sc);
    const k = Math.max(1, W * sc / 1000), XY = i => [(i % W + .5) * sc, (((i / W) | 0) + .5) * sc];
    // fiumi: linee lungo la discesa, spessore dal bacino
    x.lineCap = x.lineJoin = "round";
    const bins = new Map();
    for (let i = 0; i < N; i++) { if (!S.stream[i] || S.recv[i] < 0 || S.sea[i]) continue; const a = S.acc[i] * S.ckm, w = Math.round((0.5 + Math.log10(1 + a) * 0.9) * 2) / 2, kk = (S.nav[i] ? 100 : 0) + w; (bins.get(kk) || bins.set(kk, []).get(kk)).push(i); }
    for (const [kk, list] of [...bins].sort((a, b) => a[0] % 100 - b[0] % 100)) { x.strokeStyle = kk >= 100 ? "#5f9cc8" : "#7fb4d6"; x.lineWidth = (kk % 100) * k; x.beginPath();
      for (const i of list) { const [a, b] = XY(i), [c, d] = XY(S.recv[i]); x.moveTo(a, b); x.lineTo(c, d); } x.stroke(); }
    // strade: percorsi del motore come linee morbide, con bordo
    const paths = (S.paths || []).filter(p => (p.cl || 1) >= 2 || st.show.paths).sort((a, b) => (a.cl || 1) - (b.cl || 1));
    const line = p => { const q = p.p, step = 6; x.beginPath(); let px = (q[1] + .5) * sc, py = (q[0] + .5) * sc; x.moveTo(px, py);
      for (let j = step; j < q.length; j += step) { const nx = (q[j + 1] + .5) * sc, ny = (q[j] + .5) * sc; x.quadraticCurveTo(px, py, (px + nx) / 2, (py + ny) / 2); px = nx; py = ny; }
      x.lineTo((q[q.length - 1] + .5) * sc, (q[q.length - 2] + .5) * sc); };
    for (const pass of [0, 1]) for (const p of paths) { const cl = p.cl || 1; if (p.p.length < 4) continue; line(p);
      if (cl == 1) { if (pass) { x.setLineDash([3 * k, 3 * k]); x.strokeStyle = "#a77b56"; x.lineWidth = 1 * k; x.stroke(); x.setLineDash([]); } continue; }
      x.strokeStyle = pass ? (cl == 3 ? "#f6d7a7" : "#fff6e0") : (cl == 3 ? "#8a5a3a" : "#a98b6b"); x.lineWidth = (cl == 3 ? (pass ? 2.8 : 4.6) : (pass ? 1.7 : 3)) * k; x.stroke(); }
    // ponti
    { const seen = new Set(); x.fillStyle = "#333"; for (let i = 0; i < N; i++) { if (!S.bridge[i]) continue; const [a, b] = XY(i), kk = Math.round(a / (8 * k)) + "," + Math.round(b / (8 * k)); if (seen.has(kk)) continue; seen.add(kk); x.fillRect(a - 3 * k, b - 1.2 * k, 6 * k, 2.4 * k); } }
    // abitati e nomi, senza sovrapposizioni
    const boxes = [], free = (a, b, c, d) => !boxes.some(o => a < o[2] && c > o[0] && b < o[3] && d > o[1]);
    const nodes = S.nodes.filter(n => pix[n.r * W + n.c] >= 0).sort((a, b) => (b.cls == "town") - (a.cls == "town") || b.pop - a.pop);
    x.textBaseline = "middle";
    for (const n of nodes) { const px = (n.c + .5) * sc, py = (n.r + .5) * sc, town = n.cls == "town", r = (town ? 4 : 1.8) * k;
      x.beginPath(); x.arc(px, py, r, 0, 7); x.fillStyle = town ? "#fff" : "#333"; x.fill(); x.lineWidth = 1.4 * k; x.strokeStyle = "#222"; x.stroke();
      if (!n.name || (!town && n.pop < 80)) continue;
      x.font = town ? `600 ${13 * k}px Georgia, serif` : `italic ${10 * k}px Georgia, serif`; const tw = x.measureText(n.name).width, a = px + r + 3 * k, b = py - 7 * k, c = a + tw, d = py + 7 * k;
      if (!free(a, b, c, d)) continue; boxes.push([a, b, c, d]);
      x.lineWidth = 3 * k; x.strokeStyle = "rgba(255,255,255,.85)"; x.strokeText(n.name, a, py); x.fillStyle = "#222"; x.fillText(n.name, a, py); }
    return cv.toDataURL("image/png");
  }
  Object.assign(HM, { STEPS, liveLayer, shade, rasterStep, rasterOf, mapRender, MPAL, hx });
})();
