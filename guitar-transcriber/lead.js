'use strict';

const GuitarLead=(()=>{
  // A saved pitch is a concert pitch at the sheet's original capo. Both
  // playback and the pitch editor account for later changes to the capo.
  function read(source){
    if(!source || !Array.isArray(source.notes))return null;
    const capo=Number(source.capo);
    return {capo:Number.isInteger(capo)&&capo>=0&&capo<=12?capo:0,
      notes:GuitarTranscription.cleanLead(source.notes)};
  }
  function transpose(lead,delta){
    if(!lead || !delta)return lead;
    const notes=lead.notes.map(n=>({...n,pitch:n.pitch+delta}));
    if(notes.some(n=>n.pitch<21 || n.pitch>108))throw new RangeError('移调后主唱超出钢琴音域。');
    return {...lead,notes};
  }

  // Remap by source beat intervals, so moving/copying a measure also moves
  // its sung syllables. Keep the old object immutable for the arranger undo stack.
  function reorder(lead,bars,action){
    if(!lead || !bars.length)return lead;
    const first=bars[0].beat, last=bars.at(-1).beat+bars.at(-1).duration;
    const spans=bars.slice();
    if(action==='remove')spans.length=0;
    else if(action==='copy')spans.push(...bars);
    else if(typeof action==='number'){
      const [moved]=spans.splice(action<0?spans.length-1:0,1);
      spans.splice(action<0?0:spans.length,0,moved);
    }else spans.push({duration:last-first});
    let cursor=first;
    const notes=lead.notes.filter(n=>n.beat<first);
    for(const span of spans){
      if(span.beat!=null){
        for(const n of lead.notes)if(n.beat>=span.beat && n.beat<span.beat+span.duration)
          notes.push({...n,beat:cursor+(n.beat-span.beat)});
      }
      cursor+=span.duration;
    }
    for(const n of lead.notes)if(n.beat>=last)notes.push({...n,beat:cursor+(n.beat-last)});
    return {...lead,notes};
  }

  function mount({get,commit,bars,capo,position,preview,stop}){
    const id=name=>document.getElementById(name);
    const dlg=id('leadDialog'),pick=id('leadMeasure'),body=id('leadRows');
    const tip=id('leadMessage'),before=id('leadPrev'),next=id('leadNext');
    const name=p=>GuitarParts.names[p%12]+(Math.floor(p/12)-1);
    let index,draft,all;
    function button(text,label,fn){
      const b=document.createElement('button');
      b.type='button';b.textContent=text;b.setAttribute('aria-label',label);b.onclick=fn;
      return b;
    }
    function number(label,value,min,max,step,change){
      const field=document.createElement('input');
      field.type='number';field.min=min;field.max=max;field.step=step;
      field.value=Number(value.toFixed(3));field.setAttribute('aria-label',label);
      field.oninput=()=>{
        if(!field.value || !field.checkValidity())return;
        change(field.valueAsNumber);
      };
      field.required=true;
      return field;
    }
    function valid(){
      const invalid=body.querySelector(':invalid');
      if(invalid){invalid.reportValidity();return false;}
      return true;
    }
    function show(i){
      stop();
      index=i;pick.value=String(i);before.disabled=!i;next.disabled=i>=all.length-1;
      body.replaceChildren();
      const bar=all[i];
      const items=draft.notes.filter(n=>n.beat>=bar.beat && n.beat<bar.beat+bar.duration);
      tip.textContent=items.length?'第 1 拍从 1 开始，时值用拍数表示。':'本小节主唱休息。';
      for(const [j,n] of items.entries()){
        const row=document.createElement('div'),tone=document.createElement('select');
        row.className='lead-note';
        const num='第 '+(j+1)+' 音';
        tone.setAttribute('aria-label',num+'音高');
        const shift=capo()-draft.capo;
        for(let p=21;p<=108;p++)if(p-shift>=21 && p-shift<=108)
          tone.add(new Option(name(p),p-shift,false,p-shift===n.pitch));
        tone.onchange=()=>{n.pitch=Number(tone.value);};
        row.append(number(num+'拍位',1+n.beat-bar.beat,1,bar.duration+.999,'any',
          value=>{n.beat=bar.beat+Math.round((value-1)*12)/12; n.beat=Math.min(n.beat,bar.beat+bar.duration-1/12);}),
          tone,number(num+'时值',n.duration,.01,64,'any',value=>n.duration=Math.max(1,Math.round(value*12))/12),
          button('×','删除'+num,()=>{draft.notes.splice(draft.notes.indexOf(n),1);show(i);}));
        body.append(row);
      }
    }
    pick.onchange=()=>{if(valid())show(Number(pick.value));else pick.value=String(index);};
    before.onclick=()=>{if(valid())show(index-1);};
    next.onclick=()=>{if(valid())show(index+1);};
    id('leadAdd').onclick=()=>{
      if(!valid())return;
      const bar=all[index];
      const here=draft.notes.filter(n=>n.beat>=bar.beat && n.beat<bar.beat+bar.duration);
      const at=Math.max(bar.beat,...here.map(n=>n.beat+n.duration));
      draft.notes.push({beat:Math.min(at,bar.beat+bar.duration-.25),pitch:here.at(-1)?.pitch ?? 60,duration:.5});
      show(index);body.lastElementChild?.querySelector('input').focus();
    };
    function prepare(){
      if(!valid())return;
      const notes=GuitarTranscription.cleanLead(draft.notes);
      if(notes.some((n,i)=>i && notes[i-1].beat+notes[i-1].duration>n.beat+1e-6)){
        tip.textContent='主唱音符有重叠，请调整拍位或时值。';return;
      }
      return {capo:draft.capo,notes};
    }
    id('leadHear').onclick=()=>{
      const ready=prepare();
      const solo=id('leadSolo').checked;
      if(!ready)return;
      const measure=all[index];
      if(solo && !GuitarTranscription.leadFor(ready,capo(),measure.beat,measure.beat+measure.duration).length){
        tip.textContent='这一小节没有主唱音符。';return;
      }
      preview(index,ready,solo);
    };
    id('leadApply').onclick=()=>{
      const ready=prepare();
      if(!ready)return;
      const next=ready.notes.length?ready:null;
      if(JSON.stringify(next)!==JSON.stringify(get()))commit(next);
      dlg.close();
    };
    id('leadCancel').onclick=()=>dlg.close();
    id('leadSolo').onchange=stop;
    dlg.onclose=stop;
    id('leadEdit').onclick=()=>{
      all=bars();
      if(!all.length)return;
      draft=read(get()) || {capo:capo(),notes:[]};
      pick.replaceChildren(...all.map((_,i)=>new Option('第 '+(i+1)+' 小节',i)));
      show(Math.max(0,Math.min(position(),all.length-1)));
      dlg.showModal();
    };
  }
  return {read,transpose,reorder,mount};
})();
