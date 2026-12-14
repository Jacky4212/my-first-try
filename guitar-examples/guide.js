'use strict';
// Keep the playhead, vocal notation and string hits on the same beat clock
// at both speeds. The vocal line is a reading aid, with no audio channel.
(() => {
const get=id=>document.getElementById(id);
const slug=document.body.dataset.score;
const doc=GuitarExamples.find(example=>example.slug===slug).sheet;
const layout=JSON.parse(get('coordinates').textContent);
const rows=[...document.querySelectorAll('.system')];
const byKind=['chord','vocal','fret','beatpoint'].map(k=>[...document.querySelectorAll('g.'+k)].sort((a,b)=>+a.dataset.at-+b.dataset.at));
const cues=[{id:'verse',beat:1.5},{id:'chorus',beat:32.75},{id:'lastLine',beat:61},{id:'first',beat:0}];
const spb=60/Number(doc.tempo),last=59.15,bars=layout.bars;
const lead=layout.lead;
const loopCache=new Map(),buffers=new Map(),vols={g:1},enabled={g:true};
let ctx,mix,voices=[],seq=0,frame=0,startSec=0,clock=0,rate=1,running=false,pending=false,loop=null,activeRow=-1,prevBar=-1,prevText='',dismiss,holdScroll=0;
const symbol=id=>'<svg class="icon" aria-hidden="true"><use href="#ic-'+id+'"></use></svg>';
const time=s=>Math.floor(s/60)+':'+('0'+Math.floor(s%60)).slice(-2);
function msg(v,duration=2300){clearTimeout(dismiss);const box=get('notice');box.textContent=v;box.classList.add('on');dismiss=setTimeout(()=>box.classList.remove('on'),duration)}
function lastBefore(a,v,fetch){
 let lo=0,hi=a.length;
 while(lo<hi){const mi=(lo+hi)>>>1;if(fetch(a[mi])<=v+1e-5)lo=mi+1;else hi=mi}
 return a[Math.max(0,lo-1)]
}
function at(){return Math.max(0,Math.min(last,startSec+(running?Math.max(0,ctx.currentTime-clock)*rate:0)))}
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
 const chord=lastBefore(bar.changes,b,v=>v.beat);
 const hint=lastBefore(lead,b,v=>v.beat);
 const text=hint&&hint.beat<=b&&b<hint.beat+hint.duration?hint.syllable:'';
 const marker=(bar.id?bar.id===17?'收束':b>=32.75?'副歌':'主歌':'引入')+' '+String(bar.id+1).padStart(2,'0');
 if(bar.id!==prevBar||text!==prevText){
   get('patternName').textContent=bar.id===0?'下扫一次':bar.id===17?'下扫收尾':bar.id<9?'低 3 2 1 × 2':'下－下下上';
   get('pos').textContent=marker+(text?' · '+text:'');
   get('pos').classList.toggle('isWarn',!!(text&&hint.approx));
   prevBar=bar.id;prevText=text;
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
   const sel=c.id==='lastLine'?b>=61:c.id==='chorus'?b>=32.75&&b<61:c.id==='verse'?b>=1.5&&b<32.75:b<1.5;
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
 const name='吉他',el=get('mix'+tag),sl=get('vol'+tag);
 el.setAttribute('aria-pressed',String(enabled[tag]));
 el.title=(enabled[tag]?'静音':'开启')+name;
 el.parentNode.classList.toggle('off',!enabled[tag]);
 sl.setAttribute('aria-valuetext',String(+sl.value)+'%');
 sl.title=name+' '+sl.value+'%';paintRange(sl);
 if(ctx&&mix){const g=mix[tag].gain;g.cancelScheduledValues(ctx.currentTime);g.setTargetAtTime(enabled[tag]?vols[tag]:0,ctx.currentTime,.012)}
}
function channel(){
 if(ctx)return;
 ctx=new AudioContext();mix={};
 const gain=ctx.createGain();gain.gain.value=enabled.g?vols.g:0;gain.connect(ctx.destination);mix.g=gain
}
function load(tag,ratio){
 const key=tag+(ratio===1?'1':'8');
 if(!buffers.has(key)){
   const file=slug+(ratio===1?'':'-slow')+'.mp3?v=20261214p';
   const wait=fetch(file,{cache:'force-cache'}).then(response=>{
     if(!response.ok)throw new Error('Audio HTTP '+response.status);
     return response.arrayBuffer();
   }).then(bytes=>ctx.decodeAudioData(bytes)).catch(error=>{
     buffers.delete(key);
     throw error;
   });
   buffers.set(key,wait)
 }
 return buffers.get(key)
}
function silence(){
 if(ctx)for(const {src,gain} of voices){
    const now=ctx.currentTime;
    try{gain.gain.cancelScheduledValues(now);gain.gain.setTargetAtTime(0,now,.005);src.stop(now+.028)}catch{}
 }
 voices=[];running=false;pending=false;seq++;
 cancelAnimationFrame(frame);
}
function stop(end=false){
 startSec=end?0:at();silence();label();show(startSec,false,!end);
}
function animate(){
 if(!running)return;
 let sec=at();
 if(loop&&sec>=loop.end){
   const d=loop.end-loop.start;
   startSec=loop.start+(sec-loop.start)%d;clock=ctx.currentTime;sec=startSec;
 }else if(!loop&&sec>=last-.003){stop(true);return}
 show(sec,false);frame=requestAnimationFrame(animate)
}
function loopClip(buf,tag,m,range){
 const key=tag+'|'+m+'|'+range.start;
 if(loopCache.has(key))return loopCache.get(key);
 const sr=buf.sampleRate,first=Math.round(range.start*sr/m),last=Math.round(range.end*sr/m);
 const N=last-first,sub=ctx.createBuffer(buf.numberOfChannels,N,sr);
 for(let ch=0;ch<buf.numberOfChannels;ch++){
  const a=sub.getChannelData(ch);a.set(buf.getChannelData(ch).subarray(first,last));
  const fade=Math.min(Math.floor(.009*sr),Math.floor(N/5));
  for(let i=0;i<fade;i++){const k=i/fade,shape=k*k*(3-2*k);a[i]*=shape;a[N-i-1]*=shape}
 }
 if(loopCache.size>=6)loopCache.delete(loopCache.keys().next().value);
 loopCache.set(key,sub);return sub
}
async function go(target,focus=true){
 if(!Number.isFinite(target))target=0;
 if(!enabled.g){msg('吉他已静音，点击吉他可恢复声音。');return}
 if(loop&&(target<loop.start-.002||target>=loop.end))clearLoop();
 silence();startSec=target>=last-.015?0:Math.max(0,target);
 pending=true;label();holdScroll=0;show(startSec,focus);
 const run=seq;
 try{
   channel();const m=rate;const [sound]=await Promise.all([load('g',m),ctx.resume()]);
   if(seq!==run)return;
   clock=ctx.currentTime+.035;
   {const tag='g';
     const src=ctx.createBufferSource(),gain=ctx.createGain();
     src.buffer=loop?loopClip(sound,tag,m,loop):sound;
     if(loop){src.loop=true;src.loopStart=0;src.loopEnd=src.buffer.duration}
     gain.gain.value=1;
     if(startSec>.05){gain.gain.setValueAtTime(.001,clock);gain.gain.linearRampToValueAtTime(1,clock+.009)}
     src.connect(gain);gain.connect(mix[tag]);
     src.onended=()=>{src.disconnect();gain.disconnect()};
     src.start(clock,(startSec-(loop?loop.start:0))/m);voices.push({src,gain});
   }
   pending=false;running=true;label();animate()
 }catch(err){
   if(seq!==run)return;
   silence();label();msg('音频加载失败，点播放可重试，或进入编曲页试听。',5800);
   console.error(err.message);
 }
}
function toggle(){if(running||pending)stop();else go(startSec)}
function clearLoop(){loop=null;get('loop').setAttribute('aria-pressed','false');get('loop').title='循环当前小节'}
function offset(q){
 const beat=at()/spb;
 const b=lastBefore(bars,beat,v=>v.beat),idx=Math.max(0,Math.min(bars.length-1,b.id+q));
 if(loop)clearLoop();go(bars[idx].beat*spb)
}
{const tag='g';
 const el=get('mix'+tag),sl=get('vol'+tag);
 el.onclick=()=>{
   enabled[tag]=!enabled[tag];
   if(enabled[tag]&&!vols[tag]){sl.value=100;vols[tag]=1}

   volume(tag)
 };
 sl.oninput=()=>{vols[tag]=Number(sl.value)/100;enabled[tag]=vols[tag]>0;volume(tag)};
 volume(tag)
}
for(const c of cues)get(c.id).onclick=()=>{clearLoop();go(c.beat*spb)};
get('play').onclick=toggle;
get('back').onclick=()=>offset(-1);get('next').onclick=()=>offset(1);
get('rate').onclick=()=>{
 const a=at(),on=running||pending;
 rate=rate===1 ? .8 : 1;
 get('rate').querySelector('span').textContent=rate===1?'原速':'0.8×';
 get('rate').setAttribute('aria-pressed',String(rate!==1));get('rate').title=rate===1?'切换至 0.8 倍速':'回到原速';
 if(on)go(a,false);
 msg(rate===1?'原速 · 70 BPM':'慢练 · 56 BPM',1450)
};
get('loop').onclick=()=>{
 const s=at(),on=running||pending;
 if(loop){clearLoop();if(on)go(s,false);return}
 const bar=lastBefore(bars,s/spb,b=>b.beat);
 loop={start:bar.beat*spb,end:Math.min(last,(bar.beat+bar.duration)*spb)};
 get('loop').setAttribute('aria-pressed','true');get('loop').title='退出循环';
 msg('循环第 '+(bar.id+1)+' 小节',1550);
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
fit();label();show(0,false,false);
})();
