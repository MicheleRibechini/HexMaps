// Dati di partenza, scaricati al momento: rilievo Terrarium (AWS, senza chiave), localita' OpenStreetMap (Overpass).
(function (G) {
  "use strict";
  const TERRARIUM = G.TERRARIUM_URL || "https://s3.amazonaws.com/elevation-tiles-prod/terrarium";
  const lon2px = (lon, z) => (lon + 180) / 360 * 256 * 2 ** z;
  const lat2py = (lat, z) => (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * 256 * 2 ** z;
  const px2lon = (px, z) => px / (256 * 2 ** z) * 360 - 180;
  const py2lat = (py, z) => Math.atan(Math.sinh(Math.PI * (1 - 2 * py / (256 * 2 ** z)))) * 180 / Math.PI;
  const LATMAX = 85; // le tessere finiscono a 85,05 gradi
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
  // CONCHE SOTTO IL LIVELLO DEL MARE (v0.27): mar Morto, Death Valley, Turpan, Qattara. Nel rilievo largo una regione sotto 0,3 m che non tocca il bordo e' terra se
  // misura tra 500 e 25.000 km² e non scende oltre 600 m: la terra emersa piu' bassa del mondo e' a -430 m circa, quindi piu' giu' e' fondale (Marmara -1.300 m).
  // Sotto i 500 km² (o 30 celle) sono pezzi di fiordi e porti staccati dalla cella grossa; sopra i 25.000 sono mari chiusi (Caspio). Un mare chiuso dentro il riquadro (Marmara) resta mare.
  // Entro 15 km dal mare aperto puo' essere un golfo con lo stretto piu' sottile della cella (Limfjord, Eubea): si lascia com'e'.
  // Con celle oltre 5 km il rilievo largo non distingue: non si guarda. Maschera: 1 = conca, 2 = il suo punto piu' basso, 3 = mare certo
  const LOW = 0.3, floorSea = G => { for (let i = 0; i < G.dem.length; i++) if (!(G.low && G.low[i] && G.low[i] < 3) && G.dem[i] < -5) G.dem[i] = -5; return G; };
  function lowParts(G, each) { const { w, h, dem } = G, seen = new Uint8Array(w * h);
    for (let s = 0; s < dem.length; s++) { if (seen[s] || dem[s] > LOW) continue; const comp = [s]; seen[s] = 1; let min = 0, edge = false;
      for (let k = 0; k < comp.length; k++) { const i = comp[k], r = (i / w) | 0, c = i % w; if (dem[i] < min) min = dem[i]; if (!r || !c || r == h - 1 || c == w - 1) edge = true;
        for (let a = Math.max(0, r - 1); a <= Math.min(h - 1, r + 1); a++) for (let b = Math.max(0, c - 1); b <= Math.min(w - 1, c + 1); b++) { const j = a * w + b; if (!seen[j] && dem[j] <= LOW) { seen[j] = 1; comp.push(j); } } }
      each(comp, min, edge); } }
  // il fondo della conca (il 2% piu' basso) e' il punto dove l'acqua si ferma: da li' non esce
  function markLow(G, comp) { G.low = G.low || new Uint8Array(G.w * G.h); const e = Float32Array.from(comp, i => G.dem[i]).sort()[Math.floor(comp.length * 0.02)]; for (const i of comp) G.low[i] = G.dem[i] <= e ? 2 : 1; }
  function basins(C, cm) { if (cm > 5000) return; const parts = [], open = new Uint8Array(C.w * C.h); lowParts(C, (comp, min, edge) => { const km2 = comp.length * cm * cm / 1e6; if (edge || km2 > 25000 || min < -600) for (const i of comp) open[i] = 1; if (!edge && comp.length >= 30 && km2 >= 500) parts.push([comp, km2, min]); });
    const R = Math.ceil(15000 / cm), near = comp => comp.some(i => { const r = (i / C.w) | 0, c = i % C.w; for (let a = Math.max(0, r - R); a <= Math.min(C.h - 1, r + R); a++) for (let b = Math.max(0, c - R); b <= Math.min(C.w - 1, c + R); b++) if (open[a * C.w + b]) return true; return false; });
    parts.forEach(([comp, km2, min]) => { if (km2 <= 25000 && min > -600) { if (!near(comp)) { markLow(C, comp); (C.closed = C.closed || []).push(comp); } } else { C.low = C.low || new Uint8Array(C.w * C.h); for (const i of comp) C.low[i] = 3; } }); }
  async function demGrid(z, W, S, E, N, onTile) { // onTile(griglia parziale, riquadro del pezzo arrivato): il rilievo si disegna mentre arriva
    const px0 = Math.floor(lon2px(W, z)), px1 = Math.ceil(lon2px(E, z)), py0 = Math.floor(lat2py(N, z)), py1 = Math.ceil(lat2py(S, z));
    const w = px1 - px0, h = py1 - py0, out = new Float32Array(w * h), jobs = [], n = 2 ** z; let got = 0;
    for (let ty = Math.floor(py0 / 256); ty <= Math.floor((py1 - 1) / 256); ty++) for (let tx = Math.floor(px0 / 256); tx <= Math.floor((px1 - 1) / 256); tx++) jobs.push([tx, ty]);
    await Promise.all(jobs.map(async ([tx, ty]) => {
      const t = await tile(z, ((tx % n) + n) % n, ty);
      for (let yy = 0; yy < 256; yy++) { const gy = ty * 256 + yy - py0; if (gy < 0 || gy >= h) continue;
        for (let xx = 0; xx < 256; xx++) { const gx = tx * 256 + xx - px0; if (gx < 0 || gx >= w) continue; out[gy * w + gx] = t[yy * 256 + xx]; } }
      if (onTile) onTile({ w, h, dem: out, z, px0, py0 }, tx * 256 - px0, ty * 256 - py0, ++got / jobs.length);
    }));
    return { w, h, dem: out, px0, py0, z };
  }
  // una domanda a Overpass: prova due server, 45 secondi l'uno
  async function ask(q) {
    for (const u of ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter"]) { const ac = new AbortController(), to = setTimeout(() => ac.abort(), 45000);
      try { const r = await fetch(u, { method: "POST", signal: ac.signal, body: "data=" + encodeURIComponent(q), headers: { "Content-Type": "application/x-www-form-urlencoded" } }); if (r.ok) return (await r.json()).elements; }
      catch (e) { /* prova il prossimo */ } finally { clearTimeout(to); } }
    throw new Error("OpenStreetMap (Overpass) non risponde");
  }
  function overpass(S, W, N, E) {
    // localita' di oggi + segni di storia (genius loci storico): solo nel riquadro, pochi tipi, pochi KB
    const bb = `(${S},${W},${N},${E})`;
    const q = `[out:json][timeout:60];(node["place"~"^(city|town|village|hamlet)$"]${bb};nwr["historic"~"^(castle|city_walls|citywalls|monastery|abbey|fort|church|cathedral|manor|tower|archaeological_site)$"]${bb};nwr["building"~"^(cathedral|basilica)$"]${bb};);out center;`;
    return ask(q);
  }
  // forme fini per il dettaglio L1-L2 (una casella L4, pochi ettari): edifici, usi del suolo, acque, siepi, mura, segni storici
  function fine(S, W, N, E) {
    const bb = `(${S},${W},${N},${E})`;
    const q = `[out:json][timeout:60];(way["building"]${bb};way["landuse"]${bb};rel["landuse"]${bb};way["natural"]${bb};rel["natural"]${bb};way["waterway"]${bb};way["water"]${bb};way["barrier"~"^(hedge|wall|city_wall)$"]${bb};way["historic"]${bb};way["amenity"="place_of_worship"]${bb};way["leisure"~"^(park|garden)$"]${bb};);out geom;`;
    return ask(q);
  }
  // somma verso valle: ogni cella passa la sua acqua a quella dove scende
  const downhill = (acc, hc) => { for (let k = 0; k < acc.length; k++) { const i = hc.order[k]; if (hc.recv[i] >= 0) acc[hc.recv[i]] += acc[i]; } };
  // FIUMI DEL MONDO (v0.29): la stessa regola su tutto il pianeta (64 tessere, celle da ~20 km all'equatore), una volta per sessione. Serve a chi nasce lontano: Nilo, Danubio, Po a valle.
  // L'acqua si ferma nel mare e nelle conche sotto lo zero. acc = km² equivalenti
  const WZ = 3; let world = null;
  function worldRivers(hydro) { return world = world || (async () => { const n = 2 ** WZ, S = 256 * n, dem = new Float32Array(S * S), sink = new Uint8Array(S * S);
    await Promise.all([...Array(n * n).keys()].map(async i => { const x = i % n, y = (i / n) | 0, t = await tile(WZ, x, y); for (let r = 0; r < 256; r++) dem.set(t.subarray(r * 256, r * 256 + 256), (y * 256 + r) * S + x * 256); }));
    for (let i = 0; i < dem.length; i++) if (dem[i] <= 0) { sink[i] = 2; dem[i] = Math.max(dem[i], -5); }
    const acc = await G.HexClimate.worldFlow(dem, S, WZ), hc = await hydro(dem, S, S, sink);
    for (let i = 0; i < acc.length; i++) acc[i] *= (40075 * Math.cos(py2lat(((i / S) | 0) + 0.5, WZ) * Math.PI / 180) / S) ** 2;
    downhill(acc, hc); return { z: WZ, px0: 0, py0: 0, w: S, h: S, acc, recv: hc.recv, world: true }; })().catch(e => { world = null; throw e; }); }
  // fiumi che entrano: dove una cella del rilievo grosso B con almeno min km² scende dentro il riquadro g. Il punto d'ingresso e' la cella di bordo piu' bassa entro reach metri,
  // contando 1,5 m in piu' per ogni km di distanza (a parita' vince la piu' vicina). Restituisce [[cella, km²]]
  function inflows(B, g, cm, min, reach) { if (!B) return []; const f = 2 ** (g.z - B.z), turn = B.w * f, res = new Map(), R0 = Math.round(reach / cm), H = g.h - 1, W = g.w - 1;
    const at = i => { let x = (B.px0 + i % B.w + .5) * f - g.px0; if (B.world) x -= Math.round((x - g.w / 2) / turn) * turn; return [(B.py0 + ((i / B.w) | 0) + .5) * f - g.py0, x]; }, inside = ([r, c]) => r >= 0 && c >= 0 && r < g.h && c < g.w;
    for (let i = 0; i < B.acc.length; i++) { const km2 = B.acc[i], j = B.recv[i]; if (km2 < min || j < 0) continue; const b = at(j); if (!inside(b) || inside(at(i))) continue;
      const r0 = Math.min(H, Math.max(0, Math.round(b[0]))), c0 = Math.min(W, Math.max(0, Math.round(b[1]))); let best = -1, bz = Infinity;
      const see = (r, c) => { const k = r * g.w + c, z = g.dem[k] + (B.world ? 0.0015 * cm * Math.hypot(r - r0, c - c0) : 0); if (z < bz && !(B.world && g.dem[k] <= 0.3)) { bz = z; best = k; } };
      for (let r = Math.max(0, r0 - R0); r <= Math.min(H, r0 + R0); r++) { const step = r == 0 || r == H ? 1 : W; for (let c = step == 1 ? Math.max(0, c0 - R0) : 0; c <= (step == 1 ? Math.min(W, c0 + R0) : W); c += step) if (Math.abs(c - c0) <= R0) see(r, c); }
      if (best >= 0) res.set(best, Math.max(res.get(best) || 0, km2)); }
    return [...res.entries()]; }
  // b: {W,E,S,N} in gradi. opt: {maxPx, osm}. Restituisce l'input del motore + la geometria della griglia.
  async function loadArea(b, opt, log, onTile) {
    const mx = (b.E - b.W) * 0.08, my = (b.N - b.S) * 0.08, W = b.W - mx, E = b.E + mx, S = Math.max(-LATMAX, b.S - my), N = Math.min(LATMAX, b.N + my), maxPx = opt.maxPx || 760;
    if (N - S < 1e-6) throw new Error("qui non c'è rilievo: i dati si fermano a 85° di latitudine");
    let z = 13; while (z > 3 && ((lon2px(E, z) - lon2px(W, z)) > maxPx || (lat2py(S, z) - lat2py(N, z)) > maxPx)) z--;
    // dettaglio minimo scelto: non serve una cella piu' fine di cmWant, ma il motore vuole almeno ~220 celle sul lato
    if (opt.cmWant) { const cl = Math.cos((S + N) / 2 * Math.PI / 180); while (z > 3 && 156543.034 * cl / 2 ** (z - 1) <= opt.cmWant && (lon2px(E, z - 1) - lon2px(W, z - 1)) >= 220) z--; }
    log(`Scarico il rilievo (zoom ${z})…`); const Gd = await demGrid(z, W, S, E, N, onTile);
    const lat = (S + N) / 2, cm = 156543.034 * Math.cos(lat * Math.PI / 180) / 2 ** z;
    const A = { w: Gd.w, h: Gd.h, cm, dem: Gd.dem, inflow: [], places: [], grid: { z, px0: Gd.px0, py0: Gd.py0 } };
    log(`Griglia ${Gd.w}×${Gd.h} celle da ${cm.toFixed(0)} m.`);
    try { A.clim = await G.HexClimate.forGrid({ ...A.grid, w: Gd.w, h: Gd.h }); const k = G.HexClimate.here(A.clim, lat, (W + E) / 2, Gd.dem[(Gd.h >> 1) * Gd.w + (Gd.w >> 1)]); log(`Clima stimato al centro: pioggia ${Math.round(k.P / 10) * 10} mm l'anno, ${Math.round(k.T)} °C, ${Math.round(k.Q / 10) * 10} mm scorrono nei fiumi.`); }
    catch (e) { log("Clima non stimato, uso quello della Toscana: " + e.message); }
    // contesto largo e grossolano, per i fiumi che entrano da fuori
    const zc0 = Math.min(5, z - 1); let zc = Math.max(zc0, z - 3); const pad = 2; // gradi attorno alla zona: piu' lontano ci pensano i fiumi del mondo. L10 (zoom 4): contesto a zoom 3
    const cnt = zz => Math.ceil((lon2px(E + pad, zz) - lon2px(W - pad, zz)) / 256 + 1) * Math.ceil((lat2py(S - pad, zz) - lat2py(N + pad, zz)) / 256 + 1);
    while (zc > zc0 && cnt(zc) > 36) zc--;
    const big = A.clim && zc > WZ ? worldRivers(opt.hydroWorld || G.hydroCore).catch(e => { log("Grandi fiumi da lontano non disponibili: " + e.message); return null; }) : null;
    log(`Scarico il rilievo largo per i fiumi da monte (zoom ${zc})…`);
    try {
      const C = await demGrid(zc, W - pad, Math.min(79, Math.max(-80, S - pad)), E + pad, Math.max(-79, Math.min(80, N + pad)), opt.onWide), cmc = 156543.034 * Math.cos(lat * Math.PI / 180) / 2 ** zc, fz = 2 ** (z - zc); basins(C, cmc);
      if (C.low) { let dry = false; lowParts(Gd, comp => { let n = 0, m = 0; for (const i of comp) { const r = Math.floor((Gd.py0 + (i / Gd.w | 0)) / fz) - C.py0, c = Math.floor((Gd.px0 + i % Gd.w) / fz) - C.px0; if (r >= 0 && c >= 0 && r < C.h && c < C.w ) { const v = C.low[r * C.w + c]; if (v == 3) m++; else if (v) n++; } }
        if (n * 2 > comp.length) { markLow(Gd, comp); dry = true; } else if (m * 2 > comp.length) { Gd.low = Gd.low || new Uint8Array(Gd.w * Gd.h); for (const i of comp) Gd.low[i] = 3; } }); A.low = Gd.low; if (dry) log("Conca sotto il livello del mare, chiusa: è terra, non mare."); }
      floorSea(Gd); floorSea(C);
      // i fiumi che nascono fuori anche dal rilievo largo arrivano dal mondo intero, con la stessa regola
      const ck = cmc * cmc / 1e6, far = big ? inflows(await big, C, cmc, 5000, 60000) : [], ns = far.length ? new Uint8Array(C.w * C.h) : null;
      for (const [i0] of far) { const r0 = (i0 / C.w) | 0, c0 = i0 % C.w, R0 = Math.round(60000 / cmc); for (let r = Math.max(0, r0 - R0); r <= Math.min(C.h - 1, r0 + R0); r++) for (let c = Math.max(0, c0 - R0); c <= Math.min(C.w - 1, c0 + R0); c++) { const i = r * C.w + c; if ((!r || !c || r == C.h - 1 || c == C.w - 1)) ns[i] = 1; } }
      const drain = () => (opt.hydro || G.hydroCore)(C.dem, C.w, C.h, C.low, ns);
      let hc = await drain(); // opt.hydro: lo stesso calcolo in un worker, la pagina non si ferma
      const wide = A.clim && await G.HexClimate.forGrid(C), own = wide ? G.HexClimate.cells(wide, C.dem).flow : new Float32Array(C.w * C.h).fill(1); for (const [i, k] of far) own[i] += k / ck; let acc = own.slice(); downhill(acc, hc);
      // una conca chiusa trattiene solo l'acqua che l'aria puo' toglierle: se ne arriva di piu' si riempie e il fiume prosegue (Fayum accanto al Nilo); se no l'acqua si ferma li' (mar Morto)
      if (wide && C.closed) { let over = false; for (const comp of C.closed) { let q = 0, m = comp[0]; for (const i of comp) { if (C.low[i] == 2) q += acc[i]; if (C.dem[i] < C.dem[m]) m = i; }
          const k = G.HexClimate.here(wide, py2lat(C.py0 + ((m / C.w) | 0), zc), px2lon(C.px0 + m % C.w, zc), 0); if (q > comp.length * Math.max(0, G.HexClimate.evap(k.T) - k.P) / G.HexClimate.Q0) { over = true; for (const i of comp) C.low[i] = 1; } }
        if (over) { hc = await drain(); acc = own.slice(); downhill(acc, hc); } }
      if (Gd.low && C.low) for (let i = 0; i < Gd.low.length; i++) if (Gd.low[i] == 2) { const r = Math.floor((Gd.py0 + ((i / Gd.w) | 0)) / fz) - C.py0, c = Math.floor((Gd.px0 + i % Gd.w) / fz) - C.px0; let sink = false; for (let a = Math.max(0, r - 3); a <= Math.min(C.h - 1, r + 3); a++) for (let b = Math.max(0, c - 3); b <= Math.min(C.w - 1, c + 3); b++) if (C.low[a * C.w + b] == 2) sink = true; if (!sink) Gd.low[i] = 1; }
      for (let k = 0; k < acc.length; k++) acc[k] *= ck;
      A.inflow = inflows({ ...C, acc, recv: hc.recv }, Gd, cm, 300, 5000);
      if (A.inflow.length) log(`Fiumi in entrata: ${A.inflow.length}, i maggiori ${[...A.inflow].sort((a, b) => b[1] - a[1]).slice(0, 5).map(x => Math.round(G.HexClimate.cubicMetres(x[1])).toLocaleString("it") + " m³/s").join(", ")}`);
    } catch (e) { floorSea(Gd); log("Contesto per i fiumi non disponibile: " + e.message); }
    if (A.clim) Object.assign(A, G.HexClimate.cells(A.clim, Gd.dem));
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
        log(`${A.places.length} località OSM, ${hist.length} segni storici (${iso} isolati).`); }
      catch (e) { log(e.message + ": proseguo con i soli siti dal rilievo."); } }
    return A;
  }
  G.HexData = { tile, demGrid, overpass, fine, loadArea, worldRivers, lon2px, lat2py, px2lon, py2lat };
})(window);
