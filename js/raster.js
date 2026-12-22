// HexMaps: passi mostrati come immagini sul posto (rilievo, acque, siti, apertura, copertura, strade) e passo «Mappa» (resa cartografica a pixel).
// Non sono la mappa a esagoni (quella e' in draw.js): qui si costruiscono immagini dai dati del motore (S). Il calcolo dal vivo e' in live.js.
(function () {
  "use strict";
  const HM = window.HM, { st, COV, NC, covOf } = HM;
  const STEPS = [
    ["1 Partenza", "Rilievo di oggi."],
    ["2 Acque", "Fiumi solo dall'altimetria. Blu scuro navigabile, verde acqua umido, verde scuro allagato (diventa acqua)."],
    ["3 Insediamenti", "Punteggio di sito (chiaro = migliore). Città in rosso, villaggi in bruno."],
    ["4 Dove si apre", "Ordine in cui si apre la terra: giallo per primo, viola resta bosco."],
    ["5 Copertura", "Campi, frutteti, prati, landa, bosco, roccia, acqua."],
    ["6 Strade", "Strade tra città, strade e ponti (rosso). Sulla mappa finale diventano tutte «strada»."],
    ["7 Mappa", "La mappa storica disegnata come una carta."],
    ["8 Esagoni", "La mappa storica a esagoni. Clic su una casella per i dettagli."]
  ];
  const hx = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)), canvas = (w, h) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; };
  // un'immagine W × H cella per cella: color(i) da' [r, g, b, opacita']
  function paint(W, Hh, color) {
    const cv = canvas(W, Hh), x = cv.getContext("2d"), im = x.createImageData(W, Hh); for (let i = 0; i < W * Hh; i++) im.data.set(color(i), i * 4);
    x.putImageData(im, 0, 0); return cv;
  }

  // ombreggiatura del rilievo: luce da nord-ovest, alta 40 gradi, pendenze esagerate 6 volte
  function shade(S) {
    if (S.sh) return S.sh;
    const { W, H: Hh, cm } = S, d = S.A.dem, sh = S.sh = new Float32Array(W * Hh), az = 315 * Math.PI / 180, al = 40 * Math.PI / 180;
    for (let r = 0; r < Hh; r++) for (let c = 0; c < W; c++) {
      const i = r * W + c, dzdx = (d[r * W + Math.min(W - 1, c + 1)] - d[r * W + Math.max(0, c - 1)]) / (2 * cm) * 6;
      const dzdy = (d[Math.min(Hh - 1, r + 1) * W + c] - d[Math.max(0, r - 1) * W + c]) / (2 * cm) * 6;
      const s = Math.atan(Math.hypot(dzdx, dzdy)), a = Math.atan2(dzdy, -dzdx), tilt = Math.PI / 2 - al;
      sh[i] = Math.max(0, Math.cos(tilt) * Math.cos(s) + Math.sin(tilt) * Math.sin(s) * Math.cos(az - Math.PI / 2 - a));
    }
    return sh;
  }

  // ---------------------------------------------------------------- passi 1-6
  const WATER = [59, 111, 181], NAV = [20, 55, 120], COLS = COV.map(c => hx(c[1]));
  // colore di una cella, passo per passo. g = ombra leggera
  const LOOK = [
    () => (i, g) => [255 * g, 255 * g, 255 * g],
    S => (i, g) => S.nav[i] ? NAV : S.rivers[i] || S.openW[i] ? WATER : S.core[i] ? [40, 110, 90] : S.wet[i] ? [95, 168, 156] : [255 * g, 255 * g, 255 * g],
    S => {
      let max = 0; for (const v of S.site) max = Math.max(max, v);
      return (i, g) => { const v = Math.sqrt(S.site[i] / (max || 1)); return S.land[i] ? [60 + 190 * v * g, 60 + 170 * v * g, 70 + 90 * v * g] : WATER; };
    },
    S => i => {
      if (!S.land[i]) return WATER;
      const f = S.rank[i] / S.nland, v = Math.min(1, f); return Math.abs(f - S.qa) < 0.003 ? [255, 255, 255] : [253 - 185 * v, 231 - 230 * v, 37 + 47 * v];
    },
    S => (i, g, s) => { if (S.nav[i]) return NAV; const b = COLS[covOf(S, i)], f = 0.72 + 0.28 * s; return [b[0] * f, b[1] * f, b[2] * f]; },
    S => {
      const ground = LOOK[4](S), road = [null, st.show.paths ? [190, 150, 110] : null, [140, 89, 51], [77, 26, 8]];
      return (i, g, s) => S.bridge[i] ? [255, 51, 51] : road[S.road[i]] || ground(i, g, s);
    }
  ];
  const rasterStep = step => { const m = st.res.main; return rasterOf(step, m.S, m.lv[m.Lmin].pix).toDataURL("image/png"); };
  // immagine di un passo; pix (caselle della zona) puo' mancare: durante il calcolo si disegna tutta l'area
  function rasterOf(step, S, pix) {
    const { W, H: Hh } = S, sh = shade(S), sc = Math.max(1, Math.min(4, Math.round(1600 / Math.max(W, Hh)))), look = LOOK[step](S);
    const cells = paint(W, Hh, i => { const c = look(i, 0.55 * sh[i] + 0.45, sh[i]); return [c[0], c[1], c[2], !pix || pix[i] >= 0 ? 255 : 70]; });
    const cv = canvas(W * sc, Hh * sc), x = cv.getContext("2d"); x.imageSmoothingEnabled = false; x.drawImage(cells, 0, 0, W * sc, Hh * sc);
    if (step == 2) for (const n of S.nodes) {
      x.beginPath(); x.arc((n.x + .5) * sc, (n.y + .5) * sc, Math.max(1.2, Math.sqrt(n.pop) / 9) * sc / 1.5, 0, 7);
      x.fillStyle = n.cls == "town" ? "rgba(190,30,30,.9)" : "rgba(122,46,46,.65)"; x.fill();
    }
    if (step == 1 || step == 5) arrows(S, x, sc);
    return cv;
  }
  // verso della corrente: una freccia ogni 9 km circa, sul punto con piu' acqua
  function arrows(S, x, sc) {
    const { W, H: Hh, acc, recv, stream, ckm } = S, B = Math.max(24, Math.round(9000 / S.cm)), best = new Map(), len = Math.max(8, sc * 4);
    for (let r = 0; r < Hh; r++) for (let c = 0; c < W; c++) {
      const i = r * W + c; if (!stream[i] || acc[i] * ckm < 800) continue;
      const k = ((r / B) | 0) * 1000 + ((c / B) | 0); if (!best.has(k) || acc[i] > acc[best.get(k)]) best.set(k, i);
    }
    x.fillStyle = "#fff"; x.strokeStyle = "#0b2550"; x.lineWidth = 1.5;
    for (const i of best.values()) {
      let j = i, n = 0; while (n < 4 && recv[j] >= 0) { j = recv[j]; n++; }
      if (j == i) continue;
      const y0 = ((i / W) | 0) + .5, x0 = i % W + .5, y1 = ((j / W) | 0) + .5, x1 = j % W + .5, a = Math.atan2(y1 - y0, x1 - x0), px = x0 * sc, py = y0 * sc;
      x.beginPath(); x.moveTo(px + Math.cos(a) * len, py + Math.sin(a) * len);
      for (const t of [2.5, -2.5]) x.lineTo(px + Math.cos(a + t) * len * .8, py + Math.sin(a + t) * len * .8);
      x.closePath(); x.fill(); x.stroke();
    }
  }

  // ---------------------------------------------------------------- passo 7, «Mappa»: resa cartografica (stile carta, non pixel)
  const MPAL = ["#e2cfc8", "#f4efd3", "#e3d6ea", "#d6ebb5", "#e8dcbd", "#b3d19c", "#c3dfd5", "#aad3df", "#e9e4dc", "#aad3df", "#f3f8fa", "#f1e6c2"].map(hx);
  const fixed = k => k == 7 || k == 9; // acque
  // filtro di moda 3x3, due volte: niente pixel isolati; acque e abitati restano dove sono
  function majority(S, W, Hh) {
    const sm = Uint8Array.from({ length: W * Hh }, (_, i) => covOf(S, i)), cnt = new Uint8Array(NC);
    for (let pass = 0; pass < 2; pass++) {
      const src = sm.slice();
      for (let r = 1; r < Hh - 1; r++) for (let c = 1; c < W - 1; c++) {
        const i = r * W + c; if (fixed(src[i]) || src[i] == 0) continue;
        cnt.fill(0); for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) cnt[src[i + dr * W + dc]]++;
        let b = src[i]; for (let k = 1; k < NC; k++) if (!fixed(k) && cnt[k] > cnt[b]) b = k;
        if (cnt[b] >= 5) sm[i] = b;
      }
    }
    return sm;
  }
  // x: tela, k: spessore di riferimento, XY: centro di una cella sulla tela, sc: pixel per cella
  function mapRivers(S, x, k, XY) { // linee lungo la discesa, spessore dal bacino
    const bins = new Map();
    for (let i = 0; i < S.stream.length; i++) {
      if (!S.stream[i] || S.recv[i] < 0 || S.sea[i]) continue;
      const w = Math.round((0.5 + Math.log10(1 + S.acc[i] * S.ckm) * 0.9) * 2) / 2, key = (S.nav[i] ? 100 : 0) + w; (bins.get(key) || bins.set(key, []).get(key)).push(i);
    }
    for (const [key, list] of [...bins].sort((a, b) => a[0] % 100 - b[0] % 100)) {
      x.strokeStyle = key >= 100 ? "#5f9cc8" : "#7fb4d6"; x.lineWidth = (key % 100) * k; x.beginPath();
      for (const i of list) { x.moveTo(...XY(i)); x.lineTo(...XY(S.recv[i])); }
      x.stroke();
    }
  }
  function mapRoads(S, x, k, sc) { // percorsi del motore come linee morbide, prima il bordo e poi il corpo
    const paths = (S.paths || []).filter(p => p.p.length >= 4 && ((p.cl || 1) >= 2 || st.show.paths)).sort((a, b) => (a.cl || 1) - (b.cl || 1));
    const line = q => {
      const at = j => [(q[j + 1] + .5) * sc, (q[j] + .5) * sc]; let [px, py] = at(0); x.beginPath(); x.moveTo(px, py);
      for (let j = 6; j < q.length; j += 6) { const [nx, ny] = at(j); x.quadraticCurveTo(px, py, (px + nx) / 2, (py + ny) / 2); px = nx; py = ny; }
      x.lineTo(...at(q.length - 2));
    };
    const EDGE = { 2: ["#a98b6b", 3], 3: ["#8a5a3a", 4.6] }, BODY = { 1: ["#a77b56", 1], 2: ["#fff6e0", 1.7], 3: ["#f6d7a7", 2.8] };
    for (const layer of [EDGE, BODY]) for (const p of paths) {
      const cl = p.cl || 1, look = layer[cl]; if (!look) continue;
      line(p.p); x.setLineDash(cl == 1 ? [3 * k, 3 * k] : []); x.strokeStyle = look[0]; x.lineWidth = look[1] * k; x.stroke();
    }
    x.setLineDash([]);
  }
  function mapBridges(S, x, k, XY) {
    const seen = new Set(); x.fillStyle = "#333";
    for (let i = 0; i < S.bridge.length; i++) {
      if (!S.bridge[i]) continue;
      const [a, b] = XY(i), key = Math.round(a / (8 * k)) + "," + Math.round(b / (8 * k)); if (seen.has(key)) continue;
      seen.add(key); x.fillRect(a - 3 * k, b - 1.2 * k, 6 * k, 2.4 * k);
    }
  }
  function mapRender() {
    const R = st.res.main, S = R.S, { W, H: Hh } = S, pix = R.lv[R.Lmin].pix, sh = shade(S), sm = majority(S, W, Hh);
    const sc = Math.max(2, Math.min(5, Math.round(2600 / Math.max(W, Hh)))), k = Math.max(1, W * sc / 1000), XY = i => [(i % W + .5) * sc, (((i / W) | 0) + .5) * sc];
    const ground = paint(W, Hh, i => { const b = MPAL[sm[i]], f = fixed(sm[i]) ? 1 : 0.78 + 0.3 * sh[i]; return [b[0] * f, b[1] * f, b[2] * f, pix[i] >= 0 ? 255 : 90]; });
    const cv = canvas(W * sc, Hh * sc), x = cv.getContext("2d"); x.imageSmoothingEnabled = true; x.imageSmoothingQuality = "high"; x.drawImage(ground, 0, 0, W * sc, Hh * sc);
    x.lineCap = x.lineJoin = "round"; mapRivers(S, x, k, XY); mapRoads(S, x, k, sc); mapBridges(S, x, k, XY);
    const nodes = S.nodes.filter(n => pix[n.r * W + n.c] >= 0).sort((a, b) => (b.cls == "town") - (a.cls == "town") || b.pop - a.pop);
    for (const n of nodes) {
      const town = n.cls == "town"; x.beginPath(); x.arc((n.c + .5) * sc, (n.r + .5) * sc, (town ? 4 : 1.8) * k, 0, 7);
      x.fillStyle = town ? "#fff" : "#333"; x.fill(); x.lineWidth = 1.4 * k; x.strokeStyle = "#222"; x.stroke();
    }
    return cv.toDataURL("image/png");
  }
  Object.assign(HM, { STEPS, rasterStep, rasterOf, mapRender, MPAL });
})();
