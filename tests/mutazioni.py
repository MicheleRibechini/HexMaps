"""Prova delle prove: `py tests/mutazioni.py`. Mette un errore per volta nel codice (solo nella copia servita al browser, i file non si toccano)
e controlla che la fotografia della zona di Siena L3 cambi. Un errore non visto dice che manca una prova.
"""
import json, sys

from comune import ROOT, browser, finish
from fotografia import HEX, REF, fp

MUTANTI = [
    ("engine.js", "river:4.3", "river:4.6", "soglia dei fiumi"),
    ("engine.js", "if(k[c]>=lk)break;", "if(k[c]>lk)break;", "spareggio nella coda di priorità"),
    ("engine.js", "O.op[i]?0.7:1.3", "O.op[i]?0.72:1.3", "costo delle strade"),
    ("engine.js", "sum[(r1+1)*W1+c1+1]-sum[r0*W1+c1+1]-sum[(r1+1)*W1+c0]+sum[r0*W1+c0]==0", "true", "percorsi riusati anche se il costo è cambiato"),
    ("engine.js", "!(z>0&&sea>=18)", "true", "isolotti nella pulizia del rilievo"),
    ("grid.js", "oq < bk[1]", "oq > bk[1]", "spareggio tra padri"),
    ("data.js", "km2 < 300", "km2 < 3000", "fiumi in entrata"),
    ("generate.js", ">= 6) Lmin--", ">= 60) Lmin--", "livello più fine"),
]

if __name__ == "__main__":
    ref, missed = json.load(open(REF, encoding="utf8"))["siena L3"]["caselle"], []
    with browser() as (b, url, _):
        for f, old, new, what in [("engine.js", "", "", "nessun errore")] + MUTANTI:
            src = (ROOT / "js" / f).read_text(encoding="utf8")
            if old and src.count(old) != 1:
                print("NO  mutante da aggiornare:", what); missed.append(what); continue
            ctx = b.new_context(viewport={"width": 1500, "height": 950}); pg = ctx.new_page(); pg.route("**/*overpass*/**", lambda r: r.abort())
            if old:
                pg.route(f"**/js/{f}*", lambda r, _q, s=src.replace(old, new): r.fulfill(status=200, content_type="text/javascript; charset=utf-8", body=s))
            pg.goto(url); pg.wait_for_timeout(1200); pg.evaluate("__hexmaps.rebuild(43.3188,11.3308,3)"); finish(pg, 0)
            same = pg.evaluate("!!__hexmaps.st.res") and fp(pg.evaluate(HEX)) == ref; good = same == (not old)
            print("OK " if good else "NO ", what, ":", "uguale" if same else "visto", flush=True); ctx.close()
            if not good: missed.append(what)
    print("TUTTO OK" if not missed else f"{len(missed)} non visti"); sys.exit(1 if missed else 0)
