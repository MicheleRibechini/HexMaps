// Motore del generatore di mappe storiche v0.5 (HexMaps). Solo regole (MAPPE-STORICHE-REGOLE), nessuna IA, nessun caso.
// Tutti i numeri marcati "ipotesi" vanno tarati (fase 4).
// Tutto il motore sta in una funzione: cosi' gira sia nella pagina sia in un Web Worker (calcolo in background, annullabile).
function HM_ENGINE(){
const OPEN_CURVE=[[0,.10],[5,.15],[15,.30],[30,.50],[60,.67],[120,.80]];
const REGIME={atlantico:[.50,0,.30,.20],continentale:[.68,.04,.25,.03],mediterraneo:[.52,.18,.25,.05],montano:[.30,.02,.63,.05]};
const PAL=["#7a2e2e","#e6d47e","#a77cc9","#a9d27c","#c79aa3","#2f6b3a","#5fa89c","#3b6fb5","#9a9a9a"];
const NAMES=["Insediamento","Seminativo","Coltura permanente","Prato e pascolo","Landa","Bosco","Palude","Acqua","Roccia"];
const T5=[0,1,1,2,2,3,4,4,2],PAL5=["#7a2e2e","#e6d47e","#cfe0a0","#2f6b3a","#4f86c6"],N5=["Abitato","Coltivo","Aperto","Bosco","Palude e acqua"];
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
class Heap{constructor(){this.k=[];this.v=[]}push(key,v){const k=this.k,a=this.v;let i=k.length;k.push(key);a.push(v);while(i>0){const p=(i-1)>>1;if(k[p]<=key)break;k[i]=k[p];a[i]=a[p];i=p}k[i]=key;a[i]=v}
 pop(){const k=this.k,a=this.v,top=a[0],tk=k[0];const lk=k.pop(),lv=a.pop();if(k.length){let i=0;const n=k.length;while(true){let c=2*i+1;if(c>=n)break;if(c+1<n&&k[c+1]<k[c])c++;if(k[c]>=lk)break;k[i]=k[c];a[i]=a[c];i=c}k[i]=lk;a[i]=lv}this.lastKey=tk;return top}get size(){return this.k.length}}
const DR=[-1,-1,-1,0,0,1,1,1],DC=[-1,0,1,-1,1,-1,0,1],DD=[1.414,1,1.414,1,1,1.414,1,1.414];
function boxBlur(src,w,h,r){r=Math.round(r);if(r<1)return Float32Array.from(src);const t=new Float32Array(w*h),o=new Float32Array(w*h);
  for(let y=0;y<h;y++){let s=0;const b=y*w;for(let x=-r;x<=r;x++)s+=src[b+Math.min(w-1,Math.max(0,x))];for(let x=0;x<w;x++){t[b+x]=s/(2*r+1);s+=src[b+Math.min(w-1,x+r+1)]-src[b+Math.max(0,x-r)]}}
  for(let x=0;x<w;x++){let s=0;for(let y=-r;y<=r;y++)s+=t[Math.min(h-1,Math.max(0,y))*w+x];for(let y=0;y<h;y++){o[y*w+x]=s/(2*r+1);s+=t[Math.min(h-1,y+r+1)*w+x]-t[Math.max(0,y-r)*w+x]}}return o}
function gauss(src,w,h,sigma){const r=Math.max(1,Math.round(Math.sqrt(12*sigma*sigma/3+1)/2));let a=src;for(let i=0;i<3;i++)a=boxBlur(a,w,h,r);return a}
function topK(score,mask,k,asc){const idx=[];for(let i=0;i<score.length;i++)if(mask[i])idx.push(i);idx.sort((a,b)=>asc?score[a]-score[b]||a-b:score[b]-score[a]||a-b);return idx.slice(0,Math.max(0,k))}
// distanza approssimata (chamfer 3-4) in celle dalle celle di una maschera
function distT(mask,W,H){const N=W*H,d=new Float32Array(N);for(let i=0;i<N;i++)d[i]=mask[i]?0:1e9;
  for(let r=0;r<H;r++)for(let c=0;c<W;c++){const i=r*W+c;let v=d[i];if(c>0)v=Math.min(v,d[i-1]+1);if(r>0){v=Math.min(v,d[i-W]+1);if(c>0)v=Math.min(v,d[i-W-1]+1.414);if(c<W-1)v=Math.min(v,d[i-W+1]+1.414)}d[i]=v}
  for(let r=H-1;r>=0;r--)for(let c=W-1;c>=0;c--){const i=r*W+c;let v=d[i];if(c<W-1)v=Math.min(v,d[i+1]+1);if(r<H-1){v=Math.min(v,d[i+W]+1);if(c<W-1)v=Math.min(v,d[i+W+1]+1.414);if(c>0)v=Math.min(v,d[i+W-1]+1.414)}d[i]=v}return d}
// ---------- idrologia: riempimento conche, direzioni D8, ordine dall'alto
function hydroCore(dem,W,H,noSeed){const N=W*H,f=new Float32Array(dem),done=new Uint8Array(N),hp=new Heap();
  for(let r=0;r<H;r++)for(let c=0;c<W;c++)if(r==0||c==0||r==H-1||c==W-1){const i=r*W+c;if(noSeed&&noSeed[i])continue;hp.push(dem[i],i);done[i]=1}
  while(hp.size){const i=hp.pop(),z=hp.lastKey,r=(i/W)|0,c=i%W;for(let k=0;k<8;k++){const rr=r+DR[k],cc=c+DC[k];if(rr<0||cc<0||rr>=H||cc>=W)continue;const j=rr*W+cc;if(done[j])continue;done[j]=1;let nz=dem[j];if(nz<=z)nz=z+0.002;f[j]=nz;hp.push(nz,j)}}
  const recv=new Int32Array(N).fill(-1);
  for(let r=0;r<H;r++)for(let c=0;c<W;c++){const i=r*W+c;let best=0,b=-1;for(let k=0;k<8;k++){const rr=r+DR[k],cc=c+DC[k];if(rr<0||cc<0||rr>=H||cc>=W)continue;const s=(f[i]-f[rr*W+cc])/DD[k];if(s>best){best=s;b=rr*W+cc}}recv[i]=b}
  const order=new Uint32Array(N);for(let i=0;i<N;i++)order[i]=i;order.sort((a,b)=>f[b]-f[a]||a-b);return{f,recv,order}}
// ---------- il generatore. A: {w,h,cm,dem,crop:[r0,r1,c0,c1],inflow:[[i,km2]],places:[{x,y,cls,name}]}. T: parametri.
// Manopole (pannello Avanzato). Valori predefiniti = regole come scritte; tutte ipotesi da tarare.
const KNOBS={gl:1,town:10,minTown:2000,vil:180,river:4.3,hand:3,fatica:2,roads:1};
function generate(A,T,log=()=>{}){
  const K=Object.assign({},KNOBS,T.k||{});
  const W=A.w,H=A.h,N=W*H,cm=A.cm,dem=A.dem,S={A,T},ckm=cm*cm/1e6;
  const slope=new Float32Array(N),asp=new Float32Array(N);
  for(let r=0;r<H;r++)for(let c=0;c<W;c++){const i=r*W+c,c1=Math.min(W-1,c+1),c0=Math.max(0,c-1),r1=Math.min(H-1,r+1),r0=Math.max(0,r-1);
    const gx=(dem[r*W+c1]-dem[r*W+c0])/((c1-c0)*cm),gy=(dem[r1*W+c]-dem[r0*W+c])/((r1-r0)*cm);
    slope[i]=Math.atan(Math.hypot(gx,gy))*180/Math.PI;asp[i]=((Math.atan2(-gx,gy)*180/Math.PI)+360)%360}
  // ===== 1. ACQUE (solo altimetria)
  log("Acque");
  const noSeed=new Uint8Array(N);
  for(const[i0]of(A.inflow||[])){const r0=(i0/W)|0,c0=i0%W,z0=dem[i0],R0=Math.round(4000/cm);
    for(let r=Math.max(0,r0-R0);r<=Math.min(H-1,r0+R0);r++)for(let c=Math.max(0,c0-R0);c<=Math.min(W-1,c0+R0);c++){const i=r*W+c;if((r==0||c==0||r==H-1||c==W-1)&&dem[i]<z0+5)noSeed[i]=1}}
  const{f,recv,order}=hydroCore(dem,W,H,noSeed);
  const acc=new Float32Array(N).fill(1);for(const[i,k]of(A.inflow||[]))acc[i]+=k/ckm;for(let k=0;k<N;k++){const i=order[k];if(recv[i]>=0)acc[recv[i]]+=acc[i]}
  const thr=K.river/ckm,stream=new Uint8Array(N),hand=new Float32Array(N),ref=new Float32Array(N);
  for(let i=0;i<N;i++)stream[i]=acc[i]>=thr;
  for(let k=N-1;k>=0;k--){const i=order[k];ref[i]=(stream[i]||recv[i]<0)?dem[i]:ref[recv[i]];hand[i]=dem[i]-ref[i]}
  const sea=new Uint8Array(N),q=[];for(let i=0;i<N;i++){const r=(i/W)|0,c=i%W;if((r==0||c==0||r==H-1||c==W-1)&&dem[i]<=0.3){sea[i]=1;q.push(i)}}
  while(q.length){const i=q.pop(),r=(i/W)|0,c=i%W;for(let k=0;k<8;k++){const rr=r+DR[k],cc=c+DC[k];if(rr<0||cc<0||rr>=H||cc>=W)continue;const j=rr*W+cc;if(!sea[j]&&dem[j]<=0.3){sea[j]=1;q.push(j)}}}
  // A2: umido potenziale; nucleo persistente (conche chiuse, quasi al livello del fiume) = palude anche se vicino ai villaggi
  let wet=new Uint8Array(N),core=new Uint8Array(N);
  for(let i=0;i<N;i++){const dep=f[i]-dem[i];wet[i]=((hand[i]<K.hand&&slope[i]<2)||(dep>0.5&&slope[i]<1.5))?1:0;core[i]=((dep>0.8&&slope[i]<1)||(hand[i]<0.8&&slope[i]<0.8&&!stream[i]))?1:0}
  const morph=(a,er)=>{const o=new Uint8Array(N);for(let r=0;r<H;r++)for(let c=0;c<W;c++){let v=er?1:0;for(let dr=-1;dr<=1;dr++)for(let dc=-1;dc<=1;dc++){const x=a[Math.min(H-1,Math.max(0,r+dr))*W+Math.min(W-1,Math.max(0,c+dc))];if(er&&!x)v=0;if(!er&&x)v=1}o[r*W+c]=v}return o};
  wet=morph(morph(wet,1),0);core=morph(morph(core,1),0);for(let i=0;i<N;i++){if(sea[i]){wet[i]=0;core[i]=0}if(!wet[i])core[i]=0}
  const rivers=new Uint8Array(N),openW=new Uint8Array(N),land=new Uint8Array(N),nav=new Uint8Array(N);
  for(let i=0;i<N;i++){if(!stream[i])continue;const A_=acc[i]*ckm,w=1.5*Math.sqrt(A_),rad=Math.round(w/2/cm),r=(i/W)|0,c=i%W;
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
  for(let i=0;i<N;i++){if(sea[i])openW[i]=1;land[i]=openW[i]?0:1}
  // ===== fertilita' a campana sull'umidita' del suolo (TWI), lisciata a scala di campo
  const twi=new Float32Array(N);for(let i=0;i<N;i++)twi[i]=Math.log(acc[i]*cm/(Math.tan(slope[i]*Math.PI/180)+0.001));
  const ts=[];for(let i=0;i<N;i+=5)ts.push(twi[i]);ts.sort((a,b)=>a-b);
  const pct=v=>{let lo=0,hi=ts.length;while(lo<hi){const m=(lo+hi)>>1;if(ts[m]<v)lo=m+1;else hi=m}return lo/ts.length};
  let moist=new Float32Array(N);for(let i=0;i<N;i++)moist[i]=wet[i]?0.5:0.7+0.3*Math.exp(-(((pct(twi[i])-0.7)/0.25)**2));
  moist=gauss(moist,W,H,Math.max(1,400/cm));
  const suit=new Float32Array(N);for(let i=0;i<N;i++)suit[i]=Math.exp(-((slope[i]/8)**2))*moist[i]*land[i];
  // ===== 2. INSEDIAMENTI: punteggio di sito + genius loci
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
  const km2=N*ckm,P=T.d*km2,Pu=P*T.u/100,Pr=P-Pu;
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
  if(!towns.length)Object.assign(S,{noTowns:true});
  let nodes=cand.map(c=>({x:c.c,y:c.r,r:c.r,c:c.c,cls:c.town?"town":(c.loci=="hamlet"?"hamlet":"village"),pop:c.pop,sc:c.sc,name:c.name,cs:farm[c.i]}));
  let deserted=[];
  if(T.f=="crisi"){const ham=nodes.filter(n=>n.cls!="town").sort((a,b)=>a.sc-b.sc);const dead=new Set(ham.slice(0,Math.floor(0.15*ham.length)));deserted=[...dead];nodes=nodes.filter(n=>!dead.has(n))}
  // ===== 3-4. APERTURA (a fatica) e STRADE, in ciclo: apri, traccia le strade, riapri con le strade
  const baseCost=new Float32Array(N);for(let i=0;i<N;i++)baseCost[i]=1+((Math.tan(slope[i]*Math.PI/180)*100/8)**2)*0.5+(wet[i]?2:0)+(acc[i]*ckm>=130?6:0)+(land[i]?0:80);
  const popr=new Float32Array(N);for(const n of nodes)popr[n.r*W+n.c]+=n.pop;
  const g1=gauss(popr,W,H,1500/cm),g2=gauss(popr,W,H,6000/cm);
  const dij=(cf)=>{const d=new Float64Array(N).fill(Infinity),hq=new Heap();for(const n of nodes){const i=n.r*W+n.c;d[i]=0;hq.push(0,i)}
    while(hq.size){const i=hq.pop(),dk=hq.lastKey;if(dk>d[i])continue;const r=(i/W)|0,c=i%W;for(let k=0;k<8;k++){const rr=r+DR[k],cc=c+DC[k];if(rr<0||cc<0||rr>=H||cc>=W)continue;const j=rr*W+cc,nd_=dk+DD[k]*cf(i,j);if(nd_<d[j]){d[j]=nd_;hq.push(nd_,j)}}}return d};
  const de=dij(()=>1);let nland=0;for(let i=0;i<N;i++)nland+=land[i];const qa=quota(T.d),nopen=Math.floor(qa*nland);
  const openPass=(cost)=>{const dc=dij((i,j)=>(cost[i]+cost[j])/2),pot=new Float32Array(N);
    for(let i=0;i<N;i++)pot[i]=(g1[i]+0.15*g2[i])*Math.exp(-Math.max(0,dc[i]-de[i])*cm/(K.fatica*1000));
    const lv=[];for(let i=0;i<N;i+=7)if(land[i])lv.push(pot[i]);lv.sort((a,b)=>a-b);const p99=lv[Math.floor(lv.length*0.99)]||1;
    const score=new Float32Array(N);for(let i=0;i<N;i++)score[i]=Math.exp(-((slope[i]/8)**2))*Math.sqrt(Math.max(0,pot[i]/p99))*land[i]*(core[i]?0:(wet[i]?0.9:moist[i]));
    const ord=new Uint32Array(N);for(let i=0;i<N;i++)ord[i]=i;ord.sort((a,b)=>score[b]-score[a]||a-b);const rank=new Uint32Array(N);for(let k=0;k<N;k++)rank[ord[k]]=k;
    const op=new Uint8Array(N);for(let i=0;i<N;i++)op[i]=(rank[i]<nopen&&land[i]&&!core[i])?1:0;return{op,rank,score}};
  log("Apertura 1");let O=openPass(baseCost);
  log("Strade");
  const RN=nodes.filter(n=>n.cls!="hamlet");
  const buildRoads=(O)=>{const road=new Uint8Array(N),bridge=new Uint8Array(N),roadStats={edges:0,roads:0};let paths=[];
  if(RN.length>2&&typeof d3!="undefined"){
    const cost2=new Float32Array(N);for(let i=0;i<N;i++)cost2[i]=baseCost[i]*(O.op[i]?0.7:1.3);   // si passa meglio nell'aperto
    const del=d3.Delaunay.from(RN,n=>n.x,n=>n.y),{triangles:t,halfedges:he}=del,edges=[];
    const inC=(a,b,p)=>{const mx=(a.x+b.x)/2,my=(a.y+b.y)/2,rr=((a.x-b.x)**2+(a.y-b.y)**2)/4;return (p.x-mx)**2+(p.y-my)**2<rr*0.998};
    for(let e=0;e<t.length;e++){if(he[e]>=0&&he[e]<e)continue;const a=t[e],b=t[e%3==2?e-2:e+1],o1=t[e%3==0?e+2:e-1];let ok=!inC(RN[a],RN[b],RN[o1]);
      if(ok&&he[e]>=0){const e2=he[e],o2=t[e2%3==0?e2+2:e2-1];ok=!inC(RN[a],RN[b],RN[o2])}if(ok)edges.push([a,b])}
    for(const[a,b]of edges){const A_=RN[a],B_=RN[b],m=15,r0=Math.max(0,Math.min(A_.r,B_.r)-m),r1=Math.min(H-1,Math.max(A_.r,B_.r)+m),c0=Math.max(0,Math.min(A_.c,B_.c)-m),c1=Math.min(W-1,Math.max(A_.c,B_.c)+m);
      const ww=c1-c0+1,hh=r1-r0+1,dist=new Float64Array(ww*hh).fill(Infinity),prev=new Int32Array(ww*hh).fill(-1),h2=new Heap();
      const s0=(A_.r-r0)*ww+(A_.c-c0),tg=(B_.r-r0)*ww+(B_.c-c0);dist[s0]=0;h2.push(0,s0);
      while(h2.size){const i=h2.pop(),dk=h2.lastKey;if(dk>dist[i])continue;if(i==tg)break;const r=(i/ww)|0,c=i%ww,ci=cost2[(r+r0)*W+c+c0];
        for(let k=0;k<8;k++){const rr=r+DR[k],cc=c+DC[k];if(rr<0||cc<0||rr>=hh||cc>=ww)continue;const j=rr*ww+cc,nd_=dk+DD[k]*(ci+cost2[(rr+r0)*W+cc+c0])/2;if(nd_<dist[j]){dist[j]=nd_;prev[j]=i;h2.push(nd_,j)}}}
      const p=[];let i=tg;while(i>=0){p.push(((i/ww)|0)+r0,(i%ww)+c0);if(i==s0)break;i=prev[i]}
      const L=Math.hypot(A_.x-B_.x,A_.y-B_.y)*cm/1000;paths.push({w:A_.pop*B_.pop/(1+L)**2,p,L,c:dist[tg],a,b})}
    // investimento: si costruisce una strada solo dove il traffico la ripaga. Quota di collegamenti che diventano strade
    // cresce con densita' e citta' (ipotesi); il resto sono sentieri
    const share=Math.min(0.9,Math.max(0.05,K.roads*Math.min(0.6,Math.max(0.12,0.08+T.d/150+T.u/80))));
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
  log("Copertura");
  const{op,rank,score}=O;let nop=0;for(let i=0;i<N;i++)nop+=op[i];
  const[sem,per,pra,lan]=REGIME[T.r];const cls=new Uint8Array(N).fill(5);
  for(let i=0;i<N;i++)if(op[i])cls[i]=3;
  const pm=new Uint8Array(N);for(let i=0;i<N;i++)pm[i]=op[i]&&slope[i]>2&&slope[i]<15&&Math.abs(asp[i]-180)<70&&!wet[i]?1:0;
  for(const i of topK(score,pm,Math.floor(per*nop)))cls[i]=2;
  const am=new Uint8Array(N);for(let i=0;i<N;i++)am[i]=op[i]&&!wet[i]&&cls[i]!=2?1:0;for(const i of topK(score,am,Math.floor(sem*nop)))cls[i]=1;
  if(lan>0){const lm=new Uint8Array(N);for(let i=0;i<N;i++)lm[i]=op[i]&&cls[i]==3&&!wet[i]?1:0;for(const i of topK(score,lm,Math.floor(lan*nop),true))cls[i]=4}
  // C5 rivista: nel regime atlantico il resto povero e asciutto e' landa (pascolata, bruciata), non bosco (ipotesi: meta' piu' povera)
  if(T.r=="atlantico"){const rest=[];for(let i=0;i<N;i++)if(land[i]&&!op[i]&&!wet[i])rest.push(moist[i]);rest.sort((a,b)=>a-b);const med=rest[Math.floor(rest.length*0.5)]||0;
    // il bosco resta dove il suolo e' piu' fresco (fondovalle, versanti); la landa sulla meta' piu' asciutta e piana
    for(let i=0;i<N;i++)if(land[i]&&!op[i]&&!wet[i]&&moist[i]<med&&slope[i]<6)cls[i]=4}
  if(T.f=="crisi"&&T.p>T.d){const n0=Math.floor(quota(T.p)*nland);for(let i=0;i<N;i++)if(land[i]&&!op[i]&&rank[i]<n0&&!wet[i])cls[i]=4}
  for(let i=0;i<N;i++){if(wet[i]&&!op[i]&&land[i])cls[i]=6;if(slope[i]>35&&!op[i])cls[i]=8;if(!land[i])cls[i]=7}
  // GHIACCIO (ipotesi): sopra il limite delle nevi perenni, che scende con la latitudine (Alpi 46°N ~2.900 m oggi, Norvegia 61°N ~1.500 m:
  // circa -93 m per grado) e si abbassa di ~150 m nella piccola era glaciale (1300-1880). Le pareti oltre 45° restano roccia.
  // SABBIA (ipotesi, la meno affidabile): spiaggia = terra entro 150 m dal mare e sotto 6 m; duna = entro 400 m, sotto 12 m, non coltivata, non umida.
  // Le coste si sono mosse molto (dune mobili, delta che avanzano): da rivedere con carte storiche.
  {const lat=Math.abs(T.lat||46),yr=T.y||1300,snow=Math.max(200,2900-93*(lat-46)-(yr>=1300&&yr<=1880?150:0));
   for(let i=0;i<N;i++){if(!land[i])continue;if(dem[i]>snow&&slope[i]<=45){cls[i]=9;continue}
     const ds=dSea[i]*cm;if(ds<=150&&dem[i]<6&&slope[i]<10&&cls[i]!=0)cls[i]=10;else if(ds<=400&&dem[i]<12&&!op[i]&&!wet[i]&&slope[i]<15&&(cls[i]==4||cls[i]==5||cls[i]==3))cls[i]=10}
   S.snowline=snow}
  for(const n of nodes){const r=Math.round(Math.sqrt(n.pop/600)*104/cm);if(r==0&&cm>150&&n.cls=="hamlet")continue;
    for(let dy=-r;dy<=r;dy++)for(let dx=-r;dx<=r;dx++){if(dx*dx+dy*dy>r*r+0.5)continue;const y=n.r+dy,x=n.c+dx;if(y>=0&&x>=0&&y<H&&x<W)cls[y*W+x]=0}}
  Object.assign(S,{W,H,cm,ckm,slope,wet,core,rivers,openW,land,nav,acc,recv,stream,nodes,deserted,rank,nland,qa,cls,road,bridge,site,roadStats,paths,moist,sea});
  const[r0,r1,c0,c1]=A.crop,cnt=new Array(11).fill(0);let tot=0;
  for(let r=Math.max(0,r0);r<Math.min(H,r1);r++)for(let c=Math.max(0,c0);c<Math.min(W,c1);c++){cnt[cls[r*W+c]]++;tot++}
  S.frac=cnt.map(x=>x/tot*100);S.km2=tot*ckm;return S;
}
if(typeof module!="undefined")module.exports={generate,hydroCore,archRow,ARCH,Heap};
return {OPEN_CURVE,REGIME,PAL,NAMES,T5,PAL5,N5,ARCH,interp,archRow,quota,Heap,KNOBS,generate,hydroCore};
}
if(typeof window!=="undefined")Object.assign(window,HM_ENGINE());
