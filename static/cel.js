const clave=new URLSearchParams(location.search).get('k')||'',aparato=Math.random().toString(36).slice(2),guardado=(k,v)=>{try{if(v===undefined)return localStorage.getItem(k);v===null?localStorage.removeItem(k):localStorage.setItem(k,v)}catch(e){}};
let reunion=null,quien=null,ws=null,est={estado:'espera',listos:[],fin:[],conectados:[],presentes:[],pendientes:[]},lineas=new Map(),desfase=0,mejor=1e9,sincro=false,audio=null,micro=null,volver=true,pantalla=null,sumado=false,cola=[],enviados=[],ultimoMarco=0,nivel=0,espera=900;
const ahora=()=>Date.now()/1000+desfase,graba=()=>est.estado==='grabando'||est.estado==='pausa',abierto=()=>ws&&ws.readyState===1,mandar=x=>abierto()&&ws.send(JSON.stringify(x));
$('#quienes').innerHTML=Object.entries(NOMBRES).map(([k,n])=>`<button class="bt" data-q="${k}">${n}</button>`).join('');
$('#quienes').onclick=e=>{const q=e.target.dataset.q;if(q)entrar(q)};
function entrar(q){quien=q;guardado('quien',q);volver=true;$('#elegir').hidden=true;$('#mesa').hidden=false;$('#yo').textContent=NOMBRES[q];conectar()}
$('#salir').onclick=()=>{if(sumado&&graba()&&!confirm('Está grabando. ¿Salir igual?'))return;volver=false;guardado('quien',null);ws&&ws.close();location.reload()};
const avisos={};function error(k,t){if(t)avisos[k]=t;else delete avisos[k];$('#error').textContent=Object.values(avisos)[0]||''}
function conectar(){
  const w=ws=new WebSocket(`${location.protocol==='https:'?'wss':'ws'}://${location.host}/ws?k=${encodeURIComponent(clave)}&quien=${quien}&d=${aparato}`);
  const tope=setTimeout(()=>w.readyState===0&&w.close(),9000);
  w.onopen=()=>{clearTimeout(tope);espera=900;error('red');cola=enviados.concat(cola);enviados=[];mejor=1e9;for(let i=0;i<6;i++)setTimeout(pedirHora,i*250)};
  w.onmessage=e=>{const d=JSON.parse(e.data);
    if(d.tipo==='hora'){const t=Date.now()/1000,ida=t-d.c;if(ida<mejor){mejor=ida;desfase=d.s-(d.c+t)/2;sincro=true}}
    else if(d.tipo==='estado'){est=d;pintar();vaciar()}
    else if(d.tipo==='empieza'){if(d.id!==reunion){reunion=d.id;lineas.clear();cola=[];enviados=[];charla()}}
    else if(d.tipo==='lineas'){for(const l of d.lineas)lineas.set(l.id,l);charla()}
    else if(d.tipo==='reemplazado'){volver=false;error('red','Alguien entró con su nombre desde otro aparato.')}};
  w.onclose=()=>{clearTimeout(tope);if(volver&&w===ws){error('red',sumado&&graba()?'Sin señal. Sigo grabando acá y lo mando cuando vuelva.':'Sin conexión, reintentando...');setTimeout(conectar,espera);espera=Math.min(6000,espera*1.5)}};
}
const pedirHora=()=>mandar({accion:'hora',c:Date.now()/1000});
setInterval(()=>{mejor*=1.5;pedirHora()},30000);addEventListener('online',()=>ws&&ws.readyState>1&&conectar());
/* Los paquetes van a una fila: si se corta internet, esperan acá hasta 5 minutos y salen al volver. */
function vaciar(){let n=0;while(cola.length&&abierto()&&ws.bufferedAmount<4e5&&n++<60){const p=cola.shift();ws.send(p);enviados.push(p);if(enviados.length>300)enviados.shift()}if(cola.length&&abierto())setTimeout(vaciar,60)}
function marco(pcm){
  let s=0;for(const v of pcm)s+=v*v;nivel=Math.sqrt(s/pcm.length)/32768;ceros=s?0:ceros+1;ultimoMarco=Date.now();
  if(est.estado!=='grabando'||!sumado)return;
  const p=new ArrayBuffer(3208);new DataView(p).setFloat64(0,ahora()-.1,true);new Int16Array(p,8).set(pcm);cola.push(p);if(cola.length>3300)cola.shift();vaciar()}
