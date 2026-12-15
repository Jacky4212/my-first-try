'use strict';

// Timings refer to the original recording. A tempo/weak-upbeat correction
// can change the bars without changing the words or re-running recognition.
const GuitarLyrics=(()=>{
  const limit=100000;
  const clean=s=>String(s??'').replace(/[\u0000-\u001f\u007f]+/g,' ').trim();
  // ChordPro reserves square brackets. Literal brackets in a line of lyrics
  // must never insert, remove or retune a chord.
  const literal=s=>clean(s).replaceAll('[','［').replaceAll(']','］');
  function normalize(rows){
    if(!Array.isArray(rows) || rows.length>20000)return [];
    let total=0;
    const list=[];
    for(const row of rows){
      if(!Number.isInteger(row?.ms) || row.ms<0 || row.ms>86400000 || typeof row.text!=='string')continue;
      const text=literal(row.text);
      if(!text)continue;
      if((total+=text.length)>limit)return [];
      list.push({ms:row.ms,text});
    }
    return list.sort((a,b)=>a.ms-b.ms);
  }
  const stamp=/\[(\d{1,3}):([0-5]?\d)(?:[.:](\d{1,3}))?\]/g;
  const word=/<(\d{1,3}):([0-5]?\d)(?:[.:](\d{1,3}))?>/g;
  const toMs=match=>(Number(match[1])*60+Number(match[2]))*1000+Number((match[3]||'').padEnd(3,'0'));
  function parse(source){
    const str=source.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n').trimEnd();
    if(!str.trim())throw new Error('先粘贴歌词或选择歌词文件。');
    if(str.length>limit)throw new Error('歌词过长，请分段导入。');
    const rows=[],plain=[];
    let size=0;
    const offset=Number(str.match(/^\s*\[offset:\s*([+-]?\d+)\s*\]/im)?.[1]||0);
    for(const line of str.split('\n')){
      const times=Array.from(line.matchAll(stamp),toMs);
      if(!times.length){
        if(!/^\s*\[[a-z]+:.*\]\s*$/i.test(line))plain.push(...line.split(/[|｜]/).map(literal));
        continue;
      }
      const text=line.replace(stamp,'').trim();
      if((size+=times.length*(text.length+1))>limit)throw new Error('重复时间标签过多，请分段导入。');
      const pieces=[...text.matchAll(word)];
      for(const time of times){
        const start=time-offset;
        if(!pieces.length){
          rows.push({ms:start,text:literal(text),line:true});
          continue;
        }
        const prefix=literal(text.slice(0,pieces[0].index));
        if(prefix)rows.push({ms:start,text:prefix});
        pieces.forEach((m,i)=>{
          const textAt=m.index+m[0].length;
          rows.push({ms:toMs(m)+start-times[0],text:literal(text.slice(textAt,pieces[i+1]?.index))});
        });
      }
    }
    if(!rows.length && !plain.some(Boolean))throw new Error('没找到歌词正文。');
    return rows.length?{timed:true,rows:rows.sort((a,b)=>a.ms-b.ms)}:{timed:false,plain};
  }
  async function readFile(file){
    if(file.size>1024*1024)throw new Error('请选择小于 1 MB 的歌词文件。');
    const bytes=await file.arrayBuffer();
    const header=new Uint8Array(bytes,0,Math.min(2,bytes.byteLength));
    const charset=header[0]===255 && header[1]===254?'utf-16le':header[0]===254 && header[1]===255?'utf-16be':'utf-8';
    try{return new TextDecoder(charset,{fatal:true}).decode(bytes);}
    catch{
      try{return new TextDecoder('gb18030',{fatal:true}).decode(bytes);}
      catch{throw new Error('读不到歌词，请改用 UTF-8 文本或直接粘贴。');}
    }
  }
  const join=(left,right)=>left+(/[a-z0-9]$/i.test(left) && /^[a-z0-9]/i.test(right)?' ':'')+right;
  const startMs=b=>Math.round(b.time*1000);
  function indexAt(bars,ms){
    let l=0,r=bars.length;
    while(l<r){
      const m=(l+r)>>1;
      if(startMs(bars[m])<=ms)l=m+1;
      else r=m;
    }
    return l-1;
  }
  function group(bars,events){
    const result=bars.map(()=>'');
    for(const e of events||[]){
      const i=indexAt(bars,e.ms);
      if(i>=0)result[i]=join(result[i],e.text);
    }
    return result;
  }

  // Enhanced LRC has its own word timestamps. For line-only LRC, share
  // long phrases over the bars they overlap, never over an extended solo.
  function align(parsed,bars,{start=0,shift=0,spread=true,end=Infinity}={}){
    if(!bars.length)throw new Error('先添加小节再配歌词。');
    const events=[];
    let outside=0;
    if(!parsed.timed){
      if(!Number.isInteger(start) || start<0 || start>=bars.length)throw new Error('请选择有效的起始小节。');
      parsed.plain.forEach((text,i)=>{
        if(!text)return;
        if(start+i>=bars.length){outside++;return;}
        events.push({ms:startMs(bars[start+i]),text});
      });
    }else{
      for(const [i,row] of parsed.rows.entries()){
        const ms=row.ms+shift;
        if(!row.text)continue;
        if(ms<0 || ms>=end){outside++;continue;}
        const next=i+1<parsed.rows.length?parsed.rows[i+1].ms+shift:end;
        const parts=row.text.match(/[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*|[^\s]/gu)||[];
        const span=Math.min(next-ms,end-ms,parts.length*530);
        if(!row.line || !spread || parts.length<4 || !(span>0) || !Number.isFinite(span)){
          events.push({ms,text:row.text});continue;
        }
        let t=ms;
        parts.forEach((text,k)=>{
          if(!/^[，。！？；：、,.!?;…）”’]$/u.test(text))t=ms+Math.floor(k*span/parts.length);
          events.push({ms:t,text});
        });
      }
    }
    if(events.length>20000)throw new Error('歌词太长，请分段对齐。');
    const normalized=normalize(events);
    if(!normalized.length)throw new Error(outside?'歌词时间超出曲谱范围，请调整起点。':'没有能对齐的歌词，请检查文件内容。');
    return {events:normalized,lines:group(bars,normalized),outside};
  }
  function revise(bars,events,lines){
    const previous=group(bars,events);
    const changed=new Set();
    const extra=[];
    lines.forEach((line,i)=>{
      const text=literal(line);
      if(text===previous[i])return;
      changed.add(i);
      if(text)extra.push({ms:startMs(bars[i]),text});
    });
    const kept=events.filter(e=>!changed.has(indexAt(bars,e.ms)));
    const all=kept.concat(extra),result=normalize(all);
    if(all.length && !result.length)throw new Error('歌词太长，请分段对齐。');
    return result;
  }
  function merge(bars,previous,result,clear){
    if(clear)return result.events;
    const retained=previous.filter(e=>!result.lines[indexAt(bars,e.ms)]);
    const merged=normalize(retained.concat(result.events));
    if(!merged.length && result.events.length)throw new Error('歌词太长，请分段对齐。');
    return merged;
  }
  // Use the exact item that starts in this bar. Preserve untouched syllables
  // and all chord tokens, even if a previous chord crosses a bar line.
  const owners=b=>b.items.filter(item=>item.beat>=b.beat);
  const words=b=>owners(b).map(i=>i.text).join('');
  function patches(bars,lines){
    const changes=[];
    for(const [i,bar] of bars.entries()){
      if(lines[i]===undefined || clean(words(bar))===clean(lines[i]))continue;
      const items=owners(bar);
      if(!items.length)throw new Error('第 '+(i+1)+' 小节只有延续音，请先在该小节设置和弦。');
      items.forEach((item,j)=>{
        const text=j?'':literal(lines[i]);
        if(item.text!==text)changes.push({start:item.textAt,end:item.end,text});
      });
    }
    return changes;
  }
  function rawBars(data){
    const ms=data.pulse?.ms||[0];
    return data.bars.map((b,i)=>{
      const j=i*data.meter*2;
      return {time:(ms[j]??ms.at(-1)+(j-ms.length+1)*30000/data.tempo)/1000};
    });
  }
  return {normalize,parse,readFile,literal,align,group,revise,merge,rawBars,words,patches};
})();
