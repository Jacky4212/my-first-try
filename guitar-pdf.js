'use strict';

// A4 writer for guitar charts. Lines and musical symbols stay vector sharp.
// Only the characters used in this chart are embedded. Each glyph is a
// high-resolution monochrome mask with a Unicode map for search and copy.
// No external font, CDN, server or print driver is required.
const GuitarPDF=(()=>{
  const width=595.28, height=841.89, em=160;
  const num=n=>String(Math.round(n*1000)/1000);
  const byte=n=>n.toString(16).padStart(2,'0');
  const unicode=text=>text.split('').map(c=>c.charCodeAt(0).toString(16).padStart(4,'0')).join('');
  const chars=s=>Array.from(String(s).replace(/[\u0000-\u001f\u007f]/g,' '));
  const hex=Array.from({length:256},(_,n)=>byte(n));
  function create(){
    const canvas=document.createElement('canvas');
    canvas.width=512; canvas.height=320;
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    if(!ctx)throw new Error('此浏览器无法绘制中文，请换用新版浏览器。');
    const pages=[],fonts=[],cache=[new Map(),new Map()];
    function select(bold){
      ctx.font=(bold?'700 ':'400 ')+em+'px Arial, "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", "Heiti SC", sans-serif';
    }
    function glyph(char,bold){
      const map=cache[+bold];
      if(map.has(char))return map.get(char);
      select(bold);
      const metrics=ctx.measureText(char);
      const g={char,width:Math.round(metrics.width),metrics};
      map.set(char,g);
      return g;
    }
    function measure(text,size,bold=false){
      return chars(text).reduce((sum,c)=>sum+glyph(c,bold).width,0)*size/em;
    }
    function mask({metrics:m,char,width:advance}){
      const left=-Math.ceil(m.actualBoundingBoxLeft)-2, top=Math.ceil(m.actualBoundingBoxAscent)+2;
      const w=Math.ceil(m.actualBoundingBoxRight)+2-left, h=Math.ceil(m.actualBoundingBoxDescent)+2+top;
      if(!char.trim() || w<=0 || h<=0)return advance+' 0 0 0 0 0 d1';
      ctx.clearRect(0,0,w,h);
      ctx.fillText(char,-left,top);
      const {data}=ctx.getImageData(0,0,w,h);
      const bits=[];
      for(let y=0;y<h;y++)for(let x=0;x<w;x+=8){
        let n=0;
        for(let i=0;i<8 && x+i<w;i++){
          if(data[((y*w+x+i)*4)+3]>=112)n|=128>>i;
        }
        bits.push(hex[n]);
      }
      return [advance,0,left,top-h,left+w,top,'d1\nq',w,0,0,h,left,top-h,
        'cm\nBI /W',w,'/H',h,'/IM true /BPC 1 /D [1 0] /F /AHx ID\n'+bits.join('')+'>\nEI\nQ'].join(' ');
    }
    function page(){
      const ops=['1 J 1 j'];
      pages.push(ops);
      const point=(x,y)=>num(x)+' '+num(height-y);
      function line(x1,y1,x2,y2,thick=.6,ink=.1){
        ops.push([num(ink),'G',num(thick),'w',point(x1,y1),'m',point(x2,y2),'l S'].join(' '));
      }
      function rect(x,y,w,h,ink=.1){
        ops.push([num(ink),'g',point(x,y+h),num(w),num(h),'re f'].join(' '));
      }
      function circle(x,y,r,filled=true,ink=.1,thick=.5){
        const k=r*.552285;
        ops.push([num(ink),filled?'g':'G',num(thick),'w',point(x+r,y),'m',
          point(x+r,y-k),point(x+k,y-r),point(x,y-r),'c',
          point(x-k,y-r),point(x-r,y-k),point(x-r,y),'c',
          point(x-r,y+k),point(x-k,y+r),point(x,y+r),'c',
          point(x+k,y+r),point(x+r,y+k),point(x+r,y),'c',filled?'f':'S'].join(' '));
      }
      function text(value,x,y,size=10,{bold=false,align='left',width:max=Infinity,ink=.08}={}){
        const letters=chars(value).map(c=>glyph(c,bold));
        if(!letters.length || max<=0)return;
        const length=letters.reduce((w,g)=>w+g.width,0)*size/em;
        if(!length)return;
        const scale=Math.min(1,max/length);
        x-=scale*length*(align==='center'?.5:align==='right'?1:0);
        ops.push([num(ink),'g BT',num(scale),0,0,1,point(x,y),'Tm'].join(' '));
        let current,encoded='';
        function emit(){
          if(encoded)ops.push('/'+current.id+' '+num(size)+' Tf <'+encoded+'> Tj');
          encoded='';
        }
        for(const g of letters){
          if(!g.font){
            let font=fonts.find(f=>f.bold===bold && f.glyphs.length<220);
            if(!font){font={id:'F'+(fonts.length+1),bold,glyphs:[]};fonts.push(font);}
            g.font=font;
            g.code=byte(font.glyphs.push(g));
          }
          if(current!==g.font){emit();current=g.font;}
          encoded+=g.code;
        }
        emit();
        ops.push('ET');
      }
      return {line,rect,circle,text};
    }
    async function finish(title){
      const objects=[null];
      const put=body=>{objects.push(body);return (objects.length-1)+' 0 R';};
      const stream=value=>put({value});
      const root=put('<< /Type /Catalog /Pages 2 0 R >>'),tree=put(null);
      const info=put('<< /Title <feff'+unicode(title)+'> >>');
      const definitions=[];
      for(const font of fonts){
        select(font.bold);
        const glyphs=font.glyphs,n=glyphs.length;
        const names=glyphs.map((g,i)=>'/g'+(i+1));
        const entries=glyphs.map((g,i)=>names[i]+' '+stream(mask(g)));
        const map=['/CIDInit /ProcSet findresource begin 12 dict begin begincmap',
          '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def',
          '/CMapName /'+font.id+'-UCS def /CMapType 2 def',
          '1 begincodespacerange <00> <ff> endcodespacerange'];
        for(let i=0;i<n;i+=100){
          const group=glyphs.slice(i,i+100);
          map.push(group.length+' beginbfchar',...group.map(g=>'<'+g.code+'> <'+unicode(g.char)+'>'),'endbfchar');
        }
        map.push('endcmap CMapName currentdict /CMap defineresource pop end end');
        const ref=put(['<< /Type /Font /Subtype /Type3 /FontBBox [-180 -160 512 256]',
          '/FontMatrix ['+1/em+' 0 0 '+1/em+' 0 0] /Resources << >>',
          '/CharProcs << '+entries.join(' ')+' >>',
          '/Encoding << /Type /Encoding /Differences [1 '+names.join(' ')+'] >>',
          '/FirstChar 1 /LastChar '+n+' /Widths ['+glyphs.map(g=>g.width).join(' ')+']',
          '/ToUnicode '+stream(map.join('\n'))+' >>'].join('\n'));
        definitions.push('/'+font.id+' '+ref);
      }
      const resources=put('<< /Font << '+definitions.join(' ')+' >> >>');
      const kids=pages.map(ops=>put('<< /Type /Page /Parent '+tree+
        ' /MediaBox [0 0 '+width+' '+height+'] /Resources '+resources+' /Contents '+stream(ops.join('\n'))+' >>'));
      objects[2]='<< /Type /Pages /Count '+pages.length+' /Kids ['+kids.join(' ')+'] >>';
      // All PDF operators, titles and identifiers are ASCII. Raw compressed
      // streams are counted in bytes so offsets also work for CJK scores.
      const chunks=[],offsets=[];
      let size=0;
      function append(value){chunks.push(value);size+=value.length;}
      append('%PDF-1.4\n');
      for(let i=1;i<objects.length;i++){
        offsets.push(String(size).padStart(10,'0')+' 00000 n \n');
        append(i+' 0 obj\n');
        const obj=objects[i];
        if(typeof obj==='string')append(obj);
        else{
          let data=obj.value,filter='';
          if(typeof CompressionStream==='function' && data.length>512){
            const bytes=new Blob([data]).stream().pipeThrough(new CompressionStream('deflate'));
            data=new Uint8Array(await new Response(bytes).arrayBuffer());
            filter=' /Filter /FlateDecode';
          }
          append('<< /Length '+data.length+filter+' >>\nstream\n');
          append(data);append('\nendstream');
        }
        append('\nendobj\n');
      }
      const xref=size;
      append('xref\n0 '+objects.length+'\n0000000000 65535 f \n'+offsets.join(''));
      append('trailer\n<< /Size '+objects.length+' /Root '+root+' /Info '+info+' >>\nstartxref\n'+xref+'\n%%EOF\n');
      return new Blob(chunks,{type:'application/pdf'});
    }
    return {width,height,page,measure,finish};
  }
  return {create};
})();
