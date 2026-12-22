// HexMaps: legenda. Dice sempre cosa c'e' sullo schermo: il passo mostrato, il significato del colore, i segni accesi.
(function () {
  "use strict";
  const HM = window.HM, { $, fmt, st, resLevel, COV, TER, PACE, hypso, rgb, greyOf, mono, glyphURL, MPAL } = HM;
  // legenda a strati: sfondo delle caselle (copertura, terreno, marcia o quota) + elementi disegnati sopra
  const ICON = () => { const m = mono(), w = m ? "#111" : 0, bg = m ? '<rect width="24" height="12" fill="#fff"/>' : "", sv = b => `<svg width="24" height="12">${bg}${b}</svg>`, ln = (c, a) => sv(`<path d="M1 6H23" fill="none" stroke="${w || c}" ${a}/>`), wav = a => sv(`<path d="M1 6q2.75-5 5.5 0t5.5 0 5.5 0 5.5 0" fill="none" stroke="#111" ${a}/>`), tri = c => `<svg width="16" height="12">${m ? '<rect width="16" height="12" fill="#fff"/>' : ""}<path d="M3 1.5h10L8 10z" fill="${w || c}"/></svg>`, box = (vb, d, c) => `<svg width="20" height="18" viewBox="${vb}">${m ? '<rect x="-1.1" y="-1.1" width="2.2" height="2.2" fill="#fff"/>' : ""}<path d="${d}" fill="${w || c}"/></svg>`;
    return { nav: m ? wav('stroke-width="2.6"') : ln("#3d8fd6", 'stroke-width="2.2"'), river: m ? wav('stroke-width="1.1"') : ln("#3d8fd6", 'stroke-width="2.2" stroke-dasharray="5 3"'),
      main: m ? sv('<path d="M1 4.5H23M1 7.5H23" stroke="#111" stroke-width="1"/>') : sv('<path d="M1 6H23" stroke="#8a8a8a" stroke-width="3.4"/><path d="M1 6H23" stroke="#fff" stroke-width="2.2"/>'), path: m ? ln("", 'stroke-width="1.2" stroke-dasharray="3.5 2.5"') : sv('<path d="M1 6H23" stroke="#8a8a8a" stroke-width="3" stroke-dasharray="4 4"/><path d="M1 6H23" stroke="#fff" stroke-width="1.8" stroke-dasharray="4 4"/>'),
      acc: ln("#9b2d1f", 'stroke-width="2" stroke-dasharray="3 3"'), cliff: ln("#9b2d1f", 'stroke-width="3"'), cur: tri("#1f5fae"), curs: tri("#9b2d1f"),
      town: box("-1.1 -1.1 2.2 1.8", "M-.9 .55V-.05L-.62-.34-.34-.05V-.5L0-.98 .34-.5V-.05L.62-.34 .9-.05V.55z", "#8e1f17"), vil: box("-1.1 -1 2.2 1.9", "M-.6 .72V-.08L0-.78 .6-.08V.72z", "#6e2a2a") }; };
  function legend() {
    if (!st.res) { $("legend").hidden = true; return; }
    const k = st.step, sw = (c, n) => `<span><i style="background:${c}"></i>${n}</span>`, IC = ICON(), ic = (i, n) => `<span>${IC[i]} ${n}</span>`;
    let html = "";
    if (k == 0) html = sw("#000", "Località OSM di oggi");
    else if (k == 1) html = [sw("#3b6fb5", "Fiumi e laghi"), sw("#14377a", "Navigabile"), sw("#ffffff", "Verso della corrente"), sw("#5fa89c", "Umido (falda vicina)"), sw("#286e5a", "Allagato, diventa acqua")].join("");
    else if (k == 2) html = [sw("#fae6b4", "Sito migliore"), sw("#3c3c46", "Sito peggiore"), sw("#be1e1e", "Città"), sw("#7a2e2e", "Villaggio")].join("");
    else if (k == 3) html = [sw("#fde725", "Aperto per primo"), sw("#440154", "Ultimo, resta bosco"), sw("#ffffff", "Limite raggiunto")].join("");
    else if (k == 6) html = COV.map((c, i) => sw(rgb(MPAL[i]), c[0])).join("") + [sw("#7fb4d6", "Fiume"), sw("#f6d7a7", "Strada tra città"), sw("#fff6e0", "Strada"), sw("#222", "Città, villaggio")].join("");
    else if (k < 6) html = COV.map((c, i) => i ? sw(c[1], c[0]) : "").join("") + (k == 5 ? [sw("#4d1a08", "Strada tra città"), sw("#8c5933", "Strada"), sw("#ff3333", "Ponte")].join("") : "");
    else {
      let base, title; const byElev = st.color == "elev", slope = st.show.slope && (byElev || st.color == "cov");
      if (st.color == "pace") { title = "Il colore dice la marcia"; base = Object.values(PACE).map(p => sw(p[2], `${p[0]}${p[1] ? " " + fmt(p[1], 1) + " km/h" : ""}`)); }
      else if (st.color == "slope") { title = "Il colore dice la pendenza media"; base = TER.map((t, i) => sw(t[1], `${t[0]}${i < 3 ? " &lt; " + t[2] + "%" : ""}`)); }
      else if (byElev && mono()) { title = "Il grigio dice la quota, la forma la copertura"; base = [0, 250, 500, 1000, 1700, 2500].map(e => sw(greyOf(e), fmt(e) + " m")).concat([7, 1, 2, 3, 4, 5, 8].map(k => `<span><img src="${glyphURL(k)}" width="22" height="22" alt=""> ${COV[k][0]}</span>`)); }
      else if (byElev) { title = "Il colore dice la quota, pallino o icona la copertura"; base = [0, 250, 500, 800, 1200, 1800].map(e => sw(rgb(hypso(e)), e ? fmt(e) + " m" : "0 m")).concat([7, 1, 2, 3, 4, 5, 8].map(k => `<span>${k == 7 ? "" : `<i style="background:${COV[k][1]};border-radius:50%" title="pallino quando le caselle sono piccole"></i>`}<img src="${glyphURL(k)}" width="20" height="20" alt=""> ${COV[k][0]}</span>`)); }
      else { title = "Il colore dice la copertura"; const present = new Set(); for (const h of st.res.lv[resLevel()].hexes) present.add(h.cov); if (present.has(9)) present.add(7); present.delete(9); present.delete(0); base = COV.map((c, i) => present.has(i) ? sw(c[1], c[0]) : "").filter(Boolean); }
      // elementi per categoria, con un titoletto: Acque, Vie, Pendenza, Insediamenti (nessun nome ripetuto tra titolo e voce)
      const grp = (t, items) => items.length ? `<span class="lgc"><em>${t}</em>${items.join("")}</span>` : "";
      const el = [st.show.rivers ? grp("Acque", [ic("nav", "Fiume"), ic("river", "Fiumiciattolo")]) : "",
        st.show.roads ? grp("Vie", [ic("main", "Strada")].concat(st.show.paths ? [ic("path", "Sentiero")] : [])) : "",
        slope ? grp("Pendenza", [ic("cliff", "Ostacolo"), ic("acc", "Intralcio")]) : "",
        st.show.rivers || slope ? grp("Verso della discesa", [`<span>${mono() ? IC.cur : (st.show.rivers ? IC.cur : "") + (slope ? IC.curs : "")} Corrente</span>`]) : "",
        st.show.towns ? grp("Insediamenti", [ic("town", "Città"), ic("vil", "Villaggio")]) : ""].filter(Boolean);
      html = `<div class="lg"><b>${title}</b>${base.join("")}</div>${el.length ? `<div class="lg"><b>Elementi</b>${el.join("")}</div>` : ""}`;
    }
    $("legend").hidden = false; if ($("legend").dataset.h !== html) { $("legend").innerHTML = html; $("legend").dataset.h = html; }
  }
  // dopo un cambio di colori o di segni si riscrive sempre, anche se il testo e' lo stesso (i campioni sono immagini)
  const legendNew = () => { $("legend").dataset.h = ""; legend(); };
  $("legend").onclick = () => $("legend").classList.toggle("open"); // sul telefono la legenda si apre e si chiude
  Object.assign(HM, { legend, legendNew });
})();
