// HexMaps: interfaccia. Livelli, modalita' del cursore, rotella, clic e schede, pannello, Debug, avvio. L'elenco dei moduli e' nel README.
(function () {
  "use strict";
  const HM = window.HM, { H, D, $, fmt, esc, st, log, map, redraw, reqRedraw, mpp, autoLevel, autoView, selLevel, curLevel, resLevel, zoneLevel, lvKey, isWater, cellBounds, elevOf,
    COV, USE, TER, PACE, ROADN, setPalette, STEPS, rasterStep, mapRender, startGen, cancelGen, applySource, openBlock, svgText, trip, tripStart, tripAdd, tripClick, legend, legendNew } = HM;

  const VERSION = "0.32"; // una build = una versione: tools/build.py la riporta sugli indirizzi dei file e la controlla nel registro delle versioni e nel tag

  // ---------------------------------------------------------------- livelli
  $("levels").innerHTML = `<button class="lv" data-l="0" title="Livello automatico secondo lo zoom">A</button>` + H.LEVELS.map(l =>
    `<button class="lv" data-l="${l.L}" style="--k:${l.L}" title="L${l.L}: ${l.example}\nArea ${l.area}, lato a lato ${distTxt(l.dist)}">${l.L}</button>`).join("");
  function distTxt(m) { return m < 1000 ? fmt(m, m < 10 ? 1 : 0) + " m" : fmt(m / 1000, m < 1e4 ? 1 : 0) + " km"; }
  // DUE LIVELLI, UNO PER MESTIERE (v0.24): in Cartografo la scala dice la taglia della zona da ricostruire, con una mappa pronta dice quale livello si vede.
  // Ognuno ricorda il suo. Non muove mai la camera. «A» = segue lo zoom
  [...$("levels").children].forEach(b => b.onclick = () => setL(+b.dataset.l));
  $("gridtoggle").onclick = () => { st.gridOn = !st.gridOn; $("gridtoggle").classList.toggle("off", !st.gridOn); st.tpl = null; redraw(); };
  $("gridtoggle").classList.toggle("off", !st.gridOn);
  // la guida (COME-FUNZIONA.md) e' in js/guide.js, scritto da tools/build.py: si carica alla prima apertura
  $("how").onclick = () => { $("howto").showModal(); if (window.HM_GUIDE) return; const s = document.createElement("script"); s.src = "js/guide.js?v=" + VERSION; s.onload = () => { $("howto").querySelector(".doc").innerHTML = window.HM_GUIDE; }; s.onerror = () => { $("howto").querySelector(".doc").textContent = "Guida non disponibile: apri COME-FUNZIONA.md nel repo."; }; document.head.appendChild(s); };
  $("howclose").onclick = () => $("howto").close();
  $("howto").addEventListener("click", e => { if (e.target == $("howto")) $("howto").close(); });
  $("theme").onclick = () => { st.dark = !st.dark; document.documentElement.dataset.theme = st.dark ? "dark" : "light"; applyPal(); };
  // opacita' dello sfondo: a zero resta solo il fondo del tema (nero o bianco) e la mappa storica
  const setBgOp = v => { st.bgOpacity = v; map.getPane("tilePane").style.opacity = v; $("bgop").value = v; };
  $("bgop").oninput = e => setBgOp(+e.target.value); setBgOp(1);
  // il pannello scorre e la mappa cambia larghezza: si rimisura quando la misura vera smette di cambiare, non dopo un tempo fisso (a pagina occupata lo scorrimento finisce tardi)
  { let t = 0; new ResizeObserver(() => { clearTimeout(t); t = setTimeout(() => map.invalidateSize(), 60); }).observe(map.getContainer()); }
  $("paneltab").onclick = () => { document.body.classList.toggle("nopanel"); $("paneltab").textContent = document.body.classList.contains("nopanel") ? "›" : "‹"; };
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
    const small = view && (H.lv(Ls).dist / mpp() < 3 || st.tooMany), t = `${view ? "Caselle" : "Zona"} L${Ls}, ${H.lv(Ls).area}: ${H.lv(Ls).example.toLowerCase()}` + (small ? ". Troppo piccole a questo zoom: avvicinati, o scegli un livello più alto" : "");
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
    if (L < R.Lmin) { const [a, b] = H.ancestor(L, q, r, 4); lvd = openBlock(R, a, b, L); } const i = lvd ? lvd.idx.get(k) : undefined; return i === undefined ? null : { L, h: lvd.hexes[i] }; }
  function updHover() { const was = st.hover && st.hover.h; st.hover = null; if (modeNow() == "inspect" && st.mouse && !st.pin && !st.trip.pts.length) { const c = cellAt(st.mouse.lat, st.mouse.lng); if (c) { const e = elevOf(c.L, c.h), s = HM.settle(c.h, c.L);
      st.hover = { ...c, at: H.center(c.L, c.h.q, c.h.r), text: (s ? (s == 2 ? "Città" : "Villaggio") + (c.h.name ? " " + c.h.name : "") + ", " : "") + COV[isWater(c.h) ? (c.h.cnt[9] > c.h.cnt[7] ? 9 : 7) : c.h.cov][0] + (e == null || isWater(c.h) ? "" : ` · ${fmt(e)} m`) }; } }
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
  function openPanel() { document.body.classList.remove("nopanel"); $("paneltab").textContent = "‹"; }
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
      if (own) html += `<br><span class="muted">Elementi</span> ` + (h.road ? ROADN[h.road] : "nessuno") + `<br>Marcia: <b>${PACE[h.pace][0]}</b>` + `<br>Fiume: ${h.riv >= 10 ? `portata media ~${fmt(HexClimate.cubicMetres(h.riv), HexClimate.cubicMetres(h.riv) < 10 ? 1 : 0)} m³/s${h.nav ? ", navigabile" : ""}` : "nessuno"}` +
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
  // ---------------------------------------------------------------- generazione e passaggio agli esagoni
  $("regen").onclick = () => { cancelGen(); startGen(); };
  // Inquadra la mappa: tutta la mappa calcolata, centrata, al livello piu' fine che li' si legge. Vai al centro: la casella centrale al livello piu' basso che ha dati
  const jump = (move, L) => { map.closePopup(); setStep(7); move(); st.L.view = 0; st.L.view = L || autoView(); if (st.mode == "carto") st.mode = "inspect"; modeUI(); levelChanged(); };
  $("goto").onclick = () => { const R = st.res; if (!R) return; const c = H.center(R.Lsel, R.sel.q, R.sel.r), s = map.getSize(); jump(() => map.fitBounds(cellBounds(R.Lsel, c[0], c[1]), { paddingTopLeft: [20, Math.min(130, s.y * .15)], paddingBottomRight: [Math.min(90, s.x * .1), 20], animate: false })); };
  $("gocentre").onclick = () => { const R = st.res; if (!R) return; const L = R.fill ? 1 : R.Lmin, c = H.center(st.sel.L, st.sel.q, st.sel.r); jump(() => map.setView(c, snapZoom(zoomForLevel(L, 90)), { animate: false }), L); st.mouse = map.getCenter(); updHover(); redraw(); }; // la casella centrale resta evidenziata finche' non si muove il mouse
  const markDirty = e => { if (st.res && e.target.closest("#inmode,#m_base,#m_reg,#m_adv,#knobs,#osm,#arch,#year,#kreset")) $("regen").classList.add("dirty"); };
  $("panel").addEventListener("input", markDirty); $("panel").addEventListener("change", markDirty); $("debug").addEventListener("input", markDirty); $("debug").addEventListener("change", markDirty); $("debug").addEventListener("click", e => { if (e.target.closest("#kreset")) markDirty(e); }); $("panel").addEventListener("click", e => { if (e.target.closest("#inmode button")) markDirty(e); });
  // ---------------------------------------------------------------- pannello Debug: tutto cio' che va ancora tarato. Si togliera' nella versione finale
  $("dbgbtn").onclick = () => { $("debug").hidden = !$("debug").hidden; debugInfo(); }; $("dbgclose").onclick = () => { $("debug").hidden = true; };
  const pick = (id, get, set) => { const bs = [...$(id).children], ui = () => bs.forEach(b => b.classList.toggle("on", b.dataset.v == get())); bs.forEach(b => b.onclick = () => { set(b.dataset.v); ui(); legendNew(); redraw(); }); ui(); };
  pick("dbgsrc", () => st.src, v => { st.src = v; applySource(st.res); debugInfo(); });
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
  function summary() {
    const R = st.res.main, top = R.lv[R.Lsel].hexes[0], S = R.S, tot = top.n || 1, km2 = (tot - top.cnt[7] - top.cnt[9]) * S.ckm; // la densita' e' per km² di terra: l'acqua non conta
    $("bars").innerHTML = [...top.cnt].map((v, i) => [v, i]).filter(e => e[0] > 0).map(([v, i]) => `<div class="bar"><span>${COV[i][0]}</span><span style="width:${Math.max(0.5, v / tot * 100)}%;background:${COV[i][1]}"></span><span>${fmt(v / tot * 100, 1)}%</span></div>`).join("");
    const pix = R.lv[R.Lmin].pix, inside = n => pix[n.r * S.W + n.c] >= 0, nodes = S.nodes.filter(inside), t = nodes.filter(n => n.cls == "town");
    $("info").textContent = `${H.lv(R.Lsel).area}, circa ${R.T.d * km2 >= 1 ? fmt(R.T.d * km2) : "meno di 1"} abitanti, terra aperta obiettivo ${fmt(S.qa * 100)}%. Nella zona: ${t.length} città${t.some(n => n.name) ? " (" + t.filter(n => n.name).slice(0, 8).map(n => n.name).join(", ") + (t.filter(n => n.name).length > 8 ? "…" : "") + ")" : ""}, ${nodes.length - t.length} villaggi e frazioni. Strade: ${S.roadStats.roads} collegamenti su ${S.roadStats.edges}, ${S.roadStats.giri} giri del ciclo. Esagoni da L${st.res.Lmin} a L${st.res.Lsel}.`;
  }
  $("pal").onchange = applyPal;
  $("opacity").oninput = e => { st.opacity = +e.target.value; if (st.overlay) st.overlay.setOpacity(st.opacity); redraw(); };
  // una domanda sola: cosa dice il colore. Quota (con i simboli delle coperture), Coperture, e le viste tecniche Pendenza e Marcia
  function setColor(k) { st.color = k; document.querySelectorAll("[data-c]").forEach(b => b.classList.toggle("on", b.dataset.c == k)); legendNew(); redraw(); }
  document.querySelectorAll("[data-c]").forEach(b => b.onclick = () => setColor(b.dataset.c));
  // linee e segni: chip accesi o spenti
  [...$("lines").children].forEach(b => { b.classList.toggle("on", !!st.show[b.dataset.k]); b.onclick = () => { const k = b.dataset.k; st.show[k] = !st.show[k]; b.classList.toggle("on", st.show[k]);
    if (st.res) { delete st.res.rasters[6]; if (k == "paths") delete st.res.rasters[5]; if (st.step == 5 || st.step == 6) setStep(st.step); } legendNew(); redraw(); }; });

  // tavolozza: Naturale, Classica, Seppia. La seppia vale per tutta la carta (sfondo, caselle, linee): stile di stampa
  function applyPal() { const name = $("pal").value; st.sepia = name == "seppia"; document.body.classList.toggle("sepia", st.sepia); document.body.classList.toggle("mono", name == "mono"); setPalette(name, st.dark); legendNew(); redraw(); }

  map.on("moveend zoomend", () => { if (st.tpl || touch) { updTpl(); reqRedraw(); } });
  function levelChanged() { updTpl(); updHover(); redraw(); }
  document.addEventListener("click", e => { let b = e.target.closest("[data-rebuild]"); if (b) { const [la, lo] = b.dataset.rebuild.split(",").map(Number); map.closePopup(); rebuild(la, lo, zoneLevel()); return; }
    b = e.target.closest("[data-trip]"); if (b) { const [la, lo] = b.dataset.trip.split(",").map(Number), nm = b.dataset.name || undefined; map.closePopup(); if (st.trip.pts.length) tripAdd(la, lo, nm); else tripStart(la, lo, nm); } });

  // stato iniziale
  $("ver").textContent = "v" + VERSION;
  // link diretto: #centro=lat,lng&zona=L7:q:r
  { const h = location.hash, c = h.match(/centro=(-?[\d.]+),(-?[\d.]+)/), m = h.match(/zona=L(\d+):(-?\d+):(-?\d+)/);
    if (c) H.setOrigin(+c[1], +c[2]);
    if (m && +m[1] >= 2 && +m[1] <= 10) { st.L.zone = +m[1]; st.sel = { L: +m[1], q: +m[2], r: +m[3] };
      const cc = H.center(st.sel.L, st.sel.q, st.sel.r); map.setView(cc, st.sel.L == 6 ? 12 : st.sel.L == 7 ? 10 : 8); } }
  $("paneltab").textContent = document.body.classList.contains("nopanel") ? "›" : "‹";
  HM.hexLayer = new HexCanvas().addTo(map);
  modeUI(); if (!st.sel) { modeHint("Per ricostruire una zona passa a Cartografo" + (touch ? "" : " (tasto 2)")); clearTimeout(hintT); hintT = setTimeout(() => $("modehint").hidden = true, 7000); } applyPal(); setColor("elev"); selInfo(); legend(); redraw();
  if (st.sel) { setTimeout(startGen, 300); updHash(); } // un link con la zona la ricostruisce una volta; poi l'indirizzo torna pulito
  Object.assign(HM, { KN, setMode, debugInfo, fitCell, info, selInfo, summary, updTpl, levelChanged, setStep });
  window.__hexmaps = { st, map, setL, setStep, redraw, H, svgText, trip, rebuild, setMode }; // per le prove automatiche e la console
})();
