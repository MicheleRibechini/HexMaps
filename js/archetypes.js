// LA SOCIETA' CHE ABITA LA MAPPA (v0.41, rifatta nella v0.43): dieci tipi, ognuno con un nome che ne dice il carattere e una riga che lo spiega.
// Un tipo e' un gruppo di valori per le leve del motore (KNOBS: pop, urbc, urbcap, open). In crisi e' una quinta leva, a parte. Cambiando una leva a mano
// il tipo diventa «Su misura». Tutti i valori sono ipotesi da tarare. «Campi e campanili» e' la scelta di partenza e lascia i valori di serie.
(function () {
  "use strict";
  const HM = window.HM, { $, fmt } = HM, CRISIS = 0.6;
  // in ordine di tempo: nome, termine tecnico, dove e quando, valori. Dal Settecento in poi cambiano solo gente, citta' e terra aperta: niente ferrovie
  const TYPES = {
    caccia: ["Cacciatori", "Caccia e raccolta, meno di 1 abitante per km²",
      "Europa prima dell'agricoltura, fino al 5000 a.C. circa: piccoli gruppi in movimento, foresta quasi intatta.", { pop: 0.01, urbc: 0, urbcap: 0, open: 0.3 }],
    pastori: ["Nomadi", "Pastorizia nomade, 1-3 abitanti per km²",
      "Steppa eurasiatica dal 1000 a.C. all'Ottocento, Sahel: greggi tra pascoli stagionali, quasi niente campi, niente città.",
      { pop: 0.04, urbc: 0, urbcap: 0, open: 0.3 }],
    orto: ["Taglia e brucia", "Orticoltura itinerante, 1-8 abitanti per km²",
      "Amazzonia, Africa centrale e Nuova Guinea fino al Novecento: si apre una radura, si coltiva qualche anno, ci si sposta.",
      { pop: 0.08, urbc: 0, urbcap: 0, open: 0.3 }],
    irrigua: ["Dono del fiume", "Agraria irrigua, 100-200 abitanti per km²",
      "Valle del Nilo dai faraoni all'Ottocento, risaie cinesi dal Mille: acqua portata ai campi, folla e grandi città lungo il corso.",
      { pop: 2, urbc: 0.003, urbcap: 0.15, open: 1.2 }],
    frontiera: ["Pionieri", "Agricoltura di frontiera, 10-20 abitanti per km²",
      "Europa tra il 700 e il 1000: villaggi isolati che dissodano, città poche e piccole, molto bosco.",
      { pop: 0.3, urbc: 0.001, urbcap: 0.05, open: 0.6 }],
    matura: ["Campi e campanili", "Agraria matura, 30-55 abitanti per km²",
      "Toscana, Francia e Germania intorno al 1300, prima della peste: campi ovunque, un villaggio in vista dell'altro, qualche città.",
      { pop: 1, urbc: 0.004, urbcap: 0.2, open: 1 }],
    mercantile: ["Mercanti", "Mercantile urbana, 55-90 abitanti per km²",
      "Fiandre e Italia del nord tra il 1300 e il 1550, Olanda del Seicento: città grandi e vicine, commerci, pochi boschi.",
      { pop: 1.5, urbc: 0.005, urbcap: 0.35, open: 1.1 }],
    lumi: ["Lumi e aratri", "Agraria moderna, 50-80 abitanti per km²",
      "Francia, Inghilterra e Italia del Settecento: campagne piene, boschi ridotti, ancora poca gente in città.",
      { pop: 1.5, urbc: 0.0015, urbcap: 0.2, open: 1.15 }],
    industria: ["Ciminiere", "Industriale, 120-330 abitanti per km²",
      "Inghilterra e Belgio tra il 1850 e il 1900: la gente lascia i campi e tre su quattro vivono in città.",
      { pop: 6, urbc: 0.0045, urbcap: 0.75, open: 1.15 }],
    oggi: ["Città infinita", "Contemporanea, 200-500 abitanti per km²",
      "Paesi Bassi, Ruhr e Pianura Padana dal 1950 a oggi: una città attaccata all'altra, il bosco torna sui terreni difficili.",
      { pop: 9, urbc: 0.0035, urbcap: 0.85, open: 0.9 }]
  };
  // leva, nome, minimo, massimo, passo, come si legge il valore, e per gli abitanti il passaggio tra cursore (0-100) e valore: ogni passo e' una percentuale
  const toPop = x => { const v = 0.01 * 1000 ** (x / 100); return +v.toPrecision(2); }, ofPop = v => 100 * Math.log(v / 0.01) / Math.log(1000);
  const LEVERS = [
    ["pop", "Abitanti", 0, 100, 1, v => `fino a ${fmt(v * 55, v < 0.2 ? 1 : 0)} per km²`, toPop, ofPop],
    ["urbc", "Attrazione delle città", 0, 0.01, 0.0005, v => v ? `${fmt(v / 0.004 * 100)}%` : "nessuna"],
    ["urbcap", "Gente in città", 0, 0.9, 0.05, v => v ? `al massimo ${fmt(v * 100)}%` : "nessuna"],
    ["open", "Terra aperta", 0.1, 1.5, 0.05, v => `${fmt(v * 100)}%`]
  ];
  const knob = k => $("k_" + k), fire = k => knob(k).dispatchEvent(new Event("input", { bubbles: true }));
  const card = (name, tech, text) => `<b>${name}</b><span>${text}</span><small>${tech}</small>`;
  let from = "matura"; // da quale tipo si e' partiti, per dirlo quando le leve sono su misura
  $("archlist").innerHTML = Object.entries(TYPES).map(([k, [n, tech, text]]) => `<button role="radio" data-a="${k}">${card(n, tech, text)}</button>`).join("");
  $("archlev").innerHTML = LEVERS.map(([k, n, lo, hi, step]) =>
    `<label for="a_${k}">${n}<output id="o_${k}"></output></label><input type="range" id="a_${k}" min="${lo}" max="${hi}" step="${step}">`).join("");
  // dalle leve del motore a cio' che si vede: vale anche se si cambiano dal pannello Debug
  function show() {
    for (const [k, , , , , say, , of] of LEVERS) { const v = +knob(k).value; $("a_" + k).value = of ? of(v) : v; $("o_" + k).textContent = say(v); }
    const hit = Object.keys(TYPES).find(t => LEVERS.every(([k]) => Math.abs(TYPES[t][3][k] - knob(k).value) < 1e-9)); if (hit) from = hit;
    const [name, tech, text] = TYPES[from], hard = +knob("crisi").value < 1;
    $("archnow").innerHTML = hit ? card(name, tech, text) : card("Su misura", "Leve regolate a mano", `Partita da ${name}.`);
    for (const b of $("archlist").children) b.setAttribute("aria-checked", b.dataset.a == hit);
    $("crisi").setAttribute("aria-checked", hard); $("soc").classList.toggle("hard", hard);
  }
  $("archlist").onclick = e => {
    const b = e.target.closest("button"); if (!b) return;
    for (const [k] of LEVERS) knob(k).value = TYPES[b.dataset.a][3][k];
    fire("pop"); $("arch").open = false; $("archnow").focus();
  };
  $("archlev").oninput = e => { const k = e.target.id.slice(2), to = LEVERS.find(l => l[0] == k)[6]; knob(k).value = to ? to(+e.target.value) : e.target.value; fire(k); };
  $("crisi").onclick = () => { knob("crisi").value = +knob("crisi").value < 1 ? 1 : CRISIS; fire("crisi"); };
  $("knobs").addEventListener("input", show); $("kreset").addEventListener("click", show); show();
})();
