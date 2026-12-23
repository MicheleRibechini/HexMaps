// HexMaps: avvio, versione, guida e il livello di Leaflet su cui draw.js dipinge. L'elenco dei moduli e' nel README.
(function () {
  "use strict";
  // una build = una versione: tools/build.py la riporta sugli indirizzi dei file e la controlla nel registro delle versioni e nel tag
  const VERSION = "0.36";
  const HM = window.HM, { H, $, st, map, redraw, startGen, svgText, trip, rebuild, setMode, setL, setStep } = HM;

  // la guida (COME-FUNZIONA.md) e' in js/guide.js, scritto da tools/build.py: si carica alla prima apertura
  $("how").onclick = () => {
    $("howto").showModal(); if (window.HM_GUIDE) return;
    const s = document.createElement("script"), doc = $("howto").querySelector(".doc"); s.src = "js/guide.js?v=" + VERSION;
    s.onload = () => { doc.innerHTML = window.HM_GUIDE; };
    s.onerror = () => { doc.textContent = "Guida non disponibile: apri COME-FUNZIONA.md nel repo."; };
    document.head.appendChild(s);
  };
  $("howclose").onclick = () => $("howto").close();
  $("howto").addEventListener("click", e => { if (e.target == $("howto")) $("howto").close(); });

  // la mappa a esagoni su canvas. Zoom (v0.25): la mappa non si spegne. Durante l'animazione il disegno gia' fatto si ingrandisce insieme allo
  // sfondo; alla fine si ridisegna una volta sola, nello stesso fotogramma
  const EVENTS = { "moveend resize": "_reset", zoomanim: "_anim", zoom: "_follow" };
  const HexCanvas = L.Layer.extend({
    onAdd(m) {
      this._c = L.DomUtil.create("canvas", "hexcanvas leaflet-zoom-animated"); m.getPane("hex").appendChild(this._c);
      for (const e in EVENTS) m.on(e, this[EVENTS[e]], this);
      this._reset();
    },
    onRemove(m) { L.DomUtil.remove(this._c); for (const e in EVENTS) m.off(e, this[EVENTS[e]], this); },
    _anim(e) {
      if (this._ll) L.DomUtil.setTransform(this._c, map._latLngToNewLayerPoint(this._ll, e.zoom, e.center), map.getZoomScale(e.zoom, this._z));
    },
    _follow() { this._anim({ zoom: map.getZoom(), center: map.getCenter() }); },
    _reset(light) { // light === true: cambia solo cio' che sta sopra la mappa (mouse, attesa)
      if (map._animatingZoom) return;
      const s = map.getSize(), dpr = window.devicePixelRatio || 1, c = this._c, x = c.getContext("2d");
      this._ll = map.containerPointToLatLng([0, 0]); this._z = map.getZoom(); L.DomUtil.setPosition(c, map.containerPointToLayerPoint([0, 0]));
      c.width = s.x * dpr; c.height = s.y * dpr; c.style.width = s.x + "px"; c.style.height = s.y + "px";
      x.setTransform(dpr, 0, 0, dpr, 0, 0); HM.draw(x, s, light === true);
    }
  });

  // avvio
  $("ver").textContent = "v" + VERSION; HM.readLink(); HM.hexLayer = new HexCanvas().addTo(map);
  HM.modeUI(); if (!st.sel) HM.welcome();
  HM.applyPal(); HM.setColor("elev"); HM.selInfo(); HM.legend(); redraw();
  if (st.sel) { setTimeout(startGen, 300); HM.updHash(); } // un link con la zona la ricostruisce una volta; poi l'indirizzo torna pulito
  window.__hexmaps = { st, map, setL, setStep, redraw, H, svgText, trip, rebuild, setMode }; // per le prove automatiche e la console
})();
