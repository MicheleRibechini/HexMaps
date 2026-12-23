// Motore di HexMaps: dal rilievo e dal clima a fiumi, abitati, strade e coperture. Solo regole, nessuna IA, nessun caso; formule e soglie nel
// manuale della generazione (vault). I passi stanno in engine-land.js (terra e acqua) e engine-people.js (gente); qui l'ordine e la copertura.
// Tutto sta dentro funzioni: cosi' gira sia nella pagina sia in un Web Worker (calcolo in background, annullabile). Vedi engineSource in fondo.
// Il motore completo di prima (genius loci, epoche, crisi, sabbia, ghiaccio, palude) e' nel ramo motore-completo.
function HM_ENGINE() {
  const E = HM_ENGINE_BASE(), land = HM_ENGINE_LAND(E), people = HM_ENGINE_PEOPLE(E), { topK, ramp } = E;
  // Manopole (pannello Debug). Valori predefiniti = regole come scritte; tutte ipotesi da tarare
  const KNOBS = { town: 10, minTown: 2000, vil: 180, river: 4.3, hand: 3, fatica: 2, roads: 1 };

  // COPERTURA: 1 campo, 2 frutteto, 3 prato, 4 landa, 5 bosco, 7 acqua, 8 roccia
  function cover(C) {
    const { W, N, dem, arid, warm, slope, asp, wet, hum, land, op, score, latOf, frame } = C;
    let nop = 0; for (let i = 0; i < N; i++) nop += op[i];
    // quote di campo, frutteto e landa: cella per cella dal clima (v0.30). Il prato e' il resto. Frutteti dove e' caldo e non troppo umido;
    // landa dove piove troppo (suoli lavati) o troppo poco; quasi tutto campo nella piana irrigata; prato dove fa freddo
    const share = i => {
      const a = arid[i], t = warm[i]; if (wet[i] && a < 0.5) return [0.8, 0.04, 0];
      const orchard = 0.18 * ramp(t, 8.5, 13) * (1 - ramp(a, 0.9, 1.3)), heath = 0.04 + 0.16 * Math.max(ramp(a, 1, 1.5), 1 - ramp(a, 0.3, 0.5));
      const meadow = 0.25 + 0.38 * (1 - ramp(t, 4, 9)); return [Math.max(0, 1 - orchard - heath - meadow), orchard, heath];
    };
    let field = 0, orchard = 0, heath = 0;
    for (let i = 0; i < N; i++) if (op[i]) { const s = share(i); field += s[0] / nop; orchard += s[1] / nop; heath += s[2] / nop; }
    const cls = C.cls = new Uint8Array(N).fill(5), show = () => frame("cover", i => land[i] ? cls[i] : 7);
    const by = k => score.map((v, i) => op[i] ? v * share(i)[k] : 0); // punteggio per un uso: conta anche la quota locale
    // le celle aperte migliori (o peggiori) tra quelle ammesse, per una parte della terra aperta
    const assign = (k, scores, part, allowed, worst) => {
      const mask = new Uint8Array(N); for (let i = 0; i < N; i++) mask[i] = op[i] && allowed(i) ? 1 : 0;
      for (const i of topK(scores, mask, Math.floor(part * nop), worst)) cls[i] = k;
    };
    // versante al sole: entro 70° dal sud (dal nord nell'emisfero sud)
    const sunny = i => (latOf((i / W) | 0) < 0 ? Math.min(asp[i], 360 - asp[i]) : Math.abs(asp[i] - 180)) < 70;
    for (let i = 0; i < N; i++) if (op[i]) cls[i] = 3;
    show(); assign(2, by(1), orchard, i => slope[i] > 2 && slope[i] < 15 && sunny(i) && !wet[i] && share(i)[1] > 0);
    show(); assign(1, by(0), field, i => (!wet[i] || arid[i] < 0.4) && cls[i] != 2);
    show(); if (heath > 0) assign(4, score, heath, i => cls[i] == 3 && !wet[i], true);
    // LIMITE DEL BOSCO (v0.19, approssimazione di un fatto misurato: Koerner e Paulsen 2004, isoterma ~6,4 °C della stagione vegetativa):
    // ~2.100 m nelle Alpi a 46°N, ~90 m in meno per grado di latitudine. Sopra, il bosco lascia il posto al prato alpino.
    // SECCO (v0.28): sotto 0,4 il bosco non sta in piedi e diventa Landa (macchia, steppa); sotto 0,15 il suolo e' nudo (Roccia: deserto).
    // Lungo i fiumi resta bosco.
    // ROCCIA (v0.19, ipotesi da studi di versante): dove la pendenza non trattiene il suolo. Oltre 40° ovunque; oltre 30° se il suolo e' arido
    // (la soglia di copertura vegetale scende nei versanti piu' secchi). L'umido non aperto resta bosco
    const treeAt = r => Math.max(0, Math.min(4000, 2100 - 90 * (Math.abs(latOf(r)) - 46)));
    for (let i = 0, tree = 0; i < N; i++) {
      if (i % W == 0) tree = treeAt(i / W);
      if (cls[i] == 5 && dem[i] > tree) cls[i] = 3;
      if (cls[i] == 5 && !wet[i] && arid[i] < 0.4) cls[i] = arid[i] < 0.15 ? 8 : 4;
      if (land[i] && !op[i] && (slope[i] > 40 || (hum[i] == 0 && slope[i] > 30))) cls[i] = 8;
      if (!land[i]) cls[i] = 7;
    }
    show();
  }

  // superficie costruita dei centri (v0.20): non e' una copertura (resta quella sotto), serve al dettaglio fine e alle statistiche
  function builtUp(C) {
    const { W, H, N, cm, nodes } = C, built = C.built = new Uint8Array(N);
    for (const n of nodes) {
      const r = Math.round(Math.sqrt(n.pop / 600) * 104 / cm);
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
        if (dx * dx + dy * dy > r * r + 0.5) continue;
        const y = n.r + dy, x = n.c + dx; if (y >= 0 && x >= 0 && y < H && x < W) built[y * W + x] = 1;
      }
    }
  }

  // IL GENERATORE. A: {w, h, cm, dem, grid, inflow: [[cella, km²]], low, flow, arid, warm}. T: {k: manopole}.
  // log: testo; snap: fotografia di un passo finito, per il disegno progressivo; live(tipo, dati): stato PARZIALE, mentre il ciclo gira
  function generate(A, T, log = () => { }, snap = () => { }, live = () => { }) {
    const W = A.w, H = A.h, N = W * H, cm = A.cm, S = { A, T };
    // fotogrammi del calcolo: maschera ridotta (lato <= 420), al massimo una ogni 110 ms; ogni blocco prende il valore piu' alto (i fiumi
    // sottili restano)
    let last = 0; const due = () => { const t = Date.now(); if (t - last < 110) return false; last = t; return true; };
    const q = Math.max(1, Math.ceil(Math.max(W, H) / 420)), w = Math.ceil(W / q), h = Math.ceil(H / q);
    const frame = (kind, val) => {
      const m = new Uint8Array(w * h);
      for (let r = 0; r < H; r++) {
        const o = ((r / q) | 0) * w;
        for (let c = 0; c < W; c++) { const v = val(r * W + c), j = o + ((c / q) | 0); if (v > m[j]) m[j] = v; }
      }
      live("mask", { kind, m, w, h });
    };
    const C = {
      A, T, S, W, H, N, cm, from: A.from, // from: cio' che un pezzo riceve dall'area che lo contiene (area.js)
      ckm: cm * cm / 1e6, dem: A.dem, low: A.low, K: { ...KNOBS, ...T.k }, log, live, due, frame,
      // CLIMA (v0.28): flow = acqua che scorre dalla cella (1 = Siena), arid = pioggia / acqua che l'aria puo' togliere. Da qui in poi i km² di
      // bacino sono «equivalenti»: km² con l'acqua di Siena. Senza clima valgono i numeri della Toscana
      flow: A.flow || new Float32Array(N).fill(1), arid: A.arid || new Float32Array(N).fill(0.9), warm: A.warm || new Float32Array(N).fill(13),
      // latitudine di una riga: il sole sta a sud o a nord, il limite del bosco cambia
      latOf: r => Math.atan(Math.sinh(Math.PI * (1 - 2 * (A.grid.py0 + r + 0.5) / (256 * 2 ** A.grid.z)))) * 180 / Math.PI
    };
    const pick = (...names) => Object.fromEntries(names.map(n => [n, C[n]]));
    const LAND = ["W", "H", "cm", "ckm", "wet", "core", "rivers", "openW", "nav", "acc", "recv", "stream", "land", "sea"];
    land.cleanRelief(C); land.slopes(C);
    log("Acque"); land.waters(C); people.population(C); snap(1, pick("dem", ...LAND));
    log("Insediamenti"); people.settlements(C); snap(2, pick("site", "land", "nodes"));
    people.openAndRoads(C); snap(3, pick("rank", "nland", "qa", "land"));
    log("Copertura"); cover(C); builtUp(C);
    Object.assign(S, pick(...LAND, "slope", "nodes", "built", "rank", "nland", "qa", "cls", "road", "bridge", "site", "roadStats", "paths"));
    if (A.parent) Object.assign(S, pick("pot"), { low: A.low }); // quest'area sara' divisa in pezzi: servira' a loro
    S.A = { dem: A.dem }; // il resto dell'area non serve piu': non si rimanda indietro
    return S;
  }
  return { Heap: E.Heap, KNOBS, generate, hydroCore: E.hydroCore };
}
// il motore come testo, per il Web Worker
const engineSource = () => [HM_ENGINE_BASE, HM_ENGINE_LAND, HM_ENGINE_PEOPLE, HM_ENGINE].join("\n");
Object.assign(window, HM_ENGINE());
