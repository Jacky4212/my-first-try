'use strict';

// Print the editor's actual event stream. An unplayed grid slot lets an
// earlier attack ring, and must not turn into another note or a new rest.
const GuitarSheet=(()=>{
  const T=GuitarTab, pad=34, gutter=29, lane=6.5, lyricSize=10;
  const noChord=GuitarParts.noChord;
  function rhythm(span,compound){
    // One pulse = 12 ticks. In 6/8 and 12/8 that pulse is a dotted quarter.
    const quarter=compound?8:12;
    const triplet=!compound && (span===4 || span===8);
    const dotted=!triplet && [quarter*3,quarter*1.5,quarter*.75,quarter*.375].includes(span);
    const duration=dotted?span/1.5:triplet?span*1.5:span;
    const beams=duration>=quarter?0:duration>=quarter/2?1:duration>=quarter/4?2:3;
    return {dotted,beams,triplet,half:duration>=2*quarter,whole:duration>=4*quarter};
  }
  function sequence(bar){
    const stops=[],compound=bar.pattern.signature.endsWith('/8');
    let name;
    for(const c of bar.cells){
      const chord=c.name!==name && !c.item.single && c.name!==noChord;
      name=c.name;
      const first=T.ticks(c.item.beat-bar.beat)===c.tick;
      const rest=!!(first && c.item.single?.rest);
      const attack=c.action.symbol!=='·';
      const words=first?c.item.text.trim():'';
      if(!chord && !rest && !attack && !words && c.tick)continue;
      stops.push({c,tick:c.tick,chord,words,note:attack || rest || !c.tick,rest:!attack});
    }
    let end=T.ticks(bar.duration);
    for(let i=stops.length-1;i>=0;i--){
      const s=stops[i];
      if(!s.note)continue;
      Object.assign(s,rhythm(end-s.tick,compound));
      end=s.tick;
    }
    return stops;
  }
  function fit(bar,measure){
    const cols=sequence(bar),ticks=T.ticks(bar.duration);
    let x=0,lastDiagram=-100,lastWord=0,wordSize=0;
    for(const [i,s] of cols.entries()){
      const {action,strings}=s.c;
      const pinned=strings.some(n=>T.pinned(action,n));
      const sweep=T.isStrum(action.symbol);
      const wide=pinned && sweep;
      const left=wide?10:pinned?5:4;
      s.gap=i?x+left-cols[i-1].pos:0;
      x=Math.max(i?x+left:Math.max(left+6,s.chord?16:10),s.chord?lastDiagram+32:0);
      if(s.chord)lastDiagram=x;
      if(s.words){
        x=Math.max(x,lastWord+wordSize);
        lastWord=x;
        wordSize=s.reserve=Math.min(205,measure(s.words,lyricSize)+6);
      }
      s.pos=x;
      const next=cols[i+1]?.tick??ticks;
      x+=Math.max(wide?11:pinned?7:6,(next-s.tick)*2.15-left)+(s.dotted?3:0);
    }
    const minimum=Math.max(52,x+2,lastDiagram+16,lastWord+wordSize);
    return {bar,cols,minimum,ticks};
  }
  // Line breaks stay inside one measure, including when a lyric belongs to
  // the second chord in a bar. Keep words together when space permits.
  function wrap(text,width,size,measure){
    const lines=[];
    let row='',advance=0;
    const flush=()=>{if(row.trim())lines.push(row.trim());row='';advance=0;};
    for(const part of text.match(/[a-zA-Z0-9]+(?:['’-][a-zA-Z0-9]+)*|./gu)||[]){
      const len=measure(part,size);
      if(advance+len>width && !/^[。！？、，…,.!?]$/.test(part))flush();
      if(len>width){
        for(const letter of part){
          const w=measure(letter,size);
          if(advance+w>width)flush();
          row+=letter;advance+=w;
        }
      }else{
        if(!row && !part.trim())continue;
        row+=part;advance+=len;
      }
    }
    flush();
    return lines;
  }
  function layout(track,sections,doc){
    const musicWidth=doc.width-2*pad-gutter,rows=[];
    function row(group,heading){
      let total=group.reduce((sum,b)=>sum+b.minimum,0);
      const fill=group.length===1?Math.min(musicWidth,Math.max(total,190)):musicWidth;
      const scale=Math.min(1,musicWidth/total);
      const excess=Math.max(0,fill-total)/group.length;
      let count=0;
      for(const b of group){
        b.width=b.minimum*scale+excess;
        const texts=b.cols.filter(c=>c.words);
        // Widen the music with a long lyric, without moving a change
        // into a neighbouring diagram or the following lyric.
        const first=b.cols[0].pos*scale;
        let right=b.width-5*scale,nextDiagram=b.width+16*scale,nextWord=b.width;
        for(let i=b.cols.length-1;i>=0;i--){
          const s=b.cols[i];
          if(s.chord)right=Math.min(right,nextDiagram-32*scale);
          if(s.words)right=Math.min(right,nextWord-s.reserve*scale);
          const target=first+(b.width-first-3)*s.tick/b.ticks;
          s.x=Math.max(s.pos*scale,Math.min(target,right));
          if(s.chord)nextDiagram=s.x;
          if(s.words)nextWord=s.x;
          right=s.x-s.gap*scale;
        }
        for(const [i,s] of texts.entries()){
          s.left=s.tick?Math.max(4,s.x-5):6;
          s.width=Math.max(6,(texts[i+1]?.x??b.width)-s.left-7);
          s.lines=wrap(s.words,s.width,lyricSize,doc.measure);
          count=Math.max(count,s.lines.length);
        }
      }
      if(count>44)throw new Error('第 '+(group[0].bar.index+1)+' 小节附近的歌词过长，请先分到多个小节。');
      const diagrams=group.some(b=>b.cols.some(s=>s.chord && s.c.shape));
      const above=diagrams?51:22;
      const top=heading?17:0;
      rows.push({group,heading,above,top,height:top+above+60+count*14});
    }
    let group=[],heading='';
    function flush(){
      // Avoid a lone final measure when two balanced lines will fit.
      const capacity=musicWidth/.91;
      for(let i=0;i<group.length;){
        let n=1,total=group[i].minimum;
        const columns=!i && heading==='伴奏 · 弱起'?5:4;
        while(n<columns && i+n<group.length && total+group[i+n].minimum<=capacity){
          total+=group[i+n].minimum;n++;
        }
        if(n>2 && i+n+1===group.length && group[i+n].minimum+group[i+n-1].minimum<=capacity)n--;
        row(group.slice(i,i+n),heading);
        i+=n;heading='';
      }
      group=[];
    }
    function prose(value){
      flush();
      for(const text of wrap(value,doc.width-pad*2,10,doc.measure)){
        rows.push({text,heading,top:heading?19:0,height:heading?38:19});
        heading='';
      }
    }
    const starts=new Map();
    for(const bar of track.bars){
      const first=bar.items[0];
      if(!starts.has(first))starts.set(first,[]);
      starts.get(first).push(bar);
    }
    for(const section of sections){
      // The quick arrangement can start with a short pickup section. Keep
      // its first full bar on the same line and retain both bar numbers.
      const pickup=group.length===1 && group[0].bar.duration<group[0].bar.pattern.meter && heading==='弱起' && section.label==='伴奏';
      if(!pickup){flush();heading=section.label || '';}
      else heading='伴奏 · 弱起';
      for(const line of section.lines){
        if(line.type==='comment')prose(line.text);
        for(const segment of line.segments||[]){
          if(!segment.chord && segment.text.trim())prose(segment.text.trim());
          for(const bar of starts.get(segment)||[]){
            const b=fit(bar,doc.measure);
            if(group.length && group[0].bar.pattern.signature!==bar.pattern.signature)flush();
            group.push(b);
          }
        }
      }
    }
    flush();
    return rows;
  }
  const center={align:'center'},middle={...center,bold:true};
  function cross(p,x,y,r,weight=.82){
    p.line(x-r,y-r,x+r,y+r,weight);p.line(x+r,y-r,x-r,y+r,weight);
  }
  function diagram(p,shape,x,y){
    const fingers=shape.filter(n=>n>0);
    const end=Math.max(0,...fingers),base=end>5?Math.min(...fingers):1;
    const rows=Math.max(4,end-base+1);
    if(rows>6){
      p.text(shape.map(n=>n<0?'×':n).join(' '),x,y+13,7,{...center,width:29});
      return;
    }
    const left=x-10,step=21/rows;
    for(let i=0;i<=rows;i++){
      p.line(left,y+step*i,left+20,y+step*i,i===0 && base===1?1.1:.38,.18);
    }
    if(base>1)p.text(base,left-2,y+step/2+1.9,5.5,{align:'right',width:6});
    for(const [i,n] of shape.entries()){
      const xx=left+4*i;
      p.line(xx,y,xx,y+21,.38,.18);
      if(n===0)p.circle(xx,y-3.35,1.2,false);
      else if(n<0)cross(p,xx,y-3.35,1.07,.52);
      else p.circle(xx,y+step*(n-base+.5),1.65);
    }
  }
  function stroke(p,c,x,top){
    const {action,strings}=c,symbol=action.symbol;
    const sweep=T.isStrum(symbol),cut=symbol==='×',up=symbol==='↑';
    if(!strings.length){
      p.text('?',x,top+18,10,middle);return;
    }
    const bottom=Math.max(...strings),highest=Math.min(...strings);
    const sparse=bottom-highest+1!==strings.length;
    const pin=n=>T.pinned(action,n) || c.name===noChord;
    const numbers=strings.some(pin);
    const arrow=sweep && (numbers || sparse)?x+5:x;
    const y=n=>top+lane*(n-1);
    if(sweep){
      // String 6 is at the bottom of TAB. Downstrums move towards string 1,
      // so the arrow on paper points up, as in the interactive editor.
      const sign=up?1:-1;
      const a=y(up?highest:bottom)-sign*1.2;
      const b=y(up?bottom:highest)+sign*2;
      p.line(arrow,a,arrow,b,1);
      p.line(arrow,b,arrow-2.1,b-4*sign,1);p.line(arrow,b,arrow+2.1,b-4*sign,1);
      if(action.gentle || cut)p.text(cut?'切':'柔',x,top-4,6.3,middle);
      if(cut)cross(p,arrow,(a+b)/2,2.6,1.2);
    }
    for(const n of strings){
      if(sweep && !pin(n) && !sparse)continue;
      const xx=sweep?x-2:x,yy=y(n);
      if(pin(n)){
        const fret=T.fret(c,n);
        p.rect(xx-(fret>=10?4.7:2.8),yy-2.85,fret>=10?9.4:5.6,5.7,1);
        p.text(fret,xx,yy+2.52,7.3,middle);
      }else{
        p.rect(xx-2.8,yy-2.9,5.6,5.8,1);
        cross(p,xx,yy,1.91);
      }
    }
  }
  function duration(p,notes,origin,y){
    function connected(a,b,level){
      return a && b && a.beams>=level && b.beams>=level && Math.floor(a.tick/T.TICKS)===Math.floor(b.tick/T.TICKS);
    }
    for(const [i,s] of notes.entries()){
      const x=origin+s.x,previous=notes[i-1],next=notes[i+1];
      if(!s.whole)p.line(x,y+3,x,y+14,.68);
      if(s.half){
        p.circle(x,y+4,2,true,1);
        p.circle(x,y+4,2,false,.08,.85);
      }
      if(s.dotted)p.circle(x+3.5,y+7,1);
      for(let level=1;level<=s.beams;level++){
        const yy=y+14-3.1*(level-1);
        if(connected(s,next,level))p.line(x,yy,origin+next.x,yy,1.63);
        else if(!connected(previous,s,level)){
          const sign=connected(previous,s,1) && !connected(s,next,1)?-1:1;
          p.line(x,yy,x+sign*4,yy,1.55);
        }
      }
    }
    for(const [i,s] of notes.entries()){
      const pulse=Math.floor(s.tick/T.TICKS);
      if(!s.triplet || (i && Math.floor(notes[i-1].tick/T.TICKS)===pulse))continue;
      const last=notes.findLast(n=>Math.floor(n.tick/T.TICKS)===pulse);
      const mid=origin+(s.x+last.x)/2;
      p.rect(mid-3,y+10,6,8,1);
      p.text('3',mid,y+16.5,7,middle);
    }
  }
  function rest(p,x,top,s){
    // Zero on any string means open string, so use a rest sign here.
    const y=top+lane*2.5;
    if(s.half){
      p.rect(x-3.2,y+(s.whole?-lane/2:lane/2-3),6.4,3);
    }else if(s.beams){
      p.line(x+2.8,y-5,x-1.6,y+6,.95);
      for(let n=0;n<s.beams;n++){
        p.circle(x-1.7-n,y-4+3*n,1.25);
        p.line(x-1.7-n,y-3+3*n,x+2.8-n,y-5+3*n,.95);
      }
    }else{
      p.line(x-2,y-7,x+1.8,y-3,1.1);
      p.line(x+1.8,y-3,x-1.6,y+1,2);
      p.line(x-1.6,y+1,x+2,y+5,1.1);
      p.line(x+2,y+5,x-2,y+4,1.35);
      p.line(x-2,y+4,x-.6,y+7,1.1);
    }
  }

  function staff(p,row,y,count){
    const top=y+row.above,bottom=top+lane*5;
    const signature=row.group[0].bar.pattern.signature;
    const [a,b]=signature.split('/');
    const left=pad+gutter;
    const right=left+row.group.reduce((sum,b)=>sum+b.width,0);
    for(let n=0;n<6;n++)p.line(left,top+lane*n,right,top+lane*n,.46,.27);
    for(let n=0;n<3;n++)p.text('TAB'[n],pad+4,top+9+n*10.2,9.8,middle);
    p.text(a,pad+18,top+13.5,12,middle);p.text(b,pad+18,top+28,12,middle);
    p.line(left,top,left,bottom,.8);
    let x=left;
    for(const {bar,cols,width} of row.group){
      p.text(bar.index+1,x+1,top-4,6.4,{ink:.37,width:10});
      for(const s of cols){
        const xx=x+s.x;
        if(s.chord){
          p.text(s.c.name,xx,y+9,10,{...middle,width:30});
          if(s.c.shape)diagram(p,s.c.shape,xx,y+17);
        }
        if(s.note){
          if(s.rest)rest(p,xx,top,s);
          else stroke(p,s.c,xx,top);
        }
        s.lines?.forEach((line,i)=>p.text(line,x+s.left,bottom+29+14*i,lyricSize,{width:s.width}));
      }
      duration(p,cols.filter(c=>c.note),x,bottom);
      x+=width;
      if(bar.index===count-1){
        p.line(x-3.5,top,x-3.5,bottom,.72);
        p.line(x,top,x,bottom,1.95);
      }else p.line(x,top,x,bottom,.77);
    }
  }
  function header(p,meta,w){
    const mid=w/2,artist=meta.artist?.trim();
    p.text(meta.title,mid,50,21,{...middle,width:w-2*pad});
    if(artist)p.text(artist,mid,68,10,{...center,ink:.27,width:w-2*pad});
    const base=artist?87:75,tuning=GuitarKeys.read(meta);
    const labels=[
      meta.key && '原调 '+GuitarKeys.label(meta.key),
      tuning.shapeKey && '选调 '+GuitarKeys.label(tuning.shapeKey),
      tuning.capo?'变调夹 '+tuning.capo+' 品':'不夹变调夹',
      tuning.shapeKey && '实调 '+GuitarKeys.label(GuitarKeys.heard(tuning))
    ].filter(Boolean);
    p.text(labels.join('      '),pad,base,9.5,{width:w-2*pad-90});
    p.text(meta.bpm+' BPM',w-pad,base,9.5,{bold:true,align:'right'});
    p.line(pad,base+8,w-pad,base+8,.75);
    return base+21;
  }
  async function pdf(track,sections,meta){
    if(!track.bars?.length)throw new Error('先添加和弦或单音，再导出六线谱。');
    const doc=GuitarPDF.create(),w=doc.width,h=doc.height;
    const rows=layout(track,sections,doc);
    if(!rows.some(r=>r.group))throw new Error('当前没有可以排版的小节。');
    const pages=[doc.page()];
    let p=pages[0],y=header(p,meta,w);
    for(const row of rows){
      if(y+row.height>h-45){
        p=doc.page();pages.push(p);
        p.text(meta.title,pad,33,10,{bold:true,width:w-2*pad-90});
        p.text('吉他弹唱谱',w-pad,33,9,{align:'right',ink:.36});
        p.line(pad,41,w-pad,41,.52,.4);
        y=55;
      }
      if(row.heading){
        p.rect(pad,y+1,2.4,10);
        p.text(row.heading,pad+8,y+10,10.5,{bold:true,width:w-2*pad-8});
      }
      if(row.text)p.text(row.text,pad,y+row.top+10,10,{width:w-2*pad,ink:.27});
      else staff(p,row,y+row.top,track.bars.length);
      y+=row.height;
    }
    pages.forEach((page,i)=>{
      page.line(pad,h-42,w-pad,h-42,.48,.64);
      page.text('× 按和弦拨弦    数字为品位    箭头从六弦到一弦为下扫，反向为上扫    柔 轻柔慢扫    切 切音',
        pad,h-26,8,{ink:.32,width:w-2*pad-60});
      page.text((i+1)+' / '+pages.length,w-pad,h-26,8.5,{align:'right',bold:true});
    });
    return doc.finish(meta.title);
  }
  function fromDraft(seed,resolve){
    const music=GuitarArranger.music(seed.music,resolve);
    const score=GuitarArranger.parse(seed.content);
    const track=GuitarArranger.timeline(score,music.byId(seed.pattern),music.byName);
    track.bars=T.tracks(track.items,music.chord);
    return pdf(track,score.sections,{...seed,bpm:seed.tempo,title:seed.title || '未命名曲谱'});
  }
  return {sequence,layout,pdf,fromDraft};
})();
