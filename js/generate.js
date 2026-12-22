// HexMaps: generazione. Decide le caselle da riempire (planZone), scarica il rilievo, fa girare il motore (Web Worker), passa agli esagoni (hexify) e ricava
// i livelli alti dai bassi (applySource). Le caselle L1 e L2 le riempie detail.js.
// Il disegno dei risultati e' in draw.js e raster.js; qui i dati e i passi del calcolo. I comandi dell'interfaccia (selInfo, fitCell...) si chiamano tramite HM.
(function () {
  "use strict";
  const HM = window.HM, { H, D, $, fmt, st, log, busy, map, redraw, autoView, NC, covOf, terOf, liveLayer, rasterOf, COV, fillFine, fineCount, zoneForms } = HM;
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
  function hydroWorker(dem, w, h, low, noSeed, tok) { return new Promise((res, rej) => { let k; try { k = engineWorker(); } catch (e) { res(hydroCore(dem, w, h, low, noSeed)); return; }
    tok.kill = () => { k.terminate(); rej(new Error("annullato")); }; k.onmessage = e => { k.terminate(); e.data.S ? res(e.data.S) : rej(new Error(e.data.err)); }; k.onerror = e => { e.preventDefault(); k.terminate(); res(hydroCore(dem, w, h, low, noSeed)); }; k.postMessage({ hydro: [dem, w, h, low, noSeed] }); }); }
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
  // PRIMA LE CASELLE, POI I DATI (v0.24). La mappa ha il livello scelto e tutti quelli sotto, fino a L1, su tutta l'area (v0.31): L1 si calcola per intero e i livelli
  // sopra ne sono la media. Si puo' fare fino a L7 (244 milioni di caselle L1). Da L8 in su sarebbero miliardi: il calcolo si fa a FASCE annidate attorno al centro,
  // ognuna col suo rilievo, e L1 copre solo la fascia piu' piccola. Una casella L1 da sola non e' una mappa: vale come una mappa L10 centrata li'
  const FULL = 7, SPAN = 3; // zona piu' grande coperta per intero; livelli sotto la casella piu' grande di una fascia
  function planZone(sel) { const c = H.center(sel.L, sel.q, sel.r), cm13 = 156543.034 * Math.cos(c[0] * Math.PI / 180) / 8192;
    let floor = 1; while (floor < 10 && H.lv(floor).areaM2 / (cm13 * cm13) < 6) floor++; // il livello piu' fine che il rilievo regge: L3 o L4, sotto riempie detail.js
    const full = sel.L > 1 && sel.L <= FULL, Lbot = Math.min(10, floor), Ltop = sel.L == 1 ? 10 : Math.max(sel.L, Lbot);
    // la casella di livello T che contiene la zona, o quella al suo centro se la zona e' piu' grande
    const cell = T => { if (T >= sel.L) { const [q, r] = H.ancestor(sel.L, sel.q, sel.r, T); return { L: T, q, r }; } const k = 5 ** (sel.L - T); return { L: T, q: sel.q * k, r: sel.r * k }; };
    const bands = full ? [{ top: cell(Ltop), bot: Lbot }] : []; for (let b = Lbot; !full; b += SPAN) { const t = Math.min(Ltop, b + SPAN); bands.push({ top: cell(t), bot: Math.min(b, Math.max(Lbot, t - SPAN)) }); if (t >= Ltop) break; }
    const nFine = Lbot <= 4 ? Lbot - 1 : 0, sets = [];
    for (let L = Lbot - nFine; L <= Ltop; L++) { const top = L < Lbot ? bands[0].top : [...bands].reverse().find(b => b.bot <= L && L <= b.top.L).top; sets.push({ L, top, n: 25 ** (top.L - L) }); }
    return { full, Lbot, Ltop, bands, sets, nFine, top: bands[0].top, main: Math.max(0, bands.findIndex(b => b.top.L >= sel.L)) }; }
  // unisce le fasce in una mappa sola: per ogni livello vale la fascia che copre piu' terreno. main = la fascia della zona (passi 1-7, riepilogo), fine = la piu' fine (dettaglio)
  function mergeBands(bands, info) { const by = [...bands].sort((a, b) => b.Lsel - a.Lsel), lv = {}; for (const b of by) for (let L = b.Lmin; L <= b.Lsel; L++) if (!lv[L]) { lv[L] = b.lv[L]; lv[L].band = b; }
    const top = by[0], fine = by[by.length - 1], main = bands[Math.min(info.mainAt, bands.length - 1)];
    return { ...info, bands: by, main, fine, lv, S: main.S, A: main.A, T: main.T, sel: top.sel, Lsel: top.Lsel, Lmin: fine.Lmin, eMin: Math.min(...by.map(b => b.eMin)), eMax: Math.max(...by.map(b => b.eMax)), rasters: {} }; }

  // ---------------------------------------------------------------- DA DOVE VENGONO I LIVELLI ALTI (prova A/B, pannello Debug)
  // A «rilievo»: ogni livello dal rilievo della sua fascia. B «figli»: dal basso verso l'alto, una casella con tutti e 25 i figli prende la loro media, e il rilievo resta
  // solo dove i figli non ci sono. Si media cio' che si puo' mediare (copertura, quota, pendenza, abitanti); fiumi, strade e verso dell'acqua sono una rete e restano
  // quelli del livello. I valori del rilievo si tengono da parte (h.rel): si passa da A a B e ritorno senza ricalcolare
  const KEEP = ["cnt", "elev", "slope", "pop", "town", "townPop", "name", "cov", "ter", "pace"], KEEP1 = ["cnt", "cov", "pace"]; // KEEP1: al livello piu' basso cambia solo la copertura
  // classe, terreno e marcia di una casella dai suoi dati
  function classify(h) { const t = h.n || 1; let best = 1, bv = -1; for (let k = 1; k < NC; k++) if (h.cnt[k] > bv) { bv = h.cnt[k]; best = k; } // la piu' presente; l'abitato e' un simbolo (settle)
    h.cov = best; h.ter = terOf(h.slope);
    // marcia (ipotesi): strada = Normale; acqua o roccia = Ostacolo; bosco, palude o pendenza oltre il 20% (Tobler: ~2,5 km/h in salita) = Lenta
    const f = k => h.cnt[k] / t, closed = f(5) + f(6);
    h.pace = f(7) + f(9) >= 0.5 || f(10) >= 0.5 ? "ostacolo" : h.road >= 2 ? "normale" : (h.slope >= 45 || f(8) >= 0.5) ? "ostacolo" : (h.slope >= 20 || closed >= 0.5) ? "lenta" : "normale"; }
  function applySource(R) { if (!R) return; R.cmp = [];
    for (let L = R.Lmin; L <= R.Lsel; L++) for (const h of R.lv[L].hexes) if (h.rel) { Object.assign(h, h.rel); h.rel = null; }
    if (st.src != "figli") return;
    for (let L = R.Lmin; L <= R.Lsel; L++) { const lvd = R.lv[L], low = R.lv[L - 1], buf = new Float32Array(lvd.hexes.length * NC), cmp = { L, n: 0, cov: 0, elev: 0, slope: 0, of: lvd.hexes.length };
      for (const h of lvd.hexes) { let cnt = null, o = {};
        if (L == R.Lmin) { cnt = fineCount(R, L, h.q, h.r); if (!cnt) continue; } // dalle caselle L1: solo la copertura
        else { const kids = H.children(h.q, h.r).map(([q, r]) => low.hexes[low.idx.get(H.key(q, r))]); if (kids.some(k => !k || !k.n)) continue; if (low.band === lvd.band && !kids.some(k => k.rel)) continue; // stessa fascia: la casella e' gia' la somma dei figli
          cnt = new Array(NC).fill(0); o = { elev: 0, slope: 0, pop: 0, town: undefined, townPop: undefined, name: undefined }; let np = -1;
          for (const k of kids) { for (let c = 0; c < NC; c++) cnt[c] += k.cnt[c] / k.n / 25; o.elev += k.elev / 25; o.slope += k.slope / 25; o.pop += k.pop || 0; if (k.town) { o.town = true; if (!(o.townPop >= k.townPop)) { o.townPop = k.townPop; o.name = k.name; np = 1e18; } } else if (k.name && (k.pop || 0) > np) { np = k.pop || 0; o.name = k.name; } } }
        h.rel = {}; for (const k of L == R.Lmin ? KEEP1 : KEEP) h.rel[k] = h[k]; const at = cmp.n * NC; for (let c = 0; c < NC; c++) buf[at + c] = cnt[c] * h.n; h.cnt = buf.subarray(at, at + NC); Object.assign(h, o); classify(h);
        cmp.n++; if (h.cov != h.rel.cov) cmp.cov++; if (L > R.Lmin) { cmp.elev += Math.abs(h.elev - h.rel.elev); cmp.slope += h.slope - h.rel.slope; } }
      if (cmp.n) { cmp.elev /= cmp.n; cmp.slope /= cmp.n; R.cmp.push(cmp); } } }
  // il contorno esatto di una casella (unione dei discendenti) sporge fino al 25% oltre l'esagono regolare
  const bboxOf = ({ L, q, r }) => { const lats = [], lngs = [], Ld = Math.max(1, L - 2); for (const [a, b] of H.descendants(L, q, r, Ld)) for (const [la, lo] of H.corners(Ld, a, b)) { lats.push(la); lngs.push(lo); } return { S: Math.min(...lats), N: Math.max(...lats), W: Math.min(...lngs), E: Math.max(...lngs) }; };
  const boundsOf = (g, W, Hh) => [[D.py2lat(g.py0 + Hh, g.z), D.px2lon(g.px0, g.z)], [D.py2lat(g.py0, g.z), D.px2lon(g.px0 + W, g.z)]];
  // sotto L6 le regole usano i dintorni: il rilievo e' quello della casella L6 che contiene la zona (una casella L4 sola sarebbe 15 pixel)
  const around = t => { if (t.L >= 6) return t; const [q, r] = H.ancestor(t.L, t.q, t.r, 6); return { L: 6, q, r }; };
  const dropLive = () => { if (st.live) { st.live.remove(); st.live = null; } };
  async function startGen() {
    if (!st.sel || st.gen) return; const tok = st.gen = { dead: false, t0: performance.now(), moved: false };
    const P = st.plan = planZone(st.sel), nb = P.bands.length; let bi = 0, autoV = st.L.view;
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
      // le forme di OpenStreetMap si chiedono subito e arrivano mentre il motore lavora. Fino a L6: una L7 sarebbero centinaia di MB, li' valgono solo le regole
      const forms = P.nFine && P.top.L <= 6 ? zoneForms(bboxOf(P.top)) : null;
      const fill = async (R, els) => { const t = performance.now(), f = await fillFine(R, els, k => { chk(); $("status") && ($("status").textContent = `Caselle L1: ${fmt(k * 100)}%`); }); lg(`L1: ${fmt(f.n)} caselle${els ? ` con ${fmt(els.length)} forme di OpenStreetMap` : " dalle sole regole"}, in ${((performance.now() - t) / 1000).toFixed(1)} s.`); return f; };
      for (const band of P.bands) {
        const { top, bot } = band; if (bi) { frameCell(top); lg(`Area L${top.L} (${H.lv(top.L).area})…`); }
        const cmWant = Math.sqrt(H.lv(bot).areaM2 / 6), need = Math.ceil(Math.sqrt(H.lv(top.L).areaM2 * 1.5) / cmWant), maxPx = P.full && top.L == FULL ? 3400 : Math.max(900, Math.min(2400, need));
        // il rilievo si disegna un pezzo per volta, mentre arriva
        let live = null; const onTile = (G, tx, ty) => { if (tok.dead) return; if (!live) { dropLive(); live = st.live = liveLayer(boundsOf(G, G.w, G.h), G.w, G.h, st.opacity); } live.push("tile", { img: reliefImg(G, tx, ty, 256), tx: Math.max(0, tx), ty: Math.max(0, ty) }); };
        // localita' OSM: servivano solo al genius loci (spento dalla v0.19). Non si chiedono in Base: era il passo che poteva durare un minuto
        const A = await D.loadArea(bboxOf(around(top)), { osm: st.inMode == "adv" && $("osm").checked, maxPx, cmWant, onWide: (g, a, b, f) => { if (!tok.dead && live) live.push("row", { f }); }, hydro: (d, w, h, low, ns) => hydroWorker(d, w, h, low, ns, tok), hydroWorld: (d, w, h, low) => hydroWorker(d, w, h, low, null, {}) }, lg, onTile); chk();
        if (!T) { // parametri secondo il livello di input, uguali per tutte le fasce
          if (st.inMode == "base") { arch = "generale"; T = { auto: true, d: 0, u: 0, r: "generale", f: "crescita", p: 0, k: Object.fromEntries(HM.KN.map(([k]) => [k, +$("k_" + k).value])) }; } else {
          let why = ""; arch = st.inMode == "base" ? "auto" : $("arch").value;
          if (arch == "auto") { [arch, why] = guessArch(A, c[0], c[1]); st.lastArch = arch; lg(`Archetipo dedotto: ${ARCH[arch].n} (${why}).`); }
          if (st.inMode == "adv") T = { d: +$("dens").value, u: +$("urb").value, r: $("regime").value, f: $("fase").value, p: +$("prima").value, k: Object.fromEntries(HM.KN.map(([k]) => [k, +$("k_" + k).value])) };
          else { const a = archRow(arch, year); T = { d: a.d, u: a.u, r: a.r, f: a.f, p: a.p, k: Object.fromEntries(HM.KN.map(([k]) => [k, +$("k_" + k).value])) }; lg(`Anno ${year}: densità ~${a.d} ab/km², ${a.u}% in città, regime ${a.r}, fase ${a.f}.`); } }
          T.lat = c[0]; T.y = year; }
        live.push("base", { img: reliefImg({ w: A.w, h: A.h, dem: A.dem, z: A.grid.z, py0: A.grid.py0 }, 0, 0, Math.max(A.w, A.h)) });
        lg("Applico le regole…"); const t0 = performance.now();
        const S = await runEngine(A, T, s => lg("  " + s), tok, (k, o) => snapStep(k, o, tok, live), (op, o) => { if (!tok.dead) live.push(op, o); }); chk();
        for (const k of ["dem", "low", "flow", "arid", "warm", "clim"]) delete A[k]; // il motore li ha gia' usati: qui basta la griglia
        lg(`Regole applicate in ${((performance.now() - t0) / 1000).toFixed(1)} s. Passo agli esagoni…`); stepUI(5);
        const t1 = performance.now(); live.now("base", { img: rasterOf(5, S, null) });
        const R = await hexify(S, A, top, S.T, bot, live, f => { chk(); prog(88 + 12 * f); }); chk();
        lg(`Esagoni L${R.Lmin}-L${top.L} in ${((performance.now() - t1) / 1000).toFixed(1)} s.`); if (R.Lmin > bot) lg(`Nota: il rilievo scaricato non basta per L${bot}; qui il livello più fine è L${R.Lmin}.`);
        const first = !bands.length; let fillF = first ? null : st.res.fill; bands.push(R);
        // L1-L2 su tutta la fascia. Se OpenStreetMap non ha ancora risposto si usano le regole, e le forme si aggiungono all'arrivo
        if (first && P.nFine) { const els = forms ? await Promise.race([forms, new Promise(r => setTimeout(r, 1500, undefined))]) : null; chk(); tok.late = els === undefined; if (forms && els === null) lg("OpenStreetMap non risponde: L1 e L2 vengono dalle sole regole."); fillF = await fill(R, els || null); chk(); }
        st.res = mergeBands(bands, { year, arch, fill: fillF, mainAt: P.main }); tok.res = st.res; applySource(st.res);
        dropLive(); $("result").hidden = $("resbar").hidden = $("diary").hidden = false; $("regen").classList.remove("dirty"); summary(); showLevel(); setStep(7); bi++; prog(0);
      }
      if (st.trip.pts.length > 1) trip();
      { const m = st.res.main, h = m.lv[m.Lsel].hexes[0], mx = Math.max(...h.cnt) / (h.n || 1); if (mx > 0.95) lg(`Attenzione: risultato quasi uniforme (${fmt(mx * 100)}% di una sola copertura). Controlla anno, densità e che il rilievo sia stato scaricato.`); }
      if (tok.late) { const R = st.res; forms.then(async els => { if (st.res !== R) return; if (!els) { log("OpenStreetMap non risponde: L1 e L2 restano dalle sole regole."); return; } const f = await fillFine(R.fine, els, () => { if (st.res !== R) throw new Error("annullato"); }); if (st.res !== R) return; R.fill = f; applySource(R); HM.debugInfo(); redraw(); log(`L1-L2: aggiunte ${fmt(els.length)} forme di OpenStreetMap.`); }).catch(e => { if (e.message != "annullato") console.error(e); }); }
      // fine: la camera torna sulla zona (se l'utente non l'ha mossa), il livello e' il piu' fine che li' si legge, e il cursore passa a Ispeziona se l'utente non ha scelto altro
      if (!tok.moved) fitCell(sel.L, c[0], c[1], false); showLevel(); if (!tok.modeSet) HM.setMode("inspect");
      levelChanged(); updTpl(); selInfo(); HM.debugInfo(); lg(`Fatto: da L${st.res.Lmin - (st.res.fill ? P.nFine : 0)} a L${st.res.Lsel}. Shift + rotella o la scala a destra cambiano il livello mostrato.`);
    } catch (e) { if (!tok.dead) dropLive(); if (tok.dead || e.message == "annullato") return; lg("Errore: " + e.message); console.error(e); }
    finally { if (st.gen === tok) { st.gen = null; endProg(); busy(false); } }
  }
  // l'utente che muove la mappa durante il calcolo tiene il comando della camera
  map.on("dragstart", () => { if (st.gen) st.gen.moved = true; }); map.getContainer().addEventListener("wheel", () => { if (st.gen) st.gen.moved = true; }, { passive: true, capture: true });

  // animazione d'attesa: le caselle dell'area calcolata si accendono a onde finche' non arriva il primo pezzo di rilievo
  function waitAnim() { const tick = () => { if (!st.gen || st.live || st.gen.res) return; redraw(); requestAnimationFrame(tick); }; requestAnimationFrame(tick); }
  const stepUI = k => [...$("steps").children].forEach((bt, i) => { bt.classList.toggle("on", i == k); bt.classList.toggle("done", i < k); });
  // un passo finito diventa il fondo su cui si disegnano i fotogrammi del passo dopo
  function snapStep(k, o, tok, live) { if (tok.dead) return; const S = tok.snap = tok.snap || {}; Object.assign(S, o); if (k == 1) S.A = { dem: o.dem, places: [] };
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
      const [q, rr] = H.fromLatLng(Lmin, lats[r], lngs[c]), i = idx0.get(H.key(q, rr)) ?? -1;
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
        const t = tot[j] || 1; h.n = tot[j]; h.cnt = cnt.subarray(j * NC, j * NC + NC); h.bridge = brg[j]; h.elev = el[j] / t; h.slope = sl[j] / t; h.road = road[j]; h.riv = riv[j]; h.nav = nav[j];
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
    for (let L = Lmin + 1; L <= sel.L; L++) lv[L].pix = null; S.slope = null; // servivano solo qui
    return { S, A, T, sel, Lmin, Lsel: sel.L, lv, eMin, eMax };
  }

  Object.assign(HM, { applySource, startGen, cancelGen });
})();
