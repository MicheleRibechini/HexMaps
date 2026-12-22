// HexMaps: colori. Tavolozze per quota, grigi del bianco e nero, inchiostri dei segni, filtro seppia; e la regola che da' il colore a una casella.
(function () {
  "use strict";
  const HM = window.HM, { st, COV, TER, PACE, elevOf } = HM;

  // ---------------------------------------------------------------- tavolozze: la quota dice il colore ([metri, [r, g, b]])
  const HYPSO_SETS = {
    attuale: [
      [0, [120, 170, 110]], [100, [160, 195, 120]], [250, [205, 215, 140]], [500, [225, 205, 150]],
      [800, [205, 170, 125]], [1200, [175, 135, 105]], [1800, [200, 190, 185]], [2500, [245, 245, 245]]
    ],
    classica: [
      [0, [176, 216, 224]], [50, [150, 200, 160]], [200, [120, 180, 110]], [400, [195, 210, 120]],
      [700, [230, 200, 120]], [1100, [195, 145, 85]], [1700, [140, 95, 60]], [2500, [235, 232, 228]]
    ],
    // seppia: stessa regola delle altre tavolozze (colore = quota). Dal giallo carta (0 m, il minimo: non bianco) al marrone inchiostro desaturato
    // (2500 m). Rosso e verde scendono insieme a ogni passo: si legge anche con il filtro luce blu all'80-90%, che toglie quasi tutto il blu
    seppia: [
      [0, [238, 221, 163]], [100, [218, 198, 141]], [250, [196, 172, 118]], [450, [170, 143, 96]],
      [700, [141, 113, 75]], [1100, [110, 86, 57]], [1700, [76, 59, 40]], [2500, [44, 34, 25]]
    ]
  };
  let HYPSO = HYPSO_SETS.attuale;
  // tavolozza scelta (Naturale, Classica, Seppia); col tema scuro le tinte scendono del 20% di luminosita'. Una regola sola per tutte
  function setPalette(name, dark) {
    const base = HYPSO_SETS[name] || HYPSO_SETS.attuale; st.pal = name; HYPSO = dark ? base.map(([e, c]) => [e, c.map(x => Math.round(x * 0.8))]) : base;
  }
  const rgb = c => `rgb(${c.join(",")})`;
  function hypso(e) {
    if (e <= HYPSO[0][0]) return HYPSO[0][1];
    for (let k = 1; k < HYPSO.length; k++) if (e < HYPSO[k][0]) {
      const [e0, a] = HYPSO[k - 1], [e1, b] = HYPSO[k], t = (e - e0) / (e1 - e0); return a.map((v, i) => Math.round(v + (b[i] - v) * t));
    }
    return HYPSO[HYPSO.length - 1][1];
  }

  // ---------------------------------------------------------------- SEPPIA (v0.21): tutta la mappa a esagoni in un solo colore
  // La quota usa la tavolozza seppia; tutto il resto (acqua, fiumi, icone, strade, pendenze, abitati) passa per lo stesso filtro: luminosita' →
  // rampa dal marrone inchiostro al giallo carta (gli estremi della tavolozza)
  const SEPIA = [[44, 34, 25], [92, 72, 48], [141, 113, 75], [190, 163, 112], [238, 221, 163]], LUMA = [0.2126, 0.7152, 0.0722];
  const SEPIA_LUT = new Uint8ClampedArray(256 * 3);
  for (let v = 0; v < 256; v++) {
    const t = v / 255 * 4, k = Math.min(3, Math.floor(t)), f = t - k;
    for (let c = 0; c < 3; c++) SEPIA_LUT[v * 3 + c] = Math.round(SEPIA[k][c] + (SEPIA[k + 1][c] - SEPIA[k][c]) * f);
  }
  function inkCanvas(cv) {
    const x = cv.getContext("2d"), im = x.getImageData(0, 0, cv.width, cv.height), d = im.data;
    for (let i = 0; i < d.length; i += 4) {
      const v = Math.max(0, Math.min(255, Math.round(LUMA[0] * d[i] + LUMA[1] * d[i + 1] + LUMA[2] * d[i + 2]))) * 3;
      d[i] = SEPIA_LUT[v]; d[i + 1] = SEPIA_LUT[v + 1]; d[i + 2] = SEPIA_LUT[v + 2];
    }
    x.putImageData(im, 0, 0); return cv;
  }
  // lo stesso filtro in SVG
  const luma = LUMA.join(" ") + " 0 0", steps = c => SEPIA.map(s => (s[c] / 255).toFixed(3)).join(" ");
  const INK_DEFS = `<filter id="ink" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values="${luma} ${luma} ${luma} 0 0 0 1 0"/>` +
    `<feComponentTransfer>${["R", "G", "B"].map((n, c) => `<feFunc${n} type="table" tableValues="${steps(c)}"/>`).join("")}</feComponentTransfer></filter>`;
  document.body.insertAdjacentHTML("beforeend", `<svg width="0" height="0" style="position:absolute" aria-hidden="true">${INK_DEFS}</svg>`);

  // ---------------------------------------------------------------- INCHIOSTRI (v0.24)
  // «mono» = carta topografica in bianco e nero: ogni cosa si riconosce dalla FORMA, mai dal colore (acqua ondulata, strade diritte a doppia linea,
  // simboli pieni). E' lo schema predefinito. Le altre tavolozze usano le stesse forme dei simboli, a colori
  const COLOR = {
    water: "#1f5a9e", field: "#b0660f", city: "#8e1f17", vil: "#6e2a2a", trunk: "#5b3a1e", crown: "#4f8a2e", fruit: "#c0392b", grass: "#3f7a22",
    heath: "#7d5a3c", wood: "#1f5a2c", rock: "#666", river: "#3d8fd6", road: "#fff", slope: "#9b2d1f", flow: "#1f5fae", edge: "rgba(255,255,255,.5)"
  };
  const MONO = { ...Object.fromEntries(Object.keys(COLOR).map(k => [k, "#111"])), fruit: "#fff", edge: "rgba(0,0,0,.22)" };
  const mono = () => st.pal == "mono", ink = () => mono() ? MONO : COLOR;
  // bianco e nero: la casella si scurisce con la quota. Scala assoluta (stessa quota, stesso grigio in ogni mappa); si ferma a un grigio medio, cosi'
  // i segni neri restano leggibili
  const SHADE = [[0, 255], [100, 246], [250, 234], [500, 217], [1000, 191], [1700, 163], [2500, 140]];
  function greyOf(e) {
    let k = 0; while (k < SHADE.length - 2 && e > SHADE[k + 1][0]) k++;
    const [a, u] = SHADE[k], [b, v] = SHADE[k + 1], g = Math.round((u + (v - u) * Math.max(0, Math.min(1, (e - a) / (b - a)))) / 3) * 3; return `rgb(${g},${g},${g})`;
  }

  // il colore di una casella secondo st.color. Il mare non ha una quota: bianco, o un grigio azzurro chiaro. Nel dettaglio fine (L1-L2) pendenza e
  // marcia non ci sono: vale la copertura
  function hexColor(h, L) {
    if (st.color == "elev") {
      if (h.cnt[9] / (h.n || 1) >= 0.5) return mono() ? "#fff" : "#dde7ee";
      const e = elevOf(L, h) || 0; return mono() ? greyOf(e) : rgb(hypso(e));
    }
    if (st.color == "pace" && h.pace) return PACE[h.pace][2];
    if (st.color == "slope" && h.ter !== undefined) return TER[h.ter][1];
    return COV[h.cov][1];
  }
  Object.assign(HM, { setPalette, rgb, hypso, greyOf, mono, ink, hexColor, inkCanvas, INK_DEFS });
})();
