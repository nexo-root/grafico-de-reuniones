let area=null,NOM={},mapa={temas:[],nodos:[],enlaces:[],pos:{}},est={estado:'espera',conectados:[],listos:[],fin:[],presentes:[],pendientes:[],alertas:[],salud:{sin_senal:[]}},reus=[];
const L=new Map();let orden=[];            // todas las frases, en orden
let tema=null,sel=null,clave=null,uniendo=null,pestana='charla',alcance='todo',corte=null,jugando=null,desfase=0,ws,niveles={},toques={},informes={},primera=true,resp=null;
const ahora=()=>Date.now()/1000+desfase,TIPOS={idea:'Idea',propuesta:'Propuesta',decision:'Decisión',tarea:'Tarea',duda:'Duda',desacuerdo:'Desacuerdo'};
const GRUPOS=[['decision','Decisiones'],['tarea','Tareas'],['propuesta','Propuestas'],['desacuerdo','Desacuerdos'],['duda','Dudas'],['idea','Ideas']];
const mandar=x=>ws?.readyState===1&&ws.send(JSON.stringify(x)),T=id=>mapa.temas.find(t=>t.id===id),N=id=>mapa.nodos.find(n=>n.id===id),grabando=()=>est.estado==='grabando'||est.estado==='pausa';
const motor=new Motor($('#lienzo'),{
  toco(g){if(!g){if(sel||clave||area){sel=clave=uniendo=area=null;ficha()}return}
    area=g.k==='area'?g.id.slice(2):null;if(area){sel=clave=null;ficha();return}
    if(g.k==='tema'||g.k==='vecino'){if(!g.raiz)entrar(g.id.slice(2))}
    else if(g.k==='rama'){const [,t,r]=g.id.split('¦');if(tema!==t)entrar(t);else{sel=clave=null;verRama(r)}}
    else if(g.k==='clave'){sel=null;clave=g.texto;ficha()}
    else if(g.k==='nodo'){const id=+g.id.slice(2);if(uniendo&&uniendo!==id){mandar({accion:'unir',de:uniendo,a:id});uniendo=null}sel=id;clave=null;ficha()}},
  movio(g){const k=motor.clavePos(g.id);mapa.pos[k]=[g.x,g.y];mandar({accion:'mover',id:k,x:g.x,y:g.y})},
  soltar(g){const k=motor.clavePos(g.id);delete mapa.pos[k];g.fija=null;mandar({accion:'soltar',id:k})}});
motor.clavePos=id=>(tema?'v:'+tema+'¦':'')+id;

function conectar(){
  ws=new WebSocket(`ws://${location.host}/pc`);
  ws.onmessage=e=>{const d=JSON.parse(e.data);
    if(d.tipo==='inicio'){NOM=d.nombres;mapa=d.mapa;est=d.estado;reus=d.reuniones;desfase=est.ahora-Date.now()/1000;L.clear();d.lineas.forEach(l=>L.set(l.id,l));ordenar();if(primera&&grabando())alcance='hoy';pintar();armar(primera);primera=false;panel();opciones()}
    else if(d.tipo==='mapa'){mapa=d.mapa;if(tema&&!T(tema))salir();armar();if(pestana==='tareas')panel();if(tema)informe();if(sel)ficha()}
    else if(d.tipo==='estado'){const a=est;est=d;desfase=d.ahora-Date.now()/1000;pintar();if(a.estado!==d.estado||a.id!==d.id||JSON.stringify(a.confirmas)!==JSON.stringify(d.confirmas)||!!a.resumen!==!!d.resumen){armar();if(pestana==='resumen')panel();if(d.estado==='revision'&&a.estado==='cerrando'){salir();ir('resumen')}}}
    else if(d.tipo==='empieza'){alcance='hoy';corte=null;reus.unshift({id:d.id,inicio:ahora(),titulo:null});salir();ir('charla');opciones();armar()}
    else if(d.tipo==='voz')niveles=d.niveles;
    else if(d.tipo==='lineas'){for(const l of d.lineas){const n=!L.has(l.id);if(!l.tema&&l.relevante&&d.toca?.length)l.tema=d.toca[0];L.set(l.id,l);if(n&&pestana!=='buscar')agregar(l);else if(!n)cambiar(l)}
      ordenar();for(const t of d.toca||[]){toques[t]=ahora();motor.pulso('centro','t:'+t)}armar();if(tema)informe()}
    else if(d.tipo==='informe'){informes[d.tema]=d.error?{...informes[d.tema],error:d.error,viejo:false}:d;if(tema===d.tema)informe()}
    else if(d.tipo==='respuesta'){resp=d;if(pestana==='buscar')pintaBusca()}
    else if(d.tipo==='enlace')qr()};
  ws.onclose=()=>{niveles={};$('#estado').textContent='Reconectando...';setTimeout(conectar,1200)};
}
function ordenar(){orden=[...L.values()].sort((a,b)=>a.t-b.t)}

