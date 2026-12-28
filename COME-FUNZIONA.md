# Come funziona

## Che cosa fa, e che cosa non fa

HexMaps **non ricostruisce la mappa di un'epoca passata**: non ha archivi storici e non sa com'era davvero un luogo. **Crea una mappa plausibile**: come una società pre-industriale userebbe il territorio di oggi, con le sue logiche (quanta gente c'è, dove conviene abitare, quanta terra serve per mangiare, dove conviene fare strade).

Parte dal **rilievo** di oggi: da quote e pendenze vengono fiumi, laghi, siti buoni per abitare e fatica per muoversi. Strade, città e campi moderni non entrano nel calcolo. Il rilievo però contiene ancora dighe, invasi, argini, bonifiche e cave: un invaso copre la valle originale, che non si può ricostruire. È un limite dichiarato.

Tutto è deterministico: stessa zona e stessi parametri danno la stessa mappa. Nessuna IA, nessun caso. **Le soglie sono ipotesi**, ordini di grandezza da letteratura e buon senso, da tarare su carte storiche.

## Le tre modalità

Tre pulsanti in basso al centro. Alt + rotella passa dall'una all'altra. Si parte sempre da Esplora.

| Modalità | Tasto | Cursore | Passando sopra | Clic |
|:--|:--|:--|:--|:--|
| **Esplora** | 1 | mano | niente | niente |
| **Ricostruisci** | 2 | penna | il contorno della zona che verrebbe ricostruita, con livello e area | ferma il contorno e propone «Ricostruisci» |
| **Ispeziona** | 3 | lente | la casella si accende e dice copertura e quota | apre la scheda completa della casella |

- **Uguale in tutte**: trascinare muove la mappa; rotella = zoom; Ctrl + rotella = zoom a scatti di un livello; Shift + rotella = cambia il livello; Alt + rotella = cambia modalità; clic destro = menu tecnico (centra qui, copia le coordinate, copia il link alla zona).
- **Mano al volo**: tenendo premuta la barra spaziatrice, o trascinando, si ha la mano in ogni modalità; al rilascio torna lo strumento scelto.
- **Esc**: prima chiude la scheda o toglie il contorno fermato, poi torna a Esplora.
- **Da sola** la modalità cambia una volta: a fine calcolo passa a Ispeziona, a meno che nel frattempo tu non ne abbia scelta un'altra. Ispeziona è spenta finché non c'è una mappa.
- **Doppio clic**: solo in Ricostruisci, ricostruisce subito il punto.
- **Un livello solo, in ogni modalità**: la scala a destra cambia sempre la mappa; in Ricostruisci dice anche la taglia della zona. Gli esagoni **colorati** sono i livelli che da questo zoom si vedono, quelli **grigi** no: si ricolorano a ogni zoom. «A» = il livello segue lo zoom.
- **Telefono**: in Ricostruisci il contorno sta al centro dello schermo e si muove la mappa sotto; in Ispeziona si tocca la casella.

## Scegliere la mappa

Il primo menu in alto sceglie il mondo; la pagina si ricarica e la mappa ricostruita si perde.

- **Terra di oggi**: il rilievo com'è.
- **Ilvameer (ArPlagenn)**: la mappa ufficiale dell'ambientazione. È la Terra di oggi con un cambiamento: l'Elba non è in Toscana, ma in un mare d'acqua dolce tra Würzburg, Rothenburg e Heilbronn. L'acqua sta a 125 m ed esce solo dal Meno; verso il Neckar resta una soglia di terra. Si ricostruisce come ogni altra zona.
- **Elysion**: la Terra di oggi con il mare **25 m più alto**. Si parte dalla conca dell'Olimpo. Le quote si contano dal mare nuovo. La mappa è pronta, le regole no: la ricostruzione è ancora quella pre-industriale, uguale alle altre. Il mar Caspio si allarga come se fosse collegato: a questa quota è al limite.

In **Elysion** si parte da OpenStreetMap, per vedere le città di oggi. Gli sfondi sono quelli di oggi, con l'acqua colorata dove il mare sale; strade e nomi si interrompono sulla riva. Le conche chiuse (Qattara, mar Morto) restano asciutte.

In **Ilvameer** si parte dal *Rilievo ombreggiato*, con i soli nomi inventati (Ilvameer, Freikap). Gli **altri sfondi** sono quelli di oggi, ritoccati: il mare al suo posto, l'immagine dell'Elba portata su Ilva, mare dove stava. Strade, confini e nomi restano quelli di oggi, anche sull'isola, e sulla riva si interrompono. La **ricerca** porta i luoghi dell'Elba su Ilva. Le **forme fini** di OpenStreetMap seguono l'isola; sulle sponde, dove il terreno è cambiato, non si usano. La profondità del mare non c'è: per il calcolo è una superficie piatta.

## Scegliere la società

Sezione **Società** nel pannello, sotto i comandi della mappa. Dice chi abita la mappa: quanta gente c'è, quanta vive in città e quanta terra si apre. Una società per mappa, dalla prossima ricostruzione. La scheda mostra la scelta con la sua spiegazione; un clic la apre e fa vedere le altre.

- **Cacciatori**: caccia e raccolta, Europa fino al 5000 a.C. circa.
- **Nomadi**: pastorizia nomade, steppa eurasiatica dal 1000 a.C. all'Ottocento. Per ora conta solo quanta gente c'è, non dove il clima è adatto ai pascoli.
- **Taglia e brucia**: orticoltura itinerante, Amazzonia e Africa centrale fino al Novecento.
- **Dono del fiume**: agraria irrigua, Nilo dai faraoni all'Ottocento, risaie cinesi dal Mille.
- **Pionieri**: agricoltura di frontiera, Europa tra il 700 e il 1000.
- **Campi e campanili**: agraria matura, Europa intorno al 1300. È la scelta di partenza.
- **Mercanti**: mercantile urbana, Fiandre e Italia del nord tra il 1300 e il 1550.
- **Lumi e aratri**: agraria moderna, Europa del Settecento.
- **Ciminiere**: industriale, Inghilterra e Belgio tra il 1850 e il 1900.
- **Città infinita**: contemporanea, dal 1950 a oggi.

Dal Settecento in poi cambiano solo abitanti, città e terra aperta: niente ferrovie, fabbriche o strade moderne.

**In crisi** (peste, guerre, carestie) toglie quattro abitanti su dieci, con qualunque società. **Regola a mano** apre quattro cursori: se ne muovi uno la società diventa *Su misura*. I valori sono ipotesi, non misure.

## Scegliere la zona

In Ricostruisci, sotto il puntatore compare la zona che verrebbe ricostruita, da L1 a L10: il contorno frastagliato è l'area vera dei suoi 25 figli. Il punto scelto diventa il centro della griglia. Il pulsante ⬡ mostra la griglia intera. La L10 si può ricostruire, ma a quella scala il rilievo dice poco: le regole sono pensate per regioni.

Il calcolo gira in background e si vede mentre procede: il rilievo che arriva, i fiumi da monte a valle, le strade una dopo l'altra, le coperture. Il pulsante in cima al pannello mostra l'avanzamento e cliccandolo si annulla. Con la mappa pronta, lì accanto:

- **Inquadra la mappa**: tutta la mappa, al livello che a quello zoom si legge.
- **Vai al centro**: la casella centrale, al livello più basso che ha dati.
- **Ricostruisci di nuovo** (si evidenzia se cambi la società o un valore in Debug) e **Scarta la mappa**. Se la zona è la stessa e cambi solo la società, rilievo, fiumi e laghi non si rifanno: si riprendono dalla mappa di prima, e il risultato è identico. Vale fino a L7 per tutta la mappa; da L8 in su per la zona intera, mentre i pezzi si rifanno. Sul telefono solo per zone piccole, per non riempire la memoria.

Sulla scala a destra, un livello **ancora in calcolo** ha il bordo che si riempie con la parte fatta e una luce che gli gira attorno; il bordo spento vuol dire che aspetta il suo turno. Nelle zone grandi i livelli alti si vedono subito, ma i pezzi ne correggono le medie: finché dura, il loro bordo si riempie senza luce.

La mappa racconta l'anno 1300, con gente e campi dedotti da clima e terreno. Le regole sono le stesse ovunque.

## Leggere la mappa

**Dieci livelli.** Ogni casella si divide in 25 caselle del livello sotto. La mappa ha il livello che scegli e tutti quelli sotto, fino a L1, su tutta l'area. Fino a L7 si calcola tutto insieme (244 milioni di caselle L1, circa un minuto e più di 1 GB di memoria: meglio dal computer). Una casella L1 da sola non è una mappa: vale come una mappa L10 centrata lì. Si vede un livello solo, quello scelto sulla scala. Se da lontano le sue caselle sarebbero troppo piccole per leggerle, la mappa mostra il livello più fine che si legge da lì e torna a quello scelto quando ti avvicini. Dove un pezzo non è ancora calcolato si vede la mappa dei livelli alti, sotto un velo.

**Zone grandi (da L8 a L10).** Qui le caselle L1 sono miliardi. Prima arriva la zona intera ai livelli alti, poi l'app la divide in pezzi e li calcola uno per uno, fino a L1: prima quelli che guardi, poi gli altri dal centro verso fuori. Ogni pezzo finito corregge le medie dei livelli sopra. Il riquadro in alto nel pannello dice a che punto è. Una L8 si completa da sola in qualche minuto. Per L9 e L10 servono ore e molti GB: i pezzi si calcolano dove guardi, oppure tutti con **Calcola tutto fino a L1**, che si può mettere in pausa. In memoria restano le medie; le caselle piccole di un pezzo lontano si ricalcolano uguali quando ci torni. Chiudendo la pagina il lavoro si perde.

**Un canale, un significato.**

- **Colore** = quota, su scala assoluta: stesso colore, stessa quota su ogni mappa. In bianco e nero la casella si scurisce salendo.
- **Simbolo** = copertura, la più presente nella casella, sempre al centro. Bosco = triangolo stretto e alto; Roccia = semicerchio; Frutteto (anche vigne e oliveti) = albero tondo con i frutti; Prato = tre ciuffi; Landa = cespugli sparsi; Campo = solchi obliqui; Acqua, dolce o salata = righe a zigzag. Da lontano il simbolo diventa un pallino, poi sparisce.
- **Abitati**: Città = torre tra due case, Villaggio = una casa. Prendono il posto del simbolo della copertura.
- **Linee**: Fiume (navigabile) e Fiumiciattolo, Strada e Sentiero. Girano attorno al simbolo.
- **Lato tra due caselle** = pendenza: tratteggiato *Intralcio* (dal 20%), pieno *Ostacolo* (dal 40%).
- **Vie** (prova, da accendere in *Linee e segni*; al posto delle pendenze) = barra sul lato, divisa in due: la metà dentro una casella vale per chi esce da lì. Rossa *Ostacolata*, verde *Veloce*, nessun segno normale. È ostacolata se almeno metà della terra tra i due centri è bosco, pendio, acqua o le tre cose insieme, oppure se c'è di mezzo un fiume navigabile; lungo quel fiume è veloce a scendere e ostacolata a risalire. Da lontano si fa la media delle caselle più piccole. Un clic sulla casella dice la causa. Strade, briganti e luoghi di storia non contano. Le soglie sono ipotesi.
- **Triangolino sul lato** = *Corrente*, il verso della discesa: punta verso la casella più bassa. Accanto a un fiume dice dove va l'acqua.

La legenda in basso ripete sempre cosa c'è sullo schermo.

## Le regole in breve

| Elemento | Da che cosa dipende |
|:--|:--|
| Clima | Stimato solo dalla geografia: il vento arriva dal lato giusto per quella latitudine, si carica d'acqua sul mare, la perde a terra e salendo sui monti. La temperatura scende con latitudine e quota. È una stima di massima: 8 città su 10 stanno tra metà e doppio della pioggia vera. |
| Fiumi | L'acqua scende verso il punto più basso; una conca chiusa da un argine o da un errore del rilievo la attraversa lungo il suo fondo; dove se ne raccoglie abbastanza nasce un corso d'acqua. Più pioggia, più fiumi e più larghi. L'acqua dei grandi fiumi (Nilo, Danubio) arriva da un calcolo sul mondo intero. Navigabile se il bacino è grande e la pendenza minima. |
| Laghi e mare | Superfici piatte del rilievo, più basse delle rive; mare = quota zero o meno collegata al bordo; una conca chiusa sotto il livello del mare (mar Morto) è terra. Il suolo allagato diventa acqua. |
| Suolo umido | Dove la quota è di poco sopra il fiume più vicino, secondo il clima. Dove è secco, la piana dei grandi fiumi è umida e si coltiva. |
| Terreno comodo | Tre misure: poca pendenza, più in basso dei dintorni, versante al sole. Decide villaggi e terra aperta. |
| Città e villaggi | Clima e terreno dicono quanta gente può vivere lì: tanta dove c'è acqua, caldo giusto e poca pendenza; il terreno più comodo dice dove. Le città preferiscono anche mare, fiumi navigabili e confluenze. |
| Terra aperta | Più gente, più terra aperta. Si apre prima il terreno più comodo, meglio se vicino a un villaggio. |
| Strade | Ogni abitato si collega ai vicini sul percorso meno faticoso. Strada dove c'è traffico, altrimenti Sentiero. |
| Campo, Frutteto, Prato, Landa | La terra aperta si divide secondo il clima: più frutteti dove è caldo e asciutto, più landa e pascolo dove fa freddo o piove poco. Dentro la zona: frutteti sui versanti al sole, prati nei punti bassi, landa in quelli alti, campi in mezzo. |
| Bosco e Roccia | Bosco dove la terra non è aperta, fino al limite del bosco in quota (sopra, prato alpino). Dove piove poco il bosco lascia il posto alla Landa (macchia, steppa), poi al suolo nudo (Roccia). Roccia anche dove è troppo ripido. |

**Quanto ci prende.** Le regole sono confrontate con la carta francese dello Stato Maggiore (1820-1866). Su 15 zone mai usate per scriverle, bosco e terra aperta sono giusti in 72 celle su 100 (celle da circa 55 m). Dire «tutto aperto» ne azzeccherebbe 77, perché il bosco era poco: la mappa dà un paesaggio credibile, non dice dove stava davvero ogni bosco.

Formule, soglie e fonti di ogni regola stanno nel manuale della generazione, tra i documenti del progetto.

## Le caselle più piccole (L1 e L2)

Il rilievo ha celle da circa 14 m: sotto L3 le regole direbbero sempre la stessa cosa. Il dettaglio più fine quindi **non si inventa**: fino alle mappe L6 viene dalle forme di OpenStreetMap, filtrate per plausibilità storica. Possono arrivare dopo la mappa, che allora si aggiorna da sola. Nelle mappe L7 sarebbero troppe; da L8 in su si chiedono solo per i pezzi che guardi a L1 o L2. Dove mancano, o se OpenStreetMap non risponde, L1 e L2 vengono dalle sole regole. I livelli sopra sono la media delle caselle L1.

Chiese, castelli, mura e torri entrano sempre; le altre case solo vicino a un abitato del motore; campi e prati solo dove il motore non dice bosco; boschi, rocce e acque sempre, tranne invasi, canali e fossi. Le strade di oggi non si usano. Dove OpenStreetMap non ha forme, L1 ripete la cella del motore.

## Viaggio

La ricerca in alto porta la mappa su un luogo e ne apre la scheda. Da lì, o dalla scheda di una casella, «Indicazioni da qui» apre l'itinerario: una lista di tappe al posto della ricerca. Le tappe si aggiungono cercandole, scrivendo lat, lng o cliccando sulla mappa in qualsiasi modalità; si riordinano con le frecce e si tolgono con la croce.

Sulla mappa storica il percorso cerca il tempo minimo tra le caselle, evitando gli ostacoli. Fuori è una linea di caselle a passo Normale. Il riepilogo dà km, ore di marcia e giorni da 8 ore.

**Marcia**: Normale (5 km/h) su strada o terreno aperto; Lenta (2,5 km/h) in bosco o oltre il 20% di pendenza media; Ostacolo su acqua, roccia e pendenze estreme.

## Il pannello

- **Visualizzazione**: cosa dice il colore delle caselle. *Quota* o *Coperture* (colore = copertura, senza simboli), più le viste tecniche *Pendenza* e *Marcia*. Tavolozze: bianco e nero (predefinita), naturale, classica, seppia. Sotto, linee e segni da accendere o spegnere.
- **Esporta**: GeoJSON (caselle e dati dei livelli fino a 60.000 caselle, da L3 in su), SVG (la mappa intera al livello in vista) e due immagini PNG. **Schermata**: quello che vedi, sfondo compreso, senza pannelli e pulsanti; resta in un angolo la riga delle fonti, che le licenze degli sfondi chiedono. **Solo mappa**: la parte ricostruita in vista, con fondo trasparente, centrata e ritagliata sui suoi bordi.
- **Diario della ricostruzione**: i passi del calcolo rivisti sul posto, cosa è venuto fuori e il registro del motore. Il passo 7 è la stessa mappa disegnata come una carta, per guardare e stampare.
- **Debug**, accanto a «Come funziona»: prove e regolazioni ancora aperte. Sparirà nella versione finale.

## Da dove vengono i dati

| Dato | Fonte | Licenza e limiti |
|:--|:--|:--|
| Rilievo | Terrain Tiles «Terrarium» su AWS Open Data (Mapzen; fonti SRTM, EU-DEM e altre) | aperti, con attribuzione |
| Forme fini | OpenStreetMap via Overpass | dati ODbL, © OpenStreetMap contributors; servizio gratuito con limiti d'uso, a volte non risponde |
| Ricerca dei luoghi | Nominatim (OpenStreetMap) | gratuito, al massimo una richiesta al secondo |
| Sfondi | OpenStreetMap, OpenTopoMap, Esri | ognuno con le sue condizioni d'uso (Esri da verificare per un uso pubblico) |
