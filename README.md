# HexMaps

Mappe a esagoni frattali per il gioco di ruolo su mappe storiche. Si sceglie una casella sulla mappa del mondo di oggi e l'app la trasforma nella versione storica (epoca e regione a scelta), con regole fisse: nessuna IA, nessun caso. Ogni casella si apre in 25 caselle più piccole e si raggruppa con altre 24 in una più grande.

Si apre `index.html` nel browser (anche in locale, con doppio clic) o da GitHub Pages. Serve internet: rilievo e località vengono scaricati al momento.

## Come si usa

1. **Zona.** Tre modalità del cursore (pulsanti in alto, tasti 1, 2, 3): *Esplora* muove la mappa, *Cartografo* sceglie la zona, *Ispeziona* legge le caselle. In Cartografo, sotto il mouse c'è il contorno della zona; Shift + rotella (o la scala a destra) ne cambia la taglia, un clic la ferma, *Ricostruisci* o il doppio clic la calcolano. Il punto diventa il centro della griglia. Barra spaziatrice = mano al volo, Esc = indietro. Clic destro: menu tecnico. Il calcolo gira in un Web Worker: avanzamento nel pulsante, che serve anche ad annullare. Il link (`#centro=43.31880,11.33080&zona=L7:0:0`) riapre la stessa zona.
2. **Epoca.** Tre livelli di input; se li cambi dopo aver generato si evidenzia *Ricostruisci di nuovo* (in cima al pannello, con *Scarta la mappa*). *Base*: basta la zona, anno 1300 e archetipo regionale dedotto dall'area (quota, pendenza, posizione). *Semplice* (regione ed epoca): scegli archetipo e anno. *Avanzato*: correggi densità, quota urbana, regime e fase, e le manopole del motore. *Usa le località OSM* prende paesi di oggi e segni di storia (castelli, mura, abbazie, cattedrali) come indizio dei siti di allora (genius loci).
3. **Trasforma.** L'app scarica il rilievo, applica le regole e mostra i passaggi sul posto: partenza, acque, insediamenti, dove si apre la terra, copertura, strade, mappa cartografica e infine la mappa a esagoni.
4. **Esagoni.** A fine calcolo si passa a Ispeziona. Si vede un livello solo, quello scelto sulla scala (*A* = il più fine che si legge). Clic su una casella per i dettagli. *Inquadra la mappa* mostra tutto, *Vai al centro* porta alla casella centrale al livello più basso con dati. *Scarta la mappa* torna alla vista normale.
5. **Dettaglio L1-L2.** Subito per la casella L4 al centro, poi automatico: scegliendo L1 o L2, le caselle L4 in vista prendono le forme fini di OpenStreetMap (edifici antichi, chiese, mura, boschi, campi, siepi, acque), filtrate per plausibilità storica.
6. **Viaggio.** Come un navigatore: cerca un luogo o clicca sulla mappa, poi *Indicazioni da qui*. La ricerca diventa una lista di tappe: aggiungi le altre cercandole o cliccando sulla mappa, riordinale, toglile. Sulla mappa storica il percorso evita gli ostacoli; fuori, è una linea di caselle a passo Normale. Km, ore di marcia e giorni da 8 ore.
7. **Esporta** in GeoJSON (tutte le caselle con id, padre e attributi), SVG (mappa a esagoni vettoriale) o PNG (il passaggio in vista).

Tutte le regole, le soglie e le fonti dei dati sono in [COME-FUNZIONA.md](COME-FUNZIONA.md), che si apre anche dall'app con *Come funziona*. Il manuale della generazione (regole e calcoli, con l'etichetta scientifico / approssimazione / scelta) sta nel vault del progetto, `other/HEXMAPS-MANUALE-GENERAZIONE.md`; le copie HTML e PDF che stavano in `docs/` sono nella storia fino alla v0.23.

Sotto L6 le regole usano i dintorni (la casella L6 che contiene la zona) e il dettaglio fine viene da OpenStreetMap.

## Versioni

