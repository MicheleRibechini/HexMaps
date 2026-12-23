// HexMaps: le classi di copertura e di terreno. Sta da solo perche' serve anche ai Web Worker (piece.js), dove non c'e' la pagina.
(function () {
  "use strict";
  const HM = window.HM = window.HM || {};

  // ---------------------------------------------------------------- modello a strati: TERRENO (quota, pendenza), COPERTURA (cosa c'e' sopra), ELEMENTI
  // nomi in una parola. Mare e acque interne sono un concetto solo (Acqua): il motore li tiene distinti (fiumi, navigazione), la mappa no.
  // La classe 0 esiste solo nel dettaglio fine (edifici OSM) e si chiama Villaggio
  const COV = [
    ["Villaggio", "#6e2a2a"], ["Campo", "#f0d978"], ["Frutteto", "#b98fcb"], ["Prato", "#bfe08a"], ["Landa", "#d8b49c"], ["Bosco", "#2f7a3e"],
    ["Palude", "#7cbfae"], ["Acqua", "#4f8fd6"], ["Roccia", "#b4b4b4"], ["Mare", "#4f8fd6"], ["Ghiaccio", "#8fc8e3"], ["Sabbia", "#d9a95b"]
  ];
  // uso che deriva dalla copertura (solo nella scheda della casella e nei calcoli)
  const USE = [
    "case, botteghe, orti", "grano e altri cereali", "vino, olio, frutta", "fieno e pascolo", "pascolo magro, legna minuta",
    "legna, ghiande e castagne, pascolo in bosco", "canne, pesca, caccia", "pesca, trasporto", "pietra", "pesca, trasporto", "nessuno (valichi d'estate)",
    "pesca, sale, pascolo magro sulle dune"
  ];
  const NC = COV.length, covOf = (S, i) => { const c = S.cls[i]; return c == 7 && S.sea[i] ? 9 : c; }; // l'acqua del motore, divisa in Acqua e Mare
  // terreno dalla pendenza media della casella (ipotesi): pianura < 5%, collina < 15%, montagna < 35%, ripido oltre
  const TER = [["Piano", "#ece6c8", 5], ["Colle", "#cdb98a", 15], ["Monte", "#a27b55", 35], ["Dirupo", "#6b4a35", 1e9]], terOf = sl => TER.findIndex(t => sl < t[2]);
  Object.assign(HM, { H: window.HexGrid, D: window.HexData, COV, USE, NC, covOf, TER, terOf });
})();
