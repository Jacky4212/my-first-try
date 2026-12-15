'use strict';

// All edits live in the dialog until Apply. Pasting text over a transcription
// does not rewrite the guitar part, segments or current on-disk copy.
const GuitarLyricsDialog=(()=>{
  const L=GuitarLyrics,by=id=>document.getElementById(id);
  const dialog=by('sheetLyrics'),rows=by('lyRows'),area=by('lyText'),message=by('lyMessage');
  const paste=by('lyImport'),file=by('lyFile'),start=by('lyStart'),shift=by('lyShift');
  const apply=by('lyApply'),spread=by('lySpread'),clear=by('lyClear');
  let context,events,fields=[],audio,stopTimer,trigger;
  function say(text,warning=false){
    message.textContent=text;
    message.classList.toggle('warning',warning);
  }
  function stop(){
    clearTimeout(stopTimer);
    if(trigger)trigger.setAttribute('aria-pressed','false');
    trigger=null;
    if(!audio)return;
    audio.onended=audio.onerror=audio.ontimeupdate=null;
    audio.pause();
    URL.revokeObjectURL(audio.src);
    audio.removeAttribute('src');
    audio.load();
    audio=null;
  }
  function listen(i,button){
    const same=trigger===button;
    stop();
    if(same)return;
    const {bars,file,duration}=context;
    const from=bars[i].time,until=bars[i+1]?.time??duration;
    const player=audio=new Audio();
    trigger=button;
    button.setAttribute('aria-pressed','true');
    function failure(){
      if(player!==audio)return;
      stop();
      say('这段原音无法播放，可继续校对文字。',true);
    }
    player.src=URL.createObjectURL(file);
    player.currentTime=from;
    player.onended=stop;player.onerror=failure;
    player.ontimeupdate=()=>{if(audio===player && player.currentTime>=until)stop();};
    player.play().then(()=>{
      if(audio===player)stopTimer=setTimeout(stop,Math.max(0,until-player.currentTime)*1000);
    }).catch(failure);
  }
  function clock(time){
    return Math.floor(time/60)+':'+String(Math.floor(time%60)).padStart(2,'0');
  }
  function render(){
    const fragment=document.createDocumentFragment();
    const texts=L.group(context.bars,events);
    fields=context.bars.map((b,i)=>{
      const row=document.createElement('div'),number=document.createElement(context.file?'button':'span');
      row.className='ly-row';
      number.textContent=String(i+1).padStart(2,'0');
      const time=document.createElement('small');
      time.textContent=clock(b.time);
      number.append(time);
      if(context.file){
        number.setAttribute('aria-pressed','false');
        number.setAttribute('aria-label','试听第 '+(i+1)+' 小节原音');
        number.onclick=()=>listen(i,number);
      }
      const name=document.createElement('span');
      name.className='ly-chord';
      name.textContent=b.label||'—';name.title=b.label||'';
      const field=document.createElement('input');
      field.setAttribute('aria-label','第 '+(i+1)+' 小节歌词');
      field.value=texts[i];field.dataset.bar=i;
      field.placeholder='留空';
      field.enterKeyHint=i===texts.length-1?'done':'next';
      row.append(number,name,field);fragment.append(row);
      return field;
    });
    rows.replaceChildren(fragment);
  }
  rows.onkeydown=e=>{
    if(e.key!=='Enter' || e.isComposing || !e.target.matches('input'))return;
    e.preventDefault();
    const n=Number(e.target.dataset.bar)+(e.shiftKey?-1:1);
    (fields[n]||apply).focus();
  };
  function settings(){
    const timed=/\[\d{1,3}:[0-5]?\d(?:[.:]\d{1,3})?\]/.test(area.value);
    by('lyOffset').hidden=by('lySpreadOption').hidden=!timed;
    by('lyOrigin').hidden=timed;
    by('lyHelp').textContent=timed?'按时间戳定位。负数提前，正数延后。逐字时间优先。':
      '一行一小节，空行跳过。也可以用 | 分隔小节。';
    by('lyPreview').disabled=!area.value.trim();
    apply.disabled=!!area.value.trim();
    if(apply.disabled)say('点「对齐预览」检查歌词。');
    else say('');
  }
  paste.oninput=settings;
  by('lyChoose').onclick=()=>file.click();
  file.onchange=async()=>{
    const chosen=file.files[0],session=context;
    file.value='';
    if(!chosen)return;
    try{
      const text=await L.readFile(chosen);
      if(session!==context)return;
      paste.open=true;
      area.value=text;
      settings();
    }catch(e){if(session===context)say(e.message,true);}
  };
  function values(){return fields.map(field=>field.value);}
  by('lyPreview').onclick=()=>{
    try{
      const {bars,duration}=context;
      const input=L.parse(area.value);
      const result=L.align(input,bars,{start:start.valueAsNumber-1,shift:Math.round((shift.valueAsNumber||0)*1000),
        spread:spread.checked,end:Math.round(duration*1000)});
      // Moving the same import should not leave it in two places. Pasting
      // another verse, however, builds on the current preview and edits.
      const lines=values();
      const last=context.preview;
      let base=L.revise(bars,events,lines);
      if(last?.text===area.value){
        const earlier=L.group(bars,last.base);
        base=L.revise(bars,last.base,lines.map((line,i)=>line===last.lines[i]?earlier[i]:line));
      }
      const next=L.merge(bars,base,result,clear.checked);
      stop();
      events=next;
      context.preview={base,text:area.value,lines:L.group(bars,next)};
      by('lyClearOption').hidden=false;
      render();
      paste.open=false;
      apply.disabled=false;
      const first=result.lines.findIndex(Boolean);
      fields[first]?.scrollIntoView({block:'center'});
      const skipped=result.outside?'，有 '+result.outside+' 条超出范围':'';
      say('已对齐 '+result.lines.filter(Boolean).length+' 个小节'+skipped+'。',!!skipped);
    }catch(e){say(e.message,true);}
  };
  apply.onclick=()=>{
    try{
      const lines=values();
      context.commit(lines,L.revise(context.bars,events,lines));
      dialog.close();
    }catch(e){say(e.message,true);}
  };
  by('lyCancel').onclick=by('lyClose').onclick=()=>dialog.close();
  dialog.onclose=()=>{
    if(dialog.open)return;
    stop();
    rows.replaceChildren();fields=[];
    area.value=file.value='';
    context=events=null;
  };
  function open({bars,duration,lyrics=[],source='',file=null,initial='',commit}){
    if(dialog.open || !bars.length)return;
    context={bars,duration,file,commit};
    events=lyrics;
    area.value=initial;start.value=1;start.max=bars.length;shift.value=0;
    spread.checked=true;clear.checked=source==='asr' || !!initial;
    by('lyClearOption').hidden=!events.length;
    by('lyHint').textContent=(source==='asr'?'听词初稿可能含旁白，请校对。':'只改文字，不改弹法。')+
      (file?'点小节号听原音。':'回车跳到下一小节。');
    paste.open=!events.length;
    settings();render();
    if(initial && events.length){apply.disabled=false;say('');}
    dialog.showModal();
    dialog.querySelector('.ly-body').scrollTop=0;
  }
  return {open,get active(){return dialog.open;}};
})();
