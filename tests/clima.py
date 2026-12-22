"""Prova del clima stimato: `py tests/clima.py [--tutte]`. Confronta js/climate.js con il clima noto di molte citta'.

I valori noti sono medie annue arrotondate, scritte a memoria: servono a vedere l'ordine di grandezza, non a misurare i millimetri.
Chi cambia i numeri di js/climate.js lancia questa prova: la regola deve restare entro i limiti in fondo.
"""
import math, sys

from comune import browser

# nome lat lon quota pioggia(mm) temperatura(°C)
CITTA = """Roma 41.9 12.5 20 800 15.5 | Siena 43.3 11.3 320 800 13.5 | Milano 45.5 9.2 120 950 13 | Bari 41.1 16.9 10 560 16 | Cagliari 39.2 9.1 5 420 17.5
Innsbruck 47.3 11.4 580 900 9 | Zurigo 47.4 8.5 550 1100 9.3 | Marsiglia 43.3 5.4 10 530 15.3 | Parigi 48.9 2.3 50 640 12 | Brest 48.4 -4.5 90 1200 11.2
Londra 51.5 -0.1 20 610 11.3 | Dublino 53.4 -6.3 80 750 9.7 | Bergen 60.4 5.3 12 2250 7.7 | Oslo 59.9 10.7 90 800 6.3 | Stoccolma 59.3 18.1 40 540 7.5
Berlino 52.5 13.4 40 570 9.8 | Praga 50.1 14.4 250 500 9 | Varsavia 52.2 21 100 530 8.3 | Budapest 47.5 19 110 570 11 | Bucarest 44.4 26.1 80 600 11
Mosca 55.8 37.6 150 690 5.5 | Atene 38 23.7 100 390 18 | Istanbul 41 29 40 800 14.5 | Ankara 39.9 32.9 900 400 12 | Madrid 40.4 -3.7 660 430 14.5
Lisbona 38.7 -9.1 80 750 17.3 | Almeria 36.8 -2.4 20 200 19 | Santiago 42.9 -8.4 370 1790 13 | Reykjavik 64.1 -21.9 50 830 4.7 | Tunisi 36.8 10.2 5 460 18.8
Algeri 36.7 3.2 20 620 17.7 | Marrakech 31.6 -8 460 240 20 | Cairo 30.1 31.4 70 25 22 | Gerusalemme 31.8 35.2 780 550 17 | Riad 24.7 46.7 620 100 26.5
Tamanrasset 22.8 5.5 1370 45 22 | Niamey 13.5 2.1 220 540 29.5 | Bamako 12.6 -8 380 950 28 | Lagos 6.5 3.4 40 1600 27 | Kinshasa -4.3 15.3 300 1400 25
Nairobi -1.3 36.8 1700 950 18.5 | Addis 9 38.7 2350 1150 16.3 | Windhoek -22.6 17.1 1700 360 19.5 | CapeTown -34 18.6 40 520 16.7 | Durban -29.9 31 10 1000 21
Teheran 35.7 51.4 1200 230 17.5 | Tashkent 41.3 69.3 450 430 14.5 | Astana 51.2 71.4 350 320 3.5 | Novosibirsk 55 82.9 150 440 1.5 | Yakutsk 62 129.7 100 235 -8.8
Urumqi 43.8 87.6 900 280 7 | Pechino 39.9 116.4 50 550 12.5 | Shanghai 31.2 121.5 5 1150 16.5 | HongKong 22.3 114.2 30 2350 23.3 | Tokyo 35.7 139.7 20 1500 15.7
Delhi 28.6 77.2 220 770 25 | Mumbai 19 72.8 10 2200 27.2 | Bangkok 13.8 100.5 5 1600 28.5 | Singapore 1.3 103.9 15 2250 27.5 | Lhasa 29.7 91.1 3650 430 8.5
Perth -32 115.9 25 740 18.5 | Sydney -33.9 151.2 40 1200 18 | Alice -23.8 133.9 550 280 21 | Darwin -12.4 130.9 30 1720 27.5 | Auckland -36.9 174.8 20 1200 15.3
Hokitika -42.7 171 40 2900 11.8 | Christchurch -43.5 172.6 30 620 11.7 | Seattle 47.6 -122.3 50 950 11.4 | SanFrancisco 37.8 -122.4 20 580 14 | LosAngeles 34 -118.2 60 380 18
Phoenix 33.4 -112 340 200 23.8 | Denver 39.7 -105 1610 390 10.3 | Chicago 41.9 -87.6 180 940 10 | NewYork 40.7 -74 10 1200 12.9 | Miami 25.8 -80.2 2 1570 25
Houston 29.8 -95.4 20 1260 21 | Winnipeg 49.9 -97.1 240 520 3 | Calgary 51 -114 1050 420 4.4 | Anchorage 61.2 -149.9 40 420 2.8 | MexicoCity 19.4 -99.1 2240 820 16.5
Bogota 4.7 -74.1 2550 900 13.5 | Quito -0.2 -78.5 2800 1100 14 | Lima -12 -77 100 10 19.5 | Iquitos -3.8 -73.3 100 2850 26.5 | Manaus -3.1 -60 60 2300 27
Recife -8 -34.9 10 2200 25.8 | Brasilia -15.8 -47.9 1170 1500 21 | SaoPaulo -23.6 -46.6 760 1450 19.5 | BuenosAires -34.6 -58.4 25 1200 18 | SantiagoCile -33.4 -70.7 520 310 14.5
Antofagasta -23.4 -70.4 100 3 16.5 | Valdivia -39.8 -73.2 15 1900 11.5 | Trelew -43.2 -65.3 40 200 13.5 | Ushuaia -54.8 -68.3 15 530 5.8 | Kathmandu 27.7 85.3 1350 1400 18
Dhaka 23.8 90.4 5 2050 26 | Hyderabad 17.4 78.5 540 800 26.5 | Karachi 24.9 67 10 170 26 | LaPaz -16.5 -68.1 3650 600 8 | Kabul 34.5 69.2 1800 310 12"""
JS = """async a=>{const C=HexClimate,D=HexData,o=[];for(const [n,la,lo,z] of a){const z0=6,x=Math.floor(D.lon2px(lo,z0)),y=Math.floor(D.lat2py(la,z0)),K=await C.forGrid({z:z0,px0:x-4,py0:y-4,w:8,h:8}),k=C.here(K,la,lo,z);o.push([k.P,k.T,k.Q])}return o}"""

