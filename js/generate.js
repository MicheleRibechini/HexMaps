// HexMaps: la generazione, passo per passo. Scarica il rilievo, fa girare il motore (worker.js), passa agli esagoni (levels.js), riempie L1 e L2
// (detail.js) e mostra tutto mentre succede. I comandi dell'interfaccia (selInfo, fitCell...) nascono dopo questo file: si chiamano tramite HM.
(function () {
  "use strict";
  const HM = window.HM, { H, D, $, fmt, st, log, busy, map, redraw, autoView, liveLayer, rasterOf, fillFine, zoneForms } = HM;
  const { hydroWorker, runEngine, FULL, planZone, bboxOf, applySource, hexify, startTiles, stopTiles } = HM, YEAR = 1300;
  // celle fino a cui si tiene da parte la terra per rifare solo la gente: circa 30 byte l'una in piu' (una L7 sono 350 MB; sul telefono solo zone piccole)
  const KEEP_MAX = matchMedia("(hover: none)").matches ? 3e6 : 13e6;
  const pause = (ms, v) => new Promise(r => setTimeout(r, ms, v)), secs = t => ((performance.now() - t) / 1000).toFixed(1);

  // ---------------------------------------------------------------- avanzamento, nel pulsante che intanto fa da Annulla
  // ipotesi di peso delle fasi: scarico 0-30%, regole 30-88%, esagoni 88-100%
  const STAGE = [
    [/Scarico il rilievo \(/, 4], [/rilievo largo/, 18], [/Applico le regole/, 30], [/^ *Acque/, 34], [/^ *Insediamenti/, 44], [/^ *Apertura/, 58],
    [/^ *Strade/, 64], [/^ *Copertura/, 84], [/Passo agli esagoni/, 88]
  ];
  function setProg(p) {
    if (st.gen) st.gen.p = p;
    HM.levelWork();
    const b = $("go"); b.hidden = b.disabled = false; b.classList.add("running"); b.style.setProperty("--p", p + "%");
    b.textContent = `Ricostruendo… ${Math.round(p)}%  ·  Annulla`;
  }
  function endProg() { $("go").classList.remove("running"); setTimeout(HM.selInfo, 0); setTimeout(HM.levelWork, 0); }
  const dropLive = () => { if (st.live) { st.live.remove(); st.live = null; } };
  function cancelGen() {
    dropLive(); const t = st.gen; if (!t) return;
    t.dead = true; if (t.kill) t.kill();
    st.gen = null; endProg(); busy(false); log("Ricostruzione annullata.");
  }
  // animazione d'attesa: le caselle dell'area calcolata si accendono a onde finche' non arriva il primo pezzo di rilievo
  function waitAnim() { requestAnimationFrame(function tick() { if (!st.gen || st.live || st.gen.res) return; redraw(); requestAnimationFrame(tick); }); }
  const stepUI = k => [...$("steps").children].forEach((bt, i) => { bt.classList.toggle("on", i == k); bt.classList.toggle("done", i < k); });
  // un passo finito diventa il fondo su cui si disegnano i fotogrammi del passo dopo
  function snapStep(k, o, tok, live) {
    if (tok.dead) return;
    const S = tok.snap = tok.snap || {}; Object.assign(S, o); if (k == 1) S.A = { dem: o.dem };
    live.push("base", { img: rasterOf(k, S, null) }); stepUI(k);
  }
  // rilievo in grigi (quota assoluta su scala di radice + ombreggiatura): stessa resa per un pezzo solo e per tutta l'area. tx, ty: angolo del pezzo
  function reliefImg(G, tx, ty, n) {
    const { dem, w: W } = G, x0 = Math.max(0, tx), y0 = Math.max(0, ty), x1 = Math.min(W, tx + n), y1 = Math.min(G.h, ty + n);
    const w = Math.max(1, x1 - x0), h = Math.max(1, y1 - y0), cv = document.createElement("canvas"); cv.width = w; cv.height = h;
    const x = cv.getContext("2d"), im = x.createImageData(w, h), d = im.data;
    const cm = 156543.034 * Math.cos(D.py2lat(G.py0 + G.h / 2, G.z) * Math.PI / 180) / 2 ** G.z;
    for (let r = y0; r < y1; r++) for (let c = x0; c < x1; c++) {
      const e = dem[r * W + c], sh = Math.max(-1, Math.min(1, (e - dem[Math.max(y0, r - 1) * W + Math.max(x0, c - 1)]) / cm * 2));
      const o = ((r - y0) * w + c - x0) * 4;
      const v = 80 + 130 * Math.min(1, Math.sqrt(Math.max(0, e) / 2500)) + 45 * sh;
      d[o] = e <= 0 ? 70 : v; d[o + 1] = e <= 0 ? 105 : v; d[o + 2] = e <= 0 ? 150 : v; d[o + 3] = 255;
    }
    x.putImageData(im, 0, 0); return cv;
  }

  // ---------------------------------------------------------------- i pezzi del calcolo
  const boundsOf = g => [[D.py2lat(g.py0 + g.h, g.z), D.px2lon(g.px0, g.z)], [D.py2lat(g.py0, g.z), D.px2lon(g.px0 + g.w, g.z)]];
  // sotto L6 le regole usano i dintorni: il rilievo e' quello della casella L6 che contiene la zona (una casella L4 sola sarebbe 15 pixel)
  const around = t => { if (t.L >= 6) return t; const [q, r] = H.ancestor(t.L, t.q, t.r, 6); return { L: 6, q, r }; };

  // la zona intera: rilievo, motore, esagoni. run = {tok, P, T, chk, lg, prog}
  async function runZone({ tok, P, T, chk, lg, prog }) {
    const { top, bot } = P, side = Math.sqrt(H.lv(top.L).areaM2 * 1.5);
    // fino a L7 il rilievo piu' fine che serve; da L8 in su circa 900-1.800 celle di lato, il resto lo fanno i pezzi
    const cmWant = P.full ? Math.sqrt(H.lv(bot).areaM2 / 6) : side / 900, maxPx = !P.full ? 2000 : top.L == FULL ? 3400 : Math.max(900, Math.min(2400, Math.ceil(side / cmWant)));
    // il rilievo si disegna un pezzo per volta, mentre arriva
    let live = null;
    const onTile = (G, tx, ty) => {
      if (tok.dead) return;
      if (!live) { dropLive(); live = st.live = liveLayer(boundsOf(G), G.w, G.h, st.opacity); }
      live.push("tile", { img: reliefImg(G, tx, ty, 256), tx: Math.max(0, tx), ty: Math.max(0, ty) });
    };
    // la terra della mappa di prima, se la zona e' la stessa e sono cambiate solo le leve della gente
    const key = JSON.stringify([H.origin(), top, bot, LAND_KNOBS.map(k => T.k[k])]), old = st.ground && st.ground.key == key ? st.ground : null;
    if (!old) st.ground = null; // un'altra zona: la memoria serve a lei
    if (old) {
      lg("Rilievo, pendenze, fiumi e laghi non cambiano: li riprendo dalla mappa di prima.");
      dropLive(); live = st.live = liveLayer(boundsOf({ ...old.A.grid, w: old.A.w, h: old.A.h }), old.A.w, old.A.h, st.opacity);
    }
    const A = old ? { ...old.A, ready: old.ready, low: old.low } : await D.loadArea(bboxOf(around(top)), {
      maxPx, cmWant, onWide: (g, a, b, f) => { if (!tok.dead && live) live.push("row", { f }); },
      hydro: (d, w, h, low, ns) => hydroWorker(d, w, h, low, ns, tok), hydroWorld: (d, w, h, low) => hydroWorker(d, w, h, low, null, {})
    }, lg, onTile); chk();
    const dem = A.dem || A.ready.dem, low = A.low;
    live.push("base", { img: reliefImg({ ...A.grid, w: A.w, h: A.h, dem }, 0, 0, Math.max(A.w, A.h)) });
    A.parent = !P.full; A.dem = dem; A.keep = !A.weak && A.w * A.h <= KEEP_MAX; // weak: qualcosa non si e' scaricato, la prossima volta si riprova
    lg("Applico le regole…"); const t0 = performance.now();
    const S = await runEngine(A, T, s => lg("  " + s), tok, (k, o) => snapStep(k, o, tok, live), (op, o) => { if (!tok.dead) live.push(op, o); }); chk();
    for (const k of ["dem", "low", "flow", "arid", "warm", "clim", "ready", "keep"]) delete A[k]; // il motore li ha gia' usati: qui basta la griglia
    if (S.ready) { st.ground = { key, A: { ...A }, ready: S.ready, low }; delete S.ready; }
    lg(`Regole applicate in ${secs(t0)} s. Passo agli esagoni…`); stepUI(5);
    const t1 = performance.now(); live.now("base", { img: rasterOf(5, S, null) });
    const R = await hexify(S, A, top, S.T, bot, live, f => { chk(); prog(88 + 12 * f); }); chk();
    lg(`Esagoni L${R.Lmin}-L${top.L} in ${secs(t1)} s.`);
    if (R.Lmin > bot) lg(`Nota: il rilievo scaricato non basta per L${bot}; qui il livello più fine è L${R.Lmin}.`);
    return R;
  }
  // L1-L2 su tutta la zona. Se OpenStreetMap non ha ancora risposto si usano le regole, e le forme si aggiungono all'arrivo (lateForms)
  async function fillLow({ tok, chk, lg }, R, forms) {
    const els = forms ? await Promise.race([forms, pause(1500)]) : null; chk();
    tok.late = els === undefined; if (forms && els === null) lg("OpenStreetMap non risponde: L1 e L2 vengono dalle sole regole.");
    const t = performance.now(), f = await fillFine(R, els || null, k => { chk(); tok.low = k; HM.levelWork(); if ($("status")) $("status").textContent = `Caselle L1: ${fmt(k * 100)}%`; });
    lg(`L1: ${fmt(f.n)} caselle${els ? ` con ${fmt(els.length)} forme di OpenStreetMap` : " dalle sole regole"}, in ${secs(t)} s.`); chk();
    return f;
  }
  async function lateForms(R, forms) {
    R.late = true; HM.levelWork();
    try {
      const els = await forms; if (st.res !== R) return;
      if (!els) { log("OpenStreetMap non risponde: L1 e L2 restano dalle sole regole."); return; }
      const f = await fillFine(R, els, () => { if (st.res !== R) throw new Error("annullato"); }); if (st.res !== R) return;
      R.fill = f; applySource(R); HM.debugInfo(); redraw(); log(`L1-L2: aggiunte ${fmt(els.length)} forme di OpenStreetMap.`);
    } catch (e) { if (e.message != "annullato") console.error(e); } finally { R.late = false; HM.levelWork(); }
  }
  function warnUniform(R) {
    const h = R.lv[R.Lsel].hexes[0], mx = Math.max(...h.cnt) / (h.n || 1); if (mx <= 0.95) return;
    log(`Attenzione: risultato quasi uniforme (${fmt(mx * 100)}% di una sola copertura). Controlla che il rilievo sia stato scaricato.`);
  }

  // ---------------------------------------------------------------- la ricostruzione intera
  async function startGen() {
    if (!st.sel || st.gen) return;
    const tok = st.gen = { dead: false, t0: performance.now(), moved: false }, sel = st.sel, c = H.center(sel.L, sel.q, sel.r);
    const P = st.plan = planZone(sel); let autoV = st.L;
    // il livello mostrato segue il calcolo finche' l'utente non ne sceglie uno
    const showLevel = () => { if (st.L == autoV) st.L = autoV = autoView(); };
    // la camera segue il calcolo finche' l'utente non la muove
    const frameCell = t => { if (tok.moved) return; const at = H.center(t.L, t.q, t.r); HM.fitCell(t.L, at[0], at[1]); };
    const prog = p => setProg(p), chk = () => { if (tok.dead) throw new Error("annullato"); };
    const lg = m => { if (tok.dead) return; log(m); const s = STAGE.find(([re]) => re.test(m)); if (s) prog(s[1]); };
    frameCell(P.top); waitAnim(); $("log").textContent = ""; st.route = null; busy(true); prog(1);
    await pause(20);
    try {
      const T = { k: Object.fromEntries(HM.KN.map(([k]) => [k, +$("k_" + k).value])) }, run = { tok, P, T, chk, lg, prog };
      const count = [...Array(P.top.L).keys()].map(i => `L${P.top.L - i} ${fmt(25 ** i)}`).join(", ");
      lg(`Caselle della zona: ${count}.` + (P.full ? "" : " Prima la zona intera, poi i pezzi che la compongono."));
      // le forme di OpenStreetMap si chiedono subito e arrivano mentre il motore lavora. Fino a L6: una L7 sarebbero centinaia di MB, li' valgono
      // solo le regole
      const forms = P.nFine && P.top.L <= 6 ? zoneForms(bboxOf(P.top)) : null, R = await runZone(run), fill = P.nFine ? await fillLow(run, R, forms) : null;
      st.res = tok.res = Object.assign(R, { full: P.full, year: YEAR, fill, rasters: {}, cmp: [] }); applySource(R); dropLive();
      $("result").hidden = $("resbar").hidden = $("diary").hidden = false; $("regen").classList.remove("dirty");
      if (P.full) { stopTiles(); $("fill").hidden = true; } else startTiles(R, P, T);
      HM.summary(); showLevel(); HM.setStep(7);
      if (st.trip.pts.length > 1) HM.trip();
      warnUniform(R); if (tok.late) lateForms(R, forms);
      // fine: la camera torna sulla zona (se l'utente non l'ha mossa), il livello e' il piu' fine che li' si legge, e il cursore passa a Ispeziona se
      // l'utente non ha scelto altro
      if (!tok.moved) HM.fitCell(sel.L, c[0], c[1], false);
      showLevel(); if (!tok.modeSet) HM.setMode("inspect");
      HM.levelChanged(); HM.updTpl(); HM.selInfo(); HM.debugInfo();
      lg(P.full ? `Fatto: da L1 a L${R.Lsel}. Shift + rotella o la scala a destra cambiano il livello mostrato.` :
        `Zona intera pronta (L${R.Lmin}-L${R.Lsel}). Ora i pezzi, dal più vicino a ciò che guardi: ognuno arriva fino a L1.`);
    } catch (e) {
      if (tok.dead) return;
      dropLive(); if (e.message == "annullato") return;
      lg("Errore: " + e.message); console.error(e);
    } finally { if (st.gen === tok) { st.gen = null; endProg(); busy(false); } }
  }
  // l'utente che muove la mappa durante il calcolo tiene il comando della camera
  const moved = () => { if (st.gen) st.gen.moved = true; };
  map.on("dragstart", moved); map.getContainer().addEventListener("wheel", moved, { passive: true, capture: true });

  Object.assign(HM, { startGen, cancelGen });
})();