/* ---------- de las frases a las gotas ---------- */
const visible=l=>l.relevante&&l.tema&&(alcance==='todo'||l.reunion===est.id)&&(corte===null||l.t<=corte);
function contar(){
  const C={};for(const l of orden){if(!visible(l))continue;const p=l.importancia||1,c=C[l.tema]??={peso:0,n:0,ult:0,ramas:{},claves:{},quien:{}};
    c.peso+=p;c.n++;c.ult=l.t;c.quien[l.quien]=(c.quien[l.quien]||0)+l.texto.length;
    if(l.rama){const r=c.ramas[l.rama]??={peso:0,n:0,ult:0};r.peso+=p;r.n++;r.ult=l.t}
    for(const k of l.claves){const q=c.claves[k]??={n:0,ult:0,ramas:{}};q.n++;q.ult=l.t;if(l.rama)q.ramas[l.rama]=(q.ramas[l.rama]||0)+1}}
  return C}
function nodosVisibles(){return mapa.nodos.filter(n=>{if(corte===null&&alcance==='todo')return true;const ls=n.lineas.map(i=>L.get(i)).filter(Boolean);return ls.length?ls.some(visible):alcance==='todo'&&corte===null})}
let cuentas={};
const calor=u=>{if(!u||!(grabando()||jugando))return 0;const d=(corte??ahora())-u;return d<0?0:Math.exp(-d/(jugando?40:70))};
function armar(saltar){
  const C=cuentas=contar(),ns=nodosVisibles(),l=[],U={},base={calor:0},vivos=Object.values(C),tope=(xs,k)=>Math.max(1,...xs.map(x=>x[k]));
  // el tamaño compara: el más hablado manda y los demás se miden contra él, haya 10 frases o 5.000
  const eT=Math.min(9.5,90/Math.sqrt(tope(vivos,'peso'))),eR=Math.min(6.5,44/Math.sqrt(tope((tema?[C[tema]].filter(Boolean):vivos).flatMap(c=>Object.values(c.ramas)),'peso'))),eK=Math.min(8,34/Math.sqrt(tope(Object.values(C[tema]?.claves||{}),'n'))),muchos=vivos.length>5;
  const donde=n=>{ // la gota que hoy representa a una idea
    if(tema)return n.tema===tema?'n:'+n.id:'t:'+n.tema;const r=n.rama&&`r¦${n.tema}¦${n.rama}`;return r&&l.some(x=>x.id===r)?r:'t:'+n.tema};
  const rama=(t,r,q,f=1)=>({...base,id:`r¦${t}¦${r}`,k:'rama',texto:r,radio:(24+eR*Math.sqrt(q.peso))*f,padre:'t:'+t,color:[74,65,56],calor:calor(q.ult),ult:q.ult,largo:26});
  if(!tema){
    l.push({...base,id:'centro',k:'centro',radio:76,color:NARANJA,texto:'Mas y Cía.'});
    // los grandes rubros están siempre; cada proyecto aparece recién cuando se lo nombra
    const de=t=>(mapa.areas||[]).some(a=>a.id===t.area)?t.area:'otros',eA=30/Math.sqrt(Math.max(1,...(mapa.areas||[]).map(a=>mapa.temas.reduce((s,t)=>s+(de(t)===a.id&&C[t.id]?.peso||0),0))));
    for(const a of mapa.areas||[]){const ts=mapa.temas.filter(t=>de(t)===a.id&&C[t.id]),peso=ts.reduce((s,t)=>s+C[t.id].peso,0);
      if(a.id==='otros'&&!ts.length)continue;
      l.push({...base,id:'a:'+a.id,k:'area',texto:a.nombre,padre:'centro',radio:peso?62+eA*Math.sqrt(peso):60,color:peso?TINTA:[227,216,195],apagada:!peso,ult:Math.max(0,...ts.map(t=>C[t.id].ult))});
      for(const t of ts){const c=C[t.id];
        l.push({...base,id:'t:'+t.id,k:'tema',texto:t.nombre,padre:'a:'+a.id,radio:38+eT*.55*Math.sqrt(c.peso),color:[74,65,56],ult:Math.max(c.ult,toques[t.id]||0)});
        for(const [r,q] of Object.entries(c.ramas).sort((a,b)=>b[1].peso-a[1].peso).slice(0,muchos?3:5).sort((a,b)=>a[0].localeCompare(b[0])))l.push({...rama(t.id,r,q,.98),color:[214,196,164]})}}
  }else{
    const t=T(tema),c=C[tema]||{ramas:{},claves:{}};
    l.push({...base,id:'t:'+tema,k:'tema',raiz:true,texto:t.nombre,radio:96,color:TINTA,ult:c.ult||0});
    const ra=Object.entries(c.ramas).sort((a,b)=>b[1].peso-a[1].peso).slice(0,10),hay=new Set(ra.map(x=>x[0]));
    for(const [r,q] of ra)l.push({...rama(tema,r,q,1.12),largo:44});
    for(const n of ns.filter(n=>n.tema===tema).sort((a,b)=>b.tocado-a.tocado).slice(0,42)){
      const e={decision:{color:NARANJA},tarea:{color:BLANCO,borde:TINTA},propuesta:{color:BLANCO},duda:{color:[255,238,186]},desacuerdo:{color:BLANCO,borde:[190,45,30]},idea:{color:BLANCO}}[n.tipo];
      l.push({...base,id:'n:'+n.id,k:'nodo',texto:n.titulo,radio:n.hecha?50:50+n.importancia*6,padre:hay.has(n.rama)?`r¦${tema}¦${n.rama}`:'t:'+tema,largo:24,...e})}
    for(const [k,q] of Object.entries(c.claves).sort((a,b)=>b[1].n-a[1].n).slice(0,28)){const r=Object.entries(q.ramas).sort((a,b)=>b[1]-a[1])[0]?.[0];
      l.push({...base,id:'c¦'+k,k:'clave',texto:k,radio:25+eK*Math.sqrt(q.n),padre:hay.has(r)?`r¦${tema}¦${r}`:'t:'+tema,color:[233,212,176],ult:q.ult,largo:14})}
    const vec=new Set();for(const e of mapa.enlaces){const a=N(e.a),b=N(e.b);if(a&&b&&a.tema!==b.tema){if(a.tema===tema)vec.add(b.tema);if(b.tema===tema)vec.add(a.tema)}}
    for(const v of vec)if(T(v))l.push({...base,id:'t:'+v,k:'vecino',texto:T(v).nombre,radio:38,color:[214,199,170],padre:null,largo:120});
  }
  for(const g of l)if(g.ult)g.calor=calor(g.ult);
  const ids=new Set(l.map(g=>g.id)),vis=new Set(ns.map(n=>n.id));
  for(const e of mapa.enlaces){const a=N(e.a),b=N(e.b);if(!a||!b||!vis.has(a.id)||!vis.has(b.id))continue;const x=donde(a),y=donde(b);if(x===y||!ids.has(x)||!ids.has(y))continue;const k=[x,y].sort().join('|');(U[k]??={a:x,b:y,n:0}).n++}
  for(const g of l)if(g.k==='vecino'){const u=Object.values(U).find(u=>u.a===g.id||u.b===g.id);if(u)g.padre=u.a===g.id?u.b:u.a;else g.padre='t:'+tema}
  motor.poner(l,Object.values(U),mapa.pos,saltar);rango();
}
setInterval(()=>{if(grabando()||jugando)for(const g of motor.g.values())if(g.ult)g.calor=calor(g.ult)},400);
function entrar(id){tema=id;area=null;sel=clave=uniendo=null;motor.libre=false;armar();ficha();$('#general').hidden=true;$('#informe').hidden=false;$('#volver').hidden=false;$('#informe').innerHTML='';informe();mandar({accion:'informe',tema:id})}
function salir(){if(!tema)return;tema=sel=clave=uniendo=null;motor.libre=false;armar();ficha();$('#general').hidden=false;$('#informe').hidden=true;$('#volver').hidden=true;opciones()}
$('#volver').onclick=salir;
addEventListener('keydown',e=>{if(e.key==='Escape'){if(!$('#qr').hidden)$('#qr').hidden=true;else if(sel||clave||area){sel=clave=uniendo=area=null;ficha()}else salir()}});

