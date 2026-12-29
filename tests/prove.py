"""Prove automatiche: `py tests/prove.py`. Griglia, motore, uso da PC, telefono, accessibilità, servizi spenti, zone estreme, apertura da file. Circa cinque minuti;
`py tests/prove.py pezzi intera` ne lancia solo alcune (pc telefono accesso guasti forme intera pezzi estremi file mondi).

Ogni riga e' OK o NO; se c'e' un NO o un errore della pagina, esce con errore. Le immagini vanno in una cartella temporanea (la stampa alla fine).
"""
import base64, math, json, sys

from comune import OUT, ROOT, SIENA, browser, finish

bad = []


def ok(name, v, note=""):
    print("OK " if v else "NO ", name, note, flush=True)
    if not v:
        bad.append(name)


def page(ctx, url, wait=1500):
    pg = ctx.new_page(); pg.on("pageerror", lambda e: ok("errore della pagina: " + e.stack[:300], False)); pg.goto(url); pg.wait_for_timeout(wait)
    return pg


GRID = """()=>{const H=HexGrid,out={};H.setOrigin(43.3188,11.3308);
  out['25 figli, tutti con il padre giusto']=[[0,0],[7,-3],[-12,5]].every(([q,r])=>{const c=H.children(q,r);return c.length==25&&c.every(([a,b])=>{const p=H.parent(a,b);return p[0]==q&&p[1]==r})});
  let n=0;const seen=new Set();for(const [q,r] of H.descendants(7,0,0,4)){n++;seen.add(H.key(q,r))}out['15.625 discendenti, nessuno doppio']=n==15625&&seen.size==15625;
  out['antenato di ogni discendente']=H.descendants(6,2,-1,4).every(([q,r])=>{const a=H.ancestor(4,q,r,6);return a[0]==2&&a[1]==-1});
  out['centro e ritorno, tutti i livelli']=H.LEVELS.every(({L})=>[[0,0],[1,2],[-3,1]].every(([q,r])=>{if(L==10&&(q||r))return true;const c=H.center(L,q,r),b=H.fromLatLng(L,c[0],c[1]);return b[0]==q&&b[1]==r}));
  out['ogni livello 25 volte il precedente']=H.LEVELS.every((l,i,a)=>!i||Math.abs(l.areaM2/a[i-1].areaM2-25)<1e-9);return out}"""
ENGINE = """()=>{const E=HM_ENGINE(),out={},h=new E.Heap(4),v=[];let s=7;for(let i=0;i<3000;i++){s=(s*16807)%2147483647;h.push(s%500,i)}let last=-1,good=true;while(h.size){const i=h.pop();if(h.lastKey<last)good=false;last=h.lastKey;v.push(i)}
  out['coda di priorità in ordine, niente perso']=good&&new Set(v).size==3000;return out}"""