/* Tras una llamada, el celular puede seguir mandando paquetes en cero: eso también es un micrófono cortado. */
let ceros=0,ultPrueba=0;
const cortado=()=>{const p=micro?.getAudioTracks()[0];if(!p||p.readyState!=='live'||audio.state!=='running'||Date.now()-ultimoMarco>2500)return true;return ceros>30&&Date.now()-ultPrueba>60000};
async function prender(){
  if(!cortado())return true;ultPrueba=Date.now();ceros=0;
  try{
    micro?.getTracks().forEach(t=>t.stop());await audio?.close().catch(()=>{});
    if(!navigator.mediaDevices)throw 0;
    micro=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:false,noiseSuppression:false,autoGainControl:false}});
    audio=new(window.AudioContext||window.webkitAudioContext)();await audio.resume();
    const f=audio.createMediaStreamSource(micro),m=audio.createGain();m.gain.value=0;
    await audio.audioWorklet.addModule('s/voz.js');const z=new AudioWorkletNode(audio,'voz');z.port.onmessage=e=>marco(e.data);
    f.connect(z);z.connect(m);m.connect(audio.destination);
    micro.getAudioTracks()[0].onended=()=>setTimeout(cuidar,500);
  }catch(e){error('mic','No se pudo usar el micrófono. Permítalo en el navegador y toque de nuevo.');return false}
  error('mic');ultimoMarco=Date.now();luz();return true}
async function luz(){try{if(!pantalla||pantalla.released)pantalla=await navigator.wakeLock.request('screen')}catch(e){}}
let cuidando=false;
async function cuidar(){ // una llamada o un bloqueo corta el micrófono: se vuelve a prender solo
  if(!sumado||!graba()||document.hidden||cuidando)return;cuidando=true;luz();
  if(cortado()){await Promise.race([audio?.resume().catch(()=>{}),new Promise(r=>setTimeout(r,700))]);if(cortado()&&!await prender())error('mic','El micrófono se cortó. Toque el botón para prenderlo.')}
  else error('mic');cuidando=false}
setInterval(cuidar,3000);document.addEventListener('visibilitychange',cuidar);
$('#boton').onclick=async()=>{
  navigator.vibrate?.(25);onda=1;const g=graba(),mudo=!!avisos.mic;if(!await prender())return;
  if(g){if(!sumado||mudo){sumado=true;pintar();return}mandar({accion:'terminar'})}
  else{sumado=true;mandar({accion:'listo'})}};
$('#pausa').onclick=()=>mandar({accion:'pausa'});
function puntos(s){$('#puntos').innerHTML=Object.entries(NOMBRES).map(([k,n])=>`<span class="${s.includes(k)?'si':''}">${n}</span>`).join('')}
let previoE='';
function pintar(){
  const e=est.estado,g=graba(),listo=est.listos.includes(quien),fin=est.fin.includes(quien),n=est.presentes.length||4;
  if(e==='cerrando'||(previoE!==e&&e==='revision'))sumado=false;previoE=e;
  document.body.classList.toggle('graba',g);$('#logo').src=g?'s/logo-claro.svg':'s/logo.svg';
  $('#boton').disabled=e==='cerrando';$('#pausa').hidden=!g;$('#pausa').textContent=e==='pausa'?'Seguir grabando':'Pausar para todos';
  $('#texto').innerHTML=g?(!sumado?'Sumar mi<br>micrófono':fin?'Esperando<br>a los demás':'Terminar'):e==='cerrando'?'Un<br>momento':listo?'Listo':e==='revision'?'Nueva<br>reunión':'Grabar';
  $('#cuenta').textContent=e==='pausa'?'En pausa, no se graba':g?(est.fin.length?`${est.fin.length} de ${n} para terminar`:'Grabando'):e==='cerrando'?'Cerrando la reunión':e==='espera'||est.listos.length?`${est.listos.length} de 4`:'Reunión cerrada';
  puntos(g?(est.fin.length?est.fin:est.conectados):est.listos);
  $('#nota').textContent=e==='cerrando'?est.aviso:g?(fin?'Toque de nuevo si quiere seguir.':''):listo?'Arranca cuando estén los cuatro.':'';
  const p=$('#pend');p.hidden=g||e==='cerrando'||!est.pendientes.length;p.innerHTML='<h3>Quedó pendiente</h3><ul>'+est.pendientes.map(n=>`<li>${esc(n.titulo)} · <b>${esc(n.dueno||'sin dueño')}</b>${n.fecha?' · '+esc(n.fecha):''}</li>`).join('')+'</ul>';
  const r=$('#res');r.hidden=e!=='revision'||!est.resumen;r.innerHTML=resumenHTML(est.resumen);
  $('#conf').hidden=r.hidden||!est.presentes.includes(quien);$('#ok').textContent=est.confirmas?.[quien]?'Confirmado, enviar de nuevo':'Confirmo'}
