// HexMaps: i due pennelli che dipingono le forme di shapes.js. Stessi metodi, spazio diverso:
// px (pixel per casella, decide che cosa si legge), cell (misura della casella), line (spessore minimo), on (in vista?), center, ll, basis, corners
// (posizioni), tex (trama), dots (pallini), fill (riempimento), path (percorso), thr (fiume piu' piccolo da disegnare).
(function () {
  "use strict";
  const HM = window.HM, { H, geo, P, PC, onScreen, pathHex, basis, mpp, dotGroups } = HM;

  // ================================================================ PENNELLO CANVAS (schermo)
  // mg = margine in pixel oltre lo schermo entro cui una casella si disegna
  function canvasMedium(x, mg) {
    const px = L => H.lv(L).dist / mpp();
    const M = {
      px, cell: px,
      line: (v, L) => Math.max(v, Math.min(1.6, Math.max(1, px(L) * .3))), // caselle piccole: la linea non scende sotto 1-1,6 px, altrimenti sparirebbe
      on: (L, h) => onScreen(geo(L, h.q, h.r), mg),
      center: (L, q, r) => { const p = PC(geo(L, q, r)); return [p.x, p.y]; },
      ll: ll => { const p = P(ll); return [p.x, p.y]; },
      basis: (L, q, r) => basis(geo(L, q, r)),
      corners: (L, q, r) => geo(L, q, r).v.map(ll => M.ll(ll)),
      tex(L, hs, T, color) {
        let d = 0; x.beginPath();
        for (const h of hs) {
          const b = basis(geo(L, h.q, h.r)); if (!b) continue;
          d = d || Math.hypot(b[2], b[3]);
          for (const s of T.segs) {
            x.moveTo(b[0] + s[0] * b[2] + s[1] * b[4], b[1] + s[0] * b[3] + s[1] * b[5]);
            x.lineTo(b[0] + s[2] * b[2] + s[3] * b[4], b[1] + s[2] * b[3] + s[3] * b[5]);
          }
        }
        x.lineWidth = Math.max(.5, T.w * d); x.strokeStyle = color; x.lineCap = "round"; x.stroke(); x.lineCap = "butt";
      },
      dots(L, hs) {
        if (px(L) < 3) return;
        const r = Math.max(1, px(L) * 0.3);
        for (const [c, list] of dotGroups(hs)) {
          x.fillStyle = c; x.beginPath();
          for (const h of list) {
            const g = geo(L, h.q, h.r); if (!onScreen(g, mg)) continue;
            const p = PC(g); x.moveTo(p.x + r, p.y); x.arc(p.x, p.y, r, 0, 7);
          }
          x.fill();
        }
      },
      // a gruppi di 500, e sotto i 3 px un quadratino al posto dell'esagono: un tracciato solo con 15.000 caselle minuscole fermava la pagina
      fill(L, hs, color) {
        x.fillStyle = color;
        if (px(L) < 3) {
          const s = Math.max(1, px(L) * 1.08), o = s / 2;
          for (const h of hs) { const p = PC(geo(L, h.q, h.r)); x.fillRect(p.x - o, p.y - o, s, s); }
          return;
        }
        for (let i = 0; i < hs.length; i += 500) {
          x.beginPath(); for (let j = i; j < Math.min(hs.length, i + 500); j++) pathHex(x, geo(L, hs[j].q, hs[j].r));
          x.fill();
        }
      },
      path(cmds, s) {
        x.beginPath();
        for (const c of cmds) switch (c[0]) {
          case "M": x.moveTo(c[1], c[2]); break;
          case "L": x.lineTo(c[1], c[2]); break;
          case "Q": x.quadraticCurveTo(c[1], c[2], c[3], c[4]); break;
          case "O": x.moveTo(c[1] + c[3], c[2]); x.arc(c[1], c[2], c[3], 0, 7); break;
          case "R": x.rect(c[1], c[2], c[3], c[4]); break;
          case "Z": x.closePath();
        }
        if (s.fill) { x.fillStyle = s.fill; x.fill(); }
        if (!s.stroke) return;
        x.lineWidth = s.w; x.strokeStyle = s.stroke; x.lineCap = s.cap || "butt"; x.lineJoin = s.join || "miter";
        x.setLineDash(s.dash || []); x.stroke(); x.setLineDash([]);
      },
      thr(L) { let Lvis = 1; while (Lvis < 10 && px(Lvis) < 10) Lvis++; return 25 * Math.pow(6, Math.max(L, Lvis) - 5); }
    };
    return M;
  }

  // ================================================================ PENNELLO SVG (export): metri della griglia, y verso nord
  // Forme, colori e proporzioni sono quelli dello schermo: le misure sono frazioni della casella. px = 30 e' solo la soglia di leggibilita' (tutto acceso)
  function svgMedium(L, lvd) {
    const dist = H.lv(L).dist, out = [], prec = dist < 4 ? 3 : dist < 40 ? 2 : 1, n = v => String(+v.toFixed(prec));
    let mx = 1e18, Mx = -1e18, my = 1e18, My = -1e18, textures = 0;
    for (const h of lvd.hexes) for (const [a, b] of H.cornersXY(L, h.q, h.r)) {
      mx = Math.min(mx, a); Mx = Math.max(Mx, a); my = Math.min(my, b); My = Math.max(My, b);
    }
    const pad = dist * 0.6, X = a => a - mx + pad, Y = b => My - b + pad, corners = (L2, q, r) => H.cornersXY(L2, q, r).map(([a, b]) => [X(a), Y(b)]);
    const circle = (x, y, r) => `M${n(x + r)} ${n(y)}A${n(r)} ${n(r)} 0 1 0 ${n(x - r)} ${n(y)}A${n(r)} ${n(r)} 0 1 0 ${n(x + r)} ${n(y)}`;
    const cmd = c => c[0] == "Z" ? "Z" : c[0] == "O" ? circle(c[1], c[2], c[3]) :
      c[0] == "R" ? `M${n(c[1])} ${n(c[2])}h${n(c[3])}v${n(c[4])}h${n(-c[3])}Z` : c[0] + c.slice(1).map(n).join(" ");
    const attr = (name, v) => v ? ` ${name}="${v}"` : "";
    return {
      out, n, w: Mx - mx + 2 * pad, hh: My - my + 2 * pad,
      px: () => 30, cell: L2 => H.lv(L2).dist, line: v => v, on: () => true, corners,
      center: (L2, q, r) => { const [a, b] = H.toXY(L2, q, r); return [X(a), Y(b)]; },
      ll: ll => { const [a, b] = H.fwd(ll[0], ll[1]); return [X(a), Y(b)]; },
      basis: (L2, q, r) => { const [a, b] = H.toXY(L2, q, r), d = H.lv(L2).dist; return [X(a), Y(b), d, 0, 0, -d]; },
      // una trama si scrive una volta sola (defs) e ogni casella la richiama: il file resta piccolo
      tex(L2, hs, T, color) {
        const id = "t" + (++textures), d = H.lv(L2).dist, f = v => v.toFixed(4);
        out.push(`<defs><path id="${id}" d="${T.segs.map(s => `M${f(s[0])} ${f(-s[1])}L${f(s[2])} ${f(-s[3])}`).join("")}"/></defs>` +
          `<g fill="none" stroke="${color}" stroke-width="${T.w}" stroke-linecap="round">`);
        for (const h of hs) {
          const [a, b] = H.toXY(L2, h.q, h.r);
          out.push(`<use href="#${id}" transform="translate(${n(X(a))} ${n(Y(b))}) scale(${n(d)})"/>`);
        }
        out.push("</g>");
      },
      dots() { },
      fill(L2, hs, color) {
        for (const h of hs) {
          const d = "M" + corners(L2, h.q, h.r).map(c => n(c[0]) + " " + n(c[1])).join("L") + "Z";
          out.push(`<path d="${d}" fill="${color}"><title>${H.id(L2, h.q, h.r)}</title></path>`);
        }
      },
      path(cmds, s) {
        const stroke = s.stroke ? attr("stroke", s.stroke) + ` stroke-width="${n(s.w)}"` + attr("stroke-linecap", s.cap) + attr("stroke-linejoin", s.join) +
          attr("stroke-dasharray", s.dash && s.dash.map(n).join(" ")) : "";
        out.push(`<path d="${cmds.map(cmd).join("")}" fill="${s.fill || "none"}"${stroke}/>`);
      },
      thr: L2 => 25 * Math.pow(6, L2 - 5)
    };
  }

  Object.assign(HM, { canvasMedium, svgMedium });
})();