Ogni build ha un numero (in alto nel pannello, accanto al titolo) e un tag git `vX.Y`.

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

## Da fare (aperto al 22 dic 2026)

- **Decidere le prove A/B** del pannello Debug: quota in grigi o bianco con curve. Poi togliere il pannello.
- **Confronto con carte storiche** dei livelli alti (rilievo o media dei figli): la media è scelta per ora, va controllato che non perda il dettaglio del rilievo.
- **Rilievo preparato una volta sola**, già pulito: proposta in attesa (dettagli nel vault, `HEXMAPS-MAPPE-STORICHE`).
- **Usabilità, da riprovare dopo la v0.17**: le cause trovate (livello della zona, zona minuscola a fine calcolo, icone sparite durante il dettaglio fine) sono corrette; se la zona appare ancora vuota o incoerente, annotare zona, livello e zoom per riprodurlo. Le linee bianche a zig-zag sono i bordi delle caselle (visibili da 8 px in su): valutare se toglierli o attenuarli.
- Overpass (OpenStreetMap) risponde spesso con errore 502: oggi serve solo al dettaglio fine L1-L2 (le località non si chiedono più in Base dalla v0.21). Valutare un secondo server o un messaggio più evidente.
- Dettaglio fine: ogni casella L4 è una richiesta a Overpass; con zone grandi e livello fine bloccato sono decine di richieste.
- Tavolozze chiaro/scuro per tema: prima versione (tinte più scure col tema scuro); da rivedere a occhio.
- Nome del fiume non navigabile: «Fiumiciattolo» è provvisorio, da cambiare.
- Altre mappe oltre alla Terra: ArPlagenn (la Terra con modifiche), Pangea, mondi fantasy. Idea: una pipeline che produca un rilievo in stile aperto (stesso formato del DEM Terrarium, più fiumi e costa) da caricare al posto della Terra. Lì la L10 avrebbe senso. Se la L10 resta inutile sulla Terra, si può discutere un sistema a 9 livelli.
- Diario della ricostruzione: dettagliare decisioni del motore, statistiche e scoperte della mappa attuale.
- Taratura sulle aree di riferimento (Bretagna, Fiandre e Borgogna restano aree di test congelate).

## Il codice

Pagina statica, nessuna build: `index.html` carica i file di `js/` nell'ordine seguente.

| File | Contenuto |
|:--|:--|
| `grid.js`, `engine.js`, `data.js` | griglia frattale (LAEA), motore delle regole (gira in un Web Worker), rilievo e dati OSM |
| `core.js` | stato (`st`), mappa Leaflet, livelli, geometria delle caselle, classi di copertura e terreno; espone tutto su `window.HM` |
| `draw.js` | disegno: le forme descritte una volta sola, il pennello canvas (schermo) e il pennello SVG (export); parti solo canvas (griglia, dettaglio fine, percorso) |
| `raster.js` | i passi 1-7 come immagini sul posto, il calcolo dal vivo (`liveLayer`) |
| `generate.js` | aree annidate (`planZone`), scarico del rilievo, motore, passaggio agli esagoni (`hexify`), dettaglio fine L1-L2, prova A/B dei livelli alti (`applySource`) |
| `export.js` | SVG, PNG, GeoJSON |
| `app.js` | interfaccia: modalità del cursore, sfondi, ricerca, pannello, Debug, scheda, viaggio, legenda |

Per cambiare un simbolo si modifica la funzione della classe in `GLYPH` (`draw.js`): lo schermo e l'SVG la usano entrambi. Trame (acqua, campi) in `TEX`, colori e bianco e nero in `INKS`. La guida dentro `index.html` è la copia di `COME-FUNZIONA.md`: si cambia il `.md` e si rigenera.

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

## Gli strati di una casella

Come nei layer di OpenStreetMap, ogni casella ha tre strati separati.

