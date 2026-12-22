/* Motor líquido. Un fluido de verdad (Navier-Stokes en grilla chica) corre detrás; las gotas flotan en él,
   se unen con cuellos viscosos y se deforman con el cursor. Todo en canvas 2D: no le roba placa a Whisper. */
class Fluido{
  constructor(w=112,h=64){this.w=w;this.h=h;const n=w*h;for(const k of ['u','v','u0','v0','p','d','t','t0'])this[k]=new Float32Array(n);
    this.lienzo=document.createElement('canvas');this.lienzo.width=w;this.lienzo.height=h;this.cx=this.lienzo.getContext('2d');this.img=this.cx.createImageData(w,h);
    for(let i=0;i<n;i++){this.img.data[i*4]=255;this.img.data[i*4+1]=122;this.img.data[i*4+2]=40}}
  empuja(x,y,du,dv,tinta,radio=3){ // x,y de 0 a 1
    const cx=x*this.w,cy=y*this.h,R=Math.ceil(radio*2);
    for(let j=Math.max(1,cy-R|0);j<Math.min(this.h-1,cy+R);j++)for(let i=Math.max(1,cx-R|0);i<Math.min(this.w-1,cx+R);i++){
      const f=Math.exp(-((i-cx)**2+(j-cy)**2)/(radio*radio)),k=i+j*this.w;this.u[k]+=du*f;this.v[k]+=dv*f;this.t[k]=Math.min(1.4,this.t[k]+tinta*f)}}
  lleva(dst,src,u,v,dt,pierde){const w=this.w,h=this.h;
    for(let j=1;j<h-1;j++)for(let i=1;i<w-1;i++){const k=i+j*w;
      let x=i-u[k]*dt,y=j-v[k]*dt;x=x<.5?.5:x>w-1.5?w-1.5:x;y=y<.5?.5:y>h-1.5?h-1.5:y;
      const a=x|0,b=y|0,s=x-a,t=y-b,q=a+b*w;
      dst[k]=((1-s)*((1-t)*src[q]+t*src[q+w])+s*((1-t)*src[q+1]+t*src[q+w+1]))*pierde}}
  paso(dt){const {w,h,p,d}=this;
    this.u0.set(this.u);this.v0.set(this.v);
    this.lleva(this.u,this.u0,this.u0,this.v0,dt,Math.exp(-dt*.55));this.lleva(this.v,this.v0,this.u0,this.v0,dt,Math.exp(-dt*.55));
    const {u,v}=this;
    for(let j=1;j<h-1;j++)for(let i=1;i<w-1;i++){const k=i+j*w;d[k]=-.5*(u[k+1]-u[k-1]+v[k+w]-v[k-w]);p[k]*=.8}
    for(let n=0;n<12;n++)for(let j=1;j<h-1;j++)for(let k=1+j*w,f=k+w-2;k<f;k++)p[k]=(d[k]+p[k-1]+p[k+1]+p[k-w]+p[k+w])*.25;
    for(let j=1;j<h-1;j++)for(let i=1;i<w-1;i++){const k=i+j*w;u[k]-=.5*(p[k+1]-p[k-1]);v[k]-=.5*(p[k+w]-p[k-w])}
    this.t0.set(this.t);this.lleva(this.t,this.t0,u,v,dt,Math.exp(-dt*.42))}
  en(x,y){const i=Math.max(1,Math.min(this.w-2,x*this.w|0)),j=Math.max(1,Math.min(this.h-2,y*this.h|0)),k=i+j*this.w;return[this.u[k],this.v[k]]}
  pinta(ctx,W,H){const a=this.img.data,t=this.t;for(let i=0;i<t.length;i++)a[i*4+3]=Math.min(130,t[i]*80);
    this.cx.putImageData(this.img,0,0);ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';ctx.drawImage(this.lienzo,0,0,W,H)}
}
const mezcla=(a,b,k)=>[a[0]+(b[0]-a[0])*k,a[1]+(b[1]-a[1])*k,a[2]+(b[2]-a[2])*k];
const css=(c,a=1)=>`rgba(${c[0]|0},${c[1]|0},${c[2]|0},${a})`;
const TINTA=[22,21,19],CREMA=[244,238,227],NARANJA=[255,106,19],BLANCO=[255,255,255];

class Motor{
  constructor(canvas,cb){
    this.c=canvas;this.x=canvas.getContext('2d');this.cb=cb;this.g=new Map();this.unidas=[];this.pulsos=[];this.fl=new Fluido();
    this.cam={x:0,y:0,k:.8};this.libre=false;this.margen={i:30,d:30,a:80,b:80};this.t=0;this.voz=0;this.calma=false;this.escala=1;
    this.raton={x:-999,y:-999,cx:-999,cy:-999,vx:0,vy:0,dentro:false};this.sobre=null;this.gesto=null;this.lento=0;this.anchos=new Map();
    this.logo=new Image();this.logo.src='s/logo-centro.svg';
    this.eventos();this.medir();addEventListener('resize',()=>this.medir());document.fonts.load('700 20px A').then(()=>{this.anchos.clear();for(const g of this.g.values())g.lk=null;this.crecer();this.acomodar()});
    let antes=performance.now();const bucle=ms=>{requestAnimationFrame(bucle);const dt=(ms-antes)/1000;antes=ms;if(dt<=0)return;
      this.lento=this.lento*.97+dt*.03;if(this.lento>.03&&this.escala>1&&dt<.2){this.escala=1;this.medir()}
      this.mover(Math.min(dt,1/30));this.dibujar()};requestAnimationFrame(bucle)}
  medir(){this.escala=Math.min(this.escala===1&&this.W?1:2,devicePixelRatio||1);this.W=this.c.clientWidth;this.H=this.c.clientHeight;this.c.width=this.W*this.escala;this.c.height=this.H*this.escala;this.acomodar?.()}
  /* lista de gotas que tiene que haber: las nuevas brotan de su madre, las que sobran vuelven a ella */
  poner(lista,unidas,pos,saltar){
    const vivas=new Set();let nuevas=0;
    for(const n of lista){vivas.add(n.id);let g=this.g.get(n.id);
      if(!g){const m=this.g.get(n.padre),a=Math.random()*6.28;g={r:saltar?n.radio:.1,vr:0,x:(m?.x||0)+Math.cos(a)*(m?.r||10)*.6,y:(m?.y||0)+Math.sin(a)*(m?.r||10)*.6,vx:0,vy:0,f:Math.random()*99,op:1,nace:saltar?0:this.t+Math.min(.5,nuevas++*.045)};this.g.set(n.id,g)}
      Object.assign(g,{raiz:false,borde:null,fino:false,apagada:false,largo:0},n);g.muere=false;}
    for(const [id,g] of this.g)if(!vivas.has(id)){g.muere=true;g.radio=0}
    this.unidas=unidas;this.crecer();
    this.acomodar();
    if(saltar)for(const g of this.g.values())if(!g.muere){const p=g.fija;g.x=(g.tx||0)*(this.est||1);g.y=g.ty||0;g.r=g.radio}
  }
  pulso(a,b){if(this.pulsos.length<40)this.pulsos.push({a,b,t:0})}
  pantalla(g){return[(g.x-this.cam.x)*this.cam.k+this.cxn,(g.y-this.cam.y)*this.cam.k+this.cyn]}
  mundo(x,y){return[(x-this.cxn)/this.cam.k+this.cam.x,(y-this.cyn)/this.cam.k+this.cam.y]}
  /* Nada encima de nada: ni bola con bola, ni unión con bola, ni unión con unión.
     Se arranca de un reparto que ya cumple y se va juntando; un movimiento solo vale si sigue cumpliendo.
     Lo que ya estaba se queda en su lugar: una rama nueva busca un hueco. */
  crecer(){for(const g of this.g.values())if(!g.muere&&g.k!=='centro')for(let i=0;i<20&&!this.letra(g).cabe;i++)g.radio+=2.5} // el texto entra siempre adentro
  acomodar(){
    const vivos=[...this.g.values()].filter(g=>!g.muere),raiz=vivos.find(g=>g.k==='centro')||vivos.find(g=>g.raiz);if(!raiz)return;
    for(const g of vivos)g.hj=[];for(const g of vivos)if(g!==raiz){const m=this.g.get(g.padre);g.m=m&&!m.muere?m:raiz;g.m.hj.push(g)}
    const l=[];const baja=g=>{l.push(g);g.hj.forEach(baja)};raiz.m=null;baja(raiz);for(const g of l){g.sub=new Set();const j=x=>{g.sub.add(x);x.hj.forEach(j)};j(g)}
    this.orden_=l;this.memo??={};let mem=this.memo[raiz.id];const primera=!mem||l.filter(g=>mem.has(g.id)).length<l.length*.7;
    raiz.tx=raiz.ty=0;
    const entero=()=>{const semillas=[],n=l.length>90?2:5;for(let i=0;i<n;i++){this.repartir(l,raiz,-1.5708+i*1.508);this.juntar(l,26,.5);semillas.push([this.energia(l),l.map(g=>[g.tx,g.ty])])}
      semillas.sort((p,q)=>p[0]-q[0]);l.forEach((g,i)=>[g.tx,g.ty]=semillas[0][1][i]);this.juntar(l,150,.35)};
    if(primera)entero();
    else{
      const ya=l.filter(g=>mem.has(g.id)),limite=performance.now()+120;for(const g of ya)[g.tx,g.ty]=mem.get(g.id);raiz.tx=raiz.ty=0;
      const agranda=v=>{for(const g of ya){g.tx*=v;g.ty*=v}},entra=()=>{
        for(let i=0;!this.todoLibre(ya);i++){if(i>25)return false;agranda(1.05)}
        for(const g of l)if(!mem.has(g.id)){for(let i=0;!this.hueco(g,ya);i++){if(i>8||performance.now()>limite)return false;agranda(1.08)}ya.push(g)}
        return true};
      if(!entra())entero();
    }
    this.falta=Math.min(6000,700+l.length*20); // sigue juntando de a poquito, cuadro a cuadro
    this.guardar(l,raiz);this.estirar(l);this.anchar(l);
  }
  estirar(l){let x0=0,x1=0,y0=0,y1=0;for(const g of l){x0=Math.min(x0,g.tx-g.radio);x1=Math.max(x1,g.tx+g.radio);y0=Math.min(y0,g.ty-g.radio);y1=Math.max(y1,g.ty+g.radio)}
    const W=this.W-this.margen.i-this.margen.d,H=this.H-this.margen.a-this.margen.b;this.est=Math.min(1.45,Math.max(1,W/H/((x1-x0)/(y1-y0||1))||1))}
  guardar(l,raiz){this.memo[raiz.id]=new Map(l.map(g=>[g.id,[g.tx,g.ty]]));this.raiz_=raiz}
  repartir(l,raiz,giro){
    const hojas=g=>g.hojas=g.hj.length?g.hj.reduce((t,h)=>t+hojas(h),0)+.4:1;hojas(raiz);
    const niv=[];const nv=(g,n)=>{g.n=n;niv[n]=Math.max(niv[n]||0,g.radio);g.hj.forEach(h=>nv(h,n+1))};nv(raiz,0);
    const R=[0];for(let n=1;n<niv.length;n++)R[n]=R[n-1]+niv[n-1]+niv[n]+34;
    for(let e=1,i=0;i<90;i++,e*=1.08){
      const pon=(g,desde,parte)=>{const m=desde+parte/2;g.tx=g.n?Math.cos(m)*R[g.n]*e:0;g.ty=g.n?Math.sin(m)*R[g.n]*e:0;let f=desde;const T=g.hj.reduce((t,h)=>t+h.hojas,0);for(const h of g.hj){const p=parte*h.hojas/T;pon(h,f,p);f+=p}};
      pon(raiz,giro,6.2832);if(this.todoLibre(l))return}
  }
  hueco(g,ya){
    const m=g.m,fuera=m.m?Math.atan2(m.ty-m.m.ty,m.tx-m.m.tx):-1.57,solo=new Set([g]),con=[...ya,g];let mejor=null;
    for(let d=m.radio+g.radio+28;d<m.radio+g.radio+260&&!mejor;d+=26)for(let i=0;i<40;i++){
      const an=fuera+(i%2?1:-1)*Math.ceil(i/2)*.157;g.tx=m.tx+Math.cos(an)*d;g.ty=m.ty+Math.sin(an)*d;
      if(this.libre_(con,solo,g)){const c=this.angulo(g,m);if(!mejor||c<mejor[0]-.02)mejor=[c,g.tx,g.ty]}}
    if(!mejor)return false;[,g.tx,g.ty]=mejor;return true;
  }
  angulo(g,m){let min=3.1416;const a=Math.atan2(g.ty-m.ty,g.tx-m.tx);for(const h of m.m?[m.m,...m.hj]:m.hj)if(h!==g&&h.tx!==undefined){const d=Math.abs(((Math.atan2(h.ty-m.ty,h.tx-m.tx)-a+9.4248)%6.2832)-3.1416);if(d<min)min=d}return Math.pow(Math.max(0,.75-min),2)*3}
  energia(l){let e=0,x0=0,x1=0,y0=0,y1=0;
    for(const g of l){x0=Math.min(x0,g.tx-g.radio);x1=Math.max(x1,g.tx+g.radio);y0=Math.min(y0,g.ty-g.radio);y1=Math.max(y1,g.ty+g.radio);
      if(g.m){const d=Math.hypot(g.tx-g.m.tx,g.ty-g.m.ty)-g.radio-g.m.radio;e+=Math.abs(d-(g.m.m?30:44))/90+this.angulo(g,g.m)}}
    const W=this.W-this.margen.i-this.margen.d,H=this.H-this.margen.a-this.margen.b;return e+Math.max((x1-x0)/W,(y1-y0)/H)*l.length*.55+((x1-x0)/W+(y1-y0)/H)*l.length*.12}
  azar(){let t=this.sem=(this.sem??7)+0x6D2B79F5|0;t=Math.imul(t^t>>>15,t|1);t^=t+Math.imul(t^t>>>7,t|61);return((t^t>>>14)>>>0)/4294967296}
  /* prueba movimientos (acercar, girar, abrir el abanico) durante unos milisegundos */
  juntar(l,ms,temp){
    const fin=performance.now()+ms,ini=performance.now();let e=this.energia(l),movio=false;if(l.length<2)return false;
    const mejor=temp?{e,p:l.map(g=>[g.tx,g.ty])}:null;
    for(let v=0;;v++){if(v%8===0&&performance.now()>fin)break;
      const fr=(performance.now()-ini)/ms,g=l[1+Math.floor(this.azar()*(l.length-1))],m=g.m,caso=this.azar(),paso=temp?1-.75*fr:.4,mv=caso<.28&&g.hj.length?new Set([...g.sub].filter(x=>x!==g)):g.sub,ant=[];
      for(const q of mv)ant.push(q,q.tx,q.ty);
      if(mv!==g.sub){const t=(this.azar()-.5)*1.3*paso;this.girar(mv,g,t)}
      else if(caso<.62){const dx=m.tx-g.tx,dy=m.ty-g.ty,d=Math.hypot(dx,dy)||1,z=(this.azar()-.25)*90*paso/d;for(const q of mv){q.tx+=dx*z;q.ty+=dy*z}}
      else this.girar(mv,m,(this.azar()-.5)*1.1*paso);
      let ok=this.libre_(l,mv,mv===g.sub?g:null);
      if(ok){const n=this.energia(l);if(n<e-(temp?0:.004)||temp&&this.azar()<Math.exp((e-n)/(temp*(1-fr)+.004))){e=n;movio=true;if(mejor&&e<mejor.e){mejor.e=e;mejor.p=l.map(g=>[g.tx,g.ty])}}else ok=false}
      if(!ok)for(let i=0;i<ant.length;i+=3){ant[i].tx=ant[i+1];ant[i].ty=ant[i+2]}}
    if(mejor)l.forEach((g,i)=>[g.tx,g.ty]=mejor.p[i]);return movio;
  }
  girar(mv,c,t){const s=Math.sin(t),k=Math.cos(t);for(const q of mv){const x=q.tx-c.tx,y=q.ty-c.ty;q.tx=c.tx+x*k-y*s;q.ty=c.ty+x*s+y*k}}
  todoLibre(l){return this.libre_(l,new Set(l),null,true)}
  /* mv se movió en bloque; g es la que cambió su unión con la madre */
  libre_(l,mv,g,todo){
    const n=l.length;
    for(const a of mv)for(let i=0;i<n;i++){const b=l[i];if(a===b||!todo&&mv.has(b)&&a!==g&&b.m!==undefined&&!(a.m&&!mv.has(a.m)))continue;
      const ab=todo||!mv.has(b);
      if(ab){const dx=a.tx-b.tx,dy=a.ty-b.ty,r=a.radio+b.radio+14;if(dx*dx+dy*dy<r*r)return false}
      if(a.m&&b!==a.m&&this.cerca(b.tx,b.ty,a,b.radio+15))return false;
      if(ab&&b.m&&a!==b.m&&this.cerca(a.tx,a.ty,b,a.radio+15))return false;
      if(a.m&&b.m&&a.m!==b.m&&a!==b.m&&b!==a.m&&(this.cruza(a,b)||this.cerca(a.tx,a.ty,b,18)||this.cerca(b.tx,b.ty,a,18)||this.cerca(a.m.tx,a.m.ty,b,18)||this.cerca(b.m.tx,b.m.ty,a,18)))return false}
    return true;
  }
  dist2(px,py,u){const ax=u.m.tx,ay=u.m.ty,dx=u.tx-ax,dy=u.ty-ay;let t=((px-ax)*dx+(py-ay)*dy)/(dx*dx+dy*dy||1);t=t<0?0:t>1?1:t;const x=px-ax-dx*t,y=py-ay-dy*t;return x*x+y*y}
  cerca(px,py,u,d){return this.dist2(px,py,u)<d*d}
  cruza(a,b){const L=(p,q,x,y)=>(q.tx-p.tx)*(y-p.ty)-(q.ty-p.ty)*(x-p.tx);return L(a.m,a,b.m.tx,b.m.ty)*L(a.m,a,b.tx,b.ty)<0&&L(b.m,b,a.m.tx,a.m.ty)*L(b.m,b,a.tx,a.ty)<0}
  /* cada unión engorda hasta donde la dejan las vecinas */
  anchar(l){
    const e=this.est||1;for(const g of l)g.tx*=e; // se mide sobre la forma ya estirada
    for(const g of l){if(!g.m)continue;const m=g.m,a=Math.atan2(g.ty-m.ty,g.tx-m.tx);let ab=3.1416;
      for(const h of m.m?[m.m,...m.hj]:m.hj)if(h!==g)ab=Math.min(ab,Math.abs(((Math.atan2(h.ty-m.ty,h.tx-m.tx)-a+9.4248)%6.2832)-3.1416));
      let t=m.radio*.8*Math.sin(Math.min(1.5708,ab/2))*.86;
      for(const b of l){if(b!==g&&b!==m)t=Math.min(t,Math.sqrt(this.dist2(b.tx,b.ty,g))-b.radio-5);
        if(b.m&&b!==g&&b.m!==m&&b!==m&&b.m!==g)t=Math.min(t,Math.sqrt(Math.min(this.dist2(b.tx,b.ty,g),this.dist2(b.m.tx,b.m.ty,g),this.dist2(g.tx,g.ty,b),this.dist2(m.tx,m.ty,b)))/2-3)}
      const v=Math.atan2(m.ty-g.ty,m.tx-g.tx);let ac=3.1416;for(const h of g.hj)ac=Math.min(ac,Math.abs(((Math.atan2(h.ty-g.ty,h.tx-g.tx)-v+9.4248)%6.2832)-3.1416));
      t=Math.min(t,g.radio*.8*Math.sin(Math.min(1.5708,ac/2))*.78); // también en la otra punta
      g.tope=Math.max(2,t)}
    for(const g of l)g.tx/=e;
  }
  /* choque en vivo: tampoco se atraviesan mientras se mueven o cuando se arrastra una */
  chocar(){
    const l=[...this.g.values()].filter(g=>{if(g.muere)return false;const lejos=Math.hypot(g.x-g.tx*(this.est||1),g.y-g.ty)>24;g.traba=lejos?g.traba||this.t:0;return this.t>(g.nace||0)+.7&&(!lejos||this.t-g.traba<1.2)}),mano=this.gesto?.movio?this.gesto.g:null;
    for(let i=0;i<l.length;i++)for(let j=i+1;j<l.length;j++){const a=l[i],b=l[j];
      let dx=b.x-a.x,dy=b.y-a.y,d=Math.hypot(dx,dy);const min=a.r+b.r+6;if(d>=min)continue;
      const qa=a===mano||a.k==='centro',qb=b===mano||b.k==='centro';if(qa&&qb)continue;
      if(!d){dx=1;d=1}
      const e=(min-d)/d*.6,pa=qa?0:qb?1:b.r/(a.r+b.r||1);
      a.x-=dx*e*pa;a.y-=dy*e*pa;b.x+=dx*e*(1-pa);b.y+=dy*e*(1-pa)}
  }
  fisica(dt){
    const s=1-Math.exp(-dt*4.5);
    for(const g of this.g.values()){
      if(g.muere){const m=this.g.get(g.padre);if(m){g.x+=(m.x-g.x)*s;g.y+=(m.y-g.y)*s}}
      else if(g!==this.gesto?.g||!this.gesto.movio){
        const respira=this.calma||g.k==='centro'?0:1.6,tx=(g.tx||0)*(this.est||1)+Math.sin(this.t*.35+g.f)*respira,ty=(g.ty||0)+Math.cos(this.t*.3+g.f*1.7)*respira;
        if(this.calma){g.x+=(tx-g.x)*s;g.y+=(ty-g.y)*s}
        else if(this.t>=(g.nace||0)){g.vx=(g.vx+(tx-g.x)*26*dt)*Math.exp(-dt*7.2);g.vy=(g.vy+(ty-g.y)*26*dt)*Math.exp(-dt*7.2);g.x+=g.vx*dt;g.y+=g.vy*dt}
        else{const m=this.g.get(g.padre);if(m){g.x=m.x;g.y=m.y}}}
      if(this.t>=(g.nace||0)||g.muere){g.vr=(g.vr+(g.radio*(g===this.sobre?1.06:1)-g.r)*(g.muere?90:60)*dt)*Math.exp(-dt*(g.muere?16:10));g.r=Math.max(0,g.r+g.vr*dt)}
    }
    if(this.falta>0&&this.raiz_&&!this.gesto){const l=this.orden_;this.falta-=4;this.juntar(l,4,0);this.guardar(l,this.raiz_);this.estirar(l);this.anchar(l)}
    const enfoque=this.rama();for(const g of this.g.values())g.luz=(g.luz??1)+((!enfoque||enfoque.has(g)?1:.32)-(g.luz??1))*(1-Math.exp(-dt*9));
    this.chocar();
    for(const [id,g] of this.g)if(g.muere&&g.r<1.5)this.g.delete(id);
  }
  mover(dt){
    this.t+=dt;const R=this.raton;
    this.cxn=(this.W+this.margen.i-this.margen.d)/2;this.cyn=(this.H+this.margen.a-this.margen.b)/2;
    this.fisica(dt);
    if(!this.calma){
      for(const g of this.g.values())if(g.calor>.15&&Math.random()<.5){const [x,y]=this.pantalla(g);this.fl.empuja(x/this.W,y/this.H,(Math.random()-.5)*3,(Math.random()-.5)*3,.05*g.calor,2.2+g.r*this.cam.k/40)}
      if(this.voz>.05){const c=this.g.get('centro')||[...this.g.values()].find(g=>g.raiz);if(c){const [x,y]=this.pantalla(c),an=Math.random()*6.28;this.fl.empuja(x/this.W+Math.cos(an)*.03,y/this.H+Math.sin(an)*.05,Math.cos(an)*9*this.voz,Math.sin(an)*9*this.voz,.07*this.voz,2.4)}}
      this.fl.paso(Math.min(dt*1.6,.05));
    }
    R.vx*=.8;R.vy*=.8;if(Math.abs(R.vx)+Math.abs(R.vy)<1)R.vx=R.vy=0;
    if(R.dentro&&!this.gesto)this.sobre=this.busca(R.x,R.y);
    const s=1-Math.exp(-dt*11);R.cx+=(R.x-R.cx)*s;R.cy+=(R.y-R.cy)*s;
    for(const p of this.pulsos)p.t+=dt*.8;this.pulsos=this.pulsos.filter(p=>p.t<1);
    if(!this.libre){let x0=1e9,x1=-1e9,y0=1e9,y1=-1e9;for(const g of this.g.values()){if(g.muere)continue;const q=g.r+(g.debajo?22:8);x0=Math.min(x0,g.x-q);x1=Math.max(x1,g.x+q);y0=Math.min(y0,g.y-q);y1=Math.max(y1,g.y+q)}
      if(x1>x0){const k=Math.min(1.45,(this.W-this.margen.i-this.margen.d)/(x1-x0),(this.H-this.margen.a-this.margen.b)/(y1-y0)),f=1-Math.exp(-dt*2.4);
        this.cam.k+=(k-this.cam.k)*f;this.cam.x+=((x0+x1)/2-this.cam.x)*f;this.cam.y+=((y0+y1)/2-this.cam.y)*f}}
    const v=this.sobre;for(const g of this.g.values()){const cerca=!v||g===v||g.padre===v.id||v.padre===g.id||this.unidas.some(e=>(e.a===g.id&&e.b===v.id)||(e.b===g.id&&e.a===v.id));g.op+=((cerca?1:.82)-g.op)*Math.min(1,dt*7)}
  }
  contorno(g,cx,cy,r){
    const x=this.x,n=r<16?12:26,am=this.calma?0:.008+(g.k==='centro'||g.raiz?this.voz*.05:0),sp=0,an=0,R=this.raton;
    const dx=R.cx-cx,dy=R.cy-cy,dm=Math.hypot(dx,dy),tira=0,am2=Math.atan2(dy,dx),P=[];
    for(let i=0;i<n;i++){const a=i/n*6.2832;let q=1+am*Math.sin(3*a+this.t*.5+g.f)+am*.7*Math.sin(5*a-this.t*.6+g.f*2)+sp*Math.cos(2*(a-an));
      if(tira>0){let w=a-am2;w=Math.atan2(Math.sin(w),Math.cos(w));q+=Math.min(tira,.2)*Math.exp(-w*w/.22)}
      P.push(cx+Math.cos(a)*r*q,cy+Math.sin(a)*r*q)}
    x.beginPath();x.moveTo((P[2*n-2]+P[0])/2,(P[2*n-1]+P[1])/2);
    for(let i=0;i<n;i++){const j=(i+1)%n;x.quadraticCurveTo(P[2*i],P[2*i+1],(P[2*i]+P[2*j])/2,(P[2*i+1]+P[2*j+1])/2)}x.closePath()}
  cuello(ax,ay,ar,ac,bx,by,br,bc,min,op,f=0,fino=0,tope=1e9){
    const x=this.x,dx=bx-ax,dy=by-ay,d=Math.hypot(dx,dy);if(d<1||ar<.5||br<.5)return;const ux=dx/d,uy=dy/d,nx=-uy,ny=ux,hueco=Math.max(0,d-ar-br);
    const wa=fino||Math.min(ar*.55,34*this.cam.k+6,tope),wb=fino||Math.min(br*.6,wa*1.1),m=fino?min:Math.max(min,Math.min(wa,wb)*Math.max(0,.95-hueco/(110*this.cam.k+30))),on=this.calma?0:Math.sin(this.t*.6+f)*Math.min(4,hueco*.03);
    const X1=ax+ux*ar*.8,Y1=ay+uy*ar*.8,X2=bx-ux*br*.8,Y2=by-uy*br*.8,L=Math.hypot(X2-X1,Y2-Y1)*.34,A=X1+ux*L+nx*on,B=Y1+uy*L+ny*on,C=X2-ux*L+nx*on,D=Y2-uy*L+ny*on;
    const gr=x.createLinearGradient(X1,Y1,X2,Y2);gr.addColorStop(0,css(ac,op));gr.addColorStop(1,css(bc,op));x.fillStyle=gr;
    x.beginPath();x.moveTo(X1+nx*wa,Y1+ny*wa);x.bezierCurveTo(A+nx*m,B+ny*m,C+nx*m,D+ny*m,X2+nx*wb,Y2+ny*wb);x.lineTo(X2-nx*wb,Y2-ny*wb);x.bezierCurveTo(C-nx*m,D-ny*m,A-nx*m,B-ny*m,X1-nx*wa,Y1-ny*wa);x.closePath();x.fill()}
  tono(g){let c=g.color;if(g.calor>.02)c=mezcla(c,NARANJA,Math.min(1,g.calor));const o=g.op*(g.luz??1);return o<.99?mezcla(CREMA,c,o):c}
  rama(){ // la que está bajo el mouse, con su camino hasta el centro y todo lo que cuelga
    const f=this.sobre;if(!f||f.k==='centro'||this.gesto?.movio)return null;const set=new Set();
    for(let g=f;g&&!set.has(g);g=this.g.get(g.padre))set.add(g);const mias=new Set([f.id]);
    for(let n=0;n!==mias.size;){n=mias.size;for(const g of this.g.values())if(mias.has(g.padre))mias.add(g.id)}
    for(const id of mias){const g=this.g.get(id);if(g)set.add(g)}return set}
  ancho(t,px){const k=px+'|'+t;let w=this.anchos.get(k);if(w===undefined){this.x.font=`700 ${px}px A`;w=this.x.measureText(t).width;if(this.anchos.size>6000)this.anchos.clear();this.anchos.set(k,w)}return w}
  partir(t,px,max){const o=[];let l='';const pal=[];for(const p of t.split(' ')){const u=pal[pal.length-1];if(u&&(u.length<=2||p.length<2))pal[pal.length-1]=u+' '+p;else pal.push(p)}
    for(const p of pal){const q=l?l+' '+p:p;if(this.ancho(q,px)<=max||!l)l=q;else{o.push(l);l=p}}o.push(l);return o}
  letra(g){ // se calcula en tamaño de mundo, una vez por radio
    const r=Math.round(g.radio),k=r+'|'+g.texto;if(g.lk===k)return g.lt;
    let px=Math.min(g.k==='nodo'?17:30,Math.max(13,r*.42)),ls;
    for(;px>=12;px-=.5){ls=this.partir(g.texto,px,r*1.62);const alto=ls.length*px*1.13;if(alto<r*1.62&&ls.every((l,i)=>{const y=Math.abs((i+.5)*px*1.13-alto/2)+px*.45;return y<r&&this.ancho(l,px)/2<Math.sqrt(r*r-y*y)-3}))break}
    const cabe=px>=12;g.debajo=!cabe;if(!cabe){px=g.k==='clave'?13:12.5;ls=this.partir(g.texto,px,130)}
    g.lk=k;return g.lt={px,ls,cabe}}
  dibujar(){
    const x=this.x,W=this.W,H=this.H,k=this.cam.k;x.setTransform(this.escala,0,0,this.escala,0,0);x.fillStyle=css(CREMA);x.fillRect(0,0,W,H);
    if(!this.calma)this.fl.pinta(x,W,H);
    const orden={clave:0,nodo:1,vecino:1,rama:2,tema:3,area:3.5,centro:4},l=[...this.g.values()].sort((a,b)=>orden[a.k]-orden[b.k]);
    for(const g of l){[g.px,g.py]=this.pantalla(g);g.pr=g.r*k}
    const foco=this.sobre?.id||this.elegida,juntas=new Set();if(foco)for(const e of this.unidas){if(e.a===foco)juntas.add(e.b);if(e.b===foco)juntas.add(e.a)}
    for(const g of l){const m=this.g.get(g.padre);if(!m)continue;
      const cm=this.tono(m),cg=this.tono(g),tope=(g.tope??1e9)*k;
      this.cuello(m.px,m.py,m.pr,cm,g.px,g.py,g.pr,cg,Math.min(tope,5*k),1,g.f,0,tope);
      if(!this.calma&&!g.muere&&g.pr>8){ // una gota que baja cada tanto por la unión
        const q=(this.t*.17+g.f*.137)%1;if(q<.4){const u=q/.4,v=u*u*(3-2*u),dx=g.px-m.px,dy=g.py-m.py,d=Math.hypot(dx,dy)||1,ini=m.pr*.85,fin=d-g.pr*.85;
          if(fin>ini){const t=ini+(fin-ini)*v,rr=Math.min(8*k+1,g.pr*.24,tope)*Math.sin(Math.PI*u);x.fillStyle=css(mezcla(cm,cg,v));x.beginPath();x.ellipse(m.px+dx/d*t,m.py+dy/d*t,rr*1.35,rr,Math.atan2(dy,dx),0,7);x.fill()}}}}
    for(const p of this.pulsos){const a=this.g.get(p.a),b=this.g.get(p.b);if(!a||!b)continue;const t=p.t*p.t*(3-2*p.t);x.fillStyle=css(NARANJA);x.beginPath();x.arc(a.px+(b.px-a.px)*t,a.py+(b.py-a.py)*t,Math.max(4,11*k*Math.sin(Math.PI*Math.min(1,p.t+.15))),0,7);x.fill()}
    const R=this.raton;
    if(R.dentro&&!this.gesto?.movio){ // el cursor es una gota: se pega a lo que toca
      const s=this.sobre;if(s&&!this.calma)this.cuello(s.px,s.py,s.pr,this.tono(s),R.x,R.y,6,NARANJA,2,1)}
    for(const g of l){if(g.pr<.6)continue;const c=this.tono(g);this.contorno(g,g.px,g.py,g.pr);x.fillStyle=css(c);x.fill();
      if(g.borde){x.lineWidth=Math.max(1.5,2.4*k);x.strokeStyle=css(mezcla(CREMA,g.borde,g.op));x.stroke()}
      if(juntas.has(g.id)){x.lineWidth=3;x.strokeStyle=css(NARANJA);this.contorno(g,g.px,g.py,g.pr+4);x.stroke()}
      if(g.id===this.elegida){x.lineWidth=3;x.strokeStyle=css(NARANJA);this.contorno(g,g.px,g.py,g.pr+6);x.stroke()}
      if(g.k==='centro'){if(this.logo.complete&&this.logo.naturalWidth){const w=g.pr*1.5,h=w*this.logo.naturalHeight/this.logo.naturalWidth;x.globalAlpha=g.op;x.drawImage(this.logo,g.px-w/2,g.py-h/2,w,h)}x.globalAlpha=1;continue}
      const T=this.letra(g),vis=Math.min(1,g.r/(g.radio||1));if(g.muere||vis<.55){x.globalAlpha=1;continue}
      x.globalAlpha=g.op*(g.luz??1)*Math.min(1,(vis-.55)*3);x.textAlign='center';x.textBaseline='middle';
      const px=T.cabe?T.px*k*Math.min(1,g.r/g.radio):Math.max(11,T.px*k);x.font=`700 ${px}px A`;
      const q=g.calor>.02?mezcla(g.color,NARANJA,Math.min(1,g.calor)):g.color,claro=q[0]*.3+q[1]*.59+q[2]*.11>118;x.fillStyle=T.cabe?css(g.apagada&&g.calor<.25?[88,82,74]:claro?TINTA:CREMA):css(TINTA);
      const y0=T.cabe?g.py-(T.ls.length-1)*px*.565:g.py+g.pr+px*.85;
      if(!T.cabe){x.lineWidth=4;x.lineJoin='round';x.strokeStyle=css(CREMA,.85);T.ls.forEach((s,i)=>x.strokeText(s,g.px,y0+i*px*1.13))}
      T.ls.forEach((s,i)=>x.fillText(s,g.px,y0+i*px*1.13));x.globalAlpha=1}
    if(R.dentro){x.fillStyle=css(NARANJA);x.beginPath();x.arc(R.x,R.y,this.gesto?7:5,0,7);x.fill();x.lineWidth=2;x.strokeStyle=css(CREMA);x.stroke()}
  }
  busca(x,y){let m=null;for(const g of this.g.values()){if(g.muere)continue;const [a,b]=this.pantalla(g),d=Math.hypot(a-x,b-y);if(d<Math.max(16,g.r*this.cam.k+3)&&(!m||g.r<m.r))m=g}return m}
  eventos(){
    const c=this.c,R=this.raton,p=e=>{const r=c.getBoundingClientRect();return[e.clientX-r.left,e.clientY-r.top]};
    c.addEventListener('pointerenter',e=>{[R.x,R.y]=p(e);R.cx=R.x;R.cy=R.y;R.dentro=true});
    c.addEventListener('pointerleave',()=>{R.dentro=false;if(!this.gesto)this.sobre=null});
    c.addEventListener('pointerdown',e=>{const [x,y]=p(e),g=this.busca(x,y);this.gesto={x,y,g,movio:false,x0:x,y0:y};c.setPointerCapture(e.pointerId);if(g&&!this.calma)g.r*=.94});
    c.addEventListener('pointermove',e=>{const [x,y]=p(e);R.vx+=(x-R.x)*14;R.vy+=(y-R.y)*14;const dx=x-R.x,dy=y-R.y;R.x=x;R.y=y;const q=this.gesto;
      if(!q)return;
      if(!q.movio&&Math.hypot(x-q.x0,y-q.y0)<6)return;q.movio=true;if(!q.g)this.libre=true;
      if(q.g){const [mx,my]=this.mundo(x,y),bx=(q.g.tx||0)*(this.est||1),ex=mx-bx,ey=my-(q.g.ty||0),d=Math.hypot(ex,ey)||1,z=40*(1-Math.exp(-d/90))/d;q.g.x=bx+ex*z;q.g.y=(q.g.ty||0)+ey*z}else{this.cam.x-=dx/this.cam.k;this.cam.y-=dy/this.cam.k}});
    const fin=()=>{const q=this.gesto;this.gesto=null;if(!q)return;if(!q.movio)this.cb.toco(q.g)};
    c.addEventListener('pointerup',fin);c.addEventListener('pointercancel',()=>this.gesto=null);
    c.addEventListener('dblclick',()=>{this.libre=false});
    c.addEventListener('wheel',e=>{e.preventDefault();this.libre=true;const [x,y]=p(e),[a,b]=this.mundo(x,y),k=Math.min(3.5,Math.max(.2,this.cam.k*Math.exp(-e.deltaY*.0013)));this.cam.k=k;this.cam.x=a-(x-this.cxn)/k;this.cam.y=b-(y-this.cyn)/k},{passive:false});
  }
}
