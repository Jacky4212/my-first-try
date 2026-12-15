'use strict';

// Lay out complete attacks in their own columns. Closely spaced notes can
// scroll inside a measure, instead of drawing two frets on top of each other.
function renderTab(data) {
  const wrap=document.getElementById('tscAtRender');
  wrap.replaceChildren();
  const meter=data.meter || 4;
  let omitted=0;
  const fragment=document.createDocumentFragment();
  for(const [index,bar] of data.bars.entries()){
    const groups=GuitarTranscription.group(bar.notes,meter,data.demo);
    const ticks=new Set([...groups.keys(),...bar.changes.map(c=>GuitarTab.ticks(c.beat))]);
    if(!ticks.size)ticks.add(0);
    const ordered=[...ticks].sort((a,b)=>a-b);
    const slots=ordered.map(tick=>({tick,notes:GuitarTranscription.assign(groups.get(tick)||[])}));
    const labels=bar.changes.map(c=>c.name);
    const changes=labels.join('  →  ');
    const holder=document.createElement('div'), measure=document.createElement('button');
    holder.className='tsc-measure-scroll';
    measure.className='tab-measure';
    measure.dataset.barIdx=index;
    measure.setAttribute('aria-label','从第 '+(index+1)+' 小节 '+changes+' 开始播放');
    const canvas=document.createElement('canvas');
    const left=31,top=48,gap=20,height=169;
    const labelsAt=new Map(bar.changes.map(c=>[GuitarTab.ticks(c.beat),c.name]));
    let right=left;
    for(const slot of slots){
      slot.chord=labelsAt.get(slot.tick);
      const radius=slot.chord?Math.max(12,slot.chord.length*5.5+5):11.5;
      slot.min=right+radius;
      right+=2*radius;
    }
    const width=Math.max(260,Math.ceil(right+12));
    const pad=width-right-12;
    for(const slot of slots){
      slot.x=slot.min+pad*slot.tick/(meter*12);
      omitted+=(groups.get(slot.tick)?.length || 0)-slot.notes.length;
    }
    const dpr=Math.min(2,Math.max(1.5,window.devicePixelRatio || 1));
    canvas.width=width*dpr;canvas.height=height*dpr;
    if(width>260)measure.style.minWidth=width+'px';
    canvas.setAttribute('aria-hidden','true');
    const ctx=canvas.getContext('2d');
    ctx.scale(dpr,dpr);
    function text(content,x,y,size,color,align='center'){
      ctx.fillStyle=color;
      ctx.font='650 '+size+'px "Score Latin",sans-serif';
      ctx.textAlign=align;
      ctx.fillText(content,x,y);
    }
    text(String(index+1).padStart(2,'0'),12,25,13,'#b8b8d0','left');
    const marked=slots.filter(s=>s.chord);
    for(const slot of marked)text(slot.chord,slot.x,27,16,'#ffafd0');
    for(let s=0;s<6;s++){
      const y=top+s*gap;
      ctx.beginPath();
      ctx.moveTo(left,y);ctx.lineTo(width-9,y);
      ctx.strokeStyle=s>=3?'#b1b3cc':'#858ba6';
      ctx.lineWidth=s>=3?1.4:1;
      ctx.stroke();
      text('eBGDAE'[s],left-9,y+4,13,'#c4c8e0','right');
    }
    for(let beat=1;beat<meter;beat++){
      const next=slots.find(s=>s.tick>=beat*12);
      const prev=slots.findLast(s=>s.tick<beat*12);
      const x=Math.min((next?.x??width)-12,Math.max((prev?.x??left)+12,left+(width-left-10)*beat/meter));
      ctx.setLineDash([2,4]);
      ctx.beginPath();ctx.moveTo(x,top-6);ctx.lineTo(x,top+5*gap+6);
      ctx.strokeStyle='#858ba6';ctx.lineWidth=.65;ctx.stroke();ctx.setLineDash([]);
    }
    for(const slot of slots)for(const n of slot.notes){
      const y=top+(n.string-1)*gap;
      ctx.beginPath();ctx.arc(slot.x,y,n.fret>9?10:8,0,Math.PI*2);
      ctx.fillStyle=n.fret===0?'#282d45':'#cbb6f9';ctx.fill();
      text(String(n.fret),slot.x,y+4.5,13,n.fret===0?'#aae3fb':'#201937');
    }
    measure.beatAt=event=>{
      if(!event.detail)return 0;
      const rect=canvas.getBoundingClientRect();
      const x=(event.clientX-rect.left)*width/rect.width;
      if(x<left)return 0;
      const targets=(event.clientY-rect.top)*height/rect.height<top-15 && marked.length?marked:slots;
      return targets.reduce((best,s)=>Math.abs(s.x-x)<Math.abs(best.x-x)?s:best).tick/12;
    };
    measure.append(canvas);
    holder.append(measure);fragment.append(holder);
  }
  wrap.append(fragment);
  return omitted;
}
