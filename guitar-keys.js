'use strict';

// Chords and frets are written relative to the capo. The recording's key is
// a label. Keep the fingering key independently, even after saving a new capo.
const GuitarKeys=(()=>{
  const sharp=GuitarParts.names;
  const flat=['C','Db','D','Eb','E','F','Gb','G','Ab','A','Bb','B'];
  const choices=['C','Db','D','Eb','E','F','F#','G','Ab','A','Bb','B'];
  const wrap=n=>(n%12+12)%12;
  const ascii=s=>String(s||'').replace(/♭/g,'b').replace(/♯/g,'#');
  const label=s=>String(s||'').replace(/b/g,'♭').replace(/#/g,'♯');
  const index=s=>Math.max(sharp.indexOf(ascii(s)),flat.indexOf(ascii(s)));
  const valid=s=>index(s)>=0?ascii(s):'';
  const name=(n,key)=>((key==='F'||key?.includes('b'))?flat:key?sharp:choices)[wrap(n)];
  const add=(key,n)=>!valid(key)?'':wrap(n)===0?ascii(key):name(index(key)+n);
  const heard=t=>add(t.shapeKey,Number(t.capo));
  function read(sheet){
    const capo=Number(sheet?.capo)||0;
    const fret=Number.isInteger(capo) && capo>=0 && capo<=12?capo:0;
    return {shapeKey:sheet?.shapeKey==null?add(sheet?.key,-fret):valid(sheet.shapeKey),capo:fret};
  }
  function symbol(chord,delta,key) {
    if(!delta || chord===GuitarParts.noChord)return chord;
    return ascii(chord).replace(/(^|\/)([A-G][#b]?)/g,(_,slash,root)=>{
      const i=index(root);
      if(i<0)throw new Error('无法移调的和弦 '+chord);
      return slash+name(i+delta,key);
    });
  }

  // To refinger at concert pitch, the change in frets has to cancel the
  // change in capo exactly. A signed interval instead keeps the capo fixed.
  function plan(tuning,mode,target,keepPitch=true){
    const {shapeKey,capo}=tuning;
    if(mode==='shape'){
      if(!valid(shapeKey) || !valid(target))throw new Error('请先标明当前指法调。');
      if(!keepPitch){
        const distance=wrap(index(target)-index(shapeKey));
        return {shapeKey:valid(target),capo,delta:distance>6?distance-12:distance};
      }
      const next=index(target)===index(shapeKey)?capo:wrap(index(heard(tuning))-index(target));
      return {shapeKey:valid(target),capo:next,delta:capo-next};
    }
    let delta=target;
    if(typeof target==='string'){
      if(!valid(shapeKey) || !valid(target))throw new Error('请先标明当前指法调，也可以按半音移调。');
      delta=wrap(index(target)-index(heard(tuning)));
      if(delta>6)delta-=12;
    }
    if(!Number.isInteger(delta) || Math.abs(delta)>=12)throw new Error('可在上下一个八度内移调。');
    return {shapeKey:add(shapeKey,delta),capo,delta};
  }

  // A hand-picked chord string may be muted on the new shape. Move it to
  // the nearest available sounding string, without displacing a typed fret.
  function fit(step,shape){
    if(!step.strings || step.symbol==='品' || step.symbol==='×')return step;
    const selected=step.strings.filter(n=>GuitarTab.pinned(step,n) || shape[6-n]>=0);
    if(selected.length===step.strings.length)return step;
    const free=[6,5,4,3,2,1].filter(n=>shape[6-n]>=0 && !selected.includes(n));
    for(const n of step.strings){
      if(selected.includes(n) || !free.length)continue;
      free.sort((a,b)=>Math.abs(a-n)-Math.abs(b-n));
      selected.push(free.shift());
    }
    if(!selected.length)throw new Error('换指法后有拍子无法发声，请换一套指法。');
    return {...step,strings:selected.sort((a,b)=>b-a)};
  }

  function convert(source,next,resolve){
    const {delta,shapeKey}=next;
    const changes=new Map();
    let moved=0;
    if(!delta)return {text:source,changes,moved:0};
    function change(base){
      const [chord,length,...extra]=base.split(':');
      if(extra.length || (length!=null && !/^(?:0\.25|0\.5|1|1\.5|2|3|4)$/.test(length)))
        throw new Error('请先检查拍数 '+base);
      if(chord===GuitarParts.noChord)return base;
      if(!changes.has(chord)){
        const after=symbol(chord,delta,shapeKey);
        if(!resolve(chord) || !resolve(after))throw new Error('无法转换和弦 '+chord+'，请先检查这处标记。');
        changes.set(chord,after);
      }
      return GuitarTab.head(changes.get(chord),length);
    }
    function rewrite(raw){
      const single=GuitarParts.eventToken(raw);
      if(single){
        if(single.rest)return raw;
        const pitch=single.pitch+delta;
        if(pitch<40 || pitch>88)throw new RangeError('单音超出可用品位，请换一个调或降低夹位。');
        return raw.replace(/^@[A-G][#b]?\d/,'@'+name(pitch,shapeKey)+(Math.floor(pitch/12)-1));
      }
      if(!raw.includes('|'))return change(raw);
      // Record samples in playing order, including the first chord of a bar.
      change(raw.split('|')[0]);
      const shifted=GuitarTab.transpose(raw,delta,change);
      const parsed=shifted && GuitarTab.decode(shifted);
      if(!parsed)throw new Error('有一处六线谱无法移调，请先检查拍格。');
      let current=parsed.base.split(':')[0];
      parsed.tab.steps=parsed.tab.steps.map(step=>{
        if(step.chord)current=step.chord;
        const after=fit(step,resolve(current).strings);
        if(after!==step)moved++;
        return after;
      });
      return GuitarTab.encode(parsed.base,parsed.tab);
    }
    // Rewrite only music tokens. Comments, section names, lyrics, rhythm
    // directives and the user's spacing survive byte for byte.
    const pieces=[];
    let at=0;
    for(const section of GuitarArranger.parse(source).sections){
      for(const line of section.lines)for(const part of line.segments||[]){
        if(part.chord==null)continue;
        const token=source.slice(part.start+1,part.textAt-1);
        pieces.push(source.slice(at,part.start+1),token.replace(token.trim(),()=>rewrite(token.trim())));
        at=part.textAt-1;
      }
    }
    pieces.push(source.slice(at));
    return {text:pieces.join(''),changes,moved};
  }
  return {choices,label,index,add,heard,read,symbol,plan,convert};
})();
