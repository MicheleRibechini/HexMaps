// HexMaps: nucleo condiviso. Stato dell'app, mappa, livelli, geometria delle caselle, classi di terreno e copertura.
// Gli altri file (disegno, raster, generazione, export, interfaccia) lo usano tramite window.HM; qui non c'e' disegno ne' interfaccia.
(function () {
  "use strict";
  const HM = window.HM, { H } = HM, $ = id => document.getElementById(id);
  const fmt = (v, d = 0) => Number(v).toLocaleString("it", { maximumFractionDigits: d, minimumFractionDigits: d });
  const st = {
    mode: "explore", // modalita' del cursore: explore (mano), carto (Ricostruisci, penna), inspect (lente)
    L: 0, // il livello scelto: caselle della mappa e taglia della zona da ricostruire. 0 = «A», segue lo zoom
    src: "figli", fit: 0.22, yArm: 0.22, // pannello Debug: da dove vengono i livelli alti, raggio dei simboli, bracci della griglia
    gridOn: false, tpl: null, mouse: null, gen: null, dark: true, sel: null, res: null, step: 7,
    color: "elev", // cosa dice il colore delle caselle: elev (quota), cov (copertura), slope (pendenza media), pace (marcia)
    show: { rivers: true, roads: true, paths: true, towns: true, slope: true, ways: false, hedges: false },
    pal: "mono", sepia: false, opacity: 1, route: null, trip: { pts: [] },
    live: null, overlay: null // il calcolo dal vivo (generazione) e il passo mostrato (interfaccia)
  };
  const log = t => { const el = $("log"), s = $("status"); el.textContent += t + "\n"; el.scrollTop = 1e9; if (s) s.textContent = t.trim(); };
  const busy = on => document.body.classList.toggle("busy", on);
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  // ---------------------------------------------------------------- la mappa (gli sfondi e i comandi stanno nell'interfaccia)
  const map = L.map("map", {
    zoomControl: false, zoomSnap: 0.25, zoomDelta: 0.5, wheelPxPerZoomLevel: 160, wheelDebounceTime: 60, worldCopyJump: true, maxZoom: 22
  }).setView([43.72, 10.9], 9);
  // strati, dal basso: passi, esagoni, calcolo in corso
  for (const [name, z, through] of [["raster", 350], ["hex", 420, 1], ["live", 430, 1]]) {
    const s = map.createPane(name).style; s.zIndex = z; if (through) s.pointerEvents = "none";
  }
  const redraw = () => { if (HM.hexLayer) HM.hexLayer._reset(); };
  // solo i segni che seguono il mouse (sagoma, casella evidenziata): la mappa gia' disegnata si riusa, non si ricalcola
  let rq = 0; const reqRedraw = () => { if (!rq) rq = requestAnimationFrame(() => { rq = 0; if (HM.hexLayer) HM.hexLayer._reset(true); }); };

  // ---------------------------------------------------------------- livelli
  // metri per pixel al centro dello schermo
  function mpp() { const c = map.getSize().divideBy(2), at = p => map.containerPointToLatLng(p); return map.distance(at(c), at(c.add([100, 0]))) / 100; }
  // «A» (v0.20): il livello la cui casella e' poco piu' piccola dello schermo (entra nell'85% del lato corto)
  function autoLevel() {
    const m = mpp(), s = map.getSize(), lim = 0.85 * Math.min(s.x, s.y); let L = 1; for (const l of H.LEVELS) if (l.dist * 1.16 / m <= lim) L = Math.max(L, l.L);
    return L;
  }
  const finest = px => { const m = mpp(); let l = 1; while (l < 10 && H.lv(l).dist / m < px) l++; return l; }; // il livello piu' fine con caselle di almeno px pixel
  const minVisLevel = () => finest(3);
  // «A» sulla mappa pronta: il livello piu' fine le cui caselle sono grandi abbastanza da leggerne i simboli
  const autoView = () => { const l = finest(20), R = st.res; return R ? Math.max(R.fill || R.tiles ? 1 : R.Lmin, Math.min(R.Lsel, l)) : l; };
  const zoneLevel = () => st.L || autoLevel(); // taglia della zona da ricostruire, da L1 a L10
  const viewLevel = () => st.L || autoView();
  // UN LIVELLO SOLO (v0.36): la scala a destra e Shift + rotella fanno la stessa cosa in ogni modalita', la mappa cambia sempre
  const picking = () => st.mode == "carto" || !st.res, selLevel = () => picking() ? zoneLevel() : viewLevel();
  // UN LIVELLO SOLO SULLO SCHERMO (v0.24): quello scelto. Se da qui le sue caselle sono troppo piccole o troppe, il piu' fine che si legge (v0.35):
  // la mappa non sparisce mai. Avvicinandosi torna quello scelto
  const MAXVIS = 40000, legible = { at: "", L: 1 };
  function drawable() {
    const c = map.getCenter(), s = map.getSize(), at = [map.getZoom(), c.lat, c.lng, s.x, s.y, H.origin()].join();
    if (legible.at != at) { let l = minVisLevel(); while (l < 10 && !span(l, MAXVIS)) l++; Object.assign(legible, { at, L: l }); }
    return legible.L;
  }
  const curLevel = () => st.res ? Math.min(st.res.Lsel, Math.max(viewLevel(), drawable())) : zoneLevel();
  // i livelli che da questo zoom si vedono davvero se li scegli: [il piu' fine, il piu' largo]. Senza mappa, le zone che stanno nello schermo
  const shownLevels = () => st.res ? [Math.min(st.res.Lsel, drawable()), st.res.Lsel] : [Math.min(minVisLevel(), autoLevel()), autoLevel()];
  // livello delle caselle del risultato (motore), per viaggi, file e legenda: quello scelto, non cambia con lo zoom. Sotto Lmin (L1-L2) i dati sono nei blocchi compatti (R.fill)
  const resLevel = () => Math.min(st.res.Lsel, Math.max(st.res.Lmin, viewLevel()));

  // ---------------------------------------------------------------- geometria delle caselle in coordinate geografiche
  const geoCache = new Map(), borderCache = new Map(), clearGeo = () => { geoCache.clear(); borderCache.clear(); };
  // vertici (v) e centro (c), in cache. Le caselle grandi hanno anche i lati spezzati (vs): sulla mappa sono curvi
  function geo(L, q, r) {
    const k = L * 8796093022208 + H.key(q, r); let g = geoCache.get(k); if (g) return g;
    g = { L, q, r, c: H.center(L, q, r), v: H.corners(L, q, r) };
    if (L >= 8) {
      const xy = H.cornersXY(L, q, r), n = L >= 9 ? 8 : 4;
      g.vs = xy.flatMap(([a, b], e) => { const [c, d] = xy[(e + 1) % 6]; return Array.from({ length: n }, (_, j) => H.inv(a + (c - a) * j / n, b + (d - b) * j / n)); });
    }
    geoCache.set(k, g); if (geoCache.size > 100000) geoCache.clear();
    return g;
  }
  // contorno esatto di una casella: lati dei discendenti (due livelli sotto) che confinano con un'altra casella
  function border(h) {
    const k = H.id(h.L, h.q, h.r), Ld = Math.max(1, h.L - 2), segs = []; if (borderCache.has(k)) return borderCache.get(k);
    for (const [q, r] of H.descendants(h.L, h.q, h.r, Ld)) {
      const g = geo(Ld, q, r);
      H.EDGE_NB.forEach(([dq, dr], e) => { const [qa, ra] = H.ancestor(Ld, q + dq, r + dr, h.L); if (qa != h.q || ra != h.r) segs.push([g.v[e], g.v[(e + 1) % 6]]); });
    }
    if (borderCache.size > 50) borderCache.clear();
    borderCache.set(k, segs); return segs;
  }
  // caselle in vista al livello L (null se troppe)
  function visible(L, max) {
    const v = span(L, max), out = []; if (!v) return null;
    const { x0, x1, r0, r1, dx } = v;
    for (let r = r0; r <= r1; r++) for (let q = Math.floor(x0 / dx - r / 2), q1 = Math.ceil(x1 / dx - r / 2); q <= q1; q++) out.push([q, r]);
    return out;
  }
  // il riquadro che le contiene, in righe e metri
  function span(L, max) {
    const s = map.getSize(), xs = [], ys = [], R = H.lv(L).R, dx = R * Math.sqrt(3);
    for (let i = 0; i <= 4; i++) for (let j = 0; j <= 4; j++) {
      const ll = map.containerPointToLatLng([s.x * i / 4, s.y * j / 4]); if (Math.abs(ll.lat) >= 85) continue;
      const [x, y] = H.fwd(ll.lat, Math.max(-180, Math.min(180, ll.lng))); xs.push(x); ys.push(y);
    }
    const x0 = Math.min(...xs) - 2 * R, x1 = Math.max(...xs) + 2 * R, y0 = Math.min(...ys) - 2 * R, y1 = Math.max(...ys) + 2 * R;
    const r0 = Math.floor(y0 / (1.5 * R)), r1 = Math.ceil(y1 / (1.5 * R)); if ((r1 - r0 + 1) * ((x1 - x0) / dx + 2) > max) return null;
    return { x0, x1, r0, r1, dx };
  }
  function cellBounds(Lt, lat, lng) {
    const [q, r] = H.fromLatLng(Lt, lat, lng), la = [], lo = [], Ld = Math.max(1, Lt - 2);
    for (const [a, b] of H.descendants(Lt, q, r, Ld)) for (const [y, x] of H.corners(Ld, a, b)) { la.push(y); lo.push(x); }
    return L.latLngBounds([Math.min(...la), Math.min(...lo)], [Math.max(...la), Math.max(...lo)]);
  }
  // lati di una casella verso un'altra regione di 25 (un bit per lato)
  function regionMask(g) {
    if (g.rm !== undefined) return g.rm;
    const pa = H.parent(g.q, g.r); g.rm = 0;
    H.EDGE_NB.forEach(([dq, dr], k) => { const pb = H.parent(g.q + dq, g.r + dr); if (pb[0] != pa[0] || pb[1] != pa[1]) g.rm |= 1 << k; });
    return g.rm;
  }

  // ---------------------------------------------------------------- dalle coordinate geografiche allo schermo
  const P = ll => map.latLngToContainerPoint(ll);
  // proiezione in cache per casella e zoom: a ogni ridisegno si sottrae solo lo spostamento della vista (molto piu' veloce)
  let ZZ = 0, OX = 0, OY = 0, VW = 0, VH = 0; const frameOff = () => [OX, OY];
  function frame() { const o = map.getPixelOrigin().subtract(map._getMapPanePos()), s = map.getSize(); ZZ = map.getZoom(); OX = o.x; OY = o.y; VW = s.x; VH = s.y; }
  const pr = ll => { const p = map.project(ll, ZZ); return [p.x, p.y]; };
  function proj(g) {
    if (g.z === ZZ) return g;
    g.z = ZZ; g.pv = (g.vs || g.v).map(pr); g.p6 = g.vs ? g.v.map(pr) : g.pv; g.pc = pr(g.c);
    // caselle agli antipodi della proiezione (dall'altra parte del mondo): si deformano a dismisura, non si disegnano
    let a = 1e9, b = -1e9; for (const p of g.pv) { if (p[0] < a) a = p[0]; if (p[0] > b) b = p[0]; }
    g.bad = b - a > 256 * 2 ** ZZ / 4; return g;
  }
  const PC = g => { proj(g); return { x: g.pc[0] - OX, y: g.pc[1] - OY }; };
  function onScreen(g, m) { proj(g); const x = g.pc[0] - OX, y = g.pc[1] - OY; return x > -m && y > -m && x < VW + m && y < VH + m; }
  function pathHex(x, g) {
    proj(g); if (g.bad) return;
    const v = g.pv; x.moveTo(v[0][0] - OX, v[0][1] - OY); for (let k = 1; k < v.length; k++) x.lineTo(v[k][0] - OX, v[k][1] - OY);
    x.closePath();
  }
  // solo 3 lati per casella: ogni lato e' condiviso, cosi' si disegna una volta sola
  function halfHex(x, g) {
    proj(g); if (g.bad) return;
    const v = g.vs ? g.pv : g.p6, n = v.length; x.moveTo(v[0][0] - OX, v[0][1] - OY); for (let k = 1; k <= n / 2; k++) x.lineTo(v[k % n][0] - OX, v[k % n][1] - OY);
  }
  // gli stessi tre lati, ma di ognuno solo i due capi (lunghi t): ogni vertice riceve i suoi tre bracci
  function yHex(x, g, t) {
    proj(g); if (g.bad) return;
    for (let k = 0; k < 3; k++) {
      const a = g.p6[k], b = g.p6[k + 1], dx = (b[0] - a[0]) * t, dy = (b[1] - a[1]) * t;
      x.moveTo(a[0] - OX, a[1] - OY); x.lineTo(a[0] + dx - OX, a[1] + dy - OY); x.moveTo(b[0] - OX, b[1] - OY); x.lineTo(b[0] - dx - OX, b[1] - dy - OY);
    }
  }
  // sistema di riferimento di una casella sullo schermo: centro, vettore verso est lungo 1 casella, vettore verso nord lungo 1 casella.
  // Simboli e tratteggi si disegnano qui dentro: seguono la casella anche dove la proiezione la ingrandisce o la gira (lontano dal centro)
  function basis(g) {
    proj(g); if (g.bad) return null;
    const v = g.p6, [x, y] = g.pc, s = Math.sqrt(3); return [x - OX, y - OY, v[5][0] + v[0][0] - 2 * x, v[5][1] + v[0][1] - 2 * y, (v[1][0] - x) * s, (v[1][1] - y) * s];
  }

  // ---------------------------------------------------------------- strade, marcia, insediamenti
  const ROADN = ["", "sentiero", "strada", "strada"];
  const PACE = { normale: ["Normale", 5, "#f2efe6"], lenta: ["Lenta", 2.5, "#d9822b"], ostacolo: ["Ostacolo", 0, "#3a3a3a"] }; // nome, km/h, colore
  const isWater = h => h.cnt && (h.cnt[7] + h.cnt[9]) / (h.n || 1) >= 0.5;
  // INSEDIAMENTI (v0.20): marcatore per densita' degli abitanti dei centri nella casella (approssimazione).
  // 2 Citta' = c'e' un centro di almeno 2.000 abitanti (soglia urbana del motore); 1 Villaggio = almeno 150 ab/km² nella casella, cioe' circa il triplo
  // della densita' rurale medievale piu' alta: li' la gente e' raccolta in un centro, non sparsa. Nel dettaglio fine: edifici sul 40% della casella
  const SETTLE_D = 150;
  function settle(h, L) {
    if (h.town) return 2;
    return (h.pop && h.pop / (H.lv(L).areaM2 / 1e6) >= SETTLE_D) || (h.cnt && h.n && h.cnt[0] >= 0.4 * h.n) ? 1 : 0;
  }
  // la mappa che tiene la casella L:q:r: quella intera, o il pezzo (tiles.js) che la contiene. null = pezzo non ancora calcolato
  const partAt = (L, q, r) => { const R = st.res; return !R.tiles || L >= R.Lmin ? R : R.tiles.partAt(L, q, r); };
  // quota di una casella: sotto il rilievo (L1-L2) e' quella della casella piu' fine del motore che la contiene
  function elevOf(L, h) {
    if (h.elev !== undefined) return h.elev;
    const R = partAt(L, h.q, h.r); if (!R) return null;
    const low = R.lv[R.Lmin], i = low.idx.get(H.key(...H.ancestor(L, h.q, h.r, R.Lmin))); return h.elev = i === undefined ? null : low.hexes[i].elev;
  }

  // coordinate scritte a mano («43,32 11,33»), e il nome di un punto che non ne ha
  function parseCoord(t) {
    const m = String(t).trim().match(/^(-?\d+(?:[.,]\d+)?)\s*[,; ]\s*(-?\d+(?:[.,]\d+)?)$/); if (!m) return null;
    const [a, b] = [m[1], m[2]].map(v => +v.replace(",", ".")); return Math.abs(a) <= 85 && Math.abs(b) <= 180 ? [a, b] : null;
  }
  const ptName = (lat, lng) => `${lat.toFixed(5)}, ${lng.toFixed(5)}`;

  Object.assign(HM, {
    $, fmt, esc, st, log, busy, map, redraw, reqRedraw, mpp, autoLevel, autoView, minVisLevel, MAXVIS, selLevel, curLevel, shownLevels, resLevel, zoneLevel, picking,
    geo, border, visible, clearGeo, P, frame, frameOff, proj, PC, onScreen, pathHex, yHex, halfHex, regionMask, basis, cellBounds,
    ROADN, PACE, isWater, settle, partAt, elevOf, parseCoord, ptName
  });
})();
