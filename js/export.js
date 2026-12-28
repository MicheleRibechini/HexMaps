// HexMaps: esportazione. immagini PNG (schermata, solo mappa), SVG (la scena la dipinge il pennello SVG di brushes.js), GeoJSON.
(function () {
  "use strict";
  const HM = window.HM, { H, $, st, map, geo, COV, TER, ROADN, STEPS, rasterStep, mapRender, inkCanvas, INK_DEFS, sceneSvg } = HM;
  const SOURCES = "Fonti: rilievo Terrain Tiles (Mapzen/AWS)" + (HexWorld.world ? ", modificato: " + HexWorld.world.name : "") + "; forme fini © OpenStreetMap contributors, licenza ODbL";
  const zoneId = R => H.id(R.sel.L, R.sel.q, R.sel.r), fileId = R => `hexmaps-${zoneId(R).replace(/:/g, "_")}-${R.year}`;
  // un file da un blob o da un indirizzo data:
  function download(src, name) {
    const a = document.createElement("a"), u = typeof src == "string" ? src : URL.createObjectURL(src); a.href = u; a.download = name; a.click();
    if (u != src) setTimeout(() => URL.revokeObjectURL(u), 5000);
  }

  // ---------------------------------------------------------------- SVG
  function svgText() {
    const R = st.res, { L, vw, vh, w, hh, body } = sceneSvg(), ink = st.sepia, size = v => Math.round(1600 * v / Math.max(w, hh));
    const centre = H.origin().map(v => v.toFixed(5)).join(", ");
    const svg = `<?xml version="1.0" encoding="UTF-8"?>\n` +
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${vw} ${vh}" width="${size(w)}" height="${size(hh)}">\n` +
      `<title>HexMaps ${zoneId(R)}, anno ${R.year}, caselle L${L}</title>\n` +
      `<!-- coordinate: metri della griglia HexMaps (LAEA centrata su ${centre}), y verso sud. ${SOURCES} -->\n` +
      (ink ? `<defs>${INK_DEFS}</defs>\n<g filter="url(#ink)">\n${body}\n</g>` : body) + "\n</svg>";
    return { svg, name: `${fileId(R)}-L${L}` };
  }
  const svgBlob = svg => new Blob([svg], { type: "image/svg+xml" });
  $("exsvg").onclick = () => { if (!st.res) return; const { svg, name } = svgText(); download(svgBlob(svg), name + ".svg"); };

  // ---------------------------------------------------------------- immagini PNG: quello che si vede, con o senza lo sfondo
  const canvas = (w, h) => { const cv = document.createElement("canvas"); cv.width = Math.round(w); cv.height = Math.round(h); return cv; };
  const save = (cv, name) => cv.toBlob(b => download(b, name + ".png"));
  const shotName = kind => { const R = st.res; return `${R ? fileId(R) : "hexmaps"}-${st.step < 7 && R ? STEPS[st.step][0].slice(2).toLowerCase() : "L" + HM.curLevel()}-${kind}`; };
  // la mappa a esagoni ridisegnata k volte piu' fitta, spostata di (dx, dy) pixel dello schermo. I segni che seguono il mouse non entrano
  function sheet(w, h, k, dx, dy, clean) {
    const cv = canvas(w * k, h * k), x = cv.getContext("2d"), was = [st.hover, st.tpl, st.gridOn, st.opacity];
    st.hover = st.tpl = null; if (clean) { st.gridOn = false; st.opacity = 1; }
    x.setTransform(k, 0, 0, k, -dx * k, -dy * k); HM.draw(x, map.getSize(), false);
    [st.hover, st.tpl, st.gridOn, st.opacity] = was; if (st.sepia) inkCanvas(cv); return cv;
  }
  // le immagini di uno strato di Leaflet (sfondo o passo mostrato) dove stanno sullo schermo
  function layerImages(x, pane) {
    const o = map.getContainer().getBoundingClientRect(), el = map.getPane(pane); x.save();
    for (const im of el.querySelectorAll("img,canvas")) {
      const r = im.getBoundingClientRect(); if (im.tagName == "IMG" && !(im.complete && im.naturalWidth)) continue;
      x.globalAlpha = +getComputedStyle(el).opacity * +getComputedStyle(im).opacity; x.imageSmoothingEnabled = !im.classList.contains("pixelated");
      x.drawImage(im, r.left - o.left, r.top - o.top, r.width, r.height);
    }
    x.restore();
  }
  function grey(cv) {
    const x = cv.getContext("2d"), d = x.getImageData(0, 0, cv.width, cv.height), p = d.data;
    for (let i = 0; i < p.length; i += 4) p[i] = p[i + 1] = p[i + 2] = 0.2126 * p[i] + 0.7152 * p[i + 1] + 0.0722 * p[i + 2];
    x.putImageData(d, 0, 0);
  }
  // SCHERMATA: tutto quello che si vede, senza comandi. Resta in un angolo la riga delle fonti: la chiedono le licenze degli sfondi
  function shot() {
    const s = map.getSize(), k = 2, cv = canvas(s.x * k, s.y * k), x = cv.getContext("2d"), on = document.body.classList;
    x.fillStyle = getComputedStyle(map.getContainer()).backgroundColor; x.fillRect(0, 0, cv.width, cv.height);
    x.setTransform(k, 0, 0, k, 0, 0); layerImages(x, "tilePane"); if (on.contains("mono")) grey(cv);
    layerImages(x, "raster"); x.drawImage(sheet(s.x, s.y, k, 0, 0), 0, 0, s.x, s.y);
    const t = map.attributionControl.getContainer().textContent.replace(/^.*?\| */, ""); x.font = "11px system-ui, sans-serif"; x.textBaseline = "bottom"; x.textAlign = "right";
    const w = x.measureText(t).width; x.fillStyle = "rgba(255,255,255,.75)"; x.fillRect(s.x - w - 10, s.y - 17, w + 10, 17); x.fillStyle = "#333"; x.fillText(t, s.x - 5, s.y - 3);
    return cv;
  }
  // il riquadro di cio' che non e' trasparente, in pixel della tela
  function inkBox(cv) {
    const { width: w, height: h } = cv, p = cv.getContext("2d").getImageData(0, 0, w, h).data; let x0 = w, x1 = -1, y0 = h, y1 = -1;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (!p[(y * w + x) * 4 + 3]) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      y1 = y;
    }
    return x1 < 0 ? null : [x0, y0, x1 + 1, y1 + 1];
  }
  // SOLO MAPPA: la parte ricostruita in vista, fondo trasparente, ritagliata con un margine uguale sui quattro lati e lato lungo di 3000 pixel
  function mapOnly() {
    const s = map.getSize(), b = inkBox(sheet(s.x, s.y, 1, 0, 0, true)); if (!b) return null;
    const m = Math.max(b[2] - b[0], b[3] - b[1]) * 0.02, w = b[2] - b[0] + 2 * m, h = b[3] - b[1] + 2 * m;
    return sheet(w, h, 3000 / Math.max(w, h), b[0] - m, b[1] - m, true);
  }
  const guarded = (make, kind) => () => {
    if (!st.res) return;
    try { const cv = make(); if (cv) save(cv, shotName(kind)); else HM.log("La mappa non è in vista: premi «Inquadra la mappa» e riprova."); } catch (e) { console.error(e); HM.log("Immagine non riuscita: " + e.message); }
    HM.redraw();
  };
  $("exshot").onclick = guarded(shot, "schermata");
  $("exmap").onclick = () => {
    const R = st.res, k = st.step; if (!R) return;
    if (k == 7) { guarded(mapOnly, "mappa")(); return; }
    // un passo della ricostruzione e' gia' un'immagine con il fondo trasparente
    const im = new Image(); im.onload = () => { const cv = canvas(im.width, im.height); cv.getContext("2d").drawImage(im, 0, 0); if (st.sepia) inkCanvas(cv); save(cv, shotName("mappa")); };
    im.src = R.rasters[k] = R.rasters[k] || (k == 6 ? mapRender() : rasterStep(k));
  };

  // ---------------------------------------------------------------- GeoJSON (i livelli fino a 60.000 caselle: oltre, il file non si apre)
  function feature(L, h) {
    const ring = geo(L, h.q, h.r).v.map(([la, lo]) => [+lo.toFixed(6), +la.toFixed(6)]), t = h.n || 1; ring.push(ring[0]);
    const shares = COV.map((c, k) => [c[0], +(h.cnt[k] / t * 100).toFixed(1)]).filter(e => e[1] > 0);
    return {
      type: "Feature", geometry: { type: "Polygon", coordinates: [ring] },
      properties: {
        id: H.id(L, h.q, h.r), livello: L, padre: L < 10 ? H.id(L + 1, ...H.parent(h.q, h.r)) : null,
        terreno: TER[h.ter][0], copertura: COV[h.cov][0], quote_copertura: Object.fromEntries(shares), ponte: !!h.bridge,
        quota_m: Math.round(h.elev), pendenza_pct: +h.slope.toFixed(1), marcia: h.pace, strada: ROADN[h.road],
        fiume_bacino_km2: Math.round(h.riv), navigabile: !!h.nav, abitanti: Math.round(h.pop || 0), citta: !!h.town
      }
    };
  }
  $("export").onclick = () => {
    if (!st.res) return;
    const R = st.res, features = [];
    for (let L = R.Lmin; L <= R.Lsel; L++) if (R.lv[L].hexes.length <= 60000) for (const h of R.lv[L].hexes) features.push(feature(L, h));
    const hexmaps = {
      zona: zoneId(R), centro_griglia: H.origin(), anno: R.year, parametri: R.T,
      griglia: "HexMaps: Lambert azimutale equivalente (GRS80) centrata su centro_griglia, esagoni a punta in alto, 25 figli per padre",
      fonti: SOURCES, generato: new Date().toISOString()
    };
    download(new Blob([JSON.stringify({ type: "FeatureCollection", hexmaps, features })], { type: "application/geo+json" }), fileId(R) + ".geojson");
  };
  HM.svgText = svgText;
})();