def desktop(b, url):
    ctx = b.new_context(viewport={"width": 1500, "height": 950}, accept_downloads=True); pg = page(ctx, url); J = pg.evaluate
    st = lambda k: J("__hexmaps.st." + k); mode = lambda: st("mode"); popup = lambda: J("document.querySelector('.leaflet-popup')?.innerText||''")
    key = pg.keyboard.press; shot = lambda n: pg.screenshot(path=OUT / f"{n}.png")
    for r in (J(GRID), J(ENGINE)):
        for k, v in r.items(): ok(k, v)
    J("location.reload()"); pg.wait_for_timeout(1500)
    # modalita'
    ok("parte in Esplora", mode() == "explore"); pg.mouse.move(800, 500); pg.wait_for_timeout(150); ok("Esplora: niente sagoma", not st("tpl"))
    pg.mouse.click(800, 500); pg.wait_for_timeout(200); ok("Esplora: clic niente", not popup())
    pg.mouse.dblclick(800, 500); pg.wait_for_timeout(300); ok("Esplora: doppio clic niente", not J("!!__hexmaps.st.gen"))
    key("3"); ok("Ispeziona senza mappa rifiutata", mode() == "explore" and not J("document.getElementById('modehint').hidden"))
    pg.click("#paneltab"); pg.wait_for_timeout(500); pg.click("#go"); ok("«Scegli la zona» apre Ricostruisci", mode() == "carto")
    J("__hexmaps.map.setView([43.32,11.33],12,{animate:false});__hexmaps.setL(5)"); pg.mouse.move(900, 500); pg.wait_for_timeout(200); ok("Ricostruisci: sagoma", J("!!__hexmaps.st.tpl"))
    pg.keyboard.down("Space"); pg.wait_for_timeout(100); ok("barra spaziatrice: mano", J("document.body.classList.contains('m-explore')&&!__hexmaps.st.tpl")); c0 = J("__hexmaps.map.getCenter().lat")
    pg.mouse.down(); pg.mouse.move(900, 600, steps=5); pg.mouse.up(); pg.keyboard.up("Space"); pg.wait_for_timeout(300)
    ok("trascinata, poi torna Ricostruisci", J("__hexmaps.map.getCenter().lat") != c0 and J("document.body.classList.contains('m-carto')"))
    pg.mouse.click(900, 500); pg.wait_for_timeout(400); ok("Ricostruisci: scheda col pulsante", "Ricostruisci (L5" in popup())
    key("Escape"); pg.wait_for_timeout(300); ok("Esc toglie la sagoma", mode() == "carto" and not J("!!__hexmaps.st.pin")); key("Escape"); ok("Esc di nuovo: Esplora", mode() == "explore")
    # calcolo e ispezione
    key("2"); pg.wait_for_timeout(300); pg.mouse.dblclick(900, 500); pg.wait_for_timeout(300); ok("doppio clic calcola", J("!!__hexmaps.st.gen")); finish(pg)
    ok("la mappa ha la larghezza vera, col pannello aperto", J("__hexmaps.map.getSize().x==document.getElementById('map').clientWidth&&Math.abs(document.querySelector('.hexcanvas').clientWidth-__hexmaps.map.getSize().x)<1"))
    ok("a fine calcolo Ispeziona, zona L5", mode() == "inspect" and st("sel.L") == 5)
    pg.mouse.move(850, 520); pg.wait_for_timeout(300); ok("casella sotto il mouse", J("!!(__hexmaps.st.hover&&__hexmaps.st.hover.text)"), J("__hexmaps.st.hover&&__hexmaps.st.hover.text") or ""); shot("ispeziona")
    pg.mouse.click(850, 520); pg.wait_for_timeout(400); ok("Ispeziona: scheda della casella", "Copertura" in popup() and "Ricostruisci" not in popup())
    key("Escape")
    for z in (0, -2, 3):  # da ogni zoom, in ogni modalità: colorato = se lo scegli si vede
        J("z=>__hexmaps.map.setZoom(__hexmaps.map.getZoom()+z,{animate:false})", z); pg.wait_for_timeout(200); bad = J(SCALE); ok(f"scala dei livelli, zoom {z:+d}: colorati quelli che si vedono, in ogni modalità", not bad, "; ".join(bad)[:200])
    J("()=>{__hexmaps.map.setZoom(__hexmaps.map.getZoom()-1,{animate:false});__hexmaps.setL(3)}"); key("1"); pg.mouse.move(900, 500); seq = []; pg.keyboard.down("Alt")
    for _ in range(3): pg.mouse.wheel(0, 120); pg.wait_for_timeout(220); seq.append(mode())
    pg.keyboard.up("Alt"); ok("Alt + rotella cambia modalità", seq == ["carto", "inspect", "explore"], str(seq))
    for w in (1500, 1280, 1100, 900):
        pg.set_viewport_size({"width": w, "height": 950}); pg.wait_for_timeout(450); ok(f"modalità al centro in basso, legenda accanto ({w} px)", J(APART))
    shot("stretta"); pg.set_viewport_size({"width": 1500, "height": 950}); pg.wait_for_timeout(450); J("()=>{__hexmaps.setL(3);HM.fitCell(5,...__hexmaps.H.origin(),false)}")
    key("2"); pg.wait_for_timeout(400); pg.mouse.click(850, 520); pg.wait_for_timeout(400); ok("avviso: scarta la mappa attuale", "scarta la mappa attuale" in popup()); key("Escape"); key("3"); pg.wait_for_timeout(400)  # la scheda sfuma: finché c'è, prende lei il mouse
    # trascinare = mano, in ogni modalita'
    for m in ("2", "3"):
        key(m); pg.mouse.move(900, 500); pg.wait_for_timeout(150); c0 = J("__hexmaps.map.getCenter().lng"); pg.mouse.down(); pg.mouse.move(800, 520, steps=6); pg.wait_for_timeout(60); hand = J("document.body.classList.contains('m-explore')&&!__hexmaps.st.tpl&&!__hexmaps.st.hover")
        pg.mouse.up(); pg.wait_for_timeout(250); ok(f"modalità {m}: trascinare è la mano, senza schede", hand and c0 != J("__hexmaps.map.getCenter().lng") and not popup())
    # zoom senza spegnere la mappa
    J("""()=>{const m=__hexmaps.map,c=document.querySelector('.hexcanvas');window.__f=[];const tick=()=>{__f.push([getComputedStyle(c).display,m._animatingZoom?1:0]);window.__r=requestAnimationFrame(tick)};tick()}""")
    for _ in range(3): pg.mouse.wheel(0, -240); pg.wait_for_timeout(120)
    pg.wait_for_timeout(900); f = J("(cancelAnimationFrame(__r),__f)"); ok("mappa accesa durante lo zoom", any(x[1] for x in f) and all(x[0] != "none" for x in f))
    # livelli, colori, Debug, legenda, guida
    ms = J("""()=>{const o=[];for(let L=1;L<=5;L++){__hexmaps.setL(L);HM.fitCell(Math.min(10,L+2),...__hexmaps.H.origin(),false);const t=performance.now();HM.redraw();o.push(Math.round(performance.now()-t))}return o}"""); ok("ridisegno sotto 150 ms a ogni livello", max(ms) < 150, str(ms))
    for p in ("attuale", "classica", "seppia", "mono"):
        J("p=>{const s=document.getElementById('pal');s.value=p;s.dispatchEvent(new Event('change'));__hexmaps.setL(6);HM.fitCell(7,...__hexmaps.H.origin(),false)}", p); pg.wait_for_timeout(500); shot("colori-" + p)
    ok("niente curve di livello", J("!document.querySelector('[data-k=contour]')&&!document.getElementById('dbgshade')"))
    leg = [];
    for c in ("cov", "slope", "pace", "elev"):
        J("c=>document.querySelector(`[data-c=${c}]`).click()", c); pg.wait_for_timeout(100); leg.append(J("document.getElementById('legend').innerText")); shot("vista-" + c)
    ok("la legenda segue il colore", len(set(leg)) == 4)
    pg.click("#dbgbtn"); pg.wait_for_timeout(300); a = J("document.getElementById('dbgcmp').textContent"); pg.click("#dbgsrc [data-v=rilievo]"); pg.wait_for_timeout(300); c = J("document.getElementById('dbgcmp').textContent"); pg.click("#dbgsrc [data-v=figli]"); pg.wait_for_timeout(300)
    ok("Debug: livelli dai figli o dal rilievo", a != c and J("document.getElementById('dbgcmp').textContent") == a); shot("debug"); pg.click("#dbgclose")
    J("document.getElementById('how').click()"); pg.wait_for_timeout(600); ok("la guida si carica", J("document.querySelectorAll('#howto h2').length") > 3); shot("guida"); J("document.getElementById('howclose').click()")
    for i in range(8): J("i=>__hexmaps.setStep(i)", i)
    ok("gli otto passi si aprono", st("step") == 7)
    # societa' in ordine di gente
    pops = J("[...document.querySelectorAll('#archlist button')].map(b=>{b.click();return+document.getElementById('k_pop').value})")
    J("document.querySelector('#archlist [data-a=matura]').click()"); ok("società dalla meno alla più fitta", len(pops) == 10 and pops == sorted(pops), str(pops))
    # viaggio
    J("()=>{const s=__hexmaps.st,h=s.res.lv[3].hexes.filter(h=>h.pace!='ostacolo');__hexmaps.setL(3);s.trip.pts=[h[0],h[h.length-1]].map(h=>({ll:__hexmaps.H.center(3,h.q,h.r),name:'x'}));__hexmaps.trip()}"); pg.wait_for_timeout(200)
    ok("percorso sulle caselle", J("__hexmaps.st.route.legs[0].kind") == "storica" and J("__hexmaps.st.route.legs[0].hours") > 0, J("document.getElementById('routeinfo').innerText").replace("\n", " ")[:90]); shot("viaggio"); J("document.getElementById('tclose').click()")
    # esportazioni
    J("()=>{__hexmaps.setL(3);HM.fitCell(5,...__hexmaps.H.origin(),false)}"); pg.wait_for_timeout(1500)
    for i, end in (("exsvg", b"</svg>"), ("exshot", b"\x82"), ("exmap", b"\x82"), ("export", b"}")):
        try:
            with pg.expect_download(timeout=20000) as d: pg.click("#" + i)
        except Exception: ok("scarica " + i, False, J("document.getElementById('log').textContent").strip()[-200:]); continue
        f = OUT / d.value.suggested_filename; d.value.save_as(f); ok("scarica " + f.name, f.read_bytes().rstrip().endswith(end))
    s, m = (J(PIXELS, "data:image/png;base64," + base64.b64encode(next(OUT.glob(f"*-{k}.png")).read_bytes()).decode()) for k in ("schermata", "mappa"))
    ok("schermata: tutta la finestra, sfondo compreso", s["full"] == 1 and s["w"] == 2 * J("__hexmaps.map.getSize().x"), str(s))
    side = [m[k] for k in "lrtb"]; ok("solo mappa: trasparente, centrata, senza spazio perso", .5 < m["full"] < .95 and max(m["w"], m["h"]) == 3000 and max(side) - min(side) < 25 and max(side) < 120, str(m))
    # cambio di modalita' e annullamento durante il calcolo
    J("__hexmaps.rebuild(43.32,11.33,5)"); pg.wait_for_timeout(500); key("1"); finish(pg); ok("scelta durante il calcolo rispettata", mode() == "explore")
    J("__hexmaps.rebuild(43.32,11.33,8)"); pg.wait_for_timeout(1500); pg.click("#go"); pg.wait_for_timeout(500); ok("Annulla ferma il calcolo", not J("!!__hexmaps.st.gen"))
    # ricerca (risposta finta: i nomi vengono da fuori e non devono diventare codice)
    pg.route("**/nominatim.openstreetmap.org/**", lambda r: r.fulfill(status=200, content_type="application/json", headers={"Access-Control-Allow-Origin": "*"}, body=json.dumps([{"lat": "43.3", "lon": "11.3", "name": "<img src=x onerror=window.__xss=1>", "display_name": "Prova, <b>Siena</b>, Italia", "boundingbox": ["43.2", "43.4", "11.2", "11.4"]}])))
    pg.fill("#search", "prova"); pg.wait_for_timeout(900); ok("ricerca: un risultato, testo e non codice", J("document.querySelectorAll('#results .sr').length==1&&!document.querySelector('#results img,#results b')"))
    pg.keyboard.press("Tab"); ok("ricerca: ai risultati si arriva da tastiera", J("document.activeElement.className=='sr'"))
    if J("document.activeElement.className=='sr'"): pg.keyboard.press("Enter")
    else: pg.click("#results .sr")
    pg.wait_for_timeout(700); ok("il luogo scelto apre la sua scheda", "<img" in popup() and not J("window.__xss")); ctx.close()


