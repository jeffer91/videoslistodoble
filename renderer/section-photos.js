'use strict';
function sectionPhotoURL(m,key){return 'records://section-photo/'+m.kind+'/'+m.id+'/'+key}
function photoTrack(m,c){
 return '<div aria-label="Pista de imágenes" style="position:relative;height:50px;background:#152239;border-radius:8px;overflow:hidden">'+c.photos.map(b=>
  '<button type="button" draggable="true" data-photo-key="'+b.assetId+'" title="'+esc(c.label)+' · '+b.start.toFixed(2)+' s" style="position:absolute;min-width:0;padding:0;border:1px solid #4de1bd;height:50px;left:'+100*b.start/c.voiceLength+'%;width:'+100*b.length/c.voiceLength+'%"><img draggable="false" style="width:100%;height:100%;object-fit:cover" src="'+sectionPhotoURL(m,b.assetId)+'?thumb" alt="Editar foto"></button>').join('')+'</div>';
}
function sectionPhotoBar(m,busy){
 if(!m?.gallery||!m.chapters.some(c=>c.voiceLength))return '';
 return '<fieldset '+(busy?'disabled':'')+' style="border:1px solid #437583;margin:12px 0;border-radius:12px;min-width:0" data-photo-open><legend>Pista de imágenes</legend><button type="button" class="'+(m.kind==='week'?'':'secondary')+'">Imágenes por sección</button> <small>Copiar prompt · Importar carpeta o ZIP</small>'+
 m.chapters.filter(c=>c.photos?.length).map(c=>'<div><small>'+esc(c.label)+' · '+fmt(c.voiceLength)+'</small>'+photoTrack(m,c)+'</div>').join('')+'</fieldset>';
}
document.addEventListener('click',e=>{
 const button=e.target.closest('[data-photo-open] button');
 if(button&&!state.reviewBusy)editSectionPhotos(button.dataset.photoKey);
});
function editSectionPhotos(selected){
 livePause();
 const panel=document.createElement('dialog');
 panel.style.cssText='background:#101c31;color:#eef5ff;width:min(960px,92vw);max-height:90vh;overflow:auto;border:1px solid #407986;border-radius:18px;padding:22px';
 document.body.append(panel);
 let m=state.reviewInfo,context=m.gallery.context,section,message='',working=false;
 const find=s=>panel.querySelector(s);
 const chapters=()=>m.chapters.filter(c=>c.voiceLength);
 const current=()=>chapters().find(c=>c.photoKey===section)||chapters()[0];
 let blocks;
 const blockFor=id=>blocks.get(id);
 const action=(op,label)=>'<button type="button" class="secondary" data-photo-op="'+op+'">'+label+'</button>';
 function draw(follow=false){
  blocks=new Map(chapters().flatMap(c=>c.photos.map(b=>[b.assetId,b])));
  const items=m.gallery.items,photo=items.find(x=>x.id===selected);
  if(follow&&photo)section=photo.section;
  const c=current();section=c.photoKey;
  const b=c.photos.find(x=>x.assetId===selected);
  const unused=items.filter(x=>!blockFor(x.id));
  const missing=chapters().filter(x=>!x.transcribed);
  panel.innerHTML='<div class="row between"><h2>Imágenes por sección</h2>'+action('close','Cerrar')+'</div>'+
   '<p>Después de editar el audio, copia el prompt, pégalo en tu IA e importa las fotos con indice.json. Comprueba el partido y los permisos de cada fuente.</p>'+
   (missing.length?'<p style="color:#ffd17b">Sin transcripción · '+esc(missing.map(x=>x.label).join(', '))+'. Usa Transcribir en la edición del proyecto de origen o coloca las fotos a mano.</p>':'')+
   '<label>Contexto adicional para la IA<textarea maxlength="20000" rows="2" style="width:100%" placeholder="Partido, torneo, fecha, minuto y protagonistas por sección">'+esc(context)+'</textarea></label>'+
   '<div class="row wrap">'+action('copy','Copiar prompt')+action('folder','Importar carpeta')+action('zip','Importar ZIP')+action('arrange','Reorganizar sin mover las fijadas')+'</div>'+
   '<p role="status" style="color:#69e5cb;overflow-wrap:anywhere">'+esc(message)+'</p>'+
   '<label>Sección <select data-section style="max-width:80%">'+chapters().map((a,i)=>'<option value="'+a.photoKey+'" '+(a===c?'selected':'')+'>'+(i+1)+' · '+esc(a.label)+'</option>').join('')+'</select></label>'+
   (c.baseMedia?'<p>Esta sección ya tiene imágenes o clips distribuidos. Puedes superponer una foto a mano.</p>':'')+
   '<p>Pista de imágenes · 0 a '+c.voiceLength.toFixed(2)+' s de voz editada. Arrastra una foto para moverla.</p><div data-track>'+photoTrack(m,c)+'</div>'+
   (photo?'<section style="padding:12px;background:#1d304b;overflow-wrap:anywhere"><img style="float:right;width:110px;height:80px;object-fit:contain" src="'+sectionPhotoURL(m,selected)+'?thumb"><strong>'+esc(photo.name)+'</strong><p>'+esc(photo.frase||'Sin frase')+'<br><small>'+esc([photo.fuente||'Sin fuente',photo.autor,photo.licencia].filter(Boolean).join(' · '))+'</small></p>'+
    '<div class="row wrap"><label>Inicio (s) <input data-start-photo type="number" min="0" step=".01" style="width:90px" value="'+(b?.start||0).toFixed(3)+'"></label><label>Duración (s) <input data-length type="number" min=".1" step=".01" style="width:90px" value="'+(b?.length||Math.min(4,c.voiceLength)).toFixed(3)+'"></label>'+
    action('place',blockFor(selected)?'Mover y fijar':'Insertar y fijar')+(b?action('seek','Ver')+action('pin',photo.manual?'Permitir reorganizar':'Fijar')+action('remove','Quitar de pista'):'')+'</div>'+
    (b&&unused.length?'<select data-replace style="max-width:65%">'+unused.map(x=>'<option value="'+x.id+'">'+esc(x.name)+'</option>').join('')+'</select> '+action('replace','Reemplazar'):'')+'</section>':'')+
   '<h3>Galería · '+(items.length-unused.length)+' en pista · '+unused.length+' sin colocar</h3><div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(115px,1fr));gap:6px;max-height:245px;overflow:auto">'+
   [...items].sort((a,b)=>Number(b.section===section)-Number(a.section===section)||(a.at??Infinity)-(b.at??Infinity)).map(x=>
    '<button class="secondary" data-photo-key="'+x.id+'" title="'+esc(x.name)+'" style="overflow:hidden;padding:5px;'+(x===photo?'outline:2px solid #60debc':'')+'"><img loading="lazy" style="width:100%;height:64px;object-fit:contain" src="'+sectionPhotoURL(m,x.id)+'?thumb"><small>'+(blockFor(x.id)?(x.manual?'Fijada':'En pista'):'Sin colocar')+'</small></button>').join('')+'</div>';
 }
 async function run(op,extra={}){
  if(working)return;
  working=true;panel.inert=true;find('[role=status]').textContent='Procesando…';
  try{
   message=await api('review:photos',{kind:m.kind,id:m.id,hash:m.hash,op,context,key:selected,section,...extra});
   if(message){
    if(extra.key)selected=extra.key;
    m=await api('review:status',{kind:m.kind,id:m.id});
    state.reviewInfo=m;state.reviewRendered=null;state.reviewOutput=null;
    render();await livePrepare();
   }
  }catch(e){message=e.message}
  finally{panel.inert=false;working=false;draw()}
 }
 panel.oninput=e=>{if(e.target.matches('textarea'))context=e.target.value};
 panel.onchange=e=>{if(e.target.matches('[data-section]')){section=e.target.value;draw()}};
 panel.onclick=e=>{
  const button=e.target.closest('button');if(!button)return;
  const {photoOp:op,photoKey:key}=button.dataset;
  if(key){selected=key;draw(true);return}
  if(op==='close')return panel.close();
  if(op==='seek'){panel.close();liveSeek(current().start+blockFor(selected).start,true);return}
  if(op==='replace')return run('place',{key:find('[data-replace]').value,replace:selected,start:blockFor(selected).start,length:blockFor(selected).length});
  if(op==='place')return run(op,{start:find('[data-start-photo]').valueAsNumber,length:find('[data-length]').valueAsNumber});
  if(op)run(op);
 };
 let drag;
 panel.ondragstart=e=>{const t=e.target.closest('[data-track] button');if(t)drag={key:t.dataset.photoKey,dx:e.clientX-t.getBoundingClientRect().left}};
 panel.ondragend=()=>{drag=null};
 panel.ondragover=e=>{if(drag&&e.target.closest('[data-track]'))e.preventDefault()};
 panel.ondrop=e=>{
  if(!drag||!e.target.closest('[data-track]'))return;
  e.preventDefault();
  const rect=find('[data-track]').getBoundingClientRect(),length=blockFor(drag.key).length,duration=current().voiceLength;
  run('place',{key:drag.key,length,start:Math.max(0,Math.min(duration-length,(e.clientX-drag.dx-rect.left)*duration/rect.width))});
 };
 panel.oncancel=e=>{if(working)e.preventDefault()};
 panel.onclose=()=>panel.remove();
 draw(true);panel.showModal();
}
