"""Prova delle prove: `py tests/mutazioni.py`. Mette un errore per volta nel codice (solo nella copia servita al browser, i file non si toccano)
e controlla che la fotografia della zona di Siena L6 cambi (o un'altra zona, se scritta accanto). Un errore non visto dice che manca una prova.
"""
import json, sys

from comune import ROOT, browser, finish
from fotografia import HEX, REF, fp

MUTANTI = [
    ("engine.js", "river: 4.3", "river: 4.6", "soglia dei fiumi"),
    ("engine-land.js", "Math.min(1.6, Math.cbrt(flow[i]))", "1", "umido che segue il clima"),
    ("climate.js", "lapse: 5.5", "lapse: 6.5", "temperatura con la quota"),
    ("engine-people.js", "op[i] ? 0.7 : 1.3", "op[i] ? 0.72 : 1.3", "costo delle strade", "brest L8", (48.39, -4.49, 8)),
    ("engine-people.js", "(cost ? (ci + cost[j]) / 2 : 1)", "(cost ? cost[j] : 1)", "fatica tra due celle"),
    ("engine-people.js", "changed(box) == 0", "true", "percorsi riusati anche se il costo è cambiato"),
    ("engine-land.js", "!(z > 0 && sea >= 18)", "true", "isolotti nella pulizia del rilievo", "brest L8", (48.39, -4.49, 8)),
    ("grid.js", "oq < bk[1]", "oq > bk[1]", "spareggio tra padri"),
    ("area.js", "A.cm, 300, 5000)", "A.cm, 3000, 5000)", "fiumi in entrata", "brest L8", (48.39, -4.49, 8)),
    ("levels.js", ">= 6) Lmin--", ">= 60) Lmin--", "livello più fine"),
    ("detail.js", "w[a] += (1 - tx) * (1 - ty)", "w[a] += 0", "bordi morbidi delle caselle L1"),
]

if __name__ == "__main__":
    refs, missed, only = json.load(open(REF, encoding="utf8")), [], sys.argv[1:]
    with browser() as (b, url, _):
        for f, old, new, what, *where in [("engine.js", "", "", "nessun errore")] + MUTANTI:
            if only and not any(o in what for o in only):
                continue
            zone, at = where or ("siena L6", (43.3188, 11.3308, 6)); ref = refs[zone]["caselle"]
            src = (ROOT / "js" / f).read_text(encoding="utf8")
            if old and src.count(old) != 1:
                print("NO  mutante da aggiornare:", what); missed.append(what); continue
            ctx = b.new_context(viewport={"width": 1500, "height": 950}); pg = ctx.new_page(); pg.route("**/*overpass*/**", lambda r: r.abort())
            if old:
                pg.route(f"**/js/{f}*", lambda r, _q, s=src.replace(old, new): r.fulfill(status=200, content_type="text/javascript; charset=utf-8", body=s))
            pg.goto(url); pg.wait_for_timeout(1200); pg.evaluate("a=>__hexmaps.rebuild(...a)", list(at)); finish(pg, 0)
            same = pg.evaluate("!!__hexmaps.st.res") and fp(pg.evaluate(HEX)) == ref; good = same == (not old)
            print("OK " if good else "NO ", what, ":", "uguale" if same else "visto", flush=True); ctx.close()
            if not good: missed.append(what)
    print("TUTTO OK" if not missed else f"{len(missed)} non visti"); sys.exit(1 if missed else 0)
