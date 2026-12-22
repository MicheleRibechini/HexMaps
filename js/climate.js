// Clima dalla sola geografia (v0.28): pioggia, temperatura e acqua che scorre, da latitudine, quota e strada fatta dal vento. Nessun dato climatico scaricato.
// Il rilievo del mondo (16 tessere, celle da ~39 km all'equatore) serve a sapere dove sono mari e montagne. I numeri sono tarati su 47 citta' e verificati su altre 47; desertW e monsoon ritoccati dopo, guardandole tutte
// (tests/clima.py): errore tipico un terzo in piu' o in meno, 8 citta' su 10 entro il doppio o la meta'. Regola generale, non una misura.
(function (G) {
  "use strict";
  const SIDE = 1024, D = G.HexData, table = (t, x) => { if (x <= t[0][0]) return t[0][1]; for (let i = 1; i < t.length; i++) if (x <= t[i][0]) { const [a, p] = t[i - 1], [b, q] = t[i]; return p + (q - p) * (x - a) / (b - a); } return t[t.length - 1][1]; };
  const smooth = (x, a, b) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const K = {
    far: 5000, sea: 475, land: 1550, dry: 0.52, H: 2250,        // km di strada del vento; km per caricarsi sul mare e scaricarsi a terra; quota che minima resta; metri di salita che scaricano
    lift: 3000, cap: 0.75, cold: 0.335,                          // pioggia in piu' dove il vento sale; mari freddi, meno umidita'
    west: [31, 44],                                              // latitudini tra cui si passa dagli alisei ai venti occidentali
    trade: { e: 0.5, se: 0.395, sw: 0.015, ne: 0.09 }, monsoon: 0.9, wester: { w: 0.38, nw: 0.105, sw: 0.175, se: 0.34 },
    belt: [[0, 2180], [10, 2610], [20, 3350], [30, 1245], [40, 970], [50, 1400], [60, 1460], [70, 750], [80, 270]], // mm l'anno con aria satura, per latitudine
    exp: 0.5, desert: 1, desertAt: 24, desertW: 6, desertE: 9,               // sui 24 gradi l'aria scende e asciuga: chi e' gia' secco lo diventa molto di piu'
    warm: [[0, 26.5], [10, 27], [20, 26.5], [30, 23.5], [40, 17], [50, 11], [60, 4.5], [70, -7], [80, -17]], lapse: 5.5, mild: 7, hot: 6, // temperatura al livello del mare; gradi in meno per km; mitezza portata dal mare (oltre i 40°); ai tropici l'aria secca di terra e' piu' calda
    local: 0.5 };                                                // piu' pioggia sui rilievi del posto: +50% ogni 1.000 m sopra la media dei dintorni
  let world = null;
  function loadWorld() { return world = world || (async () => { const o = new Float32Array(SIDE * SIDE);
    await Promise.all([...Array(16).keys()].map(async i => { const x = i % 4, y = i >> 2, t = await D.tile(2, x, y); for (let r = 0; r < 256; r++) o.set(t.subarray(r * 256, r * 256 + 256), (y * 256 + r) * SIDE + x * 256); }));
    return o; })().catch(e => { world = null; throw e; }); }
  const latOf = y => D.py2lat(y + 0.5, 2);
  // umidita' dell'aria all'arrivo (0-1): il vento parte 5.000 km prima, si carica sul mare, si scarica a terra e sulle salite
  function blow(W, x, y, dx, dy) { const path = []; let X = x, Y = y, km = 0; const len = Math.hypot(dx, dy) * 40075 / SIDE;
    while (km < K.far) { path.push([X, Y]); X += dx; Y += dy; if (Y < 1 || Y > SIDE - 2) break; km += len * Math.cos(latOf(Y) * Math.PI / 180); }
    let M = 1, last = null, up = 0;
    for (let i = path.length - 1; i >= 0; i--) { const px = ((Math.round(path[i][0]) % SIDE) + SIDE) % SIDE, py = Math.round(path[i][1]), e = W[py * SIDE + px], la = latOf(path[i][1]), d = len * Math.cos(la * Math.PI / 180), h = Math.max(0, e), dz = last === null ? 0 : Math.max(0, h - last);
      if (e <= 0) M += (Math.exp(-Math.abs(la) * K.cold / 30) - M) * (1 - Math.exp(-d / K.sea)); else M *= K.dry + (1 - K.dry) * Math.exp(-d / K.land - dz / K.H);
      up = up * Math.exp(-d / 60) + dz; last = h; }
    return [M, up]; }
  // monsone: un altopiano alto e caldo verso il polo (Tibet) richiama d'estate aria umida dal lato dell'equatore. Conta la quota media tra 5 e 20 gradi piu' su
  function plateau(W, lat, x, eq) { let s = 0, n = 0; for (let g = 5; g <= 20; g += 1.5) { const y = Math.round(D.lat2py(lat + eq * g, 2)); for (let c = -28; c <= 28; c += 4) { s += Math.max(0, W[y * SIDE + ((Math.round(x + c) + SIDE) % SIDE)]); n++; } } return s / n; }
  // clima di un punto: P mm l'anno, T0 temperatura al livello del mare, z0 quota media dei dintorni
  function at(W, lat, lng) { const x = (lng + 180) / 360 * SIDE - 0.5, y = D.lat2py(Math.max(-84, Math.min(84, lat)), 2) - 0.5, a = Math.abs(lat), eq = lat >= 0 ? 1 : -1, w = smooth(a, ...K.west) * (1 - 0.6 * smooth(a, 62, 75)), t = K.trade, s = K.wester; let P = 0, m = 0;
    const mo = K.monsoon * smooth(plateau(W, a > 60 ? eq * 60 : lat, x, eq), 1000, 2200) * (1 - smooth(a, 30, 38)), f = 1 - mo;
    for (const [q0, dx, dy, own] of [[(1 - w) * t.e, 1, 0], [(1 - w) * t.se + w * s.se, 0.7, eq * 0.7], [(1 - w) * t.sw + w * s.sw, -0.7, eq * 0.7], [(1 - w) * t.ne, 0.7, -eq * 0.7], [w * s.w, -1, 0], [w * s.nw, -0.7, -eq * 0.7], [mo, -0.7, eq * 0.7, 1]]) { const q = own ? q0 : q0 * f; if (q < 0.01) continue; const [M, up] = blow(W, x, y, dx, dy); P += q * M * (1 + Math.min(K.cap, up / K.lift)); m += q * M; }
    let z0 = 0, n = 0; for (let r = -1; r <= 1; r++) for (let c = -1; c <= 1; c++) { const e = W[Math.max(0, Math.min(SIDE - 1, Math.round(y) + r)) * SIDE + ((Math.round(x) + c + SIDE) % SIDE)]; if (e > 0) { z0 += e; n++; } }
    return { P: table(K.belt, a) * P ** (K.exp + K.desert * Math.exp(-(((a - K.desertAt) / (a < K.desertAt ? K.desertE : K.desertW)) ** 2))), T0: table(K.warm, a) + K.mild * smooth(a, 40, 58) * (m - 0.35) * 2 + K.hot * (1 - smooth(a, 30, 42)) * (0.6 - m), z0: n ? z0 / n : 0 }; }
  const temp = (c, z) => c.T0 - K.lapse * Math.max(0, z) / 1000;
  const rain = (c, z) => c.P * Math.max(0.8, Math.min(2.5, 1 + K.local * (z - c.z0) / 1000));
  // acqua che l'aria puo' togliere in un anno (Turc 1954), e acqua che resta e scorre
  const evap = T => { const t = Math.max(-5, T); return Math.max(150, 300 + 25 * t + 0.05 * t ** 3); };
  const runoff = (P, T) => { const L = evap(T); return Math.max(0, P - P / Math.sqrt(0.9 + (P / L) ** 2)) || 0; };
  // il clima su un riquadro: 6×6 punti, in mezzo si interpola. Da' per ogni cella flow = acqua che scorre rispetto a Siena (1 = Siena) arid = pioggia / acqua che l'aria puo' togliere, warm = temperatura media
  const Q0 = 145, NP = 6;
  async function forGrid(g) { const W = await loadWorld(), pts = [], xs = [...Array(NP).keys()].map(i => i / (NP - 1));
    for (const v of xs) for (const u of xs) pts.push(at(W, D.py2lat(g.py0 + v * g.h, g.z), ((D.px2lon(g.px0 + u * g.w, g.z) + 540) % 360) - 180));
    return { pts, g: { z: g.z, px0: g.px0, py0: g.py0, w: g.w, h: g.h } }; }
  function mix(C, u, v) { const x = Math.max(0, Math.min(NP - 1.001, u * (NP - 1))), y = Math.max(0, Math.min(NP - 1.001, v * (NP - 1))), i = x | 0, j = y | 0, a = x - i, b = y - j, p = C.pts, k = j * NP + i, o = {};
    for (const n of ["P", "T0", "z0"]) o[n] = (p[k][n] * (1 - a) + p[k + 1][n] * a) * (1 - b) + (p[k + NP][n] * (1 - a) + p[k + NP + 1][n] * a) * b; return o; }
  function cells(C, dem) { const { w, h } = C.g, flow = new Float32Array(w * h), arid = new Float32Array(w * h), warm = new Float32Array(w * h), B = 16; // il clima cambia piano: si mescola ogni 16 celle, la quota conta cella per cella
    for (let r = 0; r < h; r += B) for (let c = 0; c < w; c += B) { const m = mix(C, (c + B / 2) / w, (r + B / 2) / h);
      for (let y = r; y < Math.min(h, r + B); y++) for (let x = c; x < Math.min(w, c + B); x++) { const i = y * w + x, T = temp(m, dem[i]), P = rain(m, dem[i]); flow[i] = Math.max(0.02, Math.min(8, runoff(P, T) / Q0)); arid[i] = P / evap(T); warm[i] = T; } }
    return { flow, arid, warm }; }
  // l'acqua che scorre su tutto il mondo: clima ogni 4 gradi, in mezzo si interpola; la quota conta cella per cella. Lascia respirare la pagina
  async function worldFlow(dem, S, z) { const W = await loadWorld(), rest = () => new Promise(r => setTimeout(r)), N = 90, L = []; for (let l = 84; l >= -84; l -= 4) { const r = []; for (let k = 0; k < N; k++) r.push(at(W, l, -180 + k * 4)); L.push(r); await rest(); }
    const o = new Float32Array(S * S), mid = (p, q, f) => p + (q - p) * f;
    for (let r = 0; r < S; r++) { if (r % 128 == 0) await rest(); const v = Math.max(0, Math.min(L.length - 1.001, (84 - D.py2lat(r + 0.5, z)) / 4)), j = v | 0, m = {};
      for (let c = 0; c < S; c++) { const i = r * S + c; if (dem[i] <= 0) continue; const u = (c + 0.5) / S * N, x = u | 0, y = (x + 1) % N; for (const n of ["P", "T0", "z0"]) m[n] = mid(mid(L[j][x][n], L[j][y][n], u - x), mid(L[j + 1][x][n], L[j + 1][y][n], u - x), v - j); o[i] = Math.min(8, runoff(rain(m, dem[i]), temp(m, dem[i])) / Q0); } }
    return o; }
  function here(C, lat, lng, z) { const m = mix(C, (D.lon2px(lng, C.g.z) - C.g.px0) / C.g.w, (D.lat2py(lat, C.g.z) - C.g.py0) / C.g.h), T = temp(m, z), P = rain(m, z); return { P, T, Q: runoff(P, T) }; }
  const cubicMetres = eq => eq * Q0 / 31536; // bacino equivalente (km² con l'acqua di Siena) in portata media, m³/s
  G.HexClimate = { Q0, forGrid, cells, worldFlow, here, cubicMetres, K, loadWorld, at, temp, rain, evap, runoff };
})(window);
