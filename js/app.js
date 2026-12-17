// HexMaps storiche: interfaccia. Griglia frattale (grid.js) + generatore di mappe storiche (engine.js) + dati (data.js).
(function () {
  "use strict";
  const H = window.HexGrid, D = window.HexData, $ = id => document.getElementById(id);
  const fmt = (v, d = 0) => Number(v).toLocaleString("it", { maximumFractionDigits: d, minimumFractionDigits: d });
  const st = {
    lockLevel: 0, gridOn: true, dark: true, selLevel: 7, mode: "", hover: null, sel: null, res: null, step: 6,
    view: "cov", show: { rivers: true, roads: true, paths: false, towns: true }, route: null, routePick: null, opacity: 0.85
  };
  const log = t => { const el = $("log"); el.textContent += t + "\n"; el.scrollTop = 1e9; };

  // ---------------------------------------------------------------- mappa e sfondi
  const map = L.map("map", { zoomControl: false, zoomSnap: 0.5, worldCopyJump: true, maxZoom: 19 }).setView([43.72, 10.9], 9);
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
    osm: ["OpenStreetMap", () => L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap" })],
    topo: ["OpenTopoMap (rilievo)", () => L.tileLayer("https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png", { maxZoom: 19, maxNativeZoom: 17, attribution: "© OpenTopoMap, © OpenStreetMap" })],
    esritopo: ["Esri topografica", () => L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}", { maxZoom: 19, attribution: "Tiles © Esri" })],
    sat: ["Esri satellite", () => L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", { maxZoom: 19, attribution: "Tiles © Esri" })],
    relief: ["Rilievo ombreggiato (sempre disponibile)", () => new Relief({ maxZoom: 19, maxNativeZoom: 15, attribution: "Rilievo: Terrarium (Mapzen/AWS)" })],
    none: ["Nessuno sfondo", () => L.layerGroup()]
  };
  let baseLayer = null, baseKey = "", tileErr = 0;
  function setBase(k) {
    if (baseLayer) map.removeLayer(baseLayer);
    baseKey = k; baseLayer = BASE[k][1](); baseLayer.addTo(map); tileErr = 0; $("basemap").value = k;
    if (baseLayer.on) baseLayer.on("tileerror", () => { if (++tileErr == 6 && baseKey != "relief" && baseKey != "none") { log("Lo sfondo non risponde: passo al rilievo ombreggiato."); setBase("relief"); } });
  }
  $("basemap").innerHTML = Object.entries(BASE).map(([k, v]) => `<option value="${k}">${v[0]}</option>`).join("");
  $("basemap").onchange = e => setBase(e.target.value);
  setBase("osm");

  // ---------------------------------------------------------------- ricerca (Nominatim)
  let sTimer = null;
  $("search").addEventListener("input", () => { clearTimeout(sTimer); const q = $("search").value.trim(); if (q.length < 3) { $("results").hidden = true; return; } sTimer = setTimeout(() => search(q), 400); });
  $("search").addEventListener("keydown", e => { if (e.key == "Escape") { $("results").hidden = true; } if (e.key == "Enter") { clearTimeout(sTimer); search($("search").value.trim()); } });
  document.addEventListener("click", e => { if (!$("searchwrap").contains(e.target)) $("results").hidden = true; });
  async function search(q) {
    try {
      const r = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=6&q=${encodeURIComponent(q)}`, { headers: { "Accept-Language": "it" } });
      const items = await r.json(); const el = $("results"); el.innerHTML = "";
      if (!items.length) el.innerHTML = '<div class="sr muted">Nessun risultato</div>';
      for (const it of items) {
        const d = document.createElement("div"); d.className = "sr"; const nm = it.name || it.display_name.split(",")[0];
        d.innerHTML = `<div>${esc(nm)}</div><div class="muted small">${esc(it.display_name.split(",").slice(1, 3).join(",").trim())}</div>`;
        d.onclick = () => { const bb = it.boundingbox; if (bb) map.fitBounds([[+bb[0], +bb[2]], [+bb[1], +bb[3]]], { maxZoom: 12 }); else map.setView([+it.lat, +it.lon], 11); el.hidden = true; $("search").value = nm; };
        el.appendChild(d);
      }
      el.hidden = false;
    } catch (e) { log("Ricerca non disponibile: sposta la mappa a mano."); }
  }
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  // ---------------------------------------------------------------- livelli
  $("levels").innerHTML = `<button class="lv" data-l="0" title="Livello automatico secondo lo zoom">A</button>` + H.LEVELS.map(l =>
    `<button class="lv" data-l="${l.L}" title="L${l.L}: ${l.example}\nArea ${l.area}, lato a lato ${distTxt(l.dist)}">${l.L}</button>`).join("");
  function distTxt(m) { return m < 1000 ? fmt(m, m < 10 ? 1 : 0) + " m" : fmt(m / 1000, m < 1e4 ? 1 : 0) + " km"; }
  [...$("levels").children].forEach(b => b.onclick = () => { st.lockLevel = +b.dataset.l; redraw(); });
  $("gridtoggle").onclick = () => { st.gridOn = !st.gridOn; $("gridtoggle").classList.toggle("off", !st.gridOn); redraw(); };
  $("theme").onclick = () => { st.dark = !st.dark; document.documentElement.dataset.theme = st.dark ? "dark" : "light"; redraw(); };
  $("paneltab").onclick = () => { document.body.classList.toggle("nopanel"); $("paneltab").textContent = document.body.classList.contains("nopanel") ? "›" : "‹"; setTimeout(() => map.invalidateSize(), 250); };
  function mpp() { const c = map.getSize().divideBy(2); return map.distance(map.containerPointToLatLng(c), map.containerPointToLatLng(c.add([100, 0]))) / 100; }
  function autoLevel() { const m = mpp(); for (const l of H.LEVELS) if (l.dist / m >= 18) return l.L; return 10; }
  const curLevel = () => st.lockLevel || autoLevel();

  // ---------------------------------------------------------------- livello di disegno su canvas
  const geoCache = new Map();
  function geo(L, q, r) { // vertici e centro in coordinate geografiche, in cache
    const k = L * 1e15 + H.key(q, r); let g = geoCache.get(k);
    if (!g) { g = { c: H.center(L, q, r), v: H.corners(L, q, r) }; geoCache.set(k, g); if (geoCache.size > 250000) geoCache.clear(); }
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
    const s = map.getSize(), pts = [[0, 0], [s.x, 0], [0, s.y], [s.x, s.y], [s.x / 2, 0], [s.x / 2, s.y], [0, s.y / 2], [s.x, s.y / 2]].map(p => { const ll = map.containerPointToLatLng(p); return H.fwd(ll.lat, ll.lng); });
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
  function pathHex(x, g) { const p0 = P(g.v[0]); x.moveTo(p0.x, p0.y); for (let k = 1; k < 6; k++) { const p = P(g.v[k]); x.lineTo(p.x, p.y); } x.closePath(); }

  // ---- modello a strati: TERRENO (quota, pendenza), COPERTURA (cosa c'e' sopra), ELEMENTI (abitati, strade, fiumi, ponti)
  const COV = [["Abitato", "#8e2c2c"], ["Seminativo", "#f0d978"], ["Colture permanenti", "#b98fcb"], ["Prato e pascolo", "#bfe08a"], ["Landa e macchia", "#d8b49c"],
    ["Bosco", "#2f7a3e"], ["Palude", "#7cbfae"], ["Acque interne", "#5b9be0"], ["Roccia nuda", "#b4b4b4"], ["Mare", "#35659f"]];
  const NC = COV.length, covOf = (S, i) => (S.cls[i] == 7 && S.sea[i]) ? 9 : S.cls[i];
  // terreno dalla pendenza media della casella (ipotesi): pianura < 5%, collina < 15%, montagna < 35%, ripido oltre
  const TER = [["Pianura", "#ece6c8", 5], ["Collina", "#cdb98a", 15], ["Montagna", "#a27b55", 35], ["Ripido", "#6b4a35", 1e9]];
  const terOf = sl => TER.findIndex(t => sl < t[2]);
  const ROADN = ["", "sentiero", "strada", "strada maestra"];
  const PACE = { normale: ["Normale", 5, "#f2efe6"], lenta: ["Lenta", 2.5, "#d9822b"], ostacolo: ["Ostacolo", 0, "#3a3a3a"] };

  function draw(x, s) {
    x.clearRect(0, 0, s.x, s.y);
    const L = curLevel(), ink = st.dark ? "rgba(120,200,210," : "rgba(1,90,100,";
    [...$("levels").children].forEach(b => b.classList.toggle("on", +b.dataset.l == st.lockLevel || (!st.lockLevel && +b.dataset.l == 0)));
    [...$("levels").children].forEach(b => b.classList.toggle("cur", +b.dataset.l == L));
    $("lvinfo").textContent = `L${L} · ${H.lv(L).area} · ${H.lv(L).example}`;
    // 1. risultato storico a esagoni
    if (st.res && st.step == 6) { drawResult(x, s); legend(); }
    // 2. griglia: caselle del livello corrente e confini esatti dei loro padri
    if (st.gridOn) {
      const vis = visible(L, 9000);
      if (vis) {
        x.lineWidth = 0.8; x.strokeStyle = ink + "0.45)"; x.beginPath(); for (const [q, r] of vis) pathHex(x, geo(L, q, r)); x.stroke();
        if (L < 10) { // confine del padre: i lati tra caselle con padre diverso (forma esatta dei 25 figli)
          x.lineWidth = 2.2; x.strokeStyle = ink + "0.9)"; x.beginPath();
          for (const [q, r] of vis) { const pa = H.parent(q, r), g = geo(L, q, r);
            for (let k = 0; k < 6; k++) { const [dq, dr] = H.EDGE_NB[k], pb = H.parent(q + dq, r + dr); if (pb[0] != pa[0] || pb[1] != pa[1]) { const a = P(g.v[k]), b = P(g.v[(k + 1) % 6]); x.moveTo(a.x, a.y); x.lineTo(b.x, b.y); } } }
          x.stroke();
        }
      }
    }
    // 3. zona scelta e casella sotto il mouse
    // doppio tratto (scuro sotto, acceso sopra): si legge su sfondi chiari e scuri
    const outline = (h, col, w, dash) => { if (!h) return; const segs = border(h); x.save(); x.beginPath();
      for (const [a, b] of segs) { const pa = P(a), pb = P(b); x.moveTo(pa.x, pa.y); x.lineTo(pb.x, pb.y); }
      x.lineJoin = "round"; x.lineWidth = w + 3; x.strokeStyle = "rgba(10,10,20,.85)"; x.stroke(); x.setLineDash(dash || []); x.lineWidth = w; x.strokeStyle = col; x.stroke(); x.restore(); };
    if (st.mode == "select") outline(st.hover, "#ffe14d", 2.5, [7, 5]);
    outline(st.sel, "#ff3df2", 3);
    // 4. percorso
    if (st.route) drawRoute(x);
    if (st.routePick) { const g = geo(st.routePick.L, st.routePick.q, st.routePick.r), p = P(g.c); x.fillStyle = "#ff4f3f"; x.beginPath(); x.arc(p.x, p.y, 6, 0, 7); x.fill(); }
  }

  // ---------------------------------------------------------------- disegno del risultato
  // mai la zona come casella unica: al massimo il livello sotto (25 caselle), cosi' il risultato non sembra un blocco solo
  function resLevel() { const L = curLevel(), R = st.res; return Math.min(Math.max(R.Lmin, R.Lsel - 1), Math.max(R.Lmin, L)); }
  function hexColor(h, L) {
    if (st.view == "pace") return PACE[h.pace][2];
    if (st.view == "elev") { const R = st.res, t = Math.max(0, Math.min(1, (h.elev - R.eMin) / Math.max(1, R.eMax - R.eMin))); const c = [[46, 110, 80], [200, 200, 140], [170, 120, 80], [245, 245, 245]], k = Math.min(2, Math.floor(t * 3)), f = t * 3 - k; return `rgb(${c[k].map((v, i) => Math.round(v + (c[k + 1][i] - v) * f)).join(",")})`; }
    if (st.view == "ter") return TER[h.ter][1];
    return COV[h.cov][1];
  }
  function drawResult(x, s) {
    const R = st.res, L = resLevel(), lvd = R.lv[L], view = map.getBounds().pad(0.1);
    x.globalAlpha = st.opacity;
    for (const h of lvd.hexes) { const g = geo(L, h.q, h.r); if (!view.contains(g.c)) continue; x.beginPath(); pathHex(x, g); x.fillStyle = hexColor(h, L); x.fill(); }
    x.globalAlpha = 1;
    x.lineWidth = 0.5; x.strokeStyle = "rgba(255,255,255,0.5)"; x.beginPath(); for (const h of lvd.hexes) { const g = geo(L, h.q, h.r); if (view.contains(g.c)) pathHex(x, g); } x.stroke();
    const px = H.lv(L).dist / mpp();
    // strade (centro-centro, come i percorsi di HexMaps)
    if (st.show.roads) for (const cl of [1, 2, 3]) {
      if (cl == 1 && (!st.show.paths || L >= 6)) continue;
      if (cl == 2 && L >= 6) continue; // alle scale grandi solo le strade principali
      x.strokeStyle = cl == 3 ? "#5a1d0a" : cl == 2 ? "#9b6438" : "#c9a47a"; x.lineWidth = cl == 3 ? Math.max(2, px * 0.16) : cl == 2 ? Math.max(1.4, px * 0.1) : 1; x.setLineDash(cl == 1 ? [3, 3] : []);
      x.beginPath(); for (const [a, b, c] of lvd.roads) { if (c != cl) continue; const pa = P(geo(L, lvd.hexes[a].q, lvd.hexes[a].r).c), pb = P(geo(L, lvd.hexes[b].q, lvd.hexes[b].r).c); x.moveTo(pa.x, pa.y); x.lineTo(pb.x, pb.y); } x.stroke(); x.setLineDash([]);
    }
    // fiumi verso valle, spessore dal bacino
    if (st.show.rivers) {
      const thr = 25 * Math.pow(6, L - 5); x.lineCap = "round";
      for (const h of lvd.hexes) { if (h.riv < thr || !h.down) continue; const pa = P(geo(L, h.q, h.r).c), pb = h.down.ll ? P(h.down.ll) : P(geo(L, lvd.hexes[h.down.i].q, lvd.hexes[h.down.i].r).c);
        x.strokeStyle = h.nav ? "#123a7a" : "#3b78c4"; x.lineWidth = Math.max(1.2, Math.min(px * 0.22, 0.9 + Math.log10(h.riv / thr + 1) * 3.2)); x.beginPath(); x.moveTo(pa.x, pa.y); x.lineTo(pb.x, pb.y); x.stroke(); }
      x.lineCap = "butt";
      // verso della corrente: un ">" vicino a ogni lato da cui l'acqua esce (uno per corso d'acqua)
      if (px > 16) { const z = Math.min(9, Math.max(4, px * 0.16));
        for (const h of lvd.hexes) { if (!h.exits) continue; const g = geo(L, h.q, h.r); if (!view.contains(g.c)) continue; const pc = P(g.c);
          for (const ex of h.exits) { if (ex.a < thr) continue; const va = P(g.v[ex.k]), vb = P(g.v[(ex.k + 1) % 6]), mx = (va.x + vb.x) / 2, my = (va.y + vb.y) / 2, ang = Math.atan2(my - pc.y, mx - pc.x);
            const cx = pc.x + (mx - pc.x) * 0.7, cy = pc.y + (my - pc.y) * 0.7;
            x.beginPath(); x.moveTo(cx - z * Math.cos(ang - 0.7), cy - z * Math.sin(ang - 0.7)); x.lineTo(cx, cy); x.lineTo(cx - z * Math.cos(ang + 0.7), cy - z * Math.sin(ang + 0.7));
            x.lineWidth = 4; x.strokeStyle = "rgba(255,255,255,.9)"; x.stroke(); x.lineWidth = 2; x.strokeStyle = ex.nav ? "#0b2a5e" : "#1f5fae"; x.stroke(); } } }
    }
    // ponti sulle strade
    if (st.show.roads && px > 12) { for (const h of lvd.hexes) { if (!h.bridge || h.road < 2) continue; const g = geo(L, h.q, h.r); if (!view.contains(g.c)) continue; const p = P(g.c), w = Math.max(5, Math.min(10, px * 0.18));
      x.fillStyle = "#1c1c1c"; x.strokeStyle = "#fff"; x.lineWidth = 1.2; x.beginPath(); x.rect(p.x - w, p.y - w * 0.35, 2 * w, w * 0.7); x.fill(); x.stroke(); } }
    // abitati
    if (st.show.towns) {
      x.font = "600 12px Inter, system-ui, sans-serif"; x.textBaseline = "middle";
      for (const h of lvd.hexes) { if (!h.pop) continue; const p = P(geo(L, h.q, h.r).c);
        if (h.town) { const r = Math.max(4, Math.min(px * 0.3, 3 + Math.sqrt(h.townPop) / 12)); x.fillStyle = "#b3261e"; x.strokeStyle = "#fff"; x.lineWidth = 1.5; x.beginPath(); x.rect(p.x - r, p.y - r, 2 * r, 2 * r); x.fill(); x.stroke();
          if (h.name) { x.lineWidth = 3; x.strokeStyle = "rgba(0,0,0,.65)"; x.strokeText(h.name, p.x + r + 4, p.y); x.fillStyle = "#fff"; x.fillText(h.name, p.x + r + 4, p.y); } }
        else if (L <= 5 && px > 9) { x.fillStyle = "#6e2a2a"; x.strokeStyle = "#fff"; x.lineWidth = 1; x.beginPath(); x.arc(p.x, p.y, Math.max(2, Math.min(px * 0.14, 2 + Math.sqrt(h.pop) / 14)), 0, 7); x.fill(); x.stroke(); }
      }
    }
  }
  function drawRoute(x) {
    const Rt = st.route; x.lineCap = "round";
    for (let k = 1; k < Rt.path.length; k++) { const a = Rt.path[k - 1], b = Rt.path[k], pa = P(geo(Rt.L, a.q, a.r).c), pb = P(geo(Rt.L, b.q, b.r).c);
      x.lineWidth = 7; x.strokeStyle = "rgba(0,0,0,.55)"; x.beginPath(); x.moveTo(pa.x, pa.y); x.lineTo(pb.x, pb.y); x.stroke();
      x.lineWidth = 4; x.strokeStyle = PACE[b.pace] ? (b.pace == "normale" ? "#ffffff" : b.pace == "lenta" ? "#ff8a3d" : "#ff2d2d") : "#fff"; x.beginPath(); x.moveTo(pa.x, pa.y); x.lineTo(pb.x, pb.y); x.stroke(); }
    x.lineCap = "butt";
  }

  // ---------------------------------------------------------------- clic: scelta zona, percorso, informazioni
  map.on("mousemove", e => { if (st.mode != "select") return; const [q, r] = H.fromLatLng(st.selLevel, e.latlng.lat, e.latlng.lng); if (!st.hover || st.hover.q != q || st.hover.r != r) { st.hover = { L: st.selLevel, q, r }; redraw(); } });
  map.on("click", e => {
    const { lat, lng } = e.latlng;
    if (st.mode == "select") { const [q, r] = H.fromLatLng(st.selLevel, lat, lng); st.sel = { L: st.selLevel, q, r }; setMode(""); selInfo(); redraw();
      updHash(); return; }
    if (st.mode == "route") { routeClick(lat, lng); return; }
    info(lat, lng);
  });
  function setMode(m) { st.mode = m; st.hover = null; map.getContainer().style.cursor = m ? "crosshair" : ""; $("pick").classList.toggle("active", m == "select"); $("routebtn").classList.toggle("active", m == "route"); redraw(); }
  $("pick").onclick = () => setMode(st.mode == "select" ? "" : "select");
  [...$("sellv").children].forEach(b => b.onclick = () => { st.selLevel = +b.dataset.l; [...$("sellv").children].forEach(c => c.classList.toggle("on", c == b)); if (st.sel && st.sel.L != st.selLevel) { const c = geo(st.sel.L, st.sel.q, st.sel.r).c, [q, r] = H.fromLatLng(st.selLevel, c[0], c[1]); st.sel = { L: st.selLevel, q, r }; selInfo(); } redraw(); });
  // ---------------------------------------------------------------- griglia di gioco: centro scelto
  function setGridOrigin(lat, lng, select) {
    H.setOrigin(lat, lng); geoCache.clear(); borderCache.clear();
    if (st.res) { newZone(); log("Griglia spostata: la mappa generata è stata scartata."); }
    st.sel = select ? { L: st.selLevel, q: 0, r: 0 } : null; selInfo(); gridInfo(); updHash(); redraw();
  }
  function gridInfo() { const o = H.origin(); $("gridinfo").innerHTML = H.isWorld() ? "Griglia mondiale (centro di proiezione 52°N 10°E)." : `Griglia centrata su <b>${fmt(o[0], 5)}, ${fmt(o[1], 5)}</b>: qui c'è il centro della casella 0:0 di ogni livello.`; $("world").disabled = H.isWorld(); }
  function updHash() { const parts = []; if (!H.isWorld()) parts.push("centro=" + H.origin().map(v => v.toFixed(5)).join(",")); if (st.sel) parts.push("zona=" + H.id(st.sel.L, st.sel.q, st.sel.r));
    history.replaceState(null, "", parts.length ? "#" + parts.join("&") : location.pathname + location.search); }
  function parseCoord(t) { const m = String(t).trim().match(/^(-?\d+(?:[.,]\d+)?)\s*[,; ]\s*(-?\d+(?:[.,]\d+)?)$/); if (!m) return null; const a = +m[1].replace(",", "."), b = +m[2].replace(",", "."); return Math.abs(a) <= 85 && Math.abs(b) <= 180 ? [a, b] : null; }
  $("center").onclick = () => { const c = parseCoord($("coord").value); if (!c) { log("Coordinate non valide: scrivi per esempio 43.3188, 11.3308"); return; } setGridOrigin(c[0], c[1], true); map.setView(c, st.selLevel == 6 ? 12 : st.selLevel == 7 ? 10 : 8); };
  $("coord").addEventListener("keydown", e => { if (e.key == "Enter") $("center").click(); });
  $("world").onclick = () => setGridOrigin(H.WORLD[0], H.WORLD[1], false);
  // menu del clic destro
  let ctxLL = null;
  map.on("contextmenu", e => { ctxLL = e.latlng; const m = $("ctx"); m.style.left = e.originalEvent.clientX + "px"; m.style.top = e.originalEvent.clientY + "px"; m.hidden = false; $("ctxll").textContent = `${fmt(ctxLL.lat, 5)}, ${fmt(ctxLL.lng, 5)}`; });
  document.addEventListener("click", e => { if (!$("ctx").contains(e.target)) $("ctx").hidden = true; });
  map.on("movestart", () => { $("ctx").hidden = true; });
  $("ctx").onclick = e => { const a = e.target.closest("[data-a]"); if (!a || !ctxLL) return; $("ctx").hidden = true;
    if (a.dataset.a == "center") { $("coord").value = `${ctxLL.lat.toFixed(5)}, ${ctxLL.lng.toFixed(5)}`; setGridOrigin(ctxLL.lat, ctxLL.lng, true); }
    if (a.dataset.a == "pick") { const [q, r] = H.fromLatLng(st.selLevel, ctxLL.lat, ctxLL.lng); st.sel = { L: st.selLevel, q, r }; selInfo(); updHash(); redraw(); }
    if (a.dataset.a == "copy") { navigator.clipboard && navigator.clipboard.writeText(`${ctxLL.lat.toFixed(6)}, ${ctxLL.lng.toFixed(6)}`); } };
  function newZone() { st.res = null; st.route = null; st.routePick = null; if (overlay) { map.removeLayer(overlay); overlay = null; } $("result").hidden = true; $("routeinfo").textContent = ""; if (st.mode == "route") setMode(""); legend(); redraw(); }
  $("discard").onclick = () => { newZone(); log("Mappa scartata."); };
  function selInfo() {
    if (!st.sel) { $("selinfo").textContent = "Nessuna zona scelta."; $("go").disabled = true; return; }
    const l = H.lv(st.sel.L), c = geo(st.sel.L, st.sel.q, st.sel.r).c;
    $("selinfo").innerHTML = `<b>${H.id(st.sel.L, st.sel.q, st.sel.r)}</b> · ${l.area} · ${distTxt(l.dist)} lato a lato<br><span class="muted">${fmt(c[0], 3)}°, ${fmt(c[1], 3)}°</span>`;
    $("go").disabled = false;
  }
  function info(lat, lng) {
    const Lv = curLevel(); let html = "";
    if (st.res) {
      const R = st.res, L = resLevel(), lvd = R.lv[L], [q, r] = H.fromLatLng(R.Lmin, lat, lng), [qa, ra] = H.ancestor(R.Lmin, q, r, L), i = lvd.idx.get(H.key(qa, ra));
      if (i !== undefined) {
        const h = lvd.hexes[i], tot = h.n || 1, top = [...h.cnt].map((v, k) => [v / tot, k]).filter(v => v[0] >= 0.03).sort((a, b) => b[0] - a[0]).slice(0, 4);
        html = `<b>${H.id(L, h.q, h.r)}</b> · ${H.lv(L).area}<br>` +
          `<span class="muted">Terreno</span> <b>${TER[h.ter][0]}</b>, quota media ${fmt(h.elev)} m, pendenza media ${fmt(h.slope)}%<br><span class="muted">Copertura</span><br>` +
          top.map(([f, k]) => `<i class="sw" style="background:${COV[k][1]}"></i>${COV[k][0]} ${fmt(f * 100)}%`).join("<br>") +
          `<br><span class="muted">Elementi</span>` + (h.road ? ` ${ROADN[h.road]}` : "") + (h.bridge ? ", ponte" : "") +
          `<br>Marcia: <b>${PACE[h.pace][0]}</b>` +
          (h.riv >= 10 ? `<br>Fiume: bacino ${fmt(h.riv)} km²${h.nav ? ", navigabile" : ""}` : "") +
          (h.pop ? `<br>Abitanti ~${fmt(h.pop)}${h.name ? " · " + esc(h.name) : ""}${h.town ? " (città)" : ""}` : "");
      }
    }
    if (!html) { const [q, r] = H.fromLatLng(Lv, lat, lng); html = `<b>${H.id(Lv, q, r)}</b> · ${H.lv(Lv).area}<br>${H.lv(Lv).example}`; }
    html += `<br><span class="muted small">${fmt(lat, 5)}, ${fmt(lng, 5)}</span>`;
    L.popup({ maxWidth: 280 }).setLatLng([lat, lng]).setContent(html).openOn(map);
  }

  // ---------------------------------------------------------------- parametri d'epoca (archetipi del motore)
  $("arch").innerHTML = Object.entries(ARCH).map(([k, v]) => `<option value="${k}">${v.n}</option>`).join("");
  function fromArch() { const y = +$("year").value, a = archRow($("arch").value, y); $("yearv").textContent = y; $("dens").value = a.d; $("urb").value = a.u; $("regime").value = a.r; $("fase").value = a.f; $("prima").value = a.p;
    $("archnote").textContent = `Archetipo all'anno ${y}: densità ~${a.d} ab/km², ${a.u}% in città, fase ${a.f}. Puoi cambiare i valori a mano.`; }
  $("arch").value = "mediterraneo"; $("arch").onchange = fromArch; $("year").oninput = fromArch; fromArch();

  // ---------------------------------------------------------------- generazione e passaggio agli esagoni
  $("go").onclick = async () => {
    if (!st.sel) return; $("go").disabled = true; $("log").textContent = ""; st.route = null; st.routePick = null;
    try {
      // il contorno esatto della zona (unione dei discendenti) sporge fino al 25% oltre l'esagono regolare
      const sel = st.sel, lats = [], lngs = [];
      for (const [q, r] of H.descendants(sel.L, sel.q, sel.r, Math.max(1, sel.L - 2))) for (const [la, lo] of H.corners(Math.max(1, sel.L - 2), q, r)) { lats.push(la); lngs.push(lo); }
      const box = { S: Math.min(...lats), N: Math.max(...lats), W: Math.min(...lngs), E: Math.max(...lngs) };
      const A = await D.loadArea(box, { osm: $("osm").checked, maxPx: sel.L >= 8 ? 1000 : 760 }, log);
      const T = { d: +$("dens").value, u: +$("urb").value, r: $("regime").value, f: $("fase").value, p: +$("prima").value };
      log("Applico le regole…"); await new Promise(r => setTimeout(r, 30)); const t0 = performance.now();
      const S = generate(A, T, s => log("  " + s));
      log(`Regole applicate in ${((performance.now() - t0) / 1000).toFixed(1)} s. Passo agli esagoni…`); await new Promise(r => setTimeout(r, 10));
      const t1 = performance.now(); st.res = hexify(S, A, sel, T); log(`Esagoni L${st.res.Lmin}-L${sel.L} in ${((performance.now() - t1) / 1000).toFixed(1)} s.`);
      st.res.rasters = {}; $("result").hidden = false; summary(); setStep(6);
      { const top = st.res.lv[st.res.Lsel].hexes[0], mx = Math.max(...top.cnt) / (top.n || 1); if (mx > 0.95) log(`Attenzione: risultato quasi uniforme (${fmt(mx * 100)}% di una sola copertura). Controlla anno, densità e che il rilievo sia stato scaricato.`); }
      map.fitBounds([[box.S, box.W], [box.N, box.E]], { padding: [20, 20] });
    } catch (e) { log("Errore: " + e.message); console.error(e); }
    finally { $("go").disabled = false; }
  };

  function hexify(S, A, sel, T) {
    const { W, H: Hh, cm } = S, N = W * Hh, gz = A.grid.z;
    let Lmin = sel.L - 1; while (Lmin > 3 && H.lv(Lmin - 1).areaM2 / (cm * cm) >= 6) Lmin--;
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
        if (S.road[i] > road[h]) road[h] = S.road[i]; if (S.stream[i]) { const a = S.acc[i] * S.ckm; if (a > riv[h]) { riv[h] = a; rivPix[h] = i; } } if (S.nav[i] && S.stream[i]) nav[h] = 1; }
      hexes.forEach((h, j) => {
        const t = tot[j] || 1; h.n = tot[j]; h.cnt = cnt.slice(j * NC, j * NC + NC); h.bridge = brg[j]; h.elev = el[j] / t; h.slope = sl[j] / t; h.road = road[j]; h.riv = riv[j]; h.nav = nav[j];
        eMin = Math.min(eMin, h.elev); eMax = Math.max(eMax, h.elev);
        // classe: la piu' presente; l'abitato riempie la casella solo se ne copre almeno il 40% (sotto e' un simbolo)
        let best = 1, bv = -1; for (let k = 1; k < NC; k++) if (h.cnt[k] > bv) { bv = h.cnt[k]; best = k; }
        if (h.cnt[0] >= 0.4 * t) best = 0; h.cov = best; h.ter = terOf(h.slope);
        // marcia (ipotesi): strada = Normale; acqua o roccia = Ostacolo; bosco, palude o pendenza oltre il 20% (Tobler: ~2,5 km/h in salita) = Lenta
        const f = k => h.cnt[k] / t, closed = f(5) + f(6);
        h.pace = f(7) + f(9) >= 0.5 ? "ostacolo" : h.road >= 2 ? "normale" : (h.slope >= 45 || f(8) >= 0.5) ? "ostacolo" : (h.slope >= 20 || closed >= 0.5) ? "lenta" : "normale";
        // fiume: si segue l'acqua dal punto di bacino massimo fino a uscire dalla casella
        h.down = null; const m = rivPix[j];
        if (m >= 0) { let i = m, steps = 0; while (S.recv[i] >= 0 && pix[i] == j && steps < 20000) { i = S.recv[i]; steps++; }
          if (pix[i] >= 0 && pix[i] != j) h.down = { i: pix[i] };
          else if (pix[i] != j) h.down = { ll: [lats[(i / W) | 0], lngs[i % W]] }; }
      });
      // uscite dei fiumi per lato (per le frecce della corrente)
      { const thr = 25 * Math.pow(6, L - 5) * 0.5, ex = new Map();
        for (let i = 0; i < N; i++) { const h = pix[i]; if (h < 0 || !S.stream[i]) continue; const j = S.recv[i]; if (j < 0 || pix[j] == h) continue; const a = S.acc[i] * S.ckm; if (a < thr) continue;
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
        for (let k = 0; k < p.p.length; k += 2) { const h = pix[p.p[k] * W + p.p[k + 1]]; if (h < 0) { last = -1; continue; } if (last >= 0 && h != last) { const a = Math.min(h, last), b = Math.max(h, last), kk = a * 1e7 + b; seg.set(kk, Math.max(seg.get(kk) || 0, p.cl || 1)); } last = h; } }
      lv[L].roads = [...seg].map(([kk, c]) => [Math.floor(kk / 1e7), kk % 1e7, c]);
      // una strada sulla casella anche se il percorso la attraversa solo in parte
      for (const [a, b, c] of lv[L].roads) { if (c > hexes[a].road) hexes[a].road = c; if (c > hexes[b].road) hexes[b].road = c; }
      hexes.forEach(h => { if (h.road >= 2 && h.pace == "lenta") h.pace = "normale"; });
    }
    return { S, A, T, sel, Lmin, Lsel: sel.L, lv, eMin, eMax, year: +$("year").value, arch: $("arch").value };
  }

  // ---------------------------------------------------------------- passaggi (immagini sul posto) e mappa a esagoni
  const STEPS = [
    ["1 Partenza", "<b>Dati di partenza.</b> Solo il rilievo (Terrarium, scaricato ora) e, se attive, le località di oggi da OpenStreetMap (punti neri), usate come genius loci: dove oggi c'è un paese, probabilmente c'era già."],
    ["2 Acque", "<b>Acque, solo dall'altimetria.</b> L'acqua scende lungo la pendenza massima; da 4,3 km² di bacino nasce un corso d'acqua. I fiumi da fuori area si calcolano su un rilievo più largo. Navigabile (blu scuro) sopra 3.000 km² e sotto lo 0,1% di pendenza. Verde acqua: umido stagionale; verde scuro: palude persistente."],
    ["3 Insediamenti", "<b>Insediamenti.</b> Punteggio di sito (chiaro = migliore): piano per costruire, un po' più alto per difendersi, terra buona e acqua vicine, bonus per confluenze, fiumi navigabili e costa. Le località OSM aggiungono il genius loci. Le città (rosse) sono i siti migliori ad almeno 10 km l'una dall'altra. Croci: villaggi abbandonati nella crisi."],
    ["4 Dove si apre", "<b>Dove si apre la terra.</b> La densità dice quanta; il punteggio dice dove: fertilità × gente raggiungibile a piedi, misurata a fatica. Il calcolo gira a ciclo con le strade finché si stabilizza."],
    ["5 Copertura", "<b>Copertura.</b> Seminativo sul meglio dell'aperto, colture permanenti sui versanti al sole, prato nei fondovalle umidi, pascolo e landa sul peggio. Il resto è bosco (nel regime atlantico la metà più asciutta è landa). Palude dove l'umido non è aperto."],
    ["6 Strade", "<b>Strade dove conviene investire.</b> Ogni abitato si collega ai vicini senza nessuno in mezzo, sul percorso meno faticoso. Diventano strade solo i collegamenti con traffico sufficiente; il resto sono sentieri. In rosso i ponti."],
    ["7 Esagoni", "<b>Mappa storica a esagoni.</b> Ogni casella prende la classe più presente; zoomando passi da un livello all'altro (×25) e le caselle grandi sono la somma esatta delle 25 piccole. Fiumi e strade vanno da centro a centro. Clic su una casella per i dettagli."]];
  $("steps").innerHTML = STEPS.map((s, i) => `<button data-i="${i}">${s[0]}</button>`).join("");
  [...$("steps").children].forEach(b => b.onclick = () => setStep(+b.dataset.i));
  let overlay = null;
  function setStep(k) {
    st.step = k; [...$("steps").children].forEach((b, i) => b.classList.toggle("on", i == k)); $("cap").innerHTML = STEPS[k][1];
    if (overlay) { map.removeLayer(overlay); overlay = null; }
    if (st.res && k < 6) { const R = st.res, g = R.A.grid;
      if (!R.rasters[k]) R.rasters[k] = rasterStep(k);
      const b = [[D.py2lat(g.py0 + R.S.H, g.z), D.px2lon(g.px0, g.z)], [D.py2lat(g.py0, g.z), D.px2lon(g.px0 + R.S.W, g.z)]];
      overlay = L.imageOverlay(R.rasters[k], b, { pane: "raster", opacity: st.opacity, className: "pixelated" }).addTo(map); }
    $("viewopts").hidden = k != 6; legend(); redraw();
  }
  function shade(S) {
    if (S.sh) return S.sh; const { W, H: Hh, cm } = S, d = S.A.dem, sh = new Float32Array(W * Hh), az = 315 * Math.PI / 180, al = 40 * Math.PI / 180;
    for (let r = 0; r < Hh; r++) for (let c = 0; c < W; c++) { const i = r * W + c, dzdx = (d[r * W + Math.min(W - 1, c + 1)] - d[r * W + Math.max(0, c - 1)]) / (2 * cm) * 6, dzdy = (d[Math.min(Hh - 1, r + 1) * W + c] - d[Math.max(0, r - 1) * W + c]) / (2 * cm) * 6;
      const s = Math.atan(Math.hypot(dzdx, dzdy)), a = Math.atan2(dzdy, -dzdx); sh[i] = Math.max(0, Math.cos(Math.PI / 2 - al) * Math.cos(s) + Math.sin(Math.PI / 2 - al) * Math.sin(s) * Math.cos(az - Math.PI / 2 - a)); }
    return S.sh = sh;
  }
  const hx = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)), P9 = COV.map(c => hx(c[1]));
  function rasterStep(step) {
    const R = st.res, S = R.S, { W, H: Hh } = S, pix = R.lv[R.Lmin].pix, sh = shade(S), sc = Math.max(1, Math.min(4, Math.round(1600 / Math.max(W, Hh))));
    const cv = document.createElement("canvas"); cv.width = W * sc; cv.height = Hh * sc; const x = cv.getContext("2d"), im = x.createImageData(W, Hh), Dt = im.data;
    let smax = 0; if (step == 2) for (let i = 0; i < S.site.length; i++) smax = Math.max(smax, S.site[i]);
    for (let i = 0; i < W * Hh; i++) { const o = i * 4, s = sh[i], g = 0.55 * s + 0.45; let col;
      if (step == 0) col = [255 * g, 255 * g, 255 * g];
      else if (step == 1) { col = [255 * g, 255 * g, 255 * g]; if (S.wet[i]) col = [95, 168, 156]; if (S.core[i]) col = [40, 110, 90]; if (S.rivers[i] || S.openW[i]) col = [59, 111, 181]; if (S.nav[i]) col = [20, 55, 120]; }
      else if (step == 2) { const v = Math.sqrt(S.site[i] / (smax || 1)); col = S.land[i] ? [60 + 190 * v * g, 60 + 170 * v * g, 70 + 90 * v * g] : [59, 111, 181]; }
      else if (step == 3) { const v = S.land[i] ? Math.min(1, S.rank[i] / S.nland) : 0; col = S.land[i] ? [253 - 185 * v, 231 - 230 * v, 37 + 47 * v] : [59, 111, 181]; if (S.land[i] && Math.abs(S.rank[i] / S.nland - S.qa) < 0.003) col = [255, 255, 255]; }
      else { const b = P9[covOf(S, i)], sf = 0.72 + 0.28 * s; col = [b[0] * sf, b[1] * sf, b[2] * sf]; if (S.nav[i]) col = [20, 55, 120];
        if (step == 5) { if (S.road[i] == 1 && st.show.paths) col = [190, 150, 110]; if (S.road[i] == 2) col = [140, 89, 51]; if (S.road[i] == 3) col = [77, 26, 8]; if (S.bridge[i]) col = [255, 51, 51]; } }
      Dt[o] = col[0]; Dt[o + 1] = col[1]; Dt[o + 2] = col[2]; Dt[o + 3] = pix[i] >= 0 ? 255 : 70; }
    const t = document.createElement("canvas"); t.width = W; t.height = Hh; t.getContext("2d").putImageData(im, 0, 0); x.imageSmoothingEnabled = false; x.drawImage(t, 0, 0, W * sc, Hh * sc);
    if (step == 0) { x.fillStyle = "#000"; for (const p of S.A.places) { x.beginPath(); x.arc(p.x * sc, p.y * sc, (p.cls == "city" ? 4 : p.cls == "town" ? 3 : p.cls == "village" ? 1.8 : 1) * sc / 1.5 + 0.5, 0, 7); x.fill(); } }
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
    river: '<svg width="22" height="10"><line x1="1" y1="5" x2="21" y2="5" stroke="#3b78c4" stroke-width="3" stroke-linecap="round"/></svg>',
    nav: '<svg width="22" height="10"><line x1="1" y1="5" x2="21" y2="5" stroke="#123a7a" stroke-width="4" stroke-linecap="round"/></svg>',
    cur: '<svg width="14" height="12"><polyline points="4,2 10,6 4,10" fill="none" stroke="#fff" stroke-width="4"/><polyline points="4,2 10,6 4,10" fill="none" stroke="#1f5fae" stroke-width="2"/></svg>',
    main: '<svg width="22" height="10"><line x1="1" y1="5" x2="21" y2="5" stroke="#5a1d0a" stroke-width="3.5"/></svg>',
    road: '<svg width="22" height="10"><line x1="1" y1="5" x2="21" y2="5" stroke="#9b6438" stroke-width="2"/></svg>',
    path: '<svg width="22" height="10"><line x1="1" y1="5" x2="21" y2="5" stroke="#c9a47a" stroke-width="1.5" stroke-dasharray="3 3"/></svg>',
    bridge: '<svg width="16" height="10"><rect x="2" y="3" width="12" height="4.5" fill="#1c1c1c" stroke="#fff"/></svg>',
    town: '<svg width="12" height="12"><rect x="1.5" y="1.5" width="9" height="9" fill="#b3261e" stroke="#fff" stroke-width="1.5"/></svg>',
    vil: '<svg width="12" height="12"><circle cx="6" cy="6" r="3.5" fill="#6e2a2a" stroke="#fff"/></svg>'
  };
  function legend() {
    if (!st.res) { $("legend").hidden = true; return; }
    const k = st.step, sw = (c, n) => `<span><i style="background:${c}"></i>${n}</span>`, ic = (i, n) => `<span>${ICON[i]} ${n}</span>`;
    let html = "";
    if (k == 0) html = sw("#000", "Località OSM di oggi");
    else if (k == 1) html = [sw("#3b6fb5", "Fiumi e laghi"), sw("#14377a", "Navigabile"), sw("#ffffff", "Verso della corrente"), sw("#5fa89c", "Umido stagionale"), sw("#286e5a", "Palude persistente")].join("");
    else if (k == 2) html = [sw("#fae6b4", "Sito migliore"), sw("#3c3c46", "Sito peggiore"), sw("#be1e1e", "Città"), sw("#7a2e2e", "Villaggio")].join("");
    else if (k == 3) html = [sw("#fde725", "Aperto per primo"), sw("#440154", "Ultimo, resta bosco"), sw("#ffffff", "Limite raggiunto")].join("");
    else if (k < 6) html = COV.map(c => sw(c[1], c[0])).join("") + (k == 5 ? [sw("#4d1a08", "Strada maestra"), sw("#8c5933", "Strada"), sw("#ff3333", "Ponte")].join("") : "");
    else {
      let base, title;
      if (st.view == "pace") { title = "Marcia"; base = Object.values(PACE).map(p => sw(p[2], `${p[0]}${p[1] ? " " + fmt(p[1], 1) + " km/h" : ""}`)); }
      else if (st.view == "elev") { title = "Quota media"; base = [sw("#2e6e50", `${fmt(st.res.eMin)} m`), sw("#c8c88c", "media"), sw("#f5f5f5", `${fmt(st.res.eMax)} m`)]; }
      else if (st.view == "ter") { title = "Terreno (pendenza media)"; base = TER.map((t, i) => sw(t[1], `${t[0]}${i < 3 ? " &lt; " + t[2] + "%" : ""}`)); }
      else { title = "Copertura"; const present = new Set(); for (const h of st.res.lv[resLevel()].hexes) present.add(h.cov); base = COV.map((c, i) => present.has(i) ? sw(c[1], c[0]) : "").filter(Boolean); }
      const el = [ic("river", "Fiume"), ic("nav", "Navigabile"), ic("cur", "Corrente"), ic("main", "Strada maestra"), ic("road", "Strada")].concat(st.show.paths ? [ic("path", "Sentiero")] : []).concat([ic("bridge", "Ponte"), ic("town", "Città"), ic("vil", "Villaggio")]);
      html = `<div class="lg"><b>${title}</b>${base.join("")}</div><div class="lg"><b>Elementi</b>${el.join("")}</div>`;
    }
    $("legend").hidden = false; $("legend").innerHTML = html;
  }
  function summary() {
    const R = st.res, top = R.lv[R.Lsel].hexes[0], S = R.S, km2 = top.n * S.ckm, tot = top.n || 1;
    $("bars").innerHTML = [...top.cnt].map((v, i) => [v, i]).filter(e => e[0] > 0).map(([v, i]) => `<div class="bar"><span>${COV[i][0]}</span><span style="width:${Math.max(0.5, v / tot * 100)}%;background:${COV[i][1]}"></span><span>${fmt(v / tot * 100, 1)}%</span></div>`).join("");
    const pix = R.lv[R.Lmin].pix, inside = n => pix[n.r * S.W + n.c] >= 0, nodes = S.nodes.filter(inside), t = nodes.filter(n => n.cls == "town"), des = S.deserted.filter(inside);
    $("info").textContent = `${fmt(km2)} km², circa ${fmt(R.T.d * km2)} abitanti, terra aperta obiettivo ${fmt(S.qa * 100)}%. Nella zona: ${t.length} città${t.length ? " (" + t.map(n => n.name || "senza nome").join(", ") + ")" : ""}, ${nodes.length - t.length} villaggi e frazioni${des.length ? `, ${des.length} abbandonati` : ""}. Strade: ${S.roadStats.roads} collegamenti su ${S.roadStats.edges}, ${S.roadStats.giri} giri del ciclo. Esagoni da L${R.Lmin} a L${R.Lsel}.`;
  }
  $("opacity").oninput = e => { st.opacity = +e.target.value; if (overlay) overlay.setOpacity(st.opacity); redraw(); };
  $("viewsel").onchange = e => { st.view = e.target.value; legend(); redraw(); };
  for (const k of ["rivers", "roads", "paths", "towns"]) $("sh_" + k).onchange = e => { st.show[k] = e.target.checked; if (k == "paths" && st.res) { delete st.res.rasters[5]; if (st.step == 5) setStep(5); } redraw(); };

  // ---------------------------------------------------------------- percorso: tempo di viaggio sulle caselle storiche (A*)
  $("routebtn").onclick = () => { if (!st.res) { log("Il percorso usa la mappa storica: prima genera una zona."); return; } st.routePick = null; setMode(st.mode == "route" ? "" : "route"); $("routeinfo").textContent = st.mode == "route" ? "Clic sulla casella di partenza." : ""; };
  function routeClick(lat, lng) {
    const R = st.res, L = resLevel(), lvd = R.lv[L], [q0, r0] = H.fromLatLng(R.Lmin, lat, lng), [q, r] = H.ancestor(R.Lmin, q0, r0, L);
    if (lvd.idx.get(H.key(q, r)) === undefined) { $("routeinfo").textContent = "Scegli una casella dentro la zona generata."; return; }
    if (!st.routePick || st.routePick.L != L) { st.routePick = { L, q, r }; $("routeinfo").textContent = "Ora clic sulla casella di arrivo."; redraw(); return; }
    const res = astar(L, st.routePick, { q, r }); st.routePick = null; setMode("");
    if (!res) { $("routeinfo").textContent = "Nessun percorso possibile (ostacoli)."; st.route = null; redraw(); return; }
    st.route = res; const days = res.hours / 8;
    $("routeinfo").innerHTML = `<b>${fmt(res.km, 1)} km</b> in <b>${fmt(res.hours, 1)} h</b> di marcia (${fmt(days, 1)} giorni da 8 h), su ${res.path.length} caselle L${L}. Tratti lenti: ${fmt(res.slowKm, 1)} km.`;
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
  // link diretto: #centro=lat,lng&zona=L7:q:r
  { const h = location.hash, c = h.match(/centro=(-?[\d.]+),(-?[\d.]+)/), m = h.match(/zona=L(\d+):(-?\d+):(-?\d+)/);
    if (c) { H.setOrigin(+c[1], +c[2]); $("coord").value = `${c[1]}, ${c[2]}`; }
    if (m && +m[1] >= 6 && +m[1] <= 8) { st.selLevel = +m[1]; st.sel = { L: +m[1], q: +m[2], r: +m[3] }; [...$("sellv").children].forEach(b => b.classList.toggle("on", +b.dataset.l == st.selLevel));
      const cc = H.center(st.sel.L, st.sel.q, st.sel.r); map.setView(cc, st.sel.L == 6 ? 12 : st.sel.L == 7 ? 10 : 8); } }
  gridInfo();
  hexLayer = new HexCanvas().addTo(map);
  selInfo(); legend(); redraw();
  window.__hexmaps = { st, map, setStep, redraw, H };
})();
