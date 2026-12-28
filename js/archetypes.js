// Archetipi societali (proposta v0.41, prova): un preset di leve del motore, scelto da un solo menu, sempre modificabile a mano.
// Le leve sono le manopole di KNOBS (pop, urbc, urbcap, open, crisi): il menu le scrive, e se le cambi a mano l'archetipo diventa «Personalizzata».
// Tutti i valori sono ipotesi da tarare (vedi HEXMAPS-ARCHETIPI-SOCIETA nel vault). L'archetipo predefinito ridà le mappe di oggi.
(function (G) {
  "use strict";
  const $ = id => document.getElementById(id);
  const LEVERS = [["pop", "Densità (× 55 ab/km²)", 0.01], ["urbc", "Quota urbana (per ab/km²)", 0.001], ["urbcap", "Tetto quota urbana", 0.05], ["open", "Terra aperta (×)", 0.05]];
  const ARCH = {
    caccia: { n: "Cacciatori-raccoglitori", note: "Preagricola: 0,1-1 ab/km². Quasi niente terra aperta.", v: { pop: 0.01, urbc: 0, urbcap: 0, open: 0.3 } },
    orto: { n: "Orticoltura itinerante (taglia e brucia)", note: "1-8 ab/km² (Boserup 1965).", v: { pop: 0.08, urbc: 0, urbcap: 0, open: 0.3 } },
    pastori: { n: "Pastorale nomade", note: "1-3 ab/km². Non ancora legata all'aridità: oggi conta solo la densità.", v: { pop: 0.04, urbc: 0, urbcap: 0, open: 0.3 } },
    frontiera: { n: "Agricoltura di frontiera (alto medioevo, ~800-1000)", note: "10-20 ab/km².", v: { pop: 0.3, urbc: 0.001, urbcap: 0.05, open: 0.6 } },
    matura: { n: "Agraria matura (Europa, ~1300)", note: "Il valore di oggi: 30-55 ab/km².", v: { pop: 1, urbc: 0.004, urbcap: 0.2, open: 1 } },
    irrigua: { n: "Agraria irrigua intensiva (piane fluviali, risaia)", note: "100-200 ab/km². La piana irrigata resta già raddoppiata dal motore: μ = 2 evita di contarla due volte.", v: { pop: 2, urbc: 0.003, urbcap: 0.15, open: 1.2 } },
    mercantile: { n: "Mercantile-urbana (Fiandre, Italia centro-nord)", note: "55-90 ab/km², fino al 35% in città.", v: { pop: 1.5, urbc: 0.005, urbcap: 0.35, open: 1.1 } }
  };
  const EX = {
 "caccia": "Esempio: gruppi di cacciatori e raccoglitori in una foresta temperata, molto prima dei villaggi. Poche migliaia di persone su una regione intera; nessun campo, nessuna città.",
 "orto": "Esempio: comunità che bruciano un pezzo di foresta, coltivano per qualche anno e si spostano (Amazzonia, Africa centrale, Nuova Guinea). Piccoli villaggi sparsi, molto bosco.",
 "pastori": "Esempio: pastori nomadi che seguono le greggi tra pascoli stagionali (steppa eurasiatica, Sahel, altopiani andini). Quasi niente campi e niente città stabili.",
 "frontiera": "Esempio: l'Europa dopo il crollo dell'impero, tra il 700 e il 1000: villaggi isolati e disboscamento ai margini, poche città piccole, molto bosco ancora.",
 "matura": "Esempio: Toscana, Francia e Germania intorno al 1300, con campi, villaggi fitti e qualche città. È la scelta di partenza e dà le mappe di prima.",
 "irrigua": "Esempio: la piana del Nilo, il delta del Gange, la Cina delle risaie: più gente per km² grazie all'acqua portata dal fiume, campi ovunque e città grandi lungo il corso.",
 "mercantile": "Esempio: Fiandre e Italia del nord nel Tre-Quattrocento, o l'Olanda del Seicento: città grandi e fitte, commerci, campi intensivi attorno e pochi boschi."
};
  const box = $("soc"); if (!box) return;
  $("arch").innerHTML = Object.entries(ARCH).map(([k, a]) => `<option value="${k}">${a.n}</option>`).join("") + '<option value="custom">Personalizzata</option>';
  $("archlev").innerHTML = LEVERS.map(([k, name, step]) => `<label for="a_${k}">${name}</label><input type="number" id="a_${k}" step="${step}">`).join("");
  const knob = k => $("k_" + k), same = (a, b) => Math.abs(a - b) < 1e-9;
  const fire = el => el.dispatchEvent(new Event("input", { bubbles: true }));
  function show() { // dalle manopole del motore ai controlli visibili
    LEVERS.forEach(([k]) => { $("a_" + k).value = knob(k).value; });
    $("crisi").checked = +knob("crisi").value < 1;
    const cur = Object.fromEntries(LEVERS.map(([k]) => [k, +knob(k).value]));
    const hit = Object.entries(ARCH).find(([, a]) => LEVERS.every(([k]) => same(a.v[k], cur[k])));
    $("arch").value = hit ? hit[0] : "custom";
    $("archnote").textContent = hit ? ARCH[hit[0]].note : "Valori scelti a mano.";
    $("archex").textContent = hit ? EX[hit[0]] : "Parti da un archetipo vicino e cambia i numeri nelle leve qui sotto.";
  }
  function pick(key) { // dal menu alle manopole
    if (key == "custom") return;
    LEVERS.forEach(([k]) => { knob(k).value = ARCH[key].v[k]; });
    fire(knob("pop")); show();
  }
  $("arch").onchange = e => pick(e.target.value);
  $("archlev").addEventListener("input", e => { const k = e.target.id.slice(2); knob(k).value = e.target.value; fire(knob(k)); show(); });
  $("crisi").onchange = e => { knob("crisi").value = e.target.checked ? 0.6 : 1; fire(knob("crisi")); show(); };
  $("knobs").addEventListener("input", show); // anche dal pannello Debug
  $("archreset").onclick = () => { $("arch").value = "matura"; pick("matura"); knob("crisi").value = 1; fire(knob("crisi")); show(); };
  pick("matura"); show();
  G.HexArch = { ARCH };
})(window);