/* ---------- cabecera ---------- */
function pintar(){
  const e=est.estado,n=est.presentes.length||4,s=est.salud;
  $('#estado').textContent={espera:est.listos.length?`Listos: ${est.listos.length} de 4`:'Gráfico de reuniones',grabando:est.fin.length?`Terminando: ${est.fin.length} de ${n}`:'Grabando',pausa:'En pausa, no se graba',cerrando:est.aviso||'Cerrando la reunión',revision:est.listos.length?`Listos: ${est.listos.length} de 4`:'Reunión cerrada'}[e];if(est.demo)$('#estado').textContent+=' · prueba';
  const g=$('#gente');if(!g.children.length)g.innerHTML=Object.entries(NOM).map(([k,v])=>`<div class="per" data-q="${k}"><b><span>${v.split(' ').map(x=>x[0]).join('')}</span></b>${v}</div>`).join('');
  for(const p of g.children){const q=p.dataset.q;p.classList.toggle('on',est.conectados.includes(q));p.classList.toggle('mal',s.sin_senal.includes(q));p.title=s.sin_senal.includes(q)?'Sin señal':'';if(e!=='grabando')p.querySelector('b').style.setProperty('--n',(e==='pausa'?est.fin:est.listos).includes(q)?'100%':'0%')}
  const b=$('#accion'),libre=e==='espera'||e==='revision';b.hidden=!(grabando()||libre&&est.listos.length);b.textContent=grabando()?'Terminar':`Empezar con ${est.listos.length}`;
  $('#pausa').hidden=!grabando();$('#pausa').textContent=e==='pausa'?'Seguir grabando':'Pausar';$('#ver-qr').hidden=e==='grabando'&&est.conectados.length>3;
  const al=grabando()?est.alertas.slice(-2).map(a=>`<div><b>Ojo.</b> ${esc(a.texto)}</div>`).join(''):'';if($('#alertas').dataset.v!==al){$('#alertas').innerHTML=al;$('#alertas').dataset.v=al}
  const m=s.sin_senal.length?`${s.sin_senal.map(q=>NOM[q]).join(' y ')} sin señal`:s.fallas>1?`Claude no responde. Reintenta solo a las ${hora(s.proximo)}. Lo dicho está guardado`:s.disco<3?`Queda poco disco: ${s.disco} GB`:'';
  $('#salud').className=m?'mal':'';$('#salud').textContent=m||(s.cola>4?`Pasando a texto, ${s.cola} en espera`:est.aviso&&e!=='cerrando'?est.aviso:grabando()?'Todo en orden':'');
}
let suave={};
(function voz(){requestAnimationFrame(voz);if(est.estado!=='grabando'){motor.voz*=.9;return}let mx=0;for(const p of $('#gente').children){const q=p.dataset.q,v=Math.min(1,Math.max(0,(20*Math.log10((niveles[q]||0)+1)-34)/36));suave[q]=(suave[q]||0)+(v-(suave[q]||0))*.16;p.querySelector('b').style.setProperty('--n',est.fin.includes(q)?'100%':suave[q]*100+'%');mx=Math.max(mx,suave[q])}motor.voz+=(mx-motor.voz)*.12})();
$('#accion').onclick=()=>{if(!grabando())mandar({accion:'empezar'});else if(confirm('¿Terminar la reunión para todos?'))mandar({accion:'terminar'})};
$('#pausa').onclick=()=>mandar({accion:'pausa'});
async function qr(){const d=await(await fetch('enlace')).json(),ok=d.url.startsWith('https');$('#qr-url').textContent=ok?d.url:'';$('#qr-img').hidden=!ok;if(ok)$('#qr-img').src='qr.png?'+Date.now();
  $('#qr-nota').textContent=ok?'El código cambia cada vez que se abre el programa.':'Preparando el código. Suele tardar uno o dos minutos. Si pasan diez, Cloudflare está demorado: la app sigue probando sola.'}
