# HexMaps

Mappe a esagoni frattali per il gioco di ruolo su mappe storiche. Si sceglie una zona sulla mappa del mondo di oggi e l'app la trasforma in una versione storica plausibile, con regole fisse: nessuna IA, nessun caso. Ogni casella si apre in 25 caselle più piccole e si raggruppa con altre 24 in una più grande.

Online: https://micheleribechini.github.io/HexMaps/. In locale si apre `index.html` con doppio clic. Serve internet: il rilievo viene scaricato al momento.

- **Come si usa**, cosa dicono i segni e da dove vengono i dati: [COME-FUNZIONA.md](COME-FUNZIONA.md), la stessa guida che si apre nell'app.
- **Regole e calcoli** con formule e soglie, **scelte** e **punti aperti**: nel vault del progetto, `other/HEXMAPS-MANUALE-GENERAZIONE.md` e `other/HEXMAPS-MAPPE-STORICHE.md`.
- Il motore completo, con le regole oggi spente, sta nel ramo `motore-completo` (v0.18).

## Il codice

Pagina statica: script classici su `window.HM`, senza moduli ES, perché la pagina deve aprirsi anche da file. `index.html` li carica in quest'ordine; ognuno usa solo quelli sopra, salvo le chiamate dopo l'avvio (`HM.nome()`).

| File | Contenuto |
|:--|:--|
| `js/grid.js` | griglia frattale: proiezione, livelli, padri e figli, id |
| `js/engine-base.js` | motore, attrezzi: code, ordinamenti, sfocatura, distanze, idrologia di base |
| `js/engine-land.js` | motore, terra: pulizia del rilievo, pendenze, acque |
| `js/engine-people.js` | motore, gente: popolazione, insediamenti, apertura della terra, strade |
| `js/engine.js` | motore, regia: coperture, costruito, ordine dei passi, manopole (`KNOBS`). I quattro file si uniscono in un testo solo (`engineSource`) che gira in un Web Worker |
| `js/worlds.js` | le mappe oltre alla Terra di oggi: nome, vista, luoghi; elenco delle tessere del rilievo cambiate (in `mondi/`) o metri di cui sale il mare |
| `js/data.js` | rilievo Terrarium e domande a Overpass |
| `js/area.js` | l'area da calcolare: rilievo, clima, conche, fiumi che entrano da fuori (`loadArea`) |
| `js/climate.js` | clima stimato da latitudine, quota e strada del vento |
| `js/classes.js` | classi di copertura e terreno, usate dalla pagina e dai Web Worker |
| `js/core.js` | stato (`st`), mappa Leaflet, livelli, geometria delle caselle |
| `js/palette.js` | tavolozze per quota, grigi, inchiostri, filtro seppia, colore di una casella |
| `js/ways.js` | le Vie: dove il passaggio tra due caselle smentisce le caselle |
| `js/shapes.js` | le forme della mappa, descritte una volta sola: simboli, trame, fiumi, strade, pendenze, scena |
| `js/brushes.js` | i due pennelli che le dipingono: canvas (schermo) e SVG (export) |
| `js/draw.js` | disegno sullo schermo: caselle in vista, griglia, sagoma del mouse, attesa, percorso |
| `js/raster.js` | passi 1-7 come immagini |
| `js/live.js` | calcolo dal vivo sopra la mappa |
| `js/remade.js` | gli sfondi di oggi ritoccati su un mondo modificato: mare nuovo, isola spostata |
| `js/places.js` | sfondi e ricerca dei luoghi |
| `js/detail.js` | caselle L1 e L2 su tutta l'area, a blocchi compatti |
| `js/worker.js` | avvio del motore nel Web Worker |
| `js/levels.js` | come si divide la zona (`planZone`), passaggio agli esagoni (`hexify`), livelli alti dai figli (`applySource`) |
| `js/piece.js` | un pezzo di una zona grande, dal rilievo a L1, dentro un Web Worker |
| `js/tiles.js` | le zone da L8 in su: squadra di Web Worker, ordine dei pezzi, cosa ricevono, medie verso l'alto, memoria |
| `js/generate.js` | la generazione, dall'inizio alla fine: avanzamento, annulla |
| `js/trip.js` | itinerario |
| `js/legend.js` | legenda |
| `js/export.js` | immagini PNG (schermata, solo mappa), SVG, GeoJSON |
| `js/zone.js` | la zona da ricostruire: scelta, Ricostruisci e Annulla, menu del clic destro, link a una zona |
| `js/panel.js` | pannello: passi, colori, segni, Debug |
| `js/archetypes.js` | sezione Società: tipi di società e leve |
| `js/card.js` | scheda di una casella, e la riga accanto al mouse |
| `js/cursor.js` | scala dei livelli, modalità del cursore, tastiera, rotella, inquadrature |
| `js/app.js` | avvio, versione, guida |
| `js/guide.js` | la guida, **generata** da `COME-FUNZIONA.md`: non si modifica a mano |
| `css/app.css` | stile |

