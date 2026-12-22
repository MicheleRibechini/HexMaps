// HexMaps storiche: interfaccia (v0.24). Griglia frattale (grid.js) + generatore (engine.js) + dati (data.js).
// Moduli: core.js (stato, mappa, geometria, classi) · draw.js (disegno: forme e due pennelli, canvas e SVG) · raster.js (passi come immagini)
// · generate.js (calcolo e passaggio agli esagoni) · export.js (SVG, PNG, GeoJSON) · app.js (questo file: comandi, pannello, clic, ricerca, viaggio).
(function () {
  "use strict";
  const HM = window.HM, { H, D, $, fmt, esc, st, log, busy, map, redraw, reqRedraw, mpp, autoLevel, autoView, selLevel, curLevel, resLevel, zoneLevel, lvKey, isWater, cellBounds, PCOL,
    COV, USE, TER, PACE, ROADN, hypso, rgb, glyphURL, setPalette, MPAL, STEPS, rasterStep, rasterOf, mapRender, startGen, cancelGen, applySource, contourStep, autoDetail, scheduleDetail, svgText, computeDetail } = HM;

  // ---------------------------------------------------------------- mappa e sfondi
  L.control.zoom({ position: "bottomright" }).addTo(map);
  L.control.scale({ position: "bottomright", imperial: false }).addTo(map);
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
  HM.baseKey = () => baseKey;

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

  // ---------------------------------------------------------------- livelli
  $("levels").innerHTML = `<button class="lv" data-l="0" title="Livello automatico secondo lo zoom">A</button>` + H.LEVELS.map(l =>
    `<button class="lv" data-l="${l.L}" style="--k:${l.L}" title="L${l.L}: ${l.example}\nArea ${l.area}, lato a lato ${distTxt(l.dist)}">${l.L}</button>`).join("");
  function distTxt(m) { return m < 1000 ? fmt(m, m < 10 ? 1 : 0) + " m" : fmt(m / 1000, m < 1e4 ? 1 : 0) + " km"; }
  // scala dei livelli: come Shift + rotella, sceglie il livello e inquadra la casella al centro dello schermo ("A" torna al livello dello zoom)
  // DUE LIVELLI, UNO PER MESTIERE (v0.24): in Cartografo la scala dice la taglia della zona da ricostruire, con una mappa pronta dice quale livello si vede.
  // Ognuno ricorda il suo. Non muove mai la camera. «A» = segue lo zoom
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
  function setL(l) { st.L[lvKey()] = Math.max(0, Math.min(10, l)); levelChanged(); }

  // ---------------------------------------------------------------- livello di disegno: mappa a esagoni su canvas (draw.js la dipinge)
  const HexCanvas = L.Layer.extend({
    // zoom (v0.25): la mappa non si spegne. Durante l'animazione il disegno gia' fatto si ingrandisce insieme allo sfondo; alla fine si ridisegna una volta sola, nello stesso fotogramma
    onAdd(m) { this._c = L.DomUtil.create("canvas", "hexcanvas leaflet-zoom-animated"); m.getPane("hex").appendChild(this._c); m.on("moveend resize", this._reset, this); m.on("zoomanim", this._anim, this); m.on("zoom", this._follow, this); this._reset(); },
    onRemove(m) { L.DomUtil.remove(this._c); m.off("moveend resize", this._reset, this); m.off("zoomanim", this._anim, this); m.off("zoom", this._follow, this); },
    _anim(e) { if (this._ll) L.DomUtil.setTransform(this._c, map._latLngToNewLayerPoint(this._ll, e.zoom, e.center), map.getZoomScale(e.zoom, this._z)); },
    _follow() { this._anim({ zoom: map.getZoom(), center: map.getCenter() }); },
    _reset(light) { if (map._animatingZoom) return; light = light === true; const s = map.getSize(), dpr = window.devicePixelRatio || 1; this._ll = map.containerPointToLatLng([0, 0]); this._z = map.getZoom(); L.DomUtil.setPosition(this._c, map.containerPointToLayerPoint([0, 0]));
      this._c.width = s.x * dpr; this._c.height = s.y * dpr; this._c.style.width = s.x + "px"; this._c.style.height = s.y + "px";
      const x = this._c.getContext("2d"); x.setTransform(dpr, 0, 0, dpr, 0, 0); HM.draw(x, s, light); }
  });
  // scala dei livelli a destra: il livello scelto, il livello in uso, i livelli della mappa pronta; il nome del livello compare per un attimo quando cambia
  let lastLvShown = 0, lvFlash = 0;
  function levelUI(L) {
    const key = lvKey(), lock = st.L[key], Ls = selLevel(), R = st.res, view = key == "view";
    [...$("levels").children].forEach(b => { const l = +b.dataset.l; b.classList.toggle("on", l == lock); b.classList.toggle("cur", l == Ls); b.classList.toggle("has", !!R && l >= R.Lmin && l <= R.Lsel); b.classList.toggle("fine", !!R && l > 0 && l < R.Lmin); b.classList.toggle("zone", !!R && !!st.sel && l == st.sel.L); });
    const small = view && H.lv(Ls).dist / mpp() < 3, t = `${view ? "Caselle" : "Zona"} L${Ls}, ${H.lv(Ls).area}: ${H.lv(Ls).example.toLowerCase()}` + (small ? ". Troppo piccole a questo zoom: avvicinati, o scegli un livello più alto" : "");
    if ($("lvinfo").textContent != t) { $("lvinfo").textContent = t; const k = key + Ls + small; if (lastLvShown && lastLvShown != k) { $("lvinfo").classList.add("flash"); clearTimeout(lvFlash); lvFlash = setTimeout(() => $("lvinfo").classList.remove("flash"), small ? 3000 : 1400); } lastLvShown = k; }
  }
  HM.levelUI = levelUI;

  // ---------------------------------------------------------------- clic: scelta zona, percorso, informazioni
  // griglia nascosta: la casella del livello in vista con centro sotto il mouse (come se la griglia fosse ricostruita li'), e il contorno dei suoi 25 figli
  function tplAt(lat, lng) { const L = zoneLevel(), o = H.origin(); H.setOrigin(lat, lng); const hex = H.corners(L, 0, 0), segs = [];
    if (L > 1) for (const [q, r] of H.children(0, 0)) { const cs = H.corners(L - 1, q, r); for (let e = 0; e < 6; e++) { const [dq, dr] = H.EDGE_NB[e], [pq, pr] = H.parent(q + dq, r + dr); if (pq || pr) segs.push([cs[e], cs[(e + 1) % 6]]); } }
    H.setOrigin(o[0], o[1]); return { L, hex, segs }; }
  // ---- MODALITA' DEL CURSORE (v0.24): Esplora (mano), Cartografo (penna), Ispeziona (lente). Trascinare, rotella, Ctrl, Shift e clic destro sono uguali in tutte
  const touch = matchMedia("(hover: none)").matches, modeNow = () => st.hand || st.drag ? "explore" : st.mode;
  const updTpl = () => { const at = st.pin || (touch ? map.getCenter() : st.mouse), on = modeNow() == "carto" || (st.pin && st.pin.zone); st.tpl = on && !st.gridOn && at && !st.trip.pts.length ? tplAt(at.lat, at.lng) : null; };
  // la casella disegnata sotto un punto, al livello mostrato (null fuori dai dati)
  function cellAt(lat, lng) { const R = st.res; if (!R || st.step != 7) return null; const L = curLevel(), [q, r] = H.fromLatLng(L, lat, lng), k = H.key(q, r); let lvd = R.lv[L];
    if (L < R.Lmin) { const [a, b] = H.ancestor(L, q, r, 4), d = (R.detail || {})[H.id(4, a, b)]; lvd = d && d.lv[L]; } const i = lvd && lvd.idx.get(k); return i === undefined ? null : { L, h: lvd.hexes[i] }; }
  // sotto il rilievo la quota e' quella della casella piu' fine del motore
  function elevOf(L, h) { const R = st.res; if (L >= R.Lmin) return h.elev; const [q, r] = H.ancestor(L, h.q, h.r, R.Lmin), i = R.lv[R.Lmin].idx.get(H.key(q, r)); return i === undefined ? null : R.lv[R.Lmin].hexes[i].elev; }
  function updHover() { const was = st.hover && st.hover.h; st.hover = null; if (modeNow() == "inspect" && st.mouse && !st.pin && !st.trip.pts.length) { const c = cellAt(st.mouse.lat, st.mouse.lng); if (c) { const e = elevOf(c.L, c.h), s = HM.settle(c.h, c.L);
      st.hover = { ...c, at: H.center(c.L, c.h.q, c.h.r), text: (s ? (s == 2 ? "Città" : "Villaggio") + (c.h.name ? " " + c.h.name : "") + ", " : "") + COV[isWater(c.h) ? 7 : c.h.cov][0] + (e == null || isWater(c.h) ? "" : ` · ${fmt(e)} m`) }; } }
    return was !== (st.hover && st.hover.h); }
  const MODES = { explore: "Esplora", carto: "Cartografo", inspect: "Ispeziona" };
  let hintT = 0; function modeHint(t) { const el = $("modehint"); el.textContent = t; el.hidden = false; clearTimeout(hintT); hintT = setTimeout(() => el.hidden = true, 2600); }
  function modeUI() { const m = modeNow(); for (const k in MODES) { document.body.classList.toggle("m-" + k, k == m); const b = $("modes").querySelector(`[data-m=${k}]`); b.classList.toggle("on", k == st.mode); b.setAttribute("aria-checked", k == st.mode); }
    const b = $("modes").querySelector("[data-m=inspect]"); b.setAttribute("aria-disabled", !st.res); b.title = st.res ? "Ispeziona (3): leggi le caselle della mappa" : "Prima ricostruisci una zona"; }
  function setMode(m) { if (m == "inspect" && !st.res) { modeHint("Prima ricostruisci una zona"); return; } st.mode = m; if (st.gen) st.gen.modeSet = true; $("modehint").hidden = true; map.closePopup(); modeUI(); updTpl(); updHover(); levelChanged(); }
  [...$("modes").querySelectorAll("button")].forEach(b => b.onclick = () => { setMode(b.dataset.m); b.blur(); });
  const typing = e => e.target.closest && e.target.closest("input,select,textarea,button,summary,dialog,[contenteditable]");
  // un clic col mouse non lascia il fuoco sul pulsante: altrimenti la barra spaziatrice lo ripreme invece di dare la mano (da tastiera il fuoco resta)
  document.addEventListener("click", e => { const b = e.detail > 0 && e.target.closest && e.target.closest("button"); if (b) b.blur(); });
  const hand = on => { if (!!st.hand == on) return; st.hand = on; modeUI(); updTpl(); updHover(); reqRedraw(); };
  // trascinare la mappa e' come tenere la barra spaziatrice: mano finche' si trascina, poi torna lo strumento scelto
  const dragHand = on => { if (!!st.drag == on) return; st.drag = on; modeUI(); updTpl(); updHover(); reqRedraw(); };
  map.on("dragstart", () => dragHand(true)); map.on("dragend", () => dragHand(false));
  document.addEventListener("keydown", e => { if (e.ctrlKey || e.altKey || e.metaKey || $("howto").open) return;
    if (e.key == "Escape") { if (typing(e) && e.target.tagName != "BUTTON") return; if (!$("ctx").hidden) $("ctx").hidden = true; else if (st.pin) map.closePopup(); else if (!$("debug").hidden) $("debug").hidden = true; else setMode("explore"); return; }
    if (typing(e) && (e.target.tagName != "BUTTON" || e.key == " " || e.key == "Enter")) return; if (e.key == " ") { e.preventDefault(); hand(true); return; } const m = { 1: "explore", 2: "carto", 3: "inspect" }[e.key]; if (m) setMode(m); });
  document.addEventListener("keyup", e => { if (e.key == " ") hand(false); }); addEventListener("blur", () => hand(false));
  map.on("mousemove", e => { st.mouse = e.latlng; const m = modeNow(); if (m == "carto") { if (!st.gridOn) { updTpl(); reqRedraw(); } } else if (m == "inspect" && updHover()) reqRedraw(); });
  map.getContainer().addEventListener("mouseleave", () => { st.mouse = null; if ((st.tpl && !st.pin) || st.hover) { updTpl(); st.hover = null; reqRedraw(); } });
  // Shift + rotella: cambia il livello delle caselle senza muovere la camera (se il livello sarebbe illeggibile, la camera si avvicina)
  // Ctrl + rotella: salto di zoom, ogni scatto porta allo zoom del livello successivo. La rotella da sola: zoom libero
  // Ctrl + rotella (v0.23). Due difetti corretti: 1) a L10 lo zoom era gia' quello giusto e Leaflet, arrotondando lo zoom ma non il centro, spostava la
  // mappa di lato; 2) col mouse sopra pannello, legenda o scala ingrandiva la pagina del browser. Ora vale su tutta la pagina e il centro si calcola sullo
  // zoom arrotondato. Gli scatti dati mentre lo zoom si muove non si perdono: spostano la meta, raggiunta appena l'animazione finisce
  let lastLv = 0, ctlL = 0, ctlD = 0, ctlAt = null;
  const zoomForLevel = (Lt, px) => map.getZoom() - Math.log2(H.lv(Lt).dist / (px * mpp())), snapZoom = z => { const s = map.options.zoomSnap; return Math.max(map.getMinZoom(), Math.min(map.getMaxZoom(), Math.round(z / s) * s)); };
  function ctlZoom() { if (!ctlAt || map._animatingZoom) return; const s = map.getSize(), at = ctlAt, z = snapZoom(zoomForLevel(ctlL, 0.76 * Math.min(s.x, s.y) / 1.16)); ctlAt = null; if ((map.getZoom() - z) * ctlD > 0) map.setZoomAround(at, z); }
  map.on("zoomend", () => setTimeout(ctlZoom, 0));
  document.addEventListener("wheel", e => { const onMap = map.getContainer().contains(e.target); if (!e.ctrlKey && !(e.shiftKey && onMap)) return; e.preventDefault(); e.stopImmediatePropagation();
    const v = e.deltaY || (e.ctrlKey ? 0 : e.deltaX); if (!v) return; const now = performance.now(); if (now - lastLv < (e.ctrlKey ? 90 : 160)) return; lastLv = now; const d = v > 0 ? 1 : -1;
    if (e.ctrlKey) { if (st.gen) st.gen.moved = true; ctlD = d; ctlL = Math.max(1, Math.min(10, (map._animatingZoom ? ctlL : autoLevel()) + d)); ctlAt = onMap ? map.mouseEventToContainerPoint(e) : map.getSize().divideBy(2); ctlZoom(); return; }
    setL(Math.max(1, Math.min(10, selLevel() + d))); }, { capture: true, passive: false }); // Shift + rotella: solo L, la camera non si muove
  // inquadra una casella intera: riempie lo schermo al 90% (5% di margine per lato), avvicinandosi o allontanandosi.
  // Cosi' cambiare livello mostra subito quanto e' grande una casella di quel livello
  function fitCell(Lt, lat, lng, animate) { const s = map.getSize(), b = cellBounds(Lt, lat, lng);
    map.once("moveend", levelChanged); map.fitBounds(b, { padding: [s.x * 0.05, s.y * 0.05], maxZoom: map.getMaxZoom(), animate }); }
  // doppio clic: solo in Cartografo, scorciatoia di clic + «Ricostruisci». Altrove non fa niente: non si perde una mappa per sbaglio
  map.doubleClickZoom.disable();
  const aim = e => touch ? map.getCenter() : e.latlng; // sul telefono la sagoma sta al centro dello schermo e si muove la mappa sotto
  map.on("dblclick", e => { if (modeNow() != "carto" || st.trip.pts.length) return; const p = st.pin && touch ? st.pin : aim(e); map.closePopup(); rebuild(p.lat, p.lng, zoneLevel()); });
  map.on("click", e => {
    const { lat, lng } = e.latlng, m = modeNow();
    if (st.trip.pts.length) { tripClick(lat, lng); return; }
    // clic fuori con la scheda aperta: si chiude e basta (click away)
    if (st.pin || performance.now() - (st.pinClosed || 0) < 250) { map.closePopup(); return; }
    if (m == "carto") { const p = aim(e); info(p.lat, p.lng); } else if (m == "inspect" && cellAt(lat, lng)) info(lat, lng);
  });
  // la sagoma si ferma sul punto cliccato finche' la scheda e' aperta: si vede su cosa si sta lavorando
  map.on("popupclose", () => { st.pin = null; st.pinClosed = performance.now(); updTpl(); updHover(); reqRedraw(); });

  // ---------------------------------------------------------------- griglia di gioco: centro scelto
  function setGridOrigin(lat, lng, Lz) { // Lz: livello della zona da selezionare (0:0 centrata sul punto), 0 = nessuna
    H.setOrigin(lat, lng); HM.clearGeo();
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
  function newZone() { st.res = null; st.route = null; st.hover = null; if (st.mode == "inspect") st.mode = "explore"; modeUI(); $("regen").classList.remove("dirty"); setTimeout(selInfo, 0); if (st.overlay) { map.removeLayer(st.overlay); st.overlay = null; } $("result").hidden = $("resbar").hidden = $("diary").hidden = true; $("routeinfo").textContent = ""; legend(); redraw(); }
  $("discard").onclick = () => { cancelGen(); newZone(); st.sel = null; selInfo(); updHash(); redraw(); log("Mappa scartata."); };
  // ---------------------------------------------------------------- Ricostruisci: la zona ha la taglia del livello L scelto (minimo L4), centrata sul punto
  function openPanel() { document.body.classList.remove("nopanel"); $("paneltab").textContent = "‹"; setTimeout(() => map.invalidateSize(), 250); }
  function rebuild(lat, lng, Lz) {
    Lz = Lz || zoneLevel(); cancelGen(); setGridOrigin(lat, lng, Lz);
    setInMode("base"); openPanel(); startGen();
  }
  function selInfo() {
    $("hint").hidden = !!st.sel; if (!st.gen) { const b = $("go"); b.hidden = !!st.res; b.disabled = !st.sel; b.textContent = st.sel ? "Ricostruisci la zona" : "Passa a Cartografo per scegliere la zona"; b.disabled = false; }
    if (!st.sel) { $("selinfo").textContent = ""; return; }
    const l = H.lv(st.sel.L);
    $("selinfo").innerHTML = `<b>Zona ${H.id(st.sel.L, st.sel.q, st.sel.r)}</b> · ${l.area} <span class="muted small">(${l.example})</span><div id="status" class="note"></div>`;
  }
  // la scheda: in Ispeziona dice cosa c'e' nella casella; in Cartografo (e per un luogo cercato) propone di ricostruire li'
  function info(lat, lng, name) {
    const zone = !!name || modeNow() == "carto", c = zone ? null : cellAt(lat, lng); let html = "";
    if (c) { const { L, h } = c, tot = h.n || 1, top = [...h.cnt].map((v, k) => [v / tot, k]).filter(v => v[0] >= 0.03).sort((a, b) => b[0] - a[0]).slice(0, 4), e = elevOf(L, h), own = L >= st.res.Lmin;
      html = `<b>${H.id(L, h.q, h.r)}</b> · ${H.lv(L).area}<br>` + (own ? `<span class="muted">Terreno</span> <b>${TER[h.ter][0]}</b>, quota media ${fmt(h.elev)} m, pendenza media ${fmt(h.slope)}%<br>` : e == null ? "" : `<span class="muted">Terreno</span> quota ${fmt(e)} m (dalla casella L${st.res.Lmin})<br>`) + `<span class="muted">Copertura</span><br>` +
        top.map(([f, k]) => `<i class="sw" style="background:${COV[k][1]}"></i>${COV[k][0]} ${fmt(f * 100)}% <span class="muted">(${USE[k]})</span>`).join("<br>");
      if (own) html += `<br><span class="muted">Elementi</span> ` + (h.road ? ROADN[h.road] : "nessuno") + `<br>Marcia: <b>${PACE[h.pace][0]}</b>` + `<br>Fiume: ${h.riv >= 10 ? `bacino ${fmt(h.riv)} km²${h.nav ? ", navigabile" : ""}` : "nessuno"}` +
        `<br>Abitanti nei centri: ${h.pop ? `~${fmt(h.pop)}${h.name ? " · " + esc(h.name) : ""}${h.town ? " (città)" : ""}` : "nessun centro (case sparse non contate)"}` + (h.rel ? `<br><span class="muted small">Valori dalla media delle 25 caselle sotto.</span>` : ""); }
    const Lz = zoneLevel(); if (!c) html = `<b>Zona L${Lz}</b> · ${H.lv(Lz).area}<br>${H.lv(Lz).example}`;
    html += `<br><span class="muted small">${fmt(lat, 5)}, ${fmt(lng, 5)}</span>` +
      (zone ? `<button data-rebuild="${lat},${lng}" title="Ricostruisce la casella L${Lz} centrata su questo punto">${st.res ? "Ricostruisci e scarta la mappa attuale" : `Ricostruisci (L${Lz} · ${H.lv(Lz).area})`}</button>` : "") +
      `<button data-trip="${lat},${lng}" data-name="${esc(name || "")}">${st.trip.pts.length ? "Aggiungi all'itinerario" : "Indicazioni da qui"}</button>`;
    if (name) html = `<b>${esc(name)}</b><br>` + html;
    L.popup({ maxWidth: 280 }).setLatLng([lat, lng]).setContent(html).openOn(map);
    st.pin = { lat, lng, zone }; st.hover = null; updTpl(); reqRedraw();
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
  const KN = [["town", "Distanza minima tra città (km)", "", 1], ["minTown", "Taglia minima di una città (ab)", "", 100],
    ["vil", "Abitanti medi per villaggio", "", 10], ["river", "Bacino per far nascere un corso d'acqua (km²)", "", 0.1], ["hand", "Umido: altezza massima sul fiume (m)", "", 0.5],
    ["fatica", "Scala della fatica (km)", "quanto pesa la salita nell'arrivare ai campi", 0.5], ["roads", "Moltiplicatore delle strade", "quota di collegamenti che diventano strade", 0.1]];
  $("knobs").innerHTML = KN.map(([k, l, h, stp]) => `<label for="k_${k}" title="${h}">${l}</label><input type="number" id="k_${k}" step="${stp}" value="${KNOBS[k]}">`).join("");
  $("kreset").onclick = () => KN.forEach(([k]) => $("k_" + k).value = KNOBS[k]);
  // dettaglio minimo: la zona e fino a 3 livelli sotto (piu' livelli = rilievo piu' fine = piu' lento)
  // ---------------------------------------------------------------- generazione e passaggio agli esagoni
  $("regen").onclick = () => { cancelGen(); startGen(); };
  // Inquadra la mappa: tutta la mappa calcolata, centrata, al livello piu' fine che li' si legge. Vai al centro: la casella centrale al livello piu' basso che ha dati
  const jump = (move, L) => { map.closePopup(); setStep(7); move(); st.L.view = 0; st.L.view = L || autoView(); if (st.mode == "carto") st.mode = "inspect"; modeUI(); levelChanged(); };
  $("goto").onclick = () => { const R = st.res; if (!R) return; const c = H.center(R.Lsel, R.sel.q, R.sel.r), s = map.getSize(); jump(() => map.fitBounds(cellBounds(R.Lsel, c[0], c[1]), { paddingTopLeft: [20, Math.min(130, s.y * .15)], paddingBottomRight: [Math.min(90, s.x * .1), 20], animate: false })); };
  $("gocentre").onclick = () => { const R = st.res; if (!R) return; const d = R.detail && R.detail[R.centre], L = d ? Math.max(1, st.plan.Lbot - st.plan.nFine) : R.Lmin, c = H.center(st.sel.L, st.sel.q, st.sel.r); jump(() => map.setView(c, snapZoom(zoomForLevel(L, 90)), { animate: false }), L); st.mouse = map.getCenter(); updHover(); redraw(); }; // la casella centrale resta evidenziata finche' non si muove il mouse
  const markDirty = e => { if (st.res && e.target.closest("#inmode,#m_base,#m_reg,#m_adv,#knobs,#nlev,#osm,#arch,#year,#kreset")) $("regen").classList.add("dirty"); };
  $("panel").addEventListener("input", markDirty); $("panel").addEventListener("change", markDirty); $("debug").addEventListener("input", markDirty); $("debug").addEventListener("change", markDirty); $("debug").addEventListener("click", e => { if (e.target.closest("#kreset")) markDirty(e); }); $("panel").addEventListener("click", e => { if (e.target.closest("#inmode button")) markDirty(e); });
  // ---------------------------------------------------------------- pannello Debug: tutto cio' che va ancora tarato. Si togliera' nella versione finale
  $("dbgbtn").onclick = () => { $("debug").hidden = !$("debug").hidden; debugInfo(); }; $("dbgclose").onclick = () => { $("debug").hidden = true; };
  const pick = (id, get, set) => { const bs = [...$(id).children], ui = () => bs.forEach(b => b.classList.toggle("on", b.dataset.v == get())); bs.forEach(b => b.onclick = () => { set(b.dataset.v); ui(); $("legend").dataset.h = ""; legend(); redraw(); }); ui(); };
  pick("dbgsrc", () => st.src, v => { st.src = v; applySource(st.res); debugInfo(); }); pick("dbgshade", () => st.shade ? "grigi" : "curve", v => { st.shade = v == "grigi"; });
  $("dbgfit").value = st.fit; $("dbgfit").oninput = e => { st.fit = +e.target.value; redraw(); }; $("dbgarm").value = st.yArm; $("dbgarm").oninput = e => { st.yArm = +e.target.value; redraw(); };
  // confronto A/B: cosa cambia sulla mappa pronta quando i livelli alti vengono dai figli
  function debugInfo() { const R = st.res, el = $("dbgcmp"); if (!R) { el.textContent = "Serve una mappa ricostruita: il cambio è immediato, senza ricalcolo."; return; }
    if (st.src != "figli") { el.textContent = "Ogni livello viene dal rilievo della sua area. Passa a «Media dei figli» per vedere quante caselle cambiano."; return; }
    el.innerHTML = R.cmp.length ? `<table><tr><th>L</th><th>dai figli</th><th>cambiano copertura</th><th>quota</th><th>pendenza</th></tr>${R.cmp.map(c => `<tr><td>${c.L}</td><td>${fmt(c.n)} di ${fmt(c.of)}</td><td>${fmt(c.cov)} (${fmt(c.cov / c.n * 100)}%)</td><td>±${fmt(c.elev, 1)} m</td><td>${c.slope > 0 ? "+" : ""}${fmt(c.slope, 1)} punti</td></tr>`).join("")}</table>` : "Nessuna casella cambia: un'area sola, i livelli alti sono già la somma dei figli."; }
  $("go").onclick = () => { if (!st.gen) { if (st.sel) startGen(); else setMode("carto"); return; } const kept = !!st.gen.res; cancelGen(); if (!kept) st.sel = null; selInfo(); redraw(); }; // Annulla toglie anche la sagoma della zona; se un'area e' gia' pronta, quella resta
  $("steps").innerHTML = STEPS.map((s, i) => `<button data-i="${i}" title="${s[0].slice(2)}" aria-label="Passo ${s[0]}"><span>${i + 1}</span></button>`).join("");
  [...$("steps").children].forEach(b => b.onclick = () => setStep(+b.dataset.i));
  function setStep(k) {
    st.step = k; [...$("steps").children].forEach((b, i) => { b.classList.toggle("on", i == k); b.classList.toggle("done", i < k); }); $("steps").style.setProperty("--k", k / (STEPS.length - 1));
    $("cap").innerHTML = `<b>${STEPS[k][0].slice(2)}</b>. ${STEPS[k][1]}`;
    if (st.overlay) { map.removeLayer(st.overlay); st.overlay = null; }
    if (st.res && k < 7) { const R = st.res, g = R.A.grid;
      if (!R.rasters[k]) R.rasters[k] = k == 6 ? mapRender() : rasterStep(k);
      const b = [[D.py2lat(g.py0 + R.S.H, g.z), D.px2lon(g.px0, g.z)], [D.py2lat(g.py0, g.z), D.px2lon(g.px0 + R.S.W, g.z)]];
      st.overlay = L.imageOverlay(R.rasters[k], b, { pane: "raster", opacity: k == 6 ? 1 : st.opacity, className: k == 6 ? "" : "pixelated" }).addTo(map); }
    $("viewopts").hidden = k != 7; legend(); redraw();
  }
  // legenda a strati: sfondo delle caselle (copertura, terreno, marcia o quota) + elementi disegnati sopra
  const ICON = () => { const m = HM.mono(), w = m ? "#111" : 0, bg = m ? '<rect width="24" height="12" fill="#fff"/>' : "", sv = b => `<svg width="24" height="12">${bg}${b}</svg>`, ln = (c, a) => sv(`<path d="M1 6H23" fill="none" stroke="${w || c}" ${a}/>`), wav = a => sv(`<path d="M1 6q2.75-5 5.5 0t5.5 0 5.5 0 5.5 0" fill="none" stroke="#111" ${a}/>`), tri = c => `<svg width="16" height="12">${m ? '<rect width="16" height="12" fill="#fff"/>' : ""}<path d="M3 1.5h10L8 10z" fill="${w || c}"/></svg>`, box = (vb, d, c) => `<svg width="20" height="18" viewBox="${vb}">${m ? '<rect x="-1.1" y="-1.1" width="2.2" height="2.2" fill="#fff"/>' : ""}<path d="${d}" fill="${w || c}"/></svg>`;
    return { nav: m ? wav('stroke-width="2.6"') : ln("#3d8fd6", 'stroke-width="2.2"'), river: m ? wav('stroke-width="1.1"') : ln("#3d8fd6", 'stroke-width="2.2" stroke-dasharray="5 3"'),
      main: m ? sv('<path d="M1 4.5H23M1 7.5H23" stroke="#111" stroke-width="1"/>') : sv('<path d="M1 6H23" stroke="#8a8a8a" stroke-width="3.4"/><path d="M1 6H23" stroke="#fff" stroke-width="2.2"/>'), path: m ? ln("", 'stroke-width="1.2" stroke-dasharray="3.5 2.5"') : sv('<path d="M1 6H23" stroke="#8a8a8a" stroke-width="3" stroke-dasharray="4 4"/><path d="M1 6H23" stroke="#fff" stroke-width="1.8" stroke-dasharray="4 4"/>'),
      acc: ln("#9b2d1f", 'stroke-width="2" stroke-dasharray="3 3"'), cliff: ln("#9b2d1f", 'stroke-width="3"'), cur: tri("#1f5fae"), curs: tri("#9b2d1f"), contour: sv(`<path d="M1 9C6 1 12 11 23 3" fill="none" stroke="${m ? "#777" : "#6b4a2a"}" stroke-width="1"/>`),
      town: box("-1.1 -1.1 2.2 1.8", "M-.9 .55V-.05L-.62-.34-.34-.05V-.5L0-.98 .34-.5V-.05L.62-.34 .9-.05V.55z", "#8e1f17"), vil: box("-1.1 -1 2.2 1.9", "M-.6 .72V-.08L0-.78 .6-.08V.72z", "#6e2a2a") }; };
  function legend() {
    if (!st.res) { $("legend").hidden = true; return; }
    const k = st.step, sw = (c, n) => `<span><i style="background:${c}"></i>${n}</span>`, IC = ICON(), ic = (i, n) => `<span>${IC[i]} ${n}</span>`;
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
      else if (st.style == "B" && HM.mono()) { title = st.shade ? "Il grigio dice la quota, la forma la copertura" : "Bianco e nero: conta solo la forma"; base = (st.shade ? [0, 250, 500, 1000, 1700, 2500].map(e => sw(HM.greyOf(e), fmt(e) + " m")) : []).concat([7, 1, 2, 3, 4, 5, 8].map(k => `<span><img src="${glyphURL(k)}" width="22" height="22" alt=""> ${COV[k][0]}</span>`)); }
      else if (st.style == "B") { title = "Il colore dice la quota, pallino o icona la copertura"; base = [0, 250, 500, 800, 1200, 1800].map(e => sw(rgb(hypso(e)), e ? fmt(e) + " m" : "0 m")).concat([7, 1, 2, 3, 4, 5, 8].map(k => `<span>${k == 7 ? "" : `<i style="background:${COV[k][1]};border-radius:50%" title="pallino quando le caselle sono piccole"></i>`}<img src="${glyphURL(k)}" width="20" height="20" alt=""> ${COV[k][0]}</span>`)); }
      else { title = "Il colore dice la copertura"; const present = new Set(); for (const h of st.res.lv[resLevel()].hexes) present.add(h.cov); if (present.has(9)) present.add(7); present.delete(9); present.delete(0); base = COV.map((c, i) => present.has(i) ? sw(c[1], c[0]) : "").filter(Boolean); }
      // elementi per categoria, con un titoletto: Acque, Vie, Pendenza, Insediamenti (nessun nome ripetuto tra titolo e voce)
      const grp = (t, items) => items.length ? `<span class="lgc"><em>${t}</em>${items.join("")}</span>` : "";
      const el = [st.show.rivers ? grp("Acque", [ic("nav", "Fiume"), ic("river", "Fiumiciattolo")]) : "",
        st.show.roads ? grp("Vie", [ic("main", "Strada")].concat(st.show.paths ? [ic("path", "Sentiero")] : [])) : "",
        st.show.slope && st.view == "cov" ? grp("Pendenza", [ic("cliff", "Ostacolo"), ic("acc", "Intralcio")]) : "",
        st.show.rivers || (st.show.slope && st.view == "cov") ? grp("Verso della discesa", [`<span>${HM.mono() ? IC.cur : (st.show.rivers ? IC.cur : "") + (st.show.slope && st.view == "cov" ? IC.curs : "")} Corrente</span>`]) : "",
        st.show.contour && !(HM.mono() && st.shade) && st.view == "cov" && st.style == "B" && curLevel() >= st.res.Lmin ? grp("Quota", [ic("contour", `Curva di livello, ogni ${fmt(contourStep(st.res.lv[resLevel()]))} m`)]) : "",
        st.show.towns ? grp("Insediamenti", [ic("town", "Città"), ic("vil", "Villaggio")]) : ""].filter(Boolean);
      html = `<div class="lg"><b>${title}</b>${base.join("")}</div>${el.length ? `<div class="lg"><b>Elementi</b>${el.join("")}</div>` : ""}`;
    }
    $("legend").hidden = false; if ($("legend").dataset.h !== html) { $("legend").innerHTML = html; $("legend").dataset.h = html; }
  }
  function summary() {
    const R = st.res.main, top = R.lv[R.Lsel].hexes[0], S = R.S, km2 = top.n * S.ckm, tot = top.n || 1;
    $("bars").innerHTML = [...top.cnt].map((v, i) => [v, i]).filter(e => e[0] > 0).map(([v, i]) => `<div class="bar"><span>${COV[i][0]}</span><span style="width:${Math.max(0.5, v / tot * 100)}%;background:${COV[i][1]}"></span><span>${fmt(v / tot * 100, 1)}%</span></div>`).join("");
    const pix = R.lv[R.Lmin].pix, inside = n => pix[n.r * S.W + n.c] >= 0, nodes = S.nodes.filter(inside), t = nodes.filter(n => n.cls == "town"), des = S.deserted.filter(inside);
    $("info").textContent = `${H.lv(R.Lsel).area}, circa ${R.T.d * km2 >= 1 ? fmt(R.T.d * km2) : "meno di 1"} abitanti, terra aperta obiettivo ${fmt(S.qa * 100)}%. Nella zona: ${t.length} città${t.some(n => n.name) ? " (" + t.filter(n => n.name).slice(0, 8).map(n => n.name).join(", ") + (t.filter(n => n.name).length > 8 ? "…" : "") + ")" : ""}, ${nodes.length - t.length} villaggi e frazioni${des.length ? `, ${des.length} abbandonati` : ""}. Strade: ${S.roadStats.roads} collegamenti su ${S.roadStats.edges}, ${S.roadStats.giri} giri del ciclo. Esagoni da L${st.res.Lmin} a L${st.res.Lsel}.`;
  }
  // tavolozza: Naturale, Classica, Seppia. La seppia vale per tutta la carta (sfondo, caselle, linee): stile di stampa
  $("pal").onchange = applyPal;
  // bracci della Y: tolti dal pannello (v0.21), andranno nella finestra di debug; intanto da console: __hexmaps.st.yArm = 0.3
  $("legend").onclick = () => $("legend").classList.toggle("open"); // sul telefono la legenda si apre e si chiude
  $("opacity").oninput = e => { st.opacity = +e.target.value; if (st.overlay) st.overlay.setOpacity(st.opacity); redraw(); };
  // una domanda sola: cosa dice il colore. Quota (colore = quota, pallino o icona = copertura), Coperture (colore = copertura, niente icone),
  // viste tecniche Pendenza e Marcia. Internamente: style A/B e view restano quelli del disegno
  const COLORS = { elev: ["B", "cov"], cov: ["A", "cov"], slope: ["A", "ter"], pace: ["A", "pace"] };
  function setColor(k) { st.color = k; [st.style, st.view] = COLORS[k];
    document.querySelectorAll("[data-c]").forEach(b => b.classList.toggle("on", b.dataset.c == k)); $("legend").dataset.h = ""; legend(); redraw(); }
  document.querySelectorAll("[data-c]").forEach(b => b.onclick = () => setColor(b.dataset.c));
  // linee e segni: chip accesi o spenti
  [...$("lines").children].forEach(b => { b.classList.toggle("on", !!st.show[b.dataset.k]); b.onclick = () => { const k = b.dataset.k; st.show[k] = !st.show[k]; b.classList.toggle("on", st.show[k]);
    if (st.res) { delete st.res.rasters[6]; if (k == "paths") delete st.res.rasters[5]; if (st.step == 5 || st.step == 6) setStep(st.step); } $("legend").dataset.h = ""; redraw(); }; });

  // tavolozza: Naturale, Classica, Seppia. La seppia vale per tutta la carta (sfondo, caselle, linee): stile di stampa
  function applyPal() { const name = $("pal").value; st.sepia = name == "seppia"; document.body.classList.toggle("sepia", st.sepia); document.body.classList.toggle("mono", name == "mono"); setPalette(name, st.dark); $("legend").dataset.h = ""; legend(); redraw(); }

  // il dettaglio fine (generate.js) si rimanda dopo ogni movimento della mappa e dopo ogni cambio di livello
  map.on("moveend zoomend", () => { scheduleDetail(); if (st.tpl || touch) { updTpl(); reqRedraw(); } });
  function levelChanged() { updTpl(); updHover(); redraw(); scheduleDetail(); }
  document.addEventListener("click", e => { let b = e.target.closest("[data-rebuild]"); if (b) { const [la, lo] = b.dataset.rebuild.split(",").map(Number); map.closePopup(); rebuild(la, lo, zoneLevel()); return; }
    b = e.target.closest("[data-trip]"); if (b) { const [la, lo] = b.dataset.trip.split(",").map(Number), nm = b.dataset.name || undefined; map.closePopup(); if (st.trip.pts.length) tripAdd(la, lo, nm); else tripStart(la, lo, nm); } });

  // ---------------------------------------------------------------- viaggio, nella barra di ricerca (come Google Maps)
  function tripUI() { const pts = st.trip.pts, on = pts.length > 0; $("tripbox").hidden = !on; document.body.classList.toggle("trip", on); $("results").hidden = true;
    map.getContainer().style.cursor = on ? "crosshair" : ""; st.hover = null; updTpl();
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

  // stato iniziale
  const VERSION = "0.25"; $("ver").textContent = "v" + VERSION; // una build = una versione (anche nel README e nel tag git)
  // link diretto: #centro=lat,lng&zona=L7:q:r
  { const h = location.hash, c = h.match(/centro=(-?[\d.]+),(-?[\d.]+)/), m = h.match(/zona=L(\d+):(-?\d+):(-?\d+)/);
    if (c) H.setOrigin(+c[1], +c[2]);
    if (m && +m[1] >= 2 && +m[1] <= 10) { st.L.zone = +m[1]; st.sel = { L: +m[1], q: +m[2], r: +m[3] };
      const cc = H.center(st.sel.L, st.sel.q, st.sel.r); map.setView(cc, st.sel.L == 6 ? 12 : st.sel.L == 7 ? 10 : 8); } }
  $("paneltab").textContent = document.body.classList.contains("nopanel") ? "›" : "‹";
  HM.hexLayer = new HexCanvas().addTo(map);
  modeUI(); if (!st.sel) { modeHint("Per ricostruire una zona passa a Cartografo" + (touch ? "" : " (tasto 2)")); clearTimeout(hintT); hintT = setTimeout(() => $("modehint").hidden = true, 7000); } applyPal(); setColor("elev"); selInfo(); legend(); redraw();
  if (st.sel) { setTimeout(startGen, 300); updHash(); } // un link con la zona la ricostruisce una volta; poi l'indirizzo torna pulito
  Object.assign(HM, { KN, setMode, debugInfo, fitCell, selInfo, summary, trip, updTpl, levelChanged, setStep, legend });
  window.__hexmaps = { st, map, setL, selLevel, zoneLevel, setStep, redraw, H, svgText, computeDetail, autoDetail, trip, mapRender, rebuild, setMode };
})();