$('#ver-qr').onclick=()=>{$('#qr').hidden=false;qr()};$('#cerrar-qr').onclick=()=>$('#qr').hidden=true;
$('#entera').onclick=()=>document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen();
const calma=v=>{motor.calma=v;$('#calma').textContent=v?'Activar movimiento':'Calmar movimiento';try{localStorage.setItem('calma',v?1:'')}catch(e){}};$('#calma').onclick=()=>calma(!motor.calma);try{if(localStorage.getItem('calma'))calma(true)}catch(e){}

/* ---------- línea de tiempo ---------- */
const enAlcance=()=>orden.filter(l=>alcance==='todo'||l.reunion===est.id);
function rango(){const l=enAlcance();$('#tiempo').style.visibility=l.length>2?'visible':'hidden';if(corte===null)$('#rango').value=1000;$('#rango').style.setProperty('--v',$('#rango').value/10+'%');$('#momento').textContent=corte===null?'Ahora':diaCorto(corte)+' '+hora(corte)}
function cortar(v){const l=enAlcance();corte=v>=1000||!l.length?null:l[Math.floor(v/1000*(l.length-1))].t;$('#rango').value=v;armar()}
$('#rango').oninput=e=>{parar();cortar(+e.target.value)};
function parar(){clearInterval(jugando);jugando=null;$('#play-i').setAttribute('d','M5 3l12 7-12 7z')}
$('#play').onclick=()=>{if(jugando)return parar();const n=enAlcance().length,paso=1000/Math.max(24,Math.min(160,n));let v=corte===null?0:+$('#rango').value;$('#play-i').setAttribute('d','M4 3h4v14H4zM12 3h4v14h-4z');
  jugando=setInterval(()=>{v+=paso;cortar(Math.min(1000,v));if(v>=1000){parar();armar()}},150)};
