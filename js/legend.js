// HexMaps: legenda. Dice sempre cosa c'e' sullo schermo: il passo mostrato, il significato del colore, i segni accesi.
(function () {
  "use strict";
  const HM = window.HM, { $, fmt, st, resLevel, COV, TER, PACE, hypso, rgb, greyOf, mono, glyphURL, MPAL, WAY } = HM;
  const swatch = (c, n) => `<span><i style="background:${c}"></i>${n}</span>`, swatches = list => list.map(([c, n]) => swatch(c, n)).join("");

  // ---------------------------------------------------------------- campioni dei segni, come sulla mappa: in bianco e nero su fondo bianco, o a colori
  const TOWN = "M-.9 .55V-.05L-.62-.34-.34-.05V-.5L0-.98 .34-.5V-.05L.62-.34 .9-.05V.55z", VILLAGE = "M-.6 .72V-.08L0-.78 .6-.08V.72z";
  function icons() {
    const m = mono(), ink = c => m ? "#111" : c, white = m ? '<rect width="24" height="12" fill="#fff"/>' : "", straight = "M1 6H23", wavy = "M1 6q2.75-5 5.5 0t5.5 0 5.5 0 5.5 0";
    const svg = body => `<svg width="24" height="12">${white}${body}</svg>`, stroke = (d, c, width, dash) =>
      `<path d="${d}" fill="none" stroke="${c}" stroke-width="${width}"${dash ? ` stroke-dasharray="${dash}"` : ""}/>`;
    const line = (c, width, dash) => svg(stroke(straight, ink(c), width, dash));
    const road = dash => svg(stroke(straight, "#8a8a8a", dash ? 3 : 3.4, dash) + stroke(straight, "#fff", dash ? 1.8 : 2.2, dash)); // a colori: bianca, bordo grigio
    const arrow = c => `<svg width="16" height="12">${m ? '<rect width="16" height="12" fill="#fff"/>' : ""}<path d="M3 1.5h10L8 10z" fill="${ink(c)}"/></svg>`;
    const symbol = (box, d, c) => `<svg width="20" height="18" viewBox="${box}">${m ? '<rect x="-1.1" y="-1.1" width="2.2" height="2.2" fill="#fff"/>' : ""}` +
      `<path d="${d}" fill="${ink(c)}"/></svg>`;
    return {
      nav: m ? svg(stroke(wavy, "#111", 2.6)) : line("#3d8fd6", 2.2), river: m ? svg(stroke(wavy, "#111", 1.1)) : line("#3d8fd6", 2.2, "5 3"),
      main: m ? svg('<path d="M1 4.5H23M1 7.5H23" stroke="#111" stroke-width="1"/>') : road(), path: m ? line("", 1.2, "3.5 2.5") : road("4 4"),
      acc: line("#9b2d1f", 2, "3 3"), cliff: line("#9b2d1f", 3), cur: arrow("#1f5fae"), curs: arrow("#9b2d1f"),
      town: symbol("-1.1 -1.1 2.2 1.8", TOWN, "#8e1f17"), vil: symbol("-1.1 -1 2.2 1.9", VILLAGE, "#6e2a2a")
    };
  }

  // ---------------------------------------------------------------- passi 1-7: solo campioni di colore
  const covers = () => COV.slice(1).map(c => [c[1], c[0]]);
  const STEP = [
    () => [["#fff", "Pendio in luce"], ["#737373", "Pendio in ombra"]],
    () => [["#3b6fb5", "Fiumi e laghi"], ["#14377a", "Navigabile"], ["#ffffff", "Verso della corrente"], ["#5fa89c", "Umido (falda vicina)"], ["#286e5a", "Allagato, diventa acqua"]],
    () => [["#fae6b4", "Sito migliore"], ["#3c3c46", "Sito peggiore"], ["#be1e1e", "Città"], ["#7a2e2e", "Villaggio"]],
    () => [["#fde725", "Aperto per primo"], ["#440154", "Ultimo, resta bosco"], ["#ffffff", "Limite raggiunto"]],
    covers,
    () => [...covers(), ["#4d1a08", "Strada tra città"], ["#8c5933", "Strada"], ["#ff3333", "Ponte"]],
    () => [...COV.map((c, i) => [rgb(MPAL[i]), c[0]]), ["#7fb4d6", "Fiume"], ["#f6d7a7", "Strada tra città"], ["#fff6e0", "Strada"], ["#222", "Città, villaggio"]]
  ];

  // ---------------------------------------------------------------- passo 8, la mappa a esagoni: cosa dice il colore, poi gli elementi disegnati sopra
  // [titolo, voci]
  function background() {
    const covs = [7, 1, 2, 3, 4, 5, 8];
    if (st.color == "pace") return ["Il colore dice la marcia", Object.values(PACE).map(([n, v, c]) => swatch(c, n + (v ? ` ${fmt(v, 1)} km/h` : "")))];
    if (st.color == "slope") return ["Il colore dice la pendenza media", TER.map(([n, c, max], i) => swatch(c, n + (i < 3 ? ` &lt; ${max}%` : "")))];
    if (st.color == "elev" && mono()) return ["Il grigio dice la quota, la forma la copertura", [
      ...[0, 250, 500, 1000, 1700, 2500].map(e => swatch(greyOf(e), fmt(e) + " m")),
      ...covs.map(k => `<span><img src="${glyphURL(k)}" width="22" height="22" alt=""> ${COV[k][0]}</span>`)]];
    if (st.color == "elev") {
      const dot = k => k == 7 ? "" : `<i style="background:${COV[k][1]};border-radius:50%" title="pallino quando le caselle sono piccole"></i>`;
      return ["Il colore dice la quota, pallino o icona la copertura", [
        ...[0, 250, 500, 800, 1200, 1800].map(e => swatch(rgb(hypso(e)), fmt(e) + " m")),
        ...covs.map(k => `<span>${dot(k)}<img src="${glyphURL(k)}" width="20" height="20" alt=""> ${COV[k][0]}</span>`)]];
    }
    // copertura: solo le classi presenti; mare e acqua sono una voce sola
    const present = new Set(st.res.lv[resLevel()].hexes.map(h => h.cov)); if (present.has(9)) present.add(7);
    return ["Il colore dice la copertura", COV.flatMap((c, i) => i && i != 9 && present.has(i) ? [swatch(c[1], c[0])] : [])];
  }
  // elementi per categoria, con un titoletto (nessun nome ripetuto tra titolo e voce)
  function elements() {
    const IC = icons(), item = (i, n) => `<span>${IC[i]} ${n}</span>`, group = (t, items) => `<span class="lgc"><em>${t}</em>${items.join("")}</span>`;
    const { rivers, roads, paths, towns } = st.show, slope = st.show.slope && !st.show.ways && (st.color == "elev" || st.color == "cov"), out = [];
    if (rivers) out.push(group("Acque", [item("nav", "Fiume"), item("river", "Fiumiciattolo")]));
    if (roads) out.push(group("Strade", [item("main", "Strada"), ...(paths ? [item("path", "Sentiero")] : [])]));
    if (slope) out.push(group("Pendenza", [item("cliff", "Ostacolo"), item("acc", "Intralcio")]));
    if (st.show.ways) out.push(group("Vie, uscendo dalla casella", Object.values(WAY).map(([n, c]) => swatch(c, n))));
    if (rivers || slope) out.push(group("Verso della discesa", [`<span>${mono() ? IC.cur : (rivers ? IC.cur : "") + (slope ? IC.curs : "")} Corrente</span>`]));
    if (towns) out.push(group("Insediamenti", [item("town", "Città"), item("vil", "Villaggio")]));
    return out.join("");
  }
  function hexLegend() {
    const [title, base] = background(), el = elements();
    return `<div class="lg"><b>${title}</b>${base.join("")}</div>${el ? `<div class="lg"><b>Elementi</b>${el}</div>` : ""}`;
  }
  function legend() {
    const el = $("legend"); el.hidden = !st.res; if (!st.res) return;
    const html = st.step < 7 ? swatches(STEP[st.step]()) : hexLegend(); if (el.dataset.h !== html) { el.innerHTML = html; el.dataset.h = html; }
  }
  // dopo un cambio di colori o di segni si riscrive sempre, anche se il testo e' lo stesso (i campioni sono immagini)
  const legendNew = () => { $("legend").dataset.h = ""; legend(); };
  $("legend").onclick = () => $("legend").classList.toggle("open"); // sul telefono la legenda si apre e si chiude
  Object.assign(HM, { legend, legendNew });
})();