WAYS = """()=>{const W=HM.waysOf,out=[0,0,0];for(const [L,l] of Object.entries(HM.st.res.lv))if(L<HM.st.res.Lsel)for(const h of l.hexes.slice(0,2000)){
  const hard=(h.cnt[5]+h.cnt[7]+h.cnt[8])/(h.n||1);out[0]+=6;for(const t of W(+L,h)){out[1]++;if(t.startsWith('Sbarrata')&&hard>=.5)out[2]++}}return out}"""
SCALE = """()=>{const M=__hexmaps,out=[];for(const m of ['explore','carto','inspect']){HM.setMode(m);const [lo,hi]=HM.shownLevels();for(let l=1;l<=10;l++){M.setL(l);HM.redraw();
const b=document.querySelector(`#levels [data-l="${l}"]`),has=b.classList.contains('has'),sees=HM.curLevel()==l;if(has!=sees||has!=(l>=lo&&l<=hi))out.push(m+' L'+l+' colorato '+has+' visto '+sees)}}return out}"""
APART = """()=>{const q=s=>document.querySelector(s).getBoundingClientRect(),a=q('#modes'),b=q('#legend'),m=q('#map');return Math.abs((a.left+a.right-m.left-m.right)/2)<2&&(b.right<=a.left||b.bottom<=a.top||b.left>=a.right)}"""
PIXELS = """async u=>{const i=new Image();i.src=u;await i.decode();const c=document.createElement('canvas');c.width=i.width;c.height=i.height;const x=c.getContext('2d');x.drawImage(i,0,0);const p=x.getImageData(0,0,c.width,c.height).data,w=c.width,h=c.height;
let l=w,r=-1,t=h,b=-1,n=0;for(let y=0;y<h;y++)for(let k=0;k<w;k++)if(p[(y*w+k)*4+3]){n++;l=Math.min(l,k);r=Math.max(r,k);t=Math.min(t,y);b=y}return {w,h,full:n/(w*h),l,r:w-1-r,t,b:h-1-b}}"""