function opciones(){for(const [c,k,v] of [['#alcance','a',alcance],['#nav','t',pestana]]){const p=$(c),b=p.querySelector(`[data-${k}="${v}"]`),i=p.querySelector('i');if(!b.offsetWidth)continue;const x=b.offsetLeft,antes=parseFloat(p.style.getPropertyValue('--a'))||0;p.classList.toggle('izq',x<antes);p.style.setProperty('--a',x+'px');p.style.setProperty('--b',p.clientWidth-x-b.offsetWidth+'px');p.querySelectorAll('button').forEach(q=>q.classList.toggle('on',q===b))}}
$('#alcance').onclick=e=>{const a=e.target.dataset.a;if(!a)return;alcance=a;corte=null;parar();opciones();armar();if(tema)informe()};
function margenes(){const a=$('aside').offsetWidth;motor.margen={i:$('#ficha').hidden?40:420,d:a+44,a:92,b:80}}margenes();addEventListener('resize',()=>{margenes();opciones()});

/* ---------- frases ---------- */
function frase(l,opt={}){const r=l.responde_a&&L.get(l.responde_a),t=l.tema&&T(l.tema);
  return `<div class="linea${opt.nueva?' nueva':''}" data-l="${l.id}">${r?`<div class="resp">Le responde a ${esc(NOM[r.quien])}: «${esc(r.texto.slice(0,60))}${r.texto.length>60?'…':''}»</div>`:''}<b>${esc(NOM[l.quien])}</b><time>${opt.dia?diaCorto(l.t)+' ':''}${hora(l.t)}</time><p>${esc(l.texto)}</p><div class="pie"><button data-o="${l.id}">Escuchar</button>${t&&!opt.sinTema?`<button data-e="${esc(l.tema)}">${esc(t.nombre)}${l.rama?', '+esc(l.rama):''}</button>`:''}</div></div>`}
const deCharla=()=>orden.filter(l=>(est.id?l.reunion===est.id:true)&&(pestana==='charla'?l.relevante:!l.relevante)).slice(-250);
function agregar(l){if(tema||l.reunion!==est.id||pestana!=='charla'&&pestana!=='fuera'||(pestana==='charla')!==l.relevante)return;const p=$('#panel');if(!p.querySelector('.linea')){ordenar();return panel()}const abajo=p.scrollHeight-p.scrollTop-p.clientHeight<90;
  p.insertAdjacentHTML('beforeend',frase(l,{nueva:true}));while(p.children.length>260)p.firstChild.remove();if(abajo)p.scrollTo({top:p.scrollHeight,behavior:'smooth'})}
function cambiar(l){if(pestana!=='charla'&&pestana!=='fuera')return;const v=$('#panel').querySelector(`[data-l="${l.id}"]`);if(v){if((pestana==='charla')===l.relevante)v.outerHTML=frase(l);else v.remove()}else if(pestana==='fuera'&&!l.relevante&&l.reunion===est.id&&!tema)$('#panel').insertAdjacentHTML('beforeend',frase(l))}
document.addEventListener('click',e=>{const d=e.target.dataset;if(d.o){const a=$('#audio');a.src='audio/'+d.o;a.play().catch(()=>e.target.textContent='El audio ya no está');a.onerror=()=>e.target.textContent='El audio ya no está'}else if(d.e)entrar(d.e);else if(d.n){sel=+d.n;clave=null;const n=N(sel);if(n&&n.tema!==tema)entrar(n.tema),sel=n.id;ficha()}else if(d.k){clave=d.k;sel=null;ficha()}});

