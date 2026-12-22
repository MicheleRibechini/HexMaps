// HexMaps: dettaglio fine L1-L2. Sotto il rilievo (celle da 10-15 m) le caselle vengono dalle forme di OpenStreetMap, filtrate dal motore: una casella L4 per volta.
(function () {
  "use strict";
  const HM = window.HM, { H, D, $, fmt, st, log, busy, map, redraw, curLevel, visible, viewPad, NC, covOf } = HM;
  // ---------------------------------------------------------------- forme di OpenStreetMap, filtrate
  // codici: 0-11 le classi di COV; 30 abitato solo vicino al nucleo storico del motore; 31 casa rurale (solo su terra aperta); 20+k aperto, solo se il motore non dice bosco o palude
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
  Object.assign(HM, { computeDetail, inCell, centreForms, autoDetail, scheduleDetail });
})();