def phone(b, url, p):
    d = dict(p.devices["Pixel 7"]); d.pop("default_browser_type", None); ctx = b.new_context(**d); la, lo = SIENA; f = lambda a, c: {"lat": la + a, "lon": lo + c}
    ways = [("landuse", "forest", [f(-.0008, -.001), f(-.0008, 0), f(.0008, 0), f(.0008, -.001), f(-.0008, -.001)]), ("natural", "water", [f(0, .0002), f(0, .0008), f(.0006, .0008), f(.0006, .0002), f(0, .0002)]), ("highway", "track", [f(-.001, -.001), f(.001, .001)])]
    body = json.dumps({"elements": [{"type": "way", "id": i, "tags": {k: v}, "geometry": g} for i, (k, v, g) in enumerate(ways)]})
    ctx.route("**/api/interpreter**", lambda r: r.fulfill(status=200, content_type="application/json", headers={"Access-Control-Allow-Origin": "*"}, body=body))
    pg = page(ctx, url, 2000); J = pg.evaluate; J("__hexmaps.map.setView([43.3188,11.3308],13,{animate:false})"); pg.tap("#modes [data-m=carto]"); pg.wait_for_timeout(400); ok("telefono: Ricostruisci con sagoma", J("!!__hexmaps.st.tpl"))
    J("__hexmaps.setL(5)"); pg.touchscreen.tap(200, 500); pg.wait_for_timeout(600); ok("telefono: tocco apre la scheda", "Ricostruisci" in J("document.querySelector('.leaflet-popup')?.innerText||''")); pg.screenshot(path=OUT / "telefono-scheda.png")
    J("__hexmaps.rebuild(43.3188,11.3308,5)"); finish(pg); pg.screenshot(path=OUT / "telefono.png")
    ok("telefono: legenda, livelli e fonti non si coprono", J("()=>{const r=['#legend','#ladder','#modes','.leaflet-control-attribution','#panel'].map(s=>document.querySelector(s).getBoundingClientRect());return r.every((a,i)=>!i||r[i-1].bottom<=a.top+1)}"))
    cov = J("()=>{const R=__hexmaps.st.res,b=R.fill.blocks.values().next().value;return R.fill.osm?[...new Set(HM.openBlock(R,0,0,1).hexes.map(h=>h.cov))]:[]}"); ok("dettaglio L1 da OpenStreetMap: bosco e acqua (forme finte)", len(cov) > 2, str(cov))
    J("()=>{__hexmaps.map.closePopup();__hexmaps.setL(1);HM.fitCell(3,43.3188,11.3308,false)}"); pg.wait_for_timeout(800); pg.screenshot(path=OUT / "telefono-L1.png"); ctx.close()


HEALTH = """()=>{const R=__hexmaps.st.res;if(!R)return 'nessuna mappa';for(const L in R.lv)for(const h of R.lv[L].hexes){if(h.n>0&&!isFinite(h.elev))return 'quota non valida a L'+L;if(!(h.cov>=0&&h.cov<12))return 'copertura non valida a L'+L}const z=__hexmaps.st.sel.L,top=z==1?10:Math.max(z,R.Lmin);return R.Lsel!=top?'livello più alto L'+R.Lsel:!R.fill&&!R.tiles?'senza L1':''}"""
LAST = "document.getElementById('log').textContent.trim().split('\\n').pop()"


def extremes(b, url):
    """Zone dove le regole non sono pensate per funzionare bene, ma l'app non deve rompersi."""
    ctx = b.new_context(viewport={"width": 1500, "height": 950}); pg = page(ctx, url); J = pg.evaluate
    for name, la, lo, L in (("oceano", 30, -40, 6), ("antimeridiano", -16.8, 179.98, 6), ("Svalbard", 78.2, 15.6, 6), ("Antartide", -78, 160, 6), ("mar Morto", 31.5, 35.45, 6), ("equatore", -.2, -78.5, 7), ("zona L1", *SIENA, 1), ("zona L10", *SIENA, 10)):
        J("()=>{__hexmaps.st.res=null}"); J("([a,o,L])=>__hexmaps.rebuild(a,o,L)", [la, lo, L]); finish(pg, 0); why = J(HEALTH); ok("zona estrema: " + name, not why, why and why + " · " + J(LAST))
    COVAT = "([a,o,L])=>{const H=HM.H,[q,r]=H.fromLatLng(L,a,o),h=__hexmaps.st.res.lv[L].hexes.find(x=>x.q==q&&x.r==r);return HM.COV[h.cov][0]}"
    for name, la, lo, L, want in (("mar Morto: acqua chiusa, non mare", 31.5, 35.48, 5, ["Acqua"]), ("Gerico a -250 m: terra", 31.86, 35.48, 5, ["Campo", "Prato", "Bosco", "Frutteto", "Landa", "Roccia"]), ("Marmara: mare", 40.7, 28, 6, ["Mare"]), ("Garda: lago, non mare", 45.6, 10.68, 5, ["Acqua"]), ("Sahara: suolo nudo", 25, 10, 6, ["Roccia"]), ("Budapest: il Danubio c'e'", 47.5, 19.045, 4, ["Acqua"]), ("Nilo a sud del Cairo: campi nella piana", 29.9, 31.26, 6, ["Campo", "Prato", "Frutteto"]), ("Amazzonia: niente deserto", -3.3, -62.9, 6, ["Bosco", "Acqua", "Campo", "Prato"])):
        J("([a,o])=>__hexmaps.rebuild(a,o,6)", [la, lo]); finish(pg, 0); got = J(COVAT, [la, lo, L]); ok(name, got in want, got)
    J("()=>{__hexmaps.st.res=null}"); J("__hexmaps.rebuild(89.5,0,6)"); finish(pg, 0); ok("al polo lo dice", "85°" in J(LAST), J(LAST))
    m = []
    for _ in range(8): J("__hexmaps.rebuild(43.3188,11.3308,4)"); finish(pg, 0); m.append(J("performance.memory.usedJSHeapSize/1e6|0"))
    ok("la memoria non cresce a ogni calcolo", min(m[-3:]) < 2 * max(min(m[:3]), 250), str(m) + " MB"); ctx.close()


