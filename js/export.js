// HexMaps: esportazione. SVG (la scena la dipinge il pennello SVG di draw.js), PNG, GeoJSON.
(function () {
  "use strict";
  const HM = window.HM, { H, $, st, geo, COV, TER, ROADN, STEPS, rasterStep, mapRender, inkCanvas, INK_DEFS, sceneSvg } = HM;
  const SOURCES = "Fonti: rilievo Terrain Tiles (Mapzen/AWS); forme fini © OpenStreetMap contributors, licenza ODbL";
  // ---------------------------------------------------------------- esportazione SVG e PNG
  function svgText(noInk) {
    const R = st.res, sc = sceneSvg(), L = sc.L, id = H.id(R.sel.L, R.sel.q, R.sel.r), ink = st.sepia && !noInk;
    const defs = ink ? INK_DEFS : "", body = ink ? `<g filter="url(#ink)">\n${sc.body}\n</g>` : sc.body;
    return { svg: `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${sc.vw} ${sc.vh}" width="${Math.round(1600 * sc.w / Math.max(sc.w, sc.hh))}" height="${Math.round(1600 * sc.hh / Math.max(sc.w, sc.hh))}">\n<title>HexMaps ${id}, anno ${R.year}, caselle L${L}</title>\n<!-- coordinate: metri della griglia HexMaps (LAEA centrata su ${H.origin().map(v => v.toFixed(5)).join(", ")}), y verso sud. ${SOURCES} -->\n${defs ? `<defs>${defs}</defs>\n` : ""}${body}\n</svg>`, name: `hexmaps-${id.replace(/:/g, "_")}-${R.year}-L${L}` };
  }
  // un file da un blob o da un indirizzo data:
  const download = (src, name) => { const a = document.createElement("a"), u = typeof src == "string" ? src : URL.createObjectURL(src); a.href = u; a.download = name; a.click(); if (u != src) setTimeout(() => URL.revokeObjectURL(u), 5000); };
  $("exsvg").onclick = () => { if (!st.res) return; const { svg, name } = svgText(); download(new Blob([svg], { type: "image/svg+xml" }), name + ".svg"); };
  $("expng").onclick = () => { if (!st.res) return; const R = st.res, id = H.id(R.sel.L, R.sel.q, R.sel.r).replace(/:/g, "_");
    const save = (cv, nm) => { if (st.sepia) inkCanvas(cv); cv.toBlob(b => download(b, nm + ".png")); };
    if (st.step < 7) { if (!R.rasters[st.step]) R.rasters[st.step] = st.step == 6 ? mapRender() : rasterStep(st.step); const nm = `hexmaps-${id}-${R.year}-${STEPS[st.step][0].replace(/^\d+ /, "").toLowerCase()}`;
      if (!st.sepia) { download(R.rasters[st.step], nm + ".png"); return; }
      const ri = new Image(); ri.onload = () => { const cv = document.createElement("canvas"); cv.width = ri.width; cv.height = ri.height; cv.getContext("2d").drawImage(ri, 0, 0); save(cv, nm); }; ri.src = R.rasters[st.step]; return; }
    const { svg, name } = svgText(true), im = new Image(), u = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
    im.onload = () => { const cv = document.createElement("canvas"), k = 2400 / Math.max(im.width, im.height); cv.width = im.width * k; cv.height = im.height * k; const x = cv.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, cv.width, cv.height); x.drawImage(im, 0, 0, cv.width, cv.height); URL.revokeObjectURL(u);
      save(cv, name); };
    im.src = u; };
  // ---------------------------------------------------------------- esportazione GeoJSON (i livelli fino a 60.000 caselle: oltre, il file non si apre)
  $("export").onclick = () => {
    if (!st.res) return; const R = st.res, feats = [];
    for (let L = R.Lmin; L <= R.Lsel; L++) if (R.lv[L].hexes.length <= 60000) for (const h of R.lv[L].hexes) { const v = geo(L, h.q, h.r).v.map(([la, lo]) => [+lo.toFixed(6), +la.toFixed(6)]); v.push(v[0]); const t = h.n || 1;
      feats.push({ type: "Feature", geometry: { type: "Polygon", coordinates: [v] }, properties: { id: H.id(L, h.q, h.r), livello: L, padre: L < 10 ? H.id(L + 1, ...H.parent(h.q, h.r)) : null, terreno: TER[h.ter][0], copertura: COV[h.cov][0], quote_copertura: Object.fromEntries(COV.map((c, k) => [c[0], +(h.cnt[k] / t * 100).toFixed(1)]).filter(e => e[1] > 0)), ponte: !!h.bridge, quota_m: Math.round(h.elev), pendenza_pct: +h.slope.toFixed(1), marcia: h.pace, strada: ROADN[h.road], fiume_bacino_km2: Math.round(h.riv), navigabile: !!h.nav, abitanti: Math.round(h.pop || 0), citta: !!h.town, nome: h.name || "" } }); }
    const meta = { zona: H.id(R.sel.L, R.sel.q, R.sel.r), centro_griglia: H.origin(), anno: R.year, archetipo: R.arch, parametri: R.T, griglia: "HexMaps: Lambert azimutale equivalente (GRS80) centrata su centro_griglia, esagoni a punta in alto, 25 figli per padre", fonti: SOURCES, generato: new Date().toISOString() };
    const blob = new Blob([JSON.stringify({ type: "FeatureCollection", hexmaps: meta, features: feats })], { type: "application/geo+json" });
    download(blob, `hexmaps-${meta.zona.replace(/:/g, "_")}-${R.year}.geojson`);
  };
  HM.svgText = svgText;
})();
