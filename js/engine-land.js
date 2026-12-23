// Motore di HexMaps, terra e acqua: pulizia del rilievo, pendenza, fiumi, mare, laghi, umidita' del suolo.
// Ogni passo riceve lo stato comune C (preparato da generate in engine.js), lo legge e ci aggiunge cio' che ha calcolato.
function HM_ENGINE_LAND({ DR, DC, DD, sortIdx, boxBlur, gauss, slide, distT, hydroCore }) {
  // PULIZIA DEL RILIEVO (v0.20): il rilievo Terrarium ha macchie di pochi pixel (errori dei dati, anche in mare) che diventano «monti».
  // Una cella che si stacca dalla mediana della finestra 5×5 piu' di quanto permette una pendenza di 45° (≥ 40 m), o una cella sopra 0 m
  // in una finestra quasi tutta mare, prende il valore della mediana. Due passate, per le macchie di 2-3 pixel. Le cime vere sono larghe: restano
  function cleanRelief({ W, H, N, cm, dem, low, due, live, log }) {
    const tol = Math.max(40, 2 * cm), win = new Float32Array(25); let fixed = 0;
    for (let pass = 0; pass < 2; pass++) {
      const src = dem.slice();
      for (let r = 0; r < H; r++) {
        if (due()) live("row", { f: (pass * H + r) / (2 * H) });
        for (let c = 0; c < W; c++) {
          let n = 0, sea = 0, lo = Infinity, hi = -Infinity;
          for (let dy = -2; dy <= 2; dy++) {
            const rr = Math.min(H - 1, Math.max(0, r + dy));
            for (let dx = -2; dx <= 2; dx++) {
              const j = rr * W + Math.min(W - 1, Math.max(0, c + dx)), v = src[j];
              win[n++] = v; if (v <= 0 && !(low && low[j] && low[j] < 3)) sea++;
              if (v < lo) lo = v;
              if (v > hi) hi = v;
            }
          }
          const i = r * W + c, z = src[i];
          if (z - lo <= tol && hi - z <= tol && !(z > 0 && sea >= 18)) continue; // la mediana sta tra minimo e massimo: qui non puo' staccarsi
          const med = win.subarray(0, n).sort()[n >> 1];
          if (Math.abs(z - med) > tol || (z > 0 && sea >= 18 && z - med > 5)) { dem[i] = med; fixed++; }
        }
      }
    }
    // macchie piu' larghe: ad alto zoom il rilievo e' ricampionato da dati a 30-90 m, e una macchia di un pixel d'origine diventa un blocco di
    // 3-8 celle. Apertura morfologica (minimo poi massimo su un quadrato di lato ~240 m): toglie tutto cio' che e' piu' stretto. Si corregge solo
    // dove la differenza supera quella di un pendio di 56° (1,5 × raggio): le cime vere sono piu' larghe e meno ripide. Lo stesso per i buchi
    const rad = Math.max(2, Math.min(10, Math.round(120 / cm))), tol2 = Math.max(60, 1.5 * rad * cm);
    const filt = (src, mx) => {
      const o = new Float32Array(N), col = new Float32Array(H);
      for (let r = 0; r < H; r++) { const row = src.slice(r * W, (r + 1) * W); slide(row, W, rad, mx); o.set(row, r * W); }
      for (let c = 0; c < W; c++) {
        for (let r = 0; r < H; r++) col[r] = o[r * W + c];
        slide(col, H, rad, mx);
        for (let r = 0; r < H; r++) o[r * W + c] = col[r];
      }
      return o;
    };
    const op = filt(filt(dem, 0), 1), cl = filt(filt(dem, 1), 0);
    for (let i = 0; i < N; i++) {
      if (dem[i] - op[i] > tol2) { dem[i] = op[i]; fixed++; }
      else if (cl[i] - dem[i] > tol2) { dem[i] = cl[i]; fixed++; }
    }
    if (fixed) log(`Rilievo: corrette ${fixed} celle (macchie dei dati)`);
  }

  // pendenza in gradi e verso del versante (0 = nord)
  function slopes(C) {
    const { W, H, N, cm, dem } = C, slope = new Float32Array(N), asp = new Float32Array(N);
    for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) {
      const i = r * W + c, c1 = Math.min(W - 1, c + 1), c0 = Math.max(0, c - 1), r1 = Math.min(H - 1, r + 1), r0 = Math.max(0, r - 1);
      const gx = (dem[r * W + c1] - dem[r * W + c0]) / ((c1 - c0) * cm), gy = (dem[r1 * W + c] - dem[r0 * W + c]) / ((r1 - r0) * cm);
      slope[i] = Math.atan(Math.hypot(gx, gy)) * 180 / Math.PI; asp[i] = ((Math.atan2(-gx, gy) * 180 / Math.PI) + 360) % 360;
    }
    Object.assign(C, { slope, asp });
  }

  // acqua che si raccoglie scendendo. f = rilievo con le conche riempite, recv = dove scola ogni cella, acc = acqua raccolta (in celle
  // equivalenti), hand = altezza sul corso d'acqua dove la cella scola, rq = acqua di quel corso (km² equivalenti)
  function drainage(C) {
    const { A, K, W, H, N, cm, ckm, dem, low, flow, due, frame } = C, noSeed = new Uint8Array(N), R0 = Math.round((A.shut || 4000) / cm);
    for (const [i0] of A.inflow || []) {
      const r0 = (i0 / W) | 0, c0 = i0 % W, z0 = dem[i0];
      for (let r = Math.max(0, r0 - R0); r <= Math.min(H - 1, r0 + R0); r++)
        for (let c = Math.max(0, c0 - R0); c <= Math.min(W - 1, c0 + R0); c++) {
          const i = r * W + c; if ((r == 0 || c == 0 || r == H - 1 || c == W - 1) && dem[i] < z0 + 5) noSeed[i] = 1;
        }
    }
    const { f, recv, order } = hydroCore(dem, W, H, low, noSeed, done => { if (due()) frame("flood", i => done[i]); });
    const acc = Float32Array.from(flow), thr = K.river / ckm; for (const [i, k] of A.inflow || []) acc[i] += k / ckm;
    // l'acqua scende dalle quote alte alle basse: i fiumi crescono da monte a valle, 14 fotogrammi lungo il ciclo
    const cut = Math.ceil(N / 14);
    for (let k = 0; k < N; k++) {
      const i = order[k]; if (recv[i] >= 0) acc[recv[i]] += acc[i];
      if (k % cut == cut - 1) frame("rivers", j => acc[j] >= thr ? 1 : 0);
    }
    const stream = new Uint8Array(N), hand = new Float32Array(N), ref = new Float32Array(N), rq = new Float32Array(N);
    for (let i = 0; i < N; i++) stream[i] = acc[i] >= thr;
    for (let k = N - 1; k >= 0; k--) {
      const i = order[k], own = stream[i] || recv[i] < 0;
      ref[i] = own ? dem[i] : ref[recv[i]]; rq[i] = own ? acc[i] * ckm : rq[recv[i]]; hand[i] = dem[i] - ref[i];
    }
    Object.assign(C, { f, recv, acc, stream, hand, rq });
  }

  // mare: le celle sotto 0,3 m collegate al bordo (o al mare certo del rilievo largo)
  function seas(C) {
    const { W, H, N, cm, dem, low, log } = C, sea = new Uint8Array(N), q = [];
    for (let i = 0; i < N; i++) {
      const r = (i / W) | 0, c = i % W;
      if (dem[i] <= 0.3 && (low && low[i] ? low[i] == 3 : r == 0 || c == 0 || r == H - 1 || c == W - 1)) { sea[i] = 1; q.push(i); }
    }
    while (q.length) {
      const i = q.pop(), r = (i / W) | 0, c = i % W;
      for (let k = 0; k < 8; k++) {
        const rr = r + DR[k], cc = c + DC[k]; if (rr < 0 || cc < 0 || rr >= H || cc >= W) continue;
        const j = rr * W + cc; if (!sea[j] && dem[j] <= 0.3 && !(low && low[j] && low[j] < 3)) { sea[j] = 1; q.push(j); }
      }
    }
    // isolotti di pochi pixel in mare (v0.20): sotto 2 ha e circondati solo dal mare sono errori del rilievo o scogli: diventano mare
    const seen = new Uint8Array(N), maxC = Math.max(4, 20000 / (cm * cm)); let gone = 0;
    for (let s0 = 0; s0 < N; s0++) {
      if (sea[s0] || seen[s0]) continue;
      const comp = [s0]; seen[s0] = 1; let edge = false, big = false;
      for (let k0 = 0; k0 < comp.length; k0++) {
        const i = comp[k0], r = (i / W) | 0, c = i % W; if (r == 0 || c == 0 || r == H - 1 || c == W - 1) edge = true;
        for (let k = 0; k < 8; k++) {
          const rr = r + DR[k], cc = c + DC[k]; if (rr < 0 || cc < 0 || rr >= H || cc >= W) continue;
          const j = rr * W + cc; if (!sea[j] && !seen[j]) { seen[j] = 1; comp.push(j); if (comp.length > maxC) big = true; }
        }
      }
      if (!big && !edge) for (const i of comp) { sea[i] = 1; gone++; }
    }
    if (gone) log(`Rilievo: ${gone} celle di isolotti minuscoli tolte dal mare`);
    C.sea = sea;
  }

  // apertura morfologica 3×3: via le macchie isolate
  function open3(a, W, H) {
    const pass = (a, er) => {
      const o = new Uint8Array(W * H);
      for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) {
        let v = er ? 1 : 0;
        for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
          const x = a[Math.min(H - 1, Math.max(0, r + dr)) * W + Math.min(W - 1, Math.max(0, c + dc))];
          if (er && !x) v = 0;
          if (!er && x) v = 1;
        }
        o[r * W + c] = v;
      }
      return o;
    };
    return pass(pass(a, 1), 0);
  }

  // terra umida (wet) e, dentro, il nucleo allagato (core): conche chiuse e fondovalle quasi al livello del fiume
  function wetland(C) {
    const { K, W, H, N, dem, flow, slope, f, hand, rq, stream, sea } = C;
    let wet = new Uint8Array(N), core = new Uint8Array(N);
    for (let i = 0; i < N; i++) {
      // dove scorre piu' acqua la falda e' piu' alta: le soglie seguono la radice cubica dell'acqua. Una conca dove non scorre quasi niente
      // resta asciutta. Un fiume grande porta acqua da lontano: la sua piana e' umida anche nel deserto (Nilo)
      const dep = f[i] - dem[i], hf = Math.max(0.3, Math.min(1.6, Math.cbrt(flow[i]))), full = flow[i] > 0.15;
      const bank = hand[i] < K.hand * (rq[i] >= 3000 ? Math.max(1, hf) : hf) && slope[i] < 2, hollow = dep > 0.5 && slope[i] < 1.5 && full;
      wet[i] = bank || hollow ? 1 : 0;
      core[i] = (dep > 0.8 && slope[i] < 1 && full) || (hand[i] < 0.8 * hf && slope[i] < 0.8 && !stream[i] && full) ? 1 : 0;
    }
    wet = open3(wet, W, H); core = open3(core, W, H);
    for (let i = 0; i < N; i++) { if (sea[i]) wet[i] = 0; if (!wet[i]) core[i] = 0; }
    Object.assign(C, { wet, core });
  }

  // PIANA IRRIGABILE (v0.29): dove e' secco, la terra piatta entro 25 km da un grande fiume e meno di 10 m sopra il suo livello (l'altezza delle
  // sponde di un grande fiume) prende l'acqua del fiume, anche se il pendio non scola li' (valle del Nilo)
  function floodplain({ W, H, N, cm, ckm, dem, arid, slope, stream, acc, sea, wet }) {
    const m = new Uint8Array(N); let any = false;
    for (let i = 0; i < N; i++) if (stream[i] && acc[i] * ckm >= 3000) { m[i] = 1; any = true; }
    if (!any) return;
    const d = distT(m, W, H), flatZ = boxBlur(dem, W, H, 400 / cm); // quota lisciata: case e argini di oggi non contano
    const lev = new Float32Array(N), max = 25000 / cm;
    for (const i of sortIdx(d, true)) {
      if (d[i] > max) break;
      if (m[i]) { lev[i] = dem[i]; continue; }
      const r = (i / W) | 0, c = i % W; let bj = -1;
      for (let k = 0; k < 8; k++) {
        const rr = r + DR[k], cc = c + DC[k]; if (rr < 0 || cc < 0 || rr >= H || cc >= W) continue;
        const j = rr * W + cc; if (d[j] < d[i] && (bj < 0 || d[j] + DD[k] < d[bj] + 0.001)) bj = j;
      }
      if (bj < 0) continue;
      lev[i] = lev[bj]; if (arid[i] < 0.5 && !sea[i] && slope[i] < 4 && flatZ[i] - lev[i] < 10) wet[i] = 1;
    }
  }

  // letti dei fiumi e tratti navigabili; larghezza dalla portata
  function riverbeds(C) {
    const { W, H, N, cm, ckm, f, recv, acc, stream } = C, reach = Math.round(8000 / cm);
    const rivers = new Uint8Array(N), openW = new Uint8Array(N), nav = new Uint8Array(N);
    for (let i = 0; i < N; i++) {
      if (!stream[i]) continue;
      const km2 = acc[i] * ckm, w = 0.49 * Math.sqrt(km2), rad = Math.round(w / 2 / cm), r = (i / W) | 0, c = i % W;
      let j = i, n = 0; while (n < reach && recv[j] >= 0) { j = recv[j]; n++; }
      const grad = n ? (f[i] - f[j]) / (n * cm * 1.1) : 1, isNav = km2 >= 3000 && grad < 0.001;
      for (let dr = -rad; dr <= rad; dr++) for (let dc = -rad; dc <= rad; dc++) {
        if (dr * dr + dc * dc > rad * rad + 0.5) continue;
        const rr = r + dr, cc = c + dc; if (rr < 0 || cc < 0 || rr >= H || cc >= W) continue;
        const k = rr * W + cc; rivers[k] = 1;
        if (isNav) nav[k] = 1;
        if (w >= cm * 0.8) openW[k] = 1;
      }
    }
    Object.assign(C, { rivers, openW, nav });
  }

  // lago = superficie piatta nel rilievo (l'acqua ha quota costante) che e' un minimo locale: quasi tutti i vicini del bordo stanno piu' in alto
  // (al massimo il 10% piu' in basso di oltre 1,5 m: l'emissario; le rive del rilievo sono rumorose). Almeno 0,3 km² (ipotesi). Le conche chiuse
  // senza superficie piatta restano umide, non acqua: nelle pianure il rilievo ha buche finte (citta', cave, rumore) che prima diventavano laghi
  function lakes({ W, H, N, cm, dem, sea, openW }) {
    const flat = new Uint8Array(N), seen = new Uint8Array(N), minC = Math.max(20, 0.3e6 / (cm * cm));
    for (let r = 1; r < H - 1; r++) for (let c = 1; c < W - 1; c++) {
      const i = r * W + c, z = dem[i]; let ok = 1;
      for (let k = 0; k < 8 && ok; k++) if (Math.abs(dem[i + DR[k] * W + DC[k]] - z) > 0.05) ok = 0;
      flat[i] = ok;
    }
    for (let s0 = 0; s0 < N; s0++) {
      if (!flat[s0] || seen[s0] || sea[s0]) continue;
      const comp = [s0], z0 = dem[s0]; seen[s0] = 1; let lo = 0, bd = 0;
      for (let q = 0; q < comp.length; q++) {
        const i = comp[q], r = (i / W) | 0, c = i % W;
        for (let k = 0; k < 8; k++) {
          const rr = r + DR[k], cc = c + DC[k]; if (rr < 0 || cc < 0 || rr >= H || cc >= W) continue;
          const j = rr * W + cc;
          if (Math.abs(dem[j] - z0) > 0.05) { bd++; if (dem[j] < z0 - 1.5) lo++; }
          else if (!seen[j]) { seen[j] = 1; comp.push(j); }
        }
      }
      if (comp.length >= minC && lo <= 0.1 * bd) for (const i of comp) openW[i] = 1;
    }
  }

  // terra o acqua. ALLAGATO = ACQUA (v0.19): il nucleo allagato si genera come acqua, non come classe a se'
  function split(C) {
    const { N, sea, core, openW } = C, land = new Uint8Array(N); let nland = 0;
    for (let i = 0; i < N; i++) { if (sea[i] || core[i]) openW[i] = 1; land[i] = openW[i] ? 0 : 1; nland += land[i]; }
    Object.assign(C, { land, nland });
  }

  // UMIDITA' DEL SUOLO in 4 classi (v0.19). Indici pubblicati: TWI (Beven e Kirkby 1979) per l'umidita' relativa, HAND (Renno' 2008, Nobre 2011)
  // per la falda vicina alla superficie. 0 arido = TWI basso: il 30% piu' asciutto della zona con il clima di Siena, di piu' dove piove meno
  // (v0.28); 1 medio = il resto; 2 umido = falda vicina (HAND < 3 m e quasi piano, o conca); 3 allagato = gia' trasformato in acqua
  function soil(C) {
    const { W, H, N, cm, arid, slope, acc, land, core, wet } = C;
    const twi = new Float32Array(N), hum = new Uint8Array(N), moist = new Float32Array(N), ts = new Float32Array(Math.ceil(N / 5));
    for (let i = 0; i < N; i++) twi[i] = Math.log(acc[i] * cm / (Math.tan(slope[i] * Math.PI / 180) + 0.001));
    for (let i = 0, k = 0; i < N; i += 5) ts[k++] = twi[i];
    ts.sort();
    const dryAt = i => ts[Math.max(0, Math.floor(ts.length * Math.max(0.05, Math.min(0.95, 0.27 / arid[i]))) - 1)];
    // fertilita' per classe (ipotesi): arido 0,75, medio 1, umido 0,6 (suoli pesanti, ristagno); lisciata a scala di campo
    const FERTILE = [0.75, 1, 0.6, 0];
    for (let i = 0; i < N; i++) { hum[i] = !land[i] ? (core[i] ? 3 : 1) : wet[i] ? 2 : dryAt(i) < twi[i] ? 1 : 0; moist[i] = FERTILE[hum[i]]; }
    Object.assign(C, { hum, moist: gauss(moist, W, H, Math.max(1, 400 / cm)) });
  }

  const waters = C => { for (const step of [drainage, seas, wetland, floodplain, riverbeds, lakes, split, soil]) step(C); };
  return { cleanRelief, slopes, waters };
}
