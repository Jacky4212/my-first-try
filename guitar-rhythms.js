'use strict';

// IDs are persisted in song settings and exported drafts. Section directives
// use names, so both keys must survive reordering or pruning the menus.
const GuitarRhythms = (() => {
  const list = [], ids = new Map(), names = new Map();
  const storeKey = 'guitar-rhythms-v1';
  const meters = {'4/4':4, '3/4':3, '2/4':2, '6/8':2, '12/8':4};
  function makePattern(id, signature, title, symbols) {
    // 6/8 counts two dotted-quarter beats. Triplets in 4/4 still count four.
    const meter = meters[signature];
    const divisions = symbols.length / meter;
    const counts = {2:['','&'], 3:['','&','a'], 4:['','e','&','a']}[divisions];
    const steps = Array.from(symbols, (symbol, i) => ({
      symbol,
      beat:(i + (id === 9 && i % 2 ? 1/3 : 0)) / divisions,
      count:signature.endsWith('/8') ? (divisions === 6 ? (i % 2 ? '&' : i / 2 + 1) : i + 1)
        : counts[i % divisions] || Math.floor(i / divisions) + 1
    }));
    const name = signature + ' · ' + title;
    return {id, signature, title, name, meter, steps, symbols, divisions};
  }
  function add(id, group, title, symbols, hint = '', oldTitle = '') {
    const signature = group.split(' ')[0];
    const bars = Array.isArray(symbols) ? symbols : [symbols];
    const pattern = makePattern(id, signature, title, bars[0]);
    if (bars.length===2) pattern.frames=[pattern.steps,makePattern(id,signature,title,bars[1]).steps];
    Object.assign(pattern, {group, hint, legacy:group.endsWith('旧版')});
    if (!pattern.legacy) list.push(pattern);
    ids.set(id, pattern);
    names.set(pattern.name, pattern);
    if (oldTitle) names.set(signature + ' · ' + oldTitle, pattern);
  }

  // One character per subdivision. A dot rings through without a new attack.
  const strum = '4/4 · 扫弦', pick = '4/4 · 指弹';
  add(0, strum, '四拍下扫', '↓·↓·↓·↓·', '《好好》的简易弹唱型。每拍扫一下。');
  add(43, strum, '下 下 下 下上', '↓·↓·↓·↓↑', '前三拍各下扫一次，第四拍下上各半拍。');
  add(1, strum, '八分交替', '↓↑↓↑↓↑↓↑', '《多远都要在一起》可用这种轻扫伴奏。');
  add(20, strum, '下 下上 × 2', '↓·↓↑↓·↓↑');
  add(21, strum, '下 下 下上 下上', '↓·↓·↓↑↓↑');
  add(37, strum, '下 下上 下上 下上', '↓·↓↑↓↑↓↑');
  add(2, strum, '民谣切分', '↓·↓↑·↑↓↑', '《晴天》副歌、《夜空中最亮的星》第 28 小节。第三拍空挥，接反拍上扫。');
  add(23, strum, '切分加切音', '↓·×↑·↑×↑', '第二、四拍用掌根止住琴弦。');
  add(3, strum, '低音和弦交替', '低·↓↑低·↓↑');
  add(22, strum, '低弦起扫', '⇓···↓·↓↑⇓···↓·↓↑', '《后来》第 51、52 小节。第一、三拍只扫低音弦。');
  add(17, strum, '下－下下上下上下下下上', '↓···↓·↓↑↓↑↓·↓·↓↑', '《后来》副歌。第二、四拍是前八后十六，第三拍是前十六后八。');
  add(18, strum, '下－下下上', '↓···↓·↓↑', '第一下留两拍，第三拍下扫，第四拍下上各半拍。');
  add(19, strum, '下--下-下下上', '↓··↓·↓↓↑', '第二、三拍的后半拍下扫，第四拍下上各半拍。');
  // Hyphens in a spoken count are ambiguous. The written beats, not
  // characters in the title, determine every attack. Count 4+2+1+½+½.
  add(41, strum, '下----下--下-下上', ['↓·······','↓···↓·↓↑'],
    '数八个正拍。第一小节只扫一下，第二小节末尾的下上合占一拍。');
  add(42, strum, '下下下下上 · 一小节数八', '↓·······↓···↓·↓↑',
    '数八个半拍。第四拍是下、下上，末尾两下合占半拍。');
  add(44, strum, '下 下下上 × 2', '↓···↓·↓↑↓···↓·↓↑',
    '两拍一组。偶数拍的下、下上是前八后十六。');
  add(45, strum, '民谣切分 × 2', '↓·↓↑·↑↓↑↓·↓↑·↑↓↑',
    '两拍一组。每组第二拍正拍空挥，随后上、下、上。');
  add(46, strum, '下--下-下下上 × 2', '↓··↓·↓↓↑↓··↓·↓↓↑',
    '两拍一组。第一下占四分之三拍，末尾下上各四分之一拍。');

  add(24, pick, '53231323', '低3231323', '《滴答》《晴天》主歌的分解和弦。');
  add(10, pick, '53212321', '低3212321', '', '指弹分解');
  add(25, pick, '低423 循环', '低423低423', '《平凡之路》常用型。把 Em、C 各设为两拍，就能弹出 6423 5423。');
  add(26, pick, '5321 循环', '低321低321');
  add(36, pick, '54323423', '低4323423');
  add(27, pick, '53(12)3 循环', '低3双3低3双3');
  add(28, pick, '低音与二三弦', '齐4对4齐4对4', '《后来》第 9、10 小节。低音和二、三弦一起起拍。');
  add(38, pick, '低音与一二弦', '捏3双3捏3双3', '《唯一》《空白格》常用的同拨型。拇指和高音两弦一起起拍。');
  add(29, pick, '321 三连音', '321321321321', '《夜空中最亮的星》前奏。每拍均分三下，只弹高音弦。');

  add(30, '2/4 · 扫弦', '下 下上', '↓·↓↑');
  add(6, '2/4 · 扫弦', '进行曲', '低↓交↓');
  add(31, '2/4 · 指弹', '5321', '低321');
  add(39, '2/4 · 指弹', '5323', '低323');
  add(35, '2/4 · 指弹', '53(12)3', '低3双3');
  add(40, '3/4 · 扫弦', '三拍下扫', '↓·↓·↓·');
  add(4, '3/4 · 扫弦', '圆舞曲', '低·↓·↓·');
  add(32, '3/4 · 扫弦', '下 下上 下上', '↓·↓↑↓↑');
  add(12, '3/4 · 指弹', '532123', '低32123', '每小节三拍，每拍两下。', '指弹圆舞曲');
  add(33, '3/4 · 指弹', '532313', '低32313');
  add(5, '6/8 · 扫弦', '两大拍', '↓·↑↓·↑', '第 1、4 格下扫，每大拍分三格。');
  add(34, '6/8 · 扫弦', '六次下扫', '↓↓↓↓↓↓', '第一、四下稍重，其他四下轻扫。');
  add(13, '6/8 · 指弹', '532123', '低32123', '《同桌的你》这类六八拍歌曲可以试试这一型。每大拍三下。', '指弹分解');

  // Retired patterns remain playable only when restoring an existing selection.
  add(7, '4/4 · 旧版', '十六分切分', '↓··↑↓·↓↑·↑↓·↓↑↓↑');
  add(8, '4/4 · 旧版', '反拍止音', '·↑×↑·↑×↑');
  add(9, '4/4 · 旧版', '摇摆八分', '低↑↓↑交↑↓↑');
  add(11, '4/4 · 旧版', '指弹交替低音', '低2交1低3交2');
  add(14, '4/4 · 旧版', '同拨与交替低音', '合2交1低2交1');
  add(15, '4/4 · 旧版', '慢速十六分指弹', '低3212321交3212321');
  add(16, '12/8 · 旧版', '四组三连音', '低32交32低32交32');

  // Files and playback encode the picking hand (↓ goes from 6 to 1).
  // On a score string 1 is at the top, so its arrows point the other way.
  // Convert only the symbols being drawn, never a stored pattern or its ID.
  const scoreArrows = {'↓':'↑','↑':'↓','⇓':'⇑'};
  function scoreSymbols(symbols) {
    return symbols.replace(/[↓↑⇓]/gu, symbol => scoreArrows[symbol]);
  }

  const legend = {
    '↓':'下扫', '↑':'上扫', '⇓':'扫低音弦', '·':'延续前音', '×':'切音',
    '低':'按和弦选低音弦', '交':'交替低音', '双':'一、二弦同拨',
    '对':'二、三弦同拨', '齐':'低音与二、三弦同拨', '捏':'低音与一、二弦同拨', '合':'全部发声弦同拨'
  };
  function describe(pattern) {
    const steps=frames(pattern).flat();
    const used = new Set(steps.map(s => s.symbol));
    const text = Object.entries(legend).filter(([s]) => used.has(s)).map(([s, gloss]) => scoreSymbols(s) + ' ' + gloss);
    if (steps.some(s=>s.gentle)) text.push('柔 轻柔慢扫');
    if (steps.some(s=>s.strings)) text.push('选弦按实际弦号，品位跟随和弦');
    if (steps.some(s => /[1-6]/.test(s.symbol))) text.push('数字从最细的发声弦起算');
    return text.join('　');
  }
  // A saved rhythm contains only the picking hand. A typed fret describes a
  // pitch in the source song, not a fret to impose on every future chord.
  function gesture(step){
    const action={symbol:step.symbol==='品'?'拨':step.symbol};
    if (step.gentle) action.gentle=true;
    if (step.strings) action.strings=step.strings.slice().sort((a,b)=>b-a);
    return action;
  }
  function capture(bar) {
    return bar.cells.map(c=>({beat:c.tick/12,...gesture(c.action)}));
  }
  function frames(pattern){ return pattern.frames || [pattern.steps]; }
  function stepsAt(pattern,index=0) {
    return pattern.frames ? pattern.frames[index%pattern.frames.length] : pattern.steps;
  }
  function divisionsOf(steps,signature){
    const n=steps.length/meters[signature];
    return Number.isInteger(n) && steps.every((s,i)=>Math.round(s.beat*12)===i*12/n) ? n : 0;
  }
  function stepLabel(step){
    const glyph=step.symbol==='拨'?'':scoreSymbols(step.symbol);
    const strings=step.strings?.slice().sort((a,b)=>step.symbol==='↑'?a-b:b-a);
    return (step.gentle?'柔':'')+glyph+(strings?.join('') || '');
  }
  function caption(steps){
    return steps.map(stepLabel).join(' ');
  }
  function countAt(signature,tick){
    const part=tick%12;
    if(signature.endsWith('/8'))return tick%4?'&':1+tick/4;
    return part ? ({3:'e',4:'&',6:'&',8:'a',9:'a'})[part] || '+' : 1+Math.floor(tick/12);
  }
  function measureLabel(signature,bars=1){
    const count=meters[signature]*bars;
    return count+(signature.endsWith('/8')?' 大拍':' 拍');
  }
  function hits(steps){return steps.filter(s=>s.symbol!=='·').length;}
  // Re-gridding can keep the number of attacks yet move an offbeat.
  // Compare each measure separately so coincident ticks cannot mask a move.
  function gridWarning(before,after) {
    let lost=0, moved=0;
    before.forEach((ticks,i)=>{
      lost+=ticks.length-after[i].length;
      moved+=after[i].filter(t=>!ticks.includes(t)).length;
    });
    return [lost>0?'删去 '+lost+' 个弹奏点':'', moved?'移动 '+moved+' 个弹奏点':''].filter(Boolean).join('，');
  }
  // A beat can span several grid cells. Show the time to the next hand
  // movement, not the width of the first cell or the sample's release.
  function durations(steps,signature) {
    const points=steps.filter((s,i)=>!i || s.symbol!=='·');
    return points.map((s,i)=>{
      const start=Math.round(s.beat*12), end=Math.round((points[i+1]?.beat??meters[signature])*12);
      const label=({'↓':'下','↑':'上','⇓':'低扫','×':'切','·':'空'})[s.symbol] || stepLabel(s);
      return {start,ticks:end-start,label};
    });
  }
  function beatFraction(ticks) {
    const whole=Math.floor(ticks/12), rem=ticks%12;
    if (!rem) return String(whole);
    const part={2:'⅙',3:'¼',4:'⅓',6:'½',8:'⅔',9:'¾',10:'⅚'}[rem];
    return part ? (whole||'')+part : (whole?whole+'又':'')+rem+'/12';
  }
  function timingText(pattern) {
    const unit=pattern.signature.endsWith('/8')?'大拍':'拍';
    return frames(pattern).map(steps=>{
      const spans=durations(steps,pattern.signature);
      if (spans.length>1 && spans.every(s=>s.ticks===spans[0].ticks && s.label!=='空'))
        return '每下 '+beatFraction(spans[0].ticks)+' '+unit+' × '+spans.length;
      const values=spans.map(({label,ticks})=>label+' '+beatFraction(ticks)+unit);
      const half=values.length/2;
      if (Number.isInteger(half) && values.slice(half).every((v,i)=>v===values[i]))
        return '（'+values.slice(0,half).join('  ')+'）× 2';
      return values.join('  ');
    }).join(' ｜ ');
  }
  // Scale the picking pattern against an unchanged metronome. A one-bar
  // phrase played twice as fast repeats twice. A two-bar phrase fits once.
  function scaleTime(signature,bars,factor) {
    const length=meters[signature]*12;
    if (factor===2 && bars.length===2) throw new Error('两小节已是最长循环。');
    if (factor!==2 && factor!==.5) throw new Error('不支持这个时值比例。');
    const cycle=bars.length===1 && factor===.5 ? [bars[0],bars[0]] : bars;
    const out=Array.from({length:cycle.length*factor},()=>new Map([[0,{symbol:'·'}]]));
    cycle.forEach((steps,k)=>steps.forEach(s=>{
      const tick=(k*length+Math.round(s.beat*12))*factor;
      if (!Number.isInteger(tick)) {
        if (s.symbol==='·') return;
        throw new Error('再减半会落在现有精度之外，已保留原节奏。');
      }
      out[Math.floor(tick/length)].set(tick%length,gesture(s));
    }));
    return out.map(points=>Array.from(points,([tick,action])=>({beat:tick/12,...action})));
  }
  function validTitle(title){
    return typeof title==='string' && title.length<=24 && /^[^|{}\[\]\x00-\x1f]{1,24}$/u.test(title) && !!title.trim();
  }

  // Preserve exact tick positions and string selections in the pattern ID.
  // Reuse the validated tab grammar, excluding chords and fixed frets. One
  // or two measures form a cycle; the time signature never changes.
  function fromCode(signature,title,code){
    if (!Object.hasOwn(meters,signature) || !validTitle(title) ||
        typeof code!=='string' || !code.startsWith('@') || code.length>1500)return null;
    const parts=code.slice(1).split('~');
    if(parts.length>2)return null;
    const measures=[];
    for(const part of parts){
      const value=GuitarTab.decode('N.C.|'+signature+';'+part);
      if(!value || value.tab.steps.some(s=>s.chord || s.frets || s.fret!=null))return null;
      measures.push(value.tab.steps.map(s=>({...s,count:countAt(signature,Math.round(s.beat*12))})));
    }
    const name=signature+' · '+title.trim();
    return {id:name+' | '+code,signature,title:title.trim(),name,meter:meters[signature],
      steps:measures[0],symbols:measures[0].map(s=>s.symbol).join(''),
      divisions:divisionsOf(measures[0],signature),frames:measures,code,custom:true,group:'我的节奏'};
  }
  function sequence(signature,title,measures,preferCompact=false){
    if(!Array.isArray(measures) || ![1,2].includes(measures.length) ||
       !Object.hasOwn(meters,signature) || !validTitle(title))return null;
    const parts=[];
    for(const steps of measures){
      if(!Array.isArray(steps) || !steps.length || steps.length>meters[signature]*12 ||
        steps.some(s=>!s || typeof s.symbol!=='string' || s.symbol.length!==1 ||
          !Number.isFinite(s.beat) || Math.abs(s.beat*12-Math.round(s.beat*12))>1e-7 ||
          (s.strings && (!Array.isArray(s.strings) || !s.strings.length ||
            s.strings.some(n=>!Number.isInteger(n)||n<1||n>6)))))return null;
      const clean=steps.map(s=>({...gesture(s),beat:s.beat}));
      if(preferCompact && measures.length===1 && divisionsOf(clean,signature) && !clean.some(s=>s.strings || s.gentle)){
        const compact=custom(signature,title,clean.map(s=>s.symbol).join(''));
        if(compact)return compact;
      }
      parts.push(GuitarTab.encode('N.C.',{signature,steps:clean}).split(';')[1]);
    }
    return fromCode(signature,title,'@'+parts.join('~'));
  }
  function sameSteps(a,b){
    return a.length===b.length && a.every((s,i)=>Math.round(s.beat*12)===Math.round(b[i].beat*12) &&
      s.symbol===b[i].symbol && !!s.gentle===!!b[i].gentle && (s.strings?.join('')||'')===(b[i].strings?.join('')||''));
  }
  function rename(pattern,title){
    return pattern.code?fromCode(pattern.signature,title,pattern.code):custom(pattern.signature,title,pattern.symbols);
  }
  // A custom rhythm carries its own short, readable score. A later edit or
  // removal from the library cannot change archived songs or JSON backups.
  function custom(signature, title, symbols) {
    if (typeof signature !== 'string' || !Object.hasOwn(meters, signature) || typeof symbols !== 'string' ||
        !validTitle(title)) return null;
    const divisions = symbols.length / meters[signature];
    const allowed = signature === '12/8' ? [3] : signature === '6/8' ? [3,6] : [2,3,4];
    if (!allowed.includes(divisions) || /[^↓↑⇓·×低交双对齐捏合123456]/u.test(symbols)) return null;
    const id = signature + ' · ' + title.trim() + ' | ' + symbols;
    return {...makePattern(id, signature, title.trim(), symbols), custom:true, group:'我的节奏'};
  }
  function decode(value) {
    if (typeof value !== 'string' || value.length > 1560) return null;
    const parts = /^(\d+\/\d+) · (.+) \| (.+)$/.exec(value);
    return parts && (parts[3].startsWith('@') ? fromCode : custom)(parts[1],parts[2],parts[3]);
  }
  function library(strict = false) {
    try {
      const values = JSON.parse(localStorage.getItem(storeKey) || '[]');
      if (!Array.isArray(values)) throw new Error();
      const patterns = values.map(decode);
      if (strict && patterns.includes(null)) throw new Error();
      return patterns.filter(Boolean);
    } catch {
      if (strict) throw new Error('本地节奏库无法读取，已保留原来的内容。');
      return [];
    }
  }
  function writeLibrary(items) {
    try { localStorage.setItem(storeKey, JSON.stringify(items.map(p => p.id))); }
    catch { throw new Error('未能保存，请检查浏览器的本地存储。'); }
  }
  function save(pattern, replacedId) {
    const items = library(true).filter(p => p.id !== replacedId);
    if (pattern) {
      if (names.has(pattern.name) || items.some(p => p.name === pattern.name && p.id !== pattern.id)) {
        throw new Error('这个拍号下已有同名节奏，请换个名字。');
      }
      if (!items.some(p => p.id === pattern.id)) items.unshift(pattern);
    }
    writeLibrary(items);
  }
  function backup() {
    const patterns = library(true).map(({title,signature,symbols,code}) =>
      code ? {title,signature,code} : {title,signature,symbols});
    return {format:'guitar-rhythms',version:1,patterns};
  }
  function restore(data) {
    if (data?.format !== 'guitar-rhythms' || data.version !== 1 || !Array.isArray(data.patterns)) {
      throw new Error('请选用「导出全部」生成的节奏库 JSON 文件。');
    }
    // Validate first. No partially imported library if a record is malformed
    // or the browser cannot persist the final set.
    const incoming = data.patterns.map((row,i) => {
      const p = row && Object.hasOwn(row,'code') ? fromCode(row.signature,row.title,row.code)
        : custom(row?.signature,row?.title,row?.symbols);
      if (!p || !frames(p).some(hits)) throw new Error('第 ' + (i+1) + ' 个节奏无效，未更改本机节奏库。');
      return p;
    });
    const existing = library(true), known = new Map(names), added = [];
    for (const p of existing) known.set(p.name,p);
    let renamed = 0;
    for (const original of incoming) {
      let p = original, suffix = 1;
      while (known.has(p.name) && known.get(p.name).id !== p.id) {
        const tail = ' (' + (++suffix) + ')';
        const root = original.title.slice(0,24-tail.length).replace(/[\uD800-\uDBFF]$/,'').trimEnd();
        p = rename(original,root+tail);
      }
      if (known.has(p.name)) continue;
      known.set(p.name,p);
      added.push(p);
      if (suffix > 1) renamed++;
    }
    if (added.length) writeLibrary([...added, ...existing]);
    return {added:added.length, skipped:incoming.length-added.length, renamed};
  }
  // Saved songs pin only the presets they use. Keep the written timing
  // (including swing) even if the picker later offers a different pattern.
  // Custom IDs already contain their entire score.
  function pin(pattern) {
    const {id,signature,title}=pattern;
    const pack=steps=>({symbols:steps.map(s=>s.symbol).join(''),ticks:steps.map(s=>Math.round(s.beat*12))});
    const [first,second]=frames(pattern);
    return {id,signature,title,...pack(first),...(second?{second:pack(second)}:{})};
  }
  function fromPin(value) {
    if (!Number.isSafeInteger(value?.id) || value.id<0) return null;
    const {id,signature,title}=value;
    const bars=Object.hasOwn(value,'second') ? [value,value.second] : [value];
    for (const bar of bars) {
      const checked=custom(signature,title,bar?.symbols);
      if (!checked || !Array.isArray(bar.ticks) || bar.ticks.length!==bar.symbols.length ||
          bar.ticks.some((tick,i)=>!Number.isInteger(tick) || tick<0 || tick>=checked.meter*12 ||
            (i ? tick<=bar.ticks[i-1] : tick!==0))) return null;
    }
    const current=ids.get(id);
    if (current && current.signature===signature && current.title===title &&
        frames(current).length===bars.length && frames(current).every((steps,k)=>
          steps.length===bars[k].ticks.length && steps.every((s,i)=>
            s.symbol===bars[k].symbols[i] && Math.round(s.beat*12)===bars[k].ticks[i]))) return current;
    const [pattern,second]=bars.map(({symbols,ticks})=>{
      const p=makePattern(id,signature,title,symbols);
      p.steps.forEach((s,i)=>{s.beat=ticks[i]/12;s.count=countAt(signature,ticks[i]);});
      return p;
    });
    if (second) pattern.frames=[pattern.steps,second.steps];
    return {...pattern,group:'原谱保留',legacy:true};
  }
  function byId(id) { return decode(id) || ids.get(Number(id)) || ids.get(0); }
  function byName(name) { return names.get(name) || decode(name); }
  // Public entries are rhythm IDs, never Javascript or complete scores.
  // Decode them with the same grammar used for personal presets and drafts.
  let published={version:1,revision:-1,patterns:[]};
  function publicPattern(id) {
    const p=decode(id);
    if (!p || p.id!==id || !frames(p).some(hits) || names.has(p.name) ||
        /[\u2028\u2029\u202a-\u202e\u2066-\u2069]/u.test(p.title)) throw new Error('公共节奏格式或名称无效。');
    return {...p,group:'公共节奏',shared:true};
  }
  function catalogue(data) {
    if (!data || data.version!==1 || !Number.isSafeInteger(data.revision) || data.revision<0 ||
        !Array.isArray(data.patterns) || data.patterns.length>500) throw new Error('公共节奏库格式无效。');
    const patterns=data.patterns.map(publicPattern);
    if (new Set(patterns.map(p=>p.name)).size!==patterns.length) throw new Error('公共节奏库中有同名节奏。');
    return {version:1,revision:data.revision,patterns};
  }
  function loadCatalogue(data) {
    const next=catalogue(data);
    if(next.revision<=published.revision)return false;
    published=next;
    return true;
  }
  const shared=()=>published.patterns.slice();
  const revision=()=>published.revision;

  function fill(select, selected, {signature, inherit = false} = {}) {
    select.replaceChildren();
    if (inherit) select.add(new Option('跟随全曲', ''));
    const compatible = p => !signature || p.signature === signature;
    if (selected && !compatible(selected)) selected = null;
    const groups = new Map(), live=shared(), keys=new Set(live.map(p=>p.id));
    const choices = [...library().filter(p=>!keys.has(p.id)), ...live, ...list];
    if (selected) {
      const i=choices.findIndex(p=>p.id===selected.id);
      if (i<0) choices.push({...selected,group:'原谱保留'});
      else if (selected.legacy) choices[i]=selected;
    }
    for (const p of choices) {
      if (!compatible(p)) continue;
      if (!groups.has(p.group)) {
        const group = document.createElement('optgroup');
        group.label = p.legacy ? '原谱保留' : p.group;
        groups.set(p.group, group);
        select.append(group);
      }
      const option = new Option(p.name+(p.frames?.length===2?' · 两小节':''), p.id);
      option.title = [p.hint,timingText(p)].filter(Boolean).join(' ');
      groups.get(p.group).append(option);
    }
    if (selected) select.value = selected.id;
    else if (!inherit) select.value = 0;
  }
  return {list, byId, byName, publicPattern, catalogue, loadCatalogue, shared, revision, gesture, capture, sequence, frames, stepsAt, divisionsOf, stepLabel, caption, countAt, measureLabel, durations, beatFraction, timingText, scaleTime, hits, gridWarning, sameSteps, pin, fromPin, fill, describe, scoreSymbols, meters, custom, library, save, backup, restore, storeKey};
})();