if __name__ == "__main__":
    rows = [[w if i == 0 else float(w) for i, w in enumerate(c.split())] for c in CITTA.replace("\n", " | ").split(" | ")]
    with browser() as (b, url, _):
        pg = b.new_page(); pg.goto(url); pg.wait_for_timeout(1000); got = pg.evaluate(JS, [r[:4] for r in rows])
    ep = sorted(abs(math.log(max(60, g[0]) / max(60, r[4]))) for r, g in zip(rows, got)); et = sorted(abs(g[1] - r[5]) for r, g in zip(rows, got))
    typical, twice, temp = math.exp(ep[len(ep) // 2]), sum(e < math.log(2) for e in ep) / len(ep), et[len(et) // 2]
    for r, g in zip(rows, got):
        if "--tutte" in sys.argv or abs(math.log(max(60, g[0]) / max(60, r[4]))) > math.log(2):
            print(f"{r[0]}: pioggia {r[4]:.0f}, stimata {g[0]:.0f}; temperatura {r[5]:.1f}, stimata {g[1]:.1f}")
    good = typical < 1.45 and twice > 0.78 and temp < 2.2
    print(f"{len(rows)} citta'. Errore tipico: pioggia x{typical:.2f}, temperatura {temp:.1f} °C. Entro il doppio o la meta': {twice:.0%}"); print("TUTTO OK" if good else "NO: fuori dai limiti"); sys.exit(0 if good else 1)
