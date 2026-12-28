// HexMaps: I PEZZI DI UNA ZONA GRANDE (v0.34). Da L8 in su la zona scelta si divide in caselle L8 e ogni L8 in 625 caselle L6: ognuna si calcola da sola,
// fino a L1, e insieme coprono tutta la zona a ogni livello. Prima i pezzi che si stanno guardando, poi gli altri dal centro verso fuori. Ogni pezzo
// finito corregge le medie dei livelli sopra. In memoria restano le medie di tutti e le caselle piccole solo dei pezzi visti da poco: lo stesso pezzo
// ricalcolato viene uguale.
(function () {
  "use strict";
  const HM = window.HM, { H, D, $, fmt, st, log, redraw, visible, makePiece, replaceCell, raiseFrom, levelFromKids, fillFine, zoneForms, bboxOf } = HM;
  const touch = matchMedia("(hover: none)").matches, CPU = navigator.hardwareConcurrency || 4, TEAM = touch ? 2 : Math.max(1, Math.min(6, CPU >> 1));
  const HEAVY = touch ? 4 : 12, LIGHT = 150, WIDE = touch ? 3 : 12; // pezzi tenuti in memoria: con le caselle piccole, solo medie, aree L8
  const AUTO = 700; // fino a tanti pezzi piccoli si parte da soli; di piu' (L9, L10) si chiede: sono ore di calcolo e GB di rilievo

  // ---------------------------------------------------------------- la squadra: un Web Worker per pezzo in corso
  let team = [];
  function hire() {
    const me = document.querySelector('script[src*="js/piece.js"]').src, d3 = (document.querySelector('script[src*="d3"]') || {}).src || "", world = HexWorld.world;
    const ask = `d3=${encodeURIComponent(d3)}${world ? "&mappa=" + world.id : ""}`;
    try { return new Worker(`${me}${me.includes("?") ? "&" : "?"}${ask}`); } catch (e) { return null; } // da file: niente worker
  }
  function dismiss() { for (const w of team) if (w.k) w.k.terminate(); team = []; }
  function run(job) {
    let w = team.find(o => !o.busy); if (!w) team.push(w = { k: hire() });
    w.busy = true; if (!w.k) return makePiece(job).finally(() => { w.busy = false; });
    return new Promise((res, rej) => {
      w.k.onmessage = ({ data }) => { w.busy = false; if (data.err) rej(new Error(data.err)); else res(data.R); };
      w.k.onerror = e => { e.preventDefault(); w.busy = false; w.k.terminate(); w.k = null; rej(new Error(e.message || "worker")); };
      w.k.postMessage({ id: 0, origin: H.origin(), job });
    });
  }

  // ---------------------------------------------------------------- cio' che un pezzo riceve: il ritaglio di chi lo contiene (P), con un po' di bordo
  function crop(P, cell) {
    const { S, A: { grid: { z, px0, py0 } } } = P, b = bboxOf(cell), m = 0.09, dx = (b.E - b.W) * m, dy = (b.N - b.S) * m;
    const lim = (v, hi) => Math.max(0, Math.min(hi, v));
    const c0 = lim(Math.floor(D.lon2px(b.W - dx, z)) - px0 - 4, S.W - 2), c1 = lim(Math.ceil(D.lon2px(b.E + dx, z)) - px0 + 4, S.W);
    const r0 = lim(Math.floor(D.lat2py(b.N + dy, z)) - py0 - 4, S.H - 2), r1 = lim(Math.ceil(D.lat2py(b.S - dy, z)) - py0 + 4, S.H);
    const w = Math.max(2, c1 - c0), h = Math.max(2, r1 - r0), n = w * h, sea = new Uint8Array(n), acc = new Float32Array(n), recv = new Int32Array(n).fill(-1);
    const low = S.low && new Uint8Array(n); let dry = 0;
    for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) {
      const i = (r + r0) * S.W + c + c0, j = r * w + c, to = S.recv[i]; sea[j] = S.sea[i]; acc[j] = S.acc[i] * S.ckm; if (!sea[j]) dry++;
      if (low) low[j] = S.low[i];
      if (to >= 0) { const a = ((to / S.W) | 0) - r0, d = to % S.W - c0; if (a >= 0 && d >= 0 && a < h && d < w) recv[j] = a * w + d; }
    }
    const inside = (r, c) => r >= r0 && c >= c0 && r < r0 + h && c < c0 + w;
    const nodes = S.nodes.filter(v => inside(v.r, v.c)).map(v => ({ r: v.r - r0, c: v.c - c0, cls: v.cls, pop: v.pop }));
    const paths = [];
    if (cell.L == 6) for (const { p, cl } of S.paths) {
      let hit = false; for (let k = 0; k < p.length && !hit; k += 2) hit = inside(p[k], p[k + 1]);
      if (hit) paths.push({ cl, p: p.map((v, k) => k % 2 ? v - c0 : v - r0) });
    }
    return { z, px0: px0 + c0, py0: py0 + r0, w, h, sea, acc, recv, low, nodes, paths, dry, villages: cell.L == 6 };
  }

  // ---------------------------------------------------------------- la mappa a pezzi
  const idOf = c => c.L * 8796093022208 + H.key(c.q, c.r);
  function startTiles(R, plan, T) {
    dismiss();
    const small = plan.tiers.at(-1), wide = plan.tiers.length > 1 ? plan.tiers[0] : null, total = 25 ** (R.Lsel - 6), nWide = wide ? 25 ** (R.Lsel - 8) : 0;
    const parts = new Map(), sums = new Map(), done = new Set(), failed = new Map(), working = new Map(), asked = new Set();
    const pace = { 6: { n: 0, ms: 0 }, 8: { n: 0, ms: 0 } }; // quanto dura un pezzo, per stimare quanto manca
    let want = [], look = null, version = 0, all = total <= AUTO, paused = false, made = 0, skipped = 0, seen = 0;
    const alive = () => st.res === R, center = H.center(st.sel.L, st.sel.q, st.sel.r);
    const mine = c => { const [q, r] = H.ancestor(c.L, c.q, c.r, R.Lsel); return q == R.sel.q && r == R.sel.r; };
    const up = (c, L) => { const [q, r] = H.ancestor(c.L, c.q, c.r, L); return { L, q, r }; }, tierOf = L => wide && L >= wide.bot ? wide : small;
    const holder = c => c.L == 6 && wide ? parts.get(idOf(up(c, 8))) : R; // chi contiene il pezzo
    const get = c => { const p = parts.get(idOf(c)); if (p) { parts.delete(idOf(c)); parts.set(idOf(c), p); } return p; };
    // ordine dal centro della zona verso fuori
    const [cx, cy] = H.fwd(center[0], center[1]), far = c => { const [x, y] = H.toXY(c.L, c.q, c.r); return Math.hypot(x - cx, y - cy); };
    const cellsOf = (c, L) => H.descendants(c.L, c.q, c.r, L).map(([q, r]) => ({ L, q, r })).map(v => [far(v), v]).sort((a, b) => a[0] - b[0]).map(v => v[1]);
    const wides = wide ? cellsOf(R.sel, 8) : [], groups = wide ? wides.slice() : [R.sel]; let line = [];

    // ------------------------------------------------ medie: dal pezzo ai livelli sopra
    // sums: per ogni pezzo piccolo finito resta la sua casella L6, cosi' un'area L8 riaperta ritrova le medie giuste
    const cellIn = (X, L, q, r) => { const l = X.lv[L], i = l && l.idx.get(H.key(q, r)); return i === undefined ? null : l.hexes[i]; };
    function copyUp(X, part, Ls) {
      for (const L of Ls) if (X.lv[L] && part.lv[L]) for (const k of part.lv[L].hexes) { const h = cellIn(X, L, k.q, k.r); if (h) replaceCell(h, k); }
    }
    function raise(part) {
      const c = part.sel;
      if (c.L == 8) {
        for (const [q, r] of H.descendants(8, c.q, c.r, 6)) {
          const s = sums.get(H.key(q, r)), h = s && cellIn(part, 6, q, r); if (h) { replaceCell(h, s); part.touched = true; }
        }
        if (part.touched) for (const [q, r] of H.children(c.q, c.r)) { const k = H.children(q, r)[0]; raiseFrom(part, 6, k[0], k[1]); }
        copyUp(R, part, [7, 8]); raiseFrom(R, 8, c.q, c.r); return;
      }
      const top = part.lv[6].hexes[0]; sums.set(H.key(c.q, c.r), top); const X = holder(c); if (!X) return;
      copyUp(X, part, [5, 6]); raiseFrom(X, 6, c.q, c.r); if (X === R) return;
      const c7 = up(c, 7), c8 = up(c, 8);
      for (const v of [c7, c8]) { const h = cellIn(R, v.L, v.q, v.r); if (h) replaceCell(h, cellIn(X, v.L, v.q, v.r)); }
      raiseFrom(R, 8, c8.q, c8.r);
    }

    // ------------------------------------------------ quali pezzi adesso
    // un pezzo piccolo ha bisogno dell'area che lo contiene: se non e' in memoria si rifa' prima quella
    const ready = (c, full) => { const p = parts.get(idOf(c)); return p && (!full || c.L == 8 || p.fill); };
    const resting = c => (failed.get(idOf(c)) || 0) >= 2;
    function nextJob() {
      const pick = (c, full) => {
        if (working.has(idOf(c)) || resting(c) || ready(c, full)) return null;
        if (holder(c)) return { c, full };
        const p = up(c, 8); return working.has(idOf(p)) || resting(p) ? null : { c: p, full: true };
      };
      for (const { c, full } of want) { const j = pick(c, full); if (j) return j; }
      // finche' manca qualcosa di cio' che si guarda, il resto aspetta: chi guarda ha tutta la squadra
      if (paused || want.some(({ c, full }) => !ready(c, full) && !resting(c))) return null;
      while (wides.length) { const c = wides[0]; if (done.has(idOf(c))) { wides.shift(); continue; } break; }
      for (const c of wides) { if (!done.has(idOf(c)) && !working.has(idOf(c)) && !resting(c)) return { c, full: false }; }
      if (!all) return null;
      for (;;) {
        while (line.length && done.has(idOf(line[0]))) line.shift();
        for (const c of line) { if (done.has(idOf(c))) continue; const j = pick(c, false); if (j) return j; if (!holder(c)) return null; }
        if (line.length > working.size || !groups.length) return null;
        line = line.concat(cellsOf(groups.shift(), 6)); // i pezzi della prossima area L8
      }
    }
    function pump() {
      while (alive() && working.size < TEAM) {
        const j = nextJob(); if (!j) break;
        const P = holder(j.c), within = crop(P, j.c), id = idOf(j.c);
        // tutto mare: la media e' gia' quella giusta. Si calcola solo se lo si guarda
        if (!within.dry && !want.some(v => idOf(v.c) == id)) { done.add(id); skipped++; if (j.c.L == 6) seen++; continue; }
        working.set(id, j.c); const tier = j.c.L == 8 ? wide : small, t0 = performance.now();
        run({ cell: j.c, bot: tier.bot, within, T, all: j.full }).then(p => {
          const s = pace[j.c.L]; s.n++; s.ms += performance.now() - t0; finish(id, p);
        }, e => fail(id, j.c, e));
      }
      status();
    }
    function finish(id, p) {
      working.delete(id); if (!alive()) { dismiss(); return; }
      const c = p.sel; for (const L in p.lv) p.lv[L].idx = p.lv[L].idx || new Map();
      if (!done.has(id) && c.L == 6) { made++; seen++; } else if (!done.has(id)) made++;
      done.add(id); parts.set(id, p); raise(p); evict(); version++; paintSoon(); pump();
    }
    function fail(id, c, e) {
      working.delete(id); if (!alive()) { dismiss(); return; }
      failed.set(id, (failed.get(id) || 0) + 1); if (resting(c)) {
        log(`Pezzo ${H.id(c.L, c.q, c.r)} non riuscito, riprovo tra un minuto: ${e.message}`);
        setTimeout(() => { failed.delete(id); if (alive()) pump(); }, 60000);
      }
      setTimeout(pump, 500);
    }
    // i pezzi piu' vecchi escono; quelli in vista restano sempre
    function evict() {
      const show = new Set(want.map(v => idOf(v.c))), over = (test, max, drop) => {
        const l = [...parts].filter(([, p]) => test(p)); let n = l.length - max;
        for (const [id, p] of l) { if (n <= 0) break; if (!show.has(id)) { drop(id, p); n--; } }
      };
      over(p => p.sel.L == 8, WIDE, id => parts.delete(id)); over(p => p.sel.L == 6, LIGHT, id => parts.delete(id));
      over(p => p.fill, HEAVY, (id, p) => { p.fill = p.S = null; for (let L = p.Lmin; L < 4; L++) delete p.lv[L]; });
    }
    let soon = 0; const paintSoon = () => { if (!soon) soon = setTimeout(() => { soon = 0; if (alive() && st.step == 7) redraw(); }, 250); };

    // ------------------------------------------------ per chi disegna: le caselle in vista di un livello, prese dai pezzi e messe in fila
    function show(L) {
      const t = tierOf(L), full = t.top == 6 && L < 4, seen = visible(t.top, 3000);
      const cells = (seen || []).map(([q, r]) => ({ L: t.top, q, r })).filter(mine);
      const mid = seen && HM.map.getCenter(), [mx, my] = mid ? H.fwd(mid.lat, mid.lng) : [0, 0];
      const dist = c => { const [x, y] = H.toXY(c.L, c.q, c.r); return Math.hypot(x - mx, y - my); };
      want = cells.map(c => ({ c, full, d: dist(c) })).sort((a, b) => a.d - b.d);
      const on = cells.filter(c => ready(c, full)), missing = cells.filter(c => !ready(c, full)); on.forEach(get);
      const name = [L, version, ...on.map(idOf)].join();
      if (!look || look.name != name) look = { name, lvd: L >= t.bot ? join(L, on.map(c => parts.get(idOf(c)))) : null };
      if (missing.length) setTimeout(pump); else if (L <= 2) askForms(on);
      R.waiting = missing.length; return { lvd: look.lvd, parts: on.map(c => parts.get(idOf(c))), missing };
    }
    function join(L, list) {
      const hexes = [], idx = new Map(), roads = [];
      for (const p of list) {
        const l = p.lv[L], o = hexes.length; if (!l) continue;
        for (const h of l.hexes) { idx.set(H.key(h.q, h.r), hexes.length); hexes.push(h); }
        for (const [a, b, c] of l.roads) roads.push([a + o, b + o, c]);
      }
      return { hexes, idx, roads };
    }
    // L1 e L2 con le forme di OpenStreetMap: solo per i pezzi che si guardano da vicino, uno per volta
    let asking = false;
    async function askForms(list) {
      const p = list.map(c => parts.get(idOf(c))).find(v => v && v.fill && !asked.has(idOf(v.sel))); if (!p || asking) return;
      asking = true; asked.add(idOf(p.sel));
      try {
        const els = await zoneForms(bboxOf(p.sel)); if (!els || !alive() || !p.fill) return;
        p.fill = await fillFine(p, els, () => { if (!alive() || !p.S) throw new Error("annullato"); });
        for (let L = p.Lmin; L <= p.Lsel; L++) levelFromKids(p, L);
        raise(p); version++; paintSoon();
      } catch (e) { if (e.message != "annullato") console.error(e); } finally { asking = false; }
    }

    // ------------------------------------------------ avanzamento
    function status() {
      HM.levelWork();
      const el = $("filltext"), nw = wide ? wides.filter(c => !done.has(idOf(c))).length : 0, left = total - seen;
      const time = (n, { n: k, ms }) => { const s = n * ms / (k || 1) / TEAM / 1000;
        return k < 3 ? "" : s < 90 ? ", meno di due minuti" : s < 5400 ? `, circa ${fmt(s / 60)} minuti` : `, circa ${fmt(s / 3600)} ore`;
      };
      $("fill").hidden = false; const b = $("fillgo"); b.hidden = !left; b.textContent = !all ? "Calcola tutto fino a L1" : paused ? "Continua" : "Pausa";
      el.textContent = !left ? `Zona completa: ogni livello, da L1 a L${R.Lsel}, viene da quello sotto.` :
        nw ? `Livelli L5-L8: ${fmt(nWide - nw)} aree su ${fmt(nWide)}${paused ? "" : time(nw, pace[8])}.` :
          `Fino a L1: ${fmt(seen)} pezzi su ${fmt(total)}${all && !paused ? time(left, pace[6]) : ""}.` +
          (all ? "" : " Il resto si calcola dove guardi." +
            ` Tutto insieme: circa ${fmt(left * 2.5 * 0.08 / 1000, 1)} GB di rilievo da scaricare${time(left, pace[6])}.`);
    }
    $("fillgo").onclick = () => { if (all) paused = !paused; else all = true; pump(); };

    R.tiles = {
      show, partAt: (L, q, r) => parts.get(idOf(up({ L, q, r }, tierOf(L).top))) || null,
      raiseAll: () => { for (const p of parts.values()) raise(p); },
      // quanto manca a un livello che la zona intera non aveva: [parte fatta, 0-1; si sta lavorando?]
      progress: L => {
        const nw = wide && L >= wide.bot ? wides.filter(c => !done.has(idOf(c))).length : -1, f = nw < 0 ? seen / total : 1 - nw / nWide;
        return [f, working.size > 0];
      },
      stats: () => ({ total, seen, skipped, made, working: working.size, parts: parts.size, wides: wide ? nWide - wides.filter(c => !done.has(idOf(c))).length : 0 })
    };
    setTimeout(pump, 500); // prima si vede cosa si guarda
  }

  Object.assign(HM, { startTiles, stopTiles: dismiss });
})();