FULL = """()=>{const R=__hexmaps.st.res,H=HM.H,z=R.Lsel,out={};let n=0,bad=0;for(const b of R.fill.blocks.values())n+=typeof b.c1=='number'?15625:b.c1.length;
  out['L1 copre tutta la zona']=n==25**(z-1);out['ogni livello completo']=[3,4,5,6,7].filter(L=>L<=z).every(L=>R.lv[L].hexes.length==25**(z-L));
  const near=(a,b)=>Math.abs(a-b)<1e-3;for(const h of R.lv[3].hexes.filter((h,i)=>i%997==0)){const [a,b]=H.ancestor(3,h.q,h.r,4),s=new Array(12).fill(0);for(const k of HM.openBlock(R,a,b,1).hexes){const p=H.ancestor(1,k.q,k.r,3);if(p[0]==h.q&&p[1]==h.r)s[k.cov]+=1/625}if(!s.every((v,c)=>near(v,h.cnt[c]/h.n)))bad++}
  for(let L=4;L<=z;L++){const h=R.lv[L].hexes[0],k=H.children(h.q,h.r).map(([q,r])=>R.lv[L-1].hexes[R.lv[L-1].idx.get(H.key(q,r))]);for(let c=0;c<12;c++)if(!near(h.cnt[c]/h.n,k.reduce((t,o)=>t+o.cnt[c]/o.n/25,0)))bad++}
  out['ogni livello è la media di quello sotto']=!bad;return out}"""


# abitanti scritti nel riepilogo, e gli stessi calcolati dalla densita' sulle sole caselle di terra
PEOPLE = """()=>{const R=__hexmaps.st.res,m=R,km2=HM.H.lv(R.Lsel).areaM2/1e6;let land=0;for(const h of R.lv[R.Lmin].hexes)land+=1-(h.cnt[7]+h.cnt[9])/(h.n||1);
  return [+document.getElementById('info').textContent.match(/circa ([\\d.]+) abitanti/)[1].replace(/\\./g,''),Math.round(m.T.d*km2*land/R.lv[R.Lmin].hexes.length)]}"""

# la mappa non sparisce mai: per ogni livello scelto e ogni zoom, dal piu' lontano al piu' vicino, il centro dello schermo e' disegnato
SEEN = """async()=>{const S=HM.st.sel,c=HM.H.center(S.L,S.q,S.r),out=[];for(const V of [1,2,3,5]){if(V>HM.st.res.Lsel)continue;__hexmaps.setL(V);
  for(let F=10;F>=V+1;F--){HM.fitCell(F,c[0],c[1],false);HM.redraw();const L=HM.curLevel(),v=HM.visible(L,HM.MAXVIS);if(L<V||!(v&&v.length)&&L<HM.st.res.Lsel)out.push([V,F,L])}}return out.length==0}"""


def whole(b, url):
    """Mappa completa fino a L1 su tutta l'area (v0.31), senza OpenStreetMap."""
    ctx = b.new_context(viewport={"width": 1500, "height": 950}); ctx.route("**/*interpreter*", lambda r: r.abort()); pg = page(ctx, url); J = pg.evaluate; cdp = ctx.new_cdp_session(pg)
    def mega(): cdp.send("HeapProfiler.collectGarbage"); u = cdp.send("Runtime.getHeapUsage"); return round((u["usedSize"] + u["backingStorageSize"]) / 1e6)
    J("__hexmaps.rebuild(43.55,10.31,6)"); finish(pg); v = J(PEOPLE); ok("abitanti del riepilogo contati solo sulla terra (Livorno)", abs(v[0] / v[1] - 1) < .1, str(v))
    for L in (6, 7):
        J("L=>__hexmaps.rebuild(43.3188,11.3308,L)", L); finish(pg)
        for k, v in J(FULL).items(): ok(f"L{L}: {k}", v)
        ms = J("z=>{const o=[];for(let V=1;V<=z;V++){__hexmaps.setL(V);HM.fitCell(Math.min(10,V+2),43.32,11.33,false);HM.redraw();const t=performance.now();HM.redraw();o.push(Math.round(performance.now()-t))}return o}", L); ok(f"L{L}: ridisegno sotto 250 ms a ogni livello", max(ms) < 250, str(ms))
        J("()=>{__hexmaps.setL(1);HM.fitCell(7,43.32,11.33,false)}"); pg.wait_for_timeout(300); ok(f"L{L}: da lontano dice di avvicinarsi", "avvicinati" in J("document.getElementById('lvinfo').textContent"))
        ok(f"L{L}: a ogni zoom e livello la mappa si vede", J(SEEN))
        n, marks, bad = J(WAYS); ok(f"L{L}: Vie poche, e solo dove il passaggio smentisce le caselle", 0 < marks < .1 * n and not bad, f"{marks} segni su {n} lati, {bad} sbagliati")
    a = mega(); J("document.getElementById('discard').click()"); pg.wait_for_timeout(500); z = mega(); ok("memoria: L7 sotto 1.100 MB, sotto 200 dopo averla scartata", a < 1100 and z < 200, f"{a} e {z} MB"); ctx.close()


# un punto lontano dal centro, vicino al bordo della zona: la casella L6 piu' lontana lungo una direzione
FAR = """k=>{const H=HM.H,R=HM.st.res;let q=0,r=0,best=null;for(let i=0;i<2000;i++){const c=H.center(6,i*k[0],i*k[1]),a=H.ancestor(6,i*k[0],i*k[1],R.Lsel);
  if(a[0]!=R.sel.q||a[1]!=R.sel.r)break;best=[i*k[0],i*k[1],...c]}return best}"""
