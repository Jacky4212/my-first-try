'use strict';

// Render from the saved events (including offbeat changes), never from a
// screenshot of one viewport. Long arrangements fit the canvas limits.
const GuitarTabPrint = (() => {
  function render(track,sections,meta) {
    const T=GuitarTab;
    const canvas=document.createElement('canvas'), ctx=canvas.getContext('2d');
    const family=getComputedStyle(document.body).fontFamily;
    const margin=40, gap=22, columns=track.bars.length>1 ? 2 : 1;
    const width=columns===2 ? 1240 : 760;
    const barWidth=(width-margin*2-gap*(columns-1))/columns;
    const rows=[];
    const font=(size,weight)=>weight+' '+size+'px '+family;
    function lines(words,max,size=18) {
      ctx.font=font(size,480);
      const result=[];
      let line='';
      for (const word of Array.from(words)) {
        if (line && ctx.measureText(line+word).width>max) {result.push(line); line='';}
        line+=word;
      }
      if (line) result.push(line);
      return result;
    }
    let height=132;
    for (const [index,section] of sections.entries()) {
      const bars=track.bars.filter(b=>b.section===index);
      if (!bars.length && !section.lines.length) continue;
      rows.push({y:height,heading:section.label || '主歌',signature:section.pattern.signature});
      height+=53;
      let pair=[];
      function flush() {
        if (!pair.length) return;
        const h=268+Math.max(...pair.map(entry=>entry.words.length))*27;
        rows.push({y:height,pair,h});
        height+=h+gap;
        pair=[];
      }
      for (const line of section.lines) {
        const extra=line.type==='comment' ? line.text : (!line.segments?.[0]?.chord && line.segments?.[0]?.text);
        if (extra) {
          flush();
          for (const str of lines(extra,width-2*margin)) {
            rows.push({y:height,plain:str}); height+=34;
          }
        }
        for (const item of line.segments || []) {
          for (const bar of item.bars || []) {
            const text=bar.items.filter(i=>i.beat>=bar.beat).map(i=>i.text).join('');
            pair.push({bar,words:lines(text,barWidth-42)});
            if (pair.length===columns) flush();
          }
        }
      }
      flush();
    }
    height+=52;
    const scale=Math.min(2,Math.sqrt(15500000/(width*height)),16000/height);
    canvas.width=Math.ceil(width*scale); canvas.height=Math.ceil(height*scale);
    ctx.scale(scale,scale);
    ctx.fillStyle='#191b2c'; ctx.fillRect(0,0,width,height);
    ctx.textBaseline='middle';
    function text(value,x,y,size=18,color='#f1edf9',weight=550,max=width-margin*2,align='left') {
      ctx.fillStyle=color; ctx.font=font(size,weight); ctx.textAlign=align;
      ctx.fillText(value,x,y,max);
    }
    function stroke(x1,y1,x2,y2,color,w=1.2) {
      ctx.beginPath(); ctx.moveTo(x1,y1); ctx.lineTo(x2,y2);
      ctx.strokeStyle=color; ctx.lineWidth=w; ctx.stroke();
    }
    function barAt(entry,x,y,h) {
      const {bar,words}=entry;
      const left=x+46, right=x+barWidth-22, top=y+95, lane=23;
      ctx.fillStyle='#25283f';
      ctx.beginPath();ctx.roundRect(x,y,barWidth,h,18);ctx.fill();
      const title=GuitarTabEditor.rhythmName(bar);
      text(String(bar.index+1).padStart(2,'0'),x+18,y+26,16,'#c2beda',600);
      text(title+'   '+bar.pattern.signature,right,y+26,16,'#aeccdf',550,barWidth-90,'right');
      for (let n=0;n<6;n++) {
        const lineY=top+n*lane;
        text(n+1,left-18,lineY,13,'#c2beda',520,20,'center');
        stroke(left,lineY,right,lineY,'#808299');
      }
      for (const xx of [left,right]) stroke(xx,top,xx,top+lane*5,'#a1a5bd',2.5);
      const unit=(right-left)/T.ticks(bar.duration);
      for (const [i,cell] of bar.cells.entries()) {
        const cellWidth=((bar.cells[i+1]?.tick??T.ticks(bar.duration))-cell.tick)*unit;
        const mid=left+cell.tick*unit+cellWidth/2;
        if (cell.change) {
          const next=bar.cells.findIndex((c,j)=>c.change && j>i);
          const space=((next<0?T.ticks(bar.duration):bar.cells[next].tick)-cell.tick)*unit;
          text(T.label(cell),mid-Math.min(13,cellWidth*.45),y+49,20,'#dec6ff',720,space-1);
        }
        text(T.count(bar,cell),mid,y+73,14,cell.tick%12?'#bebbd5':'#f1edf9',600,cellWidth,'center');
        const strum=T.isStrum(cell.action.symbol);
        const tint=strum?'#dbc6ff':cell.action.symbol==='品'?'#ffacd0':'#ace1ef';
        if (strum && cell.strings.length>1) stroke(mid,top+lane*(Math.min(...cell.strings)-1),mid,top+lane*(Math.max(...cell.strings)-1),'#b39cda',1.5);
        for (const string of cell.strings) {
          const noteY=top+lane*(string-1);
          const fret=cell.action.symbol==='×'?'×':T.fret(cell,string);
          ctx.fillStyle='#25283f';ctx.fillRect(mid-11,noteY-10,22,20);
          text(fret,mid,noteY,17,T.pinned(cell.action,string)?'#ffacd0':tint,720,Math.min(22,cellWidth-1),'center');
        }
        const action=GuitarTabEditor.glyph(cell);
        text(action,mid,y+239,strum?21:15,cell.action.symbol==='·'?'#b5afcf':tint,600,cellWidth-1,'center');
      }
      words.forEach((line,i)=>text(line,x+21,y+269+i*27,18,'#f1edf9',480,barWidth-42));
    }
    text(meta.title || '未命名曲谱',margin,52,34,'#f1edf9',730,width-margin*2-138);
    text('六线谱',width-margin,52,22,'#d1bdfd',680,125,'right');
    const subtitle=[meta.artist,meta.key && '原调 '+meta.key,meta.tuning || (meta.capo?'变调夹 '+meta.capo+' 品':'不夹'),meta.bpm+' BPM',track.bars.length+' 小节'];
    text(subtitle.filter(Boolean).join('   ·   '),margin,96,18,'#b9c9e6',520);
    stroke(margin,124,width-margin,124,'#4a4964');
    for (const row of rows) {
      if (row.heading) text(row.heading,margin,row.y+23,21,'#91e3c8',670);
      else if (row.plain) text(row.plain,margin,row.y+13,18,'#cac7dd');
      else row.pair.forEach((entry,i)=>barAt(entry,margin+i*(barWidth+gap),row.y,row.h));
    }
    const down=GuitarRhythms.scoreSymbols('↓'), up=GuitarRhythms.scoreSymbols('↑');
    text('上方为 1 弦，数字为相对品位　·　'+down+' 下扫 6 → 1　'+up+' 上扫 1 → 6　× 切音　· 空拍',margin,height-28,15,'#babbd0',490);
    return canvas;
  }
  return {render};
})();