$('#ok').onclick=()=>mandar({accion:'confirmar',texto:$('#corr').value.trim()});
function charla(){const l=[...lineas.values()].filter(x=>x.relevante).slice(-40).reverse();$('#charla').innerHTML=l.length?'<h3>La charla</h3>'+l.map(x=>{const r=x.responde_a&&lineas.get(x.responde_a);return`<div class="linea">${r?`<div class="resp">Le responde a ${esc(NOMBRES[r.quien])}</div>`:''}<b>${esc(NOMBRES[x.quien])}</b><time>${hora(x.t)}</time><p>${esc(x.texto)}</p></div>`}).join(''):''}
let ult='';setInterval(()=>{const t=ahora();$('#reloj').textContent=est.estado==='grabando'&&est.inicio>t?'Empieza en '+Math.ceil(est.inicio-t):hora(t);const d=dia(t);if(d!==ult){ult=d;$('#hoy').textContent=d}},250);
/* El botón es una gota que se llena un cuarto por cada uno que está listo. */
let lleno=0,onda=0,v=0,ultP=0;const cv=$('#gota'),cx=cv.getContext('2d');
(function pinta(ms){requestAnimationFrame(pinta);if($('#mesa').hidden||ms-ultP<(graba()?45:16))return;const dt=Math.min(.1,(ms-ultP)/1000||0);ultP=ms;
  const S=cv.clientWidth,d=Math.min(2,devicePixelRatio||1);if(cv.width!==S*d)cv.width=cv.height=S*d;cx.setTransform(d,0,0,d,0,0);cx.clearRect(0,0,S,S);
  const g=graba(),t=ms/1000,n=est.presentes.length||4,meta=est.estado==='cerrando'?.5+.35*Math.sin(t*1.6):g?1-est.fin.length/n:est.listos.length/4;
  lleno+=(meta-lleno)*Math.min(1,dt*3.2);onda*=Math.exp(-dt*1.4);v+=(Math.min(1,nivel*(g&&sumado&&est.estado==='grabando'?14:0))-v)*Math.min(1,dt*9);
  const R=S*.39,am=.012+v*.075+onda*.05,P=[];for(let i=0;i<40;i++){const a=i/40*6.2832,r=R*(1+v*.09+am*Math.sin(3*a+t*2.1)+am*.7*Math.sin(5*a-t*2.7)+am*.4*Math.sin(2*a+t*1.3));P.push([S/2+Math.cos(a)*r,S/2+Math.sin(a)*r])}
  cx.beginPath();P.forEach((p,i)=>{const q=P[(i+1)%40];i||cx.moveTo((P[39][0]+p[0])/2,(P[39][1]+p[1])/2);cx.quadraticCurveTo(p[0],p[1],(p[0]+q[0])/2,(p[1]+q[1])/2)});cx.closePath();
  cx.fillStyle=g?'#3a332b':'#ffcfae';cx.fill();cx.save();cx.clip();
  for(const [c,f,k] of [['rgba(255,106,19,.45)',1.9,.9],['#ff6a13',0,1]]){const y=S/2+R*1.15-lleno*R*2.45,o=(lleno>.97?0:S*.014)+onda*S*.05;cx.fillStyle=c;cx.beginPath();cx.moveTo(0,S);for(let x=0;x<=S;x+=6)cx.lineTo(x,y+Math.sin(x*.026*k+t*2.4+f)*o+Math.sin(x*.05+t*3.3+f)*o*.4);cx.lineTo(S,S);cx.fill()}
  cx.restore();$('#texto').style.color=g&&lleno<.45?'#f4eee3':'#161513'})(0);
const previo=guardado('quien');if(NOMBRES[previo])entrar(previo);