# i pezzi in vista a L4: fiumi che passano da un pezzo all'altro senza perdersi
SEAMS = """()=>{const H=HM.H,v=HM.st.res.tiles.show(4).lvd;let n=0,ok=0;for(const h of v.hexes){const d=h.down&&v.hexes[v.idx.get(H.key(h.down.q,h.down.r))];if(!d||h.riv<10)continue;
  if(H.ancestor(4,h.q,h.r,6)+''==H.ancestor(4,d.q,d.r,6)+'')continue;n++;if(d.riv>.6*h.riv)ok++}return [n,ok]}"""
# una casella L7 con tutti i pezzi fatti e' la media delle sue 25 L6, e ogni L6 delle sue L5 e cosi' via fino a L1
MEANS = """()=>{const R=HM.st.res,H=HM.H,near=(a,b)=>Math.abs(a-b)<2e-3,sh=(X,L,q,r)=>{const l=X.lv[L],h=l.hexes[l.idx.get(H.key(q,r))];return [...h.cnt].map(v=>v/h.n)};
  const mean=(X,L,q,r)=>{const o=new Array(12).fill(0);for(const [a,b] of H.children(q,r))sh(X,L-1,a,b).forEach((v,c)=>o[c]+=v/25);return o},same=(a,b)=>a.every((v,c)=>near(v,b[c]));
  const p=R.tiles.partAt(4,0,0),one=new Array(12).fill(0);for(const [a,b] of H.children(0,0))for(const h of HM.openBlock(p,a,b,1).hexes)one[h.cov]+=1/390625;
  return {'L5 dalle caselle L1':same(sh(p,5,0,0),one),'L6 dalle L5':same(sh(p,6,0,0),mean(p,6,0,0)),'la zona riceve la L6 del pezzo':same(sh(R,6,0,0),sh(p,6,0,0)),'L7 dalle L6':same(sh(R,7,0,0),mean(R,7,0,0)),'L8 dalle L7':same(sh(R,8,0,0),mean(R,8,0,0))}}"""


def tiled(b, url):
    """Da L8 in su: ogni livello, fino a L1, su tutta la zona scelta e non solo al centro (v0.34)."""
    ctx = b.new_context(viewport={"width": 1500, "height": 950}); ctx.route("**/*interpreter*", lambda r: r.abort()); pg = page(ctx, url); J = pg.evaluate

    def look(L, fit, la, lo):
        J("([L,f,a,o])=>{__hexmaps.setL(L);HM.fitCell(f,a,o,false)}", [L, fit, la, lo]); pg.wait_for_timeout(300)
        pg.wait_for_function("()=>!HM.st.res.waiting", timeout=90000); pg.wait_for_timeout(400)

    for zone in (8, 10):
        J("L=>__hexmaps.rebuild(43.3188,11.3308,L)", zone); finish(pg)
        q, r, la, lo = J(FAR, [1, 0]); km = J("([a,o])=>HM.map.distance([43.3188,11.3308],[a,o])/1000|0", [la, lo])
        for L in range(1, 8):
            look(L, min(9, L + 2), la, lo); ok(f"zona L{zone}: L{L} c'è anche a {km} km dal centro", J("([L,a,o])=>!!HM.cellAt(a,o)&&HM.cellAt(a,o).L==L", [L, la, lo]))
        look(1, 3, la, lo); shot = J(f"()=>[...HM.st.res.tiles.partAt(1,...HM.H.fromLatLng(1,{la},{lo})).fill.blocks.values()].length"); ok(f"zona L{zone}: il pezzo lontano ha tutte le sue caselle L1", shot == 625)
        if zone == 8:
            pg.wait_for_function("()=>HM.H.descendants(7,0,0,6).every(([q,r])=>HM.st.res.lv[6].hexes[HM.st.res.lv[6].idx.get(HM.H.key(q,r))].rel)", timeout=120000)
            look(1, 3, *SIENA)
            for k, v in J(MEANS).items(): ok(k, v)
            look(4, 7, *SIENA); n, good = J(SEAMS); ok("i fiumi passano da un pezzo all'altro", n > 20 and good > .85 * n, f"{good} su {n}")
            look(3, 5, *SIENA); J("document.getElementById('fillgo').click()"); pg.wait_for_function("()=>!HM.st.res.tiles.stats().working", timeout=60000); a = J("HM.st.res.tiles.stats().seen"); pg.wait_for_timeout(3000); ok("Pausa ferma i pezzi che non si guardano", a == J("HM.st.res.tiles.stats().seen"))
    # rete caduta mentre si guarda altrove: il resto continua a funzionare e il pezzo si ritenta
    J("document.getElementById('discard').click()"); J("__hexmaps.rebuild(43.3188,11.3308,8)"); finish(pg); far = J(FAR, [0, 1])
    ctx.route("**/terrarium/**", lambda r: r.abort()); J("([a,o])=>{__hexmaps.setL(3);HM.fitCell(5,a,o,false)}", far[2:]); pg.wait_for_function("()=>document.getElementById('log').textContent.includes('riprovo tra un minuto')", timeout=60000)
    ok("rete caduta: lo dice", J("HM.st.res.waiting") > 0); ctx.unroute("**/terrarium/**"); pg.wait_for_function("()=>!HM.st.res.waiting", timeout=100000); ok("rete tornata: il pezzo arriva da solo", True)
    J("document.getElementById('discard').click()"); pg.wait_for_timeout(300); ok("scartata: niente più pezzi", J("!HM.st.res&&document.getElementById('fill').hidden")); ctx.close()


