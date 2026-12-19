'use strict';
// One beat clock drives notation, both instruments, seeking and practice loops.
(() => {
const get=id=>document.getElementById(id);
const slug=document.body.dataset.score;
const example=GuitarExamples.find(e=>e.slug===slug);
const doc=example.sheet;
const layout=GuitarGuide.arrange(example);
const {bars,lead}=layout;
const spb=60/Number(doc.tempo),last=layout.beats*spb;
get('seek').max=last;
document.querySelectorAll('.scrollrow').forEach((holder,i)=>{
 const ids=bars.slice(i*2,i*2+2).map(bar=>bar.index);
 holder.innerHTML=GuitarGuide.row(layout,ids);
});
if(location.hash==='#home'){
 const back=document.querySelector('.return');
 back.href=back.href.split('#')[0];
 back.setAttribute('aria-label','返回全部曲谱');
 back.title='返回全部曲谱';
}
// This deferred script paints and binds the score before the audio scripts.
const audioReady=new Promise(resolve=>{
 document.addEventListener('DOMContentLoaded',()=>{
  if(typeof GuitarSound==='undefined' || typeof GuitarPerformance==='undefined' || typeof GuitarPlayer==='undefined'){
   resolve(null);
   return;
  }
  const instruments=GuitarPerformance.instruments({base:'../'});
  instruments.warm(true);
  resolve(instruments);
 },{once:true});
});
const rows=[...document.querySelectorAll('.system')];
const byKind=['chord','vocal','fret','beatpoint'].map(k=>[...document.querySelectorAll('g.'+k)]);
const cues=[{id:'first',beat:0},{id:'verse',beat:lead[0].beat},
 {id:'chorus',beat:example.cues.chorus},{id:'lastLine',beat:example.cues.lastLine}];
const vols={g:100,p:80},enabled={g:true,p:true};
let ctx,mix,timer,seq=0,frame=0,startSec=0,clock=0,rate=1,running=false,pending=false,loop=null,activeRow=-1,prevBar=-1,prevText='',dismiss,holdScroll=0;
const symbol=id=>'<svg class="icon" aria-hidden="true"><use href="#ic-'+id+'"></use></svg>';
const time=s=>Math.floor(s/60)+':'+('0'+Math.floor(s%60)).slice(-2);
function msg(v,duration=2300){clearTimeout(dismiss);const box=get('notice');box.textContent=v;box.classList.add('on');dismiss=setTimeout(()=>box.classList.remove('on'),duration)}
function lastBefore(a,v,fetch){
 let lo=0,hi=a.length;
 while(lo<hi){const mi=(lo+hi)>>>1;if(fetch(a[mi])<=v+1e-5)lo=mi+1;else hi=mi}
 return a[Math.max(0,lo-1)]
}
function at(){
 if(!running)return startSec;
 const raw=startSec+Math.max(0,ctx.currentTime-clock)*rate;
 return Math.max(0,Math.min(last,GuitarPlayer.wrapBeat(raw,loop)));
}
function paintRange(e){e.style.setProperty('--val',(Number(e.value)/Number(e.max)*100)+'%')}
function safeTop(){return get('top').offsetHeight+13}
const motion=window.matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth';
function moveRow(k,xx,changed,center){
 const svg=rows[k],row=svg.parentElement;
 const before=row.getBoundingClientRect(),ys=before.top;
 const top=safeTop(),btm=window.innerHeight-get('deck').offsetHeight-12;
 if((changed||center)&&(ys<top-6||before.bottom>btm+2)&&performance.now()>holdScroll){
  const room=Math.max(0,btm-top-before.height);
  const outside=ys>=btm-10||before.bottom<=top+10;
  window.scrollBy({top:ys-top-Math.min(room*.22,95),behavior:center||outside?'instant':motion});
 }
 if(row.scrollWidth>row.clientWidth+8&&performance.now()>holdScroll){
  const pt=xx/1080*svg.getBoundingClientRect().width+parseFloat(getComputedStyle(row).paddingLeft);
  const left=Math.max(0,Math.min(row.scrollWidth-row.clientWidth,pt-row.clientWidth*.57));
  if(Math.abs(row.scrollLeft-left)>.56)row.scrollLeft=left;
 }
}
function show(sec,focus=false,cursor=true){
 get('seek').value=String(sec);paintRange(get('seek'));
 const stamp=time(sec);if(stamp!==get('now').textContent)get('now').textContent=stamp;
 const b=sec/spb;
 const bar=lastBefore(bars,b,v=>v.beat);
 const chord=bar.cells[0];
 const hint=lastBefore(lead,b,v=>v.beat);
 const text=hint && hint.beat<=b && b<hint.beat+hint.duration?hint.syllable:'';
 const id=bar.index;
 if(id!==prevBar||text!==prevText){
   const closing=id===bars.length-1 && chord.action.gentle;
   const section=closing?'收尾':layout.sections[bar.section];
   get('patternName').textContent=closing?'轻扫收尾':
     bar.items.some(item=>item.tab) ? (bar.cells.some(c=>GuitarTab.isStrum(c.action.symbol))?'指弹与扫弦':'指弹') :
     bar.pattern.title;
   get('pos').textContent=section+' '+String(id+1).padStart(2,'0')+(text?' · '+text:'');
   prevBar=id;prevText=text;
 }
 if(get('name').textContent!==chord.name)get('name').textContent=chord.name;
 const k=rows.findLastIndex(el=>Number(el.dataset.start)<=b+.0001);
 const row=rows[Math.max(0,k)],diff=k!==activeRow;
 if(diff&&activeRow>=0)rows[activeRow].querySelector('.cursor').setAttribute('visibility','hidden');
 const x0=+row.dataset.start,x1=+row.dataset.stop;
 let xx=51+1015*(Math.max(0,Math.min(x1-x0-.125,b-x0))+.125)/(x1-x0);
 const cur=row.querySelector('.cursor');
 cur.setAttribute('transform','translate('+xx.toFixed(2)+',0)');
 cur.setAttribute('visibility',cursor?'visible':'hidden');
 for(const list of byKind){
   const node=cursor?lastBefore(list,b,el=>+el.dataset.at):null;
   if(node!==list.prev){
    list.prev?.classList.remove('live');node?.classList.add('live');list.prev=node;
   }
 }
 for(const c of cues){
   const sel=c===lastBefore(cues,b,item=>item.beat);
   if(get(c.id).getAttribute('aria-pressed')!==String(sel))get(c.id).setAttribute('aria-pressed',String(sel));
 }
 if(focus||running)moveRow(k,xx,diff,focus);
 activeRow=k;
}
function label(){
 const pl=get('play');pl.innerHTML=symbol(pending?'loading':running?'pause':'play');
 pl.title=pending?'取消加载':running?'暂停':'播放';
 pl.setAttribute('aria-label',pl.title);
 pl.setAttribute('aria-pressed',String(running||pending))
}
function volume(tag){
 const pick=tag==='p',name=pick?'钢琴主唱':'吉他';
 const el=get('mix'+tag),sl=get('vol'+tag),value=enabled[tag]?vols[tag]:0;
 el.setAttribute('aria-pressed',String(enabled[tag]));
 el.title=(enabled[tag]?'静音':'开启')+name;
 el.parentNode.classList.toggle('off',!enabled[tag]);
 sl.setAttribute('aria-valuetext',sl.value+'%');
 sl.title=name+' '+sl.value+'%';paintRange(sl);
 if(!mix)return;
 if(pick)GuitarSound.setPianoVolume(mix.p,value);
 else mix.g.gain.setTargetAtTime(value/100,ctx.currentTime,.012);
}
function silence(){
 clearInterval(timer);cancelAnimationFrame(frame);
 running=false;pending=false;seq++;
 if(ctx){
  if(mix)GuitarSound.close(ctx);
  else ctx.close().catch(()=>{});
 }
 ctx=mix=null;
}
function stop(end=false){
 startSec=end?0:at();silence();label();show(startSec,false,!end);
}
async function go(target,focus=true){
 if(!Number.isFinite(target))target=0;
 if(!enabled.g && !enabled.p){msg('请开启吉他或主唱。');return}
 if(loop && (target<loop.start-.002 || target>=loop.end))clearLoop();
 silence();startSec=target>=last-.015?0:Math.max(0,target);
 pending=true;label();holdScroll=0;show(startSec,focus);
 const run=seq;
 try{
   const ac=new (window.AudioContext || window.webkitAudioContext)();
   ctx=ac;
   // Resume inside the user gesture, even when the first tap beats the download.
   const load=async kind=>{
     const instruments=await audioReady;
     if(seq!==run)return null;
     if(!instruments)throw new Error('音频组件未能加载');
     return instruments.load(kind,ac);
   };
   const [samples,piano]=await Promise.all([load('guitar'),load('piano'),ac.resume()]);
   if(seq!==run)return;
   const graph=GuitarSound.graph(ac);
   mix={g:ac.createGain(),p:ac.createGain()};
   mix.g.gain.value=enabled.g?vols.g/100:0;
   mix.p.gain.value=GuitarSound.pianoGain(enabled.p?vols.p:0);
   mix.g.connect(graph.guitar);mix.p.connect(graph.piano);
   const range=loop && {start:loop.start/spb,end:loop.end/spb};
   const offset=startSec/spb,period=spb/rate;
   const voices=GuitarPerformance.voices(ac,{
     graph:{guitar:mix.g},samples,piano,spb:period,clock:()=>clock-offset*period,
     scoreEnd:layout.beats,range,left:range?.start??offset,right:range?.end??Infinity
   });
   const audio=layout.audio(Number(doc.tempo)*rate);
   voices.guitar(audio);
   voices.melody(audio,GuitarSound.voicedPhrases(lead),mix.p,0,()=>enabled.p);
   const upcoming=voices.queue.sort((a,b)=>a.beat-b.beat);
   const dispatch=GuitarPlayer.scheduler(upcoming,offset,range);
   const ahead=GuitarPlayer.lookahead(period);
   clock=ac.currentTime+.1;
   function schedule(){
     const beat=offset+(ac.currentTime-clock)/period;
     if(dispatch(beat-.035/period,beat+ahead/period,
       (voice,time,skip)=>voice.startVoice(time,skip)))clearInterval(timer);
   }
   function animate(){
     if(!running || run!==seq)return;
     const sec=at();
     if(!range && sec>=last-.001 && ac.currentTime>voices.ringingUntil+graph.tail){
       stop(true);return;
     }
     show(sec);frame=requestAnimationFrame(animate);
   }
   timer=setInterval(schedule,100);schedule();
   pending=false;running=true;label();animate();
 }catch(err){
   if(seq!==run)return;
   silence();label();msg('暂时无法播放，请重试。',4500);
   console.error(err.message);
 }
}
function toggle(){
 if(running||pending)stop();
 else go(!enabled.g && !loop && startSec===0?lead[0].beat*spb:startSec);
}
function clearLoop(){loop=null;get('loop').setAttribute('aria-pressed','false');get('loop').title='循环当前小节'}
function offset(q){
 const beat=at()/spb;
 const b=lastBefore(bars,beat,v=>v.beat),idx=Math.max(0,Math.min(bars.length-1,b.index+q));
 if(loop)clearLoop();go(bars[idx].beat*spb)
}
for(const tag of ['g','p']){
 const el=get('mix'+tag),sl=get('vol'+tag);
 el.onclick=()=>{
   enabled[tag]=!enabled[tag];
   if(enabled[tag]&&!vols[tag]){vols[tag]=tag==='p'?80:100;sl.value=vols[tag]}
   volume(tag);
 };
 sl.oninput=()=>{vols[tag]=Number(sl.value);enabled[tag]=vols[tag]>0;volume(tag)};
 volume(tag);
}
for(const c of cues)get(c.id).onclick=()=>{
 clearLoop();
 if(c.id==='verse' && !enabled.p)get('mixp').click();
 go(c.beat*spb);
};
get('play').onclick=toggle;
get('back').onclick=()=>offset(-1);get('next').onclick=()=>offset(1);
get('rate').onclick=()=>{
 const a=at(),on=running||pending;
 rate=rate===1 ? .8 : 1;
 get('rate').querySelector('span').textContent=rate===1?'原速':'0.8×';
 get('rate').setAttribute('aria-pressed',String(rate!==1));get('rate').title=rate===1?'切换至 0.8 倍速':'回到原速';
 if(on)go(a,false);
 msg((rate===1?'原速':'慢练')+' · '+Number((doc.tempo*rate).toFixed(1))+' BPM',1450)
};
get('loop').onclick=()=>{
 const s=at(),on=running||pending;
 if(loop){clearLoop();if(on)go(s,false);return}
 const bar=lastBefore(bars,s/spb,b=>b.beat);
 loop={start:bar.beat*spb,end:Math.min(last,(bar.beat+bar.duration)*spb)};
 get('loop').setAttribute('aria-pressed','true');get('loop').title='退出循环';
 msg('循环第 '+(bar.index+1)+' 小节',1550);
 go(s>=loop.end-.08?loop.start:s);
};
let scrub=false,resume=false;
get('seek').addEventListener('input',e=>{
 const q=Number(e.target.value);
 if(!scrub){resume=running||pending;scrub=true;silence();clearLoop();label()}
 startSec=q;show(startSec,false)
});
get('seek').addEventListener('change',e=>{scrub=false;startSec=Number(e.target.value);if(resume)go(startSec);else show(startSec,true);resume=false});
for(const row of rows){
 row.addEventListener('click',e=>{const cell=e.target.closest('g.hit');if(cell)go(Number(cell.dataset.at)*spb,false)});
}
for(const ev of ['wheel','touchmove'])window.addEventListener(ev,()=>{holdScroll=performance.now()+3300},{passive:true});
get('info').onclick=()=>get('sheetHelp').showModal();
get('dismiss').onclick=()=>get('sheetHelp').close();
get('navprint').onclick=()=>{if(running||pending)stop();window.print()};
get('sizeGuide').onclick=function(){
 const sheet=document.querySelector('.guide-main'),top=safeTop(),bottom=innerHeight-get('deck').offsetHeight;
 const current=rows[activeRow];
 const visible=row=>{const box=row.getBoundingClientRect();return box.top<bottom-15&&box.bottom>top+15};
 const anchor=(running||pending)&&current&&visible(current)?current:rows.find(visible);
 const y=anchor?.getBoundingClientRect().top;
 const magnified=sheet.classList.toggle('larger');
 this.setAttribute('aria-pressed',String(magnified));
 this.textContent=magnified?'整行':'放大';
 this.title=magnified?'显示完整一行':'放大谱面';
 this.setAttribute('aria-label',this.title);
 if(anchor){
  window.scrollBy({top:anchor.getBoundingClientRect().top-y,behavior:'instant'});
  if(magnified&&anchor===current&&current.querySelector('.cursor').getAttribute('visibility')==='visible'){
    const pt=current.querySelector('.cursor').getCTM().e;
    current.parentElement.scrollLeft=pt-current.parentElement.clientWidth*.5;
  }
 }
};
get('edit').onclick=()=>{if(running||pending)stop()};
get('down').onclick=()=>{
  const ref=URL.createObjectURL(new Blob([JSON.stringify(doc,null,2)],{type:'application/json'}));
  const a=document.createElement('a');a.href=ref;a.download=doc.title+'.json';document.body.appendChild(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(ref),1e4);
  msg('在网站的「自编曲谱」里选择「导入备份」即可使用。',3700)
};
window.addEventListener('pagehide',()=>{if(running||pending)stop()});
document.addEventListener('keydown',e=>{
 if(get('sheetHelp').open||e.metaKey||e.ctrlKey||e.altKey||e.repeat||e.target.closest('input,textarea,select'))return;
 if(e.code==='Space'&&!e.target.closest('button,a')){e.preventDefault();toggle()}
 if(e.code==='ArrowLeft'||e.code==='ArrowRight'){e.preventDefault();offset(e.code==='ArrowLeft'?-1:1)}
});
function fit(){
 document.documentElement.style.setProperty('--bot',get('deck').offsetHeight+'px');
}
window.addEventListener('resize',fit);
document.fonts.ready.then(fit);
fit();label();get('duration').textContent=time(last);
if(location.hash==='#voice')startSec=lead[0].beat*spb;
show(startSec,!!startSec,!!startSec);
})();
