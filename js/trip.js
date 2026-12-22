// HexMaps: viaggio. Le tappe nella barra di ricerca, il percorso a tempo minimo sulle caselle, il riepilogo di chilometri e ore.
(function () {
  "use strict";
  const HM = window.HM, { H, $, fmt, esc, st, map, redraw, curLevel, resLevel, PCOL, parseCoord, ptName, geocode, suggest, searchField } = HM, updTpl = () => HM.updTpl();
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
  const addPlace = it => { $("tadd").value = ""; tripAdd(it.lat, it.lng, it.name); };
  searchField($("tadd"), $("tres"), async (q, enter) => { const c = parseCoord(q); if (c) { addPlace({ lat: c[0], lng: c[1] }); return; }
    try { const items = await geocode(q, 5); if (enter && items[0]) { $("tres").hidden = true; addPlace(items[0]); } else suggest($("tres"), items, addPlace); }
    catch (e) { $("routeinfo").textContent = "Ricerca non disponibile: scrivi lat, lng o clicca sulla mappa."; } });
  function tripStart(lat, lng, name) { st.trip.pts = [{ ll: [lat, lng], name: name || ptName(lat, lng) }]; st.route = null; tripUI(); redraw(); setTimeout(() => $("tadd").focus(), 50); }
  // il doppio clic manda due clic: lo stesso punto non si aggiunge due volte
  function tripClick(lat, lng) { const l = st.trip.pts[st.trip.pts.length - 1]; if (l && Math.abs(l.ll[0] - lat) < 1e-7 && Math.abs(l.ll[1] - lng) < 1e-7) return; tripAdd(lat, lng); }
  function tripAdd(lat, lng, name) { st.trip.pts.push({ ll: [lat, lng], name: name || ptName(lat, lng) }); tripUI(); trip();
    if (st.trip.pts.length > 1) { const b = L.latLngBounds(st.trip.pts.map(p => p.ll)); if (!map.getBounds().contains(b)) map.fitBounds(b.pad(0.2), { maxZoom: 14 }); } }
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
    // tempo minimo tra due caselle (A*): i nodi sono gli indici delle caselle del livello
    const lvd = st.res.lv[L], hs = lvd.hexes, d = H.lv(L).dist / 1000, at = (q, r) => lvd.idx.get(H.key(q, r)), speed = h => h.pace == "ostacolo" ? 0 : h.pace == "lenta" ? 2.5 : 5, left = h => hexDist(h, b) * d / 5;
    const s = at(a.q, a.r), e = at(b.q, b.r), g = new Map([[s, 0]]), prev = new Map(), open = new Heap(); open.push(left(hs[s]), s);
    while (open.size) {
      const i = open.pop(); if (i == e) break;
      const h0 = hs[i], v0 = speed(h0), gc = g.get(i); if (!v0 && i != s) continue;
      for (const [dq, dr] of H.NB) { const j = at(h0.q + dq, h0.r + dr); if (j === undefined) continue; const v1 = speed(hs[j]); if (!v1) continue;
        const cost = gc + d / 2 / (v0 || v1) + d / 2 / v1; if (cost < (g.has(j) ? g.get(j) : Infinity)) { g.set(j, cost); prev.set(j, i); open.push(cost + left(hs[j]), j); } } }
    if (!g.has(e)) return null;
    const path = []; for (let i = e; i !== undefined; i = prev.get(i)) path.unshift({ q: hs[i].q, r: hs[i].r, pace: hs[i].pace });
    return { L, path, hours: g.get(e), km: (path.length - 1) * d, slowKm: path.filter(p => p.pace == "lenta").length * d };
  }
  Object.assign(HM, { trip, tripStart, tripAdd, tripClick });
})();