def failures(b, url):
    """Servizi esterni spenti: l'app lo dice e resta usabile."""
    for name, pattern, map_expected, text in (("rilievo", "**/elevation-tiles-prod/**", False, "rilievo non disponibile"), ("Overpass", "**/*interpreter*", True, "OpenStreetMap non risponde")):
        ctx = b.new_context(viewport={"width": 1500, "height": 950}); ctx.route(pattern, lambda r: r.fulfill(status=502, body="")); pg = page(ctx, url); J = pg.evaluate
        J("__hexmaps.rebuild(43.3188,11.3308,4)"); finish(pg, 1500); ok(f"{name} spento: lo dice", text in J("document.getElementById('log').textContent") and J("!!__hexmaps.st.res") == map_expected)
        if not map_expected: ctx.unroute(pattern); J("__hexmaps.rebuild(43.3188,11.3308,4)"); finish(pg); ok(f"{name} tornato: si riprova senza ricaricare", J("!!__hexmaps.st.res"))
        ctx.close()


def worlds(b, url):
    """La mappa di Ilvameer: mare e Ilva in Franconia, niente Elba in Toscana. La Terra di oggi non legge niente da mondi/."""
    ctx = b.new_context(viewport={"width": 1500, "height": 950}); mine = []; ctx.on("request", lambda r: "/mondi/" in r.url and mine.append(r.url))
    wet = "()=>{const h=__hexmaps.st.res.lv[4].hexes;return h.filter(x=>x.cov==7||x.cov==9).length/h.length}"
    pg = page(ctx, url); ok("Terra di oggi: nessuna tessera cambiata", not mine and pg.evaluate("document.getElementById('world').value") == "")
    pg = page(ctx, url + "?mappa=ilvameer"); J = pg.evaluate
    ok("Ilvameer: tessere cambiate e nomi", bool(mine) and J("document.querySelectorAll('.wplace').length") == 1)
    for name, la, lo, L, low, high in (("mare aperto", 49.55, 9.6, 5, 1, 1), ("Ilva a Freikap", 49.4171, 9.9268, 6, .05, .95), ("dove stava l'Elba", 42.78, 10.2, 6, 1, 1)):
        J("([a,o,L])=>__hexmaps.rebuild(a,o,L)", [la, lo, L]); finish(pg); v = J(wet); ok(f"Ilvameer, {name}: quota d'acqua", low <= v <= high, f"{v:.2f}")
    # sfondi finti: blu il mare aperto da cui si prende il colore, rosse le tessere dell'Elba, verdi le altre
    def paint(r):
        z, x, y = map(int, r.request.url.split("?")[0].removesuffix(".png").split("/")[-3:]); n = 2 ** z
        lon, lat = (x + .5) / n * 360 - 180, math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * (y + .5) / n))))
        color = "#00f" if z == 9 else "#f00" if 10 < lon < 10.6 and 42.5 < lat < 43 else "#0f0"
        r.fulfill(status=200, content_type="image/svg+xml", headers={"Access-Control-Allow-Origin": "*"}, body=f'<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="{color}"/></svg>')
    ctx.route("https://tile.openstreetmap.org/**", paint)
    J("()=>{const s=document.getElementById('basemap');s.value='osm';s.dispatchEvent(new Event('change'))}")
    pixel = """([a,o])=>{const p=__hexmaps.map.latLngToContainerPoint([a,o]),m=document.getElementById('map').getBoundingClientRect();
      for(const t of document.querySelectorAll('canvas.leaflet-tile')){const r=t.getBoundingClientRect(),x=p.x+m.left-r.left,y=p.y+m.top-r.top;
        if(x>=0&&y>=0&&x<r.width&&y<r.height)return [...t.getContext('2d').getImageData(x*256/r.width|0,y*256/r.height|0,1,1).data].slice(0,3).map(v=>v>200?1:0).join('')}return 'niente'}"""
    for name, la, lo, z, want in (("mare", 49.65, 9.6, 11, "001"), ("Ilva", 49.44, 9.86, 11, "100"), ("Ilva da vicino", 49.4171, 9.9268, 16, "100"), ("Rothenburg", 49.377, 10.179, 11, "010"), ("dove stava l'Elba", 42.77, 10.2, 11, "001")):
        J("([a,o,z])=>__hexmaps.map.setView([a,o],z,{animate:false})", [la, lo, z]); pg.wait_for_timeout(2500); v = J(pixel, [la, lo]); ok(f"Ilvameer, sfondo ritoccato: {name}", v == want, v)
    pg = page(ctx, url + "?mappa=elysion"); J = pg.evaluate
    ok("Elysion: si parte dalla conca dell'Olimpo", J("(()=>{const c=__hexmaps.map.getCenter();return Math.abs(c.lat-40.100922)<.01&&Math.abs(c.lng-22.496567)<.01})()"))
    for name, la, lo, low, high in (("Salonicco, oggi a 5 m", 40.64, 22.93, .9, 1), ("centro della mappa", 40.100922, 22.496567, 0, .1), ("Qattara, conca chiusa", 29.5, 27.3, 0, .1)):
        J("([a,o])=>__hexmaps.rebuild(a,o,5)", [la, lo]); finish(pg); v = J(wet); ok(f"Elysion, {name}: quota d'acqua", low <= v <= high, f"{v:.2f}")
    for name, la, lo, want in (("Salonicco", 40.64, 22.93, "001"), ("Olimpo", 40.085, 22.36, "010"), ("Qattara", 29.5, 27.3, "010")):
        J("([a,o])=>__hexmaps.map.setView([a,o],12,{animate:false})", [la, lo]); pg.wait_for_timeout(2500); v = J(pixel, [la, lo]); ok(f"Elysion, sfondo ritoccato: {name}", v == want, v)
    link = J("location.href") + "#centro=40.64000,22.93000&zona=L5:0:0"; pg = page(ctx, "about:blank", 0); pg.goto(link); pg.wait_for_timeout(1500)
    ok("il link a una zona vale anche in un mondo modificato", pg.evaluate("Math.abs(__hexmaps.map.getCenter().lat-40.64)<.05&&HexWorld.world.id=='elysion'"))
    ctx.close()


