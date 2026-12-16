(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.DirectSequence=factory();})(typeof window!=='undefined'?window:globalThis,function(){
 const steps=['limpiar','imagenes','extras'];
 const done=s=>Boolean(s?.take&&steps.every(k=>s.steps?.[k]));
 const frontier=list=>{const i=list.findIndex(s=>!done(s));return i<0?list.length-1:i;};
 const allowed=(list,id)=>{const i=list.findIndex(s=>s.id===id);return i>=0&&i<=frontier(list);};
 const nextStep=s=>steps.find(k=>!s?.steps?.[k])||'extras';
 const stepAllowed=(s,k)=>steps.includes(k)&&steps.slice(0,steps.indexOf(k)).every(x=>s?.steps?.[x]);
 function current(list,id){return allowed(list,id)?list.find(s=>s.id===id):list[frontier(list)]||null;}
 function after(list,id){const s=current(list,id);if(!s)return null;if(!done(s))return {id:s.id,step:nextStep(s)};const i=list.findIndex(x=>x.id===s.id),n=list[i+1];return n&&allowed(list,n.id)?{id:n.id,step:nextStep(n)}:{id:s.id,step:'extras'};}
 return {steps,done,frontier,allowed,nextStep,stepAllowed,current,after};
});
