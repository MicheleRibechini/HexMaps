"""Rifare solo la gente (v0.42): la mappa rifatta riprendendo rilievo e fiumi e' uguale, casella per casella, a quella rifatta da zero.

py tests/parziale.py [zone]      zone = parti dei nomi da provare (siena, aosta, brest...); senza, tutte
"""
import sys, time

from comune import browser, finish
from fotografia import ZONE, cells, fp

# le leve della gente, tutte lontane dai valori di serie; poi una della terra, che deve far rifare anche i fiumi
PEOPLE = {"pop": 1.7, "urbc": 0.01, "urbcap": 0.4, "crisi": 0.6, "open": 1.4, "town": 14, "minTown": 1500, "vil": 240, "roads": 1.3, "home": 2, "meadow": 0.3, "rough": 0.3}
SET = "o=>{for(const k in o){const e=document.getElementById('k_'+k);e.value=o[k];e.dispatchEvent(new Event('input',{bubbles:true}))}}"
WATER = """()=>{const S=HM.st.res.S;let h=0;for(const a of [S.stream,S.acc,S.land,S.sea,S.wet])for(let i=0;i<a.length;i++)h=(h*31+a[i]*1000|0);return h}"""


def main():
    bad = 0
    def ok(t, good, more=""):
        nonlocal bad; bad += not good; print("OK " if good else "NO ", t, more, flush=True)
    with browser() as (b, url, _):
        for name, la, lo, L in ZONE:
            if sys.argv[1:] and not any(a in name for a in sys.argv[1:]): continue
            pg = b.new_page(viewport={"width": 1500, "height": 950}); J = pg.evaluate; pg.on("pageerror", lambda e: ok("nessun errore", False, e.stack[:400]))
            pg.route("**/*overpass*/**", lambda r: r.abort()); pg.goto(url); pg.wait_for_timeout(1500); base = J("()=>Object.fromEntries(HM.KN.map(([k])=>[k,+document.getElementById('k_'+k).value]))")
            def make(act):
                t = time.time(); J(act); finish(pg, 900); return round(time.time() - t, 1), "li riprendo" in J("document.getElementById('log').textContent"), J(WATER), fp(cells(pg))
            again = "()=>document.getElementById('regen').click()"
            first = make(f"()=>__hexmaps.rebuild({la},{lo},{L})"); J(SET, PEOPLE); part = make(again)
            J("()=>{HM.st.ground=null}"); full = make(again); J(SET, base); back = make(again)
            ok(f"{name}: la seconda volta riprende la terra", part[1] and back[1] and not first[1] and not full[1], f"prima {first[0]} s, solo gente {part[0]} s, da zero {full[0]} s")
            ok(f"{name}: solo gente = da zero", part[3] == full[3] and part[3] != first[3]); ok(f"{name}: tornando indietro torna la mappa di prima", back[3] == first[3])
            ok(f"{name}: le leve della gente non toccano le acque", first[2] == part[2] == full[2] == back[2])
            J(SET, {"river": 20}); r = make(again); ok(f"{name}: cambiando i fiumi si rifa' anche la terra", not r[1] and r[2] != first[2]); pg.close()
    print("TUTTO OK" if not bad else f"{bad} NO"); return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
