// HexMaps: sfondi della mappa e ricerca dei luoghi.
(function () {
  "use strict";
  const HM = window.HM, { D, $, esc, log, map, parseCoord, ptName } = HM;

  // ---------------------------------------------------------------- mappa e sfondi
  L.control.zoom({ position: "bottomright" }).addTo(map);
  L.control.scale({ position: "bottomright", imperial: false }).addTo(map);
  const { WORLDS, world } = HexWorld;
  const Relief = L.GridLayer.extend({
    createTile(co, done) {
      const cv = document.createElement("canvas"); cv.width = cv.height = 256;
      D.tile(Math.min(co.z, 15), co.x, co.y).then(d => {
        const x = cv.getContext("2d"), im = x.createImageData(256, 256), z0 = Math.min(co.z, 15), sea = D.seaIn(d, z0, co.x, co.y);
        const cm = 156543.034 * Math.cos(D.py2lat((co.y + .5) * 256, co.z) * Math.PI / 180) / 2 ** co.z;
        for (let r = 0; r < 256; r++) for (let c = 0; c < 256; c++) {
          const i = r * 256 + c, z = d[i], gx = (d[r * 256 + Math.min(255, c + 1)] - d[r * 256 + Math.max(0, c - 1)]) / (2 * cm) * 3;
          const gy = (d[Math.min(255, r + 1) * 256 + c] - d[Math.max(0, r - 1) * 256 + c]) / (2 * cm) * 3;
          const sh = Math.max(0, Math.min(1, 0.75 + (-gx + gy) * 0.35)), o = i * 4;
          const wet = sea(c, r); if (wet && world) { im.data.set([125, 165, 195, 255], o); continue; } // mare piatto: la costa nuova si deve vedere
          const col = wet ? [170, 200, 225] : z < 200 ? [200, 215, 170] : z < 600 ? [220, 210, 170] : z < 1500 ? [205, 180, 150] : [235, 235, 235];
          im.data[o] = col[0] * sh; im.data[o + 1] = col[1] * sh; im.data[o + 2] = col[2] * sh; im.data[o + 3] = 255;
        }
        x.putImageData(im, 0, 0); done(null, cv);
      }).catch(e => done(e, cv));
      return cv;
    }
  });
  const tiles = (url, maxNativeZoom, attribution) => () => (HM.remade || L.tileLayer)(url, { maxZoom: 22, maxNativeZoom, attribution, crossOrigin: "" }); // crossOrigin: senza, lo sfondo non si puo' esportare
  const esri = name => tiles(`https://server.arcgisonline.com/ArcGIS/rest/services/${name}/MapServer/tile/{z}/{y}/{x}`, 19, "Tiles © Esri");
  const BASE = {
    osm: ["OpenStreetMap", tiles("https://tile.openstreetmap.org/{z}/{x}/{y}.png", 19, "© OpenStreetMap")],
    topo: ["OpenTopoMap (rilievo)", tiles("https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png", 17, "© OpenTopoMap")],
    esritopo: ["Esri topografica", esri("World_Topo_Map")],
    sat: ["Esri satellite", esri("World_Imagery")],
    relief: ["Rilievo ombreggiato (sempre disponibile)", () => new Relief({ maxZoom: 22, maxNativeZoom: 15 })]
  };
  // le fonti della mappa ricostruita si citano sempre, con qualunque sfondo (Leaflet non ripete un testo uguale)
  for (const s of ["© OpenStreetMap", "Rilievo: Terrain Tiles (Mapzen/AWS)"]) map.attributionControl.addAttribution(s);
  let baseLayer = null, baseKey = "", tileErr = 0;
  function setBase(k) {
    if (baseLayer) map.removeLayer(baseLayer);
    baseKey = k; baseLayer = BASE[k][1](); baseLayer.addTo(map); tileErr = 0; $("basemap").value = k;
    baseLayer.on("tileerror", () => { if (++tileErr == 6 && baseKey != "relief") { log("Lo sfondo non risponde: passo al rilievo ombreggiato."); setBase("relief"); } });
  }
  $("basemap").innerHTML = Object.entries(BASE).map(([k, v]) => `<option value="${k}">${v[0]}</option>`).join("");
  $("basemap").onchange = e => setBase(e.target.value);
  setBase(world ? world.base : "osm");
  // la mappa si cambia ricaricando la pagina: rilievo, clima e fiumi del mondo ripartono da zero
  $("world").innerHTML = '<option value="">Terra di oggi</option>' + Object.entries(WORLDS).map(([k, w]) => `<option value="${k}">${w.name}</option>`).join("");
  $("world").value = world ? world.id : "";
  $("world").onchange = e => { const q = new URLSearchParams(location.search); q.delete("mappa"); if (e.target.value) q.set("mappa", e.target.value); location.search = q; };
  // i nomi inventati di un mondo modificato: nessuno sfondo li ha
  function names() {
    const tag = ([n, lat, lng], cls) => L.marker([lat, lng], { interactive: false, keyboard: false, icon: L.divIcon({ className: cls, html: `<span>${n}</span>`, iconSize: [0, 0] }) });
    const all = L.layerGroup(world.places.map(p => tag(p, "wplace"))); if (world.sea) all.addLayer(tag(world.sea, "wsea"));
    const show = () => { if (map.getZoom() >= 7) all.addTo(map); else all.remove(); };
    map.on("zoomend", show); map.setView(world.view.slice(0, 2), world.view[2], { animate: false }); show();
    map.attributionControl.addAttribution(world.name + ": rilievo e sfondi modificati");
  }
  if (world) names();

  // ---------------------------------------------------------------- ricerca (Nominatim): la usano la barra in alto e le tappe del viaggio
  const NOMINATIM = "https://nominatim.openstreetmap.org/search?format=json";
  async function geocode(q, limit) {
    const r = await fetch(`${NOMINATIM}&limit=${limit}&q=${encodeURIComponent(q)}`, { headers: { "Accept-Language": "it" } });
    if (!r.ok) throw new Error("ricerca non disponibile (" + r.status + ")");
    return (await r.json()).map(it => {
      const p = it.display_name.split(","), [lat, lng] = D.settle(+it.lat, +it.lon), dy = lat - it.lat, dx = lng - it.lon, bb = it.boundingbox && it.boundingbox.map((v, i) => +v + (i < 2 ? dy : dx));
      return { lat, lng, name: it.name || p[0], where: p.slice(1, 3).join(",").trim(), bb };
    });
  }
  // elenco dei risultati sotto un campo; i nomi vengono da fuori, quindi si inseriscono sempre come testo (esc)
  function suggest(el, items, pick) {
    el.innerHTML = items.length ? "" : '<div class="sr muted">Nessun risultato</div>';
    for (const it of items) {
      const d = document.createElement("div"); d.className = "sr"; d.innerHTML = `<div>${esc(it.name)}</div><div class="muted small">${esc(it.where)}</div>`;
      d.tabIndex = 0; d.setAttribute("role", "button"); d.onclick = () => { el.hidden = true; pick(it); };
      d.onkeydown = e => { if (e.key == "Enter" || e.key == " ") { e.preventDefault(); d.click(); } };
      el.appendChild(d);
    }
    el.hidden = false;
  }
  // campo di ricerca: aspetta 400 ms dall'ultimo tasto (Nominatim accetta una richiesta al secondo); Invio cerca subito. onText(testo, invio)
  function searchField(input, list, onText) {
    let timer = 0;
    input.addEventListener("input", () => {
      clearTimeout(timer); const q = input.value.trim(); if (q.length < 3 || parseCoord(q)) { list.hidden = true; return; }
      timer = setTimeout(() => onText(q, false), 400);
    });
    input.addEventListener("keydown", e => {
      if (e.key == "Escape") list.hidden = true;
      if (e.key == "Enter") { clearTimeout(timer); const q = input.value.trim(); if (q) onText(q, true); }
    });
  }
  // un luogo scelto: la mappa ci va e si apre la sua scheda (da li': Ricostruisci, Indicazioni)
  function placePick({ lat, lng, name, bb }) {
    $("search").value = ""; $("results").hidden = true;
    if (bb) map.fitBounds([[+bb[0], +bb[2]], [+bb[1], +bb[3]]], { maxZoom: 13, animate: false }); else map.setView([lat, lng], 12, { animate: false });
    HM.info(lat, lng, name);
  }
  searchField($("search"), $("results"), async q => {
    const c = parseCoord(q); if (c) { placePick({ lat: c[0], lng: c[1], name: ptName(c[0], c[1]) }); return; }
    try { suggest($("results"), await geocode(q, 6), placePick); } catch (e) { log("Ricerca non disponibile: sposta la mappa a mano."); }
  });
  document.addEventListener("click", e => { if (!$("searchwrap").contains(e.target)) $("results").hidden = true; });
  Object.assign(HM, { baseKey: () => baseKey, geocode, suggest, searchField });
})();
