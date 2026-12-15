'use strict';

// Both views share playback and timed lyrics. Neither changes the original
// chords, notes or recorded audio when updating the editable arrangement.
function GuitarEasyView({resolve,play,stop,edit,showOriginal,reveal}){
  const byId=id=>document.getElementById(id);
  const versions=byId('tscVersions'),simple=byId('tscEasy'),detail=byId('tscDetailed');
  const meta=byId('tscResultMeta'),controls=byId('tscEasyControls'),options=byId('tscEasyOptions');
  const feel=byId('tscFeel'),pickup=byId('tscPickup'),style=byId('tscStyle');
  const bars=byId('tscEasyBars'),status=byId('tscEasyStatus');
  const simpleButton=byId('tscSimpleView'),rawButton=byId('tscRawView');
  const reference=byId('tscReference'),tone=byId('tscTone');
  let source,originalMeta,evidence,plan,seed,selected;
  let buttons=[],index=-1,active=null,file=null,audio=null;

  function selectView(active){
    simple.hidden=!active;
    detail.hidden=active;
    byId('tscResult').querySelector('.capo-wrap').hidden=active;
    byId('tscDownloadMidi').hidden=active;
    reference.hidden=!active || !file;
    byId(active?'tscEasyTools':'tscRawTools').append(byId('tscSheetTools'));
    simpleButton.setAttribute('aria-pressed',String(active));
    rawButton.setAttribute('aria-pressed',String(!active));
    meta.textContent=active ? [source.artist,'实调 '+GuitarKeys.label(plan.key),source.meter+'/4',
      plan.tempo+' BPM',plan.bars.length+' 小节'].filter(Boolean).join(' · ') : originalMeta;
  }
  function settings(){
    return {feel:feel.value,pickup:pickup.value,style:style.value};
  }
  function adjust(open){
    controls.hidden=!open;
    options.setAttribute('aria-expanded',String(open));
  }
  function draw(){
    const words=GuitarLyrics.group(plan.bars,source.lyrics);
    bars.classList.toggle('has-lyrics',words.some(Boolean));
    const multi=plan.bars.some(bar=>bar.changes.length>1);
    byId('tscEasySummary').textContent=source.lyricSource==='asr'?'听词初稿 · 可能含旁白，请校对':
      (source.lyrics?.length?'吉他与歌词':'仅吉他')+(multi?' · 点和弦试听':' · 点小节试听');
    byId('tscEasyTitle').textContent=GuitarKeys.label(plan.shapeKey)+' 指法 · '+
      (plan.capo?'夹 '+plan.capo+' 品':'不夹');
    const fragment=document.createDocumentFragment();
    let grid;
    buttons=plan.bars.map((bar,i)=>{
      if(!i || (i===1 && plan.pickup) || bar.pattern!==plan.bars[i-1].pattern){
        const pattern=GuitarRhythms.byId(bar.pattern);
        const strum=GuitarRhythms.stepsAt(pattern,0).some(s=>'↓↑⇓'.includes(s.symbol));
        grid=document.createElement('div');
        if(!i && plan.pickup)grid.className='easy-start';
        else {
          const heading=document.createElement('h5');
          heading.textContent=(strum?'扫弦':'指弹')+' · '+pattern.title;
          grid.className='easy-line';
          fragment.append(heading);
        }
        fragment.append(grid);
      }
      const split=bar.changes.length>1;
      const button=document.createElement(split?'div':'button'),num=document.createElement('small');
      const chord=GuitarEasy.label(bar,plan.capo);
      const short=bar.length!==source.meter;
      num.textContent=String(i+1).padStart(2,'0')+(short?' · '+(!i && plan.pickup?'弱起 ':'')+bar.length+' 拍':'');
      button.dataset.easy=i;
      button.setAttribute('aria-label','第 '+(i+1)+' 小节，'+chord+'，'+bar.length+' 拍');
      button.append(num);
      if(!split)button.append(chord);
      else {
        button.className='easy-multi';
        button.setAttribute('role','group');
        const strip=document.createElement('div');
        strip.className='easy-changes';
        for(const [k,c] of bar.changes.entries()){
          const label=c.name==='N.C.'?'休止':GuitarKeys.label(GuitarTranscription.shift(c.name,-plan.capo));
          const span=GuitarTab.ticks((bar.changes[k+1]?.beat??bar.length)-c.beat);
          const play=document.createElement('button'),time=document.createElement('small');
          time.textContent=GuitarTab.beatLabel(span)+' 拍';
          play.dataset.offset=c.beat;
          play.setAttribute('aria-label','第 '+(i+1)+' 小节，'+label+'，'+time.textContent+'，从这里试听');
          play.append(label,time);
          strip.append(play);
        }
        button.append(strip);
      }
      if(words[i]){
        const line=document.createElement('span');
        line.textContent=words[i];
        button.append(line);
        button.setAttribute('aria-label',button.getAttribute('aria-label')+'，'+words[i]);
      }
      grid.append(button);
      return button;
    });
    bars.replaceChildren(fragment);
  }
  function reset(){
    releaseFile();
    source=evidence=plan=seed=selected=null;
    index=-1;
    active=null;
    buttons=[];
    bars.replaceChildren();
    adjust(false);
    versions.hidden=true;
    status.textContent='';
  }
  function update(){
    const next=GuitarEasy.plan(evidence,settings(),resolve);
    if(!next)return false;
    plan=next;
    seed=GuitarEasy.draft(source,plan);
    selected=settings();
    draw();
    status.textContent='';
    return true;
  }
  function show(data,input){
    reset();
    source=data;
    file=input;
    originalMeta=meta.textContent;
    selectView(false);
    evidence=GuitarEasy.analyse(data);
    if(!evidence)return;
    feel.replaceChildren(new Option('自动','auto'),new Option(data.tempo+' BPM','regular'));
    if(data.tempo>=40)feel.add(new Option(Math.round(data.tempo/2)+' BPM','half'));
    pickup.replaceChildren(new Option('自动','auto'),new Option('无','0'));
    for(let i=.5;i<data.meter;i+=.5)pickup.add(new Option(i+' 拍',String(i)));
    style.value='auto';
    if(data.simple){
      for(const [key,field] of Object.entries({feel,pickup,style}))
        if([...field.options].some(o=>o.value===data.simple[key]))field.value=data.simple[key];
    }
    if(!update()){
      feel.value=pickup.value=style.value='auto';
      if(!update())return;
    }
    rawButton.textContent=data.melody.length?'识别原稿 · 含主唱':'识别原稿';
    const engine=data.engine==='browser'?'浏览器':data.engine==='local'?'本机服务':'谱稿';
    const method=data.mode==='guitar'?'纯吉他':data.separated?'已分离人声':'混音估算，未分离人声';
    byId('tscEngine').textContent=engine+' · '+method;
    versions.hidden=false;
    selectView(data.simple ? data.simple.active : data.mode!=='guitar');
  }
  function mark(i,beat){
    const button=buttons[i],bar=plan?.bars[i];
    const k=bar && beat!=null?GuitarPlayer.findBar(bar.changes,beat-bar.beat+1e-8):0;
    const next=button?.classList.contains('easy-multi')?button.children[1].children[k]:button;
    if(index===i && active===next)return;
    active?.removeAttribute('aria-current');
    if(button && index!==i)reveal(button);
    index=i;
    active=next;
    active?.setAttribute('aria-current','true');
  }
  function sourceTime(beat){
    const at=beat*plan.scale*2, i=Math.floor(at);
    const ms=evidence.ms;
    if(!ms || ms[i]==null)return beat*plan.scale*60/evidence.tempo;
    return (ms[i]+(at-i)*((ms[i+1]??ms[i]+30000/evidence.tempo)-ms[i]))/1000;
  }

  // Compare the same measure, including a pickup or a nonuniform live
  // beat grid. A downloaded score never provides a path or a media URL.
  function stopReference(){
    if(!audio)return;
    const old=audio;
    audio=null;
    old.onended=old.onerror=old.ontimeupdate=null;
    old.pause();
    URL.revokeObjectURL(old.src);
    old.removeAttribute('src');
    old.load();
    tone.disabled=false;
    reference.textContent='听原音';
    reference.classList.remove('listening');
  }
  function releaseFile(){
    stopReference();
    file=null;
    reference.hidden=true;
  }
  function compare(i,offset=0){
    stop();
    if(!file)return;
    status.textContent='';
    const player=audio=new Audio();
    const positions=plan.bars.flatMap((bar,j)=>bar.changes.map(c=>({
      beat:sourceTime(bar.beat+c.beat),index:j,at:bar.beat+c.beat
    })));
    function failed(){
      if(player!==audio)return;
      stop();
      status.textContent='浏览器无法播放这份原音，仍可试听吉他伴奏。';
    }
    player.onended=()=>{if(player===audio)stop();};
    player.onerror=failed;
    player.ontimeupdate=()=>{
      if(player===audio && !player.seeking && player.readyState>=2){
        const at=positions[GuitarPlayer.findBar(positions,player.currentTime)];
        mark(at.index,at.at);
      }
    };
    try{
      player.src=URL.createObjectURL(file);
      player.currentTime=sourceTime(plan.bars[i].beat+offset);
      mark(i,plan.bars[i].beat+offset);
      tone.disabled=true;
      reference.textContent='听吉他';
      reference.classList.add('listening');
      byId('tscPlay').style.display='none';
      byId('tscStop').style.display='';
      player.play().catch(failed);
    }catch{failed();}
  }
  reference.onclick=()=>{
    const i=Math.max(0,index);
    const offset=Number(active?.dataset.offset)||0;
    if(audio)play(plan.bars[i].beat+offset);
    else compare(i,offset);
  };
  options.onclick=()=>adjust(controls.hidden);
  controls.onchange=()=>{
    stop();
    if(update())selectView(true);
    else {
      feel.value=selected.feel;pickup.value=selected.pickup;style.value=selected.style;
      status.textContent='这段录音不足以按此方式划分，请试试其他速度或弱起长度。';
    }
  };
  bars.onclick=event=>{
    const button=event.target.closest('[data-easy]');
    if(!button)return;
    const i=Number(button.dataset.easy);
    const offset=Number(event.target.closest('[data-offset]')?.dataset.offset)||0;
    if(audio)compare(i,offset);
    else play(plan.bars[i].beat+offset);
  };
  simpleButton.onclick=()=>{if(simple.hidden && seed){stop();selectView(true);}};
  rawButton.onclick=()=>{if(detail.hidden){stop();selectView(false);showOriginal();}};
  byId('tscEasyEdit').onclick=edit;
  return {show,reset,mark,stopReference,releaseFile,
    refreshLyrics(){if(plan)update();},
    get active(){return !simple.hidden && !!seed;},
    get seed(){return seed;},
    get file(){return file;},
    get measures(){return plan?.bars;},
    get preferences(){return seed?{...selected,active:!simple.hidden}:undefined;},
    message(text,success=false){
      const field=this.active?status:byId('tscNotice');
      field.classList.toggle('success',success);
      field.textContent=text;
    }
  };
}
