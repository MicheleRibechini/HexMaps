// HexMaps: cursore e camera. Scala dei livelli, modalita' (Esplora, Ricostruisci, Ispeziona), tastiera, rotella, clic, inquadrature.
(function () {
  "use strict";
  const HM = window.HM, { H, $, fmt, st, map, redraw, reqRedraw, mpp, autoLevel, autoView, selLevel, zoneLevel, picking, cellBounds } = HM;
  const { tripClick, cellAt, hoverText, info, rebuild, setStep } = HM, clampL = l => Math.max(1, Math.min(10, l));

  // ---------------------------------------------------------------- scala dei livelli
  // Un livello solo, in ogni modalita' (v0.36): dice quali caselle si vedono e quanto e' grande la zona da ricostruire. Non muove mai la camera.
  // «A» = segue lo zoom
  const distTxt = m => m < 1000 ? fmt(m, m < 10 ? 1 : 0) + " m" : fmt(m / 1000, m < 1e4 ? 1 : 0) + " km";
  $("levels").innerHTML = `<button class="lv" data-l="0" title="Livello automatico secondo lo zoom">A</button>` + H.LEVELS.map(({ L, example, area, dist }) =>
    `<button class="lv" data-l="${L}" style="--k:${L}" title="L${L}: ${example}\nArea ${area}, lato a lato ${distTxt(dist)}">${L}</button>`).join("");
  const levels = [...$("levels").children]; levels.forEach(b => b.onclick = () => setL(+b.dataset.l));
  // fuori da Ricostruisci un livello piu' largo della mappa non esiste: vale il piu' largo che c'e'
  function setL(l) { st.L = Math.max(0, Math.min(picking() ? 10 : st.res.Lsel, l)); levelChanged(); }
  function levelChanged() { updTpl(); updHover(); redraw(); }
  // colorati i livelli che da questo zoom si vedono davvero, grigi gli altri: si ricalcola a ogni movimento della mappa. Pieno il livello in vista;
  // il nome del livello compare per un attimo quando cambia
  let shown = 0, flash = 0;
  function levelUI() {
    const zone = picking(), Ls = selLevel(), R = st.res, now = HM.curLevel(), [lo, hi] = HM.shownLevels(), { area, example } = H.lv(Ls);
    for (const b of levels) {
      const l = +b.dataset.l, set = (name, v) => b.classList.toggle(name, !!v); set("on", l == st.L); set("cur", l == now); set("has", l >= lo && l <= hi);
    }
    const want = R ? Math.min(R.Lsel, st.L || now) : now, small = now > want, wait = R && R.waiting;
    const t = `${zone ? "Zona" : "Caselle"} L${Ls}, ${area}: ${example.toLowerCase()}` +
      (small ? `. Da qui sono troppo piccole: vedi le L${now}, avvicinati per vederle` : wait ? `. Le sto calcolando: ancora ${wait}` : "");
    const el = $("lvinfo"), id = [zone, Ls, small && now, !!wait].join(); if (el.textContent == t) return;
    el.textContent = t;
    if (shown && shown != id) { el.classList.add("flash"); clearTimeout(flash); flash = setTimeout(() => el.classList.remove("flash"), small ? 3000 : 1400); }
    shown = id;
  }
  const gridUI = () => $("gridtoggle").classList.toggle("off", !st.gridOn); gridUI();
  $("gridtoggle").onclick = () => { st.gridOn = !st.gridOn; gridUI(); st.tpl = null; redraw(); };

  // ---------------------------------------------------------------- MODALITA' DEL CURSORE : Esplora (mano), Ricostruisci (penna), Ispeziona (lente)
  // Trascinare, rotella, Ctrl, Shift e clic destro sono uguali in tutte
  const MODES = ["explore", "carto", "inspect"], modeButton = m => $("modes").querySelector(`[data-m=${m}]`);
  const touch = matchMedia("(hover: none)").matches, modeNow = () => st.hand || st.drag ? "explore" : st.mode;
  let hintT = 0;
  function modeHint(t, ms = 2600) {
    const el = $("modehint"); el.textContent = t; el.hidden = false; clearTimeout(hintT); hintT = setTimeout(() => { el.hidden = true; }, ms);
  }
  function modeUI() {
    const now = modeNow(), i = modeButton("inspect");
    for (const k of MODES) {
      const b = modeButton(k); document.body.classList.toggle("m-" + k, k == now);
      b.classList.toggle("on", k == st.mode); b.setAttribute("aria-checked", k == st.mode);
    }
    i.setAttribute("aria-disabled", !st.res); i.title = st.res ? "Ispeziona (3): leggi le caselle della mappa" : "Prima ricostruisci una zona";
  }
  function setMode(m) {
    if (m == "inspect" && !st.res) { modeHint("Prima ricostruisci una zona"); return; }
    st.mode = m; if (st.gen) st.gen.modeSet = true;
    $("modehint").hidden = true; map.closePopup(); modeUI(); levelChanged();
  }
  // la modalita' dopo o prima, saltando Ispeziona finche' non c'e' una mappa
  function nextMode(d) { const on = MODES.filter(m => m != "inspect" || st.res), n = on.length; setMode(on[(on.indexOf(st.mode) + d + n) % n]); }
  for (const m of MODES) { const b = modeButton(m); b.onclick = () => { setMode(m); b.blur(); }; }
  // barra spaziatrice (hand) e trascinamento (drag): mano finche' durano, poi torna lo strumento scelto
  const holdHand = (k, on) => { if (!!st[k] == on) return; st[k] = on; modeUI(); updTpl(); updHover(); reqRedraw(); };
  map.on("dragstart", () => holdHand("drag", true)); map.on("dragend", () => holdHand("drag", false));

  // la sagoma di Ricostruisci, con la griglia nascosta: la casella del livello in vista centrata sul punto (come se la griglia fosse ricostruita li')
  // e il contorno dei suoi 25 figli
  function tplAt(lat, lng) {
    const L = zoneLevel(), o = H.origin(), segs = []; H.setOrigin(lat, lng); const hex = H.corners(L, 0, 0);
    if (L > 1) for (const [q, r] of H.children(0, 0)) {
      const cs = H.corners(L - 1, q, r);
      H.EDGE_NB.forEach(([dq, dr], e) => { const [pq, pr] = H.parent(q + dq, r + dr); if (pq || pr) segs.push([cs[e], cs[(e + 1) % 6]]); });
    }
    H.setOrigin(o[0], o[1]); return { L, hex, segs };
  }
  function updTpl() {
    const at = st.pin || (touch ? map.getCenter() : st.mouse), on = modeNow() == "carto" || (st.pin && st.pin.zone);
    st.tpl = on && !st.gridOn && at && !st.trip.pts.length ? tplAt(at.lat, at.lng) : null;
  }
  // la casella di Ispeziona sotto il mouse; dice se e' cambiata
  function updHover() {
    const was = st.hover && st.hover.h, on = modeNow() == "inspect" && st.mouse && !st.pin && !st.trip.pts.length;
    const c = on ? cellAt(st.mouse.lat, st.mouse.lng) : null; st.hover = c && { ...c, at: H.center(c.L, c.h.q, c.h.r), text: hoverText(c) };
    return was !== (st.hover && st.hover.h);
  }

  // ---------------------------------------------------------------- tastiera
  const typing = e => e.target.closest && e.target.closest("input,select,textarea,button,summary,dialog,[contenteditable]");
  // un clic col mouse non lascia il fuoco sul pulsante: altrimenti la barra spaziatrice lo ripreme invece di dare la mano (da tastiera resta)
  document.addEventListener("click", e => { const b = e.detail > 0 && e.target.closest && e.target.closest("button"); if (b) b.blur(); });
  // Esc chiude una cosa per volta: menu, scheda, Debug; poi torna a Esplora
  function escape() {
    if (!$("ctx").hidden) $("ctx").hidden = true;
    else if (st.pin) map.closePopup();
    else if (!$("debug").hidden) $("debug").hidden = true;
    else setMode("explore");
  }
  document.addEventListener("keydown", e => {
    if (e.ctrlKey || e.altKey || e.metaKey || $("howto").open) return;
    const busy = typing(e), button = e.target.tagName == "BUTTON", m = { 1: "explore", 2: "carto", 3: "inspect" }[e.key];
    if (e.key == "Escape") { if (!busy || button) escape(); return; }
    if (busy && (!button || e.key == " " || e.key == "Enter")) return;
    if (e.key == " ") { e.preventDefault(); holdHand("hand", true); } else if (m) setMode(m);
  });
  document.addEventListener("keyup", e => { if (e.key == " ") holdHand("hand", false); }); addEventListener("blur", () => holdHand("hand", false));

  // ---------------------------------------------------------------- mouse e clic
  map.on("mousemove", e => {
    st.mouse = e.latlng; const m = modeNow();
    if (m == "carto" && !st.gridOn) { updTpl(); reqRedraw(); } else if (m == "inspect" && updHover()) reqRedraw();
  });
  map.getContainer().addEventListener("mouseleave", () => {
    st.mouse = null; if ((st.tpl && !st.pin) || st.hover) { updTpl(); st.hover = null; reqRedraw(); }
  });
  map.on("moveend zoomend", () => { if (st.tpl || touch) { updTpl(); reqRedraw(); } });
  const aim = e => touch ? map.getCenter() : e.latlng; // sul telefono la sagoma sta al centro dello schermo e si muove la mappa sotto
  // doppio clic: solo in Ricostruisci, scorciatoia di clic + «Ricostruisci». Altrove non fa niente: non si perde una mappa per sbaglio
  map.doubleClickZoom.disable();
  map.on("dblclick", e => {
    if (modeNow() != "carto" || st.trip.pts.length) return;
    const p = st.pin && touch ? st.pin : aim(e); map.closePopup(); rebuild(p.lat, p.lng, zoneLevel());
  });
  map.on("click", e => {
    const { lat, lng } = e.latlng, m = modeNow(); if (st.trip.pts.length) { tripClick(lat, lng); return; }
    // clic fuori con la scheda aperta: si chiude e basta (click away)
    if (st.pin || performance.now() - (st.pinClosed || 0) < 250) { map.closePopup(); return; }
    if (m == "carto") { const p = aim(e); info(p.lat, p.lng); } else if (m == "inspect" && cellAt(lat, lng)) info(lat, lng);
  });
  // la sagoma si ferma sul punto cliccato finche' la scheda e' aperta: si vede su cosa si sta lavorando
  map.on("popupclose", () => { st.pin = null; st.pinClosed = performance.now(); updTpl(); updHover(); reqRedraw(); });

  // ---------------------------------------------------------------- rotella
  // da sola: zoom libero. Shift + rotella: cambia il livello senza muovere la camera. Alt + rotella: cambia modalita'. Ctrl + rotella: salto di zoom, ogni scatto
  // porta allo zoom del livello successivo. Il salto (v0.23) vale su tutta la pagina, o col mouse sul pannello ingrandirebbe la pagina del browser,
  // e il centro si calcola sullo zoom arrotondato, o Leaflet sposterebbe la mappa di lato. Gli scatti dati mentre lo zoom si muove non si perdono:
  // spostano la meta, raggiunta appena l'animazione finisce
  // l'Alt usato con la rotella non apre il menu del browser quando si lascia
  let altUsed = false; document.addEventListener("keyup", e => { if (e.key == "Alt" && altUsed) { e.preventDefault(); altUsed = false; } });
  let lastWheel = 0, jumpL = 0, jumpDir = 0, jumpAt = null;
  const zoomForLevel = (L, px) => map.getZoom() - Math.log2(H.lv(L).dist / (px * mpp())); // lo zoom a cui una casella misura px pixel
  const snapZoom = z => { const s = map.options.zoomSnap; return Math.max(map.getMinZoom(), Math.min(map.getMaxZoom(), Math.round(z / s) * s)); };
  function jumpZoom() {
    if (!jumpAt || map._animatingZoom) return;
    const s = map.getSize(), at = jumpAt, z = snapZoom(zoomForLevel(jumpL, 0.76 * Math.min(s.x, s.y) / 1.16)); jumpAt = null;
    if ((map.getZoom() - z) * jumpDir > 0) map.setZoomAround(at, z);
  }
  map.on("zoomend", () => setTimeout(jumpZoom, 0));
  document.addEventListener("wheel", e => {
    const onMap = map.getContainer().contains(e.target); if (!e.ctrlKey && !((e.shiftKey || e.altKey) && onMap)) return;
    e.preventDefault(); e.stopImmediatePropagation();
    const v = e.deltaY || (e.ctrlKey ? 0 : e.deltaX), now = performance.now(), d = v > 0 ? 1 : -1;
    if (!v || now - lastWheel < (e.ctrlKey ? 90 : 160)) return;
    lastWheel = now; if (!e.ctrlKey && e.altKey) { altUsed = true; nextMode(d); return; }
    if (!e.ctrlKey) { setL(clampL(selLevel() + d)); return; }
    if (st.gen) st.gen.moved = true;
    jumpDir = d; jumpL = clampL((map._animatingZoom ? jumpL : autoLevel()) + d);
    jumpAt = onMap ? map.mouseEventToContainerPoint(e) : map.getSize().divideBy(2); jumpZoom();
  }, { capture: true, passive: false });

  // ---------------------------------------------------------------- inquadrature
  // una casella intera: riempie lo schermo al 90% (5% di margine per lato), avvicinandosi o allontanandosi
  function fitCell(L, lat, lng, animate) {
    const s = map.getSize(); map.once("moveend", levelChanged);
    map.fitBounds(cellBounds(L, lat, lng), { padding: [s.x * 0.05, s.y * 0.05], maxZoom: map.getMaxZoom(), animate });
  }
  function jump(move, L) {
    map.closePopup(); setStep(7); move(); st.L = 0; st.L = L || autoView(); if (st.mode == "carto") st.mode = "inspect";
    modeUI(); levelChanged();
  }
  // Inquadra la mappa: tutta la mappa calcolata, centrata, al livello piu' fine che li' si legge
  $("goto").onclick = () => {
    const R = st.res; if (!R) return;
    const c = H.center(R.Lsel, R.sel.q, R.sel.r), s = map.getSize();
    const room = { paddingTopLeft: [20, Math.min(130, s.y * .15)], paddingBottomRight: [Math.min(90, s.x * .1), 20], animate: false };
    jump(() => map.fitBounds(cellBounds(R.Lsel, c[0], c[1]), room));
  };
  // Vai al centro: la casella centrale al livello piu' basso che ha dati; resta evidenziata finche' non si muove il mouse
  $("gocentre").onclick = () => {
    const R = st.res; if (!R) return;
    const L = R.fill || R.tiles ? 1 : R.Lmin, c = H.center(st.sel.L, st.sel.q, st.sel.r);
    jump(() => map.setView(c, snapZoom(zoomForLevel(L, 90)), { animate: false }), L); st.mouse = map.getCenter(); updHover(); redraw();
  };

  // il primo consiglio, finche' non si e' scelta una zona
  const welcome = () => modeHint("Per cominciare scegli «Ricostruisci»" + (touch ? "" : " (tasto 2, o Alt + rotella)"), 7000);
  Object.assign(HM, { setL, levelUI, levelChanged, modeNow, modeUI, setMode, updTpl, fitCell, welcome });
})();
