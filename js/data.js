// Dati di partenza, scaricati al momento: rilievo Terrarium (AWS, senza chiave), forme di OpenStreetMap (Overpass). L'area intera la prepara area.js.
(function (G) {
  "use strict";
  const TERRARIUM = G.TERRARIUM_URL || "https://s3.amazonaws.com/elevation-tiles-prod/terrarium";
  const world = G.HexWorld.world, RISE = world && world.rise || 0; // di quanto sale il mare
  // gradi e pixel del mondo a un certo zoom (proiezione Web Mercator)
  const lon2px = (lon, z) => (lon + 180) / 360 * 256 * 2 ** z;
  const lat2py = (lat, z) => (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * 256 * 2 ** z;
  const px2lon = (px, z) => px / (256 * 2 ** z) * 360 - 180;
  const py2lat = (py, z) => Math.atan(Math.sinh(Math.PI * (1 - 2 * py / (256 * 2 ** z)))) * 180 / Math.PI;

  const cellSize = (lat, z) => 156543.034 * Math.cos(lat * Math.PI / 180) / 2 ** z; // lato di una cella del rilievo, in metri

  // una tessera di 256 × 256 quote in metri; le ultime 400 restano in memoria
  const cache = new Map();
  async function fetchTile(z, x, y) {
    const r = await fetch(`${world && world.has(z, x, y) ? world.dir : TERRARIUM}/${z}/${x}/${y}.png`); if (!r.ok) throw new Error("rilievo non disponibile (" + r.status + ")");
    const bm = await createImageBitmap(await r.blob(), { colorSpaceConversion: "none", premultiplyAlpha: "none" });
    const cx = new OffscreenCanvas(256, 256).getContext("2d", { willReadFrequently: true }); cx.drawImage(bm, 0, 0);
    const d = cx.getImageData(0, 0, 256, 256).data, o = new Float32Array(65536);
    for (let i = 0; i < 65536; i++) o[i] = d[i * 4] * 256 + d[i * 4 + 1] + d[i * 4 + 2] / 256 - 32768 - RISE;
    return o;
  }
  // un pezzo di una tessera piu' larga, ingrandito
  async function zoomed(z, x, y, up) {
    const f = 2 ** up, t = await tile(z - up, x >> up, y >> up), x0 = x % f * 256 / f, y0 = y % f * 256 / f, o = new Float32Array(65536);
    for (let i = 0; i < 65536; i++) o[i] = t[(y0 + ((i >> 8) / f | 0)) * 256 + x0 + ((i & 255) / f | 0)];
    return o;
  }
  async function tile(z, x, y) {
    const up = world ? z - world.top : 0; if (up > 0 && world.has(world.top, x >> up, y >> up)) return zoomed(z, x, y, up);
    const k = z + "/" + x + "/" + y; if (cache.has(k)) return cache.get(k);
    const p = fetchTile(z, x, y); cache.set(k, p); if (cache.size > 400) cache.delete(cache.keys().next().value);
    p.catch(() => cache.delete(k)); return p;
  }
  // un punto (pixel allo zoom z) sta in una conca che resta asciutta anche con il mare piu' alto?
  const DRY = (world && world.dry || []).map(([W, S, E, N]) => [lon2px(W, 0), lat2py(N, 0), lon2px(E, 0), lat2py(S, 0)]);
  const dryAt = (z, px, py) => { const x = px / 2 ** z, y = py / 2 ** z; return DRY.some(b => x >= b[0] && y >= b[1] && x <= b[2] && y <= b[3]); };
  // dove c'e' il mare in una tessera d del rilievo: dice si' o no per colonna e riga. Il mare interno sta a una quota sola: qualche cella di terra ce l'ha
  // per caso, quindi conta solo se anche le vicine sono piatte
  function seaIn(d, z, x, y) {
    const flat = i => Math.abs(d[i] - world.lake) < 0.003;
    return (k, r) => {
      const i = r * 256 + k; if (d[i] <= 0) return !dryAt(z, x * 256 + k, y * 256 + r);
      if (!world || !world.lake || !flat(i)) return false; let n = 0;
      for (let a = Math.max(0, r - 1); a <= Math.min(255, r + 1); a++) for (let b = Math.max(0, k - 1); b <= Math.min(255, k + 1); b++) n += flat(a * 256 + b);
      return n > 3;
    };
  }
  // il rilievo di un riquadro in gradi. onTile(griglia parziale, angolo del pezzo arrivato, quota fatta): il rilievo si disegna mentre arriva
  async function demGrid(z, W, S, E, N, onTile) {
    const px0 = Math.floor(lon2px(W, z)), px1 = Math.ceil(lon2px(E, z)), py0 = Math.floor(lat2py(N, z)), py1 = Math.ceil(lat2py(S, z));
    const w = px1 - px0, h = py1 - py0, dem = new Float32Array(w * h), jobs = [], n = 2 ** z; let got = 0;
    for (let ty = Math.floor(py0 / 256); ty <= Math.floor((py1 - 1) / 256); ty++)
      for (let tx = Math.floor(px0 / 256); tx <= Math.floor((px1 - 1) / 256); tx++) jobs.push([tx, ty]);
    await Promise.all(jobs.map(async ([tx, ty]) => {
      const t = await tile(z, ((tx % n) + n) % n, ty), x0 = tx * 256 - px0, y0 = ty * 256 - py0;
      for (let yy = Math.max(0, -y0); yy < 256 && yy + y0 < h; yy++)
        for (let xx = Math.max(0, -x0); xx < 256 && xx + x0 < w; xx++) dem[(yy + y0) * w + xx + x0] = t[yy * 256 + xx];
      if (onTile) onTile({ w, h, dem, z, px0, py0 }, x0, y0, ++got / jobs.length);
    }));
    return { w, h, dem, px0, py0, z };
  }

  // una domanda a Overpass: prova due server, 45 secondi l'uno
  async function ask(q) {
    const opt = { method: "POST", body: "data=" + encodeURIComponent(q), headers: { "Content-Type": "application/x-www-form-urlencoded" } };
    for (const u of ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter"]) {
      const ac = new AbortController(), to = setTimeout(() => ac.abort(), 45000);
      try { const r = await fetch(u, { ...opt, signal: ac.signal }); if (r.ok) return (await r.json()).elements; }
      catch (e) { /* prova il prossimo */ } finally { clearTimeout(to); }
    }
    throw new Error("OpenStreetMap (Overpass) non risponde");
  }
  // forme fini per L1 e L2, su tutta la zona (fino a L6): edifici, usi del suolo, acque, siepi, mura, segni storici
  const FORMS = [
    'way["building"]', 'way["landuse"]', 'rel["landuse"]', 'way["natural"]', 'rel["natural"]', 'way["waterway"]', 'way["water"]',
    'way["barrier"~"^(hedge|wall|city_wall)$"]', 'way["historic"]', 'way["amenity"="place_of_worship"]', 'way["leisure"~"^(park|garden)$"]'
  ];
  // un riquadro dove il rilievo e' cambiato
  function changed(S, W, N, E) {
    if (!world || !world.tiles.length) return false;
    const z = world.top, at = v => Math.floor(v / 256);
    for (let x = at(lon2px(W, z)); x <= at(lon2px(E, z)); x++) for (let y = at(lat2py(N, z)); y <= at(lat2py(S, z)); y++) if (world.has(z, x, y)) return true;
    return false;
  }
  const forms = (S, W, N, E) => ask(`[out:json][timeout:60];(${FORMS.map(f => `${f}(${S},${W},${N},${E});`).join("")});out geom;`);
  // l'isola spostata: da un punto del mondo modificato a dov'e' davvero (source), e ritorno (moved). Pixel allo zoom z, oppure gradi
  const shift = world && world.moved, turn = shift && Math.cos(shift.to[0] * Math.PI / 180) / Math.cos(shift.from[0] * Math.PI / 180);
  const slide = (a, b, k) => (x, y, z) => [(x - lon2px(a[1], z)) * k + lon2px(b[1], z), (y - lat2py(a[0], z)) * k + lat2py(b[0], z)];
  const degrees = f => (lat, lng) => { const [x, y] = f(lon2px(lng, 0), lat2py(lat, 0), 0); return [py2lat(y, 0), px2lon(x, 0)]; };
  const source = shift && slide(shift.to, shift.from, turn), sourceOf = shift && degrees(source), movedTo = shift && degrees(slide(shift.from, shift.to, 1 / turn));
  const inside = ([W, S, E, N], lat, lng) => lat > S && lat < N && lng > W && lng < E;
  if (shift) { const [S, W] = movedTo(shift.box[1], shift.box[0]), [N, E] = movedTo(shift.box[3], shift.box[2]); shift.now = [W, S, E, N]; }
  // un luogo di oggi nel mondo modificato: quelli dell'isola la seguono, gli altri restano dove sono
  const settle = (lat, lng) => shift && inside(shift.box, lat, lng) ? movedTo(lat, lng) : [lat, lng];
  // le forme fini: sull'isola si chiedono dov'e' davvero e si spostano con lei; dove il rilievo e' cambiato e l'isola non c'e', nessuna
  async function fine(S, W, N, E) {
    if (!changed(S, W, N, E)) return forms(S, W, N, E);
    if (!inside(shift.now, (S + N) / 2, (W + E) / 2)) return [];
    const a = sourceOf(S, W), b = sourceOf(N, E), move = g => g && g.map(p => { if (!p) return p; const [lat, lon] = movedTo(p.lat, p.lon); return { lat, lon }; });
    return (await forms(a[0], a[1], b[0], b[1])).map(e => ({ ...e, geometry: move(e.geometry), members: e.members && e.members.map(m => ({ ...m, geometry: move(m.geometry) })) }));
  }

  G.HexData = { tile, demGrid, seaIn, dryAt, fine, source, settle, lon2px, lat2py, px2lon, py2lat, cellSize };
})(window);