CONTRAST = """()=>{const lum=c=>{const v=c.map(x=>{x/=255;return x<=.03928?x/12.92:((x+.055)/1.055)**2.4});return .2126*v[0]+.7152*v[1]+.0722*v[2]},cx=document.createElement('canvas').getContext('2d',{willReadFrequently:true}),rgb=s=>{cx.fillStyle='#000';cx.fillStyle=s;cx.fillRect(0,0,1,1);return [...cx.getImageData(0,0,1,1).data].slice(0,3)},css=getComputedStyle(document.documentElement),v=n=>rgb(css.getPropertyValue(n).trim()),out=[];
  for(const [a,b] of [['--ink','--pan'],['--ink','--pan2'],['--mut','--pan'],['--mut','--pan2'],['--acc-ink','--acc']]){const x=lum(v(a)),y=lum(v(b)),k=(Math.max(x,y)+.05)/(Math.min(x,y)+.05);if(k<4.5)out.push(a+' su '+b+' '+k.toFixed(1))}return out}"""


def overlaps(b, url):
    """Forme di OpenStreetMap una sull'altra: sui confini nessuna classe inventata (fino alla v0.32 uscivano, da colori mescolati)."""
    def way(tags, lat, lon, size, turn):
        ring = [(lat + size * math.sin(turn + k * math.pi / 2), lon + size * math.cos(turn + k * math.pi / 2)) for k in range(5)]
        return {"type": "way", "tags": tags, "geometry": [{"lat": a, "lon": o} for a, o in ring]}
    kinds = [{"natural": "wood"}, {"building": "church"}, {"building": "farm"}, {"natural": "water"}, {"building": "yes"}, {"natural": "scree"}, {"landuse": "meadow"}]
    forms = [way(t, 43.3188 + .0004 * i, 11.3308 + .0003 * i, .001 - .0001 * i, .3 * i) for i, t in enumerate(kinds)]
    head, body = {"Access-Control-Allow-Origin": "*"}, json.dumps({"elements": forms})
    ctx = b.new_context(viewport={"width": 1500, "height": 950})
    ctx.route("**/*interpreter*", lambda r: r.fulfill(status=200, content_type="application/json", headers=head, body=body))
    pg = page(ctx, url); pg.evaluate("__hexmaps.rebuild(43.3188,11.3308,4)"); finish(pg)
    hit, seen = pg.evaluate("(()=>{const f=__hexmaps.st.res.fill,s=new Set();for(const b of f.blocks.values())typeof b.c1=='number'?s.add(b.c1):b.c1.forEach(c=>s.add(c));return [f.hit,[...s].sort()]})()")
    ok("forme sovrapposte: solo classi vere", hit > .1 and set(seen) <= {0, 1, 2, 3, 4, 5, 7, 8, 9}, f"{hit:.2f} {seen}"); ctx.close()


def access(b, url):
    ctx = b.new_context(viewport={"width": 1500, "height": 950}); pg = page(ctx, url); J = pg.evaluate; J("document.body.classList.contains('nopanel')&&document.getElementById('paneltab').click()")
    v = J("[...document.querySelectorAll('button,input,select')].filter(e=>!(e.textContent.trim()||e.title||e.ariaLabel||e.placeholder||(e.labels&&e.labels.length))).map(e=>e.id||e.outerHTML.slice(0,60))"); ok("ogni comando ha un nome", not v, str(v or ""))
    for th in ("dark", "light"): J("t=>document.documentElement.dataset.theme=t", th); v = J(CONTRAST); ok(f"contrasto del testo, tema {th} (almeno 4,5)", not v, str(v or ""))
    pg.keyboard.press("Tab"); ok("si arriva ai comandi da tastiera, con il segno del fuoco", J("document.activeElement!==document.body&&getComputedStyle(document.activeElement).outlineStyle!='none'||document.activeElement.id=='search'")); ctx.close()


def from_file(b):
    """La pagina aperta con un doppio clic, senza server: niente Web Worker con altri file, i pezzi si calcolano nella pagina."""
    ctx = b.new_context(viewport={"width": 1500, "height": 950}); pg = page(ctx, (ROOT / "index.html").as_uri()); J = pg.evaluate
    J("__hexmaps.rebuild(43.3188,11.3308,4)"); finish(pg); ok("aperta da file, senza server", J("!!__hexmaps.st.res"))
    J("document.getElementById('how').click()"); pg.wait_for_timeout(500); ok("guida da file", J("document.querySelectorAll('#howto h2').length") > 3)
    J("document.getElementById('howclose').click()"); J("__hexmaps.rebuild(43.3188,11.3308,8)"); finish(pg); J("([a,o])=>{__hexmaps.setL(3);HM.fitCell(5,a,o,false)}", list(SIENA))
    try: pg.wait_for_function("()=>HM.st.res.tiles.partAt(3,0,0)", timeout=60000); good = True
    except Exception: good = False
    ok("i pezzi anche da file", good); ctx.close()


if __name__ == "__main__":
    parts = {
        "pc": lambda b, url, p: desktop(b, url), "telefono": phone, "accesso": lambda b, url, p: access(b, url), "guasti": lambda b, url, p: failures(b, url),
        "forme": lambda b, url, p: overlaps(b, url), "intera": lambda b, url, p: whole(b, url), "pezzi": lambda b, url, p: tiled(b, url),
        "estremi": lambda b, url, p: extremes(b, url), "file": lambda b, url, p: from_file(b), "mondi": lambda b, url, p: worlds(b, url)
    }
    with browser() as (b, url, p):
        for name in sys.argv[1:] or parts:
            parts[name](b, url, p)
    print("immagini in", OUT); print("TUTTO OK" if not bad else f"{len(bad)} NO: " + "; ".join(bad)); sys.exit(1 if bad else 0)