Un simbolo si cambia nella funzione della sua classe in `GLYPH` (`shapes.js`), una trama in `TEX`, i colori in `palette.js`: schermo e SVG usano gli stessi.

## Fare una build

Serve Python; per le prove anche `py -m pip install playwright` e il browser Edge.

1. Alza `VERSION` in `js/app.js` e aggiungi la riga in *Versioni*.
2. `py tools/build.py`: rigenera la guida, riporta la versione sugli indirizzi dei file, controlla che tutto torni.
3. `py tests/controlli.py`: codice morto, segreti, dipendenze, link, versione. Pochi secondi.
4. `py tests/prove.py`: griglia, motore, uso da PC e da telefono, zone estreme, servizi spenti, accessibilità, memoria, apertura da file. Circa sei minuti; `py tests/prove.py pezzi intera` ne lancia solo alcune, e più finestre insieme fanno prima.
5. `py tests/clima.py`: clima stimato contro 100 città, se cambia `js/climate.js`.
6. `py tests/fotografia.py`: ricostruisce cinque zone e confronta le caselle con `tests/riferimento.json`. Se una mappa deve cambiare davvero, il riferimento si riscrive con `--riferimento` e lo si dice nella versione.
7. `py tests/parziale.py`: la mappa rifatta riprendendo rilievo e acque è uguale a quella rifatta da zero. Si può dare un nome di zona (`siena`, `aosta`…).
8. Se sono cambiate le prove, `py tests/mutazioni.py`: mette errori apposta nel motore e controlla che la fotografia li veda.
9. Commit, tag `vX.Y`, push di ramo e tag. GitHub Pages pubblica da `main`.

## La griglia

- **Proiezione equivalente**: azimutale di Lambert sull'ellissoide GRS80. Conserva le aree: una casella L5 è 1 km² ovunque. La griglia mondiale è centrata a 52°N 10°E (come EPSG:3035, senza falso est e nord). Una mappa di gioco può essere centrata su qualsiasi punto: lì le caselle sono regolari e orientate a nord, e si storcono solo lontano dal centro.
- **Esagoni a punta in alto**, coordinate assiali (q, r); raggio `R = √(2·A / 3√3)`.
- **Arrotondamento cubico**: ogni punto cade nell'esagono giusto.
- **Annidamento esatto.** Il padre di una casella è la casella del livello sopra con il centro più vicino; a parità vince sempre lo stesso verso. Ogni padre ha così esattamente 25 figli (un esagono di 19 caselle più 6 "denti", uno per lato), senza buchi né doppioni, a ogni livello. Per questo il contorno vero di una casella grande è un po' frastagliato.
- **Id**: `L7:25:-42` (livello, q, r), sempre insieme al centro della griglia. Con lo stesso centro, lo stesso id indica sempre la stessa casella.

## Livelli

