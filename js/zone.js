// HexMaps: la zona scelta. Centro della griglia di gioco, Ricostruisci e Annulla, Scarta, menu del clic destro, link a una zona.
// Le funzioni del cursore e del pannello nascono dopo questo file: si chiamano tramite HM.
(function () {
  "use strict";
  const HM = window.HM, { H, $, fmt, st, log, map, redraw, resLevel, zoneLevel, startGen, cancelGen } = HM;

  // Lz: livello della zona da selezionare (0:0 centrata sul punto), 0 = nessuna
  function setGridOrigin(lat, lng, Lz) {
    H.setOrigin(lat, lng); HM.clearGeo();
    if (st.res) { newZone(); log("Griglia spostata: la mappa ricostruita è stata scartata."); }
    st.sel = Lz ? { L: Lz, q: 0, r: 0 } : null; selInfo(); updHash(); redraw();
  }
  // via la mappa pronta: si torna a scegliere
  function newZone() {
    st.res = st.ground = st.route = st.hover = null; st.L = 0; HM.stopTiles(); $("fill").hidden = true; if (st.mode == "inspect") st.mode = "explore";
    HM.modeUI(); $("regen").classList.remove("dirty"); setTimeout(selInfo, 0); HM.dropOverlay();
    $("result").hidden = $("resbar").hidden = $("diary").hidden = true; $("routeinfo").textContent = ""; HM.legend(); redraw();
  }
  // Ricostruisci: la zona ha la taglia del livello scelto, centrata sul punto
  function rebuild(lat, lng, Lz) { Lz = Lz || zoneLevel(); cancelGen(); setGridOrigin(lat, lng, Lz); HM.openPanel(); startGen(); }
  function selInfo() {
    $("hint").hidden = !!st.sel;
    if (!st.gen) {
      const b = $("go"); b.hidden = !!st.res; b.disabled = false; b.textContent = st.sel ? "Ricostruisci la zona" : "Scegli la zona da ricostruire";
    }
    if (!st.sel) { $("selinfo").textContent = ""; return; }
    const { L, q, r } = st.sel, l = H.lv(L);
    $("selinfo").innerHTML = `<b>Zona ${H.id(L, q, r)}</b> · ${l.area} <span class="muted small">(${l.example})</span><div id="status" class="note"></div>`;
  }
  // il pulsante grande: Ricostruisci, o Annulla mentre calcola. Annulla toglie anche la sagoma della zona; se un'area e' gia' pronta, quella resta
  $("go").onclick = () => {
    if (!st.gen) { if (st.sel) startGen(); else HM.setMode("carto"); return; }
    const kept = !!st.gen.res; cancelGen(); if (!kept) st.sel = null;
    selInfo(); redraw();
  };
  $("regen").onclick = () => { cancelGen(); startGen(); };
  $("discard").onclick = () => { cancelGen(); newZone(); st.sel = null; selInfo(); updHash(); redraw(); log("Mappa scartata."); };

  // ---------------------------------------------------------------- link a una zona
  // l'indirizzo non ricorda la zona (ricaricare la pagina riparte pulito); il link a una zona si copia dal clic destro
  function zoneLink() {
    if (!st.sel) return "";
    const at = H.origin().map(v => v.toFixed(5)).join(","), id = H.id(st.sel.L, st.sel.q, st.sel.r);
    return `${location.origin}${location.pathname}${location.search}#centro=${at}&zona=${id}`;
  }
  function updHash() { if (location.hash) history.replaceState(null, "", location.pathname + location.search); }
  // all'avvio: #centro=lat,lng&zona=L7:q:r
  function readLink() {
    const c = location.hash.match(/centro=(-?[\d.]+),(-?[\d.]+)/), m = location.hash.match(/zona=L(\d+):(-?\d+):(-?\d+)/);
    if (c) H.setOrigin(+c[1], +c[2]);
    if (!m || +m[1] < 2 || +m[1] > 10) return;
    const s = st.sel = { L: +m[1], q: +m[2], r: +m[3] }; st.L = s.L;
    map.setView(H.center(s.L, s.q, s.r), s.L == 6 ? 12 : s.L == 7 ? 10 : 8);
  }

  // ---------------------------------------------------------------- clic destro: menu tecnico dove si clicca. Niente in automatico
  let at = null; const ctx = $("ctx"), copy = t => navigator.clipboard && navigator.clipboard.writeText(t);
  map.on("contextmenu", e => {
    at = e.latlng; ctx.style.left = e.originalEvent.clientX + "px"; ctx.style.top = e.originalEvent.clientY + "px"; ctx.hidden = false;
    $("ctxll").textContent = `${fmt(at.lat, 5)}, ${fmt(at.lng, 5)}`;
  });
  document.addEventListener("click", e => { if (!ctx.contains(e.target)) ctx.hidden = true; });
  map.on("movestart", () => { ctx.hidden = true; });
  ctx.onclick = e => {
    const a = e.target.closest("[data-a]"); if (!a || !at) return;
    ctx.hidden = true;
    if (a.dataset.a == "link") { const t = zoneLink(); if (t) copy(t); log(t ? "Link alla zona copiato." : "Nessuna zona da copiare."); }
    if (a.dataset.a == "center") centerHere(at.lat, at.lng);
    if (a.dataset.a == "copy") copy(`${at.lat.toFixed(6)}, ${at.lng.toFixed(6)}`);
  };
  // «Centra qui» (v0.20): centra la camera E la griglia esagonale. Senza mappa la griglia riparte dal punto (la casella 0:0 e' li').
  // Con una mappa la griglia e' quella della mappa (spostarla la sfaserebbe): la camera va al centro della casella sotto il punto, al livello
  // disegnato
  function centerHere(lat, lng) {
    if (!st.res) { setGridOrigin(lat, lng, 0); map.panTo([lat, lng]); HM.updTpl(); return; }
    const L = resLevel(), [q, r] = H.fromLatLng(L, lat, lng); map.panTo(H.center(L, q, r));
  }

  Object.assign(HM, { rebuild, selInfo, updHash, readLink });
})();
