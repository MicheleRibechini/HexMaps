// HexMaps: IL CALCOLO DI UN PEZZO (v0.34), dall'inizio alla fine: rilievo, motore, esagoni, caselle L1, medie dal basso. Gira in un Web Worker, che carica
// da solo i file che servono; se il browser non lo permette (pagina aperta da file) gira nella pagina. Chi decide quali pezzi fare e' tiles.js.
(function (G) {
  "use strict";
  const worker = typeof document == "undefined";
  if (worker) {
    G.window = G; const v = G.location.search, lib = new URLSearchParams(v).get("d3"); if (lib) G.importScripts(lib);
    const files = ["grid", "engine-base", "engine-land", "engine-people", "engine", "data", "area", "climate", "classes", "detail"];
    G.importScripts(...files.map(f => f + ".js" + v)); G.HM.st = { src: "figli" }; G.importScripts("levels.js" + v);
  }
  const HM = G.HM, { H, D, NC, fillFine, bboxOf, levelFromKids, hexify } = HM, none = () => { };

  // job: {cell, bot, within, T, all}. within = ritaglio dell'area che lo contiene; all = servono anche le caselle piccole (se no bastano le medie).
  // Restituisce una mappa come quella intera, senza cio' che non serve piu'
  async function makePiece({ cell, bot, within, T, all }) {
    const side = Math.sqrt(H.lv(cell.L).areaM2 * 1.5), low = cell.L == 6;
    const A = await D.loadArea(bboxOf(cell), { cmWant: low ? Math.sqrt(H.lv(bot).areaM2 / 6) : side / 750, maxPx: low ? 900 : 1600, within }, none);
    A.parent = !low; const S = G.generate(A, T), R = await hexify(S, A, cell, S.T, bot, null, none, 4), { Lmin, Lsel, lv, eMin, eMax } = R;
    const out = { Lmin, Lsel, sel: cell, lv, eMin, eMax, cmp: [], fill: null, A: { grid: A.grid }, S: keep(S, low) };
    if (low) { out.fill = await fillFine(R, null, none); for (let L = Lmin; L <= Lsel; L++) levelFromKids(out, L); }
    for (let L = Lmin; L <= Lsel; L++) finish(lv[L], L);
    if (low && !all) { out.fill = out.S = null; for (let L = Lmin; L < 4; L++) delete lv[L]; }
    return out;
  }
  // del motore restano: a un pezzo piccolo le classi (per le forme di OpenStreetMap), a uno grande cio' che passera' ai pezzi che contiene
  function keep(S, low) {
    const { W, H: h, cm, ckm, cls, sea, built, acc, recv, pot, nodes, paths } = S, base = { W, H: h, cm, ckm, sea }; if (low) return { ...base, cls, built };
    return { ...base, acc, recv, pot, low: S.low, nodes, paths };
  }
  // la casella dove scende l'acqua diventa un indirizzo (q, r), che vale anche nel pezzo accanto; le quote stanno in un vettore solo, piu' leggero da passare
  function finish(lvd, L) {
    const { hexes } = lvd, cnt = new Float32Array(hexes.length * NC); lvd.pix = null;
    hexes.forEach((h, i) => {
      const d = h.down; if (d) { const [q, r] = d.ll ? H.fromLatLng(L, d.ll[0], d.ll[1]) : [hexes[d.i].q, hexes[d.i].r]; h.down = { q, r }; }
      cnt.set(h.cnt, i * NC); h.cnt = cnt.subarray(i * NC, i * NC + NC); if (h.rel) h.rel = {};
    });
  }

  if (!worker) { HM.makePiece = makePiece; return; }
  G.onmessage = async ({ data: { id, origin, job } }) => {
    try { H.setOrigin(...origin); G.postMessage({ id, R: await makePiece(job) }); } catch (e) { G.postMessage({ id, err: String(e && e.message || e) }); }
  };
})(self);
