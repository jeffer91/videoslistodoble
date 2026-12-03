'use strict';
// Reproductor de montaje: no crea ni concatena MP4. Usa los recursos originales,
// copias compatibles individuales cuando Electron las necesita, y el reloj de las escenas.
const live={playing:false,index:-1,globalTime:0,projects:{},timelines:{},token:0,changing:false,loading:false,ended:false,animationFrame:0,lastVisual:null};
// Mismos valores numéricos del plan utilizado por el renderizador de FFmpeg.
function liveAnimateMotion(){
 const ch=liveChapters()[live.index],video=liveVideo();
 if(!ch?.motion||!video)return;
 const plan=ch.motion,sourceTime=video.currentTime;
 const b=document.getElementById('review-motion-background');
 if(b&&plan.background){
  const m=VisualDirector.interpolate(plan.background,sourceTime/Math.max(.1,plan.duration));
  b.style.transform='translate('+m.x.toFixed(3)+'%,'+m.y.toFixed(3)+'%) scale('+m.scale.toFixed(5)+')';
 }
 const item=VisualDirector.at(plan,sourceTime);
 const target=item?.type==='image'?document.getElementById('review-support-image'):null;
 if(target&&!target.hidden&&item.motion){
  const p=(sourceTime-item.start)/Math.max(.05,item.end-item.start);
  const transform=VisualDirector.interpolate(item.motion,p);
  target.style.transform='translate('+transform.x.toFixed(3)+'%,'+transform.y.toFixed(3)+'%) scale('+transform.scale.toFixed(5)+')';
 }
}
function liveTriggerPhotoEffect(item){
 const node=document.getElementById('review-photo-transition');
 if(!node||!item||item.effect==='cut')return;
 // Reinicia únicamente la animación luminosa, nunca el reproductor.
 node.className='review-photo-transition';
 void node.offsetWidth;
 node.style.animationDuration=(item.duration||.3)+'s';
 node.className='review-photo-transition visual-'+item.effect;
}
function liveMotionLoop(){
 live.animationFrame=0;
 if(state.page!=='review'||!live.playing||live.changing)return;
 liveAnimateMotion();
 live.animationFrame=requestAnimationFrame(liveMotionLoop);
}
function liveBeginMotion(){
 if(live.animationFrame)cancelAnimationFrame(live.animationFrame);
 live.animationFrame=requestAnimationFrame(liveMotionLoop);
}
function liveEndMotion(){
 if(live.animationFrame)cancelAnimationFrame(live.animationFrame);
 live.animationFrame=0;
}
function liveMusic(){return document.getElementById('review-music')}
function liveMusicSettings(){
 return state.reviewKind==='short'?{musicAssetId:null,musicLevel:18,...state.project?.master}:null;
}
function liveSyncMusic(force=false){
 const audio=liveMusic(),settings=liveMusicSettings();
 if(!audio||!settings?.musicAssetId)return;
 const narration=liveVideo(),narrationMuted=Boolean(narration?.muted);
 // La vista previa usa una cama musical reducida; FFmpeg usa compresión lateral.
 audio.volume=Math.min(.4,Math.max(0,Number(settings.musicLevel)||0)/100)*(narrationMuted?.85:.55);
 if(!audio.duration||!Number.isFinite(audio.duration))return;
 const target=live.globalTime%audio.duration;
 if(force||Math.abs(audio.currentTime-target)>1)try{audio.currentTime=target}catch(_){}
}
function liveStartMusic(){
 const audio=liveMusic();
 if(!audio||!liveMusicSettings()?.musicAssetId)return;
 liveSyncMusic(true);
 audio.play().catch(()=>{const m=document.getElementById('review-live-message');if(m)m.textContent='Reproducción musical no disponible; la narración sigue funcionando.'});
}
function liveSetupMusic(){
 const audio=liveMusic(),settings=liveMusicSettings();
 if(!audio)return;
 if(!settings?.musicAssetId||!state.project){audio.pause();audio.removeAttribute('src');return}
 audio.src=url(state.project,settings.musicAssetId);
 audio.load();
 audio.addEventListener('loadedmetadata',()=>liveSyncMusic(true),{once:true});
 liveSyncMusic();
}
function liveChapters(){return (state.reviewInfo?.chapters||[]).filter(c=>!c.transition)}
function liveProject(chapter){return live.projects[chapter.projectId]||null}
function liveVideo(){return document.getElementById('final-review-video')}
function liveTickLabel(){
 const el=document.getElementById('review-clock');
 if(el)el.textContent=fmt(live.globalTime)+' / '+fmt(state.reviewInfo?.duration||0);
 const seek=document.getElementById('review-seekbar');
 if(seek&&!(seek.matches(':active')))seek.value=String(live.globalTime);
 document.querySelectorAll('[data-review-chapter]').forEach((e,i)=>e.classList.toggle('review-active',i===live.index));
}
function liveSourceTime(chapter,elapsed){
 let left=Math.max(0,elapsed);
 for(const range of chapter.ranges||[]){
  if(left<=range.duration)return range.start+left*chapter.playbackSpeed;
  left-=range.duration;
 }
 return chapter.ranges?.at(-1)?.end||0;
}
function liveOutputOffset(chapter,sourceTime){
 let elapsed=0;
 for(const r of chapter.ranges||[]){
  if(sourceTime<r.start)return elapsed;
  if(sourceTime<r.end)return elapsed+(sourceTime-r.start)/chapter.playbackSpeed;
  elapsed+=r.duration;
 }
 return chapter.duration;
}
function liveFindChapter(time){
 const chapters=liveChapters();
 if(!chapters.length)return -1;
 const at=Math.max(0,time);
 let idx=chapters.findIndex((ch,i)=>at>=ch.start-.005&&at<ch.start+ch.duration-.005);
 if(idx<0)idx=chapters.findIndex(ch=>ch.start>=at-.01);
 return idx>=0?idx:chapters.length-1;
}
function liveFrameClass(p,scene,wide){
 const v=scene.formats?.[wide?'wide':'short']||{};
 return {frame:v.frame||'sport',position:v.position||'left',scale:Number(v.scale)||65};
}
function liveBackground(p,scene,format){
 const choice=Object.prototype.hasOwnProperty.call(scene.backgrounds||{},format)?scene.backgrounds[format]:p.backgrounds?.[format];
 if(!choice)return '';
 if(typeof choice==='object'&&choice.scope==='project')return url(p,choice.assetId);
 const match=state.templates.find(t=>t.id===choice&&t.format===format);
 return match?'records://template/'+encodeURIComponent(match.id):'';
}
function liveStageHTML(chapter){
 const p=liveProject(chapter);
 if(!p)return '<div class="review-empty">Cargando escena…</div>';
 const s=p.scenes[chapter.scene],wide=state.reviewKind==='week',appearance=liveFrameClass(p,s,wide),background=liveBackground(p,s,wide?'wide':'short');
 const closing=chapter.scene==='closing',frame=appearance.frame;
 const side=closing?'50%':appearance.position==='right'?(wide?'73%':'55%'):appearance.position==='center'?'50%':(wide?'3%':'8%');
 const speakerStyle='left:'+side+';--closing-scale:'+(Math.max(.7,Math.min(1.4,appearance.scale/95))).toFixed(2)+';transform:scale('+(appearance.scale/65).toFixed(2)+');transform-origin:bottom center';
 const backdrop=background?'<img id="review-motion-background" class="template-back" src="'+esc(background)+'" alt="">':
  '<div id="review-motion-background" class="fallback-back"></div>';
 const first=(s.media||[]).map(m=>p.assets.find(a=>a.id===m.assetId)).find(a=>a?.type==='image');
 const support=closing&&!s.media?.length&&!chapter.photos?.length?'':'<img id="review-support-image" class="photo" alt="" '+(first?'src="'+url(p,first.id)+'"':'')+' hidden>'+
  '<video id="review-support-video" class="photo" muted playsinline preload="metadata" hidden></video>';
 return '<div class="stage '+(wide?'wide ':'')+(closing?'closing ':'')+'live-stage style-'+esc(p.style||'historic')+'">'+
  backdrop+support+'<div id="review-photo-transition" class="review-photo-transition"></div>'+
  '<div class="headline">'+esc(s.title||p.title)+'</div>'+
  '<div class="presenter-frame frame-'+frame+'" data-presenter-frame style="'+speakerStyle+'">'+
   '<video id="final-review-video" class="speaker live-speaker" data-asset="'+esc(chapter.assetId)+'" playsinline preload="metadata"></video>'+
   '<span class="corner-ball corner-top-left" aria-hidden="true"></span>'+
  '<span class="corner-ball corner-top-right" aria-hidden="true"></span>'+
  '<span class="corner-ball corner-bottom-left" aria-hidden="true"></span>'+
  '<span class="corner-ball corner-bottom-right" aria-hidden="true"></span>'+
  '</div>'+
  (closing?ClosingStamp.stage(s)+'<div class="follow">SÍGUENOS</div>':'')+
  (state.settings.logo?'<img class="logo-moving" src="records://settings/logo" alt="">':'')+
  '<div id="review-fx-overlay" class="review-fx-overlay"></div>'+
  '</div>';
}
async function liveLoadScene(index,offset=0,autoplay=false){
 const chapters=liveChapters(),ch=chapters[index];
 if(!ch||!ch.assetId)return;
 const token=++live.token;
 liveEndMotion();live.lastVisual=null;
 live.changing=true;live.index=index;live.globalTime=ch.start+Math.max(0,Math.min(ch.duration,offset));
 const root=document.getElementById('review-live-stage');
 if(!root)return;
 root.innerHTML=liveStageHTML(ch);
 liveTickLabel();
 const video=liveVideo();
 if(!video)return;
 const scene=liveProject(ch)?.scenes[ch.scene];
 const key=ch.projectId+':'+ch.assetId;
 const overlay=document.getElementById('review-fx-overlay');
 if(overlay&&index>0){
  const type=state.reviewKind==='short'?
   (index===1?state.reviewInfo?.transition?.hookBody:state.reviewInfo?.transition?.bodyClosing):'fade';
  if(type&&type!=='cut'){
   overlay.className='review-fx-overlay fx-'+type;
   overlay.style.animationDuration=(Number(state.reviewInfo?.transition?.duration)||.42)+'s';
   overlay.addEventListener('animationend',()=>{overlay.className='review-fx-overlay'},{once:true});
  }
 }
 const message=document.getElementById('review-live-message');
 if(message)message.textContent='Preparando '+ch.label+'…';
 try{
  const cached=state.previewUrls[key];
  const source=cached||await ensurePreview(ch.projectId,ch.assetId);
  if(token!==live.token||state.page!=='review')return;
  video.src=source;
  video.playbackRate=ch.playbackSpeed||1;
  video.preservesPitch=true;
  video.addEventListener('loadedmetadata',async()=>{
   if(token!==live.token)return;
   try{video.currentTime=liveSourceTime(ch,offset)}catch(_){}
   live.changing=false;
   if(message)message.textContent='Vista previa en tiempo real · sin generar MP4';
   liveUpdateSupport();liveAnimateMotion();
   if(autoplay){try{await video.play();live.playing=true;liveStartMusic();liveBeginMotion()}catch(e){if(message)message.textContent=e.message}}
  },{once:true});
  video.load();
  const tkey=ch.projectId+':'+ch.scene;
  if(ch.photoTimeline)live.timelines[tkey]=ch.photoTimeline;
  if(!live.timelines[tkey])api('media:timeline',{projectId:ch.projectId,scene:ch.scene}).then(data=>{
   live.timelines[tkey]=data;if(token===live.token)liveUpdateSupport();
  }).catch(()=>{});
 }catch(e){
  live.changing=false;live.playing=false;
  if(message)message.textContent='No se pudo reproducir '+ch.label+': '+e.message;
 }
}
function liveUpdateSupport(){
 const ch=liveChapters()[live.index],video=liveVideo();
 if(!ch||!video)return;
 const list=live.timelines[ch.projectId+':'+ch.scene]||[];
 const segment=list.find(x=>video.currentTime>=x.start-.02&&video.currentTime<x.end-.02);
 const photo=document.getElementById('review-support-image'),clip=document.getElementById('review-support-video');
 if(!photo&&!clip)return;
 if(!segment?.assetId){
  if(photo)photo.hidden=true;if(clip){clip.pause();clip.hidden=true}return;
 }
 if(segment.type==='image'){
  if(clip){clip.hidden=true;clip.pause()}
  if(photo){
   if(photo.dataset.asset!==segment.assetId){
    photo.src=ch.photos?.some(b=>b.assetId===segment.assetId)?sectionPhotoURL(state.reviewInfo,segment.assetId):url(liveProject(ch),segment.assetId);photo.dataset.asset=segment.assetId;
    photo.style.transform='';
    const item=VisualDirector.at(ch.motion,video.currentTime,segment.assetId);
    if(live.lastVisual!==segment.assetId)liveTriggerPhotoEffect(item);
    live.lastVisual=segment.assetId;
   }
   photo.hidden=false;
  }
 }else if(segment.type==='video'&&clip){
  if(photo)photo.hidden=true;
  const key=ch.projectId+':'+segment.assetId;
  if(state.previewUrls[key]){
   if(clip.dataset.asset!==segment.assetId){clip.src=state.previewUrls[key];clip.dataset.asset=segment.assetId;clip.load()}
   clip.hidden=false;
   const wanted=(segment.mediaStart||0)+(video.currentTime-segment.start)*(segment.speed||1);
   if(Math.abs(clip.currentTime-wanted)>.45)try{clip.currentTime=wanted}catch(_){}
   clip.playbackRate=Math.max(.0625,Math.min(16,(segment.speed||1)*(ch.playbackSpeed||1)));
   if(!video.paused)clip.play().catch(()=>{});else clip.pause();
  }else{
   clip.hidden=true;
   if(!state.previewPending[key])ensurePreview(ch.projectId,segment.assetId).then(liveUpdateSupport).catch(()=>{});
  }
 }
}
function liveOnTimeUpdate(e){
 if(e.target?.id!=='final-review-video'||live.changing||state.page!=='review')return;
 const ch=liveChapters()[live.index];if(!ch)return;
 const video=e.target;
 // Los fragmentos eliminados nunca aparecen en la reproducción final.
 const ranges=ch.ranges||[];
 const current=ranges.find(r=>video.currentTime>=r.start-.025&&video.currentTime<r.end-.015);
 if(!current){
  const next=ranges.find(r=>r.start>video.currentTime+.01);
  if(next){video.currentTime=next.start;return}
  liveNextScene();return;
 }
 live.globalTime=Math.min(ch.start+ch.duration,ch.start+liveOutputOffset(ch,video.currentTime));
 if(ch.duration>0&&live.globalTime>=ch.start+ch.duration-.045){liveNextScene();return}
 const scene=liveProject(ch)?.scenes[ch.scene];
 video.muted=(scene?.cuts||[]).some(c=>c.mode==='audio'&&video.currentTime>=c.start&&video.currentTime<c.end);
 liveTickLabel();liveUpdateSupport();liveAnimateMotion();liveSyncMusic();
}
function liveNextScene(){
 if(live.changing)return;
 const next=live.index+1;
 if(next>=liveChapters().length){live.playing=false;liveEndMotion();liveVideo()?.pause();live.globalTime=state.reviewInfo?.duration||live.globalTime;liveTickLabel();return}
 const wasPlaying=live.playing;
 liveLoadScene(next,0,wasPlaying);
}
async function liveSeek(seconds,autoplay){
 const duration=state.reviewInfo?.duration||0;
 live.globalTime=Math.min(duration,Math.max(0,Number(seconds)||0));
 const idx=liveFindChapter(live.globalTime);
 const ch=liveChapters()[idx];
 if(!ch)return;
 if(idx!==live.index||!liveVideo())await liveLoadScene(idx,live.globalTime-ch.start,autoplay);
 else{
  const video=liveVideo(),offset=Math.max(0,live.globalTime-ch.start);
  video.currentTime=liveSourceTime(ch,offset);
  if(autoplay){await video.play();live.playing=true;liveStartMusic();liveBeginMotion()}
  liveTickLabel();liveUpdateSupport();liveAnimateMotion();liveSyncMusic(true);
 }
}
async function liveStart(){
 const ch=liveChapters()[live.index];
 if(!ch){await liveSeek(0,true);return}
 const v=liveVideo();if(!v){await liveSeek(live.globalTime,true);return}
 try{await v.play();live.playing=true;liveStartMusic();liveBeginMotion()}catch(e){notice('Reproducción: '+e.message,true)}
}
function livePause(){live.playing=false;liveEndMotion();liveVideo()?.pause();document.getElementById('review-support-video')?.pause();liveMusic()?.pause()}
function liveStop(){livePause();liveSeek(0,false);const music=liveMusic();if(music)music.currentTime=0}
async function livePrepare(){
 ++live.token;livePause();live.index=-1;live.globalTime=0;live.projects={};live.timelines={};
 const chapters=liveChapters();
 for(const ch of chapters){
  if(!ch.projectId||live.projects[ch.projectId])continue;
  live.projects[ch.projectId]=state.project?.id===ch.projectId?state.project:
   await api('projects:get',{id:ch.projectId});
 }
 if(state.page==='review'){liveSetupMusic();if(chapters.some(c=>c.assetId))await liveSeek(0,false)}
}
document.addEventListener('timeupdate',liveOnTimeUpdate,true);
document.addEventListener('ended',e=>{if(e.target?.id==='final-review-video')liveNextScene()},true);
