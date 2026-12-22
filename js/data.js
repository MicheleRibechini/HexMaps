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
  async function demGrid(z, W, S, E, N, onTile) { // onTile(griglia parziale, riquadro del pezzo arrivato): il rilievo si disegna mentre arriva
    const px0 = Math.floor(lon2px(W, z)), px1 = Math.ceil(lon2px(E, z)), py0 = Math.floor(lat2py(N, z)), py1 = Math.ceil(lat2py(S, z));
    const w = px1 - px0, h = py1 - py0, out = new Float32Array(w * h), jobs = [], n = 2 ** z; let got = 0;
    for (let ty = Math.floor(py0 / 256); ty <= Math.floor((py1 - 1) / 256); ty++) for (let tx = Math.floor(px0 / 256); tx <= Math.floor((px1 - 1) / 256); tx++) jobs.push([tx, ty]);
    await Promise.all(jobs.map(async ([tx, ty]) => {
      const t = await tile(z, ((tx % n) + n) % n, ty);
      for (let yy = 0; yy < 256; yy++) { const gy = ty * 256 + yy - py0; if (gy < 0 || gy >= h) continue;
        for (let xx = 0; xx < 256; xx++) { const gx = tx * 256 + xx - px0; if (gx < 0 || gx >= w) continue; out[gy * w + gx] = Math.max(-5, t[yy * 256 + xx]); } }
      if (onTile) onTile({ w, h, dem: out, z, px0, py0 }, tx * 256 - px0, ty * 256 - py0, ++got / jobs.length);
    }));
    return { w, h, dem: out, px0, py0, z, tiles: jobs.length };
  }
  async function overpass(S, W, N, E) {
    // localita' di oggi + segni di storia (genius loci storico): solo nel riquadro, pochi tipi, pochi KB
    const bb = `(${S},${W},${N},${E})`;
    const q = `[out:json][timeout:60];(node["place"~"^(city|town|village|hamlet)$"]${bb};nwr["historic"~"^(castle|city_walls|citywalls|monastery|abbey|fort|church|cathedral|manor|tower|archaeological_site)$"]${bb};nwr["building"~"^(cathedral|basilica)$"]${bb};);out center;`;
    for (const u of ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter"]) {
      try { const ac = new AbortController(), to = setTimeout(() => ac.abort(), 45000);
        const r = await fetch(u, { method: "POST", signal: ac.signal, body: "data=" + encodeURIComponent(q), headers: { "Content-Type": "application/x-www-form-urlencoded" } });
        clearTimeout(to); if (r.ok) return (await r.json()).elements; } catch (e) { /* prova il prossimo */ }
    }
    throw new Error("OpenStreetMap (Overpass) non risponde");
  }
  // forme fini per il dettaglio L1-L3 (una casella L4, pochi ettari): edifici, usi del suolo, acque, siepi, mura, segni storici
  async function fine(S, W, N, E) {
    const bb = `(${S},${W},${N},${E})`;
    const q = `[out:json][timeout:60];(way["building"]${bb};way["landuse"]${bb};rel["landuse"]${bb};way["natural"]${bb};rel["natural"]${bb};way["waterway"]${bb};way["water"]${bb};way["barrier"~"^(hedge|wall|city_wall)$"]${bb};way["historic"]${bb};way["amenity"="place_of_worship"]${bb};way["leisure"~"^(park|garden)$"]${bb};);out geom;`;
    for (const u of ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter"]) {
      try { const ac = new AbortController(), to = setTimeout(() => ac.abort(), 45000);
        const r = await fetch(u, { method: "POST", signal: ac.signal, body: "data=" + encodeURIComponent(q), headers: { "Content-Type": "application/x-www-form-urlencoded" } });
        clearTimeout(to); if (r.ok) return (await r.json()).elements; } catch (e) { /* prova il prossimo */ }
    }
    throw new Error("OpenStreetMap (Overpass) non risponde");
  }
  // b: {W,E,S,N} in gradi. opt: {maxPx, osm}. Restituisce l'input del motore + la geometria della griglia.
  async function loadArea(b, opt, log, onTile) {
    const mx = (b.E - b.W) * 0.08, my = (b.N - b.S) * 0.08, W = b.W - mx, E = b.E + mx, S = b.S - my, N = b.N + my, maxPx = opt.maxPx || 760;
    let z = 13; while (z > 3 && ((lon2px(E, z) - lon2px(W, z)) > maxPx || (lat2py(S, z) - lat2py(N, z)) > maxPx)) z--;
    // dettaglio minimo scelto: non serve una cella piu' fine di cmWant, ma il motore vuole almeno ~220 celle sul lato
    if (opt.cmWant) { const cl = Math.cos((S + N) / 2 * Math.PI / 180); while (z > 3 && 156543.034 * cl / 2 ** (z - 1) <= opt.cmWant && (lon2px(E, z - 1) - lon2px(W, z - 1)) >= 220) z--; }
    log(`Scarico il rilievo (zoom ${z})…`); const Gd = await demGrid(z, W, S, E, N, onTile);
    const lat = (S + N) / 2, cm = 156543.034 * Math.cos(lat * Math.PI / 180) / 2 ** z;
    const A = { w: Gd.w, h: Gd.h, cm, dem: Gd.dem, inflow: [], places: [], crop: [0, Gd.h, 0, Gd.w], grid: { z, px0: Gd.px0, py0: Gd.py0 } };
    log(`Griglia ${Gd.w}×${Gd.h} celle da ${cm.toFixed(0)} m.`);
    // contesto largo e grossolano, per i fiumi che entrano da fuori
    const zc0 = Math.min(5, z - 1); let zc = Math.max(zc0, z - 3); const pad = 4; // L10 (zoom 4): contesto a zoom 3
    const cnt = zz => Math.ceil((lon2px(E + pad, zz) - lon2px(W - pad, zz)) / 256 + 1) * Math.ceil((lat2py(S - pad, zz) - lat2py(N + pad, zz)) / 256 + 1);
    while (zc > zc0 && cnt(zc) > 36) zc--;
    log(`Scarico il rilievo largo per i fiumi da monte (zoom ${zc})…`);
    try {
      const C = await demGrid(zc, W - pad, Math.max(-80, S - pad), E + pad, Math.min(80, N + pad), opt.onWide), cmc = 156543.034 * Math.cos(lat * Math.PI / 180) / 2 ** zc, hc = await (opt.hydro || G.hydroCore)(C.dem, C.w, C.h); // opt.hydro: lo stesso calcolo in un worker, la pagina non si ferma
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
        // pesi storici (ipotesi): mura e cattedrali 3, castelli e abbazie 2, forti 1, chiese storiche, manieri, torri e siti archeologici 0,5
        const HW = { city_walls: 3, citywalls: 3, cathedral: 3, basilica: 2, castle: 2, monastery: 2, abbey: 2, fort: 1, church: 0.5, manor: 0.5, tower: 0.5, archaeological_site: 0.5 };
        const hist = [];
        for (const e of els) { const lat_ = e.lat ?? (e.center && e.center.lat), lon_ = e.lon ?? (e.center && e.center.lon); if (lat_ == null) continue; const t = e.tags || {};
          if (t.place) A.places.push({ x: lon2px(lon_, z) - Gd.px0, y: lat2py(lat_, z) - Gd.py0, cls: t.place, name: t.name || "", lat: lat_, lon: lon_, hist: 0 });
          else { const w = HW[t.historic] || HW[t.building] || 0; if (w) hist.push({ lat: lat_, lon: lon_, w, name: t.name || "", kind: t.historic || t.building }); } }
        // ogni segno storico va alla localita' piu' vicina entro 1,5 km; se non ce n'e' (abbazia o castello isolato) diventa un sito a se'
        let iso = 0;
        for (const h of hist) { let best = null, bd = 1.5; for (const p of A.places) { const d = Math.hypot((p.lat - h.lat) * 111.2, (p.lon - h.lon) * 111.2 * Math.cos(h.lat * Math.PI / 180)); if (d < bd) { bd = d; best = p; } }
          if (best) best.hist += h.w; else if (h.w >= 2) { A.places.push({ x: lon2px(h.lon, z) - Gd.px0, y: lat2py(h.lat, z) - Gd.py0, cls: "hamlet", name: h.name, lat: h.lat, lon: h.lon, hist: h.w }); iso++; } }
        A.hist = hist.length;
        log(`${A.places.length} località OSM, ${hist.length} segni storici (${iso} isolati).`); }
      catch (e) { log(e.message + ": proseguo con i soli siti dal rilievo."); } }
    return A;
  }
  G.HexData = { tile, demGrid, overpass, fine, loadArea, lon2px, lat2py, px2lon, py2lat };
})(window);
