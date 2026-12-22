// HexMaps: generazione. Decide le caselle da riempire (planZone), scarica il rilievo, fa girare il motore (Web Worker), passa agli esagoni (hexify), prepara il
// dettaglio fine L1-L2 da OpenStreetMap e ricava i livelli alti dai bassi (applySource).
// Il disegno dei risultati e' in draw.js e raster.js; qui i dati e i passi del calcolo. I comandi dell'interfaccia (selInfo, fitCell...) si chiamano tramite HM.
(function () {
  "use strict";
  const HM = window.HM, { H, D, $, fmt, st, log, busy, map, redraw, mpp, curLevel, autoView, visible, viewPad, NC, covOf, terOf, liveLayer, rasterOf, COV } = HM;
  const fitCell = (...a) => HM.fitCell(...a), selInfo = () => HM.selInfo(), summary = () => HM.summary(), trip = () => HM.trip(), updTpl = () => HM.updTpl(), levelChanged = () => HM.levelChanged(), setStep = (...a) => HM.setStep(...a);
  // archetipo dedotto dall'area (ipotesi): quota e pendenza per la montagna, posizione per le facciate climatiche
  function guessArch(A, lat, lng) {
    let n = 0, el = 0, sl = 0; const { w, h, dem, cm } = A;
    for (let r = 1; r < h - 1; r += 3) for (let c = 1; c < w - 1; c += 3) { const i = r * w + c; if (dem[i] <= 0) continue; n++; el += dem[i]; sl += Math.hypot(dem[i + 1] - dem[i - 1], dem[i + w] - dem[i - w]) / (2 * cm) * 100; }
    el = n ? el / n : 0; sl = n ? sl / n : 0;
    if (el > 700 || sl > 25) return ["montano", `quota media ${fmt(el)} m, pendenza media ${fmt(sl)}%`];
    if (lat < 44.6 && lng > -9.5 && lng < 36) return ["mediterraneo", `latitudine ${fmt(lat, 1)}°, bacino mediterraneo`];
    if ((lng < -1.5 && lat >= 42) || (lat > 51 && lng < -2.5)) return ["atlantico", "facciata atlantica"];
    if (lng >= 9 && lat >= 46.5) return ["centroest", "Europa centrale"];
    return ["nordovest", "pianure e colline nord-occidentali"];
  }
  // ---- generazione: il motore gira in un Web Worker (la pagina resta viva), con avanzamento nel pulsante e Annulla
  let ENGINE_URL = null;
  // il motore usa d3-delaunay per la rete stradale: il worker lo carica dallo stesso indirizzo della pagina
  const DELAUNAY_SRC = (document.querySelector('script[src*="d3"]') || {}).src || "";
  function engineWorker() { ENGINE_URL = ENGINE_URL || URL.createObjectURL(new Blob([(DELAUNAY_SRC ? `importScripts(${JSON.stringify(DELAUNAY_SRC)});\n` : "") + HM_ENGINE.toString() + "\nconst E=HM_ENGINE();onmessage=e=>{try{if(e.data.hydro){postMessage({S:E.hydroCore(...e.data.hydro)});return}const S=E.generate(e.data.A,e.data.T,s=>postMessage({log:s}),(k,o)=>postMessage({snap:k,o}),(k,o)=>postMessage({live:k,o}));postMessage({S})}catch(err){postMessage({err:String(err&&err.message||err)})}};"], { type: "text/javascript" })); return new Worker(ENGINE_URL); }
  // il bacino largo (fiumi da monte): solo l'idrologia, nello stesso worker del motore
  function hydroWorker(dem, w, h, tok) { return new Promise((res, rej) => { let k; try { k = engineWorker(); } catch (e) { res(hydroCore(dem, w, h)); return; }
    tok.kill = () => { k.terminate(); rej(new Error("annullato")); }; k.onmessage = e => { k.terminate(); e.data.S ? res(e.data.S) : rej(new Error(e.data.err)); }; k.onerror = e => { e.preventDefault(); k.terminate(); res(hydroCore(dem, w, h)); }; k.postMessage({ hydro: [dem, w, h] }); }); }
  function runEngine(A, T, onLog, tok, onSnap, onLive) {
    return new Promise((res, rej) => {
      const inPage = () => { try { res(generate(A, T, onLog, onSnap, onLive)); } catch (er) { rej(er); } };
      let w; try { w = engineWorker(); }
      catch (e) { inPage(); return; } // senza worker (alcuni browser aprendo il file in locale) si calcola nella pagina
      let ok = false;
      tok.kill = () => { w.terminate(); rej(new Error("annullato")); };
      w.onmessage = e => { const d = e.data; ok = true; if (d.live) onLive(d.live, d.o); else if (d.snap) onSnap(d.snap, d.o); else if (d.log != null) onLog(d.log); else if (d.err) { w.terminate(); rej(new Error(d.err)); } else { w.terminate(); res(d.S); } };
      w.onerror = e => { e.preventDefault(); w.terminate(); if (!ok) inPage(); else rej(new Error(e.message || "errore nel calcolo")); };
      w.postMessage({ A, T });
    });
  }
  // avanzamento (ipotesi di peso delle fasi): scarico 0-30%, regole 30-88%, esagoni 88-100%
  const STAGE = [[/Scarico il rilievo \(/, 4], [/rilievo largo/, 18], [/Applico le regole/, 30], [/^ *Acque/, 34], [/^ *Insediamenti/, 44], [/^ *Apertura 1/, 52], [/^ *Strade/, 58], [/^ *Apertura 2/, 66], [/^ *Apertura 3/, 72], [/^ *Apertura 4/, 77], [/^ *Apertura 5/, 80], [/^ *Copertura/, 84], [/Passo agli esagoni/, 88]];
  function setProg(p) { const b = $("go"); b.hidden = false; b.classList.add("running"); b.style.setProperty("--p", p + "%"); b.disabled = false; b.textContent = `Ricostruendo… ${Math.round(p)}%  ·  Annulla`; }
  function endProg() { const b = $("go"); b.classList.remove("running"); setTimeout(selInfo, 0); }
  function cancelGen() { dropLive(); const t = st.gen; if (!t) return; t.dead = true; if (t.kill) t.kill(); st.gen = null; endProg(); busy(false); log("Ricostruzione annullata."); }
  // PRIMA LE CASELLE, POI I DATI (v0.24). Dalla zona scelta si ricava, per ogni livello, l'insieme delle caselle da riempire: la casella che contiene la zona (o, se la
  // zona e' piu' grande, quella al suo centro) con tutte le sue discendenti. Poi si riempiono i livelli dal piu' basso al piu' alto.
  // Un rilievo solo regge 4 livelli (ogni livello in piu' chiede 25 volte i pixel: 10 livelli sarebbero 235.000 celle per lato), percio' il calcolo si fa a FASCE
  // annidate, ognuna col suo rilievo: per una zona L6, L3-L6 sulla zona, poi L6-L9 e L7-L10 attorno. L1-L2 stanno sotto il rilievo (celle da 10-15 m): li da' il
  // dettaglio fine di OpenStreetMap, subito per la casella L4 al centro, per le altre quando ci si avvicina (una zona L6 intera sarebbero 9,8 milioni di caselle L1)
  const SPAN = 3; // livelli sotto la casella piu' grande di una fascia
  function planZone(sel, N) { const c = H.center(sel.L, sel.q, sel.r), cm13 = 156543.034 * Math.cos(c[0] * Math.PI / 180) / 8192;
    let floor = 1; while (floor < 10 && H.lv(floor).areaM2 / (cm13 * cm13) < 6) floor++;
    const Lbot = Math.min(10, Math.max(floor, sel.L - N + 1)), Ltop = Math.min(10, Math.max(sel.L, Lbot + N - 1));
    // la casella di livello T che contiene la zona, o quella al suo centro se la zona e' piu' grande
    const cell = T => { if (T >= sel.L) { const [q, r] = H.ancestor(sel.L, sel.q, sel.r, T); return { L: T, q, r }; } const k = 5 ** (sel.L - T); return { L: T, q: sel.q * k, r: sel.r * k }; };
    const bands = []; for (let b = Lbot; ; b += SPAN) { const t = Math.min(Ltop, b + SPAN); bands.push({ top: cell(t), bot: Math.min(b, Math.max(Lbot, t - SPAN)) }); if (t >= Ltop) break; }
    const nFine = Math.max(0, Math.min(N - (Ltop - Lbot + 1), Lbot - 1)), sets = []; // L1-L2
    for (let L = Lbot - nFine; L <= Ltop; L++) { const top = L < Lbot ? cell(4) : [...bands].reverse().find(b => b.bot <= L && L <= b.top.L).top; sets.push({ L, top, n: 25 ** (top.L - L) }); }
    return { N, Lbot: Math.min(Lbot, Ltop), Ltop, bands, sets, nFine, centre: cell(4), top: bands[0].top, main: Math.max(0, bands.findIndex(b => b.top.L >= sel.L)) }; }
  // unisce le fasce in una mappa sola: per ogni livello vale la fascia che copre piu' terreno. main = la fascia della zona (passi 1-7, riepilogo), fine = la piu' fine (dettaglio)
  function mergeBands(bands, info) { const by = [...bands].sort((a, b) => b.Lsel - a.Lsel), lv = {}; for (const b of by) for (let L = b.Lmin; L <= b.Lsel; L++) if (!lv[L]) { lv[L] = b.lv[L]; lv[L].band = b; }
    const top = by[0], fine = by[by.length - 1], main = bands[Math.min(info.mainAt, bands.length - 1)];
    return { ...info, bands: by, main, fine, lv, S: main.S, A: main.A, T: main.T, sel: top.sel, Lsel: top.Lsel, Lmin: fine.Lmin, eMin: Math.min(...by.map(b => b.eMin)), eMax: Math.max(...by.map(b => b.eMax)), rasters: {} }; }

  // ---------------------------------------------------------------- DA DOVE VENGONO I LIVELLI ALTI (prova A/B, pannello Debug)
  // A «rilievo»: ogni livello dal rilievo della sua fascia. B «figli»: dal basso verso l'alto, una casella con tutti e 25 i figli prende la loro media, e il rilievo resta
  // solo dove i figli non ci sono. Si media cio' che si puo' mediare (copertura, quota, pendenza, abitanti); fiumi, strade e verso dell'acqua sono una rete e restano
  // quelli del livello. I valori del rilievo si tengono da parte (h.rel): si passa da A a B e ritorno senza ricalcolare
  const KEEP = ["cnt", "elev", "slope", "pop", "town", "townPop", "name", "cov", "ter", "pace"];
  // classe, terreno e marcia di una casella dai suoi dati
  function classify(h) { const t = h.n || 1; let best = 1, bv = -1; for (let k = 1; k < NC; k++) if (h.cnt[k] > bv) { bv = h.cnt[k]; best = k; } // la piu' presente; l'abitato e' un simbolo (settle)
    h.cov = best; h.ter = terOf(h.slope);
    // marcia (ipotesi): strada = Normale; acqua o roccia = Ostacolo; bosco, palude o pendenza oltre il 20% (Tobler: ~2,5 km/h in salita) = Lenta
    const f = k => h.cnt[k] / t, closed = f(5) + f(6);
    h.pace = f(7) + f(9) >= 0.5 || f(10) >= 0.5 ? "ostacolo" : h.road >= 2 ? "normale" : (h.slope >= 45 || f(8) >= 0.5) ? "ostacolo" : (h.slope >= 20 || closed >= 0.5) ? "lenta" : "normale"; }
  function applySource(R) { if (!R) return; R.cmp = [];
    for (let L = R.Lmin; L <= R.Lsel; L++) { R.lv[L].cstep = 0; for (const h of R.lv[L].hexes) if (h.rel) { Object.assign(h, h.rel); h.rel = null; } }
    if (st.src != "figli") return; const C = R.detail && R.centre && R.detail[R.centre];
    for (let L = R.Lmin; L <= R.Lsel; L++) { const lvd = R.lv[L], low = R.lv[L - 1], cmp = { L, n: 0, cov: 0, elev: 0, slope: 0, of: lvd.hexes.length };
      for (const h of lvd.hexes) { let cnt = null, o = {};
        if (L == R.Lmin) { const d = C && C.lv[L], i = d && d.idx.get(H.key(h.q, h.r)); if (i === undefined || !d) continue; cnt = Array.from(d.hexes[i].cnt, v => v / d.hexes[i].n); } // L1-L2 del centro: solo la copertura
        else { const kids = H.children(h.q, h.r).map(([q, r]) => low.hexes[low.idx.get(H.key(q, r))]); if (kids.some(k => !k || !k.n)) continue; if (low.band === lvd.band && !kids.some(k => k.rel)) continue; // stessa fascia: la casella e' gia' la somma dei figli
          cnt = new Array(NC).fill(0); o = { elev: 0, slope: 0, pop: 0, town: undefined, townPop: undefined, name: undefined }; let np = -1;
          for (const k of kids) { for (let c = 0; c < NC; c++) cnt[c] += k.cnt[c] / k.n / 25; o.elev += k.elev / 25; o.slope += k.slope / 25; o.pop += k.pop || 0; if (k.town) { o.town = true; if (!(o.townPop >= k.townPop)) { o.townPop = k.townPop; o.name = k.name; np = 1e18; } } else if (k.name && (k.pop || 0) > np) { np = k.pop || 0; o.name = k.name; } } }
        h.rel = {}; for (const k of KEEP) h.rel[k] = h[k]; h.cnt = Float32Array.from(cnt, v => v * h.n); Object.assign(h, o); classify(h);
        cmp.n++; if (h.cov != h.rel.cov) cmp.cov++; cmp.elev += Math.abs(h.elev - h.rel.elev); cmp.slope += h.slope - h.rel.slope; }
      if (cmp.n) { cmp.elev /= cmp.n; cmp.slope /= cmp.n; R.cmp.push(cmp); } } }
  // il contorno esatto di una casella (unione dei discendenti) sporge fino al 25% oltre l'esagono regolare
  const bboxOf = ({ L, q, r }) => { const lats = [], lngs = [], Ld = Math.max(1, L - 2); for (const [a, b] of H.descendants(L, q, r, Ld)) for (const [la, lo] of H.corners(Ld, a, b)) { lats.push(la); lngs.push(lo); } return { S: Math.min(...lats), N: Math.max(...lats), W: Math.min(...lngs), E: Math.max(...lngs) }; };
  const boundsOf = (g, W, Hh) => [[D.py2lat(g.py0 + Hh, g.z), D.px2lon(g.px0, g.z)], [D.py2lat(g.py0, g.z), D.px2lon(g.px0 + W, g.z)]];
  // sotto L6 le regole usano i dintorni: il rilievo e' quello della casella L6 che contiene la zona (una casella L4 sola sarebbe 15 pixel)
  const around = t => { if (t.L >= 6) return t; const [q, r] = H.ancestor(t.L, t.q, t.r, 6); return { L: 6, q, r }; };
  const dropLive = () => { if (st.live) { st.live.remove(); st.live = null; } };
  async function startGen() {
    if (!st.sel || st.gen) return; const tok = st.gen = { dead: false, t0: performance.now(), moved: false };
    const P = st.plan = planZone(st.sel, Math.max(1, Math.min(10, +$("nlev").value || 10))), nb = P.bands.length; let bi = 0, autoV = st.L.view;
    // il livello mostrato segue il calcolo finche' l'utente non ne sceglie uno
    const showLevel = () => { if (st.L.view != autoV) return; st.L.view = 0; st.L.view = autoV = autoView(); };
    const prog = p => setProg((bi + p / 100) / nb * 100);
    // la camera segue il calcolo finche' l'utente non la muove
    const frameCell = t => { if (tok.moved) return; const c = H.center(t.L, t.q, t.r); fitCell(t.L, c[0], c[1]); };
    frameCell(P.top); waitAnim(); $("log").textContent = ""; st.route = null; busy(true); prog(1);
    const chk = () => { if (tok.dead) throw new Error("annullato"); };
    const lg = m => { if (tok.dead) return; log(m); for (const [re, p] of STAGE) if (re.test(m)) { prog(p); break; } };
    await new Promise(r => setTimeout(r, 20));
    try {
      const sel = st.sel, bands = [], c = H.center(sel.L, sel.q, sel.r), year = st.inMode == "base" ? 1300 : +$("year").value; let T = null, arch = "";
      lg(`${P.sets.length} livelli da riempire, dal più basso: ` + P.sets.map(s => `L${s.L} ${fmt(s.n)}`).join(", ") + ` caselle. Fasce di calcolo: ${P.bands.map(b => `L${b.bot}-L${b.top.L}`).join(", ")}.`);
      // le forme di OpenStreetMap per la casella L4 al centro (L1-L2) si chiedono subito e arrivano mentre il motore lavora
      const C = P.nFine ? P.centre : null, forms = C ? centreForms(C) : null;
      for (const band of P.bands) {
        const { top, bot } = band; if (bi) { frameCell(top); lg(`Area L${top.L} (${H.lv(top.L).area})…`); }
        const cmWant = Math.sqrt(H.lv(bot).areaM2 / 6), need = Math.ceil(Math.sqrt(H.lv(top.L).areaM2 * 1.5) / cmWant), maxPx = Math.max(900, Math.min(2400, need));
        // il rilievo si disegna un pezzo per volta, mentre arriva
        let live = null; const onTile = (G, tx, ty) => { if (tok.dead) return; if (!live) { dropLive(); live = st.live = liveLayer(boundsOf(G, G.w, G.h), G.w, G.h, st.opacity); } live.push("tile", { img: reliefImg(G, tx, ty, 256), tx: Math.max(0, tx), ty: Math.max(0, ty) }); };
        // localita' OSM: servivano solo al genius loci (spento dalla v0.19). Non si chiedono in Base: era il passo che poteva durare un minuto
        const A = await D.loadArea(bboxOf(around(top)), { osm: st.inMode == "adv" && $("osm").checked, maxPx, cmWant, onWide: (g, a, b, f) => { if (!tok.dead && live) live.push("row", { f }); }, hydro: (d, w, h) => hydroWorker(d, w, h, tok) }, lg, onTile); chk();
        if (!T) { // parametri secondo il livello di input, uguali per tutte le fasce
          let why = ""; arch = st.inMode == "base" ? "auto" : $("arch").value;
          if (arch == "auto") { [arch, why] = guessArch(A, c[0], c[1]); st.lastArch = arch; lg(`Archetipo dedotto: ${ARCH[arch].n} (${why}).`); }
          if (st.inMode == "adv") T = { d: +$("dens").value, u: +$("urb").value, r: $("regime").value, f: $("fase").value, p: +$("prima").value, k: Object.fromEntries(HM.KN.map(([k]) => [k, +$("k_" + k).value])) };
          else { const a = archRow(arch, year); T = { d: a.d, u: a.u, r: a.r, f: a.f, p: a.p, k: Object.fromEntries(HM.KN.map(([k]) => [k, +$("k_" + k).value])) }; lg(`Anno ${year}: densità ~${a.d} ab/km², ${a.u}% in città, regime ${a.r}, fase ${a.f}.`); }
          T.lat = c[0]; T.y = year; }
        live.push("base", { img: reliefImg({ w: A.w, h: A.h, dem: A.dem, z: A.grid.z, py0: A.grid.py0 }, 0, 0, Math.max(A.w, A.h)) });
        lg("Applico le regole…"); const t0 = performance.now();
        const S = await runEngine(A, T, s => lg("  " + s), tok, (k, o) => snapStep(k, o, A, tok, live), (op, o) => { if (!tok.dead) live.push(op, o); }); chk();
        lg(`Regole applicate in ${((performance.now() - t0) / 1000).toFixed(1)} s. Passo agli esagoni…`); stepUI(5);
        const t1 = performance.now(); live.now("base", { img: rasterOf(5, S, null) });
        const R = await hexify(S, A, top, T, bot, live, f => { chk(); prog(88 + 12 * f); }); chk();
        lg(`Esagoni L${R.Lmin}-L${top.L} in ${((performance.now() - t1) / 1000).toFixed(1)} s.`); if (R.Lmin > bot) lg(`Nota: il rilievo scaricato non basta per L${bot}; qui il livello più fine è L${R.Lmin}.`);
        const first = !bands.length, detail = first ? {} : st.res.detail; bands.push(R);
        // L1-L2 del centro: appena il motore sa cosa c'e' attorno. Se OpenStreetMap non ha ancora risposto si usa il motore, e le forme si aggiungono all'arrivo
        if (first && C && inCell(C, R)) { const els = await Promise.race([forms, new Promise(r => setTimeout(r, 1500, undefined))]); chk(); detail[H.id(4, C.q, C.r)] = computeDetail(R, C.q, C.r, els); tok.late = !els; lg(`L1-L2 al centro: ${els ? `${fmt(els.length)} forme di OpenStreetMap` : els === null ? "solo dal motore, OpenStreetMap non risponde" : "per ora solo dal motore, OpenStreetMap non ha ancora risposto"}.`); }
        st.res = mergeBands(bands, { year, arch, detail, centre: C && H.id(4, C.q, C.r), mainAt: P.main }); tok.res = st.res; applySource(st.res);
        dropLive(); $("result").hidden = $("resbar").hidden = $("diary").hidden = false; $("regen").classList.remove("dirty"); summary(); showLevel(); setStep(7); bi++; prog(0);
      }
      if (st.trip.pts.length > 1) trip();
      { const m = st.res.main, h = m.lv[m.Lsel].hexes[0], mx = Math.max(...h.cnt) / (h.n || 1); if (mx > 0.95) lg(`Attenzione: risultato quasi uniforme (${fmt(mx * 100)}% di una sola copertura). Controlla anno, densità e che il rilievo sia stato scaricato.`); }
      if (tok.late) { const R = st.res; forms.then(els => { if (!els || st.res !== R) return; R.detail[R.centre] = computeDetail(R.fine, C.q, C.r, els); applySource(R); HM.debugInfo(); redraw(); log(`L1-L2 al centro: aggiunte ${fmt(els.length)} forme di OpenStreetMap.`); }); }
      // fine: la camera torna sulla zona (se l'utente non l'ha mossa), il livello e' il piu' fine che li' si legge, e il cursore passa a Ispeziona se l'utente non ha scelto altro
      if (!tok.moved) fitCell(sel.L, c[0], c[1], false); showLevel(); if (!tok.modeSet) HM.setMode("inspect");
      levelChanged(); updTpl(); selInfo(); HM.debugInfo(); lg(`Fatto: da L${st.res.Lmin - (C ? P.nFine : 0)} a L${st.res.Lsel}. Shift + rotella o la scala a destra cambiano il livello mostrato.`);
      if (sel.L <= 5) setTimeout(() => autoDetail(true, sel), 400); // zona piccola: il dettaglio fine si fa subito su tutta la zona
    } catch (e) { if (!tok.dead) dropLive(); if (tok.dead || e.message == "annullato") return; lg("Errore: " + e.message); console.error(e); }
    finally { if (st.gen === tok) { st.gen = null; endProg(); busy(false); } }
  }
  // l'utente che muove la mappa durante il calcolo tiene il comando della camera
  map.on("dragstart", () => { if (st.gen) st.gen.moved = true; }); map.getContainer().addEventListener("wheel", () => { if (st.gen) st.gen.moved = true; }, { passive: true, capture: true });

  // animazione d'attesa: le caselle dell'area calcolata si accendono a onde finche' non arriva il primo pezzo di rilievo
  function waitAnim() { const tick = () => { if (!st.gen || st.live || st.gen.res) return; redraw(); requestAnimationFrame(tick); }; requestAnimationFrame(tick); }
  const stepUI = k => [...$("steps").children].forEach((bt, i) => { bt.classList.toggle("on", i == k); bt.classList.toggle("done", i < k); });
  // un passo finito diventa il fondo su cui si disegnano i fotogrammi del passo dopo
  function snapStep(k, o, A, tok, live) { if (tok.dead) return; const S = snapStep.S = k == 1 ? { A } : snapStep.S; Object.assign(S, o); if (k == 1) S.A = { dem: o.dem, places: [] };
    live.push("base", { img: rasterOf(k, S, null) }); stepUI(k); }
  // rilievo in grigi (quota assoluta su scala di radice + ombreggiatura): stessa resa per un pezzo solo e per tutta l'area. tx, ty: angolo del pezzo nella griglia
  function reliefImg(G, tx, ty, n) { const x0 = Math.max(0, tx), y0 = Math.max(0, ty), x1 = Math.min(G.w, tx + n), y1 = Math.min(G.h, ty + n), w = Math.max(1, x1 - x0), h = Math.max(1, y1 - y0), dem = G.dem, W = G.w, cv = document.createElement("canvas"); cv.width = w; cv.height = h;
    const x = cv.getContext("2d"), im = x.createImageData(w, h), d = im.data, cm = 156543.034 * Math.cos(D.py2lat(G.py0 + G.h / 2, G.z) * Math.PI / 180) / 2 ** G.z;
    for (let r = y0; r < y1; r++) for (let c = x0; c < x1; c++) { const e = dem[r * W + c], sh = Math.max(-1, Math.min(1, (e - dem[Math.max(y0, r - 1) * W + Math.max(x0, c - 1)]) / cm * 2)), v = 80 + 130 * Math.min(1, Math.sqrt(Math.max(0, e) / 2500)) + 45 * sh, o = ((r - y0) * w + c - x0) * 4;
      d[o] = e <= 0 ? 70 : v; d[o + 1] = e <= 0 ? 105 : v; d[o + 2] = e <= 0 ? 150 : v; d[o + 3] = 255; }
    x.putImageData(im, 0, 0); return cv; }
  // passaggio agli esagoni. Gira nella pagina ma a fette da 40 ms: tra una e l'altra la pagina respira e le caselle calcolate si vedono comparire
  async function hexify(S, A, sel, T, Lwant, live, onProg) {
    let tY = performance.now(); const breathe = async f => { if (performance.now() - tY < 40) return; onProg(f); await new Promise(r => setTimeout(r, 0)); tY = performance.now(); };
    const { W, H: Hh, cm } = S, N = W * Hh, gz = A.grid.z;
    let Lmin = Math.min(sel.L, Math.max(sel.L - 1, Lwant || 1)); while (Lmin > Math.max(1, Lwant || 1) && H.lv(Lmin - 1).areaM2 / (cm * cm) >= 6) Lmin--;
    if (H.lv(Lmin).areaM2 / (cm * cm) < 4) Lmin = sel.L; // area troppo grossolana anche per i figli
    const lats = new Float64Array(Hh), lngs = new Float64Array(W);
    for (let r = 0; r < Hh; r++) lats[r] = D.py2lat(A.grid.py0 + r + 0.5, gz);
    for (let c = 0; c < W; c++) lngs[c] = D.px2lon(A.grid.px0 + c + 0.5, gz);
    // le caselle del livello piu' basso si creano vuote prima di guardare il rilievo; ogni pixel va poi alla sua (quelli fuori dall'insieme non contano)
    const lv = {}; const idx0 = new Map(), hex0 = H.descendants(sel.L, sel.q, sel.r, Lmin).map(([q, r], i) => { idx0.set(H.key(q, r), i); return { q, r }; }), pix = new Int32Array(N).fill(-1);
    const cells = document.createElement("canvas"); cells.width = W; cells.height = Hh; const cx = cells.getContext("2d"), rgbCov = COV.map(c => [1, 3, 5].map(i => parseInt(c[1].slice(i, i + 2), 16))); let rowIm = cx.createImageData(W, 1), tL = 0;
    for (let r = 0; r < Hh; r++) { for (let c = 0; c < W; c++) {
      const [q, rr] = H.fromLatLng(Lmin, lats[r], lngs[c]), v0 = idx0.get(H.key(q, rr)), i = v0 === undefined ? -1 : v0;
      pix[r * W + c] = i; const o = c * 4; if (i < 0) rowIm.data[o + 3] = 0; else { const b = rgbCov[covOf(S, r * W + c)], f = 0.8 + 0.2 * ((i * 7919) % 5) / 4; rowIm.data[o] = b[0] * f; rowIm.data[o + 1] = b[1] * f; rowIm.data[o + 2] = b[2] * f; rowIm.data[o + 3] = 255; }
    }
      cx.putImageData(rowIm, 0, r); if (performance.now() - tL > 60) { tL = performance.now(); live.now("cells", { img: cells, f: r / Hh }); } await breathe(0.6 * r / Hh); }
    live.now("cells", { img: cells, f: 1 });
    lv[Lmin] = { hexes: hex0, idx: idx0, pix };
    for (let L = Lmin + 1; L <= sel.L; L++) {
      const prev = lv[L - 1], idx = new Map(), hexes = [], up = new Int32Array(prev.hexes.length);
      prev.hexes.forEach((h, j) => { const [q, r] = H.parent(h.q, h.r), k = H.key(q, r); let i = idx.get(k); if (i === undefined) { i = hexes.length; hexes.push({ q, r }); idx.set(k, i); } up[j] = i; });
      const p2 = new Int32Array(N); for (let i = 0; i < N; i++) p2[i] = prev.pix[i] < 0 ? -1 : up[prev.pix[i]];
      lv[L] = { hexes, idx, pix: p2 };
    }
    // statistiche per casella e livello
    let eMin = 1e9, eMax = -1e9;
    for (let L = Lmin; L <= sel.L; L++) { await breathe(0.6 + 0.4 * (L - Lmin) / (sel.L - Lmin + 1));
      const { hexes, pix } = lv[L], n = hexes.length, cnt = new Float32Array(n * NC), brg = new Uint8Array(n), tot = new Float32Array(n), el = new Float64Array(n), sl = new Float64Array(n), road = new Uint8Array(n), riv = new Float32Array(n), rivPix = new Int32Array(n).fill(-1), nav = new Uint8Array(n);
      for (let i = 0; i < N; i++) { const h = pix[i]; if (h < 0) continue; cnt[h * NC + covOf(S, i)]++; if (S.bridge[i]) brg[h] = 1; tot[h]++; el[h] += S.A.dem[i]; sl[h] += Math.tan(S.slope[i] * Math.PI / 180) * 100;
        if (S.road[i] > road[h]) road[h] = S.road[i]; if (S.stream[i] && !S.sea[i]) { const a = S.acc[i] * S.ckm; if (a > riv[h]) { riv[h] = a; rivPix[h] = i; } } if (S.nav[i] && S.stream[i]) nav[h] = 1; }
      hexes.forEach((h, j) => {
        const t = tot[j] || 1; h.n = tot[j]; h.cnt = cnt.slice(j * NC, j * NC + NC); h.bridge = brg[j]; h.elev = el[j] / t; h.slope = sl[j] / t; h.road = road[j]; h.riv = riv[j]; h.nav = nav[j];
        eMin = Math.min(eMin, h.elev); eMax = Math.max(eMax, h.elev);
        classify(h);
        // fiume: si segue l'acqua dal punto di bacino massimo fino a uscire dalla casella
        h.down = null; const m = rivPix[j];
        if (m >= 0) { let i = m, steps = 0; while (S.recv[i] >= 0 && pix[i] == j && steps < 20000) { i = S.recv[i]; steps++; }
          if (pix[i] >= 0 && pix[i] != j) h.down = { i: pix[i] };
          else if (pix[i] != j) h.down = { ll: [lats[(i / W) | 0], lngs[i % W]] }; }
      });
      // abitati
      for (const nd of S.nodes) { const h = pix[nd.r * W + nd.c]; if (h < 0) continue; const x = hexes[h]; x.pop = (x.pop || 0) + nd.pop;
        if (nd.cls == "town") { x.town = true; if (!x.townPop || nd.pop > x.townPop) { x.townPop = nd.pop; x.name = nd.name || x.name || ""; } } else if (!x.town && nd.name && (!x.name || nd.pop > (x.namePop || 0))) { x.name = nd.name; x.namePop = nd.pop; } }
      // strade: sequenze di caselle lungo i percorsi del motore, centro-centro
      const seg = new Map();
      for (const p of (S.paths || [])) { let last = -1;
        for (let k = 0; k < p.p.length; k += 2) { const ii = p.p[k] * W + p.p[k + 1], h = pix[ii]; if (h < 0 || !S.land[ii]) { last = -1; continue; } if (last >= 0 && h != last) { const a = Math.min(h, last), b = Math.max(h, last), kk = a * 1e7 + b; seg.set(kk, Math.max(seg.get(kk) || 0, p.cl || 1)); } last = h; } }
      lv[L].roads = [...seg].map(([kk, c]) => [Math.floor(kk / 1e7), kk % 1e7, c]);
      // una strada sulla casella anche se il percorso la attraversa solo in parte
      for (const [a, b, c] of lv[L].roads) { if (c > hexes[a].road) hexes[a].road = c; if (c > hexes[b].road) hexes[b].road = c; }
      hexes.forEach(h => { if (h.road >= 2 && h.pace == "lenta") h.pace = "normale"; });
    }
    return { S, A, T, sel, Lmin, Lsel: sel.L, lv, eMin, eMax };
  }

  // ---------------------------------------------------------------- dettaglio fine L1-L3 su una casella L4, da forme OSM filtrate
  // classi: 0-11 come COV (10 ghiaccio, 11 sabbia); 30 abitato solo vicino al nucleo storico del motore; 31 casa rurale (solo su terra aperta); 20+k aperto, solo se il motore non dice bosco o palude
  function osmCode(t, isLine) {
    if (isLine) { const w = t.waterway; if (w == "river") return [7, 10]; if (w == "stream") return [7, 3]; if (w == "brook" || w == "rivulet") return [7, 1.5];
      if (t.barrier == "hedge" || t.natural == "tree_row") return ["siepe"]; if (t.barrier == "city_wall" || t.historic == "city_walls" || t.barrier == "wall" && t.historic) return ["mura"]; return null; }
    if (t.historic && t.historic != "memorial" || t.amenity == "place_of_worship" || /^(church|chapel|cathedral|basilica|castle|monastery|tower|fort)$/.test(t.building || "")) return [0];
    if (t.building) return /^(farm|farmhouse|barn|farm_auxiliary|stable|cowshed)$/.test(t.building) ? [31] : [30];
    // v0.19: ghiaccio e sabbia spenti (non dimostrabili per il passato); la zona umida OSM e' acqua, come nel motore
    if (t.natural == "glacier" || /^(beach|sand|dune)$/.test(t.natural || "")) return null;
    if (t.water == "reservoir" || t.landuse == "reservoir" || t.landuse == "basin") return null; // invasi artificiali: fuori
    if (t.natural == "water" || t.waterway == "riverbank") return [7];
    if (t.natural == "wetland") return [7];
    if (t.natural == "wood" || t.landuse == "forest") return [5];
    if (/^(bare_rock|scree|cliff|shingle)$/.test(t.natural || "")) return [8];
    if (/^(heath|scrub)$/.test(t.natural || "")) return [24];
    if (t.natural == "grassland" || /^(meadow|grass|village_green|pasture)$/.test(t.landuse || "")) return [23];
    if (/^(vineyard|orchard|olive_grove)$/.test(t.landuse || "") || t.leisure == "garden") return [22];
    if (/^(farmland|farmyard|allotments)$/.test(t.landuse || "")) return [21];
    if (/^(residential|retail|commercial|religious)$/.test(t.landuse || "")) return [30];
    return null;
  }
  const PRIO = c => c >= 20 && c < 30 ? 1 : c == 5 ? 2 : c == 6 || c == 8 || c == 10 || c == 11 ? 3 : c == 30 ? 4 : c == 7 ? 5 : 6;
  // F: la fascia piu' fine (motore e rilievo). Restituisce le caselle L1-L4 dentro la casella L4 (q4, r4); els = forme OSM (null: solo il motore)
  function computeDetail(F, q4, r4, els) {
    const S = F.S, nEls = els ? els.length : 0;
    const d2 = H.descendants(4, q4, r4, 2), xs = [], ys = [];
    for (const [q, r] of d2) for (const [a, b] of H.cornersXY(2, q, r)) { xs.push(a); ys.push(b); }
    const x0 = Math.min(...xs) - 5, x1 = Math.max(...xs) + 5, y0 = Math.min(...ys) - 5, y1 = Math.max(...ys) + 5;
    const ll = [[x0, y0], [x1, y0], [x0, y1], [x1, y1]].map(([a, b]) => H.inv(a, b)), bb = { S: Math.min(...ll.map(p => p[0])), N: Math.max(...ll.map(p => p[0])), W: Math.min(...ll.map(p => p[1])), E: Math.max(...ll.map(p => p[1])) };
    els = (els || []).filter(e => !e.bounds || (e.bounds.maxlat >= bb.S && e.bounds.minlat <= bb.N && e.bounds.maxlon >= bb.W && e.bounds.minlon <= bb.E));
    // tela in coordinate di griglia, mezzo metro per pixel; colore = codice, con controllo per scartare i bordi sfumati
    const res = 0.75, cw = Math.ceil((x1 - x0) / res), ch = Math.ceil((y1 - y0) / res), cv = document.createElement("canvas"); cv.width = cw; cv.height = ch;
    const x = cv.getContext("2d"), toC = (lat, lng) => { const [a, b] = H.fwd(lat, lng); return [(a - x0) / res, (y1 - b) / res]; }, lines = [];
    const shapes = [];
    for (const e of els) { const t = e.tags || {};
      const rings = e.type == "way" ? (e.geometry ? [e.geometry] : []) : (e.members || []).filter(m => m.geometry && m.role != "inner").map(m => m.geometry);
      for (const g of rings) { const closed = g.length > 3 && g[0].lat == g[g.length - 1].lat && g[0].lon == g[g.length - 1].lon, isLine = !closed || (e.type == "way" && (t.waterway && !t.water && t.waterway != "riverbank" || t.barrier || t.natural == "tree_row"));
        const c = osmCode(t, isLine); if (!c) continue;
        if (isLine && typeof c[0] == "string") { lines.push({ id: e.type + e.id, k: c[0], ll: g.map(p => [p.lat, p.lon]) }); continue; }
        shapes.push({ code: c[0], w: c[1], line: isLine, pts: g.map(p => toC(p.lat, p.lon)) }); } }
    shapes.sort((a, b) => PRIO(a.code) - PRIO(b.code));
    for (const sh of shapes) { const col = `rgb(${sh.code},${255 - sh.code},77)`; x.beginPath(); sh.pts.forEach(([a, b], j) => j ? x.lineTo(a, b) : x.moveTo(a, b));
      if (sh.line) { x.lineCap = x.lineJoin = "round"; x.lineWidth = sh.w / res; x.strokeStyle = col; x.stroke(); } else { x.fillStyle = col; x.fill(); } }
    const img = x.getImageData(0, 0, cw, ch).data;
    const codeAt = (cx, cy) => { for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [2, 2], [-2, -2]]) { const px = Math.round(cx + dx), py = Math.round(cy + dy); if (px < 0 || py < 0 || px >= cw || py >= ch) continue;
      const o = (py * cw + px) * 4; if (img[o + 3] < 250) return -1; if (img[o + 2] == 77 && img[o] + img[o + 1] == 255) return img[o]; } return -1; };
    // base dal motore, e vicinanza al nucleo abitato del motore (200 m)
    const g = F.A.grid, near = Math.ceil(200 / S.cm), epix = (lat, lng) => { const c = Math.floor(D.lon2px(lng, g.z) - g.px0), r = Math.floor(D.lat2py(lat, g.z) - g.py0); return c >= 0 && r >= 0 && c < S.W && r < S.H ? r * S.W + c : -1; };
    // base: la classe del motore interpolata tra le 4 celle vicine (bordi morbidi invece di quadrati da 15-60 m)
    const wsum = new Float32Array(NC), baseAt = (lat, lng) => { const fx = D.lon2px(lng, g.z) - g.px0 - 0.5, fy = D.lat2py(lat, g.z) - g.py0 - 0.5, c0 = Math.floor(fx), r0 = Math.floor(fy), tx = fx - c0, ty = fy - r0; wsum.fill(0);
      for (const [dr, dc, w] of [[0, 0, (1 - tx) * (1 - ty)], [0, 1, tx * (1 - ty)], [1, 0, (1 - tx) * ty], [1, 1, tx * ty]]) { const r = Math.min(S.H - 1, Math.max(0, r0 + dr)), c = Math.min(S.W - 1, Math.max(0, c0 + dc)); wsum[covOf(S, r * S.W + c)] += w; }
      let b = 1; for (let k = 0; k < NC; k++) if (wsum[k] > wsum[b]) b = k; return b; };
    const coreCache = new Map(), nearCore = i => { if (coreCache.has(i)) return coreCache.get(i); const r0 = (i / S.W) | 0, c0 = i % S.W; let ok = false;
      for (let r = Math.max(0, r0 - near); r <= Math.min(S.H - 1, r0 + near) && !ok; r++) for (let c = Math.max(0, c0 - near); c <= Math.min(S.W - 1, c0 + near); c++) if (S.built[r * S.W + c]) { ok = true; break; }
      coreCache.set(i, ok); return ok; };
    const lv = {}, d1 = H.descendants(4, q4, r4, 1), hex1 = [], idx1 = new Map(); let osmHit = 0;
    for (const [q, r] of d1) { const [cx, cy] = H.toXY(1, q, r), [lat, lng] = H.inv(cx, cy), i = epix(lat, lng), base = i >= 0 ? baseAt(lat, lng) : 1, code = codeAt((cx - x0) / res, (y1 - cy) / res);
      let cl = base; if (code >= 0) { osmHit++;
        if (code < 20) cl = code; else if (code == 30) cl = i >= 0 && nearCore(i) ? 0 : base; else if (code == 31) cl = base >= 1 && base <= 4 ? 0 : base; else if (code >= 20) cl = base == 5 || base == 6 ? base : code - 20; }
      const cnt = new Float32Array(NC); cnt[cl] = 1; idx1.set(H.key(q, r), hex1.length); hex1.push({ q, r, cov: cl, cnt, n: 1 }); }
    lv[1] = { hexes: hex1, idx: idx1 };
    for (let L = 2; L <= 4; L++) { const prev = lv[L - 1], hexes = [], idx = new Map();
      for (const h of prev.hexes) { const [q, r] = H.parent(h.q, h.r), k = H.key(q, r); let j = idx.get(k); if (j === undefined) { j = hexes.length; idx.set(k, j); hexes.push({ q, r, cnt: new Float32Array(NC), n: 0 }); } const p = hexes[j]; for (let c = 0; c < NC; c++) p.cnt[c] += h.cnt[c]; p.n += h.n; }
      for (const h of hexes) { let b = 1; for (let c = 1; c < NC; c++) if (h.cnt[c] > h.cnt[b]) b = c; if (h.cnt[0] >= 0.4 * h.n) b = 0; h.cov = b; }
      lv[L] = { hexes, idx }; }
    return { q: q4, r: r4, lv, lines, osm: nEls, hit: osmHit / d1.length };
  }
  const inCell = (C, R) => { if (R.Lsel < 4) { const [q, r] = H.ancestor(R.Lsel, R.sel.q, R.sel.r, 4); return q == C.q && r == C.r; } const [q, r] = H.ancestor(4, C.q, C.r, R.Lsel); return q == R.sel.q && r == R.sel.r; };
  const centreForms = C => { const la = [], lo = [], m = 0.0015; for (const [a, b] of H.corners(4, C.q, C.r)) { la.push(a); lo.push(b); } return D.fine(Math.min(...la) - m, Math.min(...lo) - m, Math.max(...la) + m, Math.max(...lo) + m).catch(() => null); };
  // dettaglio fine automatico: quando si sceglie L1 o L2, scarica le forme OSM della vista e ridisegna le caselle L4 visibili
  let fineBusy = false, fineTimer = null;
  const needDetail = () => st.res && st.step == 7 && curLevel() < st.res.Lmin;
  async function autoDetail(all, zone) { // zone: la zona scelta dall'utente (puo' essere piu' piccola dell'area calcolata)
    const R = st.res; if (!R || fineBusy || (!all && !needDetail())) return; R.detail = R.detail || {}; const F = R.fine; // il dettaglio parte dalla fascia piu' fine: fuori di li' il motore non ha dati a questa scala
    let cand;
    if (zone) cand = zone.L <= 4 ? [H.ancestor(zone.L, zone.q, zone.r, 4)] : H.descendants(zone.L, zone.q, zone.r, 4);
    else if (F.Lsel <= 4) cand = [H.ancestor(F.Lsel, F.sel.q, F.sel.r, 4)];
    else { cand = visible(4, 400); if (!cand) return; cand = cand.filter(([q, r]) => { const [qa, ra] = H.ancestor(4, q, r, F.Lsel); return qa == F.sel.q && ra == F.sel.r; });
      // troppe caselle L4 in vista (camera lontana con livello fine bloccato): niente download enorme, si chiede di avvicinarsi
      if (cand.filter(([q, r]) => !R.detail[H.id(4, q, r)]).length > 36) { $("lvinfo").textContent = "Dettaglio fine: avvicinati per scaricarlo (troppa area in vista)."; return; } }
    const need = cand.filter(([q, r]) => !R.detail[H.id(4, q, r)]);
    if (!need.length) return;
    fineBusy = true; busy(true); const b = map.getBounds().pad(0.15), b4 = all || F.Lsel <= 4 ? null : viewPad(4); let els = null;
    if (!R.fineFail || Date.now() - R.fineFail > 60000) { $("lvinfo").textContent = "Dettaglio fine: scarico le forme di OpenStreetMap…";
      // riquadro: l'unione delle caselle L4 da calcolare (cosi' una casella non resta mai a meta')
      const todo = need.filter(([q, r]) => !b4 || b4.contains(H.center(4, q, r))), la = [], lo = []; for (const [q, r] of todo) for (const [p1, p2] of H.corners(4, q, r)) { la.push(p1); lo.push(p2); }
      const m = 0.0015; try { els = await D.fine(Math.min(...la) - m, Math.min(...lo) - m, Math.max(...la) + m, Math.max(...lo) + m); R.fineFail = 0; } catch (e) { R.fineFail = Date.now(); log("Dettaglio fine: OpenStreetMap non risponde, uso solo il motore (riprovo tra un minuto)."); } }
    // calcolo a pezzi: una casella L4 per volta, la pagina resta viva e si vede l'avanzamento
    const t0 = performance.now(); let n = 0; const todo2 = need.filter(([q, r]) => !b4 || b4.contains(H.center(4, q, r)));
    try { for (const [q, r] of todo2) { if (st.res !== R) break; R.detail[H.id(4, q, r)] = computeDetail(R.fine, q, r, els); n++; $("lvinfo").textContent = `Dettaglio fine: ${n} di ${todo2.length} caselle L4…`; if (n % 2 == 0) { redraw(); await new Promise(r => setTimeout(r, 0)); } } }
    finally { fineBusy = false; busy(false); } if (n) log(`Dettaglio fine: ${n} caselle L4 ${els ? `con ${fmt(els.length)} forme OSM` : "solo dal motore"} in ${((performance.now() - t0) / 1000).toFixed(1)} s.`);
    redraw(); if (n && !all) setTimeout(autoDetail, 50);
  }
  // il dettaglio fine si rimanda di 600 ms dopo l'ultimo movimento o cambio di livello
  const scheduleDetail = () => { clearTimeout(fineTimer); if (needDetail()) fineTimer = setTimeout(autoDetail, 600); };
  Object.assign(HM, { planZone, applySource, startGen, cancelGen, computeDetail, autoDetail, needDetail, scheduleDetail });
})();