- **Terreno**: quota media e pendenza media. Classi (ipotesi): pianura sotto il 5%, collina sotto il 15%, montagna sotto il 35%, ripido oltre.
- **Copertura**, cioè cosa c'è sopra (il colore della casella, la classe più presente): abitato, seminativo, colture permanenti, prato e pascolo, landa e macchia, bosco, palude, acque interne, roccia nuda, mare. L'abitato colora la casella solo se ne copre almeno il 40%; sotto, è un simbolo.
- **Elementi**, disegnati sopra: fiumi (da centro a centro, più spessi con il bacino; blu scuro se navigabili) con la Corrente, un triangolino sul lato da cui l'acqua entra nella casella sotto; strade e sentieri (niente strade sull'acqua); ponti; case solo dove l'abitato è la classe prevalente della casella, nomi delle città.

Il colore delle caselle si sceglie tra copertura (predefinito), terreno, marcia e quota media.

## La griglia

- **Proiezione equivalente**: azimutale di Lambert sull'ellissoide GRS80. Conserva le aree: una casella L5 è 1 km² ovunque. La griglia mondiale è centrata a 52°N 10°E (come EPSG:3035, senza falso est e nord). Una mappa di gioco può essere centrata su qualsiasi punto: lì le caselle sono regolari e orientate a nord, e si storcono solo lontano dal centro. La vecchia proiezione piana attorno a Livorno allargava le caselle dell'8% in Bretagna e del 45% a 60°N.
- **Esagoni a punta in alto**, coordinate assiali (q, r); raggio `R = √(2·A / 3√3)`.
- **Arrotondamento cubico**: ogni punto cade nell'esagono giusto (prima circa il 16% dei punti finiva nella casella accanto, perché si arrotondavano q e r separatamente, cioè dei rombi).
- **Annidamento esatto.** Il padre di una casella è la casella del livello sopra con il centro più vicino; a parità vince sempre lo stesso verso. Ogni padre ha così esattamente 25 figli (un esagono di 19 caselle più 6 "denti", uno per lato), senza buchi né doppioni, a ogni livello. Per questo il contorno vero di una casella grande è un po' frastagliato: è quello che la mappa disegna in rosso e con le linee spesse.
- **Id**: `L7:25:-42` (livello, q, r), sempre insieme al centro della griglia. Con lo stesso centro, lo stesso id indica sempre la stessa casella.

## Le regole storiche (in breve)

Dal solo rilievo: reticolo dei fiumi (anche quelli che entrano da fuori area), navigabilità, umido stagionale e palude persistente. Insediamenti per punteggio di sito (piano, difendibile, terra buona e acqua vicine, confluenze, fiumi navigabili, costa) più genius loci. Quanta terra si apre dipende dalla densità; dove, da fertilità e fatica per arrivarci; apertura e strade si ripetono a ciclo finché si stabilizzano. Strade maestre lungo i percorsi più facili tra città vicine, strade dove il traffico ripaga l'investimento, il resto sentieri. Copertura per regime (atlantico, continentale, mediterraneo, montano). Le soglie sono ipotesi da tarare su carte storiche.

Marcia per casella (ipotesi): Normale 5 km/h su strada o terreno aperto; Lenta 2,5 km/h in bosco, palude o pendenza media oltre il 20% (la funzione di Tobler dà circa 2,5 km/h già al 20% in salita); Ostacolo su acqua e roccia. Veloce resta una scelta del gruppo.

## File

- `index.html`: interfaccia.
- `js/grid.js`: griglia (proiezione, livelli, arrotondamento, padri e figli, id).
- `js/engine.js`: motore delle regole storiche, tutto dentro `HM_ENGINE()` perché giri anche in un Web Worker (in `app.js`, `runEngine`; se il worker non parte si calcola nella pagina).
- `js/data.js`: dati (rilievo Terrarium su AWS, località OpenStreetMap via Overpass).
- `js/app.js`: mappa, scelta della zona, passaggi, mappa cartografica, caselle, dettaglio fine, viaggio, esportazione.
- `COME-FUNZIONA.md`: regole e soglie (la stessa guida è dentro `index.html`).

Dati: rilievo Terrarium (Mapzen, AWS Open Data), © contributori OpenStreetMap, sfondi OpenStreetMap, OpenTopoMap, Esri.
