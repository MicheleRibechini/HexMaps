// HexMaps: viaggio. Le tappe nella barra di ricerca (come Google Maps), il percorso a tempo minimo sulle caselle, il riepilogo di chilometri e ore.
(function () {
  "use strict";
  const HM = window.HM, { H, $, fmt, esc, st, map, redraw, curLevel, resLevel, PCOL, parseCoord, ptName, geocode, suggest, searchField } = HM;

  // ---------------------------------------------------------------- tappe
  function stopRow(p, i, pts) {
    const last = i == pts.length - 1, name = esc(p.name), off = no => no ? "disabled" : "";
    return `<div class="tp"><b style="background:${last && i ? "#d23b2f" : PCOL(i)}">${i == 0 ? "A" : last ? "B" : i}</b><span title="${name}">${name}</span>` +
      `<button data-u="${i}" title="Sposta su" ${off(!i)}>↑</button><button data-d="${i}" title="Sposta giù" ${off(last)}>↓</button>` +
      `<button data-x="${i}" title="Togli">✕</button></div>`;
  }
  function tripUI() {
    const pts = st.trip.pts, on = pts.length > 0; $("tripbox").hidden = !on; document.body.classList.toggle("trip", on); $("results").hidden = true;
    map.getContainer().style.cursor = on ? "crosshair" : ""; st.hover = null; HM.updTpl();
    $("tpts").innerHTML = pts.map(stopRow).join("");
    if (pts.length < 2) $("routeinfo").textContent = on ? "Aggiungi la destinazione: cercala qui sotto o clicca sulla mappa." : "";
  }
  $("tpts").addEventListener("click", e => {
    const b = e.target.closest("button"), pts = st.trip.pts, swap = (i, j) => { [pts[i], pts[j]] = [pts[j], pts[i]]; }; if (!b) return;
    const { x, u, d } = b.dataset;
    if (x !== undefined) pts.splice(+x, 1);
    if (u !== undefined) swap(+u, +u - 1);
    if (d !== undefined) swap(+d, +d + 1);
    tripUI(); trip();
  });
  $("tclose").onclick = () => { st.trip.pts = []; st.route = null; tripUI(); redraw(); };
  // campo "Aggiungi una tappa": coordinate o ricerca per nome, con suggerimenti
  const addPlace = it => { $("tadd").value = ""; tripAdd(it.lat, it.lng, it.name); };
  searchField($("tadd"), $("tres"), async (q, enter) => {
    const c = parseCoord(q); if (c) { addPlace({ lat: c[0], lng: c[1] }); return; }
    try {
      const items = await geocode(q, 5); if (enter && items[0]) { $("tres").hidden = true; addPlace(items[0]); } else suggest($("tres"), items, addPlace);
    } catch (e) { $("routeinfo").textContent = "Ricerca non disponibile: scrivi lat, lng o clicca sulla mappa."; }
  });
  const stop = (lat, lng, name) => ({ ll: [lat, lng], name: name || ptName(lat, lng) });
  function tripStart(lat, lng, name) { st.trip.pts = [stop(lat, lng, name)]; st.route = null; tripUI(); redraw(); setTimeout(() => $("tadd").focus(), 50); }
  // il doppio clic manda due clic: lo stesso punto non si aggiunge due volte
  function tripClick(lat, lng) {
    const l = st.trip.pts[st.trip.pts.length - 1]; if (l && Math.abs(l.ll[0] - lat) < 1e-7 && Math.abs(l.ll[1] - lng) < 1e-7) return;
    tripAdd(lat, lng);
  }
  function tripAdd(lat, lng, name) {
    const pts = st.trip.pts; pts.push(stop(lat, lng, name)); tripUI(); trip(); if (pts.length < 2) return;
    const b = L.latLngBounds(pts.map(p => p.ll)); if (!map.getBounds().contains(b)) map.fitBounds(b.pad(0.2), { maxZoom: 14 });
  }

  // ---------------------------------------------------------------- percorso
  const hexDist = (a, b) => (Math.abs(a.q - b.q) + Math.abs(a.r - b.r) + Math.abs(a.q + a.r - b.q - b.r)) / 2;
  // le caselle in linea retta da a a b
  function hexLine(a, b) {
    const n = hexDist(a, b), out = [];
    for (let i = 0; i <= n; i++) {
      const t = n ? i / n : 0, [q, r] = H.round(a.q + (b.q - a.q) * t + 1e-6, a.r + (b.r - a.r) * t + 2e-6), l = out[out.length - 1];
      if (!l || l.q != q || l.r != r) out.push({ q, r, pace: "normale" });
    }
    return out;
  }
  // un tratto dentro la mappa storica, sulle caselle di livello L (null se un capo e' fuori)
  function mapLeg(L, A, B) {
    const R = st.res; if (!R) return null;
    const at = p => { const [q, r] = H.ancestor(R.Lmin, ...H.fromLatLng(R.Lmin, p[0], p[1]), L); return R.lv[L].idx.has(H.key(q, r)) ? { q, r } : null; };
    const a = at(A), b = at(B); if (!a || !b) return null;
    const res = astar(L, a, b); return res ? { ...res, kind: "storica" } : { L, path: [], hours: NaN, km: NaN, slowKm: 0, kind: "bloccata" };
  }
  // fuori dalla mappa: linea retta a passo Normale, su caselle abbastanza grandi (al massimo 600)
  function straightLeg(L, A, B) {
    let a, b; const at = p => { const [q, r] = H.fromLatLng(L, p[0], p[1]); return { q, r }; };
    for (; ; L++) { a = at(A); b = at(B); if (hexDist(a, b) <= 600 || L >= 10) break; }
    const path = hexLine(a, b), km = (path.length - 1) * H.lv(L).dist / 1000; return { L, path, hours: km / 5, km, slowKm: 0, kind: "linea" };
  }
  const duration = h => { const m = Math.round((h % 1) * 60); return h < 1 ? `${Math.round(h * 60)} min` : `${Math.floor(h)} h${m ? ` ${m} min` : ""}`; };
  function legText(l, i) {
    if (l.kind == "bloccata") return `${i + 1}. nessun passaggio (ostacoli)`;
    const note = l.kind == "linea" ? " (linea a passo Normale: fuori dalla mappa storica)" : ""; return `${i + 1}. ${fmt(l.km, 1)} km, ${duration(l.hours)}, caselle L${l.L}${note}`;
  }
  function trip() {
    const pts = st.trip.pts.map(p => p.ll); if (pts.length < 2) { st.route = null; tripUI(); redraw(); return; }
    const L = st.res ? resLevel() : Math.max(4, curLevel()), legs = pts.slice(1).map((B, i) => mapLeg(L, pts[i], B) || straightLeg(L, pts[i], B)); st.route = { legs };
    const ok = legs.filter(l => !isNaN(l.km)), sum = k => ok.reduce((s, l) => s + l[k], 0), h = sum("hours"), slow = sum("slowKm");
    $("routeinfo").innerHTML = `<div class="rtot"><b>${fmt(sum("km"), 1)} km</b><b>${duration(h)}</b></div>` +
      `<div class="rsub">di marcia, ${fmt(h / 8, 1)} giorni da 8 h${slow ? ` · tratti lenti ${fmt(slow, 1)} km` : ""}</div>` +
      (legs.length > 1 || legs.some(l => l.kind != "storica") ? `<div class="rlegs">${legs.map(legText).join("<br>")}</div>` : "");
    redraw();
  }
  // tempo minimo tra due caselle (A*): i nodi sono gli indici delle caselle del livello
  const speed = h => h.pace == "ostacolo" ? 0 : h.pace == "lenta" ? 2.5 : 5;
  function astar(L, a, b) {
    const lvd = st.res.lv[L], hs = lvd.hexes, d = H.lv(L).dist / 1000, at = (q, r) => lvd.idx.get(H.key(q, r)), left = h => hexDist(h, b) * d / 5;
    const s = at(a.q, a.r), e = at(b.q, b.r), g = new Map([[s, 0]]), prev = new Map(), open = new Heap(); open.push(left(hs[s]), s);
    while (open.size) {
      const i = open.pop(); if (i == e) break;
      const h0 = hs[i], v0 = speed(h0), gc = g.get(i); if (!v0 && i != s) continue;
      for (const [dq, dr] of H.NB) {
        const j = at(h0.q + dq, h0.r + dr), v1 = j === undefined ? 0 : speed(hs[j]); if (!v1) continue;
        const cost = gc + d / 2 / (v0 || v1) + d / 2 / v1; if (cost < (g.has(j) ? g.get(j) : Infinity)) { g.set(j, cost); prev.set(j, i); open.push(cost + left(hs[j]), j); }
      }
    }
    if (!g.has(e)) return null;
    const path = []; for (let i = e; i !== undefined; i = prev.get(i)) path.unshift({ q: hs[i].q, r: hs[i].r, pace: hs[i].pace });
    return { L, path, hours: g.get(e), km: (path.length - 1) * d, slowKm: path.filter(p => p.pace == "lenta").length * d };
  }
  Object.assign(HM, { trip, tripStart, tripAdd, tripClick });
})();
