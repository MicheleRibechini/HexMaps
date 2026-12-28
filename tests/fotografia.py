"""Fotografia dei risultati: stesse zone, stesse impronte. Serve a un refactor, che non deve cambiare niente.

py tests/fotografia.py                 confronta le caselle con tests/riferimento.json
py tests/fotografia.py --riferimento   riscrive il riferimento (solo quando le mappe devono cambiare davvero)
py tests/fotografia.py --salva a.json  salva tutte le impronte, anche SVG, pixel, passi, legende e itinerario; due file si confrontano con --diff a.json b.json

Overpass e' bloccato: le sue risposte cambiano nel tempo. Le impronte dei pixel dipendono dai caratteri del PC, quindi valgono solo sullo stesso PC.
"""
import hashlib, json, sys, time

from comune import ROOT, browser, finish

ZONE = [("siena L6", 43.3188, 11.3308, 6), ("livorno L5", 43.55, 10.31, 5), ("aosta L7", 45.74, 7.32, 7), ("brest L8", 48.39, -4.49, 8), ("siena L3", 43.3188, 11.3308, 3)]
REF = ROOT / "tests" / "riferimento.json"
HEX = """()=>JSON.stringify(Object.entries((window.__part||__hexmaps.st.res).lv).map(([L,l])=>[L,l.hexes.map(h=>!window.__part&&HM.st.res.tiles&&h.rel?{...h,...h.rel}:h).map(h=>[h.q,h.r,h.cov,h.ter,h.pace,h.elev,h.slope,h.riv,h.nav,h.road,h.pop||0,!!h.town,h.name||'',[...h.cnt]]),l.roads]))"""
TRIP = """([a,o,L])=>{const s=__hexmaps.st;__hexmaps.setL(Math.max(3,L-2));s.trip.pts=[[0,0],[.004*5**(L-5),.007*5**(L-5)]].map(v=>({ll:[a+v[0],o+v[1]],name:'x'}));__hexmaps.trip();
  const r=JSON.stringify(s.route.legs.map(l=>[l.kind,l.L,l.path,+l.hours.toFixed(6),+l.km.toFixed(6)]));s.trip.pts=[];s.route=null;document.getElementById('tclose').click();return r}"""
PAL = "p=>{const s=document.getElementById('pal');s.value=p;s.dispatchEvent(new Event('change'))}"


def cells(pg):
    """Le caselle della zona, come testo. Da L8 in su: quelle della zona intera prima delle medie dei pezzi, piu' un pezzo intero (quello al centro)."""
    J, out = pg.evaluate, pg.evaluate(HEX)
    if J("!!HM.st.res.tiles"):
        J("()=>{__hexmaps.setL(3);const s=HM.st.sel,c=HM.H.center(s.L,s.q,s.r);HM.fitCell(5,c[0],c[1],false)}")
        pg.wait_for_function("()=>HM.st.res.tiles.partAt(3,0,0)?.fill&&!HM.st.res.waiting", timeout=240000)
        out += J("()=>{window.__part=HM.st.res.tiles.partAt(3,0,0)}") or ""
        out += J(HEX); J("()=>{delete window.__part}")
    return out


def fp(s):
    return hashlib.md5(s.encode()).hexdigest()[:12]


def shoot(full):
    out = {}
    with browser() as (b, url, _):
        pg = b.new_page(viewport={"width": 1500, "height": 950}); J = pg.evaluate
        pg.on("pageerror", lambda e: print("ERRORE", e.stack[:600]))
        pg.route("**/*overpass*/**", lambda r: r.abort())
        pg.goto(url); pg.wait_for_timeout(1500)
        for name, la, lo, L in ZONE:
            t = time.time(); J("([a,o,L])=>__hexmaps.rebuild(a,o,L)", [la, lo, L]); finish(pg, 0); sec = round(time.time() - t, 1); pg.wait_for_timeout(900)
            d = out[name] = {"caselle": fp(cells(pg))}
            if full:
                for pal in ("mono", "attuale", "seppia"):
                    J(PAL, pal)
                    for V in range(3, 11):
                        J("L=>__hexmaps.setL(L)", V); d[f"svg {pal} L{V}"] = fp(J("__hexmaps.svgText().svg"))
                J(PAL, "mono")
                for V in range(1, 11):
                    J("([L,a,o])=>{__hexmaps.setMode('explore');__hexmaps.setL(L);HM.fitCell(Math.min(10,L+1),a,o,false)}", [V, la, lo]); pg.wait_for_timeout(120)
                    d[f"pixel L{V}"] = fp(J("document.querySelector('.hexcanvas').toDataURL()"))
                for k in range(7):
                    d[f"passo {k + 1}"] = fp(J("k=>k<6?HM.rasterStep(k):HM.mapRender()", k))
                for c in ("elev", "cov", "slope", "pace"):
                    d[f"legenda {c}"] = fp(J("c=>{HM.st.color=c;HM.legendNew();return document.getElementById('legend').innerHTML}", c))
                J("()=>{HM.st.color='elev';HM.legendNew()}"); d["itinerario"] = fp(J(TRIP, [la, lo, L]))
            print(f"{name}: {sec} s, {d['caselle']}", flush=True)
    return out


def diff(a, b):
    bad = [f"{z}: {k}" for z in a for k in a[z] if k in b.get(z, {}) and a[z][k] != b[z][k]]
    print("uguali" if not bad else "DIVERSE: " + "; ".join(bad))
    return 1 if bad else 0


if __name__ == "__main__":
    a = sys.argv[1:]
    load = lambda p: json.load(open(p, encoding="utf8"))
    if a[:1] == ["--diff"]:
        sys.exit(diff(load(a[1]), load(a[2])))
    r = shoot(a[:1] == ["--salva"])
    if a:
        with open(REF if a[0] == "--riferimento" else a[1], "w", encoding="utf8", newline="\n") as f:
            json.dump(r, f, indent=1, ensure_ascii=False); f.write("\n")
    else:
        sys.exit(diff(load(REF), r))
