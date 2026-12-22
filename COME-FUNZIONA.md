# Come funziona

## Che cosa fa, e che cosa non fa

HexMaps **non ricostruisce la mappa di un'epoca passata**: non ha archivi storici e non sa com'era davvero un luogo. **Crea una mappa plausibile**: come sarebbe usato il territorio di oggi da una società pre-industriale, con le sue logiche economiche e sociali (quanta gente c'è, dove conviene abitare, quanta terra serve per mangiare, dove conviene fare strade).

La risorsa principale è il **rilievo** di oggi: da quote e pendenze vengono fiumi, paludi, siti buoni per abitare e fatica per muoversi. Le opere moderne non entrano nel calcolo (strade, città e coltivi di oggi non vengono usati come dati). Il rilievo moderno però contiene ancora dighe, invasi, argini, bonifiche e cave: un invaso copre la valle originale, che non si può ricostruire. È un limite dichiarato.

**Genius loci** è la tecnica con cui il sistema tiene conto di alcuni elementi moderni e li fa pesare sulla generazione. Dove oggi c'è un paese, probabilmente un insediamento c'era già; dove ci sono mura, una cattedrale, un castello o un'abbazia, quel luogo contava. Questi elementi non vengono copiati: aumentano il punteggio dei siti vicini.

**Motore semplificato (v0.19).** Per ora si ricostruisce solo con **Base**; Semplice e Avanzato restano visibili ma bloccati (lavori in corso). Spento tutto ciò che non si può dimostrare: genius loci (peso 0), crisi, landa atlantica, ghiaccio e sabbia. Non c'è più la classe Palude: il suolo allagato si genera come acqua. L'umidità del suolo ha quattro classi: arido (il 30% più asciutto della zona, dall'indice TWI), medio, umido (falda vicina, dall'indice HAND), allagato (acqua). La roccia dipende da pendenza e umidità: oltre 40° ovunque, oltre 30° se il suolo è arido. Sopra il limite del bosco (circa 2.100 m nelle Alpi, più basso verso nord) il bosco diventa prato alpino. La versione completa resta nel ramo `motore-completo` (v0.18).
**Livelli da generare** (v0.23, pannello Regole): quanti livelli calcolare in tutto, da 1 a 10 (predefinito 4). Si scende sotto la zona fino al livello più fine che il rilievo permette (L3, o L4 vicino all'equatore); i livelli che mancano vanno sopra. Un rilievo solo regge 4 livelli, perché ogni livello in più chiede 25 volte i pixel: fino alla v0.22 chiederne 10 ne dava 4. Oltre i 4 il calcolo si fa quindi in aree annidate, una dentro l'altra, ognuna con il suo rilievo. Con 10 livelli attorno a una zona L6: L3-L6 sulla zona, L6-L9 e L7-L10 attorno; prima arriva la zona, poi i dintorni. L1 e L2 li dà il dettaglio fine di OpenStreetMap, quando ti avvicini. I livelli piccoli esistono quindi solo attorno al punto scelto: fuori si vedono le caselle più fini dell'area più larga.

**Avvio della ricostruzione** (v0.23): quello che si vede è lo stato vero del calcolo, non un'animazione a calcolo finito. Il rilievo compare un pezzo per volta mentre si scarica; poi l'acqua che riempie il terreno, i fiumi che crescono da monte a valle, la terra raggiunta dai villaggi, le strade tracciate una dopo l'altra, le coperture, le caselle riga per riga. Alla fine non c'è più attesa: la mappa è già lì. La camera segue il calcolo finché non la muovi tu.

**Simboli** (v0.23): l'unica misura è la casella. Simboli, righe dell'acqua e dei campi, fiumi, strade e pendenze sono frazioni della sua larghezza: lo zoom ingrandisce tutto insieme e il rapporto resta uguale. Ogni simbolo sta nel cerchio inscritto nell'esagono, lo riempie quasi tutto e ha un ingombro simile agli altri. Campo = tratteggio incrociato color ocra, un colore solo, che continua da una casella all'altra come l'acqua. Bosco = triangolo. Roccia = semicerchio, come una collinetta. Acqua = righe blu a zigzag. Città = torre tra due case, Villaggio = una casa: stessa taglia, forme diverse; dove c'è un abitato non si disegna la copertura. Sotto i 12 pixel per casella il simbolo diventa un pallino. I fiumi non si disegnano nelle caselle d'acqua e si fermano alla costa. L'SVG esportato ha gli stessi segni e gli stessi colori dello schermo.


Tutto è deterministico: stessa zona e stessi parametri danno la stessa mappa. Nessuna IA, nessun caso. **Tutte le soglie sono ipotesi** (ordini di grandezza da letteratura e buon senso), da tarare su carte storiche.

## Scegliere la zona

La griglia è nascosta (il pulsante ⬡ la mostra: solo le Y agli incroci di tre caselle). Passando col mouse, sotto il puntatore compare la zona che il doppio clic ricostruirebbe, con un'etichetta («Zona L6 · 25 km²»): ha sempre la taglia del livello L scelto, da L1 a L10 (v0.21); tratteggiato, solo il contorno frastagliato dei suoi 25 figli, cioè l'area che la casella rappresenta davvero e che verrà ricostruita (a L1 l'esagono stesso). Lo sfondo (OpenStreetMap, satellite, rilievo...) ha la sua opacità, accanto al menu: abbassandola sfuma verso il bianco o il nero del tema; a zero resta solo la mappa storica. Rotella: zoom della mappa. **Un solo livello L** (v0.18), scelto sulla scala a destra o con Shift + rotella, uno alla volta: è insieme la taglia della prossima zona e il livello delle caselle. Cambiare L non muove mai la camera. «A» = L segue lo zoom: è il livello la cui casella è poco più piccola dello schermo (v0.20). L cambia solo per una scelta dell'utente, con un'eccezione: a fine calcolo passa al livello più fine che si legge a quello zoom, così la scala dice quello che si vede (se durante il calcolo hai scelto tu un livello, resta il tuo). Se a un certo zoom le caselle di L sarebbero sotto i 3 pixel, si disegnano a un livello più grande, ma L e la zona restano quelli scelti (fino alla v0.17 il livello veniva alzato in silenzio: si sceglieva L4, si allontanava la camera e usciva L6). Ctrl + rotella: zoom a scatti, ogni scatto porta allo zoom del livello successivo. Vale su tutta la pagina, anche col mouse sopra il pannello o la legenda (v0.23). Le caselle non scendono mai sotto i 3 pixel: da lontano si disegna il primo livello leggibile. Il pulsante ⬡ mostra la griglia intera.

**Doppio clic** su un punto: ricostruisce subito quella casella. È come un clic singolo seguito da «Ricostruisci». Con una mappa già pronta la scarta e procede, senza conferma: la zona nuova ha sempre la taglia scelta, centrata sul punto (fino alla v0.16 riusava il livello della zona vecchia: si chiedeva L4 e usciva L6). Un clic singolo apre la scheda e ferma la sagoma su quel punto; un altro clic sulla mappa chiude la scheda. La zona va da L4 a L10. La L10 (circa 10 milioni di km²) si può ricostruire, ma a quella scala il rilievo dice poco: le regole sono pensate per regioni, non per continenti. Ha più senso con mappe di mondi diversi dalla Terra (idea per il futuro).

**Clic sinistro e clic destro** (principio di progetto, deciso da Michele): il clic sinistro tiene il flusso base, per chiunque: scheda della casella, «Ricostruisci» (ricentra la griglia da solo) e «Indicazioni». Il clic destro apre, dove si clicca, il menu delle funzioni tecniche e non immediate: oggi «Centra qui» (centra camera e griglia esagonale: senza mappa la griglia riparte dal punto, con una mappa la camera va al centro della casella sotto il punto), «Copia le coordinate» e «Copia il link», in futuro ricalcoli, download e ricerche della singola casella. Una funzione nuova va nel destro se serve a chi smanetta, nel sinistro se serve a tutti.

Clic su una casella: oltre alle informazioni c'è «Ricostruisci». Il punto cliccato diventa il centro della griglia (la casella 0:0 di ogni livello, regolare e centrata lì) e la casella attorno diventa la zona, con la taglia scelta (da L4 a L10), più 3 livelli sotto. La sagoma che segue il mouse mostra proprio la casella che verrà generata. Al livello della zona vedi una sola casella, la media di tutta la zona; nella scala a destra i quattro livelli generati sono tinti d'ottone. Sotto L6 le regole girano comunque sulla casella L6 che contiene la zona, perché città, strade e fiumi hanno bisogno dei dintorni; per le zone fino a L5 il dettaglio fine da OSM parte subito su tutta la zona. La generazione parte subito in modalità Base e si apre il pannello. Il calcolo gira in background: il pulsante in cima mostra l'avanzamento («Ricostruendo… 44% · Annulla») e cliccandolo si ferma. Durante il calcolo si vede il rilievo comparire a blocchi; a calcolo finito i passi scorrono uno dopo l'altro e poi le caselle compaiono a gruppi (v0.20). A mappa pronta, se la zona sullo schermo è piccola (meno di metà schermo) o esce dai bordi, la camera la inquadra; L passa al livello più fine calcolato (una zona L9 mostra le caselle L6). Al livello della zona si vedono le sue 25 caselle figlie, mai una casella sola.

Le due opacità, dello sfondo e della mappa ricostruita (vale per tutto, anche fiumi e strade), stanno vicine nella barra in alto, con il tema. In cima al pannello, a mappa pronta: «Ricostruisci di nuovo» (si evidenzia se cambi modalità o parametri: le opzioni non cambiano la mappa finché non rigeneri) e «Scarta la mappa» (toglie anche il contorno della zona).

## Input

- **Base**: solo la zona. Anno 1300, archetipo dedotto dall'area.
- **Semplice** (regione ed epoca): archetipo (o automatico) e anno.
- **Avanzato**: densità, quota urbana, regime, fase e le manopole delle regole.

**Archetipo dedotto dall'area** (ipotesi): montano se la quota media supera 700 m o la pendenza media il 25%; mediterraneo sotto 44,6°N nel bacino mediterraneo; atlantico sulla facciata atlantica (ovest di 1,5°W sopra 42°N, o ovest di 2,5°W sopra 51°N); Europa centrale a est di 9°E sopra 46,5°N; altrimenti pianura nord-occidentale.

**Gli archetipi** non cambiano le regole di posizione: danno la demografia per anno (densità, quota urbana, fase) e il regime agrario (come si divide la terra aperta). Densità in ab/km² e quota in città:

| Archetipo | Regime | 1000 | 1300 | 1348 | 1400 | 1500 | 1700 | 1850 |
|:--|:--|--:|--:|--:|--:|--:|--:|--:|
| Pianura cerealicola nord-occidentale | continentale | 15 / 4% | 40 / 12% | 42 / 12% | 25 / 12% (crisi) | 30 / 12% (crisi) | 42 / 13% | 62 / 18% |
| Atlantico di bocage e landa | atlantico | 9 / 3% | 26 / 7% | 28 / 7% | 17 / 8% (crisi) | 20 / 8% (crisi) | 32 / 9% | 48 / 12% |
| Mediterraneo collinare | mediterraneo | 15 / 6% | 45 / 20% | 48 / 20% | 25 / 19% (crisi) | 30 / 18% (crisi) | 38 / 17% (crisi) | 58 / 20% |
| Montagna alpina e appenninica | montano | 4 / 2% | 10 / 3% | 11 / 3% | 7 / 3% (crisi) | 8 / 4% (crisi) | 13 / 4% | 19 / 5% |
| Sabbie e paludi povere | atlantico | 4 / 2% | 10 / 3% | 11 / 3% | 6 / 4% (crisi) | 7 / 4% (crisi) | 9 / 5% (crisi) | 14 / 6% |
| Europa centrale di colonizzazione | continentale | 6 / 2% | 20 / 8% | 22 / 8% | 15 / 9% (crisi) | 17 / 9% (crisi) | 20 / 9% (crisi) | 45 / 14% |

La fase è "crisi" quando la densità è sotto il 92% del massimo raggiunto prima (per esempio dopo la peste). Limite noto: la crisi resta finché non si torna al vecchio massimo.

## Le regole, passo per passo

| Passo | Regola | Soglie (ipotesi) |
|:--|:--|:--|
| Acque | L'acqua scende lungo la pendenza massima; dove il bacino supera una soglia nasce un corso d'acqua. I fiumi che entrano da fuori zona si calcolano su un rilievo più largo e grossolano. | nascita 4,3 km² (manopola); fiumi in entrata da 300 km²; larghezza 1,5·√bacino m |
| | Navigabile: bacino grande e pendenza minima. | oltre 3.000 km² e sotto lo 0,1% su 8 km |
| | Lago: superficie piatta del rilievo (l'acqua ha quota costante) che sta più in basso delle rive; le conche chiuse senza superficie piatta restano umide, non acqua (nelle pianure il rilievo ha buche finte: città, cave, rumore). Mare: terre sotto 0,3 m collegate al bordo. | piatto entro 5 cm, almeno 0,3 km², al massimo il 10% delle rive più basso di 1,5 m |
| Umido | Umido stagionale: poco sopra il fiume e quasi piano, o in conca. Palude persistente: conche e fondovalle quasi a livello del fiume. | umido sotto 3 m sul fiume (manopola) e pendenza sotto 2°; palude: conca oltre 0,8 m o sotto 0,8 m sul fiume, pendenza sotto 1° |
| Fertilità | Umidità del suolo a campana (né troppo secco né troppo bagnato), lisciata a scala di campo, per pendenza. | campana sull'indice topografico di umidità, picco al 70° percentile; pendenza: fattore exp(-(pendenza/8°)²) |
| Siti | Punteggio = costruibile × difendibile × terra buona entro 2,5 km × acqua vicina × bonus. | costruibile sotto 5°; difendibile fino a 15 m sopra la media di 1 km; bonus confluenza +60%, fiume navigabile +50%, costa +40%; umido ×0,6 |
| Genius loci | Ogni località OSM si aggancia al sito migliore entro 300 m; il suo punteggio viene moltiplicato per 1 + peso × (tipo + 0,3 × segni storici). | tipo: city 1, town 0,6, village 0,3, hamlet 0,1; segni storici: mura e cattedrali 3, castelli e abbazie 2, forti 1, chiese storiche, manieri, torri e siti archeologici 0,5 (fino a 4); peso 1 (manopola) |
| | Senza OSM, o con troppe poche località, i villaggi sono i siti migliori del solo rilievo. | un villaggio ogni 180 ab rurali (manopola); almeno 2 km tra villaggi |
| Città | Quante: la popolazione urbana si divide per rango (la prima città ha la quota più grande, la seconda la metà, e così via) finché ogni città supera la taglia minima. Quali: i punteggi migliori, distanti tra loro. | taglia minima 2.000 ab, distanza 10 km (manopole) |
| Popolazione | Città per rango; abitanti rurali divisi tra i villaggi in proporzione al punteggio. In crisi spariscono i villaggi peggiori. | frazioni ×0,3; crisi: −15% dei villaggi |
| Apertura | La densità dice quanta terra è aperta (coltivi, prati, pascoli); il punteggio dice dove: fertilità × gente raggiungibile, misurata a fatica. | 0 ab/km² → 10%, 5 → 15%, 15 → 30%, 30 → 50%, 60 → 67%, 120 → 80%; fatica: costo 1 + 0,5·(pendenza%/8)², umido +2, grandi fiumi +6; scala 2 km (manopola) |
| Strade | Ogni abitato si collega ai vicini senza nessuno in mezzo, sul percorso meno faticoso (più facile nell'aperto). Strada se il traffico (popolazioni / distanza²) ripaga l'investimento, altrimenti sentiero. Sulla mappa due sole classi: strada (le strade e i percorsi più facili tra città vicine, che il motore tratta a parte) e sentiero. Niente strade sull'acqua: le rotte per mare o per lago richiedono un segno proprio, non ancora fatto. Ponti sulle maestre sopra i fiumi maggiori. | quota di strade 8% + densità/150 + quota urbana/80, tra 12% e 60% (× manopola); ponti da 100 km² |
| Ciclo | Con le strade si arriva prima ai campi: si riapre la terra, si ritracciano le strade, finché l'aperto cambia meno dell'1%. | al massimo 5 giri |
| Copertura | La terra aperta si divide secondo il regime: colture permanenti sui versanti al sole, seminativo sul meglio, landa sul peggio, il resto prato. Il resto è bosco; nel regime atlantico la metà più asciutta del resto è landa. Dopo una crisi, la terra abbandonata torna landa. Palude dove l'umido non è aperto; roccia nuda sopra 35°. | seminativo / permanenti / prato / landa: atlantico 50/0/30/20, continentale 68/4/25/3, mediterraneo 52/18/25/5, montano 30/2/63/5 (%) |

## Dalle celle agli esagoni

- Ogni casella del livello più fine prende le celle del rilievo che vi cadono dentro; le caselle grandi sono la somma esatta dei loro 25 figli.
- **Copertura**: la classe più presente; l'abitato colora la casella solo se ne copre almeno il 40%.
- **Terreno**: dalla pendenza media; pianura sotto il 5%, collina sotto il 15%, montagna sotto il 35%, ripido oltre.
- **Elementi**: fiumi da centro a centro verso valle, con un ">" sul lato da cui l'acqua esce; strade lungo i percorsi del motore; ponti, città e villaggi.
- **Marcia**: Normale 5 km/h su strada o terreno aperto; Lenta 2,5 km/h in bosco, palude o pendenza media oltre il 20% (funzione di Tobler); Ostacolo su acqua e roccia.

**Esempio di quante città.** Zona L7 (625 km²), densità 45 ab/km², 20% in città: circa 5.600 abitanti urbani. Con una città sola: 5.600 abitanti, sopra la taglia minima. Con due: la prima 3.750, la seconda 1.875, sotto i 2.000. Quindi esce una città. Con 30% in città o densità doppia ne escono due o tre. Se non ci sono abbastanza siti buoni a 10 km l'uno dall'altro, le città sono meno.

## Mappa cartografica (passaggio 7)

La stessa mappa storica, disegnata come una carta e non come pixel: copertura ammorbidita (una cella isolata prende la classe della maggioranza delle 8 vicine, acque e abitati esclusi), colori tenui, rilievo ombreggiato sotto, fiumi come linee lungo la discesa (spessore dal bacino), strade del motore come linee morbide con bordo, ponti, città (cerchio bianco) e villaggi (punto) con il nome, senza sovrapposizioni. È per guardare, stampare e orientarsi; per giocare si usano gli esagoni. Esportazione: PNG del passaggio in vista; SVG vettoriale e PNG della mappa a esagoni; GeoJSON di tutte le caselle.

## Dettaglio fine L1-L3

Le regole del motore lavorano su celle da 15-60 m: sotto L4 (4 ha) direbbero sempre la stessa cosa, e caselle generate da regole generiche finirebbero tutte uguali. Per questo il dettaglio fine **non si inventa**: viene dalle forme reali di OpenStreetMap, filtrate per plausibilità storica. È automatico: quando lo zoom arriva a L3 o sotto, dentro la zona generata, l'app scarica le forme OSM delle caselle L4 in vista (una richiesta Overpass di pochi ettari o km²) e le ridisegna; le caselle già fatte restano in memoria. Così funziona per qualsiasi taglia di zona, senza scaricare tutto in anticipo.

| Forma OSM | Diventa | Filtro storico |
|:--|:--|:--|
| Chiese, cattedrali, castelli, monasteri, torri, edifici con tag storico | Abitato | sempre |
| Altri edifici, aree residenziali | Abitato | solo entro 200 m da un abitato del motore; altrove si ignora (espansione moderna) |
| Case e annessi rurali (farm, barn) | Abitato | solo dove il motore dice terra aperta |
| Campi, vigne, oliveti, frutteti, prati, pascoli, brughiere | la classe aperta corrispondente | solo dove il motore non dice bosco o palude (lì la radura è moderna) |
| Boschi | Bosco | sempre (un bosco di oggi in terra aperta è un boschetto plausibile) |
| Zone umide, rocce | Palude, Roccia | sempre |
| Fiumi e torrenti (linee), specchi d'acqua | Acque interne | invasi e bacini artificiali esclusi; canali e fossi esclusi |
| Siepi, filari, mura | elementi disegnati sopra | siepi e filari ovunque, mura se storiche |
| Strade di oggi | non usate | le strade restano quelle del motore |

Dove OSM non ha forme resta la classe del motore, interpolata tra le quattro celle vicine: i bordi diventano curve morbide invece di quadrati da 15-60 m, ma non contengono informazione nuova. Per questo L1 (1,7 m) è preciso solo dove OSM ha forme: edifici, campi, boschi e acque sono mappati al metro; altrove L1 ripete la cella del motore. L3 e L2 sono la somma esatta dei loro 25 figli.

## Viaggio

Come un navigatore. La ricerca in alto serve a muoversi: porta la mappa sul luogo e ne apre le informazioni. Da lì (o dal clic su una casella, «Indicazioni da qui» apre l'itinerario: una lista di tappe al posto della ricerca. Le tappe si aggiungono cercandole nel campo «Aggiungi una tappa», scrivendo lat, lng o cliccando sulla mappa; si riordinano con le frecce e si tolgono con la croce; la ✕ in alto chiude l'itinerario. Sulla mappa storica il percorso cerca il tempo minimo tra le caselle (A*), evitando gli ostacoli. Fuori dalla zona generata, o senza mappa, è una linea di caselle a passo Normale (5 km/h). Il riepilogo dà km, ore di marcia e giorni da 8 ore, tappa per tappa.

## Da dove vengono i dati

| Dato | Fonte | Licenza e limiti |
|:--|:--|:--|
| Rilievo | Terrain Tiles «Terrarium» su AWS Open Data (Mapzen; fonti SRTM, EU-DEM e altre) | aperti, con attribuzione; ripiego possibile: Copernicus DEM 30 m |
| Località, segni storici, forme fini | OpenStreetMap via Overpass | dati ODbL, citare «© OpenStreetMap contributors»; Overpass è un servizio gratuito con limiti d'uso |
| Ricerca dei luoghi | Nominatim (OpenStreetMap) | gratuito, al massimo una richiesta al secondo |
| Sfondi | OpenStreetMap, OpenTopoMap, Esri | ognuno con le sue condizioni d'uso (Esri da verificare per un uso pubblico) |

## Regola: un canale, un significato

- **Colore** = quota (stile B), su scala assoluta. Tre palette: verde e ocra, classica (azzurro, verde, marrone), seppia. Seppia (v0.21): la quota usa la tavolozza seppia (dal giallo carta a 0 m al marrone inchiostro a 2.500 m) e tutto il resto della mappa a esagoni (acqua, fiumi, icone, strade, pendenze, abitati) passa in un solo colore, toni seppia, con lo stesso filtro: niente verde né blu. Resta leggibile con il filtro luce blu all'80-90%. PNG e SVG escono uguali. Col tema scuro tutte le tavolozze scendono del 20% di luminosità.
- **Icona** = copertura, una per casella, la prevalente. Nomi in una parola: Abitato, Campo, Frutteto (vigne, oliveti, frutteti), Prato, Landa, Bosco, Palude, Acqua, Roccia. Mare e acque interne sono un solo concetto, Acqua (tratteggio): dolce o salata si capisce dal contesto.
- **Lato tra due caselle** = pendenza (ipotesi): salto di quota media diviso la distanza tra i centri. Dal 20% *Intralcio* (linea tratteggiata), dal 40% *Ostacolo* (linea piena), sempre lungo il lato. Soglie dello SlopeStep di HexMaps (al 20% la funzione di Tobler dà già circa metà della velocità in piano). Niente pendenze verso l'acqua né sulle caselle parziali al bordo dell'area, la cui quota media è falsata. Ai livelli grandi la media appiattisce i salti: è coerente con la scala.
- **Corrente** (v0.23) = il verso della discesa, un triangolino pieno nella casella che la riceve: base al centro del lato, punta verso il centro della casella più bassa. Accanto a un fiume (blu) dice dove va l'acqua, accanto a una pendenza (rosso) dice da che parte si scende. Uno solo per lato: se ci sono fiume e pendenza vale il fiume.
- **Linee** = fiumi e strade. **Testo** = nomi.
- **Uso** (pascolo, legna, pesca...) non va sulla mappa: è nella scheda della casella.
- **Caselle sotto i 16 px**: al posto dell'icona c'è un pallino del colore della copertura (scelta di Michele dal mockup): il colore di fondo resta la quota.

Terreno (pendenza media della casella): Piano, Colle, Monte, Dirupo.

### Ghiaccio e Sabbia (spenti dalla v0.19; regole del motore completo)

- **Ghiaccio**: sopra il limite delle nevi perenni, che scende con la latitudine (Alpi a 46°N circa 2.900 m oggi, Norvegia a 61°N circa 1.500 m: circa 93 m in meno per grado) e si abbassa di circa 150 m nella piccola era glaciale (1300-1880). Le pareti oltre 45° restano roccia. Nel dettaglio fine conta anche il dato OSM dei ghiacciai, che però è il minimo di oggi.
- **Sabbia**: spiaggia = terra entro 150 m dal mare, sotto 6 m e quasi piana; duna = entro 400 m dal mare, sotto 12 m, non coltivata e non umida. Nel dettaglio fine contano spiagge, sabbie e dune di OSM.
- **Affidabilità**: il ghiaccio è discreto, la sabbia debole. Le coste si sono mosse molto (dune che camminavano nelle Landes, delta che avanzano, Ravenna era sul mare), e un lago costiero a quota zero viene preso per mare, quindi le sue rive diventano spiaggia.
- **Da fare (modi migliori)**: limite delle nevi da dati climatici (temperatura e precipitazioni, per esempio CHELSA o WorldClim con le anomalie della piccola era glaciale) invece della sola latitudine; ghiacciai storici da cartografia (massima estensione del 1850, Randolph Glacier Inventory e ricostruzioni LIA); sabbia da carte geologiche dei depositi (sabbie eoliche e di spiaggia) e da carte storiche della costa; greti larghi dei fiumi alpini (valle piatta con fiume dal bacino grande), oggi non generati; separare i laghi costieri dal mare.

## Legenda e linee

- La legenda raggruppa gli elementi per categoria: *Acque* (Fiume = navigabile, Fiumiciattolo = non navigabile, nome provvisorio), *Vie* (Sentiero, Strada), *Pendenza* (Intralcio, Ostacolo), *Verso della discesa* (Corrente), *Insediamenti* (Città, Villaggio).
- Niente ponti come segno: la strada si disegna sopra il fiume e l'incrocio si vede. Dove strada e fiume seguono lo stesso tratto, la strada si sposta di lato e si vedono tutte e due.

## Pannello: Visualizzazione e Diario

- **Visualizzazione** fa una domanda sola: cosa dice il colore delle caselle? *Quota* (colore = quota, pallino o icona = copertura; tavolozza naturale o classica) o *Coperture* (colore = copertura, niente icone perché ripeterebbero la stessa cosa). Le *viste tecniche*, *Pendenza* e *Marcia*, stanno in una riga compressa. Sotto, le linee e i segni come chip: Fiumi, Sentieri, Strade, Pendenze, Abitati e nomi, Siepi e mura (spente: nel dettaglio fine facevano rumore). La legenda ripete la scelta nel titolo («Il colore dice la quota…»).
- **Tavolozza**: Naturale, Classica o Seppia, con la stessa regola: colore = quota. «Vai alla mappa» riporta la camera sulla zona ricostruita. Ricaricare la pagina riparte pulito; il link a una zona si copia dal clic destro.
- **Diario della ricostruzione** (dove prima c'era «Altro»): i passi 1-8 della mappa attuale, cosa è venuto fuori (coperture, abitanti, città, strade), il registro del motore e le impostazioni tecniche. Direzione: diventerà il retroscena completo della ricostruzione, con le decisioni prese e le cose notevoli scoperte.

## Visualizzazioni della mappa a esagoni

- **Coperture** (era A): il colore della casella è la copertura (campi, bosco, palude, acque...).
- **Quota** (era B): il colore è la quota media, su scala assoluta (verde in pianura, ocra in collina, bruno in montagna, grigio chiaro in alta quota); un simbolo dice la copertura. L'acqua è un tratteggio blu sopra il colore della quota (il mare, che quota non ha, su fondo grigio azzurro chiaro). La palude non è acqua: è terra impregnata, con vegetazione, allagata solo a tratti; ha la sua icona (ciuffi sopra due linee d'acqua) e un segno piccolo in aggiunta dove supera il 25% della casella.
- **Acque interne** = acqua aperta tutto l'anno: laghi, stagni, fiumi più larghi di una cella del rilievo. Un fiume stretto resta una linea, non colora la casella (fino alla build 6 ogni fiume rendeva acqua le celle che attraversava: troppe caselle azzurre alle scale grandi).
- **Un elemento per casella**: ogni casella mostra solo la sua classe prevalente (colore in A, icona in B). La casa compare solo dove l'abitato è la classe della casella (casa grande rossa se c'è una città); altrimenti l'abitato c'è ma non prevale, e della città resta solo il nome. Ai livelli grandi quindi le case spariscono: è coerente con la scala.
- In entrambi: fiumi azzurri, continui se navigabili e tratteggiati se minori; strade bianche continue e sentieri bianchi tratteggiati, senza bordo (un colore per linea: da piccole il bordo faceva rumore). Lo spessore delle linee è una frazione della casella (v0.23), con un minimo di circa un pixel da lontano, dove restano solo i fiumi visibili a quella scala. Sotto gli 8 pixel per casella i bordi delle caselle spariscono e la mappa si legge come un mosaico. Niente fiumi né Corrente sulle caselle di mare.

## Manopole (Avanzato)

| Manopola | Predefinito | Effetto |
|:--|--:|:--|
| Peso del genius loci | 1 | quanto contano località di oggi e segni storici nella scelta delle città (0 = solo rilievo; le località OSM restano però i candidati) |
| Distanza minima tra città | 10 km | più bassa = città più fitte |
| Taglia minima di una città | 2.000 ab | più bassa = più città, più piccole |
| Abitanti medi per villaggio | 180 | villaggi dal solo rilievo: più basso = più villaggi |
| Bacino per far nascere un corso d'acqua | 4,3 km² | più basso = reticolo più fitto |
| Umido: altezza massima sul fiume | 3 m | più alto = più umido e paludi |
| Scala della fatica | 2 km | più alta = la salita pesa meno nell'aprire i campi |
| Moltiplicatore delle strade | 1 | più alto = più strade, meno sentieri |
