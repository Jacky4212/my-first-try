'use strict';

// This runs on GitHub, not in a visitor's browser. Only the application
// modules below are evaluated. The input is data, never executable code.
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const root=path.resolve(__dirname,'..');
const file=path.join(root,'guitar-public-rhythms.json');
function requireOwner(env) {
  if (env.GITHUB_EVENT_NAME!=='workflow_dispatch' || env.GITHUB_REF!=='refs/heads/main' ||
      env.GITHUB_REPOSITORY!=='Jacky4212/my-first-try' || env.GITHUB_REPOSITORY_ID!=='1236750135' ||
      env.GITHUB_REPOSITORY_OWNER_ID!=='282657650' || env.GITHUB_ACTOR_ID!==env.GITHUB_REPOSITORY_OWNER_ID ||
      env.GITHUB_ACTOR!=='Jacky4212' || env.GITHUB_TRIGGERING_ACTOR!==env.GITHUB_ACTOR)
    throw new Error('只能由本站仓库所有者在 main 分支手动发布。');
}
function rhythmCodec(){
  const sources=['guitar-rhythms.js','guitar-tab.js'].map(f=>fs.readFileSync(path.join(root,f),'utf8'));
  return vm.runInNewContext(sources.join('\n')+'\nGuitarRhythms',{}, {timeout:2000});
}
function revise(document,request,env) {
  requireOwner(env);
  if (typeof request!=='string' || request.length>1700 || /[\x00-\x1f]/u.test(request))
    throw new Error('请从管理页复制单条发布内容。');
  const match=/^(发布|更新|下架) #(\d+) (.+)$/u.exec(request.trim());
  if (!match) throw new Error('请从管理页复制完整发布内容。');
  const R=rhythmCodec();
  const {revision,patterns}=R.catalogue(document);
  if (revision!==Number(match[2])) throw new Error('公共库已有更新，请刷新管理页后重新选择。');
  const p=R.publicPattern(match[3]);
  const index=patterns.findIndex(other=>other.name===p.name);
  if (match[1]==='下架') {
    if(index<0 || patterns[index].id!==p.id) throw new Error('找不到要下架的节奏。');
    patterns.splice(index,1);
  } else if (match[1]==='更新') {
    if(index<0 || patterns[index].id===p.id) throw new Error('找不到需要更新的节奏。');
    patterns[index]=p;
  } else {
    if(index>=0) throw new Error('已有同名节奏，请改名或选择更新。');
    patterns.unshift(p);
  }
  const next={version:1,revision:revision+1,patterns:Array.from(patterns,p=>p.id)};
  R.catalogue(next);
  return next;
}
if (require.main===module) {
  const data=JSON.parse(fs.readFileSync(file,'utf8'));
  const next=revise(data,process.env.RHYTHM_CHANGE,process.env);
  fs.writeFileSync(file,JSON.stringify(next,null,2)+'\n','utf8');
  console.log('公共节奏库版本 '+next.revision+'，共 '+next.patterns.length+' 种。');
}
module.exports={revise,requireOwner};
