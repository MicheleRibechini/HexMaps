// Motore di HexMaps, attrezzi: code di priorita', ordinamenti, sfocature, distanze, idrologia. Non sanno niente di mappe storiche.
// Ogni parte del motore e' una funzione che si puo' trascrivere: engine.js le mette insieme, nella pagina e nel Web Worker.
function HM_ENGINE_BASE() {
  // gli 8 vicini di una cella: riga, colonna, distanza
  const DR = [-1, -1, -1, 0, 0, 1, 1, 1], DC = [-1, 0, 1, -1, 1, -1, 0, 1], DD = [1.414, 1, 1.414, 1, 1, 1.414, 1, 1.414];

  // coda di priorita' (mucchio binario) su vettori tipizzati: chiavi numeriche, valori interi. A parita' di chiave l'ordine e' sempre lo stesso
  class Heap {
    constructor(cap = 1024) { this.k = new Float64Array(cap); this.v = new Int32Array(cap); this.size = 0; this.lastKey = 0; }
    push(key, val) {
      let i = this.size++;
      if (i == this.k.length) {
        const k2 = new Float64Array(2 * i), v2 = new Int32Array(2 * i);
        k2.set(this.k); v2.set(this.v); this.k = k2; this.v = v2;
      }
      const k = this.k, a = this.v;
      while (i > 0) { const p = (i - 1) >> 1; if (k[p] <= key) break; k[i] = k[p]; a[i] = a[p]; i = p; }
      k[i] = key; a[i] = val;
    }
    pop() {
      const k = this.k, a = this.v, top = a[0], n = --this.size, lk = k[n], lv = a[n];
      this.lastKey = k[0];
      if (n) {
        let i = 0;
        while (true) {
          let c = 2 * i + 1; if (c >= n) break;
          if (c + 1 < n && k[c + 1] < k[c]) c++;
          if (k[c] >= lk) break;
          k[i] = k[c]; a[i] = a[c]; i = c;
        }
        k[i] = lk; a[i] = lv;
      }
      return top;
    }
    clear() { this.size = 0; }
  }

  // coda a secchi per le distanze: ogni secchio copre un tratto lungo 1 e dentro l'ordine non conta, perche' chi migliora rientra in coda.
  // Stesse distanze del mucchio, in meno tempo
  class Buckets {
    constructor(cap = 4096) {
      this.head = new Int32Array(1024).fill(-1); this.nx = new Int32Array(cap); this.v = new Int32Array(cap); this.k = new Float64Array(cap);
      this.n = 0; this.free = -1; this.b = 0; this.size = 0; this.lastKey = 0;
    }
    push(key, val) {
      const b = Math.min(key | 0, 4e6);
      if (b >= this.head.length) { const h = new Int32Array(Math.max(b + 1, 2 * this.head.length)).fill(-1); h.set(this.head); this.head = h; }
      let e = this.free;
      if (e >= 0) this.free = this.nx[e];
      else {
        e = this.n++;
        if (e == this.v.length) for (const p of ["nx", "v", "k"]) { const a = new this[p].constructor(2 * e); a.set(this[p]); this[p] = a; }
      }
      this.k[e] = key; this.v[e] = val; this.nx[e] = this.head[b]; this.head[b] = e; this.size++;
      if (b < this.b) this.b = b;
    }
    pop() {
      while (this.head[this.b] < 0) this.b++;
      const e = this.head[this.b];
      this.head[this.b] = this.nx[e]; this.nx[e] = this.free; this.free = e; this.size--; this.lastKey = this.k[e];
      return this.v[e];
    }
  }

  // indici ordinati per valore (Float32Array), a parita' per indice: ordinamento per cifre sui bit del numero, molto piu' veloce di sort con
  // una funzione. idx: solo questi indici, gia' in ordine crescente (se manca, tutti)
  function sortIdx(val, asc, idx) {
    const n = idx ? idx.length : val.length, bits = new Uint32Array(val.length), f = new Float32Array(bits.buffer), flip = asc ? 0 : 0xffffffff;
    for (let i = 0; i < f.length; i++) f[i] = val[i] + 0; // -0 e 0 sono pari
    let a = idx ? Uint32Array.from(idx) : new Uint32Array(n).map((_, i) => i), b = new Uint32Array(n);
    for (let i = 0; i < bits.length; i++) { const u = bits[i]; bits[i] = ((u >>> 31 ? ~u : u | 0x80000000) ^ flip) >>> 0; }
    for (const sh of [0, 11, 22]) {
      const cnt = new Uint32Array(2049);
      for (let i = 0; i < n; i++) cnt[((bits[a[i]] >>> sh) & 2047) + 1]++;
      for (let k = 0; k < 2048; k++) cnt[k + 1] += cnt[k];
      for (let i = 0; i < n; i++) { const j = a[i]; b[cnt[(bits[j] >>> sh) & 2047]++] = j; }
      [a, b] = [b, a];
    }
    return a;
  }
  // i k indici col punteggio piu' alto (o piu' basso, asc) tra quelli della maschera
  function topK(score, mask, k, asc) {
    const idx = []; for (let i = 0; i < score.length; i++) if (mask[i]) idx.push(i);
    return sortIdx(score, asc, idx).subarray(0, Math.max(0, k));
  }

  // media su un quadrato di raggio r; tre passate fanno quasi una gaussiana
  function boxBlur(src, w, h, r) {
    r = Math.round(r); if (r < 1) return Float32Array.from(src);
    const t = new Float32Array(w * h), o = new Float32Array(w * h), side = 2 * r + 1;
    for (let y = 0; y < h; y++) {
      let s = 0; const b = y * w;
      for (let x = -r; x <= r; x++) s += src[b + Math.min(w - 1, Math.max(0, x))];
      for (let x = 0; x < w; x++) { t[b + x] = s / side; s += src[b + Math.min(w - 1, x + r + 1)] - src[b + Math.max(0, x - r)]; }
    }
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let y = -r; y <= r; y++) s += t[Math.min(h - 1, Math.max(0, y)) * w + x];
      for (let y = 0; y < h; y++) { o[y * w + x] = s / side; s += t[Math.min(h - 1, y + r + 1) * w + x] - t[Math.max(0, y - r) * w + x]; }
    }
    return o;
  }
  function gauss(src, w, h, sigma) {
    const r = Math.max(1, Math.round(Math.sqrt(12 * sigma * sigma / 3 + 1) / 2));
    let a = src; for (let i = 0; i < 3; i++) a = boxBlur(a, w, h, r);
    return a;
  }

  // minimo o massimo su una finestra di 2r+1 valori lungo una riga (van Herk): il costo non dipende dal raggio. Fuori dal bordo non c'e' niente
  function slide(a, n, r, mx) {
    const w = 2 * r + 1, m = Math.ceil((n + 2 * r) / w) * w, op = mx ? Math.max : Math.min;
    const p = new Float32Array(m).fill(mx ? -Infinity : Infinity), g = new Float32Array(m), h = new Float32Array(m);
    for (let i = 0; i < n; i++) p[i + r] = a[i];
    for (let i = 0; i < m; i++) g[i] = i % w ? op(g[i - 1], p[i]) : p[i];
    for (let i = m - 1; i >= 0; i--) h[i] = (i + 1) % w ? op(h[i + 1], p[i]) : p[i];
    for (let i = 0; i < n; i++) a[i] = op(h[i], g[i + 2 * r]);
  }

  // distanza approssimata (chamfer 3-4) in celle dalle celle di una maschera
  function distT(mask, W, H) {
    const N = W * H, d = new Float32Array(N); for (let i = 0; i < N; i++) d[i] = mask[i] ? 0 : 1e9;
    for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) {
      const i = r * W + c; let v = d[i];
      if (c > 0) v = Math.min(v, d[i - 1] + 1);
      if (r > 0) {
        v = Math.min(v, d[i - W] + 1);
        if (c > 0) v = Math.min(v, d[i - W - 1] + 1.414);
        if (c < W - 1) v = Math.min(v, d[i - W + 1] + 1.414);
      }
      d[i] = v;
    }
    for (let r = H - 1; r >= 0; r--) for (let c = W - 1; c >= 0; c--) {
      const i = r * W + c; let v = d[i];
      if (c < W - 1) v = Math.min(v, d[i + 1] + 1);
      if (r < H - 1) {
        v = Math.min(v, d[i + W] + 1);
        if (c < W - 1) v = Math.min(v, d[i + W + 1] + 1.414);
        if (c > 0) v = Math.min(v, d[i + W - 1] + 1.414);
      }
      d[i] = v;
    }
    return d;
  }

  // idrologia: riempimento delle conche, direzioni D8, ordine dall'alto.
  // sinks: 2 = fondo di una conca sotto il livello del mare, dove l'acqua si ferma senza uscire. noSeed: celle di bordo da cui l'acqua non esce
  function hydroCore(dem, W, H, sinks, noSeed, tick) {
    const N = W * H, f = new Float32Array(dem), done = new Uint8Array(N), hp = new Heap(), recv = new Int32Array(N).fill(-1);
    for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) if (r == 0 || c == 0 || r == H - 1 || c == W - 1) {
      const i = r * W + c; if (noSeed && noSeed[i] == 1) continue;
      hp.push(dem[i], i); done[i] = 1;
    }
    if (sinks) for (let i = 0; i < N; i++) if (sinks[i] == 2 && !done[i]) { hp.push(dem[i], i); done[i] = 1; }
    let np = 0;
    while (hp.size) {
      if (tick && (++np & 2047) == 0) tick(done);
      const i = hp.pop(), z = hp.lastKey, r = (i / W) | 0, c = i % W;
      for (let k = 0; k < 8; k++) {
        const rr = r + DR[k], cc = c + DC[k]; if (rr < 0 || cc < 0 || rr >= H || cc >= W) continue;
        const j = rr * W + cc; if (done[j]) continue;
        done[j] = 1; let nz = dem[j]; if (nz <= z) nz = z + 0.002;
        f[j] = nz; hp.push(nz, j);
      }
    }
    for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) {
      const i = r * W + c; let best = 0, b = -1;
      for (let k = 0; k < 8; k++) {
        const rr = r + DR[k], cc = c + DC[k]; if (rr < 0 || cc < 0 || rr >= H || cc >= W) continue;
        const s = (f[i] - f[rr * W + cc]) / DD[k]; if (s > best) { best = s; b = rr * W + cc; }
      }
      recv[i] = b;
    }
    return { f, recv, order: sortIdx(f, false) };
  }

  // tabella di punti [x, y]: in mezzo si interpola, fuori vale l'estremo
  const interp = (tab, x) => {
    if (x <= tab[0][0]) return tab[0][1];
    for (let i = 1; i < tab.length; i++) {
      const [a, y0] = tab[i - 1], [b, y1] = tab[i]; if (x <= b) return y0 + (y1 - y0) * (x - a) / (b - a);
    }
    return tab.at(-1)[1];
  };
  const ramp = (x, a, b) => Math.max(0, Math.min(1, (x - a) / (b - a))); // da 0 (in a) a 1 (in b)

  return { DR, DC, DD, Heap, Buckets, sortIdx, topK, boxBlur, gauss, slide, distT, hydroCore, interp, ramp };
}
