// HexMaps: il motore in un Web Worker. La pagina resta viva mentre calcola e il calcolo si puo' annullare. Senza worker (alcuni browser aprendo il
// file in locale) si calcola nella pagina.
(function () {
  "use strict";
  const HM = window.HM;
  // il motore usa d3-delaunay per la rete stradale: il worker lo carica dallo stesso indirizzo della pagina
  const DELAUNAY_SRC = (document.querySelector('script[src*="d3"]') || {}).src || "";
  // cio' che il worker esegue dopo il testo del motore: un messaggio con hydro chiede solo l'idrologia, gli altri il calcolo completo
  function serve() {
    const E = HM_ENGINE();
    onmessage = ({ data }) => {
      try {
        if (data.hydro) postMessage({ S: E.hydroCore(...data.hydro) });
        else {
          const log = t => postMessage({ log: t }), snap = (k, o) => postMessage({ snap: k, o }), live = (k, o) => postMessage({ live: k, o });
          postMessage({ S: E.generate(data.A, data.T, log, snap, live) });
        }
      } catch (err) { postMessage({ err: String(err && err.message || err) }); }
    };
  }
  let url = null;
  function engineWorker() {
    if (!url) {
      const d3 = DELAUNAY_SRC ? `importScripts(${JSON.stringify(DELAUNAY_SRC)});\n` : "";
      url = URL.createObjectURL(new Blob([`${d3}${engineSource()}\n(${serve})();`], { type: "text/javascript" }));
    }
    return new Worker(url);
  }

  // il bacino largo (fiumi da monte): solo l'idrologia. tok.kill la interrompe
  function hydroWorker(dem, w, h, low, noSeed, tok) {
    return new Promise((res, rej) => {
      const inPage = () => res(hydroCore(dem, w, h, low, noSeed));
      let k; try { k = engineWorker(); } catch (e) { inPage(); return; }
      tok.kill = () => { k.terminate(); rej(new Error("annullato")); };
      k.onmessage = e => { k.terminate(); if (e.data.S) res(e.data.S); else rej(new Error(e.data.err)); };
      k.onerror = e => { e.preventDefault(); k.terminate(); inPage(); };
      k.postMessage({ hydro: [dem, w, h, low, noSeed] });
    });
  }
  function runEngine(A, T, onLog, tok, onSnap, onLive) {
    return new Promise((res, rej) => {
      const inPage = () => { try { res(generate(A, T, onLog, onSnap, onLive)); } catch (er) { rej(er); } };
      let w, ok = false; try { w = engineWorker(); } catch (e) { inPage(); return; }
      tok.kill = () => { w.terminate(); rej(new Error("annullato")); };
      w.onmessage = ({ data: d }) => {
        ok = true;
        if (d.live) onLive(d.live, d.o);
        else if (d.snap) onSnap(d.snap, d.o);
        else if (d.log != null) onLog(d.log);
        else { w.terminate(); if (d.err) rej(new Error(d.err)); else res(d.S); }
      };
      w.onerror = e => { e.preventDefault(); w.terminate(); if (!ok) inPage(); else rej(new Error(e.message || "errore nel calcolo")); };
      w.postMessage({ A, T });
    });
  }
  Object.assign(HM, { hydroWorker, runEngine });
})();
