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
    this.eventos();this.medir();addEventListener('resize',()=>this.medir());document.fonts.load('700 20px A').then(()=>this.anchos.clear());
    let antes=performance.now();const bucle=ms=>{requestAnimationFrame(bucle);const dt=(ms-antes)/1000;antes=ms;if(dt<=0)return;
      this.lento=this.lento*.97+dt*.03;if(this.lento>.03&&this.escala>1&&dt<.2){this.escala=1;this.medir()}
      this.mover(Math.min(dt,1/30));this.dibujar()};requestAnimationFrame(bucle)}
  medir(){this.escala=Math.min(this.escala===1&&this.W?1:2,devicePixelRatio||1);this.W=this.c.clientWidth;this.H=this.c.clientHeight;this.c.width=this.W*this.escala;this.c.height=this.H*this.escala;this.acomodar?.()}
  /* lista de gotas que tiene que haber: las nuevas brotan de su madre, las que sobran vuelven a ella */
  poner(lista,unidas,pos,saltar){
    const vivas=new Set();let nuevas=0;
    for(const n of lista){vivas.add(n.id);let g=this.g.get(n.id);
      if(!g){const m=this.g.get(n.padre),a=Math.random()*6.28;g={r:saltar?n.radio:.1,vr:0,x:(m?.x||0)+Math.cos(a)*(m?.r||10)*.6,y:(m?.y||0)+Math.sin(a)*(m?.r||10)*.6,vx:0,vy:0,f:Math.random()*99,op:1,nace:saltar?0:this.t+Math.min(.5,nuevas++*.045)};this.g.set(n.id,g)}
      Object.assign(g,{raiz:false,borde:null,fino:false,apagada:false,largo:0},n);g.muere=false;const p=pos[(this.clavePos?.(n.id))??n.id];g.fija=p||null;if(p&&saltar){g.x=p[0];g.y=p[1]}}
    for(const [id,g] of this.g)if(!vivas.has(id)){g.muere=true;g.radio=0}
    this.unidas=unidas;
    this.acomodar();
    if(saltar)for(const g of this.g.values())if(!g.muere){const p=g.fija;g.x=g.tx||0;g.y=g.ty||0;g.r=g.radio}
  }
  pulso(a,b){if(this.pulsos.length<40)this.pulsos.push({a,b,t:0})}
  pantalla(g){return[(g.x-this.cam.x)*this.cam.k+this.cxn,(g.y-this.cam.y)*this.cam.k+this.cyn]}
  mundo(x,y){return[(x-this.cxn)/this.cam.k+this.cam.x,(y-this.cyn)/this.cam.k+this.cam.y]}
  /* Orden fijo: cada gota de primer nivel tiene su porción de la elipse y sus hijas se acomodan en filas hacia afuera. */
  acomodar(){
    const l=[...this.g.values()].filter(g=>!g.muere),raiz=l.find(g=>g.k==='centro')||l.find(g=>g.raiz);if(!raiz)return;
    const asp=Math.max(1,Math.min(2,(this.W-this.margen.i-this.margen.d)/(this.H-this.margen.a-this.margen.b)||1.5));
    const uno=l.filter(g=>g!==raiz&&g.k!=='vecino'&&g.padre===raiz.id),hijas=p=>l.filter(g=>g.padre===p.id&&g!==raiz&&g.k!=='vecino');
    const pie=g=>g.k==='clave'?18:6,ancho=g=>2*g.radio+pie(g);
    const medir=p=>{p.hj=hijas(p);p.hj.forEach(medir);
      if(p.hj.some(h=>h.hj.length)){p.pide=Math.max(ancho(p)+22,p.hj.reduce((t,h)=>t+h.pide,0));return}
      p.hj.sort((a,b)=>b.radio-a.radio);const suma=p.hj.reduce((t,h)=>t+ancho(h),0),filas=Math.max(1,Math.ceil(p.hj.length/3));
      p.pide=Math.max(ancho(p)+22,Math.min(suma/filas+20,330))};
    uno.forEach(medir);
    const total=uno.reduce((t,p)=>t+p.pide,0)||1,grande=Math.max(0,...uno.map(p=>p.radio));
    const q=Math.sqrt(asp),hondo=uno.some(p=>p.hj.some(h=>h.hj.length)),r=Math.max(total/6.2832*1.02-(hondo?150:0),uno.reduce((t,p)=>t+ancho(p)+30,0)/6.2832,(raiz.radio+grande+34)*q);
    const A=r*q,B=Math.max(r/q,raiz.radio+grande+34),N=720,largo=[0];
    for(let i=1;i<=N;i++){const t=(i-.5)/N*6.2832;largo[i]=largo[i-1]+Math.hypot(A*Math.sin(t),B*Math.cos(t))*6.2832/N}
    const P=largo[N],angulo=f=>{const s=(((f%1)+1)%1)*P;let i=1;while(i<N&&largo[i]<s)i++;return (i-1+(s-largo[i-1])/(largo[i]-largo[i-1]||1))/N*6.2832};
    const pon=(g,f,extra)=>{const t=angulo(f)-1.5708;g.tx=Math.cos(t+0)*(A+extra);g.ty=Math.sin(t)*(B+extra);g.ang=t};
    // el ángulo 0 de la tabla arranca arriba
    const L2=[0];for(let i=1;i<=N;i++){const t=(i-.5)/N*6.2832-1.5708;L2[i]=L2[i-1]+Math.hypot(A*Math.sin(t),B*Math.cos(t))*6.2832/N}
    for(let i=0;i<=N;i++)largo[i]=L2[i];
    raiz.tx=0;raiz.ty=0;raiz.fino=false;
    let acum=0,fondo=0;
    const colgar=(p,desde,tramo,base)=>{
      const medio=desde+tramo/2;pon(p,medio,base);p.fino=false;fondo=Math.max(fondo,base+p.radio);
      if(p.hj.some(h=>h.hj.length)){
        const d=base+p.radio+Math.max(...p.hj.map(h=>h.radio))+34,suma=p.hj.reduce((t,h)=>t+h.pide,0);let f=desde;
        for(const h of p.hj){const parte=tramo*h.pide/suma;colgar(h,f,parte,d);f+=parte}
        return}
      const arco=tramo*P;let i=0,d=base+p.radio,fila=0;
      while(i<p.hj.length){const h=p.hj[i],w=ancho(h),cabe=Math.max(1,Math.floor(arco*(1+d/r)/w)),n=Math.min(cabe,p.hj.length-i),r2=Math.max(...p.hj.slice(i,i+n).map(x=>x.radio));
        d+=r2+(fila?pie(h)+8:28);
        for(let j=0;j<n;j++){const g=p.hj[i+j];pon(g,medio+(j-(n-1)/2)*w/(P*(1+d/r)),d);g.fino=fila>0}
        d+=r2;i+=n;fila++}
      fondo=Math.max(fondo,d)};
    for(const p of uno){colgar(p,acum/total,p.pide/total,0);acum+=p.pide}
    for(const p of uno)if(p.fija){const dx=p.fija[0]-p.tx,dy=p.fija[1]-p.ty,mover=x=>x.hj?.forEach(h=>{h.tx+=dx;h.ty+=dy;mover(h)});mover(p)}   // si arrastrás un tema, sus ramas lo siguen
    const vec=l.filter(g=>g.k==='vecino');
    vec.forEach((g,i)=>{const m=this.g.get(g.padre),base=m&&m!==raiz&&m.tx!==undefined?Math.atan2(m.ty/B,m.tx/A):i/vec.length*6.2832;
      g.tx=Math.cos(base)*(A+fondo+g.radio+30);g.ty=Math.sin(base)*(B+fondo+g.radio+30);g.fino=true});
    this.separar(l,raiz);
  }
  /* cada gota ocupa su lugar: se corren entre sí hasta que ninguna pisa a otra */
  separar(l,raiz){
    for(const g of l)if(g.fija){g.tx=g.fija[0];g.ty=g.fija[1]}
    const quieta=g=>g===raiz||!!g.fija;
    for(let v=0;v<400;v++){let toco=false;
      for(let i=0;i<l.length;i++)for(let j=i+1;j<l.length;j++){const a=l[i],b=l[j];
        let dx=b.tx-a.tx,dy=b.ty-a.ty,d=Math.hypot(dx,dy);const min=a.radio+b.radio+16+(a.debajo?14:0)+(b.debajo?14:0);
        if(d>=min)continue;const qa=quieta(a),qb=quieta(b);if(qa&&qb)continue;toco=true;
        if(!d){dx=Math.cos(i+j);dy=Math.sin(i+j);d=1}
        const e=(min-d)/d*.55,pa=qa?0:qb?1:b.radio/(a.radio+b.radio);
        a.tx-=dx*e*pa;a.ty-=dy*e*pa;b.tx+=dx*e*(1-pa);b.ty+=dy*e*(1-pa)}
      if(!toco)break}
  }
  /* choque en vivo: tampoco se atraviesan mientras se mueven o cuando se arrastra una */
  chocar(){
    const l=[...this.g.values()].filter(g=>!g.muere&&this.t>(g.nace||0)+.7),mano=this.gesto?.movio?this.gesto.g:null;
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
        const respira=this.calma||g.k==='centro'?0:1.6,tx=(g.fija?g.fija[0]:g.tx||0)+Math.sin(this.t*.35+g.f)*respira,ty=(g.fija?g.fija[1]:g.ty||0)+Math.cos(this.t*.3+g.f*1.7)*respira;
        if(this.calma){g.x+=(tx-g.x)*s;g.y+=(ty-g.y)*s}
        else if(this.t>=(g.nace||0)){g.vx=(g.vx+(tx-g.x)*26*dt)*Math.exp(-dt*7.2);g.vy=(g.vy+(ty-g.y)*26*dt)*Math.exp(-dt*7.2);g.x+=g.vx*dt;g.y+=g.vy*dt}
        else{const m=this.g.get(g.padre);if(m){g.x=m.x;g.y=m.y}}}
      if(this.t>=(g.nace||0)||g.muere){g.vr=(g.vr+(g.radio*(g===this.sobre?1.06:1)-g.r)*(g.muere?90:60)*dt)*Math.exp(-dt*(g.muere?16:10));g.r=Math.max(0,g.r+g.vr*dt)}
    }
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
  cuello(ax,ay,ar,ac,bx,by,br,bc,min,op,f=0,fino=0){
    const x=this.x,dx=bx-ax,dy=by-ay,d=Math.hypot(dx,dy);if(d<1||ar<.5||br<.5)return;const ux=dx/d,uy=dy/d,nx=-uy,ny=ux,hueco=Math.max(0,d-ar-br);
    const wa=fino||Math.min(ar*.55,34*this.cam.k+6),wb=fino||Math.min(br*.6,wa*1.1),m=fino?min:Math.max(min,Math.min(wa,wb)*Math.max(0,.95-hueco/(110*this.cam.k+30))),on=this.calma?0:Math.sin(this.t*.6+f)*Math.min(4,hueco*.03);
    const X1=ax+ux*ar*.8,Y1=ay+uy*ar*.8,X2=bx-ux*br*.8,Y2=by-uy*br*.8,L=Math.hypot(X2-X1,Y2-Y1)*.34,A=X1+ux*L+nx*on,B=Y1+uy*L+ny*on,C=X2-ux*L+nx*on,D=Y2-uy*L+ny*on;
    const gr=x.createLinearGradient(X1,Y1,X2,Y2);gr.addColorStop(0,css(ac,op));gr.addColorStop(1,css(bc,op));x.fillStyle=gr;
    x.beginPath();x.moveTo(X1+nx*wa,Y1+ny*wa);x.bezierCurveTo(A+nx*m,B+ny*m,C+nx*m,D+ny*m,X2+nx*wb,Y2+ny*wb);x.lineTo(X2-nx*wb,Y2-ny*wb);x.bezierCurveTo(C-nx*m,D-ny*m,A-nx*m,B-ny*m,X1-nx*wa,Y1-ny*wa);x.closePath();x.fill()}
  tono(g){let c=g.color;if(g.calor>.02)c=mezcla(c,NARANJA,Math.min(1,g.calor));return g.op<.99?mezcla(CREMA,c,g.op):c}
  ancho(t,px){const k=px+'|'+t;let w=this.anchos.get(k);if(w===undefined){this.x.font=`700 ${px}px A`;w=this.x.measureText(t).width;if(this.anchos.size>6000)this.anchos.clear();this.anchos.set(k,w)}return w}
  partir(t,px,max){const o=[];let l='';for(const p of t.split(' ')){const q=l?l+' '+p:p;if(this.ancho(q,px)<=max||!l)l=q;else{o.push(l);l=p}}o.push(l);return o}
  letra(g){ // se calcula en tamaño de mundo, una vez por radio
    const r=Math.round(g.radio),k=r+'|'+g.texto;if(g.lk===k)return g.lt;
    let px=Math.min(g.k==='nodo'?17:30,Math.max(13,r*.42)),ls;
    for(;px>=10.5;px-=.5){ls=this.partir(g.texto,px,r*1.62);const alto=ls.length*px*1.13;if(alto<r*1.62&&ls.every((l,i)=>{const y=Math.abs((i+.5)*px*1.13-alto/2)+px*.45;return y<r&&this.ancho(l,px)/2<Math.sqrt(r*r-y*y)-3}))break}
    const cabe=px>=10.5;g.debajo=!cabe;if(!cabe){px=g.k==='clave'?13:12.5;ls=this.partir(g.texto,px,130)}
    g.lk=k;return g.lt={px,ls,cabe}}
  dibujar(){
    const x=this.x,W=this.W,H=this.H,k=this.cam.k;x.setTransform(this.escala,0,0,this.escala,0,0);x.fillStyle=css(CREMA);x.fillRect(0,0,W,H);
    if(!this.calma)this.fl.pinta(x,W,H);
    const orden={clave:0,nodo:1,vecino:1,rama:2,tema:3,area:3.5,centro:4},l=[...this.g.values()].sort((a,b)=>orden[a.k]-orden[b.k]);
    for(const g of l){[g.px,g.py]=this.pantalla(g);g.pr=g.r*k}
    for(const e of this.unidas){const a=this.g.get(e.a),b=this.g.get(e.b);const ver=v=>v&&(v===e.a||v===e.b);if(a&&b&&(ver(this.sobre?.id)||ver(this.elegida))){const o=mezcla(CREMA,NARANJA,Math.min(a.op,b.op));this.cuello(a.px,a.py,a.pr,o,b.px,b.py,b.pr,o,Math.max(1.3,(.7+Math.min(3,e.n||1)*.45)*k),1,a.f,Math.max(3,4.5*k))}}
    for(const g of l){const m=this.g.get(g.padre);if(!m)continue;
      const cm=this.tono(m),cg=this.tono(g),lejos=g.fino||g.k==='vecino';
      this.cuello(m.px,m.py,m.pr,lejos?mezcla(CREMA,cm,.35):cm,g.px,g.py,g.pr,lejos?mezcla(CREMA,cg,.6):cg,Math.max(lejos?1.4:2.6,(lejos?2:g.apagada?3.2:5)*k),1,g.f);
      if(!this.calma&&!lejos&&!g.muere&&g.pr>8){ // una gota que baja cada tanto por la unión
        const q=(this.t*.17+g.f*.137)%1;if(q<.4){const u=q/.4,v=u*u*(3-2*u),dx=g.px-m.px,dy=g.py-m.py,d=Math.hypot(dx,dy)||1,ini=m.pr*.85,fin=d-g.pr*.85;
          if(fin>ini){const t=ini+(fin-ini)*v,rr=Math.min(8*k+1,g.pr*.24)*Math.sin(Math.PI*u);x.fillStyle=css(mezcla(cm,cg,v));x.beginPath();x.ellipse(m.px+dx/d*t,m.py+dy/d*t,rr*1.35,rr,Math.atan2(dy,dx),0,7);x.fill()}}}}
    for(const p of this.pulsos){const a=this.g.get(p.a),b=this.g.get(p.b);if(!a||!b)continue;const t=p.t*p.t*(3-2*p.t);x.fillStyle=css(NARANJA);x.beginPath();x.arc(a.px+(b.px-a.px)*t,a.py+(b.py-a.py)*t,Math.max(4,11*k*Math.sin(Math.PI*Math.min(1,p.t+.15))),0,7);x.fill()}
    const R=this.raton;
    if(R.dentro&&!this.gesto?.movio){ // el cursor es una gota: se pega a lo que toca
      const s=this.sobre;if(s&&!this.calma)this.cuello(s.px,s.py,s.pr,this.tono(s),R.x,R.y,6,NARANJA,2,1)}
    for(const g of l){if(g.pr<.6)continue;const c=this.tono(g);this.contorno(g,g.px,g.py,g.pr);x.fillStyle=css(c);x.fill();
      if(g.borde){x.lineWidth=Math.max(1.5,2.4*k);x.strokeStyle=css(mezcla(CREMA,g.borde,g.op));x.stroke()}
      if(g.id===this.elegida){x.lineWidth=3;x.strokeStyle=css(NARANJA);this.contorno(g,g.px,g.py,g.pr+6);x.stroke()}
      if(g.k==='centro'){if(this.logo.complete&&this.logo.naturalWidth){const w=g.pr*1.5,h=w*this.logo.naturalHeight/this.logo.naturalWidth;x.globalAlpha=g.op;x.drawImage(this.logo,g.px-w/2,g.py-h/2,w,h)}x.globalAlpha=1;continue}
      const T=this.letra(g),vis=Math.min(1,g.r/(g.radio||1));if(g.muere||vis<.55){x.globalAlpha=1;continue}
      x.globalAlpha=g.op*Math.min(1,(vis-.55)*3);x.textAlign='center';x.textBaseline='middle';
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
      if(!q.movio&&Math.hypot(x-q.x0,y-q.y0)<6)return;q.movio=true;this.libre=true;
      if(q.g){const [mx,my]=this.mundo(x,y);q.g.x=mx;q.g.y=my}else{this.cam.x-=dx/this.cam.k;this.cam.y-=dy/this.cam.k}});
    const fin=()=>{const q=this.gesto;this.gesto=null;if(!q)return;if(q.movio){if(q.g){q.g.fija=[q.g.x,q.g.y];this.cb.movio(q.g);this.acomodar()}}else this.cb.toco(q.g)};
    c.addEventListener('pointerup',fin);c.addEventListener('pointercancel',()=>this.gesto=null);
    c.addEventListener('dblclick',()=>{if(this.sobre)this.cb.soltar(this.sobre);else this.libre=false});
    c.addEventListener('wheel',e=>{e.preventDefault();this.libre=true;const [x,y]=p(e),[a,b]=this.mundo(x,y),k=Math.min(3.5,Math.max(.2,this.cam.k*Math.exp(-e.deltaY*.0013)));this.cam.k=k;this.cam.x=a-(x-this.cxn)/k;this.cam.y=b-(y-this.cyn)/k},{passive:false});
  }
}
