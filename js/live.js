// HexMaps: IL CALCOLO DAL VIVO (v0.23): una tela sola sopra la mappa, per tutta la durata del calcolo. Ogni fotogramma e' lo stato vero del ciclo in
// corso (pezzi di rilievo arrivati, acqua che riempie, fiumi che scendono, terra raggiunta dai villaggi, strade tracciate, coperture assegnate,
// caselle), non un'animazione a calcolo finito. I messaggi del motore passano da una coda: se arrivano a raffica (i fiumi) si vedono uno dopo l'altro
// mentre il motore e' gia' oltre; se la coda si allunga si saltano i piu' vecchi, cosi' il disegno non resta mai indietro di piu' di mezzo secondo.
(function () {
  "use strict";
  const HM = window.HM, { map, COV } = HM, NONE = [0, 0, 0, 0];
  // colori delle maschere, valore per valore
  const LOOK = {
    flood: [NONE, [96, 170, 224, 95]], rivers: [NONE, [38, 98, 190, 255]], reach: [NONE, [232, 190, 70, 120]],
    cover: COV.map(c => [1, 3, 5].map(i => parseInt(c[1].slice(i, i + 2), 16)).concat(235))
  };
  const canvas = (w, h) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return [c, c.getContext("2d")]; };

  // box: angoli in gradi; W, Hh: misure dell'area in celle
  function liveLayer(box, W, Hh, opacity) {
    const side = Math.max(W, Hh), k = Math.min(1, 1100 / side) * (side < 550 ? 2 : 1), w = Math.round(W * k), h = Math.round(Hh * k);
    // base: il fondo, cioe' l'ultimo passo finito; cv: il fondo piu' il fotogramma in corso
    const [cv, x] = canvas(w, h), [base, bx] = canvas(w, h); bx.imageSmoothingEnabled = x.imageSmoothingEnabled = false;
    const lay = L.svgOverlay(cv, box, { pane: "live", opacity, interactive: false }).addTo(map), queue = []; let raf = 0, last = 0, dead = false;
    const back = () => x.drawImage(base, 0, 0), sweep = f => { x.fillStyle = "rgba(201,162,39,.9)"; x.fillRect(0, f * h - 1, w, 2); };
    const ops = {
      mask({ kind, m, w: mw, h: mh }) {
        const [t, c] = canvas(mw, mh), im = c.createImageData(mw, mh), s = Math.ceil(Math.max(W / mw, Hh / mh) - 1e-9) * k;
        for (let i = 0; i < m.length; i++) im.data.set(LOOK[kind][m[i]], i * 4);
        c.putImageData(im, 0, 0); back(); x.drawImage(t, 0, 0, mw * s, mh * s);
      },
      row({ f }) { back(); sweep(f); },
      roads({ first, lines }) {
        if (first) back();
        x.strokeStyle = "#7a4a22"; x.lineWidth = 1.6; x.lineJoin = "round"; x.beginPath();
        for (const p of lines) for (let i = 0; i < p.length; i += 2) { const a = (p[i + 1] + .5) * k, b = (p[i] + .5) * k; if (i) x.lineTo(a, b); else x.moveTo(a, b); }
        x.stroke();
      },
      base({ img }) { bx.clearRect(0, 0, w, h); bx.drawImage(img, 0, 0, w, h); x.clearRect(0, 0, w, h); back(); },
      // un pezzo del rilievo, appena scaricato
      tile({ img, tx, ty }) { bx.drawImage(img, tx * k, ty * k, img.width * k, img.height * k); back(); },
      // le caselle: righe gia' assegnate, colorate con la copertura e un tono diverso per casella
      cells({ img, f }) { back(); x.drawImage(img, 0, 0, w, h); if (f < 1) sweep(f); }
    };
    function run() {
      raf = 0; if (dead) return;
      const t = performance.now();
      if (queue.length && t - last > 38) {
        last = t;
        while (queue.length > 14) { const i = queue.findIndex(([op]) => op == "mask" || op == "row"); if (i < 0) break; queue.splice(i, 1); }
        const [op, a] = queue.shift(); ops[op](a);
      }
      if (queue.length) raf = requestAnimationFrame(run);
    }
    return {
      push(op, a) { queue.push([op, a]); if (!raf) raf = requestAnimationFrame(run); }, // in coda
      now(op, a) { for (const [o, v] of queue.splice(0)) if (o == "base" || o == "tile") ops[o](v); ops[op](a); }, // subito: della coda resta solo il fondo
      remove() { dead = true; cancelAnimationFrame(raf); map.removeLayer(lay); }
    };
  }
  Object.assign(HM, { liveLayer });
})();