| L | Area | Esempio | Lato a lato |
|:--|:--|:--|:--|
| 1 | 2,56 m² | Un altare, uno sgabuzzino | 1,7 m |
| 2 | 64 m² | Una casa con orto | 8,6 m |
| 3 | 1.600 m² | Una piazza del mercato | 43 m |
| 4 | 4 ha | Il recinto di un castello, una borgata | 215 m |
| 5 | 1 km² | Una città murata | 1,07 km |
| 6 | 25 km² | Una città e il suo contado | 5,4 km |
| 7 | 625 km² | Una città-stato, una provincia | 27 km |
| 8 | 15.625 km² | Un ducato, una regione | 134 km |
| 9 | 390.625 km² | Un regno | 672 km |
| 10 | ~9,8 mln km² | Un impero, un continente | 3.358 km |

## Versioni

Ogni build ha un numero (in alto nel pannello) e un tag git `vX.Y`. Qui cosa è cambiato, non come funziona oggi.

- **v0.45** (29 dic 2026): le **Vie** segnano solo dove il passaggio smentisce le due caselle, *Sbarrata* o *Varco*, e sono accese. Società in ordine di densità, con il numero in evidenza. Quarta Manutenzione: calcoli ripetuti in un posto solo, due prove in più, scheda delle caselle di bordo corretta. Le mappe non cambiano.
- **v0.44** (29 dic 2026): **Vie** (in prova), segno nuovo in *Linee e segni*, spento all'avvio. Dice dove si passa veloci e dove ostacolati, verso per verso, da boschi, pendii, fiumi e laghi, con la media delle caselle del livello sotto. Società da sette a dieci, in ordine di tempo e con le date: *Lumi e aratri*, *Ciminiere*, *Città infinita*; *Mondo pieno* diventa *Campi e campanili*. Le mappe di partenza non cambiano.
- **v0.43** (28 dic 2026): sezione *Società* in primo piano sotto i comandi della mappa: nomi brevi con spiegazione, *In crisi* come interruttore, leve a cursore. Boschi raccolti a macchie (manopola `clump`), compatti in media quanto quelli di oggi in Normandia e Berry, a parità di terra aperta: le mappe cambiano di proposito, riferimento della fotografia riscritto. Nelle zone grandi la scala mostra anche i livelli alti che si affinano.
- **v0.42** (28 dic 2026): i livelli ancora in calcolo si vedono sulla scala a destra (il bordo dell'esagono si riempie e una luce gli gira attorno). *Ricostruisci di nuovo* sulla stessa zona riprende rilievo, clima e acque dalla mappa di prima se sono cambiate solo le leve della gente (tutte tranne `river`, `hand`, `low`, `sun`), con lo stesso risultato: `tests/parziale.py`. Le mappe non cambiano.
- **v0.41** (28 dic 2026): sezione *Società*: sette tipi di società, più *In crisi* e quattro leve da regolare a mano (densità, quota urbana, tetto urbano, terra aperta). Con *Agraria matura*, la scelta di partenza, le mappe restano quelle della v0.40.
- **v0.40** (28 dic 2026): soglia di nascita dei fiumi raddoppiata, da 4,3 a 8,6 km² a Siena (la manopola `river`), su tutta la mappa. Provata su 17 zone francesi. I fiumi cambiano di proposito: riferimento della fotografia riscritto.
- **v0.39** (28 dic 2026): nuova mappa *Elysion*, la Terra con il mare 25 m più alto, centrata sulla conca dell'Olimpo. Una mappa può ora alzare il mare ovunque senza tessere proprie. Il rilievo ombreggiato e gli altri sfondi riconoscono il mare con la stessa regola.
- **v0.38** (28 dic 2026): nella mappa di Ilvameer anche OpenStreetMap, OpenTopoMap ed Esri mostrano il mare in Franconia, Ilva al suo posto e il mare dove stava l'Elba. Ricerca dei luoghi e forme fini di OpenStreetMap seguono l'isola. Sul rilievo restano solo i nomi inventati.
- **v0.37** (28 dic 2026): si sceglie la mappa, *Terra di oggi* o *Ilvameer (ArPlagenn)*: la Terra con il mare di Ilvameer in Franconia, Ilva dentro il mare e nessuna Elba in Toscana. Cambiano solo le tessere del rilievo in `mondi/ilvameer/`; dove il rilievo è cambiato le forme di OpenStreetMap non si usano.
- **v0.36** (23 dic 2026): un livello solo in ogni modalità, la mappa cambia sempre; sulla scala sono colorati i livelli che da quello zoom si vedono, grigi gli altri. Modalità in basso al centro, Alt + rotella per cambiarle; *Cartografo* si chiama *Ricostruisci*. Immagini PNG in due modi: *Schermata* (sfondo compreso, senza comandi) e *Solo mappa* (fondo trasparente, ritagliata). Fiumi: nelle conche del rilievo l'acqua segue il fondovalle vero (percorso di minor costo, come `r.watershed` di GRASS) e non taglia più dritto. Misurato su 18 zone francesi contro i fiumi di oggi (BD CARTO, IGN, Licence Ouverte 2.0): dei tratti larghi oltre 15 m la mappa ne ritrova entro 200 m il 93% in collina e montagna (prima 90%) e il 74% in pianura (prima 67%).
- **v0.35** (23 dic 2026): la mappa non sparisce più da lontano: se le caselle del livello scelto sono troppo piccole si vede il livello più fine leggibile, e sotto i pezzi ancora da calcolare si vede la mappa dei livelli alti. Regole più semplici, scelte confrontandole con la carta francese dello Stato Maggiore (1820-1866, IGN, Licence Ouverte 2.0): una sola misura di «terreno comodo» (pendenza, quota sui dintorni, versante) decide villaggi e terra aperta, al posto di difendibilità, terra buona, distanza dall'acqua, fertilità per umidità, ore di cammino e ciclo tra strade e campi. Meno bosco e più pascolo in montagna; prati nei punti bassi, lande in quelli alti. Bosco giusto nel 72% delle celle su 15 zone di prova, prima 61%. Sei manopole nuove nel pannello Debug. Tutte le mappe cambiano.
- **v0.34** (23 dic 2026): una zona da L8 a L10 ha tutti i livelli, fino a L1, su tutta l'area e non più solo al centro. Prima si calcola la zona intera dai grandi tratti (fiumi, coste, città), poi la zona si divide in pezzi: le caselle L8, e in ognuna 625 caselle L6. Ogni pezzo riceve fiumi, mare, abitati e strade da chi lo contiene, si calcola fino a L1 e corregge le medie dei livelli sopra. Prima i pezzi che si guardano, poi gli altri. Una L8 si completa da sola in pochi minuti; per L9 e L10 il pulsante «Calcola tutto fino a L1» dice prima ore e GB. Una zona L1 resta una L10 centrata lì. Zone fino a L7 identiche alla v0.33.
- **v0.33** (22 dic 2026): tolte le modalità *Semplice* e *Avanzato*, che erano già bloccate, con il loro codice e le tabelle europee (archetipi, regimi agrari, frazioni, crisi); resta una regola sola, uguale ovunque. I nomi dei luoghi li dava solo *Avanzato*: spariscono anche dal GeoJSON (`archetipo`, `nome`). Il motore di prima resta nel ramo `motore-completo`. Manutenzione dei file di codice: i quattro più grandi divisi per mestiere, righe corte. Corretto un errore vecchio: a L1, sui confini tra forme di OpenStreetMap sovrapposte, qualche casella prendeva una classe sbagliata o inesistente. Per il resto mappe e immagini identiche alla v0.32.
- **v0.32** (22 dic 2026): manutenzione, stesse mappe. Una mappa L7 occupa circa il 40% di memoria in meno e la libera quando si scarta; motore un po' più veloce (code a secchi per le distanze). Corretti: abitanti del riepilogo contati anche sul mare, larghezza della mappa sbagliata di pochi pixel dopo l'apertura del pannello, legenda e fonti sovrapposte sul telefono. Risultati della ricerca raggiungibili da tastiera. Fonti del rilievo e di OpenStreetMap citate sulla mappa e nei file SVG e GeoJSON.
- **v0.31** (22 dic 2026): una mappa ha il livello scelto e tutti quelli sotto, fino a L1, su tutta l'area (fino a L7); i livelli sopra sono la media delle caselle L1. Niente più dieci livelli fissi: solo una zona L1 vale come una L10 centrata lì. Il visualizzatore apre solo i blocchi in vista. Tolta la scelta «Livelli da generare».
- **v0.30** (22 dic 2026): popolazione e agricoltura da clima e terreno, con una regola uguale ovunque al posto delle tabelle europee. I versanti al sole guardano a nord nell'emisfero sud; il limite del bosco segue la latitudine riga per riga.
- **v0.29** (22 dic 2026): grandi fiumi a scala mondiale. La stessa regola dei fiumi gira su tutto il pianeta e porta alla zona l'acqua che nasce lontano (Nilo, Danubio, Reno). Le conche si riempiono se arriva troppa acqua. Campi irrigati lungo i grandi fiumi nelle terre secche. Larghezza dei fiumi circa un terzo di prima, secondo la legge tra portata e larghezza. Clima dei tropici interni più caldo e più secco.
- **v0.28** (22 dic 2026): clima dalla sola geografia. Pioggia e temperatura stimate da latitudine, quota e strada del vento sopra mari e montagne; da lì fiumi, zone umide, bosco, deserti, campi e villaggi. Licenza MIT.
- **v0.27** (22 dic 2026): le conche chiuse sotto il livello del mare (mar Morto, Death Valley, Turpan) sono terra, con l'acqua solo in fondo; i mari chiusi come il Marmara restano mare anche ai livelli alti. Nelle schede «Mare» e «Acqua» sono due nomi diversi.
- **v0.26.1** (22 dic 2026): vicino ai poli il calcolo si rompeva; ora il rilievo si ferma a 85° e oltre lo dice. Controlli statici, prove su zone estreme, servizi spenti, accessibilità e memoria, prova delle prove (`tests/mutazioni.py`). Righe LF fissate nel repo.
- **v0.26** (22 dic 2026): manutenzione. Calcolo più veloce di circa un terzo a parità di mappa (Siena L6 da 20,5 a 14,5 s): strade ricalcolate solo dove cambia qualcosa, ordinamenti e filtri più rapidi. Tolte le curve di livello: la quota in bianco e nero sono i grigi. Codice diviso per compito (tavolozze, luoghi, dettaglio fine, viaggio, legenda, stile), via il codice morto. Guida accorciata e caricata solo quando si apre. Librerie esterne con controllo di integrità. Build, prove automatiche e fotografia dei risultati nel repo.
- **v0.25** (22 dic 2026): simboli sempre al centro della casella, fiumi e strade girano attorno (`bend`, `riverPieces`). Bosco a triangolo stretto e alto. Campi e acqua con metà delle righe, solchi ruotati di 30°. Quota in grigi (`SHADE`), con prova A/B contro bianco e curve nel pannello Debug. Trascinare = mano, come la barra spaziatrice. Zoom senza spegnere la mappa e con un solo ridisegno alla fine. Decisi: solchi (via la trama a scacchiera), livelli alti dalla media dei figli (per ora).
- **v0.24** (22 dic 2026): tre modalità del cursore (Esplora, Cartografo, Ispeziona), con un livello ricordato per la zona e uno per le caselle. Si disegna solo il livello scelto, niente più caselle di altri livelli sullo sfondo. Sempre 10 livelli: prima l'elenco delle caselle da riempire (`planZone`), poi dal più basso al più alto; L1-L2 al centro insieme alla ricostruzione. Bianco e nero topografico predefinito: solo forme, curve di livello, strade a doppia linea, acqua ondulata. Simboli con la stessa area e più piccoli (raggio 0,22), che si spostano se passa una linea; via tutti i bordi bianchi. Pannello Debug con le prove A/B (livelli alti dal rilievo o dalla media dei figli; campi a solchi o a trama), livelli da generare, taglia dei simboli, bracci della Y, manopole. «Vai alla mappa» diventa *Inquadra la mappa* e *Vai al centro*. Manuale in `.md` nel vault, via `docs/`. Con migliaia di caselle sotto i 3 px il disegno passa da oltre un secondo a meno di 0,1.
- **v0.23** (22 dic 2026): un solo metro, la casella: simboli, acqua, campi, fiumi, strade e pendenze mantengono lo stesso rapporto con l'esagono a ogni zoom (raggio del simbolo = 0,43 della casella). Campo a tratteggio incrociato ocra, continuo tra le caselle; roccia a semicerchio; Città e Villaggio stessa taglia e forme diverse. Corrente = triangolino pieno sul lato, nella casella che riceve la discesa, per fiumi e pendenze; Ostacolo linea piena, Intralcio tratteggiata. SVG con gli stessi segni e colori dello schermo (ora anche pendenze e Corrente). «Livelli da generare» ne genera davvero fino a 10: aree annidate di 4 livelli, ognuna col suo rilievo (prima un rilievo solo: 10 chiesti, 4 ottenuti; 42 s, ora 20). A fine calcolo L è il livello più fine leggibile. Il calcolo si vede mentre gira (`live` nel motore, `liveLayer` in `raster.js`); via le animazioni a calcolo finito; idrologia dei dintorni in un worker, esagoni a fette. Ctrl + rotella: niente più slittamento di lato a L10, funziona anche sopra il pannello.
- **v0.22** (22 dic 2026): riordino del codice, nessun altro cambio visibile sullo schermo. `app.js` (1.150 righe) diviso in `core.js` (stato, mappa, geometria, classi), `draw.js` (disegno), `raster.js` (passi come immagini), `generate.js` (calcolo e dettaglio fine), `export.js` (SVG, PNG, GeoJSON) e `app.js` (interfaccia). Il disegno è descritto una volta sola (caselle, icone delle coperture, tratteggio dell'acqua, fiumi, strade, abitati) e due «pennelli», canvas e SVG, lo dipingono: l'SVG esportato ora ha anche le icone delle coperture e l'acqua a zigzag.
- **v0.21** (22 dic 2026): «Livelli da generare» (1-10: sotto finché il rilievo lo permette, poi sopra). Sagoma della zona da L1. Località OSM non più chieste in Base (passo lento, serviva solo al genius loci). Avvio: camera subito sull'area, onde d'attesa, passi 1-3 disegnati mentre il motore calcola. Seppia: tutta la mappa a esagoni monocolore, anche PNG/SVG. Simboli: campo a tratti dorati (direzione diversa tra vicine), bosco e roccia a triangolo, acqua a zigzag. Niente fiumi nelle caselle d'acqua. Legenda: Strada poi Sentiero, Ostacolo poi Intralcio. Via i bracci della Y dal pannello. Pulizia del codice (modalità «select» morta, funzioni vuote, crisi spenta).
- **v0.20** (22 dic 2026): «A» = zona poco più piccola dello schermo; a fine calcolo L passa al livello più fine caricato. Disegno progressivo (rilievo durante il calcolo, poi i passi e le caselle che compaiono a blocchi). Pulizia del rilievo (macchie di pochi pixel, anche in mare; isolotti sotto 2 ha). Tolta la copertura Abitato: Città (centro ≥ 2.000 ab) e Villaggio (≥ 150 ab/km² nella casella). Sentieri accesi e in legenda; legenda Strada senza bordo. Intralcio con un secondo tratteggio corto dalla parte bassa. «Centra qui» centra anche la griglia. Nuovo documento `docs/regole-elementi` (regole per elemento).
- **v0.19** (22 dic 2026): motore semplificato, solo Base (Semplice e Avanzato bloccati, WIP). Spenti genius loci, crisi, landa atlantica, ghiaccio, sabbia. Palude tolta: l'allagato diventa acqua. Umidità in 4 classi (arido, medio, umido, allagato) da TWI e HAND. Roccia da pendenza e aridità (>40°, o >30° se arido). Limite del bosco (Körner e Paulsen 2004): sopra, prato alpino.
- **v0.18** (22 dic 2026): bugfix usabilità. Un solo livello L (scala a destra o Shift + rotella), via il selettore nel pannello; cambiare L non muove la camera; la zona ha sempre la taglia di L. Causa vera di «L4 che diventa L6»: quando le caselle di L sarebbero sotto i 3 pixel il livello veniva alzato in silenzio, e con lui la zona. Clic destro: menu con «Centra qui», niente spostamento automatico. Seppia: tavolozza come le altre (colore = quota). Al livello della zona si vedono le 25 caselle figlie. Ultima versione con il motore completo (ramo `motore-completo`).
- **v0.17** (21 dic 2026): usabilità. La taglia della zona si sceglie a parte (riga Zona L4-L10, Alt + rotella, tasti 4-9 e 0) e non dipende più dallo zoom: con una mappa pronta il doppio clic riusava il livello della zona vecchia (L4 chiesto, L6 generato). A fine calcolo la camera inquadra la zona se è piccola o fuori schermo, livello automatico (prima la zona poteva restare un francobollo con pochi pallini, «vuota»). Icone e pallini non spariscono più mentre il dettaglio fine si scarica o se OSM non risponde. Clic destro = ricentra la mappa sul punto senza ricostruire, poi menu tecnico. Seppia a inchiostro: dal giallo carta al marrone scuro desaturato, leggibile col filtro luce blu; PNG e SVG esportati in seppia. Col tema scuro le tavolozze naturale e classica sono più scure. Manuale PDF dei calcoli.
- **v0.16** (18 dic 2026): la zona può essere anche L10 (si ricostruisce in circa 20 s con rilievo a zoom 4, ma a quella scala dice poco); fiume non navigabile = «Fiumiciattolo» (nome provvisorio).
- **v0.15** (18 dic 2026): doppio clic senza conferma; clic = sagoma ferma e scheda, altro clic la chiude; Shift + rotella e scala dei livelli inquadrano una casella intera al 90%; «Vai alla mappa»; ricaricare non rigenera più (il link a una zona si copia dal clic destro); Annulla toglie la sagoma; seppia di nuovo nella tavolozza; via i ponti, strada sopra il fiume e affiancata dove seguono lo stesso tratto; Fiume e Torrente; pendenze Intralcio e Ostacolo (stesso colore, forme diverse, niente in mare né sui bordi); legenda per categorie.
- **v0.14** (18 dic 2026): riordino dei flussi. Clic sinistro = flusso base (scheda, Ricostruisci, Indicazioni), clic destro = funzioni tecniche; doppio clic con mappa pronta chiede conferma (dentro la zona scende di un livello); Visualizzazione ridotta a «cosa dice il colore» (Quota, Coperture, viste tecniche Pendenza e Marcia) e chip delle linee; Seppia come interruttore in alto con le due opacità; «Altro» diventa il Diario della ricostruzione (passi, risultati, registro); via la selezione senza ricentrare e il campo coordinate (le coordinate si scrivono nella ricerca); siepi e mura spente nel dettaglio fine.
- **v0.13.1** (18 dic 2026): la sagoma sotto il mouse mostra solo la forma reale della casella, tratteggiata (via l'esagono di riferimento).
- **v0.13** (18 dic 2026): verbo unico «Ricostruisci»; Shift + rotella = livello, Ctrl + rotella = zoom a scatti; caselle mai sotto i 3 px (niente blocchi sui livelli bassi), dettaglio fine a pezzi con avanzamento; griglia a Y; strade e sentieri bianchi senza bordo; seppia monocromatica per tutta la carta; un link con la zona ricostruisce la mappa; scheda della casella sempre con gli stessi campi; visualizzazioni «Coperture» e «Quota».
- **v0.12** (17 dic 2026): una casella sola al livello della zona; zona minima L4; scala dei livelli con i quattro livelli generati; pannello con sezioni.
- Fino a v0.11: vedi la storia dei commit.

## Licenza

Codice con licenza [MIT](LICENSE). Dati, sfondi e librerie restano dei loro autori: OpenStreetMap (ODbL), rilievo Terrain Tiles su AWS, Esri, OpenTopoMap, Leaflet, d3.
