// LA SOCIETA' CHE ABITA LA MAPPA (v0.41, rifatta nella v0.43): sette tipi, ognuno con un nome che ne dice il carattere e una riga che lo spiega.
// Un tipo e' un gruppo di valori per le leve del motore (KNOBS: pop, urbc, urbcap, open). In crisi e' una quinta leva, a parte. Cambiando una leva a mano
// il tipo diventa «Su misura». Tutti i valori sono ipotesi da tarare. «Mondo pieno» e' la scelta di partenza e lascia i valori di serie.
(function () {
  "use strict";
  const HM = window.HM, { $, fmt } = HM, CRISIS = 0.6;
  // nome, termine tecnico, spiegazione, valori
  const TYPES = {
    caccia: ["Cacciatori", "Caccia e raccolta, meno di 1 abitante per km²",
      "Prima dei villaggi: piccoli gruppi in movimento, foresta quasi intatta, nessun campo.", { pop: 0.01, urbc: 0, urbcap: 0, open: 0.3 }],
    pastori: ["Nomadi", "Pastorizia nomade, 1-3 abitanti per km²",
      "Steppa eurasiatica, Sahel, altopiani andini: greggi tra pascoli stagionali, quasi niente campi, niente città.",
      { pop: 0.04, urbc: 0, urbcap: 0, open: 0.3 }],
    orto: ["Taglia e brucia", "Orticoltura itinerante, 1-8 abitanti per km²",
      "Amazzonia, Africa centrale, Nuova Guinea: si apre una radura, si coltiva qualche anno, ci si sposta.",
      { pop: 0.08, urbc: 0, urbcap: 0, open: 0.3 }],
    frontiera: ["Pionieri", "Agricoltura di frontiera, 10-20 abitanti per km²",
      "Europa tra il 700 e il 1000: villaggi isolati che dissodano, città poche e piccole, molto bosco.",
      { pop: 0.3, urbc: 0.001, urbcap: 0.05, open: 0.6 }],
    matura: ["Mondo pieno", "Agraria matura, 30-55 abitanti per km²",
      "Europa del Trecento: Toscana, Francia, Germania. Campi, villaggi fitti e qualche città.", { pop: 1, urbc: 0.004, urbcap: 0.2, open: 1 }],
    mercantile: ["Mercanti", "Mercantile urbana, 55-90 abitanti per km²",
      "Fiandre e Italia del nord: città grandi e vicine, commerci, campi intensivi, pochi boschi.", { pop: 1.5, urbc: 0.005, urbcap: 0.35, open: 1.1 }],
    irrigua: ["Dono del fiume", "Agraria irrigua, 100-200 abitanti per km²",
      "Valle del Nilo, delta del Gange, risaie cinesi: acqua portata ai campi, folla e grandi città lungo il corso.",
      { pop: 2, urbc: 0.003, urbcap: 0.15, open: 1.2 }]
  };
  // leva, nome, minimo, massimo, passo, come si legge il valore
  const LEVERS = [
    ["pop", "Abitanti", 0.01, 3, 0.01, v => `fino a ${fmt(v * 55, v < 0.2 ? 1 : 0)} per km²`],
    ["urbc", "Attrazione delle città", 0, 0.01, 0.0005, v => v ? `${fmt(v / 0.004 * 100)}%` : "nessuna"],
    ["urbcap", "Gente in città", 0, 0.5, 0.05, v => v ? `al massimo ${fmt(v * 100)}%` : "nessuna"],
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
    for (const [k, , , , , say] of LEVERS) { const v = +knob(k).value; $("a_" + k).value = v; $("o_" + k).textContent = say(v); }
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
  $("archlev").oninput = e => { const k = e.target.id.slice(2); knob(k).value = e.target.value; fire(k); };
  $("crisi").onclick = () => { knob("crisi").value = +knob("crisi").value < 1 ? 1 : CRISIS; fire("crisi"); };
  $("knobs").addEventListener("input", show); $("kreset").addEventListener("click", show); show();
})();
