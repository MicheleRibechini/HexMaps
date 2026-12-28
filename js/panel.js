// HexMaps: il pannello. Tema e sfondo, passi 1-7, riepilogo, colori e linee, Debug.
(function () {
  "use strict";
  const HM = window.HM, { H, D, $, fmt, st, map, redraw, COV, setPalette, STEPS, rasterStep, mapRender, applySource, legend, legendNew } = HM;
  const all = (sel, on) => document.querySelectorAll(sel).forEach(on), flag = (el, name, v) => el.classList.toggle(name, v);

  // ---------------------------------------------------------------- pannello, tema, sfondo
  const closed = () => document.body.classList.contains("nopanel");
  const showPanel = on => { flag(document.body, "nopanel", !on); $("paneltab").textContent = on ? "‹" : "›"; };
  $("paneltab").onclick = () => showPanel(closed()); showPanel(!closed());
  // il pannello scorre e la mappa cambia larghezza: si rimisura quando la misura vera smette di cambiare, non dopo un tempo fisso (a pagina
  // occupata lo scorrimento finisce tardi)
  let sized = 0; new ResizeObserver(() => { clearTimeout(sized); sized = setTimeout(() => map.invalidateSize(), 60); }).observe(map.getContainer());
  $("theme").onclick = () => { st.dark = !st.dark; document.documentElement.dataset.theme = st.dark ? "dark" : "light"; applyPal(); };
  // opacita' dello sfondo: a zero resta solo il fondo del tema (nero o bianco) e la mappa storica
  const setBgOp = v => { st.bgOpacity = v; map.getPane("tilePane").style.opacity = v; $("bgop").value = v; };
  $("bgop").oninput = e => setBgOp(+e.target.value); setBgOp(1);
  $("opacity").oninput = e => { st.opacity = +e.target.value; if (st.overlay) st.overlay.setOpacity(st.opacity); redraw(); };

  // ---------------------------------------------------------------- passi 1-7
  const dropOverlay = () => { if (st.overlay) { map.removeLayer(st.overlay); st.overlay = null; } };
  $("steps").innerHTML = STEPS.map(([name], i) =>
    `<button data-i="${i}" title="${name.slice(2)}" aria-label="Passo ${name}"><span>${i + 1}</span></button>`).join("");
  const stepButtons = [...$("steps").children]; stepButtons.forEach(b => b.onclick = () => setStep(+b.dataset.i));
  function setStep(k) {
    st.step = k; stepButtons.forEach((b, i) => { flag(b, "on", i == k); flag(b, "done", i < k); });
    $("steps").style.setProperty("--k", k / (STEPS.length - 1)); $("cap").innerHTML = `<b>${STEPS[k][0].slice(2)}</b>. ${STEPS[k][1]}`; dropOverlay();
    if (st.res && k < 7) {
      const R = st.res, { z, px0, py0 } = R.A.grid, last = k == 6; if (!R.rasters[k]) R.rasters[k] = last ? mapRender() : rasterStep(k);
      const box = [[D.py2lat(py0 + R.S.H, z), D.px2lon(px0, z)], [D.py2lat(py0, z), D.px2lon(px0 + R.S.W, z)]];
      const look = { pane: "raster", opacity: last ? 1 : st.opacity, className: last ? "" : "pixelated" };
      st.overlay = L.imageOverlay(R.rasters[k], box, look).addTo(map);
    }
    $("viewopts").hidden = k != 7; legend(); redraw();
  }
  function summary() {
    const R = st.res, S = R.S, top = R.lv[R.Lsel].hexes[0], tot = top.n || 1, pix = R.lv[R.Lmin].pix;
    const people = R.T.d * ((tot - top.cnt[7] - top.cnt[9]) * S.ckm); // la densita' e' per km² di terra: l'acqua non conta
    $("bars").innerHTML = [...top.cnt].map((v, i) => [v / tot * 100, i]).filter(e => e[0] > 0).map(([v, i]) => `<div class="bar"><span>${COV[i][0]}</span>` +
      `<span style="width:${Math.max(0.5, v)}%;background:${COV[i][1]}"></span><span>${fmt(v, 1)}%</span></div>`).join("");
    const nodes = S.nodes.filter(n => pix[n.r * S.W + n.c] >= 0), towns = nodes.filter(n => n.cls == "town").length, { roads, edges } = S.roadStats;
    $("info").textContent = `${H.lv(R.Lsel).area}, circa ${people >= 1 ? fmt(people) : "meno di 1"} abitanti, terra aperta obiettivo ${fmt(S.qa * 100)}%. ` +
      `Nella zona: ${towns} città, ${nodes.length - towns} villaggi. Strade: ${roads} collegamenti su ${edges}. ` +
      `Esagoni da L1 a L${R.Lsel}.`;
  }

  // ---------------------------------------------------------------- colori e linee
  // una domanda sola: cosa dice il colore. Quota (con i simboli delle coperture), Coperture, e le viste tecniche Pendenza e Marcia
  function setColor(k) { st.color = k; all("[data-c]", b => flag(b, "on", b.dataset.c == k)); legendNew(); redraw(); }
  all("[data-c]", b => { b.onclick = () => setColor(b.dataset.c); });
  // linee e segni: chip accesi o spenti
  [...$("lines").children].forEach(b => {
    const k = b.dataset.k; flag(b, "on", !!st.show[k]);
    b.onclick = () => {
      st.show[k] = !st.show[k]; flag(b, "on", st.show[k]);
      if (st.res) {
        delete st.res.rasters[6]; if (k == "paths") delete st.res.rasters[5];
        if (st.step == 5 || st.step == 6) setStep(st.step);
      }
      legendNew(); redraw();
    };
  });
  // tavolozza: Naturale, Classica, Seppia. La seppia vale per tutta la carta (sfondo, caselle, linee): stile di stampa
  function applyPal() {
    const name = $("pal").value; st.sepia = name == "seppia"; flag(document.body, "sepia", st.sepia); flag(document.body, "mono", name == "mono");
    setPalette(name, st.dark); legendNew(); redraw();
  }
  $("pal").onchange = applyPal;

  // ---------------------------------------------------------------- pannello Debug: tutto cio' che va ancora tarato. Si togliera' nella versione finale
  $("dbgbtn").onclick = () => { $("debug").hidden = !$("debug").hidden; debugInfo(); };
  $("dbgclose").onclick = () => { $("debug").hidden = true; };
  // manopole: nome nel motore (KNOBS, valori predefiniti), etichetta, spiegazione, passo
  const KN = [
    ["town", "Distanza minima tra città (km)", "", 1], ["minTown", "Taglia minima di una città (ab)", "", 100],
    ["vil", "Abitanti medi per villaggio", "", 10], ["river", "Bacino per far nascere un corso d'acqua (km²)", "", 0.1],
    ["hand", "Umido: altezza massima sul fiume (m)", "", 0.5], ["roads", "Moltiplicatore delle strade", "quota di collegamenti che diventano strade", 0.1],
    ["open", "Moltiplicatore della terra aperta", "più alto, meno bosco", 0.05],
    ["pop", "Società: moltiplicatore della densità", "1 = Europa 1300 (55 ab/km² dove niente frena)", 0.01], ["urbc", "Società: quota urbana per ab/km²", "0,004 = 0,4% della densità", 0.001],
    ["urbcap", "Società: tetto della quota urbana", "0,2 = 20%", 0.05], ["crisi", "Società: fattore di crisi", "1 = nessuna; 0,6 = dopo peste o guerre", 0.05],
    ["low", "Quanto si preferisce il basso", "per villaggi e terra aperta; 0 = non conta", 0.1],
    ["sun", "Quanto si preferisce il versante al sole", "per villaggi e terra aperta; 0 = non conta", 0.1],
    ["home", "Quanto conta il villaggio vicino", "terra aperta entro circa 1 km; 0 = non conta", 0.2],
    ["meadow", "Quota di prato", "parte della terra aperta, nei punti bassi", 0.02], ["rough", "Landa in più dove è freddo o secco", "parte della terra aperta, nei punti alti", 0.05],
    ["clump", "Boschi raccolti", "0 = cella per cella, 1 = contano solo i dintorni", 0.1]
  ];
  $("knobs").innerHTML = KN.map(([k, name, help, step]) =>
    `<label for="k_${k}" title="${help}">${name}</label><input type="number" id="k_${k}" step="${step}" value="${KNOBS[k]}">`).join("");
  // cambiare una manopola vale dalla prossima ricostruzione: il pulsante lo ricorda
  const markDirty = () => { if (st.res) flag($("regen"), "dirty", true); };
  $("knobs").addEventListener("input", markDirty);
  $("kreset").onclick = () => { KN.forEach(([k]) => { $("k_" + k).value = KNOBS[k]; }); markDirty(); };
  // da dove vengono i livelli alti (applySource)
  const sources = [...$("dbgsrc").children], srcUI = () => sources.forEach(b => flag(b, "on", b.dataset.v == st.src)); srcUI();
  sources.forEach(b => b.onclick = () => { st.src = b.dataset.v; applySource(st.res); debugInfo(); srcUI(); legendNew(); redraw(); });
  for (const [id, k] of [["dbgfit", "fit"], ["dbgarm", "yArm"]]) { $(id).value = st[k]; $(id).oninput = e => { st[k] = +e.target.value; redraw(); }; }
  // confronto A/B: cosa cambia sulla mappa pronta quando i livelli alti vengono dai figli
  function debugInfo() {
    const R = st.res, say = t => { $("dbgcmp").textContent = t; };
    if (!R) { say("Serve una mappa ricostruita: il cambio è immediato, senza ricalcolo."); return; }
    if (st.src != "figli") { say("Ogni livello viene dal rilievo della sua area. Passa a «Media dei figli» per vedere quante caselle cambiano."); return; }
    if (!R.cmp.length) { say("Nessuna casella cambia: un'area sola, i livelli alti sono già la somma dei figli."); return; }
    const row = (tag, v) => `<tr>${v.map(t => `<${tag}>${t}</${tag}>`).join("")}</tr>`, pts = v => `${v > 0 ? "+" : ""}${fmt(v, 1)} punti`;
    const cells = c => [c.L, `${fmt(c.n)} di ${fmt(c.of)}`, `${fmt(c.cov)} (${fmt(c.cov / c.n * 100)}%)`, `±${fmt(c.elev, 1)} m`, pts(c.slope)];
    const head = row("th", ["L", "dai figli", "cambiano copertura", "quota", "pendenza"]);
    $("dbgcmp").innerHTML = `<table>${head}${R.cmp.map(c => row("td", cells(c))).join("")}</table>`;
  }

  Object.assign(HM, { KN, openPanel: () => showPanel(true), dropOverlay, setStep, summary, setColor, applyPal, debugInfo });
})();
