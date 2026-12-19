'use strict';

// The printed score, playhead and editor read one set of note positions.
// A turn adds a second pitch to the preceding character without consuming
// another lyric. Bar lines split the printed tie, never the sounded note.
const GuitarGuide=(()=>{
  function arrange(example){
    const {sheet,turns,tonic}=example;
    const music=GuitarArranger.music(sheet.music,()=>null);
    const score=GuitarArranger.parse(sheet.content);
    const track=GuitarArranger.timeline(score,music.byId(sheet.pattern),music.byName);
    const bars=GuitarTab.tracks(track.items,music.chord);
    const text=Array.from(track.items.map(i=>i.text).join('').replace(/\s/g,''));
    const same=new Set(turns);
    let word=-1;
    const lead=sheet.lead.notes.map((n,i)=>{
      if(!same.has(i))word++;
      return {...n,syllable:text[word],turn:same.has(i)};
    });
    const audio=tempo=>bars.map(bar=>({
      notes:GuitarArranger.barNotes(bar,Number(sheet.capo),tempo,music.chord),
      rests:GuitarArranger.rests(bar.items,bar.beat)
    }));
    const sections=score.sections.map(section=>section.label);
    return {bars,lead,audio,beats:track.beats,tonic,sections};
  }

  function melody(lead,start,end){
    let at=start;
    const marks=[];
    function rest(stop){
      while(at<stop){
        const duration=Math.min(Math.floor(at)+1,stop)-at;
        marks.push({beat:at,duration,pitch:0});
        at+=duration;
      }
    }
    for(const note of lead){
      if(note.beat>=end || note.beat+note.duration<=start)continue;
      rest(note.beat);
      const beat=Math.max(start,note.beat);
      at=Math.min(end,note.beat+note.duration);
      // A quarter plus a sixteenth needs a tie in numbered notation.
      if(at-beat===1.25){
        marks.push({...note,beat,duration:1,tied:note.beat<start});
        marks.push({...note,beat:beat+1,duration:.25,tied:true});
      }else marks.push({...note,beat,duration:at-beat,tied:note.beat<start});
    }
    rest(end);
    return marks;
  }

  const ink='#000', guide='#a2a8b0';
  const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;');
  const rect=(x,y,w,h,color='transparent',r=0,cls='')=>
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${color}" rx="${r}" class="${cls}"/>`;
  const line=(a,b,c,d,color=ink,width=1,extra='')=>
    `<line x1="${a}" y1="${b}" x2="${c}" y2="${d}" stroke="${color}" stroke-width="${width}" ${extra}/>`;
  const text=(x,y,value,size=18,weight=500,color=ink,extra='')=>
    `<text x="${x}" y="${y}" font-size="${size}" font-weight="${weight}" fill="${color}" ${extra}>${esc(value)}</text>`;
  const dot=(x,y,r,color)=>`<circle cx="${x}" cy="${y}" r="${r}" fill="${color}"/>`;
  const hit=(kind,bar,beat,label,body)=>
    `<g data-at="${beat}" data-kind="${kind}" data-bar="${bar}" aria-label="${esc(label)}" class="hit ${kind}"><title>${esc(label)}</title>${body}</g>`;
  function shape(x,strings){
    let out='';
    for(let fret=0;fret<=4;fret++)out+=line(x,18+fret*9,x+41,18+fret*9,ink,fret ? .8 : 2);
    strings.forEach((fret,i)=>{
      const a=x+8.2*i;
      out+=line(a,18,a,54,ink);
      if(fret<0)out+=line(a-2,10,a+2,14,ink,1.4)+line(a-2,14,a+2,10,ink,1.4);
      else if(!fret)out+=dot(a,12,2.85,ink)+dot(a,12,1.7,'white');
      else out+=dot(a,13.5+fret*9,3.45,ink);
    });
    return out;
  }

  // All four tracks use the same beat-to-x mapping. Each track has its own
  // vertical origin, so scaling the staff also scales the fret hit areas.
  function row({bars,lead,tonic},ids){
    const first=bars[ids[0]],last=bars[ids.at(-1)];
    const start=first.beat,stop=last.beat+last.duration;
    const step=1015/(stop-start),unit=step/4;
    const x=beat=>51+(beat-start)*step+unit/2,y=n=>16.65*(n-1);
    let chords=text(18,39,'和弦',15,550);
    let staff='',beats=text(18,20,'拍点',15,550);
    let voice=line(51,0,1066,0,'#e1e3e7')+text(18,32,'主唱',15,550)+text(18,76,'歌词',15,550);
    for(let n=1;n<=6;n++)staff+=text(32,y(n)+5,n,13.5,600)+line(51,y(n),1066,y(n),guide,1.18);
    for(const id of ids){
      const {beat,duration,cells}=bars[id],number=id+1;
      const left=x(beat)-unit/2;
      staff+=line(left,y(1),left,y(6),ink,1.9);
      voice+=line(left,5,left,45,guide,1.6);
      const chord=cells[0].name,label=String(number).padStart(2,'0');
      const chordBox=rect(left,0,step*duration,65)+rect(left+2,18,33,27,'#f0f1f3',7)+
        text(left+18.5,37,label,15,700)+text(left+45,40,chord,24,715,ink,'text-anchor="start"')+
        `<g class="shape${chord.length>1?' extended':''}">${shape(left+65+chord.length*14,cells[0].shape)}</g>`;
      chords+=hit('chord',id,beat,label+' 小节 · '+chord,chordBox);
      for(let slot=0;slot<duration*4;slot++){
        const at=beat+slot/4,xx=x(at),on=slot%4===0;
        const active=cells.some(c=>c.tick===slot*3 && c.strings.length);
        const count=on?String(1+slot/4):['','e','&','a'][slot%4];
        if(on && slot)staff+=line(xx-unit/2,y(1)-4,xx-unit/2,y(6)+4,'#bec3ca',1,'stroke-dasharray="3 4"');
        beats+=hit('beatpoint',id,at,'第 '+number+' 小节 · '+count,rect(xx-unit/2,0,unit,32)+
          (slot%2 && !active ? dot(xx,14,1.5,'#c4c8cf') : text(xx,20,count,on?16.5:14,on?700:500)));
      }
      cells.forEach((cell,index)=>{
        const at=beat+cell.tick/12,xx=x(at);
        const width=((cells[index+1]?.tick??duration*12)-cell.tick)*step/12;
        const detail=cell.strings.map(n=>n+'弦'+GuitarTab.fret(cell,n)+'品').join(' ');
        let content=rect(xx-unit/2,y(1)-11,width,y(6)-y(1)+22);
        const sweep=GuitarTab.isStrum(cell.action.symbol);
        if(sweep && cell.strings.length>1){
          const a=y(cell.strings[0]),b=y(cell.strings.at(-1)),off=cell.tick%12?-12:12;
          const ax=xx+off,dy=a<b?-6.5:6.5;
          content+=`<g class="sweep-mark${off<0?' back':''}">`+rect(ax-3.8,Math.min(a,b)-2,7.6,Math.abs(a-b)+4,'white')+
            line(ax,a,ax,b,ink,2)+line(ax-3.6,b+dy,ax,b,ink,2)+line(ax+3.6,b+dy,ax,b,ink,2)+'</g>';
        }
        for(const n of cell.strings)content+=rect(xx-7.7,y(n)-8.2,15.4,16.4,'white',2,'fret-bg')+
          text(xx,y(n)+6.1,GuitarTab.fret(cell,n),17.7,700);
        staff+=hit('fret',id,at,'第 '+number+' 小节 · '+cell.name+' · '+(detail||'延续'),content);
      });
      const marks=melody(lead,beat,beat+duration);
      marks.forEach((n,i)=>{
        const xx=x(n.beat),len=n.duration*4;
        const gap=n.pitch-tonic; // Numbered notation is relative to concert 1.
        const digit=n.pitch?1+[0,2,4,5,7,9,11].indexOf((gap%12+12)%12):0;
        const octave=n.pitch?Math.floor(gap/12):0;
        const linked=n.turn||n.tied;
        const word=n.tied?'延音':n.turn?'转音':n.syllable||'休止';
        let body=rect(xx-unit/2,0,unit*len,88);
        if(linked){
          const prev=i?x(marks[i-1].beat)+5:xx-unit/2;
          const top=octave>0 || marks[i-1]?.pitch>=tonic+12?9:15;
          body+=`<path d="M ${prev} ${top} Q ${(prev+xx-5)/2} ${top-13} ${xx-5} ${top}" stroke="${ink}" stroke-width="1.5" fill="none"/>`;
        }
        body+=text(xx,34,digit,23,n.pitch?680:480);
        if(octave)body+=dot(xx,octave>0?11:52,2.1,ink);
        if(len===3 || len===6)body+=dot(xx+12,27,2.2,ink);
        if(len<=3)body+=line(xx-7.6,40,xx+7.6,40,ink,1.85);
        if(len===1)body+=line(xx-7.6,45,xx+7.6,45,ink,1.65);
        if(!linked && n.syllable)body+=text(xx,76,n.syllable,19.5,510);
        voice+=hit('vocal',id,n.beat,'主唱 · '+word+'  '+digit,body);
      });
    }
    staff+=line(1066,y(1),1066,y(6),ink,2);
    voice+=line(1066,5,1066,45,guide,1.6);
    if(last===bars.at(-1)){
      staff+=line(1060,y(1),1060,y(6),ink,1.4);
      voice+=line(1060,5,1060,45,guide);
    }
    // The playhead sits behind the notation, keeping every note black.
    return `<svg class="system" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 300" preserveAspectRatio="xMinYMin meet" text-anchor="middle" data-start="${start}" data-stop="${stop}" aria-label="第 ${ids[0]+1} 至 ${ids.at(-1)+1} 小节">
      ${rect(0,0,1080,300,'white')}
      <g class="cursor" visibility="hidden" pointer-events="none">
        <rect x="-12" y="67" width="24" height="229" rx="6" fill="#279f8b" opacity=".14"/>
        <rect x="-1" y="67" width="2" height="229" fill="#259681"/>
      </g>
      <g class="chord-track">${chords}</g>
      <g class="tab-track" transform="translate(0 80)">${staff}</g>
      <g class="beat-track" transform="translate(0 175)">${beats}</g>
      <g class="voice-track" transform="translate(0 208)">${voice}</g>
    </svg>`;
  }
  return {arrange,row,melody};
})();
