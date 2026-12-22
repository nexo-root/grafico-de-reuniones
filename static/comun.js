const $=s=>document.querySelector(s);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const hora=t=>new Date(t*1000).toLocaleTimeString('es-AR',{hour12:false});
const dia=t=>new Date(t*1000).toLocaleDateString('es-AR',{weekday:'long',day:'numeric',month:'long',year:'numeric'});
const diaCorto=t=>new Date(t*1000).toLocaleDateString('es-AR',{day:'numeric',month:'numeric'});
const listaHTML=(t,x)=>x&&x.length?`<h3>${t}</h3><ul>${x.map(i=>`<li>${i}</li>`).join('')}</ul>`:'';
function resumenHTML(s){
  if(!s)return'';
  return `<h2>${esc(s.titulo)}</h2><p>${esc(s.resumen)}</p>`
    +listaHTML('Ideas, de la que más conviene a la que menos',(s.ideas||[]).map(i=>`<span class="sem ${esc(i.semaforo)}">${esc(i.semaforo)}</span> <b>${esc(i.titulo)}</b>. ${esc(i.por_que)}`))
    +listaHTML('Decisiones',(s.decisiones||[]).map(esc))
    +listaHTML('Tareas',(s.tareas||[]).map(t=>`${esc(t.titulo)} · <b>${esc(t.dueno||'sin dueño')}</b> · ${esc(t.fecha||'sin fecha')}`))
    +listaHTML('Sin resolver',(s.sin_resolver||[]).map(esc))+listaHTML('Para la próxima',(s.proxima||[]).map(esc));
}
document.addEventListener('pointerover',e=>{const b=e.target.closest?.('.bt');if(b&&!b.contains(e.relatedTarget)){const r=b.getBoundingClientRect();b.style.setProperty('--mx',e.clientX-r.left+'px');b.style.setProperty('--my',e.clientY-r.top+'px')}});
