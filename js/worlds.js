// Altre mappe oltre alla Terra di oggi, scelte con ?mappa=<nome> nell'indirizzo. Una mappa cambia il rilievo in uno o due modi:
// - tiles: qualche tessera e' sostituita da quelle in mondi/<nome>/, stesso formato e stessi indirizzi di Terrarium; le altre si scaricano come sempre;
// - rise: il mare sale di tanti metri ovunque. Non servono tessere: a ogni quota si toglie rise, quindi lo zero e' il mare nuovo.
// Il resto (view, base, places, sea, openSea, dry) serve solo a mostrarla.
(function (G) {
  "use strict";
  // tiles: per ogni zoom, terne [x, prima y, ultima y] delle tessere cambiate. lake: quota dell'acqua del mare interno, piatto nel rilievo
  const WORLDS = {
    elysion: {
      name: "Elysion", view: [40.100922, 22.496567, 10], rise: 25, base: "osm", openSea: [39.4, 24.6], places: [], // il centro e' nella conca dell'Olimpo
      // conche sotto la quota nuova ma senza passaggio verso il mare: restano asciutte. Qattara, chott tunisini, mar Morto, Dancalia, Turpan, lago Eyre
      dry: [[25, 28.5, 29.5, 30.6], [5.5, 33.5, 8.4, 34.8], [35.3, 30.4, 35.8, 33.1], [39.8, 13.3, 41.1, 14.8], [87.8, 42.2, 90.6, 43.4], [136, -31.4, 140.6, -26]],
      tiles: []
    },
    ilvameer: {
      name: "Ilvameer (ArPlagenn)", view: [49.45, 9.9, 9], base: "relief", lake: 125,
      places: [["Freikap", 49.4171, 9.9268]], // solo i nomi inventati: gli altri li hanno gia' gli sfondi
      bounds: [9.0, 49.05, 10.45, 50.0], openSea: [42.66, 9.85], // riquadro del mare interno; un punto di mare aperto, per il colore dell'acqua
      // l'isola spostata: il suo riquadro nella Terra di oggi, e un punto (Capoliveri) prima e dopo. La grandezza vera resta uguale
      moved: { box: [10.1, 42.705, 10.44, 42.876], from: [42.7445, 10.379], to: [49.417144, 9.926791] },
      sea: ["Ilvameer", 49.56, 9.56],
      tiles: [
      [0,0,0],
      [1,0,0],
      [2,1,1],
      [4,2,2],
      [8,5,5],
      [16,10,11],
      [33,21,21,33,23,23],
      [67,43,43,67,47,47],
      [134,86,87,135,86,87,135,94,94],
      [268,174,175,269,173,175,270,173,175,270,188,188,271,174,174],
      [537,348,351,538,347,351,539,347,351,540,347,351,540,376,377,541,347,350,541,376,377,542,348,349],
      [1075,696,702,1076,696,702,1077,695,702,1078,695,702,1079,695,703,1080,695,703,1081,694,702,1081,753,754,1082,694,701,1082,753,754,
        1083,694,700,1083,753,754,1084,697,699],
      [2150,1397,1402,2151,1393,1405,2152,1392,1405,2153,1392,1405,2154,1391,1405,2155,1391,1404,2156,1391,1404,2157,1391,1404,2158,1391,
        1405,2159,1391,1406,2160,1391,1406,2161,1390,1405,2162,1389,1405,2162,1507,1509,2163,1388,1405,2163,1507,1509,2164,1388,1403,2164,
        1507,1509,2165,1388,1401,2165,1507,1509,2166,1389,1400,2166,1506,1509,2167,1394,1399,2167,1506,1509,2168,1395,1399],
      [4300,2797,2802,4301,2795,2804,4302,2794,2808,4303,2787,2810,4304,2786,2810,4305,2785,2811,4306,2785,2811,4307,2784,2811,4308,2783,
        2811,4309,2783,2810,4310,2783,2809,4311,2783,2809,4312,2783,2809,4313,2783,2808,4314,2783,2808,4315,2783,2808,4316,2783,2809,4317,
        2782,2810,4318,2782,2811,4319,2782,2812,4320,2782,2812,4321,2782,2812,4322,2782,2811,4323,2780,2811,4324,2779,2810,4325,2778,2810,
        4325,3015,3018,4326,2777,2810,4326,3015,3019,4327,2776,2809,4327,3015,3019,4328,2776,2807,4328,3015,3019,4329,2776,2806,4329,3014,
        3019,4330,2776,2802,4330,3014,3019,4331,2777,2801,4331,3014,3019,4332,2778,2801,4332,3013,3019,4333,2789,2800,4333,3013,3019,4334,
        2789,2799,4334,3013,3019,4335,2790,2799,4336,2791,2798,4337,2792,2797]
      ]
    }
  };
  const id = new URLSearchParams(G.location.search).get("mappa"), world = Object.hasOwn(WORLDS, id) ? { id, ...WORLDS[id] } : null;
  if (world) {
    // da file il browser non lascia leggere le immagini: si prendono dal sito. In un Web Worker l'indirizzo di partenza e' la cartella js/
    const home = G.location.protocol == "file:" ? "https://micheleribechini.github.io/HexMaps/" : new URL(G.document ? "." : "..", G.location.href);
    world.dir = new URL(`mondi/${id}`, home).href;
    const sets = world.tiles.map(t => { const s = new Set(); for (let i = 0; i < t.length; i += 3) for (let y = t[i + 1]; y <= t[i + 2]; y++) s.add(t[i] + "/" + y); return s; });
    world.has = (z, x, y) => !!sets[z] && sets[z].has(x + "/" + y);
    world.top = sets.length ? sets.length - 1 : 15; // oltre questo zoom il rilievo del mondo non c'e': si ingrandisce l'ultimo
  }
  G.HexWorld = { WORLDS, world };
})(typeof window == "undefined" ? self : window);
