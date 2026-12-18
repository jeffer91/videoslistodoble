(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.DirectSequence=factory();})(typeof window!=='undefined'?window:globalThis,function(){
 const steps=['limpiar','imagenes','extras'];
 // Corte: se limpian todas las partes. Edición: después se revisan una a una las imágenes y los extras.
 const phases={corte:['limpiar'],edicion:['imagenes','extras']};
 const stepsOf=phase=>phases[phase]||steps;
 const phaseOf=step=>step==='limpiar'?'corte':'edicion';
 const done=(s,phase)=>Boolean(s?.take&&stepsOf(phase).every(k=>s.steps?.[k]));
 /** Primera parte pendiente de la fase. En Edición, una parte sin corte terminado también detiene el avance. */
 const pending=(s,phase)=>phase==='edicion'?!done(s):!done(s,phase);
 const frontier=(list,phase='corte')=>{const i=list.findIndex(s=>pending(s,phase));return i<0?list.length-1:i;};
 const allowed=(list,id,phase='corte')=>{const i=list.findIndex(s=>s.id===id);return i>=0&&i<=frontier(list,phase);};
 const nextStep=(s,phase)=>stepsOf(phase).find(k=>!s?.steps?.[k])||stepsOf(phase).at(-1);
 const stepAllowed=(s,k)=>steps.includes(k)&&steps.slice(0,steps.indexOf(k)).every(x=>s?.steps?.[x]);
 function current(list,id,phase='corte'){return allowed(list,id,phase)?list.find(s=>s.id===id):list[frontier(list,phase)]||null;}
 /** Adónde ir tras aprobar: el paso que falta, la parte siguiente o la misma si la fase terminó. */
 function after(list,id,phase='corte'){const s=current(list,id,phase);if(!s)return null;if(!done(s,phase))return {id:s.id,step:nextStep(s,phase)};const n=list[frontier(list,phase)];return pending(n,phase)?{id:n.id,step:nextStep(n,phase)}:{id:s.id,step:stepsOf(phase).at(-1)};}
 const finished=(list,phase)=>list.length>0&&list.every(s=>done(s,phase));
 return {steps,phases,stepsOf,phaseOf,done,frontier,allowed,nextStep,stepAllowed,current,after,finished};
});
