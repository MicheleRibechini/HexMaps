// HexMaps: gli sfondi di oggi (OpenStreetMap, Esri...) su un mondo modificato. Le tessere si ritoccano nel browser, una alla volta: il mare nuovo prende
// il colore dell'acqua di quello sfondo; un'isola spostata porta con se' la sua immagine, e dove stava resta mare. Le tessere uguali non si toccano.
(function () {
  "use strict";
  const HM = window.HM, { D } = HM, { world } = HexWorld;
  if (!world) return;
  const { moved, bounds, rise } = world, SIDE = 256, FULL = 1, FADE = 1; // km attorno all'isola: interi, poi in dissolvenza
  const COAST = 8; // m sotto il mare di oggi: fin li' si colora lo stesso, perche' polder e lagune oggi sono terra
  // un riquadro [ovest, sud, est, nord] in pixel del mondo, e la distanza da li' (0 dentro)
  const pixels = ([W, S, E, N], z) => ({ x0: D.lon2px(W, z), x1: D.lon2px(E, z), y0: D.lat2py(N, z), y1: D.lat2py(S, z), km: 2 ** z * SIDE / 40075 / Math.cos((S + N) / 2 * Math.PI / 180) });
  const away = (b, x, y) => Math.hypot(Math.max(b.x0 - x, x - b.x1, 0), Math.max(b.y0 - y, y - b.y1, 0)) / b.km;
  const solid = km => Math.max(0, Math.min(1, 1 + (FULL - km) / FADE));
  const meets = (b, x, y, km) => (x + 1) * SIDE > b.x0 - km * b.km && x * SIDE < b.x1 + km * b.km && (y + 1) * SIDE > b.y0 - km * b.km && y * SIDE < b.y1 + km * b.km;
  const canvas = () => { const c = document.createElement("canvas"); c.width = c.height = SIDE; return c; };
  const load = url => new Promise((yes, no) => { const i = new Image(); i.crossOrigin = ""; i.onload = () => yes(i); i.onerror = () => no(new Error("sfondo non disponibile")); i.src = url; });
  // una maschera: colore rgb, opacita' data da alpha(colonna, riga)
  function mask(rgb, alpha) {
    const c = canvas(), cx = c.getContext("2d"), im = cx.createImageData(SIDE, SIDE);
    for (let r = 0, o = 0; r < SIDE; r++) for (let k = 0; k < SIDE; k++, o += 4) { im.data.set(rgb, o); im.data[o + 3] = 255 * alpha(k, r); }
    cx.putImageData(im, 0, 0); return c;
  }

  const Remade = L.TileLayer.extend({
    address(z, x, y) { const s = this.options.subdomains; return L.Util.template(this._url, { s: s[(x + y) % s.length], z, x, y }); },
    // il colore del mare in questo sfondo: mediana di un pezzo di mare aperto vicino all'isola
    sea() {
      return this._sea = this._sea || (async () => {
        const z = 9, px = D.lon2px(world.openSea[1], z), py = D.lat2py(world.openSea[0], z), at = v => Math.min(SIDE - 16, Math.max(0, Math.floor(v % SIDE) - 8));
        const c = canvas(), cx = c.getContext("2d"); cx.drawImage(await load(this.address(z, Math.floor(px / SIDE), Math.floor(py / SIDE))), 0, 0, SIDE, SIDE);
        const d = cx.getImageData(at(px), at(py), 16, 16).data; return [0, 1, 2].map(k => [...d].filter((_, i) => i % 4 == k).sort((a, b) => a - b)[128]);
      })().catch(e => { this._sea = null; throw e; });
    },
    // il mare che oggi non c'e', in una tessera trasparente: null se non ce n'e'. Oltre lo zoom del rilievo si ingrandisce l'ultima
    async water(z, x, y) {
      const up = Math.max(0, z - world.top), f = 2 ** up, zt = z - up, X = x >> up, Y = y >> up, d = await D.tile(zt, X, Y), sea = D.seaIn(d, zt, X, Y);
      const lake = bounds && pixels(bounds, zt), home = moved && pixels(moved.box, zt); let any = false;
      const fresh = (k, r) => {
        const e = d[r * SIDE + k]; if (rise) return e > -rise - COAST && sea(k, r) ? 1 : 0;
        return e > 0.3 ? !away(lake, X * SIDE + k, Y * SIDE + r) && sea(k, r) ? 1 : 0 : solid(away(home, X * SIDE + k, Y * SIDE + r));
      };
      const m = mask([0, 0, 0], (k, r) => { const a = fresh(k, r); any = any || a > 0; return a; }); if (!any) return null;
      const cx = m.getContext("2d"); cx.globalCompositeOperation = "source-in"; cx.fillStyle = `rgb(${await this.sea()})`; cx.fillRect(0, 0, SIDE, SIDE);
      return to => to.drawImage(m, (x % f) * SIDE / f, (y % f) * SIDE / f, SIDE / f, SIDE / f, 0, 0, SIDE, SIDE);
    },
    // l'isola: le stesse tessere di oggi, prese dov'e' davvero e portate nel posto nuovo
    async island(z, x, y, place) {
      const [ax, ay] = D.source(x * SIDE, y * SIDE, z), k = D.source(x * SIDE + 1, y * SIDE, z)[0] - ax, c = canvas(), cx = c.getContext("2d"), jobs = [];
      for (let v = Math.floor(ay / SIDE); v * SIDE < ay + SIDE * k; v++) for (let u = Math.floor(ax / SIDE); u * SIDE < ax + SIDE * k; u++) jobs.push([u, v]);
      const got = await Promise.all(jobs.map(([u, v]) => load(this.address(z, u, v)).catch(() => null))), at = (v, a) => Math.round((v * SIDE - a) / k);
      jobs.forEach(([u, v], i) => { const X = at(u, ax), Y = at(v, ay); if (got[i]) cx.drawImage(got[i], X, Y, at(u + 1, ax) - X, at(v + 1, ay) - Y); });
      cx.globalCompositeOperation = "destination-in"; cx.drawImage(mask([0, 0, 0], (a, b) => solid(away(place, x * SIDE + a, y * SIDE + b))), 0, 0); return c;
    },
    createTile(co, done) {
      const { x, y, z } = co, place = moved && pixels(moved.now, z), here = moved && meets(place, x, y, FULL + FADE);
      if (!rise && !here && !meets(pixels(bounds, z), x, y, 0) && !meets(pixels(moved.box, z), x, y, FULL + FADE)) return L.TileLayer.prototype.createTile.call(this, co, done);
      const c = canvas(), cx = c.getContext("2d");
      Promise.all([load(this.address(z, x, y)), this.water(z, x, y), here ? this.island(z, x, y, place) : null]).then(([base, water, isle]) => {
        cx.drawImage(base, 0, 0, SIDE, SIDE); if (water) water(cx); if (isle) cx.drawImage(isle, 0, 0); done(null, c);
      }).catch(e => done(e, c));
      return c;
    }
  });
  HM.remade = (url, options) => new Remade(url, options);
})();
