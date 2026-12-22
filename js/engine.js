// Motore di HexMaps: dal rilievo e dal clima a fiumi, abitati, strade e coperture. Solo regole, nessuna IA, nessun caso; formule e soglie nel manuale della generazione (vault).
// Semplificato in v0.19: genius loci, crisi, sabbia, ghiaccio e palude (allagato = acqua) stanno nel ramo motore-completo.
// Tutti i numeri marcati "ipotesi" vanno tarati (fase 4).
// Tutto il motore sta in una funzione: cosi' gira sia nella pagina sia in un Web Worker (calcolo in background, annullabile).
function HM_ENGINE(){
const OPEN_CURVE=[[0,.10],[5,.15],[15,.30],[30,.50],[60,.67],[120,.80]];
const REGIME={atlantico:[.50,0,.30,.20],continentale:[.68,.04,.25,.03],mediterraneo:[.52,.18,.25,.05],montano:[.30,.02,.63,.05]};
// Archetipi regionali: densita' (ab/km2) per anno, tasso urbano (centri sopra ~2.000 ab), regime. Ordini di grandezza, ipotesi da verificare.
const ARCH={
 nordovest:{n:"Pianura cerealicola nord-occidentale (Francia nord, Inghilterra sud)",r:"continentale",d:[[800,10],[1000,15],[1200,28],[1300,40],[1348,42],[1400,25],[1450,22],[1500,30],[1600,38],[1700,42],[1800,55],[1850,62]],u:[[800,3],[1000,4],[1300,12],[1500,12],[1700,13],[1850,18]]},
 atlantico:{n:"Atlantico di bocage e landa (Bretagna, Galles, Galizia)",r:"atlantico",d:[[800,6],[1000,9],[1200,18],[1300,26],[1348,28],[1400,17],[1450,15],[1500,20],[1600,26],[1700,32],[1800,42],[1850,48]],u:[[800,2],[1000,3],[1300,7],[1500,8],[1700,9],[1850,12]]},
 mediterraneo:{n:"Mediterraneo collinare (Toscana, Provenza, Catalogna)",r:"mediterraneo",d:[[800,10],[1000,15],[1200,30],[1300,45],[1348,48],[1400,25],[1450,22],[1500,30],[1600,38],[1700,38],[1800,50],[1850,58]],u:[[800,5],[1000,6],[1300,20],[1500,18],[1700,17],[1850,20]]},
 montano:{n:"Montagna alpina e appenninica",r:"montano",d:[[800,3],[1000,4],[1200,7],[1300,10],[1348,11],[1400,7],[1500,8],[1700,13],[1800,17],[1850,19]],u:[[800,1],[1300,3],[1850,5]]},
 lande:{n:"Sabbie e paludi povere (Landes, Sologne, Campine)",r:"atlantico",d:[[800,3],[1000,4],[1200,7],[1300,10],[1348,11],[1400,6],[1500,7],[1700,9],[1800,12],[1850,14]],u:[[800,1],[1300,3],[1850,6]]},
 centroest:{n:"Europa centrale di colonizzazione forestale (Germania, Boemia, Polonia)",r:"continentale",d:[[800,4],[1000,6],[1200,12],[1300,20],[1348,22],[1400,15],[1500,17],[1600,22],[1650,15],[1700,20],[1800,35],[1850,45]],u:[[800,1],[1000,2],[1300,8],[1500,9],[1700,9],[1850,14]]}};
const interp=(tab,x)=>{if(x<=tab[0][0])return tab[0][1];for(let i=1;i<tab.length;i++){const[a,y0]=tab[i-1],[b,y1]=tab[i];if(x<=b)return y0+(y1-y0)*(x-a)/(b-a)}return tab.at(-1)[1]};
function archRow(id,year){const A=ARCH[id],d=interp(A.d,year),u=interp(A.u,year);
  // fase: crisi tra la peste e il recupero se la densita' e' sotto il massimo precedente di oltre il 15%
  let peak=0;for(const[y,v]of A.d)if(y<=year)peak=Math.max(peak,v);const crisi=d<peak*0.92;
  return{d:Math.round(d),u:Math.round(u),r:A.r,f:crisi?"crisi":"crescita",p:Math.round(peak)}}
const quota=d=>interp(OPEN_CURVE,d);
// coda di priorita' (mucchio binario) su vettori tipizzati: chiavi numeriche, valori interi. A parita' di chiave l'ordine e' sempre lo stesso
class Heap{constructor(cap=1024){this.k=new Float64Array(cap);this.v=new Int32Array(cap);this.size=0;this.lastKey=0}
 push(key,val){let i=this.size++;if(i==this.k.length){const k2=new Float64Array(2*i),v2=new Int32Array(2*i);k2.set(this.k);v2.set(this.v);this.k=k2;this.v=v2}
  const k=this.k,a=this.v;while(i>0){const p=(i-1)>>1;if(k[p]<=key)break;k[i]=k[p];a[i]=a[p];i=p}k[i]=key;a[i]=val}
 pop(){const k=this.k,a=this.v,top=a[0],n=--this.size,lk=k[n],lv=a[n];this.lastKey=k[0];if(n){let i=0;while(true){let c=2*i+1;if(c>=n)break;if(c+1<n&&k[c+1]<k[c])c++;if(k[c]>=lk)break;k[i]=k[c];a[i]=a[c];i=c}k[i]=lk;a[i]=lv}return top}
 clear(){this.size=0}}
// coda a secchi per le distanze: ogni secchio copre un tratto lungo 1 e dentro l'ordine non conta, perche' chi migliora rientra in coda. Stesse distanze del mucchio, in meno tempo
class Buckets{constructor(cap=4096){this.head=new Int32Array(1024).fill(-1);this.nx=new Int32Array(cap);this.v=new Int32Array(cap);this.k=new Float64Array(cap);this.n=0;this.free=-1;this.b=0;this.size=0;this.lastKey=0}
 push(key,val){const b=Math.min(key|0,4e6);if(b>=this.head.length){const h=new Int32Array(Math.max(b+1,2*this.head.length)).fill(-1);h.set(this.head);this.head=h}
  let e=this.free;if(e>=0)this.free=this.nx[e];else{e=this.n++;if(e==this.v.length)for(const p of["nx","v","k"]){const a=new this[p].constructor(2*e);a.set(this[p]);this[p]=a}}
  this.k[e]=key;this.v[e]=val;this.nx[e]=this.head[b];this.head[b]=e;this.size++;if(b<this.b)this.b=b}
 pop(){while(this.head[this.b]<0)this.b++;const e=this.head[this.b];this.head[this.b]=this.nx[e];this.nx[e]=this.free;this.free=e;this.size--;this.lastKey=this.k[e];return this.v[e]}}
// indici ordinati per valore (Float32Array), a parita' per indice: ordinamento per cifre sui bit del numero, molto piu' veloce di sort con una funzione.
// idx: solo questi indici, gia' in ordine crescente (se manca, tutti)
function sortIdx(val,asc,idx){const n=idx?idx.length:val.length,bits=new Uint32Array(val.length);{const f=new Float32Array(bits.buffer);for(let i=0;i<f.length;i++)f[i]=val[i]+0} // -0 e 0 sono pari
 let a=idx?Uint32Array.from(idx):new Uint32Array(n).map((_,i)=>i),b=new Uint32Array(n);const flip=asc?0:0xffffffff;
 for(let i=0;i<bits.length;i++){const u=bits[i];bits[i]=((u>>>31?~u:u|0x80000000)^flip)>>>0}
 for(const sh of[0,11,22]){const cnt=new Uint32Array(2049);for(let i=0;i<n;i++)cnt[((bits[a[i]]>>>sh)&2047)+1]++;for(let k=0;k<2048;k++)cnt[k+1]+=cnt[k];for(let i=0;i<n;i++){const j=a[i];b[cnt[(bits[j]>>>sh)&2047]++]=j}[a,b]=[b,a]}
 return a}
const DR=[-1,-1,-1,0,0,1,1,1],DC=[-1,0,1,-1,1,-1,0,1],DD=[1.414,1,1.414,1,1,1.414,1,1.414];
function boxBlur(src,w,h,r){r=Math.round(r);if(r<1)return Float32Array.from(src);const t=new Float32Array(w*h),o=new Float32Array(w*h);
  for(let y=0;y<h;y++){let s=0;const b=y*w;for(let x=-r;x<=r;x++)s+=src[b+Math.min(w-1,Math.max(0,x))];for(let x=0;x<w;x++){t[b+x]=s/(2*r+1);s+=src[b+Math.min(w-1,x+r+1)]-src[b+Math.max(0,x-r)]}}
  for(let x=0;x<w;x++){let s=0;for(let y=-r;y<=r;y++)s+=t[Math.min(h-1,Math.max(0,y))*w+x];for(let y=0;y<h;y++){o[y*w+x]=s/(2*r+1);s+=t[Math.min(h-1,y+r+1)*w+x]-t[Math.max(0,y-r)*w+x]}}return o}
function gauss(src,w,h,sigma){const r=Math.max(1,Math.round(Math.sqrt(12*sigma*sigma/3+1)/2));let a=src;for(let i=0;i<3;i++)a=boxBlur(a,w,h,r);return a}
function topK(score,mask,k,asc){const idx=[];for(let i=0;i<score.length;i++)if(mask[i])idx.push(i);return sortIdx(score,asc,idx).subarray(0,Math.max(0,k))}
// minimo o massimo su una finestra di 2r+1 valori lungo una riga (van Herk): il costo non dipende dal raggio. Fuori dal bordo non c'e' niente
function slide(a,n,r,mx){const w=2*r+1,m=Math.ceil((n+2*r)/w)*w,p=new Float32Array(m).fill(mx?-Infinity:Infinity),g=new Float32Array(m),h=new Float32Array(m),op=mx?Math.max:Math.min;for(let i=0;i<n;i++)p[i+r]=a[i];
 for(let i=0;i<m;i++)g[i]=i%w?op(g[i-1],p[i]):p[i];for(let i=m-1;i>=0;i--)h[i]=(i+1)%w?op(h[i+1],p[i]):p[i];for(let i=0;i<n;i++)a[i]=op(h[i],g[i+2*r])}
// distanza approssimata (chamfer 3-4) in celle dalle celle di una maschera
function distT(mask,W,H){const N=W*H,d=new Float32Array(N);for(let i=0;i<N;i++)d[i]=mask[i]?0:1e9;
  for(let r=0;r<H;r++)for(let c=0;c<W;c++){const i=r*W+c;let v=d[i];if(c>0)v=Math.min(v,d[i-1]+1);if(r>0){v=Math.min(v,d[i-W]+1);if(c>0)v=Math.min(v,d[i-W-1]+1.414);if(c<W-1)v=Math.min(v,d[i-W+1]+1.414)}d[i]=v}
  for(let r=H-1;r>=0;r--)for(let c=W-1;c>=0;c--){const i=r*W+c;let v=d[i];if(c<W-1)v=Math.min(v,d[i+1]+1);if(r<H-1){v=Math.min(v,d[i+W]+1);if(c<W-1)v=Math.min(v,d[i+W+1]+1.414);if(c>0)v=Math.min(v,d[i+W-1]+1.414)}d[i]=v}return d}
// ---------- idrologia: riempimento conche, direzioni D8, ordine dall'alto
// sinks: 2 = fondo di una conca sotto il livello del mare, dove l'acqua si ferma senza uscire
function hydroCore(dem,W,H,sinks,noSeed,tick){const N=W*H,f=new Float32Array(dem),done=new Uint8Array(N),hp=new Heap();
  for(let r=0;r<H;r++)for(let c=0;c<W;c++)if(r==0||c==0||r==H-1||c==W-1){const i=r*W+c;if(noSeed&&noSeed[i]==1)continue;hp.push(dem[i],i);done[i]=1}
  if(sinks)for(let i=0;i<N;i++)if(sinks[i]==2&&!done[i]){hp.push(dem[i],i);done[i]=1}
  let np=0;while(hp.size){if(tick&&(++np&2047)==0)tick(done);const i=hp.pop(),z=hp.lastKey,r=(i/W)|0,c=i%W;for(let k=0;k<8;k++){const rr=r+DR[k],cc=c+DC[k];if(rr<0||cc<0||rr>=H||cc>=W)continue;const j=rr*W+cc;if(done[j])continue;done[j]=1;let nz=dem[j];if(nz<=z)nz=z+0.002;f[j]=nz;hp.push(nz,j)}}
  const recv=new Int32Array(N).fill(-1);
  for(let r=0;r<H;r++)for(let c=0;c<W;c++){const i=r*W+c;let best=0,b=-1;for(let k=0;k<8;k++){const rr=r+DR[k],cc=c+DC[k];if(rr<0||cc<0||rr>=H||cc>=W)continue;const s=(f[i]-f[rr*W+cc])/DD[k];if(s>best){best=s;b=rr*W+cc}}recv[i]=b}
  return{f,recv,order:sortIdx(f,false)}}
// ---------- il generatore. A: {w,h,cm,dem,inflow:[[i,km2]],places:[{x,y,cls,name}]}. T: parametri.
// Manopole (pannello Avanzato). Valori predefiniti = regole come scritte; tutte ipotesi da tarare.
const KNOBS={gl:0,town:10,minTown:2000,vil:180,river:4.3,hand:3,fatica:2,roads:1};
// log: testo; snap: fotografia di un passo finito; live(tipo, dati): stato PARZIALE del calcolo, mandato mentre il ciclo gira (v0.23)
function generate(A,T,log=()=>{},snap=()=>{},live=()=>{}){
  const K=Object.assign({},KNOBS,T.k||{});
  const W=A.w,H=A.h,N=W*H,cm=A.cm,dem=A.dem,low=A.low,S={A,T},
    // CLIMA (v0.28): flow = acqua che scorre dalla cella (1 = Siena), arid = pioggia / acqua che l'aria puo' togliere. Da qui in poi i km² di bacino sono «equivalenti»: km² con l'acqua di Siena
    flow=A.flow||new Float32Array(A.w*A.h).fill(1),arid=A.arid||new Float32Array(A.w*A.h).fill(0.9),warm=A.warm||new Float32Array(A.w*A.h).fill(13),ckm=cm*cm/1e6;
  // fotogrammi del calcolo: maschera ridotta (lato <= 420), al massimo una ogni 110 ms; ogni blocco prende il valore piu' alto (i fiumi sottili restano)
  const latOf=r=>A.grid?Math.atan(Math.sinh(Math.PI*(1-2*(A.grid.py0+r+0.5)/(256*2**A.grid.z))))*180/Math.PI:T.lat||46; // latitudine di una riga: il sole sta a sud o a nord, il limite del bosco cambia
  let tLive=0;const due=()=>{const t=Date.now();if(t-tLive<110)return false;tLive=t;return true},qL=Math.max(1,Math.ceil(Math.max(W,H)/420)),wL=Math.ceil(W/qL),hL=Math.ceil(H/qL);
  const frame=(kind,val)=>{const m=new Uint8Array(wL*hL);for(let r=0;r<H;r++){const o=((r/qL)|0)*wL;for(let c=0;c<W;c++){const v=val(r*W+c),j=o+((c/qL)|0);if(v>m[j])m[j]=v}}live("mask",{kind,m,w:wL,h:hL})};
  // ===== 0. PULIZIA DEL RILIEVO (v0.20): il rilievo Terrarium ha macchie di pochi pixel (errori dei dati, anche in mare) che diventano «monti».
  // Una cella che si stacca dalla mediana della finestra 5×5 piu' di quanto permette una pendenza di 45° (≥ 40 m), o una cella sopra 0 m
  // in una finestra quasi tutta mare, prende il valore della mediana. Due passate, per le macchie di 2-3 pixel. Le cime vere sono larghe: restano
  {const tol=Math.max(40,2*cm),win=new Float32Array(25);let fixed=0;
   for(let pass=0;pass<2;pass++){const src=dem.slice();
    for(let r=0;r<H;r++){if(due())live("row",{f:(pass*H+r)/(2*H)});for(let c=0;c<W;c++){let n=0,sea=0,lo=Infinity,hi=-Infinity;for(let dy=-2;dy<=2;dy++){const rr=Math.min(H-1,Math.max(0,r+dy));for(let dx=-2;dx<=2;dx++){const j=rr*W+Math.min(W-1,Math.max(0,c+dx)),v=src[j];win[n++]=v;if(v<=0&&!(low&&low[j]&&low[j]<3))sea++;if(v<lo)lo=v;if(v>hi)hi=v}}
     const i=r*W+c,z=src[i];if(z-lo<=tol&&hi-z<=tol&&!(z>0&&sea>=18))continue; // la mediana sta tra minimo e massimo: qui non puo' staccarsi
     const med=win.subarray(0,n).sort()[n>>1];
     if(Math.abs(z-med)>tol||(z>0&&sea>=18&&z-med>5)){dem[i]=med;fixed++}}}}
   // macchie piu' larghe: ad alto zoom il rilievo e' ricampionato da dati a 30-90 m, e una macchia di un pixel d'origine diventa un blocco di 3-8 celle.
   // Apertura morfologica (minimo poi massimo su un quadrato di lato ~240 m): toglie tutto cio' che e' piu' stretto. Si corregge solo dove la
   // differenza supera quella di un pendio di 56° (1,5 × raggio): le cime vere sono piu' larghe e meno ripide. Stessa cosa per i buchi (chiusura)
   const rr=Math.max(2,Math.min(10,Math.round(120/cm))),tol2=Math.max(60,1.5*rr*cm);
   const filt=(src,mx)=>{const o=new Float32Array(N),col=new Float32Array(H);
     for(let r=0;r<H;r++){const row=src.slice(r*W,(r+1)*W);slide(row,W,rr,mx);o.set(row,r*W)}
     for(let c=0;c<W;c++){for(let r=0;r<H;r++)col[r]=o[r*W+c];slide(col,H,rr,mx);for(let r=0;r<H;r++)o[r*W+c]=col[r]}return o};
   const op=filt(filt(dem,0),1),cl=filt(filt(dem,1),0);let blob=0;
   for(let i=0;i<N;i++){if(dem[i]-op[i]>tol2){dem[i]=op[i];blob++}else if(cl[i]-dem[i]>tol2){dem[i]=cl[i];blob++}}
   fixed+=blob;
   if(fixed)log(`Rilievo: corrette ${fixed} celle (macchie dei dati)`)}
  const slope=new Float32Array(N),asp=new Float32Array(N);
  for(let r=0;r<H;r++)for(let c=0;c<W;c++){const i=r*W+c,c1=Math.min(W-1,c+1),c0=Math.max(0,c-1),r1=Math.min(H-1,r+1),r0=Math.max(0,r-1);
    const gx=(dem[r*W+c1]-dem[r*W+c0])/((c1-c0)*cm),gy=(dem[r1*W+c]-dem[r0*W+c])/((r1-r0)*cm);
    slope[i]=Math.atan(Math.hypot(gx,gy))*180/Math.PI;asp[i]=((Math.atan2(-gx,gy)*180/Math.PI)+360)%360}
  // ===== 1. ACQUE (solo altimetria)
  log("Acque");
  const noSeed=new Uint8Array(N);
  for(const[i0]of(A.inflow||[])){const r0=(i0/W)|0,c0=i0%W,z0=dem[i0],R0=Math.round(4000/cm);
    for(let r=Math.max(0,r0-R0);r<=Math.min(H-1,r0+R0);r++)for(let c=Math.max(0,c0-R0);c<=Math.min(W-1,c0+R0);c++){const i=r*W+c;if((r==0||c==0||r==H-1||c==W-1)&&dem[i]<z0+5)noSeed[i]=1}}
  const{f,recv,order}=hydroCore(dem,W,H,low,noSeed,done=>{if(due())frame("flood",i=>done[i])});
  const acc=Float32Array.from(flow);for(const[i,k]of(A.inflow||[]))acc[i]+=k/ckm;const thr=K.river/ckm;
  // l'acqua scende dalle quote alte alle basse: i fiumi crescono da monte a valle, 14 fotogrammi lungo il ciclo
  {const cut=Math.ceil(N/14);for(let k=0;k<N;k++){const i=order[k];if(recv[i]>=0)acc[recv[i]]+=acc[i];if(k%cut==cut-1)frame("rivers",j=>acc[j]>=thr?1:0)}}
  const stream=new Uint8Array(N),hand=new Float32Array(N),ref=new Float32Array(N),rq=new Float32Array(N); // rq: acqua del fiume dove la cella scola
  for(let i=0;i<N;i++)stream[i]=acc[i]>=thr;
  for(let k=N-1;k>=0;k--){const i=order[k];const own=stream[i]||recv[i]<0;ref[i]=own?dem[i]:ref[recv[i]];rq[i]=own?acc[i]*ckm:rq[recv[i]];hand[i]=dem[i]-ref[i]}
  const sea=new Uint8Array(N),q=[];for(let i=0;i<N;i++){const r=(i/W)|0,c=i%W;if(dem[i]<=0.3&&(low&&low[i]?low[i]==3:r==0||c==0||r==H-1||c==W-1)){sea[i]=1;q.push(i)}}
  while(q.length){const i=q.pop(),r=(i/W)|0,c=i%W;for(let k=0;k<8;k++){const rr=r+DR[k],cc=c+DC[k];if(rr<0||cc<0||rr>=H||cc>=W)continue;const j=rr*W+cc;if(!sea[j]&&dem[j]<=0.3&&!(low&&low[j]&&low[j]<3)){sea[j]=1;q.push(j)}}}
  // isolotti di pochi pixel in mare (v0.20): sotto 2 ha e circondati solo dal mare sono errori del rilievo o scogli: diventano mare
  {const seen=new Uint8Array(N),maxC=Math.max(4,20000/(cm*cm));let gone=0;
   for(let s0=0;s0<N;s0++){if(sea[s0]||seen[s0])continue;const comp=[s0];seen[s0]=1;let edge=false,big=false;
     for(let k0=0;k0<comp.length;k0++){const i=comp[k0],r=(i/W)|0,c=i%W;if(r==0||c==0||r==H-1||c==W-1)edge=true;
       for(let k=0;k<8;k++){const rr=r+DR[k],cc=c+DC[k];if(rr<0||cc<0||rr>=H||cc>=W)continue;const j=rr*W+cc;if(!sea[j]&&!seen[j]){seen[j]=1;comp.push(j);if(comp.length>maxC)big=true}}}
     if(!big&&!edge)for(const i of comp){sea[i]=1;gone++}}
   if(gone)log(`Rilievo: ${gone} celle di isolotti minuscoli tolte dal mare`)}
  // A2: umido potenziale; nucleo persistente (conche chiuse, quasi al livello del fiume) = palude anche se vicino ai villaggi
  let wet=new Uint8Array(N),core=new Uint8Array(N);
  for(let i=0;i<N;i++){const dep=f[i]-dem[i];// dove scorre piu' acqua la falda e' piu' alta: le soglie seguono la radice cubica dell'acqua. Una conca dove non scorre quasi niente resta asciutta.
    // Un fiume grande porta acqua da lontano: la sua piana e' umida anche nel deserto (Nilo)
    const hf=Math.max(0.3,Math.min(1.6,Math.cbrt(flow[i]))),full=flow[i]>0.15;
    wet[i]=((hand[i]<K.hand*(rq[i]>=3000?Math.max(1,hf):hf)&&slope[i]<2)||(dep>0.5&&slope[i]<1.5&&full))?1:0;core[i]=((dep>0.8&&slope[i]<1&&full)||(hand[i]<0.8*hf&&slope[i]<0.8&&!stream[i]&&full))?1:0}
  const morph=(a,er)=>{const o=new Uint8Array(N);for(let r=0;r<H;r++)for(let c=0;c<W;c++){let v=er?1:0;for(let dr=-1;dr<=1;dr++)for(let dc=-1;dc<=1;dc++){const x=a[Math.min(H-1,Math.max(0,r+dr))*W+Math.min(W-1,Math.max(0,c+dc))];if(er&&!x)v=0;if(!er&&x)v=1}o[r*W+c]=v}return o};
  wet=morph(morph(wet,1),0);core=morph(morph(core,1),0);for(let i=0;i<N;i++){if(sea[i]){wet[i]=0;core[i]=0}if(!wet[i])core[i]=0}
  // PIANA IRRIGABILE (v0.29): dove e' secco, la terra piatta entro 25 km da un grande fiume e meno di 10 m sopra il suo livello (l'altezza delle sponde di un grande fiume) prende l'acqua del fiume, anche se il pendio non scola li' (valle del Nilo)
  {const bigR=i=>stream[i]&&acc[i]*ckm>=3000,m=new Uint8Array(N);let any=false;for(let i=0;i<N;i++)if(bigR(i)){m[i]=1;any=true}
   if(any){const d=distT(m,W,H),flatZ=boxBlur(dem,W,H,400/cm), // quota lisciata: case e argini di oggi non contano
     lev=new Float32Array(N),by=sortIdx(d,true),max=25000/cm;
     for(const i of by){if(d[i]>max)break;if(m[i]){lev[i]=dem[i];continue}const r=(i/W)|0,c=i%W;let bj=-1;for(let k=0;k<8;k++){const rr=r+DR[k],cc=c+DC[k];if(rr<0||cc<0||rr>=H||cc>=W)continue;const j=rr*W+cc;if(d[j]<d[i]&&(bj<0||d[j]+DD[k]<d[bj]+0.001))bj=j}
       if(bj<0)continue;lev[i]=lev[bj];if(arid[i]<0.5&&!sea[i]&&slope[i]<4&&flatZ[i]-lev[i]<10)wet[i]=1}}}
  const rivers=new Uint8Array(N),openW=new Uint8Array(N),land=new Uint8Array(N),nav=new Uint8Array(N);
  for(let i=0;i<N;i++){if(!stream[i])continue;const A_=acc[i]*ckm,w=0.49*Math.sqrt(A_),rad=Math.round(w/2/cm),r=(i/W)|0,c=i%W;
    let j=i,n=0;const nn=Math.round(8000/cm);while(n<nn&&recv[j]>=0){j=recv[j];n++}const grad=n?(f[i]-f[j])/(n*cm*1.1):1;const isNav=A_>=3000&&grad<0.001;
    for(let dr=-rad;dr<=rad;dr++)for(let dc=-rad;dc<=rad;dc++){if(dr*dr+dc*dc>rad*rad+0.5)continue;const rr=r+dr,cc=c+dc;if(rr<0||cc<0||rr>=H||cc>=W)continue;const k=rr*W+cc;rivers[k]=1;if(isNav)nav[k]=1;if(w>=cm*0.8)openW[k]=1}}
  // lago = superficie piatta nel rilievo (l'acqua ha quota costante) che e' un minimo locale: quasi tutti i vicini del bordo stanno piu' in alto
  // (al massimo il 10% piu' in basso di oltre 1,5 m: l'emissario; le rive del rilievo sono rumorose). Almeno 0,3 km² (ipotesi). Le conche chiuse senza superficie piatta restano umide (palude), non acqua:
  // nelle pianure il rilievo ha buche finte (citta', cave, rumore) che prima diventavano laghi.
  {const flat=new Uint8Array(N),seen=new Uint8Array(N),minC=Math.max(20,0.3e6/(cm*cm));
   for(let r=1;r<H-1;r++)for(let c=1;c<W-1;c++){const i=r*W+c,z=dem[i];let ok=1;for(let k=0;k<8&&ok;k++)if(Math.abs(dem[i+DR[k]*W+DC[k]]-z)>0.05)ok=0;flat[i]=ok}
   for(let s0=0;s0<N;s0++){if(!flat[s0]||seen[s0]||sea[s0])continue;const comp=[s0],z0=dem[s0];seen[s0]=1;let lo=0,bd=0;
     for(let q=0;q<comp.length;q++){const i=comp[q],r=(i/W)|0,c=i%W;for(let k=0;k<8;k++){const rr=r+DR[k],cc=c+DC[k];if(rr<0||cc<0||rr>=H||cc>=W)continue;const j=rr*W+cc;
       if(Math.abs(dem[j]-z0)<=0.05){if(!seen[j]){seen[j]=1;comp.push(j)}}else{bd++;if(dem[j]<z0-1.5)lo++}}}
     if(comp.length>=minC&&lo<=0.1*bd)for(const i of comp)openW[i]=1}}
  // ALLAGATO = ACQUA (v0.19): la palude persistente (conche e fondovalle quasi al livello del fiume) si genera come acqua, non come classe a se'
  for(let i=0;i<N;i++){if(sea[i]||core[i])openW[i]=1;land[i]=openW[i]?0:1}
  // ===== UMIDITA' DEL SUOLO in 4 classi (v0.19). Indici pubblicati: TWI (Beven e Kirkby 1979) per l'umidita' relativa, HAND (Renno' 2008, Nobre 2011)
  // per la falda vicina alla superficie. 0 arido = TWI basso: il 30% piu' asciutto della zona con il clima di Siena, di piu' dove piove meno (v0.28);
  // 1 medio = il resto; 2 umido = falda vicina (HAND < 3 m e quasi piano, o conca); 3 allagato = gia' trasformato in acqua sopra
  const twi=new Float32Array(N);for(let i=0;i<N;i++)twi[i]=Math.log(acc[i]*cm/(Math.tan(slope[i]*Math.PI/180)+0.001));
  const ts=new Float32Array(Math.ceil(N/5));for(let i=0,k=0;i<N;i+=5)ts[k++]=twi[i];ts.sort();
  const dryAt=i=>ts[Math.max(0,Math.floor(ts.length*Math.max(0.05,Math.min(0.95,0.27/arid[i])))-1)];
  const hum=new Uint8Array(N);for(let i=0;i<N;i++)hum[i]=!land[i]?(core[i]?3:1):wet[i]?2:dryAt(i)<twi[i]?1:0;
  // fertilita' per classe (ipotesi): arido 0,75, medio 1, umido 0,6 (suoli pesanti, ristagno); lisciata a scala di campo
  const HF=[0.75,1,0.6,0];let moist=new Float32Array(N);for(let i=0;i<N;i++)moist[i]=HF[hum[i]];
  moist=gauss(moist,W,H,Math.max(1,400/cm));
  // quanto si coltiva senza irrigare: tutto sopra 0,5, niente sotto 0,1. La terra umida lungo i fiumi si coltiva anche nel deserto (Nilo)
  const farmable=i=>wet[i]?1:Math.max(0,Math.min(1,(arid[i]-0.1)/0.4));let nfarm=0,nl=0;for(let i=0;i<N;i++)if(land[i]){nl++;nfarm+=farmable(i)}const live1=nl?nfarm/nl:1;
  // POPOLAZIONE DAL CLIMA E DAL TERRENO (v0.30, T.auto): quanta gente regge un km² nel 1300. Tre freni, ognuno tra 0 e 1: acqua (farmable), calore, pendenza. Vale ovunque; le tabelle europee restano per le altre modalita'
  // calore: niente sotto 3 °C di media, pieno tra 12 e 18, 40% sopra i 26 (suoli lavati, malattie). Nella piana irrigata di una terra secca vale il doppio: il fiume porta acqua e limo ogni anno
  const ramp=(x,a,b)=>Math.max(0,Math.min(1,(x-a)/(b-a))),heat=i=>ramp(warm[i],3,12)*(1-0.6*ramp(warm[i],18,26)),PMAX=55;
  let near=null,dMean=T.d,uMean=T.u,Pall=0,Purb=0;
  if(T.auto){const cap=new Float32Array(N);for(let i=0;i<N;i++)cap[i]=land[i]?PMAX*(wet[i]&&arid[i]<0.5?2*ramp(warm[i],3,12):farmable(i)*heat(i))*Math.exp(-((slope[i]/12)**2)):0;
    near=gauss(cap,W,H,Math.max(1,3000/cm)); // la gente dei dintorni (3 km), non della cella
    for(let i=0;i<N;i++)if(land[i]){Pall+=cap[i]*ckm;Purb+=cap[i]*ckm*Math.min(0.2,0.004*near[i])}
    dMean=nl?Pall/(nl*ckm):0;uMean=Pall?100*Purb/Pall:0;S.T={...T,d:Math.round(dMean*10)/10,u:Math.round(uMean)};log(`Popolazione da clima e terreno: ${S.T.d.toLocaleString("it")} abitanti per km², ${S.T.u}% in città`)}
  const suit=new Float32Array(N);for(let i=0;i<N;i++)suit[i]=Math.exp(-((slope[i]/8)**2))*moist[i]*land[i]*farmable(i)*(T.auto?heat(i):1);
  // ===== 2. INSEDIAMENTI: punteggio di sito + genius loci
  // fotografie dei passi per il disegno progressivo (v0.21): la pagina le disegna mentre il calcolo va avanti
  snap(1,{W,H,cm,ckm,dem,wet,core,rivers,openW,nav,acc,recv,stream,land,sea});
  log("Insediamenti");
  const farm=boxBlur(suit,W,H,2500/cm),demM=boxBlur(dem,W,H,1000/cm);
  const big=new Uint8Array(N),conf=new Uint8Array(N);
  for(let i=0;i<N;i++){big[i]=stream[i]&&acc[i]*ckm>=10?1:0}
  {const up=new Uint8Array(N);for(let i=0;i<N;i++)if(stream[i]&&acc[i]*ckm>=50&&recv[i]>=0)up[recv[i]]++;for(let i=0;i<N;i++)if(up[i]>=2&&acc[i]*ckm>=100)conf[i]=1}
  const dWat=distT(big,W,H),dConf=distT(conf,W,H),dNav=distT(nav,W,H),dSea=distT(sea,W,H);
  const site=new Float32Array(N);
  for(let i=0;i<N;i++){if(!land[i]||core[i]){site[i]=0;continue}
    const build=slope[i]<5?1:Math.exp(-(((slope[i]-5)/4)**2)),defend=Math.min(1,Math.max(0,(dem[i]-demM[i])/15)),water=Math.exp(-dWat[i]*cm/500);
    const bonus=(1+0.6*Math.exp(-dConf[i]*cm/1000))*(1+0.5*Math.exp(-dNav[i]*cm/800))*(1+0.4*Math.exp(-dSea[i]*cm/1000));
    site[i]=(0.4+0.6*build)*(0.7+0.3*defend)*farm[i]*(0.5+0.5*water)*bonus*(wet[i]?0.6:1)}
  const LOCI={city:1.0,town:0.6,village:0.3,hamlet:0.1};
  let cand=[];
  for(const p of(A.places||[])){const r=Math.min(H-1,Math.max(0,Math.round(p.y))),c=Math.min(W-1,Math.max(0,Math.round(p.x)));
    // aggancia il luogo moderno al sito migliore entro ~300 m
    let bi=r*W+c,R0=Math.max(1,Math.round(300/cm));for(let dr=-R0;dr<=R0;dr++)for(let dc=-R0;dc<=R0;dc++){const rr=r+dr,cc=c+dc;if(rr<0||cc<0||rr>=H||cc>=W)continue;const k=rr*W+cc;if(site[k]>site[bi])bi=k}
    if(!land[bi])continue;cand.push({i:bi,r:(bi/W)|0,c:bi%W,loci:p.cls,name:p.name,hist:p.hist||0,sc:site[bi]*(1+K.gl*((LOCI[p.cls]||0.1)+0.3*Math.min(4,p.hist||0)))})}
  // senza localita' moderne (o troppo poche): siti migliori dal solo rilievo, a distanza minima di ~2 km
  const km2=nl*ckm*live1,P=T.auto?Pall:T.d*km2,Pu=T.auto?Purb:P*T.u/100,Pr=P-Pu;
  const nWant=Math.round(Pr/K.vil);   // villaggio medio ~180 ab (ipotesi; Domesday ~20 famiglie)
  if(cand.length<nWant*0.5){const sp=Math.max(2,Math.round(2000/cm)),taken=new Uint8Array(N);
    const idx=topK(site,land,Math.min(N,Math.max(nWant*400,20000)));for(const i of idx){if(cand.length>=nWant)break;if(taken[i])continue;const r=(i/W)|0,c=i%W;
      for(let dr=-sp;dr<=sp;dr++)for(let dc=-sp;dc<=sp;dc++){const rr=r+dr,cc=c+dc;if(rr>=0&&cc>=0&&rr<H&&cc<W)taken[rr*W+cc]=1}
      cand.push({i,r,c,loci:null,sc:site[i]})}}
  // citta': quante (rank-size con taglia minima 2.000 ab, ipotesi) e quali (miglior punteggio, almeno 10 km l'una dall'altra)
  let nT=0;{for(let n=1;n<60;n++){let Hn=0;for(let k=1;k<=n;k++)Hn+=1/k;if(Pu/Hn/n>=K.minTown)nT=n;else break}}
  cand.sort((a,b)=>b.sc-a.sc||a.i-b.i);const towns=[],minD=K.town*1000/cm;
  for(const c of cand){if(towns.length>=nT)break;if(towns.every(t=>Math.hypot(t.r-c.r,t.c-c.c)>=minD)){c.town=true;towns.push(c)}}
  let Hn=0;for(let k=1;k<=towns.length;k++)Hn+=1/k;towns.forEach((t,k)=>t.pop=Pu/Hn/(k+1));
  const rur=cand.filter(c=>!c.town),rw=rur.map(c=>c.sc*(c.loci=="hamlet"?0.3:1)),rs=rw.reduce((a,b)=>a+b,0)||1;rur.forEach((c,k)=>c.pop=Pr*rw[k]/rs);
  const nodes=cand.map(c=>({x:c.c,y:c.r,r:c.r,c:c.c,cls:c.town?"town":(c.loci=="hamlet"?"hamlet":"village"),pop:c.pop,name:c.name}));
  // ===== 3-4. APERTURA (a fatica) e STRADE, in ciclo: apri, traccia le strade, riapri con le strade
  const baseCost=new Float32Array(N);for(let i=0;i<N;i++)baseCost[i]=1+((Math.tan(slope[i]*Math.PI/180)*100/8)**2)*0.5+(wet[i]?2:0)+(acc[i]*ckm>=130?6:0)+(land[i]?0:80);
  const popr=new Float32Array(N);for(const n of nodes)popr[n.r*W+n.c]+=n.pop;
  const g1=gauss(popr,W,H,1500/cm),g2=gauss(popr,W,H,6000/cm);
  // distanza dal centro abitato piu' vicino: in linea d'aria (senza costo) o a fatica (costo medio tra le due celle, per la distanza)
  const dij=cost=>{const d=new Float64Array(N).fill(Infinity),hq=new Buckets();for(const n of nodes){const i=n.r*W+n.c;d[i]=0;hq.push(0,i)}
    let np=0;while(hq.size){if((++np&2047)==0&&due())frame("reach",i=>d[i]<Infinity&&land[i]?1:0);const i=hq.pop(),dk=hq.lastKey;if(dk>d[i])continue;const r=(i/W)|0,c=i%W,ci=cost?cost[i]:0;for(let k=0;k<8;k++){const rr=r+DR[k],cc=c+DC[k];if(rr<0||cc<0||rr>=H||cc>=W)continue;const j=rr*W+cc,nd_=dk+DD[k]*(cost?(ci+cost[j])/2:1);if(nd_<d[j]){d[j]=nd_;hq.push(nd_,j)}}}return d};
  const de=dij(null);let nland=0;for(let i=0;i<N;i++)nland+=land[i];let qa=quota(T.d),nopen=Math.floor(qa*nland*live1);
  if(T.auto){let s=0;for(let i=0;i<N;i++)if(land[i])s+=quota(near[i])*farmable(i)*Math.min(1,2*heat(i));nopen=Math.floor(s);qa=nland?s/nland:0}
  const openPass=(cost)=>{const dc=dij(cost),pot=new Float32Array(N);
    for(let i=0;i<N;i++)pot[i]=(g1[i]+0.15*g2[i])*Math.exp(-Math.max(0,dc[i]-de[i])*cm/(K.fatica*1000));
    const lv=Float32Array.from(pot.filter((_,i)=>i%7==0&&land[i])).sort();const p99=lv[Math.floor(lv.length*0.99)]||1;
    const score=new Float32Array(N);for(let i=0;i<N;i++)score[i]=Math.exp(-((slope[i]/8)**2))*Math.sqrt(Math.max(0,pot[i]/p99))*land[i]*(core[i]?0:(wet[i]?0.9:moist[i]));
    const ord=sortIdx(score,false),rank=new Uint32Array(N);for(let k=0;k<N;k++)rank[ord[k]]=k;
    const op=new Uint8Array(N);for(let i=0;i<N;i++)op[i]=(rank[i]<nopen&&land[i]&&!core[i])?1:0;return{op,rank,score}};
  snap(2,{site,land,nodes});
  log("Apertura 1");let O=openPass(baseCost);
  log("Strade");
  const RN=nodes.filter(n=>n.cls!="hamlet");
  // i collegamenti (grafo di Gabriel sulla triangolazione di Delaunay) dipendono solo dai centri: si calcolano una volta
  const edges=[];
  if(RN.length>2&&typeof d3!="undefined"){
    const del=d3.Delaunay.from(RN,n=>n.x,n=>n.y),{triangles:t,halfedges:he}=del;
    const inC=(a,b,p)=>{const mx=(a.x+b.x)/2,my=(a.y+b.y)/2,rr=((a.x-b.x)**2+(a.y-b.y)**2)/4;return (p.x-mx)**2+(p.y-my)**2<rr*0.998};
    for(let e=0;e<t.length;e++){if(he[e]>=0&&he[e]<e)continue;const a=t[e],b=t[e%3==2?e-2:e+1],o1=t[e%3==0?e+2:e-1];let ok=!inC(RN[a],RN[b],RN[o1]);
      if(ok&&he[e]>=0){const e2=he[e],o2=t[e2%3==0?e2+2:e2-1];ok=!inC(RN[a],RN[b],RN[o2])}if(ok)edges.push([a,b])}}
  // un percorso si ricalcola solo se nel suo riquadro e' cambiato almeno un costo dal giro prima (somme cumulate delle celle cambiate): negli ultimi giri quasi nessuno
  let cost0=null,paths0=null;const h2=new Heap(4096);let dist=new Float64Array(0),prev=new Int32Array(0);
  const buildRoads=(O)=>{const road=new Uint8Array(N),bridge=new Uint8Array(N),roadStats={edges:0,roads:0};let paths=[];
  if(edges.length){
    const cost2=new Float32Array(N);for(let i=0;i<N;i++)cost2[i]=baseCost[i]*(O.op[i]?0.7:1.3);   // si passa meglio nell'aperto
    let sum=null;const W1=W+1;if(cost0){sum=new Uint32Array(W1*(H+1));for(let r=0;r<H;r++){let s=0;for(let c=0;c<W;c++){const i=r*W+c;if(cost2[i]!=cost0[i])s++;sum[(r+1)*W1+c+1]=sum[r*W1+c+1]+s}}}
    let fresh=[],first=true;const flush=()=>{live("roads",{first,lines:fresh});fresh=[];first=false};
    for(let ei=0;ei<edges.length;ei++){const[a,b]=edges[ei];if(due())flush();const A_=RN[a],B_=RN[b],m=15,r0=Math.max(0,Math.min(A_.r,B_.r)-m),r1=Math.min(H-1,Math.max(A_.r,B_.r)+m),c0=Math.max(0,Math.min(A_.c,B_.c)-m),c1=Math.min(W-1,Math.max(A_.c,B_.c)+m);
      const L=Math.hypot(A_.x-B_.x,A_.y-B_.y)*cm/1000,w=A_.pop*B_.pop/(1+L)**2;
      if(sum&&sum[(r1+1)*W1+c1+1]-sum[r0*W1+c1+1]-sum[(r1+1)*W1+c0]+sum[r0*W1+c0]==0){const o=paths0[ei];paths.push({w,p:o.p,L,c:o.c,a,b});fresh.push(Int32Array.from(o.p));continue}
      const ww=c1-c0+1,hh=r1-r0+1,sz=ww*hh;if(dist.length<sz){dist=new Float64Array(2*sz);prev=new Int32Array(2*sz)}dist.fill(Infinity,0,sz);prev.fill(-1,0,sz);h2.clear();
      const s0=(A_.r-r0)*ww+(A_.c-c0),tg=(B_.r-r0)*ww+(B_.c-c0);dist[s0]=0;h2.push(0,s0);
      while(h2.size){const i=h2.pop(),dk=h2.lastKey;if(dk>dist[i])continue;if(i==tg)break;const r=(i/ww)|0,c=i%ww,ci=cost2[(r+r0)*W+c+c0];
        for(let k=0;k<8;k++){const rr=r+DR[k],cc=c+DC[k];if(rr<0||cc<0||rr>=hh||cc>=ww)continue;const j=rr*ww+cc,nd_=dk+DD[k]*(ci+cost2[(rr+r0)*W+cc+c0])/2;if(nd_<dist[j]){dist[j]=nd_;prev[j]=i;h2.push(nd_,j)}}}
      const p=[];let i=tg;while(i>=0){p.push(((i/ww)|0)+r0,(i%ww)+c0);if(i==s0)break;i=prev[i]}
      paths.push({w,p,L,c:dist[tg],a,b});fresh.push(Int32Array.from(p))}
    flush();cost0=cost2;paths0=paths;
    // investimento: si costruisce una strada solo dove il traffico la ripaga. Quota di collegamenti che diventano strade
    // cresce con densita' e citta' (ipotesi); il resto sono sentieri
    const share=Math.min(0.9,Math.max(0.05,K.roads*Math.min(0.6,Math.max(0.12,0.08+dMean/150+uMean/80))));
    const ws=paths.map(p=>p.w).sort((a,b)=>b-a),wr=ws[Math.max(0,Math.floor(ws.length*share)-1)],wm=ws[Math.max(0,Math.floor(ws.length*share*0.3)-1)];
    // strade maestre: il percorso piu' facile tra citta' vicine (triangolazione delle citta') sulla rete dei collegamenti locali.
    // Cosi' le principali formano assi continui da citta' a citta', non brevi tratti tra villaggi grossi.
    const TI=[];RN.forEach((n,i)=>{if(n.cls=="town")TI.push(i)});let mainSet=null;
    if(TI.length>=2){mainSet=new Set();const adj=RN.map(()=>[]);paths.forEach((P_,k)=>{adj[P_.a].push([P_.b,k]);adj[P_.b].push([P_.a,k])});
      let pairs=[];if(TI.length==2)pairs=[[TI[0],TI[1]]];else{const dl=d3.Delaunay.from(TI.map(i=>RN[i]),n=>n.x,n=>n.y),tt=dl.triangles,hh=dl.halfedges;
        for(let e=0;e<tt.length;e++){if(hh[e]>=0&&hh[e]<e)continue;pairs.push([TI[tt[e]],TI[tt[e%3==2?e-2:e+1]]])}
        if(!pairs.length){const s_=[...TI].sort((a,b)=>RN[a].x-RN[b].x||RN[a].y-RN[b].y);for(let k=1;k<s_.length;k++)pairs.push([s_[k-1],s_[k]])}}
      for(const[sa,sb]of pairs){const dd=new Float64Array(RN.length).fill(Infinity),pe=new Int32Array(RN.length).fill(-1),hq=new Heap();dd[sa]=0;hq.push(0,sa);
        while(hq.size){const u=hq.pop(),du=hq.lastKey;if(du>dd[u])continue;if(u==sb)break;for(const[v,k]of adj[u]){const nd_=du+paths[k].c;if(nd_<dd[v]){dd[v]=nd_;pe[v]=k;hq.push(nd_,v)}}}
        if(!isFinite(dd[sb]))continue;let v=sb;while(v!=sa&&pe[v]>=0){const k=pe[v];mainSet.add(k);v=paths[k].a==v?paths[k].b:paths[k].a}}}
    paths.forEach((P_,k)=>{P_.main=mainSet?mainSet.has(k):P_.w>=wm});
    for(const P_ of paths){const cl=P_.main?3:P_.w>=wr?2:1;P_.cl=cl;if(cl>1)roadStats.roads++;for(let k=0;k<P_.p.length;k+=2){const i=P_.p[k]*W+P_.p[k+1];road[i]=Math.max(road[i],cl);if(cl==3&&stream[i]&&acc[i]*ckm>=100)bridge[i]=1}}
    roadStats.edges=paths.length;
  }
  return{road,bridge,roadStats,paths}};
  // ciclo: strade sull'aperto, poi si riapre con le strade, finche' l'aperto cambia meno dell'1% (al massimo 5 giri)
  let RD=buildRoads(O),iter=1;
  for(;iter<5;iter++){log("Apertura "+(iter+1));const cost3=new Float32Array(N);for(let i=0;i<N;i++)cost3[i]=RD.road[i]>=2?Math.min(baseCost[i],0.6):baseCost[i];
    const O2=openPass(cost3);let ch=0;for(let i=0;i<N;i++)if(O2.op[i]!=O.op[i])ch++;O=O2;log(`  celle cambiate: ${(ch/nopen*100).toFixed(1)}%`);
    RD=buildRoads(O);if(ch<0.01*nopen)break}
  const{road,bridge,roadStats,paths}=RD;roadStats.giri=iter+1;
  // ===== 5. COPERTURA
  snap(3,{rank:O.rank,nland,qa,land});
  log("Copertura");
  const{op,rank,score}=O;let nop=0;for(let i=0;i<N;i++)nop+=op[i];
  // quote di campo, frutteto e landa: dal regime europeo, o cella per cella da clima (v0.30). Il prato e' il resto. Frutteti dove e' caldo e non troppo umido; landa dove piove troppo (suoli lavati) o troppo poco; quasi tutto campo nella piana irrigata; prato dove fa freddo
  const share=T.auto?i=>{const a=arid[i],t=warm[i];if(wet[i]&&a<0.5)return[0.8,0.04,0];const per=0.18*ramp(t,8.5,13)*(1-ramp(a,0.9,1.3)),lan=0.04+0.16*Math.max(ramp(a,1,1.5),1-ramp(a,0.3,0.5)),pra=0.25+0.38*(1-ramp(t,4,9));return[Math.max(0,1-per-lan-pra),per,lan]}:()=>[REGIME[T.r][0],REGIME[T.r][1],REGIME[T.r][3]];
  let sem=0,per=0,lan=0;for(let i=0;i<N;i++)if(op[i]){const s=share(i);sem+=s[0]/nop;per+=s[1]/nop;lan+=s[2]/nop}
  const by=k=>T.auto?score.map((v,i)=>op[i]?v*share(i)[k]:0):score;
  const cls=new Uint8Array(N).fill(5),cover=()=>frame("cover",i=>land[i]?cls[i]:7);
  for(let i=0;i<N;i++)if(op[i])cls[i]=3;cover();
  const pm=new Uint8Array(N);for(let i=0;i<N;i++)pm[i]=op[i]&&slope[i]>2&&slope[i]<15&&(latOf((i/W)|0)<0?Math.min(asp[i],360-asp[i]):Math.abs(asp[i]-180))<70&&!wet[i]&&share(i)[1]>0?1:0;
  for(const i of topK(by(1),pm,Math.floor(per*nop)))cls[i]=2;cover();
  const am=new Uint8Array(N);for(let i=0;i<N;i++)am[i]=op[i]&&(!wet[i]||arid[i]<0.4)&&cls[i]!=2?1:0;for(const i of topK(by(0),am,Math.floor(sem*nop)))cls[i]=1;cover();
  if(lan>0){const lm=new Uint8Array(N);for(let i=0;i<N;i++)lm[i]=op[i]&&cls[i]==3&&!wet[i]?1:0;for(const i of topK(score,lm,Math.floor(lan*nop),true))cls[i]=4}
  // ROCCIA (v0.19, ipotesi da studi di versante): dove la pendenza non trattiene il suolo. Oltre 40° ovunque; oltre 30° se il suolo e' arido
  // (la soglia di copertura vegetale scende nei versanti piu' secchi). L'umido non aperto resta bosco (bosco umido): niente piu' palude
  // LIMITE DEL BOSCO (v0.19, approssimazione di un fatto misurato: Koerner e Paulsen 2004, isoterma ~6,4 °C della stagione vegetativa):
  // ~2.100 m nelle Alpi a 46°N, ~90 m in meno per grado di latitudine. Sopra, il bosco lascia il posto al prato alpino
  const treeAt=r=>Math.max(0,Math.min(4000,2100-90*(Math.abs(latOf(r))-46)));
  // SECCO (v0.28): sotto 0,4 il bosco non sta in piedi e diventa Landa (macchia, steppa); sotto 0,15 il suolo e' nudo (Roccia: deserto). Lungo i fiumi resta bosco
  for(let i=0,tree=0;i<N;i++){if(i%W==0)tree=treeAt(i/W);if(cls[i]==5&&dem[i]>tree)cls[i]=3;if(cls[i]==5&&!wet[i]&&arid[i]<0.4)cls[i]=arid[i]<0.15?8:4;if(land[i]&&!op[i]&&(slope[i]>40||(hum[i]==0&&slope[i]>30)))cls[i]=8;if(!land[i])cls[i]=7}
  cover();
  // superficie costruita dei centri (v0.20): non e' piu' una copertura (la copertura resta quella sotto), serve al dettaglio fine e alle statistiche
  const built=new Uint8Array(N);
  for(const n of nodes){const r=Math.round(Math.sqrt(n.pop/600)*104/cm);if(r==0&&cm>150&&n.cls=="hamlet")continue;
    for(let dy=-r;dy<=r;dy++)for(let dx=-r;dx<=r;dx++){if(dx*dx+dy*dy>r*r+0.5)continue;const y=n.r+dy,x=n.c+dx;if(y>=0&&x>=0&&y<H&&x<W)built[y*W+x]=1}}
  Object.assign(S,{W,H,cm,ckm,slope,wet,core,rivers,openW,land,nav,acc,recv,stream,nodes,built,rank,nland,qa,cls,road,bridge,site,roadStats,paths,sea});
  S.A={dem,places:A.places||[]}; // il resto dell'area non serve piu': non si rimanda indietro
  return S;
}
return {ARCH,archRow,Heap,KNOBS,generate,hydroCore};
}
if(typeof window!=="undefined")Object.assign(window,HM_ENGINE());
