// HexMaps: nucleo condiviso. Stato dell'app, mappa, livelli, geometria delle caselle, classi di terreno e copertura.
// Gli altri file (disegno, raster, generazione, export, interfaccia) lo usano tramite window.HM; qui non c'e' disegno ne' interfaccia.
(function () {
  "use strict";
  const H = window.HexGrid, D = window.HexData, $ = id => document.getElementById(id);
  const fmt = (v, d = 0) => Number(v).toLocaleString("it", { maximumFractionDigits: d, minimumFractionDigits: d });
  const st = {
    mode: "explore", // modalita' del cursore (v0.24): explore (mano), carto (penna), inspect (lente)
    L: { zone: 0, view: 0 }, // due livelli scelti, uno per mestiere: taglia della zona (Cartografo) e livello delle caselle (Ispeziona). 0 = «A», segue lo zoom
    src: "figli", fit: 0.22, // pannello Debug: da dove vengono i livelli alti, raggio dei simboli
    yArm: 0.22, gridOn: false, tpl: null, mouse: null, gen: null, dark: true, sel: null, res: null, step: 7,
    color: "elev", // cosa dice il colore delle caselle: elev (quota), cov (copertura), slope (pendenza media), pace (marcia)
    show: { rivers: true, roads: true, paths: true, towns: true, slope: true, hedges: false }, pal: "mono", sepia: false, route: null, trip: { pts: [] }, opacity: 1,
    live: null, overlay: null // il calcolo dal vivo (generazione) e il passo mostrato (interfaccia)
  };
  const log = t => { const el = $("log"); el.textContent += t + "\n"; el.scrollTop = 1e9; const s_ = document.getElementById("status"); if (s_) s_.textContent = t.trim(); };
  const busy = on => document.body.classList.toggle("busy", on);

  // ---------------------------------------------------------------- la mappa (gli sfondi e i comandi stanno nell'interfaccia)
  const map = L.map("map", { zoomControl: false, zoomSnap: 0.25, zoomDelta: 0.5, wheelPxPerZoomLevel: 160, wheelDebounceTime: 60, worldCopyJump: true, maxZoom: 22 }).setView([43.72, 10.9], 9);
  map.createPane("raster").style.zIndex = 350;
  map.createPane("hex").style.zIndex = 420;
  map.getPane("hex").style.pointerEvents = "none";
  map.createPane("live").style.zIndex = 430; map.getPane("live").style.pointerEvents = "none"; // il calcolo in corso sta sopra la mappa gia' pronta
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const redraw = () => { if (HM.hexLayer) HM.hexLayer._reset(); };
  // solo i segni che seguono il mouse (sagoma, casella evidenziata): la mappa gia' disegnata si riusa, non si ricalcola
  let rq = 0; const reqRedraw = () => { if (!rq) rq = requestAnimationFrame(() => { rq = 0; if (HM.hexLayer) HM.hexLayer._reset(true); }); };

  // ---------------------------------------------------------------- livelli
  function mpp() { const c = map.getSize().divideBy(2); return map.distance(map.containerPointToLatLng(c), map.containerPointToLatLng(c.add([100, 0]))) / 100; }
  // «A» (v0.20): il livello la cui casella e' poco piu' piccola dello schermo (entra nell'85% del lato corto). Prima: caselle di 18 px, microscopiche
  function autoLevel() { const m = mpp(), s = map.getSize(), lim = 0.85 * Math.min(s.x, s.y); let L = 1; for (const l of H.LEVELS) if (l.dist * 1.16 / m <= lim) L = Math.max(L, l.L); return L; }
  const minVisLevel = () => { const m = mpp(); let l = 1; while (l < 10 && H.lv(l).dist / m < 3) l++; return l; };
  // «A» sulla mappa pronta: il livello piu' fine le cui caselle sono grandi abbastanza da leggerne i simboli (20 px)
  const autoView = () => { const m = mpp(); let l = 1; while (l < 10 && H.lv(l).dist / m < 20) l++; return st.res ? Math.max(st.res.detail ? 1 : st.res.Lmin, Math.min(st.res.Lsel, l)) : l; };
  const zoneLevel = () => st.L.zone || autoLevel(); // taglia della zona da ricostruire, da L1 a L10
  const viewLevel = () => st.L.view || autoView();
  // la scala a destra e Shift + rotella muovono uno dei due livelli: la zona finche' si sceglie dove ricostruire, le caselle quando c'e' una mappa da leggere
  const lvKey = () => st.mode == "carto" || !st.res ? "zone" : "view";
  const selLevel = () => lvKey() == "zone" ? zoneLevel() : viewLevel();
  // UN LIVELLO SOLO SULLO SCHERMO (v0.24): si disegnano solo i dati del livello scelto. Prima, dove mancavano o erano illeggibili, si vedevano quelli di altri livelli
  const curLevel = () => st.res ? viewLevel() : selLevel();
  // livello delle caselle del risultato (motore). Sotto Lmin (L1-L2) i dati sono nel dettaglio fine (R.detail)
  function resLevel() { const R = st.res; return Math.min(R.Lsel, Math.max(R.Lmin, curLevel())); }

  // ---------------------------------------------------------------- geometria delle caselle in coordinate geografiche
  const geoCache = new Map();
  function geo(L, q, r) { // vertici e centro in coordinate geografiche, in cache
    const k = L * 8796093022208 + H.key(q, r); let g = geoCache.get(k);
    if (!g) { g = { L, q, r, c: H.center(L, q, r), v: H.corners(L, q, r) };
      if (L >= 8) { const xy = H.cornersXY(L, q, r), n = L >= 9 ? 8 : 4; g.vs = []; for (let k = 0; k < 6; k++) { const [a, b] = xy[k], [c, d] = xy[(k + 1) % 6]; for (let j = 0; j < n; j++) g.vs.push(H.inv(a + (c - a) * j / n, b + (d - b) * j / n)); } }
      geoCache.set(k, g); if (geoCache.size > 250000) geoCache.clear(); }
    return g;
  }
  const borderCache = new Map();
  function border(h) { // contorno esatto di una casella: lati dei discendenti (due livelli sotto) che confinano con un'altra casella
    const k = H.id(h.L, h.q, h.r); if (borderCache.has(k)) return borderCache.get(k);
    const Ld = Math.max(1, h.L - 2), segs = [];
    for (const [q, r] of H.descendants(h.L, h.q, h.r, Ld)) { const g = geo(Ld, q, r);
      for (let e = 0; e < 6; e++) { const [dq, dr] = H.EDGE_NB[e], [qa, ra] = H.ancestor(Ld, q + dq, r + dr, h.L); if (qa != h.q || ra != h.r) segs.push([g.v[e], g.v[(e + 1) % 6]]); } }
    if (borderCache.size > 50) borderCache.clear(); borderCache.set(k, segs); return segs;
  }
  function visible(L, max) { // caselle in vista al livello L (null se troppe)
    const s = map.getSize(), pts = []; for (let i = 0; i <= 4; i++) for (let j = 0; j <= 4; j++) { const ll = map.containerPointToLatLng([s.x * i / 4, s.y * j / 4]); if (Math.abs(ll.lat) < 85) pts.push(H.fwd(ll.lat, Math.max(-180, Math.min(180, ll.lng)))); }
    const R = H.lv(L).R, xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
    const x0 = Math.min(...xs) - 2 * R, x1 = Math.max(...xs) + 2 * R, y0 = Math.min(...ys) - 2 * R, y1 = Math.max(...ys) + 2 * R;
    const r0 = Math.floor(y0 / (1.5 * R)), r1 = Math.ceil(y1 / (1.5 * R)), out = [];
    const est = (r1 - r0 + 1) * ((x1 - x0) / (R * Math.sqrt(3)) + 2); if (est > max) return null;
    for (let r = r0; r <= r1; r++) { const q0 = Math.floor(x0 / (R * Math.sqrt(3)) - r / 2), q1 = Math.ceil(x1 / (R * Math.sqrt(3)) - r / 2); for (let q = q0; q <= q1; q++) out.push([q, r]); }
    return out;
  }
  const clearGeo = () => { geoCache.clear(); borderCache.clear(); };
  const P = ll => map.latLngToContainerPoint(ll);
  // proiezione in cache per casella e zoom: a ogni ridisegno si sottrae solo lo spostamento della vista (molto piu' veloce)
  let ZZ = 0, OX = 0, OY = 0, VW = 0, VH = 0;
  function frame() { ZZ = map.getZoom(); const o = map.getPixelOrigin().subtract(map._getMapPanePos()), s = map.getSize(); OX = o.x; OY = o.y; VW = s.x; VH = s.y; }
  const pr = ll => { const p = map.project(ll, ZZ); return [p.x, p.y]; };
  function proj(g) { if (g.z !== ZZ) { g.z = ZZ; g.pv = (g.vs || g.v).map(pr); g.p6 = g.vs ? g.v.map(pr) : g.pv; g.pc = pr(g.c);
    // caselle agli antipodi della proiezione (dall'altra parte del mondo): si deformano a dismisura, non si disegnano
    let a = 1e9, b = -1e9; for (const p of g.pv) { if (p[0] < a) a = p[0]; if (p[0] > b) b = p[0]; } g.bad = b - a > 256 * 2 ** ZZ / 4; } return g; }
  const PC = g => { proj(g); return { x: g.pc[0] - OX, y: g.pc[1] - OY }; };
  function onScreen(g, m) { proj(g); const x = g.pc[0] - OX, y = g.pc[1] - OY; return x > -m && y > -m && x < VW + m && y < VH + m; }
  function pathHex(x, g) { proj(g); if (g.bad) return; const v = g.pv; x.moveTo(v[0][0] - OX, v[0][1] - OY); for (let k = 1; k < v.length; k++) x.lineTo(v[k][0] - OX, v[k][1] - OY); x.closePath(); }
  // solo 3 lati per casella: ogni lato e' condiviso, cosi' si disegna una volta sola
  // tre lati per casella (come halfHex), ma di ogni lato solo i due capi: ogni vertice riceve i suoi tre bracci
  function yHex(x, g, t) { proj(g); if (g.bad) return; const v = g.p6;
    for (let k = 0; k < 3; k++) { const a = v[k], b = v[k + 1], dx = (b[0] - a[0]) * t, dy = (b[1] - a[1]) * t;
      x.moveTo(a[0] - OX, a[1] - OY); x.lineTo(a[0] + dx - OX, a[1] + dy - OY); x.moveTo(b[0] - OX, b[1] - OY); x.lineTo(b[0] - dx - OX, b[1] - dy - OY); } }
  function halfHex(x, g) { proj(g); if (g.bad) return; const v = g.vs ? g.pv : g.p6, n = v.length, h = n / 2; x.moveTo(v[0][0] - OX, v[0][1] - OY); for (let k = 1; k <= h; k++) x.lineTo(v[k % n][0] - OX, v[k % n][1] - OY); }
  function regionMask(g) { if (g.rm === undefined) { const pa = H.parent(g.q, g.r); g.rm = 0; for (let k = 0; k < 6; k++) { const [dq, dr] = H.EDGE_NB[k], pb = H.parent(g.q + dq, g.r + dr); if (pb[0] != pa[0] || pb[1] != pa[1]) g.rm |= 1 << k; } } return g.rm; }
  const frameOff = () => [OX, OY];
  // sistema di riferimento di una casella sullo schermo: centro, vettore verso est lungo 1 casella, vettore verso nord lungo 1 casella.
  // Simboli e tratteggi si disegnano qui dentro: seguono la casella anche dove la proiezione la ingrandisce o la gira (lontano dal centro)
  function basis(g) { proj(g); if (g.bad) return null; const v = g.p6, c = g.pc; return [c[0] - OX, c[1] - OY, (v[5][0] + v[0][0]) - 2 * c[0], (v[5][1] + v[0][1]) - 2 * c[1], (v[1][0] - c[0]) * Math.sqrt(3), (v[1][1] - c[1]) * Math.sqrt(3)]; }
  function viewPad(L) { const w = map.getSize().x * mpp(); return map.getBounds().pad(0.1 + 1.2 * H.lv(L).dist / Math.max(1, w)); }
  function cellBounds(Lt, lat, lng) { const [q, r] = H.fromLatLng(Lt, lat, lng), la = [], lo = [], Ld = Math.max(1, Lt - 2);
    for (const [a, b] of (Lt > 1 ? H.descendants(Lt, q, r, Ld) : [[q, r]])) for (const [p1, p2] of H.corners(Lt > 1 ? Ld : Lt, a, b)) { la.push(p1); lo.push(p2); }
    return L.latLngBounds([Math.min(...la), Math.min(...lo)], [Math.max(...la), Math.max(...lo)]); }

  // ---- modello a strati: TERRENO (quota, pendenza), COPERTURA (cosa c'e' sopra), ELEMENTI (abitati, strade, fiumi, ponti)
  // nomi in una parola. Mare e acque interne sono un concetto solo (Acqua): il motore li tiene distinti (fiumi, navigazione), la mappa no
  // v0.20: niente piu' copertura «Abitato» (doppione di Citta'/Villaggio). La classe 0 resta solo nel dettaglio fine (edifici OSM) e si chiama Villaggio
  const COV = [["Villaggio", "#6e2a2a"], ["Campo", "#f0d978"], ["Frutteto", "#b98fcb"], ["Prato", "#bfe08a"], ["Landa", "#d8b49c"],
    ["Bosco", "#2f7a3e"], ["Palude", "#7cbfae"], ["Acqua", "#4f8fd6"], ["Roccia", "#b4b4b4"], ["Acqua", "#4f8fd6"], ["Ghiaccio", "#8fc8e3"], ["Sabbia", "#d9a95b"]];
  // uso che deriva dalla copertura (solo nella scheda della casella e nei calcoli)
  const USE = ["case, botteghe, orti", "grano e altri cereali", "vino, olio, frutta", "fieno e pascolo", "pascolo magro, legna minuta", "legna, ghiande e castagne, pascolo in bosco", "canne, pesca, caccia", "pesca, trasporto", "pietra", "pesca, trasporto", "nessuno (valichi d'estate)", "pesca, sale, pascolo magro sulle dune"];
  const NC = COV.length, covOf = (S, i) => { const c = S.cls[i]; return c == 7 && S.sea[i] ? 9 : c == 9 ? 10 : c == 10 ? 11 : c; }; // motore: 9 ghiaccio, 10 sabbia
  // terreno dalla pendenza media della casella (ipotesi): pianura < 5%, collina < 15%, montagna < 35%, ripido oltre
  const TER = [["Piano", "#ece6c8", 5], ["Colle", "#cdb98a", 15], ["Monte", "#a27b55", 35], ["Dirupo", "#6b4a35", 1e9]];
  const terOf = sl => TER.findIndex(t => sl < t[2]);
  const ROADN = ["", "sentiero", "strada", "strada"];
  const PACE = { normale: ["Normale", 5, "#f2efe6"], lenta: ["Lenta", 2.5, "#d9822b"], ostacolo: ["Ostacolo", 0, "#3a3a3a"] };
  const isWater = h => h.cnt && (h.cnt[7] + h.cnt[9]) / (h.n || 1) >= 0.5;
  // INSEDIAMENTI (v0.20): marcatore per densita' degli abitanti dei centri nella casella (approssimazione).
  // Citta' = c'e' un centro di almeno 2.000 abitanti (soglia urbana del motore); Villaggio = almeno 150 ab/km² nella casella, cioe' circa il triplo
  // della densita' rurale medievale piu' alta: li' la gente e' raccolta in un centro, non sparsa. Nel dettaglio fine: edifici su almeno il 40% della casella
  const SETTLE_D = 150;
  function settle(h, L) { if (h.town) return 2; if (h.pop && h.pop / (H.lv(L).areaM2 / 1e6) >= SETTLE_D) return 1; if (h.cnt && h.n && h.cnt[0] >= 0.4 * h.n) return 1; return 0; }

  // quota di una casella: sotto il rilievo (L1-L2) e' quella della casella piu' fine del motore che la contiene
  function elevOf(L, h) { const R = st.res; if (h.elev !== undefined) return h.elev; const [q, r] = H.ancestor(L, h.q, h.r, R.Lmin), i = R.lv[R.Lmin].idx.get(H.key(q, r)); return h.elev = i === undefined ? null : R.lv[R.Lmin].hexes[i].elev; }
  // coordinate scritte a mano («43,32 11,33»), e il nome di un punto che non ne ha
  function parseCoord(t) { const m = String(t).trim().match(/^(-?\d+(?:[.,]\d+)?)\s*[,; ]\s*(-?\d+(?:[.,]\d+)?)$/); if (!m) return null; const a = +m[1].replace(",", "."), b = +m[2].replace(",", "."); return Math.abs(a) <= 85 && Math.abs(b) <= 180 ? [a, b] : null; }
  const ptName = (lat, lng) => `${lat.toFixed(5)}, ${lng.toFixed(5)}`;

  window.HM = { H, D, $, fmt, esc, st, log, busy, map, redraw, reqRedraw, mpp, autoLevel, autoView, minVisLevel, selLevel, curLevel, resLevel, zoneLevel, lvKey,
    geo, border, visible, clearGeo, P, frame, frameOff, proj, PC, onScreen, pathHex, yHex, halfHex, regionMask, basis, viewPad, cellBounds,
    COV, USE, NC, covOf, TER, terOf, ROADN, PACE, isWater, settle, elevOf, parseCoord, ptName };
})();
