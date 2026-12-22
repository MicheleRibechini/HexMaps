// HexMaps storiche: interfaccia. Griglia frattale (grid.js) + generatore di mappe storiche (engine.js) + dati (data.js).
(function () {
  "use strict";
  const H = window.HexGrid, D = window.HexData, $ = id => document.getElementById(id);
  const fmt = (v, d = 0) => Number(v).toLocaleString("it", { maximumFractionDigits: d, minimumFractionDigits: d });
  const st = {
    lockLevel: 0, yArm: 0.22, gridOn: false, tpl: null, mouse: null, gen: null, dark: true, sel: null, res: null, step: 7, style: "B",
    view: "cov", iconMode: "dot", show: { rivers: true, roads: true, paths: true, towns: true, slope: true, hedges: false }, color: "elev", sepia: false, route: null, trip: { pts: [] }, opacity: 0.85
  };
  const log = t => { const el = $("log"); el.textContent += t + "\n"; el.scrollTop = 1e9; const s_ = document.getElementById("status"); if (s_) s_.textContent = t.trim(); };
  const busy = on => document.body.classList.toggle("busy", on);

  // ---------------------------------------------------------------- mappa e sfondi
  const map = L.map("map", { zoomControl: false, zoomSnap: 0.25, zoomDelta: 0.5, wheelPxPerZoomLevel: 160, wheelDebounceTime: 60, worldCopyJump: true, maxZoom: 22 }).setView([43.72, 10.9], 9);
  L.control.zoom({ position: "bottomright" }).addTo(map);
  L.control.scale({ position: "bottomright", imperial: false }).addTo(map);
  map.createPane("raster").style.zIndex = 350;
  map.createPane("hex").style.zIndex = 420;
  map.getPane("hex").style.pointerEvents = "none";
  const Relief = L.GridLayer.extend({
    createTile(co, done) {
      const cv = document.createElement("canvas"); cv.width = cv.height = 256;
      D.tile(Math.min(co.z, 15), co.x, co.y).then(d => {
        const x = cv.getContext("2d"), im = x.createImageData(256, 256), cm = 156543.034 * Math.cos(D.py2lat((co.y + .5) * 256, co.z) * Math.PI / 180) / 2 ** co.z;
        for (let r = 0; r < 256; r++) for (let c = 0; c < 256; c++) {
          const i = r * 256 + c, z = d[i], gx = (d[r * 256 + Math.min(255, c + 1)] - d[r * 256 + Math.max(0, c - 1)]) / (2 * cm) * 3, gy = (d[Math.min(255, r + 1) * 256 + c] - d[Math.max(0, r - 1) * 256 + c]) / (2 * cm) * 3;
          const sh = Math.max(0, Math.min(1, 0.75 + (-gx + gy) * 0.35)), o = i * 4;
          const col = z <= 0 ? [170, 200, 225] : z < 200 ? [200, 215, 170] : z < 600 ? [220, 210, 170] : z < 1500 ? [205, 180, 150] : [235, 235, 235];
          im.data[o] = col[0] * sh; im.data[o + 1] = col[1] * sh; im.data[o + 2] = col[2] * sh; im.data[o + 3] = 255;
        }
        x.putImageData(im, 0, 0); done(null, cv);
      }).catch(e => done(e, cv));
      return cv;
    }
  });
  const BASE = {
    osm: ["OpenStreetMap", () => L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 22, maxNativeZoom: 19, attribution: "© OpenStreetMap" })],
    topo: ["OpenTopoMap (rilievo)", () => L.tileLayer("https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png", { maxZoom: 22, maxNativeZoom: 17, attribution: "© OpenTopoMap, © OpenStreetMap" })],
    esritopo: ["Esri topografica", () => L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}", { maxZoom: 22, maxNativeZoom: 19, attribution: "Tiles © Esri" })],
    sat: ["Esri satellite", () => L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", { maxZoom: 22, maxNativeZoom: 19, attribution: "Tiles © Esri" })],
    relief: ["Rilievo ombreggiato (sempre disponibile)", () => new Relief({ maxZoom: 22, maxNativeZoom: 15, attribution: "Rilievo: Terrarium (Mapzen/AWS)" })]
  };
  let baseLayer = null, baseKey = "", tileErr = 0;
  function setBase(k) {
    if (baseLayer) map.removeLayer(baseLayer);
    baseKey = k; baseLayer = BASE[k][1](); baseLayer.addTo(map); tileErr = 0; $("basemap").value = k;
    if (baseLayer.on) baseLayer.on("tileerror", () => { if (++tileErr == 6 && baseKey != "relief") { log("Lo sfondo non risponde: passo al rilievo ombreggiato."); setBase("relief"); } });
  }
  $("basemap").innerHTML = Object.entries(BASE).map(([k, v]) => `<option value="${k}">${v[0]}</option>`).join("");
  $("basemap").onchange = e => setBase(e.target.value);
  setBase("osm");

  // ---------------------------------------------------------------- ricerca (Nominatim)
  let sTimer = null;
  $("search").addEventListener("input", () => { clearTimeout(sTimer); const q = $("search").value.trim(); if (q.length < 3 || parseCoord(q)) { $("results").hidden = true; return; } sTimer = setTimeout(() => search(q), 400); });
  $("search").addEventListener("keydown", e => { if (e.key == "Escape") { $("results").hidden = true; } if (e.key == "Enter") { clearTimeout(sTimer); search($("search").value.trim()); } });
  document.addEventListener("click", e => { if (!$("searchwrap").contains(e.target)) $("results").hidden = true; });
  // un luogo scelto: se non c'e' un viaggio diventa la prima tappa (e la mappa ci va), altrimenti si aggiunge in coda
  // la ricerca serve a muoversi: porta la mappa sul luogo e apre le sue informazioni (da li': Centra e ricostruisci, Indicazioni)
  function placePick(lat, lng, name, bb) {
    if (bb) map.fitBounds([[+bb[0], +bb[2]], [+bb[1], +bb[3]]], { maxZoom: 13, animate: false }); else map.setView([lat, lng], 12, { animate: false });
    st.placeName = name; info(lat, lng, name);
  }
  async function search(q) {
    const c = parseCoord(q); if (c) { $("results").hidden = true; $("search").value = ""; placePick(c[0], c[1], ptName(c[0], c[1])); return; }
    try {
      const r = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=6&q=${encodeURIComponent(q)}`, { headers: { "Accept-Language": "it" } });
      const items = await r.json(); const el = $("results"); el.innerHTML = "";
      if (!items.length) el.innerHTML = '<div class="sr muted">Nessun risultato</div>';
      for (const it of items) {
        const d = document.createElement("div"); d.className = "sr"; const nm = it.name || it.display_name.split(",")[0];
        d.innerHTML = `<div>${esc(nm)}</div><div class="muted small">${esc(it.display_name.split(",").slice(1, 3).join(",").trim())}</div>`;
        d.onclick = () => { el.hidden = true; $("search").value = ""; placePick(+it.lat, +it.lon, nm, it.boundingbox); };
        el.appendChild(d);
      }
      el.hidden = false;
    } catch (e) { log("Ricerca non disponibile: sposta la mappa a mano."); }
  }
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  // ---------------------------------------------------------------- livelli
  $("levels").innerHTML = `<button class="lv" data-l="0" title="Livello automatico secondo lo zoom">A</button>` + H.LEVELS.map(l =>
    `<button class="lv" data-l="${l.L}" style="--k:${l.L}" title="L${l.L}: ${l.example}\nArea ${l.area}, lato a lato ${distTxt(l.dist)}">${l.L}</button>`).join("");
  function distTxt(m) { return m < 1000 ? fmt(m, m < 10 ? 1 : 0) + " m" : fmt(m / 1000, m < 1e4 ? 1 : 0) + " km"; }
  // scala dei livelli: come Shift + rotella, sceglie il livello e inquadra la casella al centro dello schermo ("A" torna al livello dello zoom)
  // UN SOLO LIVELLO L, scelto sulla scala a destra (o Shift + rotella): e' la taglia della zona da ricostruire e il livello delle caselle.
  // Non muove mai la camera. «A» = L segue lo zoom. Cambia solo per una scelta dell'utente, mai da solo.
  [...$("levels").children].forEach(b => b.onclick = () => setL(+b.dataset.l));
  $("gridtoggle").onclick = () => { st.gridOn = !st.gridOn; $("gridtoggle").classList.toggle("off", !st.gridOn); st.tpl = null; redraw(); };
  $("gridtoggle").classList.toggle("off", !st.gridOn);
  $("how").onclick = () => $("howto").showModal(); $("howclose").onclick = () => $("howto").close();
  $("howto").addEventListener("click", e => { if (e.target == $("howto")) $("howto").close(); });
  $("theme").onclick = () => { st.dark = !st.dark; document.documentElement.dataset.theme = st.dark ? "dark" : "light"; applyPal(); };
  // opacita' dello sfondo: a zero resta solo il fondo del tema (nero o bianco) e la mappa storica
  const setBgOp = v => { st.bgOpacity = v; map.getPane("tilePane").style.opacity = v; $("bgop").value = v; };
  $("bgop").oninput = e => setBgOp(+e.target.value); setBgOp(1);
  $("paneltab").onclick = () => { document.body.classList.toggle("nopanel"); $("paneltab").textContent = document.body.classList.contains("nopanel") ? "›" : "‹"; setTimeout(() => map.invalidateSize(), 250); };
  function mpp() { const c = map.getSize().divideBy(2); return map.distance(map.containerPointToLatLng(c), map.containerPointToLatLng(c.add([100, 0]))) / 100; }
  // «A» (v0.20): il livello la cui casella e' poco piu' piccola dello schermo (entra nell'85% del lato corto). Prima: caselle di 18 px, microscopiche
  function autoLevel() { const m = mpp(), s = map.getSize(), lim = 0.85 * Math.min(s.x, s.y); let L = 1; for (const l of H.LEVELS) if (l.dist * 1.16 / m <= lim) L = Math.max(L, l.L); return L; }
  // livello scelto (Shift + rotella o scala) o quello dello zoom; mai caselle sotto i 3 px: da lontano L1 non si vede, si disegna il primo livello leggibile
  const minVisLevel = () => { const m = mpp(); let l = 1; while (l < 10 && H.lv(l).dist / m < 3) l++; return l; };
  const selLevel = () => st.lockLevel || autoLevel(); // il livello L scelto (scala o Shift + rotella; «A» = dallo zoom)
  // livello di DISEGNO delle caselle: L, ma mai caselle sotto i 3 px (si disegna il primo livello leggibile). Non cambia L ne' la zona
  const curLevel = () => Math.max(selLevel(), minVisLevel());
  function setL(l) { st.lockLevel = Math.max(0, Math.min(10, l)); levelChanged(); }

  // ---------------------------------------------------------------- livello di disegno su canvas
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
  const HexCanvas = L.Layer.extend({
    onAdd(m) { this._c = L.DomUtil.create("canvas", "hexcanvas"); m.getPane("hex").appendChild(this._c); m.on("moveend zoomend resize viewreset", this._reset, this); m.on("zoomstart", this._hide, this); this._reset(); },
    onRemove(m) { L.DomUtil.remove(this._c); m.off("moveend zoomend resize viewreset", this._reset, this); m.off("zoomstart", this._hide, this); },
    _hide() { this._c.style.display = "none"; },
    _reset() { const s = map.getSize(), dpr = window.devicePixelRatio || 1; L.DomUtil.setPosition(this._c, map.containerPointToLayerPoint([0, 0]));
      this._c.width = s.x * dpr; this._c.height = s.y * dpr; this._c.style.width = s.x + "px"; this._c.style.height = s.y + "px"; this._c.style.display = "";
      const x = this._c.getContext("2d"); x.setTransform(dpr, 0, 0, dpr, 0, 0); draw(x, s); }
  });
  let hexLayer = null;
  const redraw = () => { if (hexLayer) hexLayer._reset(); };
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

  let lastLvShown = 0, lvFlash = 0; // il nome del livello compare per un attimo quando cambia
  function draw(x, s) {
    x.clearRect(0, 0, s.x, s.y); frame();
    const L = curLevel(), ink = baseKey == "sat" && !(st.res && st.step == 7) ? "rgba(245,245,245," : "rgba(15,15,15,";
    [...$("levels").children].forEach(b => b.classList.toggle("on", +b.dataset.l == st.lockLevel || (!st.lockLevel && +b.dataset.l == 0)));
    const Ls = selLevel(); [...$("levels").children].forEach(b => { const l = +b.dataset.l; b.classList.toggle("cur", l == Ls); b.classList.toggle("has", !!st.res && l >= Math.max(1, st.res.Lsel - 3) && l <= st.res.Lsel); b.classList.toggle("zone", !!st.res && l == st.res.Lsel); });
    { const t = `L${Ls}, ${H.lv(Ls).area}: ${H.lv(Ls).example.toLowerCase()}` + (L != Ls ? ` (a questo zoom le caselle si vedono da L${L})` : ""); if ($("lvinfo").textContent != t) { $("lvinfo").textContent = t; if (lastLvShown && lastLvShown != L) { $("lvinfo").classList.add("flash"); clearTimeout(lvFlash); lvFlash = setTimeout(() => $("lvinfo").classList.remove("flash"), 1400); } lastLvShown = L; } }
    // 1. risultato storico a esagoni
    if (st.res && st.step == 7) { const oc = offCanvas(x), ox = oc.getContext("2d"); ox.setTransform(1, 0, 0, 1, 0, 0); ox.clearRect(0, 0, oc.width, oc.height); ox.setTransform(x.getTransform());
      drawResult(ox, s); x.save(); x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = st.opacity; x.drawImage(oc, 0, 0); x.restore(); legend(); }
    // 2. griglia: caselle del livello corrente e confini esatti dei loro padri
    if (st.gridOn) {
      const vis = visible(L, 9000);
      if (vis) {
        // griglia snella: solo le Y negli incroci di tre caselle (bracci lunghi st.yArm del lato)
        x.lineWidth = 0.9; x.strokeStyle = ink + "0.55)"; x.beginPath(); for (const [q, r] of vis) yHex(x, geo(L, q, r), st.yArm); x.stroke();
        if (L < 10) { // confine della regione (i 25 figli di un padre): il tratto centrale di ogni lato di confine, piu' spesso
          x.lineWidth = 0.9; x.strokeStyle = ink + "0.9)"; x.beginPath();
          for (const [q, r] of vis) { const g = geo(L, q, r), m = regionMask(g); if (!m) continue; proj(g); if (g.bad) continue; const v = g.p6;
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

  // ---------------------------------------------------------------- disegno del risultato
  // mai la zona come casella unica: al massimo il livello sotto (25 caselle), cosi' il risultato non sembra un blocco solo
  // al livello della zona si vede una casella sola (la media di tutta la zona): e' coerente con la scala
  function resLevel() { const L = curLevel(), R = st.res; return Math.min(R.Lsel > R.Lmin ? R.Lsel - 1 : R.Lsel, Math.max(R.Lmin, L)); }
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
  function applyPal() { const base = HYPSO_SETS[$("pal").value]; st.sepia = $("pal").value == "seppia"; document.body.classList.toggle("sepia", st.sepia); HYPSO = st.dark ? base.map(([e, c]) => [e, c.map(x => Math.round(x * 0.8))]) : base; $("legend").dataset.h = ""; legend(); redraw(); }
  function hypso(e) { if (e <= HYPSO[0][0]) return HYPSO[0][1]; for (let k = 1; k < HYPSO.length; k++) if (e < HYPSO[k][0]) { const [e0, a] = HYPSO[k - 1], [e1, b] = HYPSO[k], t = (e - e0) / (e1 - e0); return a.map((v, i) => Math.round(v + (b[i] - v) * t)); } return HYPSO[HYPSO.length - 1][1]; }
  // acqua: il colore resta quello della quota (il mare, che quota non ha, un grigio azzurro chiaro); sopra va il tratteggio blu
  function hexColorB(h) { const t = h.n || 1; if (h.cnt[9] / t >= 0.5) return "#dde7ee";
    if (st.iconMode == "col" && H.lv(curLevel()).dist / mpp() < 16 && h.cov != 7) return COV[h.cov][1]; return rgb(hypso(h.elev)); }
  // acqua (v0.21): righe leggermente a zigzag invece che dritte (motivo di 12×6 px che si ripete)
  let HATCH = null; function hatch(x) { if (!HATCH) { const c = document.createElement("canvas"); c.width = 12; c.height = 6; const y = c.getContext("2d"); y.strokeStyle = "#1f5a9e"; y.lineWidth = 1.2; y.lineJoin = "round";
      y.beginPath(); y.moveTo(0, 3.6); y.lineTo(3, 2.2); y.lineTo(6, 3.6); y.lineTo(9, 2.2); y.lineTo(12, 3.6); y.stroke(); HATCH = c; } return x.createPattern(HATCH, "repeat"); }
  const HATCH_CSS = `url('data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="12" height="6"><polyline points="0,3.6 3,2.2 6,3.6 9,2.2 12,3.6" fill="none" stroke="#1f5a9e" stroke-width="1.2"/></svg>')}')`;
  // icona dell'abitato: una casa (citta' grande, villaggio piccolo)
  // INSEDIAMENTI (v0.20): marcatore per densita' degli abitanti dei centri nella casella (approssimazione).
  // Citta' = c'e' un centro di almeno 2.000 abitanti (soglia urbana del motore); Villaggio = almeno 150 ab/km² nella casella, cioe' circa il triplo
  // della densita' rurale medievale piu' alta: li' la gente e' raccolta in un centro, non sparsa. Nel dettaglio fine: edifici su almeno il 40% della casella
  const SETTLE_D = 150;
  function settle(h, L) { if (h.town) return 2; if (h.pop && h.pop / (H.lv(L).areaM2 / 1e6) >= SETTLE_D) return 1; if (h.cnt && h.n && h.cnt[0] >= 0.4 * h.n) return 1; return 0; }
  function house(x, cx, cy, s, fill) { x.beginPath(); x.moveTo(cx - s, cy + s * .8); x.lineTo(cx - s, cy - s * .15); x.lineTo(cx, cy - s); x.lineTo(cx + s, cy - s * .15); x.lineTo(cx + s, cy + s * .8); x.closePath();
    x.fillStyle = fill; x.fill(); x.lineWidth = Math.max(1, s * .28); x.strokeStyle = "#fff"; x.stroke(); }
  let OC = null; function offCanvas(x) { if (!OC) OC = document.createElement("canvas"); if (OC.width != x.canvas.width || OC.height != x.canvas.height) { OC.width = x.canvas.width; OC.height = x.canvas.height; } return OC; }
  // icone per classe (impianto: si possono cambiare qui, una funzione per classe)
  const GLYPH = {
    0: (x, c, y, s) => { x.beginPath(); x.moveTo(c - s, y + s * .8); x.lineTo(c - s, y - s * .1); x.lineTo(c, y - s); x.lineTo(c + s, y - s * .1); x.lineTo(c + s, y + s * .8); x.closePath(); x.fillStyle = "#7a2a22"; x.fill(); },
    // campo (v0.21): tratti dorati dritti, chiaro e scuro alternati, come il grano; nella mappa riempiono la casella (fieldHatch)
    1: (x, c, y, s, dir = 0) => { x.save(); x.beginPath(); x.rect(c - s * .85, y - s * .85, s * 1.7, s * 1.7); x.clip(); hatchLines(x, c, y, s * 1.3, [0, Math.PI / 2, Math.PI / 4][dir], s * .34); x.restore(); },
    2: (x, c, y, s) => { x.fillStyle = "#5b3a1e"; x.fillRect(c - s * .1, y + s * .1, s * .2, s * .8); x.fillStyle = "#4f8a2e"; x.beginPath(); x.arc(c, y - s * .2, s * .62, 0, 7); x.fill(); x.fillStyle = "#c0392b"; for (const [dx, dy] of [[-.3, -.35], [.28, -.1], [0, .12], [.1, -.55]]) { x.beginPath(); x.arc(c + dx * s, y + dy * s, s * .12, 0, 7); x.fill(); } },
    3: (x, c, y, s) => { x.strokeStyle = "#3f7a22"; x.lineWidth = 1.3; x.beginPath(); for (const d of [-0.55, 0.55]) { x.moveTo(c + d * s - s * .3, y - s * .3); x.lineTo(c + d * s, y + s * .4); x.lineTo(c + d * s + s * .3, y - s * .3); } x.stroke(); },
    4: (x, c, y, s) => { x.fillStyle = "#7d5a3c"; for (const [dx, dy] of [[-.6, -.3], [.1, -.6], [.6, .1], [-.2, .4], [.4, .7]]) { x.beginPath(); x.arc(c + dx * s, y + dy * s, s * .14, 0, 7); x.fill(); } },
    // bosco (v0.21): triangolo verde alto, senza tronco
    5: (x, c, y, s) => { x.fillStyle = "#1f5a2c"; x.beginPath(); x.moveTo(c, y - s); x.lineTo(c + s * .42, y + s * .8); x.lineTo(c - s * .42, y + s * .8); x.closePath(); x.fill(); },
    6: (x, c, y, s) => { x.strokeStyle = "#1f6f8a"; x.lineWidth = 1.3; x.beginPath(); for (const d of [-.45, .45]) { x.moveTo(c - s * .9, y + d * s); x.lineTo(c + s * .9, y + d * s); } x.moveTo(c, y - s * .45); x.lineTo(c, y - s); x.moveTo(c, y - s * .45); x.lineTo(c - s * .35, y - s * .9); x.moveTo(c, y - s * .45); x.lineTo(c + s * .35, y - s * .9); x.stroke(); },
    10: (x, c, y, s) => { x.strokeStyle = "#4a7fa0"; x.lineWidth = 1.4; x.beginPath(); for (let k = 0; k < 3; k++) { const an = k * Math.PI / 3; x.moveTo(c - Math.cos(an) * s * .8, y - Math.sin(an) * s * .8); x.lineTo(c + Math.cos(an) * s * .8, y + Math.sin(an) * s * .8); } x.stroke(); },
    11: (x, c, y, s) => { x.strokeStyle = "#a8873a"; x.lineWidth = 1.4; x.beginPath(); for (const d of [-.45, .1, .65]) { x.moveTo(c - s * .9, y + d * s); x.quadraticCurveTo(c - s * .45, y + d * s - s * .35, c, y + d * s); x.quadraticCurveTo(c + s * .45, y + d * s + s * .35, c + s * .9, y + d * s); } x.stroke(); },
    // roccia (v0.21): triangolo basso a base larga
    8: (x, c, y, s) => { x.fillStyle = "#666"; x.beginPath(); x.moveTo(c - s, y + s * .55); x.lineTo(c, y - s * .35); x.lineTo(c + s, y + s * .55); x.closePath(); x.fill(); }
  };
  // righe parallele alternate chiaro/scuro (grano), centrate in (c, y), raggio rad, angolo an, passo sp
  function hatchLines(x, c, y, rad, an, sp) { const ux = Math.cos(an), uy = Math.sin(an), nx = -uy, ny = ux; x.lineWidth = Math.max(1, sp * .42); x.lineCap = "butt";
    for (let k = -Math.ceil(rad / sp), i = 0; k * sp <= rad; k++, i++) { const ox = c + nx * k * sp, oy = y + ny * k * sp; x.strokeStyle = (k & 1) ? "#8f6d14" : "#e8c95e"; x.beginPath(); x.moveTo(ox - ux * rad, oy - uy * rad); x.lineTo(ox + ux * rad, oy + uy * rad); x.stroke(); } }
  // direzione dei tratti del campo: (q - r) mod 3 colora la griglia esagonale con 3 colori, due vicine non hanno mai la stessa direzione
  const fieldDir = h => (((h.q - h.r) % 3) + 3) % 3;
  function fieldHatch(x, g, h, px) { x.save(); x.beginPath(); pathHex(x, g); x.clip(); const p = PC(g); hatchLines(x, p.x, p.y, px * 0.7, [0, Math.PI / 2, Math.PI / 4][fieldDir(h)], Math.max(3, px * 0.09)); x.restore(); }
  const glyphCache = {}; function glyphURL(k) { if (!glyphCache[k]) { const c = document.createElement("canvas"); c.width = c.height = 28; const x = c.getContext("2d"); x.fillStyle = "#f2efe6"; x.fillRect(0, 0, 28, 28); GLYPH[k](x, 14, 14, 10); glyphCache[k] = c.toDataURL(); } return glyphCache[k]; }
  // caselle troppo piccole per un'icona: agg = icone del primo livello piu' grosso dove ci stanno (una ogni 25, 625... caselle);
  // dot = un pallino del colore della copertura al centro di ogni casella; col = sotto soglia il colore passa alla copertura; fit = nessuna icona
  function iconsSmall(x, L, M) { const R = st.res; let Lc = L; while (Lc < R.Lsel && H.lv(Lc).dist / mpp() < 16) Lc++;
    if (Lc > L && R.lv[Lc] && H.lv(Lc).dist / mpp() >= 16) drawIcons(x, R.lv[Lc], Lc, 1.3 * H.lv(Lc).dist / mpp() + 20, H.lv(Lc).dist / mpp(), false, true); }
  function drawDots(x, lvd, L, M, px) { if (px < 3) return; const r = Math.max(1, px * 0.22), by = new Map();
    for (const h of lvd.hexes) { if (h.cov == 7 || h.cov == 9) continue; const g = geo(L, h.q, h.r); if (!onScreen(g, M)) continue; const c = COV[h.cov][1]; (by.get(c) || by.set(c, []).get(c)).push(PC(g)); }
    for (const [c, list] of by) { x.fillStyle = c; x.beginPath(); for (const p of list) { x.moveTo(p.x + r, p.y); x.arc(p.x, p.y, r, 0, 7); } x.fill(); } }
  function drawIcons(x, lvd, L, M, px, detail, agg) {
    if (px < 16) return; const s = Math.min(9, px * 0.18);
    for (const h of lvd.hexes) { const g = geo(L, h.q, h.r); if (!onScreen(g, M)) continue; const p = PC(g), t = h.n || 1;
      if (h.cnt ? isWater(h) : h.cov == 7 || h.cov == 9) continue;
      // un solo simbolo per casella, quello della classe prevalente; l'abitato lo disegna il livello degli abitati (casa)
      // classe 0 = edifici del dettaglio fine: si disegna la casa del Villaggio
      const k = h.cov; if (k == 0 && !st.show.towns) continue; if (k == 1 && !agg) { fieldHatch(x, g, h, px); continue; } const f = GLYPH[k]; if (f) f(x, p.x, p.y, s, fieldDir(h)); }
  }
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
  function hexColor(h, L) {
    if (st.style == "B" && st.view == "cov") return hexColorB(h);
    if (st.view == "pace") return PACE[h.pace][2];
    if (st.view == "elev") { const R = st.res, t = Math.max(0, Math.min(1, (h.elev - R.eMin) / Math.max(1, R.eMax - R.eMin))); const c = [[46, 110, 80], [200, 200, 140], [170, 120, 80], [245, 245, 245]], k = Math.min(2, Math.floor(t * 3)), f = t * 3 - k; return `rgb(${c[k].map((v, i) => Math.round(v + (c[k + 1][i] - v) * f)).join(",")})`; }
    if (st.view == "ter") return TER[h.ter][1];
    return COV[h.cov][1];
  }
  // vista allargata di quanto serve perche' le caselle grandi, col centro fuori schermo, vengano comunque disegnate
  function viewPad(L) { const w = map.getSize().x * mpp(); return map.getBounds().pad(0.1 + 1.2 * H.lv(L).dist / Math.max(1, w)); }
  const isWater = h => h.cnt && (h.cnt[7] + h.cnt[9]) / (h.n || 1) >= 0.5;
  function drawResult(x, s) {
    const R = st.res, L = resLevel(), lvd = R.lv[L], view = viewPad(L), M = 1.3 * H.lv(L).dist / mpp() + 20;
    // riempimenti raggruppati per colore: un solo fill per colore invece di uno per casella
    const vis = [], groups = new Map();
    const rv = st.reveal, rp = rv ? (performance.now() - rv.t0) / rv.dur : 2; // caselle che compaiono a gruppi, in ordine sparso
    for (const h of lvd.hexes) { const g = geo(L, h.q, h.r); if (!onScreen(g, M)) continue; if (rp < 1 && ((h.q * 7919 + h.r * 104729) >>> 0) % 997 / 997 > rp) continue; g.h = h; vis.push(g); const c = hexColor(h, L); (groups.get(c) || groups.set(c, []).get(c)).push(g); }
    for (const [c, list] of groups) { x.beginPath(); for (const g of list) pathHex(x, g); x.fillStyle = c; x.fill(); }
    if (rp < 1) { reqRedraw(); return; } if (rv) st.reveal = null;
    if (st.style == "B" && st.view == "cov") { // acqua: tratteggio blu sopra il colore della quota
      x.beginPath(); let any = 0; for (const g of vis) { const h = g.h; if (h && isWater(h)) { pathHex(x, g); any = 1; } }
      if (any) { x.fillStyle = hatch(x); x.fill(); } }
    // bordi delle caselle solo se le caselle sono abbastanza grandi: sotto gli 8 px la mappa si legge come un mosaico
    if (H.lv(L).dist / mpp() >= 8) { x.lineWidth = 0.5; x.strokeStyle = "rgba(255,255,255,0.5)"; x.beginPath(); for (const g of vis) halfHex(x, g); x.stroke(); }
    const detOn = R.detail && (curLevel() <= 3 || curLevel() < R.Lmin);
    if (detOn) drawDetail(x, view);
    const px = H.lv(L).dist / mpp();
    // icone e pallini del motore dove il dettaglio fine non c'e' (ancora in download, o OSM non risponde): prima sparivano del tutto
    // appena partiva il dettaglio fine, e le caselle restavano vuote, «senza dati»
    let lvi = lvd; if (detOn && L <= 4) { const hs = lvd.hexes.filter(h => { const [a, b] = H.ancestor(L, h.q, h.r, 4); return !R.detail[H.id(4, a, b)]; }); lvi = { hexes: hs, idx: lvd.idx }; } else if (detOn) lvi = { hexes: [], idx: lvd.idx };
    if (st.style == "B" && st.view == "cov" && lvi.hexes.length) { if (px >= 16) drawIcons(x, lvi, L, M, px); else if (st.iconMode == "agg") iconsSmall(x, L, M); else if (st.iconMode == "dot") drawDots(x, lvi, L, M, px); }
    // strade e fiumi: spessore costante sullo schermo a ogni zoom (non scala con le caselle)
    if (st.show.slope && st.view == "cov") drawSlopes(x, lvd, L, M, px);
    // con caselle piccolissime sullo schermo le linee si assottigliano e restano solo i fiumi che si vedrebbero a quella scala
    const LW = Math.max(1, Math.min(2.2, px * 0.45)); let Lvis = 1; while (Lvis < 10 && H.lv(Lvis).dist / mpp() < 10) Lvis++;
    // prima i fiumi, poi le strade sopra (niente ponti come segno: dove una strada passa un fiume si vedono le due linee incrociate)
    const rivE = new Set(), ekey = (a, b) => a < b ? a + "," + b : b + "," + a;
    // fiumi: stesso azzurro e stesso spessore; i non navigabili tratteggiati. Mai nel mare.
    if (st.show.rivers) {
      const thr = 25 * Math.pow(6, Math.max(L, Lvis) - 5); x.lineCap = "round"; x.strokeStyle = "#3d8fd6"; x.lineWidth = LW;
      for (const nav of [0, 1]) { x.setLineDash(nav ? [] : [5, 3]); x.beginPath();
        // niente fiumi nell'acqua (v0.21): una casella per lo piu' d'acqua non ha fiume; verso una casella di mare il fiume si ferma alla costa (meta' tratto)
        for (const h of lvd.hexes) { if (h.riv < thr || !h.down || h.cov == 9 || isWater(h) || !!h.nav != !!nav) continue; const dn = h.down.ll ? null : lvd.hexes[h.down.i], pa = PC(geo(L, h.q, h.r));
          let pb = dn ? PC(geo(L, dn.q, dn.r)) : P(h.down.ll); if (dn && isWater(dn)) pb = { x: (pa.x + pb.x) / 2, y: (pa.y + pb.y) / 2 }; x.moveTo(pa.x, pa.y); x.lineTo(pb.x, pb.y); if (!h.down.ll) rivE.add(ekey(lvd.idx.get(H.key(h.q, h.r)), h.down.i)); }
        x.stroke(); }
      x.setLineDash([]); x.lineCap = "butt";
      // verso della corrente: un ">" vicino a ogni lato da cui l'acqua esce (uno per corso d'acqua), mai nel mare
      if (px > 22) { const z = 5;
        for (const h of lvd.hexes) { if (!h.exits || h.cov == 9) continue; const g = geo(L, h.q, h.r); if (!onScreen(g, M)) continue; const pc = P(g.c);
          for (const ex of h.exits) { if (ex.a < thr) continue; const va = P(g.v[ex.k]), vb = P(g.v[(ex.k + 1) % 6]), mx = (va.x + vb.x) / 2, my = (va.y + vb.y) / 2, ang = Math.atan2(my - pc.y, mx - pc.x);
            const cx = pc.x + (mx - pc.x) * 0.72, cy = pc.y + (my - pc.y) * 0.72;
            x.beginPath(); x.moveTo(cx - z * Math.cos(ang - 0.7), cy - z * Math.sin(ang - 0.7)); x.lineTo(cx, cy); x.lineTo(cx - z * Math.cos(ang + 0.7), cy - z * Math.sin(ang + 0.7));
            x.lineWidth = 1.6; x.strokeStyle = "#1f5fae"; x.stroke(); } } }
    }
    // due sole classi sulla mappa: strada (continua) e sentiero (tratteggiato). Alle scale grandi restano solo le strade piu' importanti.
    if (st.show.roads) for (const cl of [1, 2]) {
      if (cl == 1 && (!st.show.paths || L >= 6)) continue;
      // un colore solo, niente bordo: strada bianca continua, sentiero bianco tratteggiato
      x.strokeStyle = "#ffffff"; x.lineWidth = cl == 2 ? LW : Math.max(1, LW * 0.8); x.setLineDash(cl == 1 ? [4, 4] : []);
      x.beginPath(); for (const [a, b, c] of lvd.roads) { if (cl == 1 ? c != 1 : (c < 2 || (c == 2 && L >= 7))) continue; const pa = PC(geo(L, lvd.hexes[a].q, lvd.hexes[a].r)), pb = PC(geo(L, lvd.hexes[b].q, lvd.hexes[b].r));
        // strada che segue il fiume sullo stesso tratto: spostata di lato, cosi' si vedono tutte e due
        let ox = 0, oy = 0; if (rivE.has(ekey(a, b))) { const dx = pb.x - pa.x, dy = pb.y - pa.y, l = Math.hypot(dx, dy) || 1, o = LW * 1.5 + 2; ox = -dy / l * o; oy = dx / l * o; }
        x.moveTo(pa.x + ox, pa.y + oy); x.lineTo(pb.x + ox, pb.y + oy); }
      x.stroke(); x.setLineDash([]);
    }
    // abitati
    if (st.show.towns) {
      x.font = "600 12px Inter, system-ui, sans-serif"; x.textBaseline = "middle";
      // una casa solo dove l'abitato e' la classe della casella (un elemento per casella); il nome della citta' resta come toponimo
      x.font = "italic 600 12px Georgia, serif";
      for (const h of lvd.hexes) { const sv = settle(h, L); if (!sv) continue; const p = PC(geo(L, h.q, h.r)); let r = 0;
        if (px > 6) { r = h.town ? Math.max(5, Math.min(px * 0.3, 4 + Math.sqrt(h.townPop) / 12)) : Math.max(2.5, Math.min(px * 0.16, 7)); house(x, p.x, p.y, r, h.town ? "#8e1f17" : "#6e2a2a"); }
        if (h.town && h.name) { x.lineWidth = 3; x.strokeStyle = "rgba(0,0,0,.65)"; x.strokeText(h.name, p.x + r + 4, p.y); x.fillStyle = "#fff"; x.fillText(h.name, p.x + r + 4, p.y); }
      }
    }
  }
  // ---------------------------------------------------------------- clic: scelta zona, percorso, informazioni
  // griglia nascosta: la casella del livello in vista con centro sotto il mouse (come se la griglia fosse ricostruita li'), e il contorno dei suoi 25 figli
  function tplAt(lat, lng) { const L = zoneLevel(), o = H.origin(); H.setOrigin(lat, lng); const hex = H.corners(L, 0, 0), segs = [];
    if (L > 1) for (const [q, r] of H.children(0, 0)) { const cs = H.corners(L - 1, q, r); for (let e = 0; e < 6; e++) { const [dq, dr] = H.EDGE_NB[e], [pq, pr] = H.parent(q + dq, r + dr); if (pq || pr) segs.push([cs[e], cs[(e + 1) % 6]]); } }
    H.setOrigin(o[0], o[1]); return { L, hex, segs }; }
  function drawTpl(x) { const T = st.tpl; x.save(); x.lineJoin = "round";
    // solo la forma reale (il contorno frastagliato dei 25 figli; a L1 l'esagono stesso), tratteggiata con alone chiaro: l'esagono di riferimento confondeva
    x.beginPath(); if (T.segs.length) for (const [a, b] of T.segs) { const pa = P(a), pb = P(b); x.moveTo(pa.x, pa.y); x.lineTo(pb.x, pb.y); } else { T.hex.forEach((c, i) => { const p = P(c); i ? x.lineTo(p.x, p.y) : x.moveTo(p.x, p.y); }); x.closePath(); }
    x.lineWidth = 3.4; x.strokeStyle = "rgba(255,255,255,.7)"; x.stroke(); x.setLineDash([6, 4]); x.lineWidth = 1.6; x.strokeStyle = "#111"; x.stroke();
    // etichetta: livello e area della zona che il doppio clic ricostruirebbe (la taglia non dipende dallo zoom)
    const at = st.pin || st.mouse; if (at) { const p = P(at), t = `Zona L${T.L} · ${H.lv(T.L).area}`; x.setLineDash([]); x.font = "600 12px Inter, system-ui, sans-serif"; x.textBaseline = "middle";
      const w = x.measureText(t).width; x.fillStyle = "rgba(15,15,15,.78)"; x.fillRect(p.x + 14, p.y + 10, w + 12, 20); x.fillStyle = "#fff"; x.fillText(t, p.x + 20, p.y + 20); }
    x.restore(); }
  let rq = 0; const reqRedraw = () => { if (!rq) rq = requestAnimationFrame(() => { rq = 0; redraw(); }); };
  const updTpl = () => { const at = st.pin || st.mouse; st.tpl = !st.gridOn && at ? tplAt(at.lat, at.lng) : null; };
  map.on("mousemove", e => { st.mouse = e.latlng; if (!st.gridOn) { updTpl(); reqRedraw(); } });
  map.getContainer().addEventListener("mouseleave", () => { st.mouse = null; if (st.tpl && !st.pin) { st.tpl = null; reqRedraw(); } });
  // Shift + rotella: cambia il livello delle caselle senza muovere la camera (se il livello sarebbe illeggibile, la camera si avvicina)
  // Ctrl + rotella: salto di zoom, ogni scatto porta allo zoom del livello successivo. La rotella da sola: zoom libero
  let lastLv = 0;
  const zoomForLevel = (Lt, px) => map.getZoom() - Math.log2(H.lv(Lt).dist / (px * mpp()));
  map.getContainer().addEventListener("wheel", e => { if (!e.ctrlKey && !e.shiftKey) return; e.preventDefault(); e.stopImmediatePropagation(); const now = performance.now(); if (now - lastLv < 160) return; lastLv = now;
    const d = (e.deltaY || e.deltaX) > 0 ? 1 : -1, at = map.mouseEventToLatLng(e);
    if (e.ctrlKey) { const s = map.getSize(), Lt = Math.max(1, Math.min(10, autoLevel() + d)); map.setZoomAround(at, Math.min(map.getMaxZoom(), zoomForLevel(Lt, 0.8 * Math.min(s.x, s.y) / 1.16))); return; }
    setL(Math.max(1, Math.min(10, selLevel() + d))); }, { capture: true, passive: false }); // Shift + rotella: solo L, la camera non si muove
  // inquadra una casella intera: riempie lo schermo al 90% (5% di margine per lato), avvicinandosi o allontanandosi.
  // Cosi' cambiare livello mostra subito quanto e' grande una casella di quel livello
  function cellBounds(Lt, lat, lng) { const [q, r] = H.fromLatLng(Lt, lat, lng), la = [], lo = [], Ld = Math.max(1, Lt - 2);
    for (const [a, b] of (Lt > 1 ? H.descendants(Lt, q, r, Ld) : [[q, r]])) for (const [p1, p2] of H.corners(Lt > 1 ? Ld : Lt, a, b)) { la.push(p1); lo.push(p2); }
    return L.latLngBounds([Math.min(...la), Math.min(...lo)], [Math.max(...la), Math.max(...lo)]); }
  function fitCell(Lt, lat, lng) { const s = map.getSize(), b = cellBounds(Lt, lat, lng);
    map.once("moveend", levelChanged); map.fitBounds(b, { padding: [s.x * 0.05, s.y * 0.05], maxZoom: map.getMaxZoom() }); }
  // doppio clic = clic + «Centra e ricostruisci»
  map.doubleClickZoom.disable();
  map.on("dblclick", e => { map.closePopup(); rebuild(e.latlng.lat, e.latlng.lng, zoneLevel()); }); // niente conferma (scelta di Michele)
  // con una mappa pronta: fuori dalla zona, zona nuova allo stesso livello; dentro, zona nuova un livello sotto (minimo L4) centrata sul punto
  // la taglia della zona e' sempre quella scelta (Zona L4-L10 nel pannello, Alt + rotella, tasti 4-9 e 0): non dipende dallo zoom ne' dalla mappa gia' pronta.
  // Prima con una mappa pronta si riusava il livello della zona vecchia: si chiedeva L4 e usciva L6.
  map.on("click", e => {
    const { lat, lng } = e.latlng;
    if (st.trip.pts.length) { tripClick(lat, lng); return; }
    // clic fuori con la scheda aperta: si chiude e basta (click away)
    if (st.pin || performance.now() - (st.pinClosed || 0) < 250) { map.closePopup(); return; }
    info(lat, lng);
  });
  // la sagoma si ferma sul punto cliccato finche' la scheda e' aperta: si vede su cosa si sta lavorando
  map.on("popupclose", () => { st.pin = null; st.pinClosed = performance.now(); updTpl(); reqRedraw(); });

  // ---------------------------------------------------------------- griglia di gioco: centro scelto
  function setGridOrigin(lat, lng, Lz) { // Lz: livello della zona da selezionare (0:0 centrata sul punto), 0 = nessuna
    H.setOrigin(lat, lng); geoCache.clear(); borderCache.clear();
    if (st.res) { newZone(); log("Griglia spostata: la mappa ricostruita è stata scartata."); }
    st.sel = Lz ? { L: Lz, q: 0, r: 0 } : null; selInfo(); updHash(); redraw();
  }
  // l'indirizzo non ricorda la zona (ricaricare la pagina riparte pulito); il link a una zona si copia dal clic destro
  const zoneLink = () => st.sel ? location.origin + location.pathname + location.search + "#centro=" + H.origin().map(v => v.toFixed(5)).join(",") + "&zona=" + H.id(st.sel.L, st.sel.q, st.sel.r) : "";
  function updHash() { if (location.hash) history.replaceState(null, "", location.pathname + location.search); }
  function parseCoord(t) { const m = String(t).trim().match(/^(-?\d+(?:[.,]\d+)?)\s*[,; ]\s*(-?\d+(?:[.,]\d+)?)$/); if (!m) return null; const a = +m[1].replace(",", "."), b = +m[2].replace(",", "."); return Math.abs(a) <= 85 && Math.abs(b) <= 180 ? [a, b] : null; }
  // menu del clic destro
  let ctxLL = null;
  // clic destro: menu tecnico dove si clicca; prima voce «Centra qui» (sposta solo la camera, la mappa storica resta com'e'). Niente in automatico
  map.on("contextmenu", e => { ctxLL = e.latlng; const m = $("ctx"); m.style.left = e.originalEvent.clientX + "px"; m.style.top = e.originalEvent.clientY + "px"; m.hidden = false; $("ctxll").textContent = `${fmt(ctxLL.lat, 5)}, ${fmt(ctxLL.lng, 5)}`; });
  document.addEventListener("click", e => { if (!$("ctx").contains(e.target)) $("ctx").hidden = true; });
  map.on("movestart", () => { $("ctx").hidden = true; });
  $("ctx").onclick = e => { const a = e.target.closest("[data-a]"); if (!a || !ctxLL) return; $("ctx").hidden = true;
    if (a.dataset.a == "link") { const t = zoneLink(); if (t && navigator.clipboard) navigator.clipboard.writeText(t); log(t ? "Link alla zona copiato." : "Nessuna zona da copiare."); }
    if (a.dataset.a == "center") centerHere(ctxLL.lat, ctxLL.lng);
    if (a.dataset.a == "copy") { navigator.clipboard && navigator.clipboard.writeText(`${ctxLL.lat.toFixed(6)}, ${ctxLL.lng.toFixed(6)}`); } };
  // «Centra qui» (v0.20): centra la camera E la griglia esagonale. Senza mappa la griglia riparte dal punto (la casella 0:0 e' li').
  // Con una mappa la griglia e' quella della mappa (spostarla la sfaserebbe): la camera va al centro della casella sotto il punto, al livello disegnato
  function centerHere(lat, lng) {
    if (!st.res) { setGridOrigin(lat, lng, 0); map.panTo([lat, lng]); updTpl(); return; }
    const L = resLevel(), [q, r] = H.fromLatLng(L, lat, lng), c = H.center(L, q, r); map.panTo(c); }
  function newZone() { st.res = null; st.route = null; $("regen").classList.remove("dirty"); setTimeout(selInfo, 0); if (overlay) { map.removeLayer(overlay); overlay = null; } $("result").hidden = $("resbar").hidden = $("diary").hidden = true; $("routeinfo").textContent = ""; legend(); redraw(); }
  $("discard").onclick = () => { cancelGen(); newZone(); st.sel = null; selInfo(); updHash(); redraw(); log("Mappa scartata."); };
  // ---------------------------------------------------------------- Ricostruisci: la zona ha la taglia del livello L scelto (minimo L4), centrata sul punto
  const zoneLevel = () => Math.max(1, Math.min(10, selLevel())); // la zona ha la taglia di L, da L1 a L10 (v0.21: prima minimo L4)
  function openPanel() { document.body.classList.remove("nopanel"); $("paneltab").textContent = "‹"; setTimeout(() => map.invalidateSize(), 250); }
  function rebuild(lat, lng, Lz) {
    // con «A» il livello ricostruito resta fermo: inquadrare la zona dopo il calcolo non lo cambia
    Lz = Lz || zoneLevel(); cancelGen(); if (!st.lockLevel) st.lockLevel = Lz; setGridOrigin(lat, lng, Lz);
    setInMode("base"); openPanel(); startGen();
  }
  function selInfo() {
    $("hint").hidden = !!st.sel; if (!st.gen) { const b = $("go"); b.hidden = !!st.res; b.disabled = !st.sel; b.textContent = st.sel ? "Ricostruisci la zona" : "Doppio clic sulla mappa per scegliere la zona"; }
    if (!st.sel) { $("selinfo").textContent = ""; return; }
    const l = H.lv(st.sel.L);
    $("selinfo").innerHTML = `<b>Zona ${H.id(st.sel.L, st.sel.q, st.sel.r)}</b> · ${l.area} <span class="muted small">(${l.example})</span><div id="status" class="note"></div>`;
  }
  function info(lat, lng, name) {
    const Lv = curLevel(); let html = "";
    if (st.res) {
      const R = st.res, L = resLevel(), lvd = R.lv[L], [q, r] = H.fromLatLng(R.Lmin, lat, lng), [qa, ra] = H.ancestor(R.Lmin, q, r, L), i = lvd.idx.get(H.key(qa, ra));
      if (i !== undefined) {
        const h = lvd.hexes[i], tot = h.n || 1, top = [...h.cnt].map((v, k) => [v / tot, k]).filter(v => v[0] >= 0.03).sort((a, b) => b[0] - a[0]).slice(0, 4);
        html = `<b>${H.id(L, h.q, h.r)}</b> · ${H.lv(L).area}<br>` +
          `<span class="muted">Terreno</span> <b>${TER[h.ter][0]}</b>, quota media ${fmt(h.elev)} m, pendenza media ${fmt(h.slope)}%<br><span class="muted">Copertura</span><br>` +
          top.map(([f, k]) => `<i class="sw" style="background:${COV[k][1]}"></i>${COV[k][0]} ${fmt(f * 100)}% <span class="muted">(${USE[k]})</span>`).join("<br>") +
          `<br><span class="muted">Elementi</span> ` + (h.road ? ROADN[h.road] : "nessuno") +
          `<br>Marcia: <b>${PACE[h.pace][0]}</b>` +
          `<br>Fiume: ${h.riv >= 10 ? `bacino ${fmt(h.riv)} km²${h.nav ? ", navigabile" : ""}` : "nessuno"}` +
          `<br>Abitanti nei centri: ${h.pop ? `~${fmt(h.pop)}${h.name ? " · " + esc(h.name) : ""}${h.town ? " (città)" : ""}` : "nessun centro (case sparse non contate)"}` +
          (curLevel() < L ? `<br><span class="muted small">Dati della casella L${L} che contiene il punto: sotto L${L} c'è solo la copertura dal dettaglio fine.</span>` : "");
      }
    }
    if (!html) { const [q, r] = H.fromLatLng(Lv, lat, lng); html = `<b>${H.id(Lv, q, r)}</b> · ${H.lv(Lv).area}<br>${H.lv(Lv).example}`; }
    const Lz = zoneLevel();
    html += `<br><span class="muted small">${fmt(lat, 5)}, ${fmt(lng, 5)}</span>` +
      `<button data-rebuild="${lat},${lng}" title="Ricostruisce la casella L${Lz} centrata su questo punto">Ricostruisci (L${Lz} · ${H.lv(Lz).area})</button>` +
      `<button data-trip="${lat},${lng}" data-name="${esc(name || "")}">${st.trip.pts.length ? "Aggiungi all'itinerario" : "Indicazioni da qui"}</button>`;
    if (name) html = `<b>${esc(name)}</b><br>` + html;
    L.popup({ maxWidth: 280 }).setLatLng([lat, lng]).setContent(html).openOn(map);
    st.pin = { lat, lng }; updTpl(); reqRedraw();
  }

  // ---------------------------------------------------------------- parametri d'epoca: tre livelli di input
  $("arch").innerHTML = `<option value="auto">Automatico (dedotto dall'area)</option>` + Object.entries(ARCH).map(([k, v]) => `<option value="${k}">${v.n}</option>`).join("");
  function fromArch() { const y = +$("year").value, k = $("arch").value == "auto" ? (st.lastArch || "nordovest") : $("arch").value, a = archRow(k, y); $("yearv").textContent = y;
    $("dens").value = a.d; $("urb").value = a.u; $("regime").value = a.r; $("fase").value = a.f; $("prima").value = a.p;
    $("archnote").textContent = $("arch").value == "auto" ? `L'archetipo sarà dedotto dall'area al momento di ricostruire.` : `All'anno ${y}: densità ~${a.d} ab/km², ${a.u}% in città, fase ${a.f}.`; }
  $("arch").value = "auto"; $("arch").onchange = fromArch; $("year").oninput = fromArch; fromArch();
  st.inMode = "base";
  // v0.19: Semplice e Avanzato visibili ma bloccati (lavori in corso): per ora si ricostruisce solo con Base
  [...$("inmode").children].forEach(b => { if (b.dataset.m != "base") { b.disabled = true; b.title = "In lavorazione: per ora si usa solo Base"; b.textContent += " (WIP)"; } });
  function setInMode(m) { if (m != "base") m = "base"; st.inMode = m; [...$("inmode").children].forEach(b => b.classList.toggle("on", b.dataset.m == m)); $("m_base").hidden = m != "base"; $("m_reg").hidden = m == "base"; $("m_adv").hidden = m != "adv"; }
  [...$("inmode").children].forEach(b => b.onclick = () => setInMode(b.dataset.m)); setInMode("base");
  // manopole del pannello Avanzato (valori predefiniti nel motore, KNOBS)
  const KN = [["gl", "Peso del genius loci", "moltiplica il bonus delle località di oggi e dei segni storici", 0.1], ["town", "Distanza minima tra città (km)", "", 1], ["minTown", "Taglia minima di una città (ab)", "", 100],
    ["vil", "Abitanti medi per villaggio", "", 10], ["river", "Bacino per far nascere un corso d'acqua (km²)", "", 0.1], ["hand", "Umido: altezza massima sul fiume (m)", "", 0.5],
    ["fatica", "Scala della fatica (km)", "quanto pesa la salita nell'arrivare ai campi", 0.5], ["roads", "Moltiplicatore delle strade", "quota di collegamenti che diventano strade", 0.1]];
  $("knobs").innerHTML = KN.map(([k, l, h, stp]) => `<label for="k_${k}" title="${h}">${l}</label><input type="number" id="k_${k}" step="${stp}" value="${KNOBS[k]}">`).join("");
  $("kreset").onclick = () => KN.forEach(([k]) => $("k_" + k).value = KNOBS[k]);
  // archetipo dedotto dall'area (ipotesi): quota e pendenza per la montagna, posizione per le facciate climatiche
  function guessArch(A, lat, lng) {
    let n = 0, el = 0, sl = 0; const { w, h, dem, cm } = A;
    for (let r = 1; r < h - 1; r += 3) for (let c = 1; c < w - 1; c += 3) { const i = r * w + c; if (dem[i] <= 0) continue; n++; el += dem[i]; sl += Math.hypot(dem[i + 1] - dem[i - 1], dem[i + w] - dem[i - w]) / (2 * cm) * 100; }
    el = n ? el / n : 0; sl = n ? sl / n : 0;
    if (el > 700 || sl > 25) return ["montano", `quota media ${fmt(el)} m, pendenza media ${fmt(sl)}%`];
    if (lat < 44.6 && lng > -9.5 && lng < 36) return ["mediterraneo", `latitudine ${fmt(lat, 1)}°, bacino mediterraneo`];
    if ((lng < -1.5 && lat >= 42) || (lat > 51 && lng < -2.5)) return ["atlantico", "facciata atlantica"];
    if (lng >= 9 && lat >= 46.5) return ["centroest", "Europa centrale"];
    return ["nordovest", "pianure e colline nord-occidentali"];
  }
  // dettaglio minimo: la zona e fino a 3 livelli sotto (piu' livelli = rilievo piu' fine = piu' lento)

  // ---------------------------------------------------------------- generazione e passaggio agli esagoni
  $("regen").onclick = () => { cancelGen(); startGen(); };
  // Vai alla mappa: la camera inquadra tutta la zona ricostruita (utile se ci si e' allontanati e la mappa era piccolissima)
  $("goto").onclick = () => { const R = st.res; if (!R) return; const c = H.center(R.Lsel, R.sel.q, R.sel.r); fitCell(R.Lsel, c[0], c[1]); };
  const markDirty = e => { if (st.res && e.target.closest("#inmode,#m_base,#m_reg,#m_adv,#knobs,#nlev,#osm,#arch,#year,#kreset")) $("regen").classList.add("dirty"); };
  $("panel").addEventListener("input", markDirty); $("panel").addEventListener("change", markDirty); $("panel").addEventListener("click", e => { if (e.target.closest("#inmode button,#kreset")) markDirty(e); });
  // ---- generazione: il motore gira in un Web Worker (la pagina resta viva), con avanzamento nel pulsante e Annulla
  let ENGINE_URL = null;
  // il motore usa d3-delaunay per la rete stradale: il worker lo carica dallo stesso indirizzo della pagina
  const DELAUNAY_SRC = (document.querySelector('script[src*="d3"]') || {}).src || "";
  function runEngine(A, T, onLog, tok, onSnap) {
    return new Promise((res, rej) => {
      const inPage = () => { try { res(generate(A, T, onLog, onSnap)); } catch (er) { rej(er); } };
      let w; try { ENGINE_URL = ENGINE_URL || URL.createObjectURL(new Blob([(DELAUNAY_SRC ? `importScripts(${JSON.stringify(DELAUNAY_SRC)});\n` : "") + HM_ENGINE.toString() + "\nconst E=HM_ENGINE();onmessage=e=>{try{const S=E.generate(e.data.A,e.data.T,s=>postMessage({log:s}),(k,o)=>postMessage({snap:k,o}));postMessage({S})}catch(err){postMessage({err:String(err&&err.message||err)})}};"], { type: "text/javascript" })); w = new Worker(ENGINE_URL); }
      catch (e) { inPage(); return; } // senza worker (alcuni browser aprendo il file in locale) si calcola nella pagina
      let ok = false;
      tok.kill = () => { w.terminate(); rej(new Error("annullato")); };
      w.onmessage = e => { const d = e.data; ok = true; if (d.snap) onSnap(d.snap, d.o); else if (d.log != null) onLog(d.log); else if (d.err) { w.terminate(); rej(new Error(d.err)); } else { w.terminate(); res(d.S); } };
      w.onerror = e => { e.preventDefault(); w.terminate(); if (!ok) inPage(); else rej(new Error(e.message || "errore nel calcolo")); };
      w.postMessage({ A, T });
    });
  }
  // avanzamento (ipotesi di peso delle fasi): scarico 0-30%, regole 30-88%, esagoni 88-100%
  const STAGE = [[/Scarico il rilievo \(/, 4], [/rilievo largo/, 18], [/Applico le regole/, 30], [/^ *Acque/, 34], [/^ *Insediamenti/, 44], [/^ *Apertura 1/, 52], [/^ *Strade/, 58], [/^ *Apertura 2/, 66], [/^ *Apertura 3/, 72], [/^ *Apertura 4/, 77], [/^ *Apertura 5/, 80], [/^ *Copertura/, 84], [/Passo agli esagoni/, 88]];
  function setProg(p) { const b = $("go"); b.hidden = false; b.classList.add("running"); b.style.setProperty("--p", p + "%"); b.disabled = false; b.textContent = `Ricostruendo… ${Math.round(p)}%  ·  Annulla`; }
  function endProg() { const b = $("go"); b.classList.remove("running"); setTimeout(selInfo, 0); }
  function cancelGen() { if (demLay) { map.removeLayer(demLay); demLay = null; } st.reveal = null; const t = st.gen; if (!t) return; t.dead = true; if (t.kill) t.kill(); st.gen = null; endProg(); busy(false); log("Ricostruzione annullata."); }
  $("go").onclick = () => { if (!st.gen) { startGen(); return; } cancelGen(); st.sel = null; selInfo(); redraw(); }; // Annulla toglie anche la sagoma della zona
  // QUANTI LIVELLI (v0.21): N livelli in tutto, impostazione di generazione. Si scende sotto la zona fino al livello piu' fine che il rilievo
  // permette (zoom 13: L3, o L4 vicino all'equatore); i livelli che mancano vanno sopra: l'area calcolata e' l'antenato della zona a Lbot + N - 1
  function planZone(sel, N) { const c = H.center(sel.L, sel.q, sel.r), cm13 = 156543.034 * Math.cos(c[0] * Math.PI / 180) / 8192;
    let floor = 1; while (floor < 10 && H.lv(floor).areaM2 / (cm13 * cm13) < 6) floor++;
    const Lbot = Math.min(10, Math.max(floor, sel.L - N + 1)), Ltop = Math.min(10, Math.max(sel.L, Lbot + N - 1)), [q, r] = H.ancestor(sel.L, sel.q, sel.r, Ltop);
    return { N, Lbot: Math.min(Lbot, Ltop), top: { L: Ltop, q, r } }; }
  async function startGen() {
    if (!st.sel || st.gen) return; const tok = st.gen = { dead: false, t0: performance.now() };
    // subito: la camera inquadra l'area che verra' calcolata, e parte l'animazione d'attesa (niente schermo fermo mentre si scarica)
    st.plan = planZone(st.sel, Math.max(1, Math.min(10, +$("nlev").value || 4))); { const t = st.plan.top, c = H.center(t.L, t.q, t.r); fitCell(t.L, c[0], c[1]); } waitAnim(); $("log").textContent = ""; st.route = null; busy(true); setProg(1);
    const chk = () => { if (tok.dead) throw new Error("annullato"); };
    const lg = m => { if (tok.dead) return; log(m); for (const [re, p] of STAGE) if (re.test(m)) { setProg(p); break; } };
    await new Promise(r => setTimeout(r, 20));
    try {
      // il contorno esatto di una casella (unione dei discendenti) sporge fino al 25% oltre l'esagono regolare
      const sel = st.sel, bboxOf = (L, q, r) => { const lats = [], lngs = [], Ld = Math.max(1, L - 2); for (const [a, b] of H.descendants(L, q, r, Ld)) for (const [la, lo] of H.corners(Ld, a, b)) { lats.push(la); lngs.push(lo); } return { S: Math.min(...lats), N: Math.max(...lats), W: Math.min(...lngs), E: Math.max(...lngs) }; };
      const P = st.plan, top = P.top, box = bboxOf(top.L, top.q, top.r), Lwant = P.Lbot, cmWant = Math.sqrt(H.lv(Lwant).areaM2 / 6);
      // pixel che servono per arrivare a Lbot su tutta l'area (6 celle per casella, +25% di cornice); oltre 2.400 per lato il browser non regge
      const need = Math.ceil(Math.sqrt(H.lv(top.L).areaM2 * 1.5) / cmWant), maxPx = Math.max(760, Math.min(2400, need));
      if (need > 2400) lg(`Attenzione: ${P.N} livelli chiederebbero ${need}×${need} celle; limito a 2.400 per lato, i livelli piu' fini si perdono.`);
      // località OSM: servivano solo al genius loci (spento dalla v0.19). Non si chiedono piu' in Base: era il passo che poteva durare un minuto
      const A = await D.loadArea(box, { osm: st.inMode == "adv" && $("osm").checked, maxPx, cmWant }, lg);
      chk(); if (top.L > sel.L) lg(`${P.N} livelli: sotto la zona si arriva a L${P.Lbot}, gli altri vanno sopra (area calcolata: L${top.L}, ${H.lv(top.L).area}).`);
      // parametri secondo il livello di input
      const c = H.center(sel.L, sel.q, sel.r), year = st.inMode == "base" ? 1300 : +$("year").value;
      let arch = st.inMode == "base" ? "auto" : $("arch").value, why = "";
      if (arch == "auto") { [arch, why] = guessArch(A, c[0], c[1]); st.lastArch = arch; lg(`Archetipo dedotto: ${ARCH[arch].n} (${why}).`); }
      let T;
      if (st.inMode == "adv") T = { d: +$("dens").value, u: +$("urb").value, r: $("regime").value, f: $("fase").value, p: +$("prima").value, k: Object.fromEntries(KN.map(([k]) => [k, +$("k_" + k).value])) };
      else { const a = archRow(arch, year); T = { d: a.d, u: a.u, r: a.r, f: a.f, p: a.p }; lg(`Anno ${year}: densità ~${a.d} ab/km², ${a.u}% in città, regime ${a.r}, fase ${a.f}.`); }
      T.lat = c[0]; T.y = year; // per ghiaccio (limite delle nevi) e sabbia
      demPreview(A); lg("Applico le regole…"); await new Promise(r => setTimeout(r, 30)); const t0 = performance.now();
      const S = await runEngine(A, T, s => lg("  " + s), tok, (k, o) => snapStep(k, o, A, tok)); chk();
      lg(`Regole applicate in ${((performance.now() - t0) / 1000).toFixed(1)} s. Passo agli esagoni…`); await new Promise(r => setTimeout(r, 10));
      const t1 = performance.now(); st.res = hexify(S, A, top, T, Lwant); st.res.year = year; st.res.arch = arch; lg(`Esagoni L${st.res.Lmin}-L${sel.L} in ${((performance.now() - t1) / 1000).toFixed(1)} s.`);
      if (st.res.Lmin > Lwant) lg(`Nota: il rilievo scaricato non basta per L${Lwant}; il livello più fine è L${st.res.Lmin}.`);
      st.res.rasters = {}; $("result").hidden = $("resbar").hidden = $("diary").hidden = false; $("regen").classList.remove("dirty"); summary(); if (st.trip.pts.length > 1) trip();
      { const top = st.res.lv[st.res.Lsel].hexes[0], mx = Math.max(...top.cnt) / (top.n || 1); if (mx > 0.95) lg(`Attenzione: risultato quasi uniforme (${fmt(mx * 100)}% di una sola copertura). Controlla anno, densità e che il rilievo sia stato scaricato.`); }
      // la camera inquadra la zona se sullo schermo e' piccola o esce dai bordi (prima restava dov'era: la zona poteva essere un francobollo
      // di 20 px con pochi pallini, e sembrava vuota o rotta). Livello: automatico secondo lo zoom (A), cosi' le caselle si leggono subito
      { const zc = H.center(top.L, top.q, top.r), b = cellBounds(top.L, zc[0], zc[1]), sz = map.getSize(), p1 = map.latLngToContainerPoint(b.getNorthWest()), p2 = map.latLngToContainerPoint(b.getSouthEast());
        const w = Math.abs(p2.x - p1.x), hgt = Math.abs(p2.y - p1.y), inView = map.getBounds().contains(b);
        // v0.20: L passa al livello piu' fine calcolato (zona L9 → si vedono le caselle del livello minimo), la camera inquadra tutta la zona
        st.lockLevel = st.res.Lmin; if (!inView || (w < sz.x * 0.45 && hgt < sz.y * 0.45)) fitCell(top.L, zc[0], zc[1]); else levelChanged(); }
      updTpl(); await playSteps(tok);
      selInfo(); lg(`Fatto. Shift + rotella o la scala a destra cambiano L (caselle e taglia della prossima zona); da L3 in giù il dettaglio fine arriva da solo.`);
      if (sel.L <= 5) setTimeout(() => autoDetail(true, sel), 400); // zona piccola: il dettaglio fine si fa subito su tutta la zona
    } catch (e) { if (demLay) { map.removeLayer(demLay); demLay = null; } if (tok.dead || e.message == "annullato") return; lg("Errore: " + e.message); console.error(e); }
    finally { if (st.gen === tok) { st.gen = null; endProg(); busy(false); } }
  }

  // animazione d'attesa: le caselle dell'area calcolata si accendono a onde finche' non arriva il rilievo
  function waitAnim() { const tick = () => { if (!st.gen || demLay) return; redraw(); requestAnimationFrame(tick); }; requestAnimationFrame(tick); }
  function drawWait(x) { const t = st.plan && st.plan.top; if (!t || !st.gen || demLay) return; const L = Math.max(1, t.L - 1), ph = (performance.now() - st.gen.t0) / 1000;
    for (const [q, r] of H.descendants(t.L, t.q, t.r, L)) { const g = geo(L, q, r), c = H.center(L, q, r), k = Math.sin(ph * 3 - Math.hypot(q, r) * 0.9);
      x.beginPath(); pathHex(x, g); x.fillStyle = `rgba(201,162,39,${(0.10 + 0.22 * Math.max(0, k)).toFixed(3)})`; x.fill(); }
    x.save(); x.setLineDash([8, 6]); x.lineDashOffset = -ph * 30; x.lineWidth = 2; x.strokeStyle = "#c9a227"; x.beginPath(); for (const [a, b] of border(t)) { const pa = P(a), pb = P(b); x.moveTo(pa.x, pa.y); x.lineTo(pb.x, pb.y); } x.stroke(); x.restore(); }
  // passi fotografati dal motore mentre calcola: si disegnano subito, a blocchi, sopra il rilievo
  function snapStep(k, o, A, tok) { if (tok.dead) return; const S = snapStep.S = k == 1 ? { A } : snapStep.S; Object.assign(S, o); if (k == 1) S.A = { dem: o.dem, places: [] };
    const g = A.grid, b = [[D.py2lat(g.py0 + S.H, g.z), D.px2lon(g.px0, g.z)], [D.py2lat(g.py0, g.z), D.px2lon(g.px0 + S.W, g.z)]], old = demLay;
    demLay = revealOverlay(rasterOf(k, S, null), b, S.W, S.H, 500, st.opacity); if (old) setTimeout(() => map.hasLayer(old) && map.removeLayer(old), 520);
    [...$("steps").children].forEach((bt, i) => { bt.classList.toggle("on", i == k); bt.classList.toggle("done", i < k); }); }
  // rilievo in grigi (quota + ombreggiatura), mostrato mentre le regole girano nel worker
  let demLay = null;
  function demPreview(A) { if (demLay) { map.removeLayer(demLay); demLay = null; }
    const W = A.w, Hh = A.h, dem = A.dem, cv = document.createElement("canvas"); cv.width = W; cv.height = Hh; const x = cv.getContext("2d"), im = x.createImageData(W, Hh), d = im.data;
    let lo = 1e9, hi = -1e9; for (let i = 0; i < W * Hh; i += 7) { lo = Math.min(lo, dem[i]); hi = Math.max(hi, dem[i]); }
    for (let r = 0; r < Hh; r++) for (let c = 0; c < W; c++) { const i = r * W + c, e = dem[i], sh = Math.max(-1, Math.min(1, (dem[i] - dem[Math.max(0, r - 1) * W + Math.max(0, c - 1)]) / (A.cm || 30)));
      const v = e <= 0 ? 90 : 70 + 150 * (e - lo) / Math.max(1, hi - lo) + 40 * sh, o = i * 4; d[o] = e <= 0 ? 70 : v; d[o + 1] = e <= 0 ? 105 : v; d[o + 2] = e <= 0 ? 150 : v; d[o + 3] = 255; }
    x.putImageData(im, 0, 0); const g = A.grid, b = [[D.py2lat(g.py0 + Hh, g.z), D.px2lon(g.px0, g.z)], [D.py2lat(g.py0, g.z), D.px2lon(g.px0 + W, g.z)]];
    demLay = revealOverlay(cv.toDataURL(), b, W, Hh, 1500, st.opacity); }
  // a calcolo finito: i passi 1-3 si sono gia' visti mentre il motore calcolava; coperture e strade (4-5) compaiono a blocchi, poi le caselle a gruppi
  async function playSteps(tok) { const wait = ms => new Promise(r => setTimeout(r, ms));
    for (let k = 4; k <= 5; k++) { if (tok.dead) return; setStep(k, 380); if (demLay) { map.removeLayer(demLay); demLay = null; } await wait(450); }
    if (tok.dead) return; st.reveal = { t0: performance.now(), dur: 1000 }; setStep(7); await wait(1050); redraw(); }
  function hexify(S, A, sel, T, Lwant) {
    const { W, H: Hh, cm } = S, N = W * Hh, gz = A.grid.z;
    let Lmin = sel.L - 1; while (Lmin > Math.max(1, Lwant || 1) && H.lv(Lmin - 1).areaM2 / (cm * cm) >= 6) Lmin--;
    if (H.lv(Lmin).areaM2 / (cm * cm) < 4) Lmin = sel.L; // area troppo grossolana anche per i figli
    const lats = new Float64Array(Hh), lngs = new Float64Array(W);
    for (let r = 0; r < Hh; r++) lats[r] = D.py2lat(A.grid.py0 + r + 0.5, gz);
    for (let c = 0; c < W; c++) lngs[c] = D.px2lon(A.grid.px0 + c + 0.5, gz);
    // pixel -> casella del livello minimo, tenendo solo i discendenti della zona scelta
    const lv = {}; const idx0 = new Map(), hex0 = [], pix = new Int32Array(N).fill(-1);
    for (let r = 0; r < Hh; r++) for (let c = 0; c < W; c++) {
      const [q, rr] = H.fromLatLng(Lmin, lats[r], lngs[c]), k = H.key(q, rr); let i = idx0.get(k);
      if (i === undefined) { const [qa, ra] = H.ancestor(Lmin, q, rr, sel.L); i = (qa == sel.q && ra == sel.r) ? hex0.length : -1; if (i >= 0) hex0.push({ q, r: rr }); idx0.set(k, i); }
      pix[r * W + c] = i;
    }
    lv[Lmin] = { hexes: hex0, idx: new Map([...idx0].filter(([, v]) => v >= 0)), pix };
    for (let L = Lmin + 1; L <= sel.L; L++) {
      const prev = lv[L - 1], idx = new Map(), hexes = [], up = new Int32Array(prev.hexes.length);
      prev.hexes.forEach((h, j) => { const [q, r] = H.parent(h.q, h.r), k = H.key(q, r); let i = idx.get(k); if (i === undefined) { i = hexes.length; hexes.push({ q, r }); idx.set(k, i); } up[j] = i; });
      const p2 = new Int32Array(N); for (let i = 0; i < N; i++) p2[i] = prev.pix[i] < 0 ? -1 : up[prev.pix[i]];
      lv[L] = { hexes, idx, pix: p2 };
    }
    // statistiche per casella e livello
    let eMin = 1e9, eMax = -1e9;
    for (let L = Lmin; L <= sel.L; L++) {
      const { hexes, pix } = lv[L], n = hexes.length, cnt = new Float32Array(n * NC), brg = new Uint8Array(n), tot = new Float32Array(n), el = new Float64Array(n), sl = new Float64Array(n), road = new Uint8Array(n), riv = new Float32Array(n), rivPix = new Int32Array(n).fill(-1), nav = new Uint8Array(n);
      for (let i = 0; i < N; i++) { const h = pix[i]; if (h < 0) continue; cnt[h * NC + covOf(S, i)]++; if (S.bridge[i]) brg[h] = 1; tot[h]++; el[h] += S.A.dem[i]; sl[h] += Math.tan(S.slope[i] * Math.PI / 180) * 100;
        if (S.road[i] > road[h]) road[h] = S.road[i]; if (S.stream[i] && !S.sea[i]) { const a = S.acc[i] * S.ckm; if (a > riv[h]) { riv[h] = a; rivPix[h] = i; } } if (S.nav[i] && S.stream[i]) nav[h] = 1; }
      hexes.forEach((h, j) => {
        const t = tot[j] || 1; h.n = tot[j]; h.cnt = cnt.slice(j * NC, j * NC + NC); h.bridge = brg[j]; h.elev = el[j] / t; h.slope = sl[j] / t; h.road = road[j]; h.riv = riv[j]; h.nav = nav[j];
        eMin = Math.min(eMin, h.elev); eMax = Math.max(eMax, h.elev);
        // classe: la piu' presente; l'abitato riempie la casella solo se ne copre almeno il 40% (sotto e' un simbolo)
        let best = 1, bv = -1; for (let k = 1; k < NC; k++) if (h.cnt[k] > bv) { bv = h.cnt[k]; best = k; }
        h.cov = best; h.ter = terOf(h.slope);
        // marcia (ipotesi): strada = Normale; acqua o roccia = Ostacolo; bosco, palude o pendenza oltre il 20% (Tobler: ~2,5 km/h in salita) = Lenta
        const f = k => h.cnt[k] / t, closed = f(5) + f(6);
        h.pace = f(7) + f(9) >= 0.5 || f(10) >= 0.5 ? "ostacolo" : h.road >= 2 ? "normale" : (h.slope >= 45 || f(8) >= 0.5) ? "ostacolo" : (h.slope >= 20 || closed >= 0.5) ? "lenta" : "normale";
        // fiume: si segue l'acqua dal punto di bacino massimo fino a uscire dalla casella
        h.down = null; const m = rivPix[j];
        if (m >= 0) { let i = m, steps = 0; while (S.recv[i] >= 0 && pix[i] == j && steps < 20000) { i = S.recv[i]; steps++; }
          if (pix[i] >= 0 && pix[i] != j) h.down = { i: pix[i] };
          else if (pix[i] != j) h.down = { ll: [lats[(i / W) | 0], lngs[i % W]] }; }
      });
      // uscite dei fiumi per lato (per le frecce della corrente)
      { const thr = 25 * Math.pow(6, L - 5) * 0.5, ex = new Map();
        for (let i = 0; i < N; i++) { const h = pix[i]; if (h < 0 || !S.stream[i] || S.sea[i]) continue; const j = S.recv[i]; if (j < 0 || pix[j] == h || S.sea[j]) continue; const a = S.acc[i] * S.ckm; if (a < thr) continue;
          const [cx, cy] = H.toXY(L, hexes[h].q, hexes[h].r), [px_, py_] = H.fwd(lats[(j / W) | 0], lngs[j % W]);
          const k = ((Math.round((Math.atan2(py_ - cy, px_ - cx) * 180 / Math.PI - 60) / 60) % 6) + 6) % 6, kk = h * 6 + k, o = ex.get(kk);
          if (!o || a > o.a) ex.set(kk, { a, nav: S.nav[i] }); }
        for (const [kk, o] of ex) { const h = hexes[Math.floor(kk / 6)]; (h.exits || (h.exits = [])).push({ k: kk % 6, a: o.a, nav: o.nav }); } }
      // abitati
      for (const nd of S.nodes) { const h = pix[nd.r * W + nd.c]; if (h < 0) continue; const x = hexes[h]; x.pop = (x.pop || 0) + nd.pop;
        if (nd.cls == "town") { x.town = true; if (!x.townPop || nd.pop > x.townPop) { x.townPop = nd.pop; x.name = nd.name || x.name || ""; } } else if (!x.town && nd.name && (!x.name || nd.pop > (x.namePop || 0))) { x.name = nd.name; x.namePop = nd.pop; } }
      // strade: sequenze di caselle lungo i percorsi del motore, centro-centro
      const seg = new Map();
      for (const p of (S.paths || [])) { let last = -1;
        for (let k = 0; k < p.p.length; k += 2) { const ii = p.p[k] * W + p.p[k + 1], h = pix[ii]; if (h < 0 || !S.land[ii]) { last = -1; continue; } if (last >= 0 && h != last) { const a = Math.min(h, last), b = Math.max(h, last), kk = a * 1e7 + b; seg.set(kk, Math.max(seg.get(kk) || 0, p.cl || 1)); } last = h; } }
      lv[L].roads = [...seg].map(([kk, c]) => [Math.floor(kk / 1e7), kk % 1e7, c]);
      // una strada sulla casella anche se il percorso la attraversa solo in parte
      for (const [a, b, c] of lv[L].roads) { if (c > hexes[a].road) hexes[a].road = c; if (c > hexes[b].road) hexes[b].road = c; }
      hexes.forEach(h => { if (h.road >= 2 && h.pace == "lenta") h.pace = "normale"; });
    }
    return { S, A, T, sel, Lmin, Lsel: sel.L, lv, eMin, eMax };
  }

  // ---------------------------------------------------------------- passaggi (immagini sul posto) e mappa a esagoni
  const STEPS = [
    ["1 Partenza", "Rilievo di oggi e, se attive, località OSM (punti neri)."],
    ["2 Acque", "Fiumi solo dall'altimetria. Blu scuro navigabile, verde acqua umido, verde scuro palude."],
    ["3 Insediamenti", "Punteggio di sito (chiaro = migliore). Città in rosso, villaggi in bruno."],
    ["4 Dove si apre", "Ordine in cui si apre la terra: giallo per primo, viola resta bosco."],
    ["5 Copertura", "Campi, colture, prati, landa, bosco, palude."],
    ["6 Strade", "Strade tra città, strade e ponti (rosso). Sulla mappa finale diventano tutte «strada»."],
    ["7 Mappa", "La mappa storica disegnata come una carta."],
    ["8 Esagoni", "La mappa storica a esagoni. Clic su una casella per i dettagli."]];
  $("steps").innerHTML = STEPS.map((s, i) => `<button data-i="${i}" title="${s[0].slice(2)}" aria-label="Passo ${s[0]}"><span>${i + 1}</span></button>`).join("");
  [...$("steps").children].forEach(b => b.onclick = () => setStep(+b.dataset.i));
  let overlay = null;
  // ---- disegno progressivo (v0.20): durante il calcolo si vede il rilievo, a calcolo finito i passi scorrono uno dopo l'altro,
  // ognuno che compare a blocchi di pixel in ordine sparso, poi le caselle a gruppi. Costa poco: un'immagine per passo e una maschera di rettangoli
  function revealOverlay(url, b, W, Hh, dur, opacity) {
    const NS = "http://www.w3.org/2000/svg", sv = document.createElementNS(NS, "svg"), id = "rv" + Math.random().toString(36).slice(2, 8);
    sv.setAttribute("viewBox", `0 0 ${W} ${Hh}`); sv.setAttribute("preserveAspectRatio", "none");
    sv.innerHTML = `<defs><mask id="${id}" maskUnits="userSpaceOnUse" x="0" y="0" width="${W}" height="${Hh}"><g></g></mask></defs><image href="${url}" width="${W}" height="${Hh}" preserveAspectRatio="none" style="image-rendering:pixelated" mask="url(#${id})"/>`;
    const g = sv.querySelector("mask g"), B = Math.max(2, Math.ceil(Math.max(W, Hh) / 28)), cells = [];
    for (let y = 0; y < Hh; y += B) for (let x = 0; x < W; x += B) cells.push([x, y]);
    for (let i = cells.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [cells[i], cells[j]] = [cells[j], cells[i]]; }
    const lay = L.svgOverlay(sv, b, { pane: "raster", opacity, interactive: false }).addTo(map); let done = 0; const t0 = performance.now();
    const tick = () => { if (!lay._map) return; const n = Math.min(cells.length, Math.ceil(cells.length * (performance.now() - t0) / dur)); let html = "";
      for (; done < n; done++) html += `<rect x="${cells[done][0]}" y="${cells[done][1]}" width="${B}" height="${B}" fill="#fff"/>`; if (html) g.insertAdjacentHTML("beforeend", html);
      if (done < cells.length) requestAnimationFrame(tick); };
    requestAnimationFrame(tick); return lay; }
  function setStep(k, dur) {
    st.step = k; [...$("steps").children].forEach((b, i) => { b.classList.toggle("on", i == k); b.classList.toggle("done", i < k); }); $("steps").style.setProperty("--k", k / (STEPS.length - 1));
    $("cap").innerHTML = `<b>${STEPS[k][0].slice(2)}</b>. ${STEPS[k][1]}`;
    if (overlay) { map.removeLayer(overlay); overlay = null; }
    if (st.res && k < 7) { const R = st.res, g = R.A.grid;
      if (!R.rasters[k]) R.rasters[k] = k == 6 ? mapRender() : rasterStep(k);
      const b = [[D.py2lat(g.py0 + R.S.H, g.z), D.px2lon(g.px0, g.z)], [D.py2lat(g.py0, g.z), D.px2lon(g.px0 + R.S.W, g.z)]];
      overlay = dur ? revealOverlay(R.rasters[k], b, R.S.W, R.S.H, dur, st.opacity) : L.imageOverlay(R.rasters[k], b, { pane: "raster", opacity: k == 6 ? 1 : st.opacity, className: k == 6 ? "" : "pixelated" }).addTo(map); }
    $("viewopts").hidden = k != 7; legend(); redraw();
  }
  function shade(S) {
    if (S.sh) return S.sh; const { W, H: Hh, cm } = S, d = S.A.dem, sh = new Float32Array(W * Hh), az = 315 * Math.PI / 180, al = 40 * Math.PI / 180;
    for (let r = 0; r < Hh; r++) for (let c = 0; c < W; c++) { const i = r * W + c, dzdx = (d[r * W + Math.min(W - 1, c + 1)] - d[r * W + Math.max(0, c - 1)]) / (2 * cm) * 6, dzdy = (d[Math.min(Hh - 1, r + 1) * W + c] - d[Math.max(0, r - 1) * W + c]) / (2 * cm) * 6;
      const s = Math.atan(Math.hypot(dzdx, dzdy)), a = Math.atan2(dzdy, -dzdx); sh[i] = Math.max(0, Math.cos(Math.PI / 2 - al) * Math.cos(s) + Math.sin(Math.PI / 2 - al) * Math.sin(s) * Math.cos(az - Math.PI / 2 - a)); }
    return S.sh = sh;
  }
  const hx = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)), P9 = COV.map(c => hx(c[1]));
  const rasterStep = step => rasterOf(step, st.res.S, st.res.lv[st.res.Lmin].pix);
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
    return cv.toDataURL("image/png");
  }
  function arrows(S, x, sc) {
    const { W, H: Hh, acc, recv, stream, ckm } = S, B = Math.max(24, Math.round(9000 / S.cm)), best = new Map();
    for (let r = 0; r < Hh; r++) for (let c = 0; c < W; c++) { const i = r * W + c; if (!stream[i] || acc[i] * ckm < 800) continue; const k = ((r / B) | 0) * 1000 + ((c / B) | 0); if (!best.has(k) || acc[i] > acc[best.get(k)]) best.set(k, i); }
    x.fillStyle = "#fff"; x.strokeStyle = "#0b2550"; x.lineWidth = 1.5;
    for (const i of best.values()) { let j = i, n = 0; while (n < 4 && recv[j] >= 0) { j = recv[j]; n++; } if (j == i) continue;
      const y0 = ((i / W) | 0) + .5, x0 = i % W + .5, y1 = ((j / W) | 0) + .5, x1 = j % W + .5, a = Math.atan2(y1 - y0, x1 - x0), Lr = Math.max(8, sc * 4), px = x0 * sc, py = y0 * sc;
      x.beginPath(); x.moveTo(px + Math.cos(a) * Lr, py + Math.sin(a) * Lr); x.lineTo(px + Math.cos(a + 2.5) * Lr * .8, py + Math.sin(a + 2.5) * Lr * .8); x.lineTo(px + Math.cos(a - 2.5) * Lr * .8, py + Math.sin(a - 2.5) * Lr * .8); x.closePath(); x.fill(); x.stroke(); }
  }
  // legenda a strati: sfondo delle caselle (copertura, terreno, marcia o quota) + elementi disegnati sopra
  const ICON = {
    river: '<svg width="22" height="10"><line x1="1" y1="5" x2="21" y2="5" stroke="#3d8fd6" stroke-width="2.2" stroke-dasharray="5 3"/></svg>',
    nav: '<svg width="22" height="10"><line x1="1" y1="5" x2="21" y2="5" stroke="#3d8fd6" stroke-width="2.2"/></svg>',
    cur: '<svg width="14" height="12"><polyline points="4,2 10,6 4,10" fill="none" stroke="#1f5fae" stroke-width="1.6"/></svg>',
    acc: '<svg width="22" height="12"><line x1="1" y1="4" x2="21" y2="4" stroke="#9b2d1f" stroke-width="1.4" stroke-dasharray="3 3"/><line x1="6" y1="8.5" x2="16" y2="8.5" stroke="#9b2d1f" stroke-width="1.1" stroke-dasharray="3 3"/></svg>',
    cliff: '<svg width="22" height="12"><line x1="1" y1="4" x2="21" y2="4" stroke="#9b2d1f" stroke-width="2.2"/><path d="M2 4h5l-2.5 5zM9 4h5l-2.5 5zM16 4h5l-2.5 5z" fill="#9b2d1f"/></svg>',
    main: '<svg width="22" height="10"><line x1="1" y1="5" x2="21" y2="5" stroke="#8a8a8a" stroke-width="3.4"/><line x1="1" y1="5" x2="21" y2="5" stroke="#fff" stroke-width="2.2"/></svg>',
    road: '<svg width="22" height="10"><line x1="1" y1="5" x2="21" y2="5" stroke="#d9c39a" stroke-width="2.2"/></svg>',
    path: '<svg width="22" height="10"><line x1="1" y1="5" x2="21" y2="5" stroke="#8a8a8a" stroke-width="3" stroke-dasharray="4 4"/><line x1="1" y1="5" x2="21" y2="5" stroke="#fff" stroke-width="1.8" stroke-dasharray="4 4"/></svg>',
    bridge: '<svg width="16" height="10"><rect x="2" y="3" width="12" height="4.5" fill="#1c1c1c" stroke="#fff"/></svg>',
    town: '<svg width="16" height="16"><path d="M2 14V7.4L8 2l6 5.4V14z" fill="#8e1f17" stroke="#fff" stroke-width="1.4"/></svg>',
    vil: '<svg width="12" height="12"><path d="M2.5 10.5V6L6 3l3.5 3v4.5z" fill="#6e2a2a" stroke="#fff"/></svg>'
  };
  function legend() {
    if (!st.res) { $("legend").hidden = true; return; }
    const k = st.step, sw = (c, n) => `<span><i style="background:${c}"></i>${n}</span>`, ic = (i, n) => `<span>${ICON[i]} ${n}</span>`;
    let html = "";
    if (k == 0) html = sw("#000", "Località OSM di oggi");
    else if (k == 1) html = [sw("#3b6fb5", "Fiumi e laghi"), sw("#14377a", "Navigabile"), sw("#ffffff", "Verso della corrente"), sw("#5fa89c", "Umido (falda vicina)"), sw("#286e5a", "Allagato, diventa acqua")].join("");
    else if (k == 2) html = [sw("#fae6b4", "Sito migliore"), sw("#3c3c46", "Sito peggiore"), sw("#be1e1e", "Città"), sw("#7a2e2e", "Villaggio")].join("");
    else if (k == 3) html = [sw("#fde725", "Aperto per primo"), sw("#440154", "Ultimo, resta bosco"), sw("#ffffff", "Limite raggiunto")].join("");
    else if (k == 6) html = COV.map((c, i) => sw(rgb(MPAL[i]), c[0])).join("") + [sw("#7fb4d6", "Fiume"), sw("#f6d7a7", "Strada tra città"), sw("#fff6e0", "Strada"), sw("#222", "Città, villaggio")].join("");
    else if (k < 6) html = COV.map((c, i) => i ? sw(c[1], c[0]) : "").join("") + (k == 5 ? [sw("#4d1a08", "Strada tra città"), sw("#8c5933", "Strada"), sw("#ff3333", "Ponte")].join("") : "");
    else {
      let base, title;
      if (st.view == "pace") { title = "Il colore dice la marcia"; base = Object.values(PACE).map(p => sw(p[2], `${p[0]}${p[1] ? " " + fmt(p[1], 1) + " km/h" : ""}`)); }
      else if (st.view == "elev") { title = "Quota media"; base = [sw("#2e6e50", `${fmt(st.res.eMin)} m`), sw("#c8c88c", "media"), sw("#f5f5f5", `${fmt(st.res.eMax)} m`)]; }
      else if (st.view == "ter") { title = "Il colore dice la pendenza media"; base = TER.map((t, i) => sw(t[1], `${t[0]}${i < 3 ? " &lt; " + t[2] + "%" : ""}`)); }
      else if (st.style == "B") { title = "Il colore dice la quota, pallino o icona la copertura"; base = [0, 250, 500, 800, 1200, 1800].map(e => sw(rgb(hypso(e)), e ? fmt(e) + " m" : "0 m")).concat([sw(HATCH_CSS + "," + rgb(hypso(100)), "Acqua")]).concat([1, 2, 3, 4, 5, 8].map(k => `<span>${st.iconMode == "dot" ? `<i style="background:${COV[k][1]};border-radius:50%" title="pallino quando le caselle sono piccole"></i>` : ""}<img src="${glyphURL(k)}" width="14" height="14" alt=""> ${COV[k][0]}</span>`)); }
      else { title = "Il colore dice la copertura"; const present = new Set(); for (const h of st.res.lv[resLevel()].hexes) present.add(h.cov); if (present.has(9)) present.add(7); present.delete(9); present.delete(0); base = COV.map((c, i) => present.has(i) ? sw(c[1], c[0]) : "").filter(Boolean); }
      // elementi per categoria, con un titoletto: Acque, Vie, Pendenza, Insediamenti (nessun nome ripetuto tra titolo e voce)
      const grp = (t, items) => items.length ? `<span class="lgc"><em>${t}</em>${items.join("")}</span>` : "";
      const el = [st.show.rivers ? grp("Acque", [ic("nav", "Fiume"), ic("river", "Fiumiciattolo"), ic("cur", "Corrente")]) : "",
        st.show.roads ? grp("Vie", [ic("main", "Strada")].concat(st.show.paths ? [ic("path", "Sentiero")] : [])) : "",
        st.show.slope && st.view == "cov" ? grp("Pendenza", [ic("cliff", "Ostacolo"), ic("acc", "Intralcio")]) : "",
        st.show.towns ? grp("Insediamenti", [ic("town", "Città"), ic("vil", "Villaggio")]) : ""].filter(Boolean);
      html = `<div class="lg"><b>${title}</b>${base.join("")}</div>${el.length ? `<div class="lg"><b>Elementi</b>${el.join("")}</div>` : ""}`;
    }
    $("legend").hidden = false; if ($("legend").dataset.h !== html) { $("legend").innerHTML = html; $("legend").dataset.h = html; }
  }
  function summary() {
    const R = st.res, top = R.lv[R.Lsel].hexes[0], S = R.S, km2 = top.n * S.ckm, tot = top.n || 1;
    $("bars").innerHTML = [...top.cnt].map((v, i) => [v, i]).filter(e => e[0] > 0).map(([v, i]) => `<div class="bar"><span>${COV[i][0]}</span><span style="width:${Math.max(0.5, v / tot * 100)}%;background:${COV[i][1]}"></span><span>${fmt(v / tot * 100, 1)}%</span></div>`).join("");
    const pix = R.lv[R.Lmin].pix, inside = n => pix[n.r * S.W + n.c] >= 0, nodes = S.nodes.filter(inside), t = nodes.filter(n => n.cls == "town"), des = S.deserted.filter(inside);
    $("info").textContent = `${H.lv(R.Lsel).area}, circa ${R.T.d * km2 >= 1 ? fmt(R.T.d * km2) : "meno di 1"} abitanti, terra aperta obiettivo ${fmt(S.qa * 100)}%. Nella zona: ${t.length} città${t.some(n => n.name) ? " (" + t.filter(n => n.name).slice(0, 8).map(n => n.name).join(", ") + (t.filter(n => n.name).length > 8 ? "…" : "") + ")" : ""}, ${nodes.length - t.length} villaggi e frazioni${des.length ? `, ${des.length} abbandonati` : ""}. Strade: ${S.roadStats.roads} collegamenti su ${S.roadStats.edges}, ${S.roadStats.giri} giri del ciclo. Esagoni da L${R.Lmin} a L${R.Lsel}.`;
  }
  // tavolozza: Naturale, Classica, Seppia. La seppia vale per tutta la carta (sfondo, caselle, linee): stile di stampa
  $("pal").onchange = applyPal;
  // bracci della Y: tolti dal pannello (v0.21), andranno nella finestra di debug; intanto da console: __hexmaps.st.yArm = 0.3
  $("legend").onclick = () => $("legend").classList.toggle("open"); // sul telefono la legenda si apre e si chiude
  $("opacity").oninput = e => { st.opacity = +e.target.value; if (overlay) overlay.setOpacity(st.opacity); redraw(); };
  // una domanda sola: cosa dice il colore. Quota (colore = quota, pallino o icona = copertura), Coperture (colore = copertura, niente icone),
  // viste tecniche Pendenza e Marcia. Internamente: style A/B e view restano quelli del disegno
  const COLORS = { elev: ["B", "cov"], cov: ["A", "cov"], slope: ["A", "ter"], pace: ["A", "pace"] };
  function setColor(k) { st.color = k; [st.style, st.view] = COLORS[k];
    document.querySelectorAll("[data-c]").forEach(b => b.classList.toggle("on", b.dataset.c == k)); $("legend").dataset.h = ""; legend(); redraw(); }
  document.querySelectorAll("[data-c]").forEach(b => b.onclick = () => setColor(b.dataset.c));
  // linee e segni: chip accesi o spenti
  [...$("lines").children].forEach(b => { b.classList.toggle("on", !!st.show[b.dataset.k]); b.onclick = () => { const k = b.dataset.k; st.show[k] = !st.show[k]; b.classList.toggle("on", st.show[k]);
    if (st.res) { delete st.res.rasters[6]; if (k == "paths") delete st.res.rasters[5]; if (st.step == 5 || st.step == 6) setStep(st.step); } $("legend").dataset.h = ""; redraw(); }; });


  // ---------------------------------------------------------------- passaggio "Mappa": resa cartografica (stile carta, non pixel)
  const MPAL = ["#e2cfc8", "#f4efd3", "#e3d6ea", "#d6ebb5", "#e8dcbd", "#b3d19c", "#c3dfd5", "#aad3df", "#e9e4dc", "#aad3df", "#f3f8fa", "#f1e6c2"].map(hx);
  const rgb = c => `rgb(${c.join(",")})`;
  function mapRender() {
    const R = st.res, S = R.S, { W, H: Hh } = S, N = W * Hh, pix = R.lv[R.Lmin].pix, sh = shade(S), sc = Math.max(2, Math.min(5, Math.round(2600 / Math.max(W, Hh))));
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

  // ---------------------------------------------------------------- dettaglio fine L1-L3 su una casella L4, da forme OSM filtrate
  // classi: 0-11 come COV (10 ghiaccio, 11 sabbia); 30 abitato solo vicino al nucleo storico del motore; 31 casa rurale (solo su terra aperta); 20+k aperto, solo se il motore non dice bosco o palude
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
  function computeDetail(q4, r4, els) {
    const R = st.res, S = R.S, id = H.id(4, q4, r4); R.detail = R.detail || {};
    const d2 = H.descendants(4, q4, r4, 2), xs = [], ys = [];
    for (const [q, r] of d2) for (const [a, b] of H.cornersXY(2, q, r)) { xs.push(a); ys.push(b); }
    const x0 = Math.min(...xs) - 5, x1 = Math.max(...xs) + 5, y0 = Math.min(...ys) - 5, y1 = Math.max(...ys) + 5;
    const ll = [[x0, y0], [x1, y0], [x0, y1], [x1, y1]].map(([a, b]) => H.inv(a, b)), bb = { S: Math.min(...ll.map(p => p[0])), N: Math.max(...ll.map(p => p[0])), W: Math.min(...ll.map(p => p[1])), E: Math.max(...ll.map(p => p[1])) };
    els = (els || []).filter(e => !e.bounds || (e.bounds.maxlat >= bb.S && e.bounds.minlat <= bb.N && e.bounds.maxlon >= bb.W && e.bounds.minlon <= bb.E));
    // tela in coordinate di griglia, mezzo metro per pixel; colore = codice, con controllo per scartare i bordi sfumati
    const res = 0.75, cw = Math.ceil((x1 - x0) / res), ch = Math.ceil((y1 - y0) / res), cv = document.createElement("canvas"); cv.width = cw; cv.height = ch;
    const x = cv.getContext("2d"), toC = (lat, lng) => { const [a, b] = H.fwd(lat, lng); return [(a - x0) / res, (y1 - b) / res]; }, lines = [];
    const shapes = [];
    for (const e of els) { const t = e.tags || {};
      const rings = e.type == "way" ? (e.geometry ? [e.geometry] : []) : (e.members || []).filter(m => m.geometry && m.role != "inner").map(m => m.geometry);
      for (const g of rings) { const closed = g.length > 3 && g[0].lat == g[g.length - 1].lat && g[0].lon == g[g.length - 1].lon, isLine = !closed || (e.type == "way" && (t.waterway && !t.water && t.waterway != "riverbank" || t.barrier || t.natural == "tree_row"));
        const c = osmCode(t, isLine); if (!c) continue;
        if (isLine && typeof c[0] == "string") { lines.push({ id: e.type + e.id, k: c[0], ll: g.map(p => [p.lat, p.lon]) }); continue; }
        shapes.push({ code: c[0], w: c[1], line: isLine, pts: g.map(p => toC(p.lat, p.lon)) }); } }
    shapes.sort((a, b) => PRIO(a.code) - PRIO(b.code));
    for (const sh of shapes) { const col = `rgb(${sh.code},${255 - sh.code},77)`; x.beginPath(); sh.pts.forEach(([a, b], j) => j ? x.lineTo(a, b) : x.moveTo(a, b));
      if (sh.line) { x.lineCap = x.lineJoin = "round"; x.lineWidth = sh.w / res; x.strokeStyle = col; x.stroke(); } else { x.fillStyle = col; x.fill(); } }
    const img = x.getImageData(0, 0, cw, ch).data;
    const codeAt = (cx, cy) => { for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [2, 2], [-2, -2]]) { const px = Math.round(cx + dx), py = Math.round(cy + dy); if (px < 0 || py < 0 || px >= cw || py >= ch) continue;
      const o = (py * cw + px) * 4; if (img[o + 3] < 250) return -1; if (img[o + 2] == 77 && img[o] + img[o + 1] == 255) return img[o]; } return -1; };
    // base dal motore, e vicinanza al nucleo abitato del motore (200 m)
    const g = R.A.grid, near = Math.ceil(200 / S.cm), epix = (lat, lng) => { const c = Math.floor(D.lon2px(lng, g.z) - g.px0), r = Math.floor(D.lat2py(lat, g.z) - g.py0); return c >= 0 && r >= 0 && c < S.W && r < S.H ? r * S.W + c : -1; };
    // base: la classe del motore interpolata tra le 4 celle vicine (bordi morbidi invece di quadrati da 15-60 m)
    const wsum = new Float32Array(NC), baseAt = (lat, lng) => { const fx = D.lon2px(lng, g.z) - g.px0 - 0.5, fy = D.lat2py(lat, g.z) - g.py0 - 0.5, c0 = Math.floor(fx), r0 = Math.floor(fy), tx = fx - c0, ty = fy - r0; wsum.fill(0);
      for (const [dr, dc, w] of [[0, 0, (1 - tx) * (1 - ty)], [0, 1, tx * (1 - ty)], [1, 0, (1 - tx) * ty], [1, 1, tx * ty]]) { const r = Math.min(S.H - 1, Math.max(0, r0 + dr)), c = Math.min(S.W - 1, Math.max(0, c0 + dc)); wsum[covOf(S, r * S.W + c)] += w; }
      let b = 1; for (let k = 0; k < NC; k++) if (wsum[k] > wsum[b]) b = k; return b; };
    const coreCache = new Map(), nearCore = i => { if (coreCache.has(i)) return coreCache.get(i); const r0 = (i / S.W) | 0, c0 = i % S.W; let ok = false;
      for (let r = Math.max(0, r0 - near); r <= Math.min(S.H - 1, r0 + near) && !ok; r++) for (let c = Math.max(0, c0 - near); c <= Math.min(S.W - 1, c0 + near); c++) if (S.built[r * S.W + c]) { ok = true; break; }
      coreCache.set(i, ok); return ok; };
    const lv = {}, d1 = H.descendants(4, q4, r4, 1), hex1 = [], idx1 = new Map(); let osmHit = 0;
    for (const [q, r] of d1) { const [cx, cy] = H.toXY(1, q, r), [lat, lng] = H.inv(cx, cy), i = epix(lat, lng), base = i >= 0 ? baseAt(lat, lng) : 1, code = codeAt((cx - x0) / res, (y1 - cy) / res);
      let cl = base; if (code >= 0) { osmHit++;
        if (code < 20) cl = code; else if (code == 30) cl = i >= 0 && nearCore(i) ? 0 : base; else if (code == 31) cl = base >= 1 && base <= 4 ? 0 : base; else if (code >= 20) cl = base == 5 || base == 6 ? base : code - 20; }
      const cnt = new Float32Array(NC); cnt[cl] = 1; idx1.set(H.key(q, r), hex1.length); hex1.push({ q, r, cov: cl, cnt, n: 1 }); }
    lv[1] = { hexes: hex1, idx: idx1 };
    for (let L = 2; L <= 4; L++) { const prev = lv[L - 1], hexes = [], idx = new Map();
      for (const h of prev.hexes) { const [q, r] = H.parent(h.q, h.r), k = H.key(q, r); let j = idx.get(k); if (j === undefined) { j = hexes.length; idx.set(k, j); hexes.push({ q, r, cnt: new Float32Array(NC), n: 0 }); } const p = hexes[j]; for (let c = 0; c < NC; c++) p.cnt[c] += h.cnt[c]; p.n += h.n; }
      for (const h of hexes) { let b = 1; for (let c = 1; c < NC; c++) if (h.cnt[c] > h.cnt[b]) b = c; if (h.cnt[0] >= 0.4 * h.n) b = 0; h.cov = b; }
      lv[L] = { hexes, idx }; }
    R.detail[id] = { q: q4, r: r4, lv, lines, osm: els.length, hit: osmHit / d1.length };
    return R.detail[id];
  }
  // dettaglio fine automatico: quando lo zoom arriva a L3 o sotto, scarica le forme OSM della vista e ridisegna le caselle L4 visibili
  let fineBusy = false, fineTimer = null;
  const needDetail = () => st.res && st.step == 7 && (curLevel() <= 3 || curLevel() < st.res.Lmin);
  async function autoDetail(all, zone) { // zone: la zona scelta dall'utente (puo' essere piu' piccola dell'area calcolata)
    const R = st.res; if (!R || fineBusy || (!all && !needDetail())) return; R.detail = R.detail || {};
    let cand;
    if (zone) cand = zone.L <= 4 ? [H.ancestor(zone.L, zone.q, zone.r, 4)] : H.descendants(zone.L, zone.q, zone.r, 4);
    else if (R.Lsel <= 4) cand = [H.ancestor(R.Lsel, R.sel.q, R.sel.r, 4)];
    else if (all) cand = H.descendants(R.Lsel, R.sel.q, R.sel.r, 4);
    else { cand = visible(4, 400); if (!cand) return; cand = cand.filter(([q, r]) => { const [qa, ra] = H.ancestor(4, q, r, R.Lsel); return qa == R.sel.q && ra == R.sel.r; });
      // troppe caselle L4 in vista (camera lontana con livello fine bloccato): niente download enorme, si chiede di avvicinarsi
      if (cand.filter(([q, r]) => !R.detail[H.id(4, q, r)]).length > 36) { $("lvinfo").textContent = "Dettaglio fine: avvicinati per scaricarlo (troppa area in vista)."; return; } }
    const need = cand.filter(([q, r]) => !R.detail[H.id(4, q, r)]);
    if (!need.length) return;
    fineBusy = true; busy(true); const b = map.getBounds().pad(0.15), b4 = all || R.Lsel <= 4 ? null : viewPad(4); let els = null;
    if (!R.fineFail || Date.now() - R.fineFail > 60000) { $("lvinfo").textContent = "Dettaglio fine: scarico le forme di OpenStreetMap…";
      // riquadro: l'unione delle caselle L4 da calcolare (cosi' una casella non resta mai a meta')
      const todo = need.filter(([q, r]) => !b4 || b4.contains(H.center(4, q, r))), la = [], lo = []; for (const [q, r] of todo) for (const [p1, p2] of H.corners(4, q, r)) { la.push(p1); lo.push(p2); }
      const m = 0.0015; try { els = await D.fine(Math.min(...la) - m, Math.min(...lo) - m, Math.max(...la) + m, Math.max(...lo) + m); R.fineFail = 0; } catch (e) { R.fineFail = Date.now(); log("Dettaglio fine: OpenStreetMap non risponde, uso solo il motore (riprovo tra un minuto)."); } }
    // calcolo a pezzi: una casella L4 per volta, la pagina resta viva e si vede l'avanzamento
    const t0 = performance.now(); let n = 0; const todo2 = need.filter(([q, r]) => !b4 || b4.contains(H.center(4, q, r)));
    try { for (const [q, r] of todo2) { if (st.res !== R) break; computeDetail(q, r, els); n++; $("lvinfo").textContent = `Dettaglio fine: ${n} di ${todo2.length} caselle L4…`; if (n % 2 == 0) { redraw(); await new Promise(r => setTimeout(r, 0)); } } }
    finally { fineBusy = false; busy(false); } if (n) log(`Dettaglio fine: ${n} caselle L4 ${els ? `con ${fmt(els.length)} forme OSM` : "solo dal motore"} in ${((performance.now() - t0) / 1000).toFixed(1)} s.`);
    redraw(); if (n && !all) setTimeout(autoDetail, 50);
  }
  map.on("moveend zoomend", () => { clearTimeout(fineTimer); if (needDetail()) fineTimer = setTimeout(autoDetail, 600); if (st.tpl) { updTpl(); reqRedraw(); } });
  function levelChanged() { updTpl(); redraw(); clearTimeout(fineTimer); if (st.res && needDetail()) fineTimer = setTimeout(autoDetail, 600); }
  function drawDetail(x, view) {
    const L = Math.max(1, curLevel()), M = 1.3 * H.lv(L).dist / mpp() + 20, v4 = viewPad(4);
    const seen = new Set();
    for (const d of Object.values(st.res.detail)) { const lvd = d.lv[L]; if (!lvd) continue; const c = H.center(4, d.q, d.r); if (!v4.contains(c)) continue;
      const small = st.res.Lsel < 4 && L < st.res.Lsel, inZone = h => { const [a, b] = H.ancestor(L, h.q, h.r, st.res.Lsel); return a == st.res.sel.q && b == st.res.sel.r; };
      const groups = new Map(); for (const h of lvd.hexes) { const g = geo(L, h.q, h.r); if (!onScreen(g, M) || (small && !inZone(h))) continue; const col = hexColorD(h, L); (groups.get(col) || groups.set(col, []).get(col)).push(g); }
      for (const [col, list] of groups) { x.beginPath(); for (const g of list) pathHex(x, g); x.fillStyle = col; x.fill(); }
      if (st.style == "B") { const hs = small ? lvd.hexes.filter(inZone) : lvd.hexes; x.beginPath(); let any = 0;
        for (const h of hs) if (h.cov == 7 || h.cov == 9) { const g = geo(L, h.q, h.r); if (onScreen(g, M)) { pathHex(x, g); any = 1; } }
        if (any) { x.fillStyle = hatch(x); x.fill(); }
        const pxd = H.lv(L).dist / mpp(); if (pxd >= 16 || st.iconMode != "dot") drawIcons(x, { hexes: hs }, L, M, pxd, true); else drawDots(x, { hexes: hs }, L, M, pxd); }
      if (L <= 2) { x.lineWidth = 0.4; x.strokeStyle = "rgba(255,255,255,.45)"; x.beginPath(); for (const h of lvd.hexes) { const g = geo(L, h.q, h.r); if (onScreen(g, M)) halfHex(x, g); } x.stroke(); }
      if (st.show.hedges) for (const l of d.lines) { if (seen.has(l.id)) continue; seen.add(l.id); x.beginPath(); l.ll.forEach((p, j) => { const pp = P(p); j ? x.lineTo(pp.x, pp.y) : x.moveTo(pp.x, pp.y); });
        if (l.k == "siepe") { x.setLineDash([2, 3]); x.lineWidth = 3; x.strokeStyle = "#1d5a2a"; } else { x.setLineDash([]); x.lineWidth = 4; x.strokeStyle = "#4a4038"; } x.stroke(); x.setLineDash([]); } }
  }
  const hexColorD = (h, L) => { if (st.style != "B") return COV[h.cov][1]; if (h.cov == 9) return "#dde7ee";
    if (h.elev === undefined) { const R = st.res, Lm = R.Lmin, [q, r] = L < Lm ? H.ancestor(L, h.q, h.r, Lm) : [h.q, h.r], i = R.lv[Lm].idx.get(H.key(q, r)); h.elev = i === undefined ? 0 : R.lv[Lm].hexes[i].elev; }
    return rgb(hypso(h.elev)); };
  document.addEventListener("click", e => { let b = e.target.closest("[data-rebuild]"); if (b) { const [la, lo] = b.dataset.rebuild.split(",").map(Number); map.closePopup(); rebuild(la, lo, zoneLevel()); return; }
    b = e.target.closest("[data-trip]"); if (b) { const [la, lo] = b.dataset.trip.split(",").map(Number), nm = b.dataset.name || undefined; map.closePopup(); if (st.trip.pts.length) tripAdd(la, lo, nm); else tripStart(la, lo, nm); } });

  // ---------------------------------------------------------------- esportazione SVG e PNG
  function svgText(noInk) {
    const R = st.res, L = resLevel(), lvd = R.lv[L], dist = H.lv(L).dist, f = v => v.toFixed(1), out = [];
    let mx = 1e18, Mx = -1e18, my = 1e18, My = -1e18;
    for (const h of lvd.hexes) for (const [a, b] of H.cornersXY(L, h.q, h.r)) { mx = Math.min(mx, a); Mx = Math.max(Mx, a); my = Math.min(my, b); My = Math.max(My, b); }
    const pad = dist * 0.6, X = a => f(a - mx + pad), Y = b => f(My - b + pad), w = Mx - mx + 2 * pad, hh = My - my + 2 * pad, C = (q, r) => { const [a, b] = H.toXY(L, q, r); return [X(a), Y(b)]; };
    out.push(`<g stroke="#fff" stroke-opacity=".6" stroke-width="${f(dist * 0.012)}">`);
    for (const h of lvd.hexes) out.push(`<path d="M${H.cornersXY(L, h.q, h.r).map(([a, b]) => X(a) + " " + Y(b)).join("L")}Z" fill="${hexColor(h, L)}"><title>${H.id(L, h.q, h.r)}</title></path>`);
    out.push("</g>");
    const thr = 25 * Math.pow(6, L - 5);
    if (st.show.rivers) { out.push(`<g stroke-linecap="round" fill="none">`); for (const h of lvd.hexes) { if (h.riv < thr || !h.down || h.cov == 9 || isWater(h)) continue; const [a, b] = C(h.q, h.r);
      let c, d; if (h.down.ll) { const [u, v] = H.fwd(h.down.ll[0], h.down.ll[1]); c = X(u); d = Y(v); } else { const dn = lvd.hexes[h.down.i]; [c, d] = C(dn.q, dn.r); if (isWater(dn)) { c = f((+a + +c) / 2); d = f((+b + +d) / 2); } }
      out.push(`<line x1="${a}" y1="${b}" x2="${c}" y2="${d}" stroke="${h.nav ? "#123a7a" : "#3b78c4"}" stroke-width="${f(dist * Math.min(0.22, 0.05 + Math.log10(h.riv / thr + 1) * 0.06))}"/>`); } out.push("</g>"); }
    if (st.show.roads) { out.push(`<g stroke-linecap="round">`); for (const [a, b, c] of lvd.roads) { if (c == 1 && (!st.show.paths || L >= 6)) continue; if (c == 2 && L >= 7) continue; const [p, q] = C(lvd.hexes[a].q, lvd.hexes[a].r), [r, s] = C(lvd.hexes[b].q, lvd.hexes[b].r);
      out.push(`<line x1="${p}" y1="${q}" x2="${r}" y2="${s}" stroke="${c >= 2 ? "#9b6438" : "#c9a47a"}" stroke-width="${f(dist * (c >= 2 ? 0.1 : 0.04))}"${c == 1 ? ` stroke-dasharray="${f(dist * .1)} ${f(dist * .1)}"` : ""}/>`); } out.push("</g>"); }
    if (st.show.towns) { const fs = dist * 0.42; out.push(`<g font-family="Georgia, serif" font-size="${f(fs)}">`);
      const hs = (a, b, r, col) => { a = +a; b = +b; return `<path d="M${f(a - r)} ${f(+b + r * .8)}V${f(b - r * .15)}L${f(a)} ${f(b - r)}L${f(+a + r)} ${f(b - r * .15)}V${f(+b + r * .8)}z" fill="${col}" stroke="#fff" stroke-width="${f(r * .25)}"/>`; };
      // come sulla mappa: casa dove c'e' Citta' o Villaggio (regola di densita', settle), nome della citta' sempre
      for (const h of lvd.hexes) { if (!settle(h, L)) continue; const [a, b] = C(h.q, h.r), r = dist * (h.town ? 0.16 : 0.1);
        if (r) out.push(hs(a, b, r, h.town ? "#8e1f17" : "#6e2a2a"));
        if (h.town && h.name) out.push(`<text x="${f(+a + r * 1.6 + dist * 0.05)}" y="${f(+b + fs * .35)}" font-style="italic" fill="#111" stroke="#fff" stroke-width="${f(fs * .18)}" paint-order="stroke">${esc(h.name)}</text>`); }
      out.push("</g>"); }
    const id = H.id(R.sel.L, R.sel.q, R.sel.r);
    const body = st.sepia && !noInk ? `<defs>${INK_DEFS}</defs>\n<g filter="url(#ink)">\n${out.join("\n")}\n</g>` : out.join("\n");
    return { svg: `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${f(w)} ${f(hh)}" width="${Math.round(1600 * w / Math.max(w, hh))}" height="${Math.round(1600 * hh / Math.max(w, hh))}">\n<title>HexMaps ${id}, anno ${R.year}, caselle L${L}</title>\n<!-- coordinate: metri della griglia HexMaps (LAEA centrata su ${H.origin().map(v => v.toFixed(5)).join(", ")}), y verso sud -->\n${body}\n</svg>`, name: `hexmaps-${id.replace(/:/g, "_")}-${R.year}-L${L}` };
  }
  const download = (href, name) => { const a = document.createElement("a"); a.href = href; a.download = name; a.click(); };
  $("exsvg").onclick = () => { if (!st.res) return; const { svg, name } = svgText(), u = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" })); download(u, name + ".svg"); setTimeout(() => URL.revokeObjectURL(u), 5000); };
  $("expng").onclick = () => { if (!st.res) return; const R = st.res, id = H.id(R.sel.L, R.sel.q, R.sel.r).replace(/:/g, "_");
    const save = (cv, nm) => { if (st.sepia) inkCanvas(cv); cv.toBlob(b => { const v = URL.createObjectURL(b); download(v, nm + ".png"); setTimeout(() => URL.revokeObjectURL(v), 5000); }); };
    if (st.step < 7) { if (!R.rasters[st.step]) R.rasters[st.step] = st.step == 6 ? mapRender() : rasterStep(st.step); const nm = `hexmaps-${id}-${R.year}-${STEPS[st.step][0].replace(/^\d+ /, "").toLowerCase()}`;
      if (!st.sepia) { download(R.rasters[st.step], nm + ".png"); return; }
      const ri = new Image(); ri.onload = () => { const cv = document.createElement("canvas"); cv.width = ri.width; cv.height = ri.height; cv.getContext("2d").drawImage(ri, 0, 0); save(cv, nm); }; ri.src = R.rasters[st.step]; return; }
    const { svg, name } = svgText(true), im = new Image(), u = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
    im.onload = () => { const cv = document.createElement("canvas"), k = 2400 / Math.max(im.width, im.height); cv.width = im.width * k; cv.height = im.height * k; const x = cv.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, cv.width, cv.height); x.drawImage(im, 0, 0, cv.width, cv.height); URL.revokeObjectURL(u);
      save(cv, name); };
    im.src = u; };

  // ---------------------------------------------------------------- viaggio, nella barra di ricerca (come Google Maps)
  const PCOL = i => i == 0 ? "#2e9e4f" : "#e0a35a";
  function tripUI() { const pts = st.trip.pts, on = pts.length > 0; $("tripbox").hidden = !on; document.body.classList.toggle("trip", on); $("results").hidden = true;
    map.getContainer().style.cursor = on ? "crosshair" : "";
    $("tpts").innerHTML = pts.map((p, i) => `<div class="tp"><b style="background:${i == pts.length - 1 && i ? "#d23b2f" : PCOL(i)}">${i == 0 ? "A" : i == pts.length - 1 ? "B" : i}</b><span title="${esc(p.name)}">${esc(p.name)}</span><button data-u="${i}" title="Sposta su" ${i ? "" : "disabled"}>↑</button><button data-d="${i}" title="Sposta giù" ${i < pts.length - 1 ? "" : "disabled"}>↓</button><button data-x="${i}" title="Togli">✕</button></div>`).join("");
    if (pts.length < 2) $("routeinfo").textContent = pts.length ? "Aggiungi la destinazione: cercala qui sotto o clicca sulla mappa." : ""; }
  $("tpts").addEventListener("click", e => { const b = e.target.closest("button"); if (!b) return; const P_ = st.trip.pts;
    if (b.dataset.x !== undefined) P_.splice(+b.dataset.x, 1);
    if (b.dataset.u !== undefined) { const i = +b.dataset.u; [P_[i - 1], P_[i]] = [P_[i], P_[i - 1]]; }
    if (b.dataset.d !== undefined) { const i = +b.dataset.d; [P_[i + 1], P_[i]] = [P_[i], P_[i + 1]]; }
    tripUI(); trip(); });
  $("tclose").onclick = () => { st.trip.pts = []; st.route = null; tripUI(); redraw(); };
  // campo "Aggiungi una tappa": coordinate o ricerca per nome, con suggerimenti
  let tTimer = null;
  $("tadd").addEventListener("input", () => { clearTimeout(tTimer); const q = $("tadd").value.trim(); if (q.length < 3 || parseCoord(q)) { $("tres").hidden = true; return; } tTimer = setTimeout(() => tSearch(q), 400); });
  $("tadd").addEventListener("keydown", e => { if (e.key == "Escape") $("tres").hidden = true; if (e.key == "Enter") { const c = parseCoord($("tadd").value); if (c) { $("tadd").value = ""; tripAdd(c[0], c[1]); } else { clearTimeout(tTimer); tSearch($("tadd").value.trim(), true); } } });
  async function tSearch(q, first) { if (!q) return;
    try { const r = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=5&q=${encodeURIComponent(q)}`, { headers: { "Accept-Language": "it" } }), items = await r.json(), el = $("tres");
      if (first && items[0]) { const it = items[0]; $("tadd").value = ""; el.hidden = true; tripAdd(+it.lat, +it.lon, it.name || it.display_name.split(",")[0]); return; }
      el.innerHTML = items.length ? "" : '<div class="sr muted">Nessun risultato</div>';
      for (const it of items) { const d = document.createElement("div"), nm = it.name || it.display_name.split(",")[0]; d.className = "sr"; d.innerHTML = `<div>${esc(nm)}</div><div class="muted small">${esc(it.display_name.split(",").slice(1, 3).join(",").trim())}</div>`;
        d.onclick = () => { $("tadd").value = ""; el.hidden = true; tripAdd(+it.lat, +it.lon, nm); }; el.appendChild(d); }
      el.hidden = false; } catch (e) { $("routeinfo").textContent = "Ricerca non disponibile: scrivi lat, lng o clicca sulla mappa."; } }
  function tripStart(lat, lng, name) { st.trip.pts = [{ ll: [lat, lng], name: name || ptName(lat, lng) }]; st.route = null; tripUI(); redraw(); setTimeout(() => $("tadd").focus(), 50); }
  // il doppio clic manda due clic: lo stesso punto non si aggiunge due volte
  function tripClick(lat, lng) { const l = st.trip.pts[st.trip.pts.length - 1]; if (l && Math.abs(l.ll[0] - lat) < 1e-7 && Math.abs(l.ll[1] - lng) < 1e-7) return; tripAdd(lat, lng); }
  function tripAdd(lat, lng, name) { st.trip.pts.push({ ll: [lat, lng], name: name || ptName(lat, lng) }); tripUI(); trip();
    if (st.trip.pts.length > 1) { const b = L.latLngBounds(st.trip.pts.map(p => p.ll)); if (!map.getBounds().contains(b)) map.fitBounds(b.pad(0.2), { maxZoom: 14 }); } }
  const ptName = (lat, lng) => `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
  const hexDist = (a, b) => (Math.abs(a.q - b.q) + Math.abs(a.r - b.r) + Math.abs(a.q + a.r - b.q - b.r)) / 2;
  function hexLine(L, a, b) { const n = hexDist(a, b), out = []; for (let i = 0; i <= n; i++) { const t = n ? i / n : 0, [q, r] = H.round(a.q + (b.q - a.q) * t + 1e-6, a.r + (b.r - a.r) * t + 2e-6); if (!out.length || out[out.length - 1].q != q || out[out.length - 1].r != r) out.push({ q, r, pace: "normale" }); } return out; }
  function trip() {
    const pts = st.trip.pts.map(p => p.ll); if (pts.length < 2) { st.route = null; tripUI(); redraw(); return; }
    const legs = []; let L0 = st.res ? resLevel() : Math.max(4, curLevel());
    for (let i = 1; i < pts.length; i++) { const A = pts[i - 1], B = pts[i];
      if (st.res) { const R = st.res, L = L0, lvd = R.lv[L], at = p => { const [q0, r0] = H.fromLatLng(R.Lmin, p[0], p[1]), [q, r] = H.ancestor(R.Lmin, q0, r0, L); return lvd.idx.has(H.key(q, r)) ? { q, r } : null; }, a = at(A), b = at(B);
        if (a && b) { const res = astar(L, a, b); if (res) { legs.push({ ...res, kind: "storica" }); continue; } legs.push({ L, path: [], hours: NaN, km: NaN, slowKm: 0, kind: "bloccata" }); continue; } }
      let L = L0, a, b; for (; ; L++) { [a, b] = [A, B].map(p => { const [q, r] = H.fromLatLng(L, p[0], p[1]); return { q, r }; }); if (hexDist(a, b) <= 600 || L >= 10) break; }
      const path = hexLine(L, a, b), km = (path.length - 1) * H.lv(L).dist / 1000; legs.push({ L, path, hours: km / 5, km, slowKm: 0, kind: "linea" }); }
    st.route = { legs };
    const ok = legs.filter(l => !isNaN(l.km)), km = ok.reduce((s, l) => s + l.km, 0), h = ok.reduce((s, l) => s + l.hours, 0), slow = ok.reduce((s, l) => s + l.slowKm, 0);
    const dur = h => h < 1 ? `${Math.round(h * 60)} min` : `${Math.floor(h)} h${Math.round((h % 1) * 60) ? " " + Math.round((h % 1) * 60) + " min" : ""}`;
    $("routeinfo").innerHTML = `<div class="rtot"><b>${fmt(km, 1)} km</b><b>${dur(h)}</b></div><div class="rsub">di marcia, ${fmt(h / 8, 1)} giorni da 8 h${slow ? ` · tratti lenti ${fmt(slow, 1)} km` : ""}</div>` +
      (legs.length > 1 || legs.some(l => l.kind != "storica") ? `<div class="rlegs">` + legs.map((l, i) => `${i + 1}. ${l.kind == "bloccata" ? "nessun passaggio (ostacoli)" : `${fmt(l.km, 1)} km, ${dur(l.hours)}, caselle L${l.L}${l.kind == "linea" ? " (linea a passo Normale: fuori dalla mappa storica)" : ""}`}`).join("<br>") + "</div>" : "");
    redraw();
  }
  function astar(L, a, b) {
    const lvd = st.res.lv[L], d = H.lv(L).dist / 1000, key = (q, r) => H.key(q, r), hexAt = (q, r) => { const i = lvd.idx.get(key(q, r)); return i === undefined ? null : lvd.hexes[i]; };
    const speed = h => h.pace == "ostacolo" ? 0 : h.pace == "lenta" ? 2.5 : 5;
    const hd = (q, r) => { const dq = q - b.q, dr = r - b.r; return (Math.abs(dq) + Math.abs(dr) + Math.abs(dq + dr)) / 2 * d / 5; };
    const g = new Map([[key(a.q, a.r), 0]]), prev = new Map(), open = new Heap(); open.push(hd(a.q, a.r), [a.q, a.r]);
    while (open.size) {
      const [q, r] = open.pop(), k = key(q, r), gc = g.get(k);
      if (q == b.q && r == b.r) break;
      const h0 = hexAt(q, r), v0 = speed(h0);
      for (const [dq, dr] of H.NB) { const q2 = q + dq, r2 = r + dr, h1 = hexAt(q2, r2); if (!h1) continue; const v1 = speed(h1); if (!v1 || (!v0 && !(q == a.q && r == a.r))) continue;
        const cost = gc + d / 2 / (v0 || v1) + d / 2 / v1, k2 = key(q2, r2);
        if (cost < (g.has(k2) ? g.get(k2) : Infinity)) { g.set(k2, cost); prev.set(k2, k); open.push(cost + hd(q2, r2), [q2, r2]); } }
    }
    const kb = key(b.q, b.r); if (!g.has(kb)) return null;
    const path = []; let k = kb; while (k !== undefined) { const r = (k % 4194304) - 2097152, q = Math.round((k - (r + 2097152)) / 4194304) - 2097152, h = hexAt(q, r); path.unshift({ q, r, pace: h.pace }); k = prev.get(k); }
    let slow = 0; for (const p of path) if (p.pace == "lenta") slow += d;
    return { L, path, hours: g.get(kb), km: (path.length - 1) * d, slowKm: slow };
  }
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

  // ---------------------------------------------------------------- esportazione GeoJSON (tutti i livelli generati)
  $("export").onclick = () => {
    if (!st.res) return; const R = st.res, feats = [];
    for (let L = R.Lmin; L <= R.Lsel; L++) for (const h of R.lv[L].hexes) { const v = geo(L, h.q, h.r).v.map(([la, lo]) => [+lo.toFixed(6), +la.toFixed(6)]); v.push(v[0]); const t = h.n || 1;
      feats.push({ type: "Feature", geometry: { type: "Polygon", coordinates: [v] }, properties: { id: H.id(L, h.q, h.r), livello: L, padre: L < 10 ? H.id(L + 1, ...H.parent(h.q, h.r)) : null, terreno: TER[h.ter][0], copertura: COV[h.cov][0], quote_copertura: Object.fromEntries(COV.map((c, k) => [c[0], +(h.cnt[k] / t * 100).toFixed(1)]).filter(e => e[1] > 0)), ponte: !!h.bridge, quota_m: Math.round(h.elev), pendenza_pct: +h.slope.toFixed(1), marcia: h.pace, strada: ROADN[h.road], fiume_bacino_km2: Math.round(h.riv), navigabile: !!h.nav, abitanti: Math.round(h.pop || 0), citta: !!h.town, nome: h.name || "" } }); }
    const meta = { zona: H.id(R.sel.L, R.sel.q, R.sel.r), centro_griglia: H.origin(), anno: R.year, archetipo: R.arch, parametri: R.T, griglia: "HexMaps: Lambert azimutale equivalente (GRS80) centrata su centro_griglia, esagoni a punta in alto, 25 figli per padre", generato: new Date().toISOString() };
    const blob = new Blob([JSON.stringify({ type: "FeatureCollection", hexmaps: meta, features: feats })], { type: "application/geo+json" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `hexmaps-${meta.zona.replace(/:/g, "_")}-${R.year}.geojson`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  };

  // stato iniziale
  const VERSION = "0.21"; $("ver").textContent = "v" + VERSION; // una build = una versione (anche nel README e nel tag git)
  // link diretto: #centro=lat,lng&zona=L7:q:r
  { const h = location.hash, c = h.match(/centro=(-?[\d.]+),(-?[\d.]+)/), m = h.match(/zona=L(\d+):(-?\d+):(-?\d+)/);
    if (c) H.setOrigin(+c[1], +c[2]);
    if (m && +m[1] >= 2 && +m[1] <= 10) { st.lockLevel = +m[1]; st.sel = { L: +m[1], q: +m[2], r: +m[3] };
      const cc = H.center(st.sel.L, st.sel.q, st.sel.r); map.setView(cc, st.sel.L == 6 ? 12 : st.sel.L == 7 ? 10 : 8); } }
  $("paneltab").textContent = document.body.classList.contains("nopanel") ? "›" : "‹";
  hexLayer = new HexCanvas().addTo(map);
  setColor("elev"); selInfo(); legend(); redraw();
  if (st.sel) { setTimeout(startGen, 300); updHash(); } // un link con la zona la ricostruisce una volta; poi l'indirizzo torna pulito
  window.__hexmaps = { st, map, setL, selLevel, zoneLevel, setStep, redraw, H, svgText, computeDetail, autoDetail, trip, mapRender, rebuild };
})();
