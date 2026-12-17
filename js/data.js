// Dati di partenza, scaricati al momento: rilievo Terrarium (AWS, senza chiave), localita' OpenStreetMap (Overpass).
(function (G) {
  "use strict";
  const TERRARIUM = G.TERRARIUM_URL || "https://s3.amazonaws.com/elevation-tiles-prod/terrarium";
  const lon2px = (lon, z) => (lon + 180) / 360 * 256 * 2 ** z;
  const lat2py = (lat, z) => (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * 256 * 2 ** z;
  const px2lon = (px, z) => px / (256 * 2 ** z) * 360 - 180;
  const py2lat = (py, z) => Math.atan(Math.sinh(Math.PI * (1 - 2 * py / (256 * 2 ** z)))) * 180 / Math.PI;
  const cache = new Map();
  async function tile(z, x, y) {
    const k = z + "/" + x + "/" + y; if (cache.has(k)) return cache.get(k);
    const p = (async () => {
      const r = await fetch(`${TERRARIUM}/${z}/${x}/${y}.png`); if (!r.ok) throw new Error("rilievo non disponibile (" + r.status + ")");
      const bm = await createImageBitmap(await r.blob(), { colorSpaceConversion: "none", premultiplyAlpha: "none" });
      const cv = new OffscreenCanvas(256, 256), cx = cv.getContext("2d", { willReadFrequently: true }); cx.drawImage(bm, 0, 0);
      const d = cx.getImageData(0, 0, 256, 256).data, o = new Float32Array(65536);
      for (let i = 0; i < 65536; i++) o[i] = d[i * 4] * 256 + d[i * 4 + 1] + d[i * 4 + 2] / 256 - 32768;
      return o; })();
    cache.set(k, p); if (cache.size > 400) cache.delete(cache.keys().next().value);
    p.catch(() => cache.delete(k)); return p;
  }
  async function demGrid(z, W, S, E, N) {
    const px0 = Math.floor(lon2px(W, z)), px1 = Math.ceil(lon2px(E, z)), py0 = Math.floor(lat2py(N, z)), py1 = Math.ceil(lat2py(S, z));
    const w = px1 - px0, h = py1 - py0, out = new Float32Array(w * h), jobs = [], n = 2 ** z;
    for (let ty = Math.floor(py0 / 256); ty <= Math.floor((py1 - 1) / 256); ty++) for (let tx = Math.floor(px0 / 256); tx <= Math.floor((px1 - 1) / 256); tx++) jobs.push([tx, ty]);
    await Promise.all(jobs.map(async ([tx, ty]) => {
      const t = await tile(z, ((tx % n) + n) % n, ty);
      for (let yy = 0; yy < 256; yy++) { const gy = ty * 256 + yy - py0; if (gy < 0 || gy >= h) continue;
        for (let xx = 0; xx < 256; xx++) { const gx = tx * 256 + xx - px0; if (gx < 0 || gx >= w) continue; out[gy * w + gx] = t[yy * 256 + xx]; } }
    }));
    for (let i = 0; i < out.length; i++) if (out[i] < -5) out[i] = -5;
    return { w, h, dem: out, px0, py0, z, tiles: jobs.length };
  }
  async function overpass(S, W, N, E) {
    const q = `[out:json][timeout:60];node["place"~"^(city|town|village|hamlet)$"](${S},${W},${N},${E});out;`;
    for (const u of ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter"]) {
      try { const ac = new AbortController(), to = setTimeout(() => ac.abort(), 45000);
        const r = await fetch(u, { method: "POST", signal: ac.signal, body: "data=" + encodeURIComponent(q), headers: { "Content-Type": "application/x-www-form-urlencoded" } });
        clearTimeout(to); if (r.ok) return (await r.json()).elements; } catch (e) { /* prova il prossimo */ }
    }
    throw new Error("OpenStreetMap (Overpass) non risponde");
  }
  // b: {W,E,S,N} in gradi. opt: {maxPx, osm}. Restituisce l'input del motore + la geometria della griglia.
  async function loadArea(b, opt, log) {
    const mx = (b.E - b.W) * 0.08, my = (b.N - b.S) * 0.08, W = b.W - mx, E = b.E + mx, S = b.S - my, N = b.N + my, maxPx = opt.maxPx || 760;
    let z = 13; while (z > 6 && ((lon2px(E, z) - lon2px(W, z)) > maxPx || (lat2py(S, z) - lat2py(N, z)) > maxPx)) z--;
    log(`Scarico il rilievo (zoom ${z})…`); const Gd = await demGrid(z, W, S, E, N);
    const lat = (S + N) / 2, cm = 156543.034 * Math.cos(lat * Math.PI / 180) / 2 ** z;
    const A = { w: Gd.w, h: Gd.h, cm, dem: Gd.dem, inflow: [], places: [], crop: [0, Gd.h, 0, Gd.w], grid: { z, px0: Gd.px0, py0: Gd.py0 } };
    log(`Griglia ${Gd.w}×${Gd.h} celle da ${cm.toFixed(0)} m.`);
    // contesto largo e grossolano, per i fiumi che entrano da fuori
    let zc = Math.max(5, z - 3); const pad = 4;
    const cnt = zz => Math.ceil((lon2px(E + pad, zz) - lon2px(W - pad, zz)) / 256 + 1) * Math.ceil((lat2py(S - pad, zz) - lat2py(N + pad, zz)) / 256 + 1);
    while (zc > 5 && cnt(zc) > 36) zc--;
    log(`Scarico il rilievo largo per i fiumi da monte (zoom ${zc})…`);
    try {
      const C = await demGrid(zc, W - pad, Math.max(-80, S - pad), E + pad, Math.min(80, N + pad)), cmc = 156543.034 * Math.cos(lat * Math.PI / 180) / 2 ** zc, hc = G.hydroCore(C.dem, C.w, C.h);
      const acc = new Float32Array(C.w * C.h).fill(1); for (let k = 0; k < acc.length; k++) { const i = hc.order[k]; if (hc.recv[i] >= 0) acc[hc.recv[i]] += acc[i]; }
      const f = 2 ** (z - zc), toF = i => { const r = (i / C.w) | 0, c = i % C.w; return [((C.py0 + r + .5) * f) - Gd.py0, ((C.px0 + c + .5) * f) - Gd.px0]; };
      const inside = ([r, c]) => r >= 0 && c >= 0 && r < Gd.h && c < Gd.w, res = new Map();
      for (let i = 0; i < acc.length; i++) { const km2 = acc[i] * (cmc * cmc / 1e6); if (km2 < 300) continue; const j = hc.recv[i]; if (j < 0) continue;
        const a_ = toF(i), b_ = toF(j); if (inside(a_) || !inside(b_)) continue;
        const r0 = Math.min(Gd.h - 1, Math.max(0, Math.round(b_[0]))), c0 = Math.min(Gd.w - 1, Math.max(0, Math.round(b_[1]))), R0 = Math.round(5000 / cm); let best = -1;
        for (let r = Math.max(0, r0 - R0); r <= Math.min(Gd.h - 1, r0 + R0); r++) for (let c = Math.max(0, c0 - R0); c <= Math.min(Gd.w - 1, c0 + R0); c++)
          if (r == 0 || c == 0 || r == Gd.h - 1 || c == Gd.w - 1) { const k = r * Gd.w + c; if (best < 0 || Gd.dem[k] < Gd.dem[best]) best = k; }
        if (best >= 0) res.set(best, Math.max(res.get(best) || 0, km2)); }
      A.inflow = [...res.entries()];
      if (A.inflow.length) log(`Fiumi in entrata: ${A.inflow.map(x => Math.round(x[1]).toLocaleString("it") + " km²").join(", ")}`);
    } catch (e) { log("Contesto per i fiumi non disponibile: " + e.message); }
    if (opt.osm) { log("Chiedo le località a OpenStreetMap…");
      try { const els = await overpass(S, W, N, E);
        for (const e of els) A.places.push({ x: lon2px(e.lon, z) - Gd.px0, y: lat2py(e.lat, z) - Gd.py0, cls: e.tags.place, name: e.tags.name || "" });
        log(`${A.places.length} località OSM.`); }
      catch (e) { log(e.message + ": proseguo con i soli siti dal rilievo."); } }
    return A;
  }
  G.HexData = { tile, demGrid, overpass, loadArea, lon2px, lat2py, px2lon, py2lat };
})(window);
