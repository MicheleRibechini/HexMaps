// HexMaps: esportazione. SVG (la scena la dipinge il pennello SVG di brushes.js), PNG, GeoJSON.
(function () {
  "use strict";
  const HM = window.HM, { H, $, st, geo, COV, TER, ROADN, STEPS, rasterStep, mapRender, inkCanvas, INK_DEFS, sceneSvg } = HM;
  const SOURCES = "Fonti: rilievo Terrain Tiles (Mapzen/AWS); forme fini © OpenStreetMap contributors, licenza ODbL";
  const zoneId = R => H.id(R.sel.L, R.sel.q, R.sel.r), fileId = R => `hexmaps-${zoneId(R).replace(/:/g, "_")}-${R.year}`;
  // un file da un blob o da un indirizzo data:
  function download(src, name) {
    const a = document.createElement("a"), u = typeof src == "string" ? src : URL.createObjectURL(src); a.href = u; a.download = name; a.click();
    if (u != src) setTimeout(() => URL.revokeObjectURL(u), 5000);
  }

  // ---------------------------------------------------------------- SVG
  function svgText(noInk) {
    const R = st.res, { L, vw, vh, w, hh, body } = sceneSvg(), ink = st.sepia && !noInk, size = v => Math.round(1600 * v / Math.max(w, hh));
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

  // ---------------------------------------------------------------- PNG: il passo mostrato, o la mappa a esagoni (lato lungo 2400 pixel, fondo bianco)
  function savePng(cv, name) { if (st.sepia) inkCanvas(cv); cv.toBlob(b => download(b, name + ".png")); }
  // un'immagine su una tela, ingrandita di k(immagine), su un fondo o senza (i passi tengono le parti trasparenti fuori zona)
  function withCanvas(src, k, paper, then) {
    const im = new Image();
    im.onload = () => {
      const cv = document.createElement("canvas"), f = k(im); cv.width = im.width * f; cv.height = im.height * f;
      const x = cv.getContext("2d"); if (paper) { x.fillStyle = paper; x.fillRect(0, 0, cv.width, cv.height); }
      x.drawImage(im, 0, 0, cv.width, cv.height); then(cv);
    };
    im.src = src;
  }
  $("expng").onclick = () => {
    if (!st.res) return;
    const R = st.res, k = st.step;
    if (k < 7) {
      const src = R.rasters[k] = R.rasters[k] || (k == 6 ? mapRender() : rasterStep(k)), name = `${fileId(R)}-${STEPS[k][0].replace(/^\d+ /, "").toLowerCase()}`;
      if (st.sepia) withCanvas(src, () => 1, null, cv => savePng(cv, name)); else download(src, name + ".png");
      return;
    }
    const { svg, name } = svgText(true), u = URL.createObjectURL(svgBlob(svg));
    withCanvas(u, im => 2400 / Math.max(im.width, im.height), "#fff", cv => { URL.revokeObjectURL(u); savePng(cv, name); });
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
