// HexMaps: griglia esagonale frattale comune.
// - Proiezione azimutale equivalente di Lambert (ellissoide GRS80): ogni casella ha davvero l'area dichiarata.
//   Griglia mondiale: centro a 52°N 10°E (come EPSG:3035, senza falso est/nord). Mappa di gioco: centro scelto
//   dall'utente (setOrigin), che diventa il centro della casella 0:0 di ogni livello; li' le caselle sono regolari.
// - 10 livelli, area x25 per livello; L5 = 1 km². Esagoni a punta in alto, coordinate assiali (q, r).
// - Annidamento esatto: ogni casella ha un solo padre e ogni padre esattamente 25 figli
//   (padre piu' vicino, spareggio fisso). Lo zoom x25 e /25 non lascia buchi ne' doppioni.
(function (G) {
  "use strict";
  // ---------- proiezione LAEA ellissoidica (EPSG guidance note 7-2, metodo 9820)
  const a = 6378137, e2 = 0.0066943800229, e = Math.sqrt(e2), D2R = Math.PI / 180;
  const qf = s => (1 - e2) * (s / (1 - e2 * s * s) - (1 / (2 * e)) * Math.log((1 - e * s) / (1 + e * s)));
  const qP = qf(1), Rq = a * Math.sqrt(qP / 2);
  const k1 = e2 / 3 + 31 * e2 * e2 / 180 + 517 * e2 ** 3 / 5040, k2 = 23 * e2 * e2 / 360 + 251 * e2 ** 3 / 3780, k3 = 761 * e2 ** 3 / 45360;
  // Centro della griglia. Mondiale: 52N 10E (EPSG:3035). Mappa di gioco: un punto scelto, che diventa il centro
  // della casella (0,0) a ogni livello; vicino al centro le caselle restano regolari e orientate a nord.
  const WORLD = [52, 10];
  let phi0, lam0, sb0, cb0, Dd, ORIGIN;
  function setOrigin(lat, lng) {
    ORIGIN = [lat, lng]; phi0 = lat * D2R; lam0 = lng * D2R;
    const b0 = Math.asin(qf(Math.sin(phi0)) / qP); sb0 = Math.sin(b0); cb0 = Math.cos(b0);
    Dd = a * (Math.cos(phi0) / Math.sqrt(1 - e2 * Math.sin(phi0) ** 2)) / (Rq * cb0);
  }
  setOrigin(WORLD[0], WORLD[1]);
  function fwd(lat, lng) {
    const s = Math.sin(lat * D2R), b = Math.asin(Math.max(-1, Math.min(1, qf(s) / qP))), dl = lng * D2R - lam0;
    const B = Rq * Math.sqrt(2 / (1 + sb0 * Math.sin(b) + cb0 * Math.cos(b) * Math.cos(dl)));
    return [B * Dd * Math.cos(b) * Math.sin(dl), (B / Dd) * (cb0 * Math.sin(b) - sb0 * Math.cos(b) * Math.cos(dl))];
  }
  function inv(x, y) {
    const rho = Math.hypot(x / Dd, Dd * y);
    if (rho < 1e-9) return [phi0 / D2R, lam0 / D2R];
    const C = 2 * Math.asin(Math.min(1, rho / (2 * Rq))), sC = Math.sin(C), cC = Math.cos(C);
    const bb = Math.asin(cC * sb0 + (Dd * y * sC * cb0) / rho);
    const lam = lam0 + Math.atan2(x * sC, Dd * rho * cb0 * cC - Dd * Dd * y * sb0 * sC);
    const phi = bb + k1 * Math.sin(2 * bb) + k2 * Math.sin(4 * bb) + k3 * Math.sin(6 * bb);
    return [phi / D2R, lam / D2R];
  }
  // ---------- livelli (dal testo HexMaps; distanze = centro-centro reali)
  const SQ3 = Math.sqrt(3);
  const META = [
    ["2,56 m²", "Un altare, uno sgabuzzino"], ["64 m²", "Una casa con orto"], ["1.600 m²", "Una piazza del mercato"],
    ["4 ha", "Il recinto di un castello, una borgata"], ["1 km²", "Una città murata"], ["25 km²", "Una città e il suo contado"],
    ["625 km²", "Una città-stato, una provincia"], ["15.625 km²", "Un ducato, una regione"], ["390.625 km²", "Un regno"],
    ["9,8 mln km²", "Un impero, un continente"]];
  const LEVELS = META.map((m, i) => {
    const areaM2 = 1e6 * Math.pow(25, i - 4), R = Math.sqrt(2 * areaM2 / (3 * SQ3));
    return { L: i + 1, areaM2, R, dist: SQ3 * R, area: m[0], example: m[1] };
  });
  const lv = L => LEVELS[L - 1];
  // ---------- esagoni
  const toXY = (L, q, r) => { const R = lv(L).R; return [R * SQ3 * (q + r / 2), R * 1.5 * r]; };
  function round(qf_, rf_) { // arrotondamento cubico: l'esagono giusto, non il rombo
    const xs = qf_, zs = rf_, ys = -xs - zs; let rx = Math.round(xs), ry = Math.round(ys), rz = Math.round(zs);
    const dx = Math.abs(rx - xs), dy = Math.abs(ry - ys), dz = Math.abs(rz - zs);
    if (dx > dy && dx > dz) rx = -ry - rz; else if (dy > dz) ry = -rx - rz; else rz = -rx - ry;
    return [rx + 0, rz + 0];
  }
  const fromXY = (L, x, y) => { const R = lv(L).R; return round((SQ3 / 3 * x - y / 3) / R, (2 / 3 * y) / R); };
  const fromLatLng = (L, lat, lng) => { const [x, y] = fwd(lat, lng); return fromXY(L, x, y); };
  const center = (L, q, r) => { const [x, y] = toXY(L, q, r); return inv(x, y); };
  const HEXA = [0, 1, 2, 3, 4, 5].map(i => [Math.cos(Math.PI / 180 * (60 * i + 30)), Math.sin(Math.PI / 180 * (60 * i + 30))]);
  function cornersXY(L, q, r) { const [x, y] = toXY(L, q, r), R = lv(L).R; return HEXA.map(([c, s]) => [x + R * c, y + R * s]); }
  const corners = (L, q, r) => cornersXY(L, q, r).map(([x, y]) => inv(x, y));
  // vicini nell'ordine dei lati: il lato k va dal vertice k al vertice k+1
  const NB = [[1, 0], [0, 1], [-1, 1], [-1, 0], [0, -1], [1, -1]];
  const EDGE_NB = (() => { // per ogni lato, il vicino che lo condivide
    const out = []; for (let k = 0; k < 6; k++) { const mx = (HEXA[k][0] + HEXA[(k + 1) % 6][0]) / 2, my = (HEXA[k][1] + HEXA[(k + 1) % 6][1]) / 2;
      let best = 0, bd = -9; NB.forEach(([dq, dr], j) => { const x = SQ3 * (dq + dr / 2), y = 1.5 * dr, d = (x * mx + y * my); if (d > bd) { bd = d; best = j; } }); out.push(NB[best]); }
    return out; })();
  const dist2 = (q, r) => q * q + q * r + r * r;
  // ---------- annidamento: padre e 25 figli
  function parent(q, r) {
    const Q0 = Math.round(q / 5), R0 = Math.round(r / 5); let bk = null, bQ = 0, bR = 0;
    for (let dQ = -1; dQ <= 1; dQ++) for (let dR = -1; dR <= 1; dR++) {
      const Q = Q0 + dQ, R = R0 + dR, oq = q - 5 * Q, or = r - 5 * R, d = dist2(oq, or);
      if (bk === null || d < bk[0] || (d === bk[0] && (oq < bk[1] || (oq === bk[1] && or < bk[2])))) { bk = [d, oq, or]; bQ = Q; bR = R; }
    }
    return [bQ, bR];
  }
  const OFFS = (() => { const o = []; for (let dq = -4; dq <= 4; dq++) for (let dr = -4; dr <= 4; dr++) { const [Q, R] = parent(dq, dr); if (Q === 0 && R === 0) o.push([dq, dr]); } return o; })();
  const children = (q, r) => OFFS.map(([dq, dr]) => [5 * q + dq, 5 * r + dr]);
  function ancestor(L, q, r, L2) { while (L < L2) { [q, r] = parent(q, r); L++; } return [q, r]; }
  function descendants(L, q, r, L2) { let cur = [[q, r]]; for (let k = L; k > L2; k--) { const nx = []; for (const [a_, b_] of cur) for (const c of children(a_, b_)) nx.push(c); cur = nx; } return cur; }
  const id = (L, q, r) => `L${L}:${q}:${r}`;
  const key = (q, r) => (q + 2097152) * 4194304 + (r + 2097152); // chiave numerica per le mappe
  G.HexGrid = { setOrigin, origin: () => ORIGIN, isWorld: () => ORIGIN[0] == WORLD[0] && ORIGIN[1] == WORLD[1], WORLD, fwd, inv, LEVELS, lv, toXY, fromXY, fromLatLng, center, corners, cornersXY, NB, EDGE_NB, parent, children, ancestor, descendants, id, key, OFFS, round, dist2 };
  if (typeof module !== "undefined") module.exports = G.HexGrid;
})(typeof window !== "undefined" ? window : globalThis);
