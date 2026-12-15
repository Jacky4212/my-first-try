'use strict';

// Editable reference arrangements for the chord-over-lyric images in this
// folder. The horizontal positions are hit targets, not a timing scale.
// Use the exact same timed chord tokens for the reader and local copies.
const GuitarCharts=(()=>{
  function introToken(marker,i) {
    const times=new Map();
    for(const n of angelIntro(i,0)){
      if(!times.has(n.beat))times.set(n.beat,{});
      times.get(n.beat)[n.string]=n.fret;
    }
    const steps=Array.from(times,([beat,frets])=>({
      beat,...GuitarTab.voicing('拨',Object.keys(frets).map(Number),frets)
    }));
    return '['+GuitarTab.encode(marker.name,{signature:'4/4',steps})+']';
  }

  function angel() {
    const intro=angelChords.slice(0,8).map(introToken).join('');
    const chorus=`{soc:副歌 A}
为何还[C:2]流动在心[G:2]扉日后只[Am:4]想抱着你
仍无[F:2]惧是落差[G:2]二万六千[C:4]里
就算再[F:2]三被下放[G:2]到绝地这[C:2]爱仍然不[Am:2]死
[F:4]我要共你一[G:4]起
{soc:副歌 B}
凡尘里[C:2]原是没先[G:2]知并没把[Am:4]握你愿意
忘怀[F:2]万丈夜空[G:2]在地上奔[C:4]驰
是你的[F:2]声音在诉[G:2]说幸运我[Em:2]盼搏你欢[Am:2]心
[F:4]你延续了这段情[G:4]史 能否听多一[C:4]次`;
    const content=`{sov:前奏}
${intro}
{sov:主歌 A}
原[C:4]谅我极像孩[G:4]子 [Am:4]梦万般的蠢[Em:4]事
从[F:4]天跌落凡间[C:4]的故事 [F:4]似已共你开[G:4]始
{sov:主歌 B}
[C:4]是你美丽如[G:4]斯 [Am:4]像夜深的天[Em:4]使
人[F:4]间发现纯真[C:4]的意义 [F:4]你已是我所[G:4]思
${chorus}
{sov:主歌 B}
[C:4]是我剩下零[G:4]分 [Am:4]没什么的可[Em:4]能
情[F:4]感已被回收[C:4]几百份 [F:4]我也冒要攀[G:4]登
${chorus}
{sov:尾奏}
孩[G:4]子喜欢傻[C:4]事`;
    return {content,positions:angelChords,targets:angelTargets,pattern:2};
  }

  function amani() {
    const hook='[C:3]Ama[G:1]ni [F:2]Naku[C:2]penda [F:2]Naku[G:2]penda [C:2]We We [C:2]';
    const turn=hook.replace('[C:2]We We [C:2]','[C:3]We We [F:0.5][G:0.5]');
    const content=`{sov:前奏}
[C:2][G:2][F:2][C:2][C:2][G:2][F:2][C:2]
{sov:引子}
${hook}
${hook}
{sov:主歌 A}
[C:4]他主宰世上[G:4]一切 他的歌唱[Am:4]出爱 他的真理[G:4]遍布这地球
[C:4]他怎么一去[G:4]不返 他可否会[Am:4]感到 烽烟掩盖[G:4]天空与未来
{soc:副歌}
无助与冰冻[C:4]的眼神 流泪看天际[G:4]带悲愤
是控诉战[Am:3]争到最后伤痛是儿[G:0.5]童 [F:0.5]我向[G:4]世界呼叫
${hook}
${hook}
{sov:主歌 B}
[C:4]天 天空可见飞[G:4]鸟 惊慌展翅[Am:4]飞舞 穿梭天际[G:4]只想觅自由
[C:4]心 千亿颗爱[G:4]心碎 今天一切[Am:4]厄困 仿佛真理[G:4]消失在地球
{soc:副歌 B}
权力与拥有[C:4]的斗争 愚昧与偏见[G:4]的争斗
若这里战[Am:3]争到最后 怎会是和[G:0.5]平 [F:0.5]我向[G:4]世界呼叫
${turn}
${hook}`;
    const refrain=[76,172,225,338,487,601,750,915];
    const positions=coordinates([
      [616,337,388,438,487,587,639,690,740],
      [721,...refrain],[868,...refrain],[1166,76,302,599,869],[1460,75,302,599,869],
      [1906,301,675],[2053,270,616,673,765],[2200,...refrain],[2347,...refrain],
      [2645,76,361,613,884],[2939,75,316,613,884],[3384,301,675],
      [3531,270,630,687,780],[3678,...refrain,979],[3972,...refrain]
    ]);
    return {content,positions,pattern:2};
  }

  function coldday() {
    const content=`{sov:主歌 A}
[Am:4]如果伤感 比快[E:4]乐更深 但愿我[Dm:4]一样 伴你[Am:4]行
[F:4]当抬头迎面 总有[C:4]密云 只要认[Dm:4]得你 再没有遗[E:4]憾
{sov:主歌 B}
[Am:4]如果苦笑 比眼[E:4]泪更真 但愿笑[Dm:4]声 像一滴滴[Am:4]吻
[F:4]如明日好景 忽[C:4]远忽近 仍愿[F:2]抱着这份[G:2]情 没疑[Am:4]问
{sov:主歌 C}
任面前[G:4]时代 再低气[Am:4]温 多么的庆[E:4]幸 长夜无需一个[Am:4]人
任未来[F:4]存在 那个可[C:4]能 和你亦[Dm7:4]是 最后那对变[E:4]更
{soc:副歌}
唯愿[C:4]在 剩余光线面[G:4]前 留下[Dm:4]两眼 为见你一[Am:4]面
仍然能[F:4]相拥 才不怕[C:4]骤变 但怕思[G:4]念
唯愿[C:4]会 及时拥抱入[G:4]眠 留住[Dm:4]这世上 最暖一[Am:4]面
茫茫人[F:2]海 取暖度[Fm:2]过 最冷一[C:4]天`;
    const positions=coordinates([
      [734,90,358,660,852],[881,74,404,660,926],[1179,90,358,660,897],[1326,74,360,597,780,942],
      [1625,212,464,687],[1773,90],[1919,210,450,670,926],[2217,165,451,615,897],
      [2364,210,450,690],[2511,165,451,615,897],[2658,209,418,599]
    ]);
    return {content,positions,pattern:24};
  }

  function coordinates(rows) {
    return rows.flatMap(([y,...xs])=>xs.map(x=>({x,y})));
  }
  const builders=new Map([['tianshi',angel],['amani',amani],['coldday',coldday]]);
  const cache=new Map();
  function get(id) {
    if(!builders.has(id))return null;
    if(!cache.has(id)){
      const {positions,content,targets=[],pattern}=builders.get(id)();
      const track=GuitarArranger.timeline(GuitarArranger.parse(content),GuitarRhythms.byId(pattern));
      const markers=track.items.map((item,i)=>({
        ...positions[i],name:item.chord,beat:item.beat,duration:item.duration
      }));
      cache.set(id,{content,markers,targets,pattern,bars:track.beats/4});
    }
    return cache.get(id);
  }
  function hit(chart,x,y) {
    const notes=chart.targets.flat().filter(n=>Math.abs(x-n.x)<30 && Math.abs(y-n.y)<27);
    const nearest=(candidates,distance)=>candidates.reduce((a,b)=>distance(a)<=distance(b)?a:b);
    if(notes.length)return nearest(notes,n=>Math.hypot(x-n.x,y-n.y)).beat;
    const marks=chart.markers.filter(m=>y-m.y>=-45 && y-m.y<=85);
    if(!marks.length)return null;
    const row=nearest(marks,m=>Math.abs(y-m.y)).y;
    return nearest(marks.filter(m=>m.y===row),m=>Math.abs(x-m.x)).beat;
  }
  function render(chart,pattern,chord,capo,tempo) {
    const score=GuitarArranger.parse(chart.content);
    const track=GuitarArranger.timeline(score,pattern);
    return GuitarTab.tracks(track.items,chord).map((bar,i)=>({
      // Preserve the original intro's release lengths and dynamics.
      notes:chart.targets[i]?angelIntro(i,capo):GuitarArranger.barNotes(bar,capo,tempo,chord)
    }));
  }
  function sheet(song,pattern,capo,tempo){
    return {title:song.title,artist:song.artist,shapeKey:'C',key:GuitarKeys.add('C',capo),
      tempo,capo,pattern:pattern.id,content:get(song.id).content};
  }
  return {has:id=>builders.has(id),get,hit,render,sheet};
})();
