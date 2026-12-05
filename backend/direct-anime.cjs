'use strict';
// Original motion graphics for section cards. No external assets or fonts.
const STYLES=['electric','manga','epic','neon'];
const NAMES={auto:'Automático · alternar estilos',electric:'Energía eléctrica',manga:'Impacto manga',epic:'Épico cinematográfico',neon:'Neón juvenil'};
const PALETTES={
 electric:{ink:'#06182e',a:'#25e5e8',b:'#2be2a5',gold:'#ffe09a',angle:-1},
 manga:{ink:'#10131b',a:'#f8f4df',b:'#f5c746',gold:'#ffe477',angle:1},
 epic:{ink:'#061d20',a:'#d7b15c',b:'#36d69a',gold:'#ffe8a8',angle:-1},
 neon:{ink:'#180d32',a:'#be8bff',b:'#37e9ff',gold:'#ffe1a3',angle:1}
};
function settings(t={}){
 const n=Number(t.cardIntensity??75);
 return {style:['auto',...STYLES].includes(t.cardStyle)?t.cardStyle:'auto',intensity:Number.isFinite(n)?Math.max(0,Math.min(100,Math.round(n))):75,photo:t.cardPhoto!==false};
}
function resolve(project,section){
 const cfg=settings(project.settings?.transitions);
 const main=(project.sections||[]).filter(s=>!s.intro&&!(s.part?.index>0));
 const idx=Math.max(0,main.findIndex(s=>s.id===section.id||(section.part?.group&&s.part?.group===section.part.group)));
 return {...cfg,style:cfg.style==='auto'?STYLES[idx%STYLES.length]:cfg.style};
}
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
// Conservative glyph width estimate, including broad uppercase letters.
const units=s=>Array.from(s).reduce((n,c)=>n+(/[MW@%]/.test(c)?1.05:/[IÍ1|!.,:; ]/.test(c)?.42:.79),0);
function layoutTitle(value){
 const words=String(value||'SECCIÓN').trim().toLocaleUpperCase('es').split(/\s+/).filter(Boolean);
 for(let size=150;size>=38;size-=2){
  const lines=[];let line='',ok=true;
  for(const word of words){
   if(units(word)*size>1470){ok=false;break;}
   const next=line?line+' '+word:word;
   if(units(next)*size>1470){lines.push(line);line=word;}else line=next;
  }
  if(line)lines.push(line);
  if(ok&&lines.length<=4&&(lines.length-1)*size*1.1+size<=520)return {lines,size};
 }
 // Preserve long unbroken strings instead of truncating.
 const chars=Array.from(words.join(' ')),lines=[];
 while(chars.length)lines.push(chars.splice(0,46).join(''));
 return {lines,size:Math.min(38,Math.floor(490/Math.max(1,lines.length)))};
}
function rng(seed){let x=17;for(const c of seed)x=(Math.imul(x,31)+c.charCodeAt(0))>>>0;return ()=>((x=(Math.imul(x,1664525)+1013904223)>>>0)/4294967296);}
function svg({label,title,style='electric',intensity=75}){
 const p=PALETTES[style]||PALETTES.electric,q=Math.max(0,Math.min(1,intensity/100)),rand=rng(style+'|'+label);
 const number=String(label).match(/\d+/)?.[0]||'01';
 const {lines,size}=layoutTitle(title);
 const firstY=565-(lines.length-1)*size*.55;
 const parts=['<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="1080" viewBox="0 0 1920 1080"><defs>',
 '<linearGradient id="shade"><stop stop-color="'+p.ink+'" stop-opacity=".91"/><stop offset=".64" stop-color="'+p.ink+'" stop-opacity=".65"/><stop offset="1" stop-color="'+p.ink+'" stop-opacity=".08"/></linearGradient>',
 '<linearGradient id="energy" x1="0%" y1="100%" x2="100%" y2="0%"><stop stop-color="'+p.b+'"/><stop offset="1" stop-color="'+p.a+'"/></linearGradient>',
 '<radialGradient id="glow"><stop stop-color="'+p.a+'" stop-opacity="'+(.16*q).toFixed(3)+'"/><stop offset="1" stop-color="'+p.a+'" stop-opacity="0"/></radialGradient>',
 '</defs><rect width="1920" height="1080" fill="url(#shade)"/><ellipse cx="1550" cy="350" rx="850" ry="660" fill="url(#glow)"/>',
 '<path d="M0 820L580 0H680L0 970Z" fill="'+p.b+'" opacity="'+(.12*q).toFixed(3)+'"/>',
 '<path d="M1390 1080L1920 255V320L1460 1080Z" fill="url(#energy)" opacity="'+(.45+.48*q).toFixed(3)+'"/>',
 '<path d="M1505 1080L1920 430V452L1525 1080Z" fill="'+p.gold+'"/>',
 '<path d="M0 1000H650L620 1034H0Z" fill="'+p.b+'"/><path d="M665 1000H805L775 1034H637Z" fill="'+p.gold+'"/>',
 '<text x="1810" y="820" text-anchor="end" font-family="Arial,sans-serif" font-size="590" font-style="italic" font-weight="900" fill="none" stroke="'+p.a+'" stroke-width="3" opacity="'+(.08+.13*q).toFixed(3)+'">'+esc(number)+'</text>'];
 const count=Math.round(28*q);
 for(let i=0;i<count;i++){
  const x=Math.round(rand()*2180-130),y=Math.round(rand()*1080),length=40+rand()*220;
  if(style==='manga')parts.push('<path d="M'+x+' '+y+'l'+(-length*.65)+' '+length+'" stroke="'+p.a+'" stroke-width="'+(1+rand()*7).toFixed(1)+'" opacity="'+(.08+rand()*.27).toFixed(2)+'"/>');
  else if(style==='epic')parts.push('<circle cx="'+x+'" cy="'+y+'" r="'+(2+rand()*4).toFixed(1)+'" fill="'+p.gold+'" opacity="'+(.22+rand()*.43).toFixed(2)+'"/>');
  else parts.push('<path d="M'+x+' '+y+'l'+(length*.7)+' '+(-length)+'" stroke="'+p.a+'" stroke-width="'+(1+rand()*4).toFixed(1)+'" opacity="'+(.08+rand()*.27).toFixed(2)+'"/>');
 }
 if(style==='manga')for(let row=0;row<9;row++)for(let col=0;col<12;col++)parts.push('<circle cx="'+(1440+col*34)+'" cy="'+(55+row*34)+'" r="'+(2+row*.75).toFixed(1)+'" fill="'+p.a+'" opacity="'+(.14*q).toFixed(2)+'"/>');
 if(style==='electric')parts.push('<path d="M1300 50L1480 190 1420 250 1670 385 1580 460 1830 585" fill="none" stroke="'+p.a+'" stroke-width="8" opacity="'+(.58*q).toFixed(2)+'"/>');
 if(style==='epic')parts.push('<ellipse cx="1450" cy="850" rx="560" ry="180" fill="none" stroke="'+p.gold+'" stroke-width="3" opacity="'+(.25*q).toFixed(2)+'"/>');
 if(style==='neon')parts.push('<path d="M1260 120H1680L1800 0M1400 170H1760L1920 10" fill="none" stroke="'+p.b+'" stroke-width="5" opacity="'+(.42*q).toFixed(2)+'"/>');
 parts.push('<circle cx="105" cy="85" r="38" fill="'+p.ink+'" stroke="'+p.gold+'" stroke-width="4"/><text x="105" y="100" text-anchor="middle" font-family="Arial,sans-serif" font-size="43" font-weight="900" fill="'+p.gold+'">11</text><text x="160" y="99" font-family="Arial,sans-serif" font-weight="800" font-size="33" letter-spacing="6" fill="#ffffff">RÉCORDS</text>');
 const tagY=Math.max(165,firstY-size-115);
 parts.push('<path d="M145 '+tagY+'H590L560 '+(tagY+62)+'H115Z" fill="url(#energy)"/>','<text x="158" y="'+(tagY+42)+'" font-family="Arial,sans-serif" font-weight="900" font-size="32" letter-spacing="5" fill="'+p.ink+'">'+esc(String(label).toUpperCase())+'</text>');
 // A subtle asymmetric dark ribbon rather than a rectangular frame.
 const bottom=firstY+(lines.length-1)*size*1.1+65;
 parts.push('<path d="M110 '+(firstY-size-24)+'L1710 '+(firstY-size-58)+'L1600 '+bottom+'L65 '+(bottom+35)+'Z" fill="'+p.ink+'" opacity=".38"/>');
 lines.forEach((line,i)=>{
  const y=firstY+i*size*1.1,x=145+i*4,fill=i===lines.length-1&&lines.length>1?p.gold:'#ffffff';
  parts.push('<text x="'+x+'" y="'+y+'" font-family="Arial Black,Segoe UI,Arial,sans-serif" font-weight="900" font-style="italic" font-size="'+size+'" fill="'+fill+'" stroke="'+p.ink+'" stroke-width="5" stroke-linejoin="round" paint-order="stroke">'+esc(line)+'</text>');
 });
 parts.push('<path d="M145 '+(bottom+8)+'L1130 '+(bottom-8)+'L1080 '+(bottom+5)+'L135 '+(bottom+25)+'Z" fill="url(#energy)"/></svg>');
 return parts.join('');
}
function motion(style,intensity,d){
 const q=Math.max(0,Math.min(1,intensity/100)),p=PALETTES[style]||PALETTES.electric;
 const distance=Math.round(30+190*q),direction=p.angle;
 const x='if(lt(t,0.18),'+direction*distance+',if(lt(t,0.82),'+direction*distance+'*pow(1-(t-0.18)/0.64,3),0))';
 const y=style==='manga'?'if(lt(t,0.82),'+Math.round(45*q)+'*pow(max(0,1-t/0.82),2),0)':'0';
 const span=Math.max(.7,Math.min(1.5,d*.35));
 return {x,y,sweep:'-700+(W+1400)*max(0,t-'+Math.max(.65,d-span).toFixed(3)+')/'+span.toFixed(3),zoom:(.015+.035*q).toFixed(3)};
}
module.exports={STYLES,NAMES,settings,resolve,layoutTitle,svg,motion};
