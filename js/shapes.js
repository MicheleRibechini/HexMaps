// HexMaps: le FORME della mappa a esagoni (caselle, simboli, acqua, campi, fiumi, strade, pendenze, corrente, abitati), descritte una volta sola.
// Due «pennelli» le dipingono (brushes.js): canvasMedium per lo schermo e svgMedium per l'export. Un'icona nuova o cambiata appare in tutti e due.
// Il pennello (M) porta con se' solo lo spazio: pixel dello schermo oppure metri della griglia. Misure e colori stanno qui, in frazioni della casella.
(function () {
  "use strict";
  const HM = window.HM, { H, st, COV, isWater, settle, mono, ink, hexColor, paintWays } = HM;

  const byElev = () => st.color == "elev"; // colore = quota: sopra vanno i simboli delle coperture e l'acqua
  // Un percorso e' una lista di comandi: ["M",x,y] ["L",x,y] ["Q",cx,cy,x,y] ["O",x,y,r] (cerchio) ["R",x,y,larg,alt] ["Z"];
  // lo stile e' {fill, stroke, w, dash, cap, join}.
  // UN SOLO METRO: LA CASELLA (v0.23). Ogni misura e' una frazione della distanza tra due centri (M.cell): simboli, righe dell'acqua e dei campi,
  // fiumi, strade, pendenze. Lo zoom ingrandisce tutto insieme e il rapporto con la casella non cambia mai.
  // SIMBOLI (v0.24): stesso INGOMBRO per tutti, cioe' stessa area (circa 1,3 r²) dentro lo stesso cerchio di raggio r = st.fit della casella. Il
  // cerchio e' piccolo apposta: attorno al simbolo restano liberi il corridoio delle linee e il bordo con pendenze e Corrente
  const ICON_MIN = 12; // sotto i 12 px per casella il simbolo diventa un pallino
  const O = (x, y, r) => ["O", x, y, r];
  const poly = (c, y, s, pts) => pts.map(([a, b], i) => [i ? "L" : "M", c + a * s, y + b * s]).concat([["Z"]]);

  // ---------------------------------------------------------------- trame (acqua e campi)
  // Un disegno solo, in frazioni di casella, ripetuto in ogni casella e gia' tagliato sull'esagono. I passi dividono il reticolo delle caselle
  // (colonne a 1, file a 0,866 sfalsate di mezza), quindi il disegno passa da una casella all'altra senza salti. Segmenti [x1, y1, x2, y2], y verso nord
  const ROW = Math.sqrt(3) / 2;
  const HX = [0, 1, 2, 3, 4, 5].map(i => [Math.cos(Math.PI / 6 + i * Math.PI / 3) / Math.sqrt(3), Math.sin(Math.PI / 6 + i * Math.PI / 3) / Math.sqrt(3)]);
  // taglio di un segmento sull'esagono (sei semipiani a distanza 0,5 dal centro)
  function clip(x1, y1, x2, y2, out) {
    let a = 0, b = 1;
    for (let k = 0; k < 6; k++) {
      const nx = Math.cos(k * Math.PI / 3), ny = Math.sin(k * Math.PI / 3), d0 = x1 * nx + y1 * ny - .5, d1 = x2 * nx + y2 * ny - .5;
      if (d0 > 0 && d1 > 0) return;
      if (d0 > 0) a = Math.max(a, d0 / (d0 - d1)); else if (d1 > 0) b = Math.min(b, d0 / (d0 - d1));
    }
    if (b - a > 1e-6) out.push([x1 + (x2 - x1) * a, y1 + (y2 - y1) * a, x1 + (x2 - x1) * b, y1 + (y2 - y1) * b]);
  }
  // acqua: due righe a zigzag per fila
  function waterLines() {
    const o = [], q = .125, am = .045;
    for (let r = -2; r <= 2; r++) for (let j = -5; j < 5; j++) {
      const y = r * ROW / 2, z = i => y + (i % 2 ? am : -am); clip(j * q, z(j), (j + 1) * q, z(j + 1), o);
    }
    return o;
  }
  // campi: strisce di solchi obliqui con una capezzagna vuota tra l'una e l'altra. Tutto ruotato di 30° (v0.25; dritto sembrava artificiale): a 30°
  // il reticolo delle caselle si ripete ogni ROW di traverso e ogni mezza casella di lungo, quindi strisce larghe ROW/2 e passo 1/6 continuano
  // senza salti da una casella all'altra
  function furrows() {
    const o = [], C = ROW, S = .5, cw = ROW / 2, g = .09, sp = 1 / 6, rise = .22, p = (u, v) => [u * C - v * S, u * S + v * C];
    for (let c = -2; c < 2; c++) for (let k = -6; k <= 6; k++)
      clip(...p(c * cw + g / 2, k * sp - rise / 2), ...p((c + 1) * cw - g / 2, k * sp + rise / 2), o);
    return o;
  }
  const TEX = { water: { w: .042, segs: waterLines() }, solchi: { w: .034, segs: furrows() } };

  // ---------------------------------------------------------------- simboli
  // abitati: stesso ingombro, forme diverse. Citta' = torre tra due case; Villaggio = una casa
  const TOWN = [[-.9, .76], [-.9, .16], [-.62, -.13], [-.34, .16], [-.34, -.29], [0, -.77], [.34, -.29], [.34, .16], [.62, -.13], [.9, .16], [.9, .76]];
  const HOUSE = [[-.6, .75], [-.6, -.05], [0, -.75], [.6, -.05], [.6, .75]];
  const house = (M, c, y, s, town) => M.path(poly(c, y, s, town ? TOWN : HOUSE), { fill: town ? ink().city : ink().vil });
  // una funzione per classe di copertura. Firma: (pennello, x, y, raggio). Mai un bordo attorno. Ogni forma e' centrata sul suo ingombro
  const GLYPH = {
    0: (M, c, y, s) => house(M, c, y, s, false),
    // frutteto: chioma tonda con i frutti
    2(M, c, y, s) {
      M.path([["R", c - s * .11, y + s * .2, s * .22, s * .74]], { fill: ink().trunk }); M.path([O(c, y - s * .3, s * .62)], { fill: ink().crown });
      M.path([[-.28, -.42], [.28, -.3], [-.02, -.02], [.06, -.66]].map(([a, b]) => O(c + a * s, y + b * s, s * .12)), { fill: ink().fruit });
    },
    // prato: tre ciuffi, fili staccati alla base (uniti sembravano frecce in giu')
    3(M, c, y, s) {
      const tuft = ([a, b]) => [[-.13, -.35, .5], [0, 0, .68], [.13, .35, .5]].flatMap(([p, q, t]) =>
        [["M", c + (a + p) * s, y + b * s], ["L", c + (a + q) * s, y + (b - t) * s]]);
      M.path([[-.44, .68], [.44, .68], [0, 0]].flatMap(tuft), { stroke: ink().grass, w: s * .13, cap: "round", join: "round" });
    },
    // landa: cespugli sparsi
    4(M, c, y, s) {
      const at = [[0, 0], [0, -.76], [.66, -.38], [.66, .38], [0, .76], [-.66, .38], [-.66, -.38]];
      M.path(at.map(([a, b], i) => O(c + a * s, y + b * s, s * (i % 2 ? .24 : .17))), { fill: ink().heath });
    },
    // bosco: triangolo stretto e alto, come un abete (v0.25: equilatero sembrava una montagna)
    5: (M, c, y, s) => M.path(poly(c, y, s, [[0, -1], [.55, 1], [-.55, 1]]), { fill: ink().wood }),
    // roccia: semicerchio, come una collinetta
    8(M, c, y, s) {
      const q = .91, b = .46, n = 24, arc = Array.from({ length: n + 1 }, (_, i) => [-q * Math.cos(Math.PI * i / n), b - q * Math.sin(Math.PI * i / n)]);
      M.path(poly(c, y, s, arc), { fill: ink().rock });
    }
  };
  // SIMBOLO AL CENTRO, SEMPRE (v0.25): sono le linee a girargli attorno. hasSym: la casella ha un simbolo al centro?
  const wet = h => h.cnt ? isWater(h) : h.cov == 7 || h.cov == 9;
  const hasSym = (h, L) => !wet(h) && (st.show.towns && (h.cov == 0 || !!settle(h, L)) || h.cov > 1 && !!GLYPH[h.cov]);

  // ---------------------------------------------------------------- caselle, acqua, simboli
  const groupBy = (list, key) => { const m = new Map(); for (const v of list) { const k = key(v); (m.get(k) || m.set(k, []).get(k)).push(v); } return m; };
  // un riempimento per colore, invece di uno per casella
  function paintFills(M, L, hs) { for (const [c, list] of groupBy(hs, h => hexColor(h, L))) M.fill(L, list, c); }
  // acqua: righe a zigzag sopra il colore della quota (solo nello stile Quota); da lontano, dove le righe non si leggono, una velatura
  function waterFill(M, L, hs) {
    if (!hs.length) return;
    if (M.px(L) < ICON_MIN) M.fill(L, hs, mono() ? "#5e5e5e" : "rgba(31,90,158,.24)"); else M.tex(L, hs, TEX.water, ink().water);
  }
  // icone: una per casella, quella della classe prevalente; dove c'e' un abitato resta solo l'abitato (paintTowns)
  function paintIcons(M, lvd, L, riv = []) {
    if (M.px(L) < ICON_MIN) return;
    const seen = lvd.hexes.filter(h => M.on(L, h)), rest = seen.filter(h => hasSym(h, L)), fields = seen.filter(h => h.cov == 1 && !wet(h) && !hasSym(h, L));
    if (fields.length) M.tex(L, fields, TEX.solchi, ink().field);
    if (mono()) // i solchi si aprono dove passa un fiume
      for (const [c, list] of groupBy(riv.filter(s => s.h.cov == 1 && !hasSym(s.h, L)), s => hexColor(s.h, L))) {
        const cmds = []; for (const s of list) line(s.pts, cmds);
        M.path(cmds, { stroke: c, w: .2 * M.cell(L), join: "round" });
      }
    for (const h of rest) {
      if (st.show.towns && settle(h, L)) continue;
      const b = M.basis(L, h.q, h.r); if (b) GLYPH[h.cov](M, b[0], b[1], st.fit * Math.hypot(b[2], b[3]));
    }
  }
  // abitati: solo dove l'abitato e' la classe della casella (regola di densita', settle)
  function paintTowns(M, L, lvd) {
    if (M.px(L) <= 6) return;
    for (const h of lvd.hexes) {
      if (!settle(h, L) || !M.on(L, h)) continue;
      const c = M.basis(L, h.q, h.r); if (c) house(M, c[0], c[1], st.fit * Math.hypot(c[2], c[3]), !!h.town);
    }
  }

  // ---------------------------------------------------------------- linee
  const ekey = (a, b) => a < b ? a + "," + b : b + "," + a; // nome di un lato tra due caselle
  const line = (pts, out) => pts.forEach((p, i) => out.push([i ? "L" : "M", p[0], p[1]])), flipOf = h => ((h.q * 7 + h.r * 13) & 1) == 1;
  const ringR = () => Math.max(.31, st.fit + .09); // raggio del giro attorno al simbolo, in frazioni di casella
  // tratto di linea dentro una casella, da un lato (p) a un altro (q), punti gia' in pixel. rho = 0: dritto per il centro; altrimenti gira attorno al
  // centro a distanza rho dalla parte piu' corta (se i due lati sono opposti la parte dipende dalla casella, sempre uguale) ed esce perpendicolare
  // al lato, cosi' continua liscio nella casella accanto. p o q nullo: comincia o finisce li'
  function bend(c, p, q, rho, flip) {
    if (!rho) return [p, c, q].filter(Boolean);
    const pol = v => [Math.atan2(v[1] - c[1], v[0] - c[0]), Math.hypot(v[0] - c[0], v[1] - c[1])];
    if (!p || !q) { const a = pol(p || q)[0], e = [c[0] + rho * Math.cos(a), c[1] + rho * Math.sin(a)]; return p ? [p, e] : [e, q]; }
    const [a, ra] = pol(p), [b, rb] = pol(q); let d = b - a;
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d <= -Math.PI) d += 2 * Math.PI;
    if (Math.abs(d) > Math.PI - .2) { d = Math.abs(d); if (flip) d -= 2 * Math.PI; }
    return Array.from({ length: 17 }, (_, i) => {
      const t = i / 16, th = a + d * t * t * (3 - 2 * t), r = rho + ((t < .5 ? ra : rb) - rho) * Math.abs(2 * t - 1) ** 3;
      return [c[0] + r * Math.cos(th), c[1] + r * Math.sin(th)];
    });
  }
  // linea ondulata lungo una spezzata (acqua in bianco e nero): onde intere, ampiezza zero ai capi, cosi' i tratti si saldano
  function wave(pts, d, out) {
    const cum = [0]; for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const l = cum[cum.length - 1]; if (!l) return;
    const n = Math.max(1, Math.round(l / (.33 * d))), N = n * 12; let k = 1;
    for (let i = 0; i <= N; i++) {
      const s = l * i / N; while (k < pts.length - 1 && cum[k] < s) k++;
      const a = pts[k - 1], b = pts[k], g = cum[k] - cum[k - 1] || 1, t = (s - cum[k - 1]) / g, o = .036 * d * Math.sin(2 * Math.PI * n * (i / N - 1));
      out.push([i ? "L" : "M", a[0] + (b[0] - a[0]) * t - (b[1] - a[1]) / g * o, a[1] + (b[1] - a[1]) * t + (b[0] - a[0]) / g * o]);
    }
  }

  // ---------------------------------------------------------------- fiumi
  // da centro a centro casella lungo la discesa; niente fiumi nell'acqua (v0.21) e verso il mare il fiume si ferma alla costa (meta' tratto)
  function riverSegs(M, L, lvd, thr) {
    const segs = [], all = lvd.all || lvd.hexes;
    for (const h of lvd.hexes) {
      if (h.riv < thr || !h.down || h.cov == 9 || isWater(h)) continue;
      // dove scende: il numero della casella, il suo indirizzo (pezzi di una zona grande) o un punto fuori dalla zona
      const to = h.down, j = to.ll ? undefined : to.q === undefined ? to.i : lvd.idx.get(H.key(to.q, to.r)), dn = j === undefined ? null : all[j];
      const a = M.center(L, h.q, h.r); let b = dn ? M.center(L, dn.q, dn.r) : to.ll ? M.ll(to.ll) : M.center(L, to.q, to.r);
      if (dn && isWater(dn)) b = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      segs.push({ a, b, nav: !!h.nav, h, dn, ek: dn ? ekey(lvd.idx.get(H.key(h.q, h.r)), j) : null });
    }
    return segs;
  }
  // casella per casella: ogni affluente entra dal suo lato ed esce da quello della discesa. Il ramo piu' grosso prende lo spessore del tratto a valle
  function riverPieces(M, L, segs) {
    const d = M.cell(L), out = [], own = new Map(segs.map(s => [s.h, s])), into = groupBy(segs.filter(s => s.dn && !isWater(s.dn)), s => s.dn);
    const mid = s => { const x = s.b[0] - s.a[0], y = s.b[1] - s.a[1], l = Math.hypot(x, y) || 1; return [s.a[0] + x / l * d / 2, s.a[1] + y / l * d / 2]; };
    for (const h of new Set([...own.keys(), ...into.keys()])) {
      if (!M.on(L, h)) continue;
      const o = own.get(h), ins = (into.get(h) || []).sort((a, b) => b.h.riv - a.h.riv), c = M.center(L, h.q, h.r);
      const rho = hasSym(h, L) ? ringR() * d : 0, q = o && mid(o);
      if (!ins.length) out.push({ h, nav: o.nav, pts: bend(c, null, q, rho) });
      ins.forEach((s, i) => out.push({ h, nav: i || !o ? s.nav : o.nav, pts: bend(c, mid(s), q, rho, flipOf(h)) }));
    }
    return out;
  }
  // a colori: stesso azzurro e spessore, i non navigabili tratteggiati. In bianco e nero la forma dice «acqua» (linea ondulata) e lo spessore dice
  // se si naviga
  function paintRivers(M, L, segs, riv) {
    const d = M.cell(L), w = M.line(.065 * d, L), bw = mono(), wavy = bw && M.px(L) >= ICON_MIN;
    for (const nav of [false, true]) {
      const c = [];
      if (riv) for (const s of riv) { if (s.nav === nav) wavy ? wave(s.pts, d, c) : line(s.pts, c); }
      else for (const s of segs) if (s.nav === nav) c.push(["M", ...s.a], ["L", ...s.b]);
      const width = bw ? M.line((nav ? .08 : .035) * d, L) : w, dash = nav || bw ? null : [w * 2.4, w * 1.9];
      const style = { stroke: ink().river, w: width, cap: "round", join: "round", dash };
      if (c.length) M.path(c, style);
    }
  }

  // ---------------------------------------------------------------- strade
  // due sole classi: strada (c 2-3) continua e sentiero (c 1, solo se acceso e ai livelli piccoli) tratteggiato. Alle scale grandi restano solo le
  // strade piu' importanti
  function roadList(M, L, lvd) {
    if (!st.show.roads) return [];
    const all = lvd.all || lvd.hexes, on = lvd.all ? h => lvd.seen.has(h) : h => M.on(L, h);
    return lvd.roads.filter(([a, b, c]) => !(c == 1 && (!st.show.paths || L >= 6)) && !(c == 2 && L >= 7) && (on(all[a]) || on(all[b])));
  }
  // dentro una casella: al centro se e' libera; attorno al simbolo, collegando ogni braccio al successivo; fino alle case se c'e' un abitato. Dove
  // passa anche un fiume il giro e' piu' largo. arms: bracci {p: punto sul lato, c: classe}; out: comandi per classe
  function roadCell(M, L, h, arms, river, out) {
    const d = M.cell(L), c = M.center(L, h.q, h.r), sym = hasSym(h, L), town = sym && st.show.towns && (h.cov == 0 || settle(h, L));
    const rho = (sym ? ringR() + (river && !town ? .1 : 0) : river ? .17 : 0) * d;
    if (!rho || town || arms.length == 1) {
      for (const a of arms) line(bend(c, a.p, null, town ? (st.fit + .02) * d : sym ? rho : 0), out[a.c]);
      return;
    }
    const ang = a => Math.atan2(a.p[1] - c[1], a.p[0] - c[0]), link = (a, b, k) => line(bend(c, a.p, b.p, rho, flipOf(h)), out[k]);
    // in giro, dal braccio dopo il vuoto piu' largo
    const chain = (l, k) => {
      l.sort((a, b) => ang(a) - ang(b)); let g = -1, at = 0;
      l.forEach((a, i) => { const e = (ang(l[(i + 1) % l.length]) - ang(a) + 2 * Math.PI) % (2 * Math.PI); if (e > g) { g = e; at = i; } });
      for (let i = 1; i < l.length; i++) link(l[(at + i) % l.length], l[(at + i + 1) % l.length], k);
    };
    const main = arms.filter(a => a.c == 2), small = arms.filter(a => a.c == 1);
    if (main.length > 1) chain(main, 2); else if (main.length) line(bend(c, main[0].p, null, rho), out[2]);
    if (!main.length) { chain(small, 1); return; }
    for (const a of small) { // un sentiero si attacca alla strada piu' vicina
      let b = main[0], bd = 9;
      for (const m of main) { const e = Math.abs(((ang(m) - ang(a) + 3 * Math.PI) % (2 * Math.PI)) - Math.PI); if (e < bd) { bd = e; b = m; } }
      link(a, b, 1);
    }
  }
  // in bianco e nero la strada e' la doppia linea delle carte topografiche: corpo bianco tra due righe nere, sempre diritta; agli incroci il corpo
  // resta aperto. Sullo stesso tratto di un fiume la strada si sposta di lato
  function paintRoads(M, L, lvd, roads, rivE, riv) {
    const d = M.cell(L), w = M.line(.06 * d, L), cm = { 1: [], 2: [] }, twin = mono() && M.px(L) >= ICON_MIN, all = lvd.all || lvd.hexes, arms = new Map();
    const arm = (h, p, c) => { if (M.on(L, h)) (arms.get(h) || arms.set(h, []).get(h)).push({ p, c }); };
    for (const [a, b, c] of roads) {
      const p = M.center(L, all[a].q, all[a].r), q = M.center(L, all[b].q, all[b].r), dx = q[0] - p[0], dy = q[1] - p[1], l = Math.hypot(dx, dy) || 1;
      const o = rivE.has(ekey(a, b)) ? w * (twin ? 2.3 : 1.9) : 0, nx = -dy / l * o, ny = dx / l * o, k = c == 1 ? 1 : 2;
      if (!riv) { cm[k].push(["M", p[0] + nx, p[1] + ny], ["L", q[0] + nx, q[1] + ny]); continue; }
      const m = [(p[0] + q[0]) / 2 + nx, (p[1] + q[1]) / 2 + ny]; arm(all[a], m, k); arm(all[b], m, k);
    }
    const rivers = new Set((riv || []).map(s => s.h)); for (const [h, as] of arms) roadCell(M, L, h, as, rivers.has(h), cm);
    if (cm[1].length) M.path(cm[1], { stroke: ink().road, w: twin ? w * .45 : w * .75, dash: twin ? [w * 1.3, w] : [w * 2, w * 2] });
    if (cm[2].length) M.path(cm[2], { stroke: ink().road, w: twin ? .1 * d : w, cap: "round" });
    if (cm[2].length && twin) M.path(cm[2], { stroke: "#fff", w: .06 * d, cap: "round" });
  }

  // ---------------------------------------------------------------- lati tra due caselle
  // PENDENZA = una linea sul lato; CORRENTE = un triangolino pieno che dice da che parte si scende (v0.23).
  // Pendenza (ipotesi): salto di quota media / distanza tra i centri. Intralcio dal 20% (Tobler: a piedi gia' ~2,5 km/h) = linea tratteggiata,
  // Ostacolo dal 40% (servono mani o un sentiero) = linea piena. A livelli grandi la media appiattisce: e' coerente con la scala
  const SLOPE = [0.40, 0.20];
  const edgeOf = (h, o) => H.EDGE_NB.findIndex(([a, b]) => h.q + a == o.q && h.r + b == o.r); // lato di h condiviso con la vicina o (-1 = non vicine)
  function slopeEdges(M, L, lvd) {
    const d = H.lv(L).dist, out = [], all = lvd.all || lvd.hexes;
    // niente pendenze con l'acqua (mare e laghi non hanno una quota di terra) ne' con caselle parziali al bordo della zona (media falsata)
    const ns = lvd.hexes.map(h => h.n || 0).sort((a, b) => a - b), full = 0.6 * (ns[Math.floor(ns.length * 0.75)] || 0);
    const skip = h => (h.cnt[7] + h.cnt[9]) / (h.n || 1) >= 0.3 || h.n < full;
    for (const h of lvd.hexes) {
      if (!M.on(L, h) || skip(h)) continue;
      H.EDGE_NB.forEach(([dq, dr], k) => {
        const j = lvd.idx.get(H.key(h.q + dq, h.r + dr)), o = all[j]; if (!o || o.elev >= h.elev || skip(o)) return; // un lato una volta: dalla casella alta
        const c = SLOPE.findIndex(v => (h.elev - o.elev) / d >= v); if (c >= 0) out.push({ h, o, k, c, ek: ekey(lvd.idx.get(H.key(h.q, h.r)), j) });
      });
    }
    return out;
  }
  function paintSlopes(M, L, edges) {
    // tratteggio: 7 parti uguali per lato (4 piene, 3 vuote): comincia e finisce sempre pieno, sui vertici
    const d = M.cell(L), cm = [[], []], t = d / Math.sqrt(3) / 7;
    for (const { h, k, c } of edges) { const p = M.corners(L, h.q, h.r); cm[c].push(["M", ...p[k]], ["L", ...p[(k + 1) % 6]]); }
    if (cm[1].length) M.path(cm[1], { stroke: ink().slope, w: M.line(.05 * d, L), dash: [t, t] });
    if (cm[0].length) M.path(cm[0], { stroke: ink().slope, w: M.line(.075 * d, L), cap: "round" });
  }
  // il triangolo sta nella casella che riceve la discesa: base al centro del lato, punta verso il suo centro. Uno per lato; prende il colore di cio'
  // che accompagna (fiume o pendenza). Se sul lato ci sono tutti e due vale il verso del fiume, che e' quello vero dell'acqua
  function paintFlow(M, L, segs, edges) {
    const d = M.cell(L), done = new Set(), cm = { flow: [], slope: [] };
    // big: sui navigabili piu' grande, o in bianco e nero sparisce nella linea
    const tri = (h, o, k, col, big) => {
      if (k < 0) return;
      const p = M.corners(L, h.q, h.r), a = p[k], b = p[(k + 1) % 6], c = M.center(L, o.q, o.r), mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
      const l = Math.hypot(c[0] - mx, c[1] - my) || 1, ux = (c[0] - mx) / l, uy = (c[1] - my) / l, w = (big ? .13 : .1) * d, t = (big ? .19 : .14) * d;
      cm[col].push(["M", mx - uy * w, my + ux * w], ["L", mx + uy * w, my - ux * w], ["L", mx + ux * t, my + uy * t], ["Z"]);
    };
    for (const s of segs) if (s.dn && !isWater(s.dn) && M.on(L, s.h)) { done.add(s.ek); tri(s.h, s.dn, edgeOf(s.h, s.dn), "flow", s.nav && mono()); }
    for (const e of edges) if (!done.has(e.ek)) tri(e.h, e.o, e.k, "slope");
    for (const col in cm) if (cm[col].length) M.path(cm[col], { fill: ink()[col] });
  }

  // ---------------------------------------------------------------- LA SCENA DI UN LIVELLO, uguale per schermo ed export
  // Ordine: acqua, campi e simboli, pendenze, fiumi, strade, verso della discesa, abitati. vis = caselle in vista;
  // riv = fiumi casella per casella, solo dove si vedono i simboli (altrimenti linee da centro a centro)
  function paintScene(M, L, lvd, vis) {
    const px = M.px(L), plain = byElev(), icons = px >= ICON_MIN, segs = st.show.rivers ? riverSegs(M, L, lvd, M.thr(L)) : [];
    const ways = st.show.ways && px >= ICON_MIN; // le Vie contano gia' i pendii e stanno sugli stessi lati: al posto delle pendenze
    const edges = st.show.slope && !ways && (plain || st.color == "cov") && px >= 10 ? slopeEdges(M, L, lvd) : [], riv = plain && icons ? riverPieces(M, L, segs) : null;
    if (plain) { waterFill(M, L, vis.filter(isWater)); if (icons) paintIcons(M, lvd, L, riv); else M.dots(L, vis); }
    if (px < 1.5) return; // da cosi' lontano le linee coprirebbero tutto
    paintSlopes(M, L, edges); paintRivers(M, L, segs, riv);
    paintRoads(M, L, lvd, roadList(M, L, lvd), new Set(segs.map(s => s.ek).filter(Boolean)), riv);
    if (icons) paintFlow(M, L, segs, edges);
    if (ways) paintWays(M, L, lvd);
    if (st.show.towns) paintTowns(M, L, lvd);
  }

  // campione per la legenda: il simbolo (o la trama, in un esagono) come sulla mappa. M: pennello su un quadrato di 48 px
  function paintSample(M, k) {
    const paper = mono() ? "#fff" : "#f2efe6", d = 41, T = k == 7 ? TEX.water : TEX.solchi;
    if (k != 1 && k != 7) { M.path([O(24, 24, 24)], { fill: paper }); GLYPH[k](M, 24, 24, 17); return; }
    M.path(HX.map(([a, b], i) => [i ? "L" : "M", 24 + a * d, 24 - b * d]).concat([["Z"]]), { fill: paper });
    const segs = T.segs.flatMap(s => [["M", 24 + s[0] * d, 24 - s[1] * d], ["L", 24 + s[2] * d, 24 - s[3] * d]]);
    M.path(segs, { stroke: k == 7 ? ink().water : ink().field, w: T.w * d * 1.3 });
  }

  // caselle troppo piccole per un simbolo: un pallino del colore della copertura (coi grigi, da lontano, resta solo la quota)
  const dotGroups = hs => mono() ? new Map() : groupBy(hs.filter(h => h.cov != 7 && h.cov != 9 && !(h.cnt && isWater(h))), h => COV[h.cov][1]);

  Object.assign(HM, { ICON_MIN, byElev, paintFills, waterFill, paintIcons, paintTowns, paintScene, paintSample, dotGroups });
})();
