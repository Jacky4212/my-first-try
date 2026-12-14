'use strict';

// All regular readers load the same static data. #rhythm-admin only prepares
// a single, human-readable request. It carries no credentials or privileges.
const GuitarPublicRhythms=(()=>{
  const R=GuitarRhythms;
  function mount(onChange) {
    const dialog=document.getElementById('rhythmAdmin');
    const el=id=>document.getElementById('ra'+id);
    const node=(tag,text)=>{
      const child=document.createElement(tag);
      if (text!==undefined) child.textContent=text;
      return child;
    };
    let pending, mine=true, loading=false, offline=false;
    const status=text=>{el('Status').textContent=text;};
    function summary(pattern) {
      const box=node('div'), measures=R.frames(pattern);
      box.className='ra-summary';
      box.append(node('strong',pattern.title),node('small',pattern.signature+' · '+
        R.measureLabel(pattern.signature,measures.length)+' · '+R.hits(measures.flat())+' 下'));
      for(const steps of measures) box.append(node('span',R.caption(steps)));
      return box;
    }
    function prepare(pattern,verb) {
      if(loading || offline || R.revision()<0) return;
      try { R.publicPattern(pattern.id); } catch(error) {status(error.message);return;}
      el('Choice').replaceChildren(summary(pattern));
      el('Scope').textContent=verb==='下架'?'下架后，已存曲谱和本机副本仍能使用。':
        (verb==='更新'?'将更新同名公共节奏。':'')+'仅公开这一条的名称、拍号和弹法，发布记录会留在 GitHub。';
      el('Command').value=verb+' #'+R.revision()+' '+pattern.id;
      el('Copy').textContent='复制内容';
      el('Browse').hidden=true;
      el('Prepare').hidden=false;
      status('待确认 · '+verb+'「'+pattern.title+'」');
      el('Copy').focus();
    }
    function browse() {
      el('Prepare').hidden=true;
      el('Browse').hidden=false;
      el('Mine').setAttribute('aria-pressed',String(mine));
      el('Public').setAttribute('aria-pressed',String(!mine));
      el('Refresh').disabled=loading;
      const list=el('List'), live=R.shared();
      list.replaceChildren();
      if (loading) {status('正在读取公共库…');return;}
      if (offline || R.revision()<0) {status('没有读到最新公共库，请联网打开线上管理页后刷新。');return;}
      let items;
      try {items=mine ? R.library(true) : live;} catch(e){status(e.message);return;}
      for (const p of items) {
        const previous=live.find(s=>s.name===p.name);
        const verb=mine ? previous ? previous.id===p.id?'已公开':'更新' : '发布' : '下架';
        const row=node('div'), action=node('button',verb);
        action.type='button';
        action.disabled=verb==='已公开';
        action.setAttribute('aria-label',verb+'「'+p.title+'」');
        action.onclick=()=>prepare(p,verb);
        row.className='ra-row';
        row.append(summary(p),action);
        list.append(row);
      }
      if(!items.length) list.append(node('p',mine?
        '这个浏览器还没有本机节奏。可先在六线谱上点「存节奏」，或在工作台导入节奏库。':'还没有公开节奏。'));
      status('公共库版本 '+R.revision()+' · 已公开 '+live.length+' 种');
      list.scrollTop=0;
    }
    async function refresh() {
      if (loading) return pending;
      loading=true;
      if (dialog.open) browse();
      const controller=new AbortController();
      const timer=setTimeout(()=>controller.abort(),12000);
      pending=(async()=>{
        try {
          if (location.protocol==='file:') throw new Error('offline');
          const response=await fetch('guitar-public-rhythms.json',{cache:'no-store',credentials:'omit',
            mode:'same-origin',redirect:'error',signal:controller.signal});
          if (!response.ok) throw new Error('offline');
          const updated=R.loadCatalogue(await response.json());
          offline=false;
          if (updated && R.revision()>0) onChange();
        } catch {offline=true;}
        finally {
          clearTimeout(timer);
          loading=false;
          if (dialog.open) browse();
        }
      })();
      return pending;
    }
    el('Copy').onclick=async()=>{
      const field=el('Command');
      try {
        await navigator.clipboard.writeText(field.value);
        el('Copy').textContent='已复制';
        status('复制成功，仍需在 GitHub 确认运行。');
      } catch {
        field.focus(); field.select();
        status('请手动复制已选中的内容。');
      }
    };
    el('Back').onclick=browse;
    el('Mine').onclick=()=>{mine=true;browse();};
    el('Public').onclick=()=>{mine=false;browse();};
    el('Refresh').onclick=refresh;
    el('Close').onclick=()=>dialog.close();
    dialog.onclose=()=>{
      el('Command').value='';
      if (location.hash==='#rhythm-admin') history.replaceState(history.state,'',location.pathname+location.search);
    };
    dialog.oncancel=e=>{
      if (!el('Prepare').hidden) {e.preventDefault();browse();}
    };
    function open(){
      if (dialog.open) return;
      mine=true;
      dialog.showModal();
      browse();
      refresh();
    }
    refresh();
    return {open,refresh};
  }
  return {mount};
})();
