# HexMaps

Mappe a esagoni frattali per il gioco di ruolo su mappe storiche. Si sceglie una casella sulla mappa del mondo di oggi e l'app la trasforma nella versione storica (epoca e regione a scelta), con regole fisse: nessuna IA, nessun caso. Ogni casella si apre in 25 caselle più piccole e si raggruppa con altre 24 in una più grande.

Si apre `index.html` nel browser (anche in locale, con doppio clic) o da GitHub Pages. Serve internet: rilievo e località vengono scaricati al momento.

## Come si usa

1. **Zona.** Cerca un luogo, scegli la taglia (L6 25 km², L7 625 km², L8 15.625 km²), premi *Scegli la casella sulla mappa* e clicca. Il link nella barra dell'indirizzo (`#zona=L7:25:-42`) riapre la stessa casella.
2. **Epoca.** Archetipo regionale e anno danno densità, quota urbana, regime e fase; si possono correggere a mano. *Usa le località OSM* prende i paesi di oggi come indizio di quelli di allora (genius loci).
3. **Trasforma.** L'app scarica il rilievo, applica le regole e mostra i passaggi sul posto: partenza, acque, insediamenti, dove si apre la terra, copertura, strade, e infine la mappa a esagoni.
4. **Esagoni.** Zoomando si passa da un livello all'altro: le caselle grandi sono la somma esatta delle 25 piccole. Clic su una casella per i dettagli (classi, quota, pendenza, marcia, fiume, abitati). Colori per copertura (9 classi o 5 da tavolo), marcia o quota.
5. **Viaggio.** *Misura un percorso*: due clic, e l'app trova la strada più rapida sulle caselle storiche, con km, ore di marcia e giorni da 8 ore.
6. **Esporta** tutte le caselle generate in GeoJSON (si apre in QGIS o in altri strumenti), con id, padre e attributi.

L7 è la taglia consigliata. L6 dà più dettaglio (fino a caselle da 1.600 m²) ma città e strade dipendono dai dintorni, che restano fuori. L8 è più lenta (10-20 secondi) e scende fino a 1 km².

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

## La griglia

- **Proiezione equivalente** ETRS89-LAEA (EPSG:3035), centrata a 52°N 10°E, senza falso est e nord. Conserva le aree: una casella L5 è 1 km² ovunque. La vecchia proiezione piana attorno a Livorno allargava le caselle dell'8% in Bretagna e del 45% a 60°N.
- **Esagoni a punta in alto**, coordinate assiali (q, r); raggio `R = √(2·A / 3√3)`.
- **Arrotondamento cubico**: ogni punto cade nell'esagono giusto (prima circa il 16% dei punti finiva nella casella accanto, perché si arrotondavano q e r separatamente, cioè dei rombi).
- **Annidamento esatto.** Il padre di una casella è la casella del livello sopra con il centro più vicino; a parità vince sempre lo stesso verso. Ogni padre ha così esattamente 25 figli (un esagono di 19 caselle più 6 "denti", uno per lato), senza buchi né doppioni, a ogni livello. Per questo il contorno vero di una casella grande è un po' frastagliato: è quello che la mappa disegna in rosso e con le linee spesse.
- **Id stabili**: `L7:25:-42` (livello, q, r). L'origine è fissa, quindi lo stesso id indica sempre la stessa casella.

## Le regole storiche (in breve)

Dal solo rilievo: reticolo dei fiumi (anche quelli che entrano da fuori area), navigabilità, umido stagionale e palude persistente. Insediamenti per punteggio di sito (piano, difendibile, terra buona e acqua vicine, confluenze, fiumi navigabili, costa) più genius loci. Quanta terra si apre dipende dalla densità; dove, da fertilità e fatica per arrivarci; apertura e strade si ripetono a ciclo finché si stabilizzano. Strade maestre lungo i percorsi più facili tra città vicine, strade dove il traffico ripaga l'investimento, il resto sentieri. Copertura per regime (atlantico, continentale, mediterraneo, montano). Le soglie sono ipotesi da tarare su carte storiche.

Marcia per casella (ipotesi): Normale 5 km/h su strada o terreno aperto; Lenta 2,5 km/h in bosco, palude o pendenza media oltre il 20% (la funzione di Tobler dà circa 2,5 km/h già al 20% in salita); Ostacolo su acqua e roccia. Veloce resta una scelta del gruppo.

## File

- `index.html`: interfaccia.
- `js/grid.js`: griglia (proiezione, livelli, arrotondamento, padri e figli, id).
- `js/engine.js`: motore delle regole storiche.
- `js/data.js`: dati (rilievo Terrarium su AWS, località OpenStreetMap via Overpass).
- `js/app.js`: mappa, scelta della zona, passaggi, caselle, percorsi, esportazione.

Dati: rilievo Terrarium (Mapzen, AWS Open Data), © contributori OpenStreetMap, sfondi OpenStreetMap, OpenTopoMap, Esri.
