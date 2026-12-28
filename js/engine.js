// Motore di HexMaps: dal rilievo e dal clima a fiumi, abitati, strade e coperture. Solo regole, nessuna IA, nessun caso; formule e soglie nel
// manuale della generazione (vault). I passi stanno in engine-land.js (terra e acqua) e engine-people.js (gente); qui l'ordine e la copertura.
// Tutto sta dentro funzioni: cosi' gira sia nella pagina sia in un Web Worker (calcolo in background, annullabile). Vedi engineSource in fondo.
// Il motore completo di prima (genius loci, epoche, crisi, sabbia, ghiaccio, palude) e' nel ramo motore-completo.
function HM_ENGINE() {
  const E = HM_ENGINE_BASE(), land = HM_ENGINE_LAND(E), people = HM_ENGINE_PEOPLE(E), { topK, ramp } = E;
  // Manopole (pannello Debug). Valori predefiniti = regole come scritte; tutte ipotesi da tarare
  const KNOBS = { town: 10, minTown: 2000, vil: 180, river: 8.6, hand: 3, roads: 1, open: 1, low: 0.4, sun: 0.6, home: 1.2, meadow: 0.18, rough: 0.5, clump: 0.3, pop: 1, urbc: 0.004, urbcap: 0.2, crisi: 1 };

  // COPERTURA: 1 campo, 2 frutteto, 3 prato, 4 landa, 5 bosco, 7 acqua, 8 roccia
  function cover(C) {
    const { K, W, N, dem, arid, warm, slope, asp, wet, land, op, score, rel, latOf, frame } = C;
    let nop = 0; for (let i = 0; i < N; i++) nop += op[i];
    // quote di frutteto, prato e landa: cella per cella dal clima. Il campo e' il resto. Frutteti dove e' caldo e non troppo umido; landa e pascolo dove
    // fa freddo o piove troppo poco (v0.35, misurato: con 7-9 °C di media e' pascolo meta' della terra aperta); quasi tutto campo nella piana irrigata
    const share = i => {
      const a = arid[i], t = warm[i]; if (wet[i] && a < 0.5) return [0.04, 0.16, 0];
      const rough = 0.05 + K.rough * Math.max(1 - ramp(t, 7, 11), 1 - ramp(a, 0.3, 0.5));
      return [0.18 * ramp(t, 8.5, 13) * (1 - ramp(a, 0.9, 1.3)), K.meadow, rough];
    };
    const part = [0, 0, 0]; for (let i = 0; i < N; i++) if (op[i]) share(i).forEach((s, k) => part[k] += s / nop);
    const cls = C.cls = new Uint8Array(N).fill(5), show = () => frame("cover", i => land[i] ? cls[i] : 7);
    // le celle aperte migliori per un uso, tra quelle ammesse, per la sua parte della terra aperta. Conta anche la quota che quell'uso ha in quel punto
    const assign = (cl, k, fit, allowed) => {
      const mask = new Uint8Array(N), v = new Float32Array(N);
      for (let i = 0; i < N; i++) if (op[i] && cls[i] == 1 && allowed(i)) { mask[i] = 1; v[i] = share(i)[k] * fit(i); }
      for (const i of topK(v, mask, Math.floor(part[k] * nop))) cls[i] = cl;
    };
    // versante al sole: entro 70° dal sud (dal nord nell'emisfero sud)
    const sunny = i => (latOf((i / W) | 0) < 0 ? Math.min(asp[i], 360 - asp[i]) : Math.abs(asp[i] - 180)) < 70;
    // prati nei punti piu' bassi, lande e pascoli in quelli piu' alti, campi in mezzo
    for (let i = 0; i < N; i++) if (op[i]) cls[i] = 1;
    show(); assign(2, 0, i => score[i], i => slope[i] > 2 && slope[i] < 15 && sunny(i) && !wet[i] && share(i)[0] > 0);
    show(); assign(3, 1, i => 1.01 - rel[i], () => true);
    show(); assign(4, 2, i => 1.01 + rel[i], i => share(i)[2] > 0);
    // LIMITE DEL BOSCO (v0.19, approssimazione di un fatto misurato: Koerner e Paulsen 2004, isoterma ~6,4 °C della stagione vegetativa):
    // ~2.100 m nelle Alpi a 46°N, ~90 m in meno per grado di latitudine. Sopra, il bosco lascia il posto al prato alpino.
    // SECCO (v0.28): sotto 0,4 il bosco non sta in piedi e diventa Landa (macchia, steppa); sotto 0,15 il suolo e' nudo (Roccia: deserto).
    // Lungo i fiumi resta bosco.
    // ROCCIA (v0.35): oltre 40° la pendenza non trattiene il suolo
    const treeAt = r => Math.max(0, Math.min(4000, 2100 - 90 * (Math.abs(latOf(r)) - 46)));
    for (let i = 0, tree = 0; i < N; i++) {
      if (i % W == 0) tree = treeAt(i / W);
      if (cls[i] == 5 && dem[i] > tree) cls[i] = 3;
      if (cls[i] == 5 && !wet[i] && arid[i] < 0.4) cls[i] = arid[i] < 0.15 ? 8 : 4;
      if (land[i] && !op[i] && slope[i] > 40) cls[i] = 8;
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
    const GROUND = ["slope", "asp", "arid", "warm", "wet", "good", "rel", "nland"]; // con LAND, tutto cio' che la gente legge della terra
    const LAND = ["W", "H", "cm", "ckm", "wet", "core", "rivers", "openW", "nav", "acc", "recv", "stream", "land", "sea"];
    // TERRA GIA' FATTA (v0.42): rilievo, pendenze e acque dipendono solo da zona, clima e LAND_KNOBS. Se la zona e' la stessa e cambia solo la gente
    // arrivano pronte in A.ready e si riparte da qui
    if (A.ready) Object.assign(C, A.ready);
    else { land.cleanRelief(C); land.slopes(C); log("Acque"); land.waters(C); }
    if (A.keep) S.ready = pick("dem", ...LAND, ...GROUND);
    people.population(C); snap(1, pick("dem", ...LAND));
    log("Insediamenti"); people.settlements(C); snap(2, pick("site", "land", "nodes"));
    people.openAndRoads(C); snap(3, pick("rank", "nland", "qa", "land"));
    log("Copertura"); cover(C); builtUp(C);
    Object.assign(S, pick(...LAND, "slope", "nodes", "built", "rank", "nland", "qa", "cls", "road", "bridge", "site", "roadStats", "paths"));
    if (A.parent) S.low = A.low; // quest'area sara' divisa in pezzi: servira' a loro
    S.A = { dem: A.dem }; // il resto dell'area non serve piu': non si rimanda indietro
    return S;
  }
  return { Heap: E.Heap, KNOBS, LAND_KNOBS: ["river", "hand", "low", "sun"], generate, hydroCore: E.hydroCore };
}
// il motore come testo, per il Web Worker
const engineSource = () => [HM_ENGINE_BASE, HM_ENGINE_LAND, HM_ENGINE_PEOPLE, HM_ENGINE].join("\n");
Object.assign(window, HM_ENGINE());