/* ---------- informe del tema ---------- */
let ramaVista=null;
function verRama(r){ramaVista=ramaVista===r?null:r;informe();$('#informe .panel')?.scrollTo({top:0})}
function informe(){
  const t=T(tema),caja=$('#informe');if(!t)return;const c=cuentas[tema],i=informes[tema],s=caja.querySelector('.panel')?.scrollTop||0;if(!c?.ramas[ramaVista])ramaVista=null;
  const ns=nodosVisibles().filter(n=>n.tema===tema&&(!ramaVista||n.rama===ramaVista)),ls=orden.filter(l=>visible(l)&&l.tema===tema&&(!ramaVista||l.rama===ramaVista)),tot=Object.values(c?.quien||{}).reduce((a,b)=>a+b,0),mx=Math.max(1,...Object.values(c?.claves||{}).map(q=>q.n));
  const cla=i?.error?`<p class="gris">${esc(i.error)}</p>`:i?.informe?`<p style="font-size:17px">${esc(i.informe.estado)}</p>${i.viejo?'<p class="gris" style="margin-top:6px">Claude lo está actualizando con lo último.</p>':''}${listaHTML('Lo más importante',(i.informe.puntos||[]).map(esc))}${listaHTML('Falta definir',(i.informe.falta||[]).map(esc))}${i.informe.siguiente?`<h3>El próximo paso</h3><p>${esc(i.informe.siguiente)}</p>`:''}`
    :ls.length?'<p class="gris">Claude está escribiendo el informe.</p><div class="esp"></div><div class="esp" style="width:86%"></div><div class="esp" style="width:62%"></div>':'<p>Todavía no se habló de este tema.</p>';
  caja.innerHTML=`<div class="tit"><h2>${esc(t.nombre)}</h2><p class="gris">${c?`${c.n===1?'Una mención':c.n+' menciones'}, la última el ${diaCorto(c.ult)} a las ${hora(c.ult)}`:'Sin menciones'}</p>
    <div class="fila"><button class="bt n" data-i="papel">Imprimir informe</button>${ls.length?'<button class="bt v" data-i="nuevo">Rehacer</button>':''}${t.origen==='charla'?'<button class="bt v" data-i="nombre">Cambiar nombre</button><button class="bt v" data-i="pasar">Juntar con otro</button>':''}</div></div>
    <div class="panel">${ramaVista?`<p style="margin:12px 0 0">Mostrando solo <b>${esc(ramaVista)}</b>. <button class="enl" data-i="todas">Ver todo</button></p>`:`<div style="margin-top:14px">${cla}</div>`}
    ${GRUPOS.map(([k,n])=>listaHTML(n,ns.filter(x=>x.tipo===k).map(x=>`<button class="enl" style="text-align:left" data-n="${x.id}">${esc(x.titulo)}</button>${x.dueno?` · <b>${esc(x.dueno)}</b>`:''}${x.fecha?` · ${esc(x.fecha)}`:''}${x.hecha?' · hecha':''}`))).join('')}
    ${!ramaVista&&c&&Object.keys(c.claves).length?`<h3>Palabras clave</h3><div class="claves">${Object.entries(c.claves).sort((a,b)=>b[1].n-a[1].n).slice(0,30).map(([k,q])=>`<button data-k="${esc(k)}" class="${clave===k?'on':''}" style="font-size:${14+Math.round(13*Math.sqrt(q.n/mx))}px">${esc(k)}</button>`).join('')}</div>`:''}
    ${!ramaVista&&tot?`<h3>Quién habló de esto</h3>${Object.entries(c.quien).sort((a,b)=>b[1]-a[1]).map(([q,v])=>`<div class="barra"><span>${esc(NOM[q])}</span><i style="--w:${Math.round(v/tot*100)}%"></i></div>`).join('')}`:''}
    ${!ramaVista?listaHTML('Datos cargados',t.datos.map(esc)):''}
    ${ls.length?`<h3>Lo que se dijo</h3>${ls.slice(-80).reverse().map(l=>frase(l,{dia:true,sinTema:true})).join('')}`:''}</div>`;
  caja.querySelector('.panel').scrollTop=s;
}
$('#informe').onclick=e=>{const i=e.target.dataset.i;if(!i)return;
  if(i==='papel')open('informe/'+tema,'_blank');else if(i==='todas')verRama(ramaVista);
  else if(i==='nuevo'){informes[tema]=null;informe();mandar({accion:'informe',tema,nuevo:true})}
  else if(i==='nombre'){const n=prompt('Nombre del tema',T(tema).nombre);if(n)mandar({accion:'nombre',id:tema,nombre:n})}
  else if(i==='pasar'){const n=prompt('¿Con qué tema lo juntamos?\n'+mapa.temas.filter(t=>t.id!==tema).map(t=>t.nombre).join(', ')),o=n&&mapa.temas.find(t=>t.nombre.toLowerCase()===n.trim().toLowerCase());if(o){mandar({accion:'pasar',id:tema,a:o.id});entrar(o.id)}else if(n)alert('No encontré un tema con ese nombre.')}};

