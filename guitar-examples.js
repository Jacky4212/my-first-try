'use strict';

// Built-in arrangements are templates. Only explicit Save creates a personal
// sheet, with a fresh local id. Keep the original shapes and patterns pinned.
const GuitarExamples = [
  {
    slug: 'tiantang-1',
    intro: true,
    description: '粤语弹唱 · 可选原音区或低把位前奏',
    sheet: {
      id: 'tab_tiantang_1',
      title: '天堂办事处1-插曲',
      artist: '天堂办事处 第 1 集',
      key: 'Ab', shapeKey: 'G', capo: '1', tempo: '70', pattern: 18,
      content: `{sov: 引入}
[D:1.5]
{sov: 主歌}
{rhythm: 4/4 · 5321 循环}
[G]天台上 细个沉
[Bm7]迷睇星光 你
[C]指天空 望住宇宙笑观星
[D]相
[G]收音机里 播紧嘅
[Em7]旧情歌一样 话
[C]做人要 学识输得起先算成长
[G]时过境
{soc: 副歌}
[G]迁 你飞去好远天边 遗下我
[Em7]拎住旧相片 一句乖
[C]女 回声响喺耳边 喊到沙
[D]哑 都不想打扰你安眠 岁月变
[G]迁 带走你当日笑脸 留住我 对
[Em7]住冷清窗前 抬头问天
[C]你会听见我挂念 还是
[D]当我 学识放手先 叫成
{sob: 收束}
[G:1]全`,
      music: {
        version: 1,
        chords: {
          D: [-1,-1,0,2,3,2],
          G: [3,2,0,0,0,3],
          Bm7: [-1,2,0,2,0,2],
          C: [-1,3,2,0,1,0],
          Em7: [0,2,0,0,0,0]
        },
        presets: [
          {id:18,signature:'4/4',title:'下－下下上',symbols:'↓···↓·↓↑',ticks:[0,6,12,18,24,30,36,42]},
          {id:26,signature:'4/4',title:'5321 循环',symbols:'低321低321',ticks:[0,6,12,18,24,30,36,42]}
        ]
      }
    }
  }
];
