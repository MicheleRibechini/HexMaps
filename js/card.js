// HexMaps: la casella sotto un punto: la riga accanto al mouse e la scheda del clic.
(function () {
  "use strict";
  const HM = window.HM, { H, fmt, esc, st, map, reqRedraw, curLevel, zoneLevel, isWater, partAt, elevOf, settle, COV, USE, TER, PACE, ROADN, openBlock, waysOf } = HM;

  // la casella disegnata sotto un punto, al livello mostrato (null fuori dai dati)
  function cellAt(lat, lng) {
    if (!st.res || st.step != 7) return null;
    const L = curLevel(), [q, r] = H.fromLatLng(L, lat, lng), R = partAt(L, q, r); if (!R) return null;
    const lvd = L < R.Lmin ? openBlock(R, ...H.ancestor(L, q, r, 4), L) : R.lv[L];
    const i = lvd ? lvd.idx.get(H.key(q, r)) : undefined; return i === undefined ? null : { L, h: lvd.hexes[i] };
  }
  // riga accanto al mouse: abitato, copertura, quota
  function hoverText({ L, h }) {
    const e = elevOf(L, h), s = settle(h, L), water = isWater(h), cov = water ? (h.cnt[9] > h.cnt[7] ? 9 : 7) : h.cov;
    return (s ? (s == 2 ? "Città, " : "Villaggio, ") : "") + COV[cov][0] + (e == null || water ? "" : ` · ${fmt(e)} m`);
  }

  const muted = t => `<span class="muted">${t}</span>`, small = t => `<span class="muted small">${t}</span>`;
  const people = h => h.pop ? `~${fmt(h.pop)}${h.town ? " (città)" : ""}` : "nessun centro (case sparse non contate)";
  function river(h) {
    if (!(h.riv >= 10)) return "nessuno";
    const m3 = HexClimate.cubicMetres(h.riv); return `portata media ~${fmt(m3, m3 < 10 ? 1 : 0)} m³/s${h.nav ? ", navigabile" : ""}`;
  }
  // cosa c'e' in una casella: terreno, coperture principali e, dove il motore le ha calcolate, strade, marcia, fiume, abitanti
  function describe({ L, h }) {
    const { Lmin } = partAt(L, h.q, h.r) || st.res, own = L >= Lmin, e = elevOf(L, h), tot = h.n || 1, out = [`<b>${H.id(L, h.q, h.r)}</b> · ${H.lv(L).area}`];
    if (own) out.push(`${muted("Terreno")} <b>${TER[h.ter][0]}</b>, quota media ${fmt(h.elev)} m, pendenza media ${fmt(h.slope)}%`);
    else if (e != null) out.push(`${muted("Terreno")} quota ${fmt(e)} m (dalla casella L${Lmin})`);
    const top = [...h.cnt].map((v, k) => [v / tot, k]).filter(v => v[0] >= 0.03).sort((a, b) => b[0] - a[0]).slice(0, 4);
    const line = ([f, k]) => `<i class="sw" style="background:${COV[k][1]}"></i>${COV[k][0]} ${fmt(f * 100)}% ${muted(`(${USE[k]})`)}`;
    out.push(muted("Copertura"), ...top.map(line)); if (!own) return out.join("<br>");
    out.push(`${muted("Elementi")} ${h.road ? ROADN[h.road] : "nessuno"}`, `Marcia: <b>${PACE[h.pace][0]}</b>`);
    out.push(`Fiume: ${river(h)}`, `Abitanti nei centri: ${people(h)}`);
    if (st.show.ways) out.push(muted("Vie") + " " + (waysOf(L, h).join("<br>") || "come dicono le caselle"));
    if (h.rel) out.push(small("Valori dalla media delle 25 caselle sotto."));
    return out.join("<br>");
  }
  // la scheda: in Ispeziona dice cosa c'e' nella casella; in Ricostruisci (e per un luogo cercato) propone di ricostruire li'
  function info(lat, lng, name) {
    const zone = !!name || HM.modeNow() == "carto", c = zone ? null : cellAt(lat, lng), Lz = zoneLevel(), { area, example } = H.lv(Lz), at = `${lat},${lng}`;
    const out = [c ? describe(c) : `<b>Zona L${Lz}</b> · ${area}<br>${example}`, small(`${fmt(lat, 5)}, ${fmt(lng, 5)}`)];
    if (name) out.unshift(`<b>${esc(name)}</b>`);
    const go = st.res ? "Ricostruisci e scarta la mappa attuale" : `Ricostruisci (L${Lz} · ${area})`;
    const trip = st.trip.pts.length ? "Aggiungi all'itinerario" : "Indicazioni da qui";
    const rebuild = `<button data-rebuild="${at}" title="Ricostruisce la casella L${Lz} centrata su questo punto">${go}</button>`;
    const html = out.join("<br>") + (zone ? rebuild : "") +
      `<button data-trip="${at}" data-name="${esc(name || "")}">${trip}</button>`;
    L.popup({ maxWidth: 280 }).setLatLng([lat, lng]).setContent(html).openOn(map);
    st.pin = { lat, lng, zone }; st.hover = null; HM.updTpl(); reqRedraw();
  }
  // i pulsanti della scheda
  document.addEventListener("click", e => {
    const b = e.target.closest("[data-rebuild],[data-trip]"); if (!b) return;
    const [lat, lng] = (b.dataset.rebuild || b.dataset.trip).split(",").map(Number); map.closePopup();
    if (b.dataset.rebuild) HM.rebuild(lat, lng, zoneLevel());
    else (st.trip.pts.length ? HM.tripAdd : HM.tripStart)(lat, lng, b.dataset.name || undefined);
  });

  Object.assign(HM, { cellAt, hoverText, info });
})();