/* ---------- ficha de una idea o palabra ---------- */
function ficha(){
  const f=$('#ficha');motor.elegida=sel?'n:'+sel:clave?'c¦'+clave:null;
  const n=sel&&N(sel);let h='';
  if(n){const ls=n.lineas.map(i=>L.get(i)).filter(Boolean),un=mapa.enlaces.filter(e=>e.a===n.id||e.b===n.id).map(e=>[N(e.a===n.id?e.b:e.a),e.motivo]).filter(x=>x[0]);
    h=`<p class="gris">${TIPOS[n.tipo]}${n.dueno?' de '+esc(n.dueno):''}${n.fecha?', para el '+esc(n.fecha):''}</p><h2>${esc(n.titulo)}</h2><p style="margin-top:6px">${esc(n.detalle)}</p>${ls.map(l=>frase(l,{dia:true,sinTema:true})).join('')}
    ${listaHTML('Unida con',un.map(([o,m])=>`<button class="enl" data-n="${o.id}">${esc(o.titulo)}</button>${m?' <span class="gris">'+esc(m)+'</span>':''} <button class="enl gris" data-d="${o.id}">separar</button>`))}
    <div class="fila"><button class="bt v" data-h="unir">${uniendo===n.id?'Toque la otra idea':'Unir con otra'}</button>${n.tipo==='tarea'?`<button class="bt v" data-h="hecha">${n.hecha?'Reabrir':'Marcar hecha'}</button>`:''}<button class="bt v" data-h="borrar">Borrar</button></div>`}
  else if(area){const a=(mapa.areas||[]).find(x=>x.id===area),ts=mapa.temas.filter(t=>(t.area||'otros')===area);
    h=`<h2>${esc(a?.nombre)}</h2><p class="gris">Toque uno para ver lo que se habló.</p><div class="fila">${ts.map(t=>`<button class="bt v" data-e="${esc(t.id)}">${esc(t.nombre)}</button>`).join('')}</div>`}
  else if(clave){const ls=orden.filter(l=>visible(l)&&l.claves.includes(clave)),ot=[...new Set(ls.map(l=>l.tema))].filter(t=>t!==tema&&T(t));
    h=`<p class="gris">Palabra clave, ${ls.length===1?'dicha una vez':'dicha '+ls.length+' veces'}</p><h2>${esc(clave)}</h2>${ot.length?`<p style="margin-top:6px">También aparece en ${ot.map(t=>`<button class="enl" data-e="${esc(t)}">${esc(T(t).nombre)}</button>`).join(', ')}</p>`:''}${ls.filter(l=>!tema||l.tema===tema).slice(-30).reverse().map(l=>frase(l,{dia:true,sinTema:true})).join('')}`}
  if(f.hidden||f.dataset.v!==(sel||clave||area)+''){f.hidden=true;void f.offsetWidth}f.dataset.v=(sel||clave||area)+'';f.innerHTML=h;f.hidden=!h;margenes()}
$('#ficha').onclick=e=>{const {h,d}=e.target.dataset;if(d)return mandar({accion:'desunir',de:sel,a:+d});if(h==='unir'){uniendo=sel;ficha()}else if(h==='hecha')mandar({accion:'hecha',id:sel,v:!N(sel).hecha});else if(h==='borrar'&&confirm('¿Borrar esta idea del gráfico? La charla queda guardada.')){mandar({accion:'borrar',id:sel});sel=null;ficha()}};

/* ---------- panel general ---------- */
function ir(p){pestana=p;$('#panel').innerHTML='';opciones();panel()}
$('#nav').onclick=e=>e.target.dataset.t&&ir(e.target.dataset.t);
function panel(){
  const p=$('#panel');
  if(pestana==='charla'||pestana==='fuera'){const l=deCharla();p.innerHTML=l.length?l.map(x=>frase(x)).join(''):`<p class="gris" style="margin-top:8px">${pestana==='charla'?'Lo que se diga aparece acá, con nombre y hora.':'Acá queda lo que no tiene que ver con la empresa.'}</p>`;p.scrollTop=p.scrollHeight}
  else if(pestana==='tareas'){const t=mapa.nodos.filter(n=>n.tipo==='tarea').sort((a,b)=>a.hecha-b.hecha||(a.fecha||'9').localeCompare(b.fecha||'9'));
    p.innerHTML=t.length?t.map(n=>`<div class="tarea-f${n.hecha?' ok':''}"><input type="checkbox" aria-label="Hecha" data-c="${n.id}" ${n.hecha?'checked':''}><span><b>${esc(n.titulo)}</b><br><span class="gris">${esc(n.dueno||'Sin dueño')}, ${esc(n.fecha||'sin fecha')}. <button class="enl" data-n="${n.id}">Ver en ${esc(T(n.tema)?.nombre)}</button></span></span></div>`).join(''):'<p class="gris" style="margin-top:8px">Todavía no hay tareas.</p>'}
  else if(pestana==='resumen'){const cf=Object.entries(est.confirmas||{}).map(([q,c])=>`<b>${esc(NOM[q])}</b>: ${esc(c.texto||'confirma')} <span class="gris">${hora(c.t)}</span>`);
    p.innerHTML=(est.resumen?`<div style="margin-top:8px">${resumenHTML(est.resumen)}</div>${listaHTML('Confirmaciones',cf)}<div class="fila">${est.resumen.falta?'<button class="bt n" id="reintentar">Pedir el resumen de nuevo</button>':`<button class="bt n" id="acta">Imprimir el acta</button>`}</div>`:'<p class="gris" style="margin-top:8px">El resumen aparece cuando terminan todos.</p>')
      +listaHTML('Reuniones guardadas',reus.filter(r=>r.id!==est.id||est.estado==='revision').map(r=>`<a href="acta/${esc(r.id)}" target="_blank">${diaCorto(r.inicio)} ${hora(r.inicio)}, ${esc(r.id===est.id?est.resumen?.titulo:r.titulo||'sin cerrar')}</a>`))}
  else if(!$('#q')){p.innerHTML='<input id="q" placeholder="Busque una palabra o haga una pregunta" autocomplete="off"><button class="bt" id="pre">Preguntarle a Claude</button><div id="res"></div>';$('#q').oninput=pintaBusca;$('#q').onkeydown=e=>e.key==='Enter'&&$('#pre').click();$('#q').focus();pintaBusca()}
}
const plano=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
function pintaBusca(){const v=$('#q').value.trim(),q=plano(v),r=q.length>1?orden.filter(l=>plano(l.texto).includes(q)).slice(-60).reverse():[];
  $('#res').innerHTML=(resp?`<h3>${esc(resp.pregunta)}</h3>${resp.espera?'<div class="esp"></div><div class="esp" style="width:70%"></div>':`<p>${esc(resp.respuesta)}</p>${(resp.lineas||[]).map(i=>L.get(i)).filter(Boolean).map(l=>frase(l,{dia:true})).join('')}`}`:'')+(r.length?`<h3>Se dijo «${esc(v)}»</h3>${r.map(l=>frase(l,{dia:true})).join('')}`:'')}
$('#panel').addEventListener('change',e=>{if(e.target.dataset.c)mandar({accion:'hecha',id:+e.target.dataset.c,v:e.target.checked})});
$('#panel').addEventListener('click',e=>{const i=e.target.id;if(i==='reintentar')mandar({accion:'resumir'});else if(i==='acta')open('acta/'+est.id,'_blank');else if(i==='pre'&&$('#q').value.trim()){resp={pregunta:$('#q').value.trim(),espera:true};mandar({accion:'preguntar',q:resp.pregunta});pintaBusca()}});
setInterval(()=>{const t=ahora();$('#reloj').textContent=est.estado==='grabando'&&est.inicio>t?'Empieza en '+Math.ceil(est.inicio-t):hora(t);$('#hoy').textContent=dia(t)},250);
conectar();
