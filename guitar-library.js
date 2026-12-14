'use strict';

// This key and the existing ID -> sheet map are shared with older releases.
// A URL, query string, UI version or song title must never be a storage key.
const GuitarLibrary = (() => {
  const key='custom-tabs-data', lastKey='custom-tabs-last';
  function decode(raw) {
    const data=JSON.parse(raw);
    if (!data || Array.isArray(data) || typeof data!=='object') throw new Error('无法识别曲谱库格式');
    const tabs=Object.create(null);
    for (const [id,sheet] of Object.entries(data)) {
      if (!id || !sheet || typeof sheet.content!=='string' ||
          ['title','artist','key'].some(k=>sheet[k]!=null && typeof sheet[k]!=='string')) {
        throw new Error('无法完整读取曲谱库');
      }
      tabs[id]={...sheet,id};
    }
    return tabs;
  }

  // A separate browser store keeps a verified copy without consuming the
  // space available for the original localStorage library. No network access.
  function connect(host) {
    return new Promise(resolve=>{
      let closed=false;
      const finish=value=>{
        if (closed) return;
        closed=true;
        clearTimeout(timer);
        resolve(value);
      };
      const timer=setTimeout(()=>finish(null),2000);
      try {
        const request=host.indexedDB.open('guitar-arrangements',1);
        request.onupgradeneeded=()=>request.result.createObjectStore('copies');
        request.onerror=request.onblocked=()=>finish(null);
        request.onsuccess=()=>{
          const db=request.result;
          if (closed) return db.close();
          db.onversionchange=()=>db.close();
          function entry(name,raw) {
            return new Promise((done,fail)=>{
              const store=db.transaction('copies',raw===undefined?'readonly':'readwrite');
              const copies=store.objectStore('copies');
              const task=raw===undefined ? copies.get(name) : copies.put(raw,name);
              store.oncomplete=()=>done(task.result);
              store.onabort=()=>fail(store.error);
            });
          }
          finish(entry);
        };
      } catch { finish(null); }
    });
  }

  function open(host,{connectCopies=connect,snapshot}={}) {
    let archive=null, cached=null, cachedRaw, blocked=false, recovered=false, backedUp=false;
    const empty=()=>Object.create(null);
    const raw=()=>host.localStorage.getItem(key);

    // Upgrade pre-snapshot songs in memory and in the independent copy.
    // Opening a new version alone never rewrites a healthy primary document.
    // Reuse the snapshot only if it still describes the exact same source.
    function hydrate(tabs,previous) {
      if (!snapshot) return tabs;
      for (const sheet of Object.values(tabs)) {
        if (sheet.music) continue;
        const old=previous?.[sheet.id];
        const prior=old?.content===sheet.content && old.pattern===sheet.pattern && old.music;
        sheet.music=prior || snapshot(sheet);
      }
      return tabs;
    }
    function read() {
      try {
        const value=raw();
        // An intentional deletion writes an empty map. A missing key can
        // instead mean an older build replaced the browser's storage.
        if (value!==cachedRaw || !cached) {
          cached=value===null ? (cached || empty()) : hydrate(decode(value),cached);
          cachedRaw=value;
        }
        blocked=false;
        return {tabs:cached,value};
      } catch {
        blocked=true;
        return null;
      }
    }
    function mirror(value) {
      if (!archive) return;
      archive('latest',value).then(()=>{backedUp=true;},()=>{backedUp=false;});
    }
    async function prepare() {
      try {
        archive=await connectCopies(host);
        if (!archive) return;
        const copy=await archive('latest');
        let previous=null;
        if (copy) {
          try {previous=decode(copy);} catch { /* Prefer the healthy primary. */ }
        }
        // Re-read after awaiting the DB. A different tab may have saved
        // while this document was opening.
        let value;
        try {value=raw();} catch {
          if (previous) cached=hydrate(previous);
          blocked=true;
          return;
        }
        if (value!==null) {
          let tabs;
          try {tabs=decode(value);} catch {blocked=true;}
          if (tabs) {
            cached=hydrate(tabs,previous);
            cachedRaw=value;
            const next=JSON.stringify(cached);
            if (next!==copy) mirror(next);
            else backedUp=true;
            return;
          }
        }
        if (!previous || !Object.keys(previous).length) return;
        // Preserve the exact unreadable document before attempting
        // recovery. Never turn a parse error into an empty library.
        if (value!==null) await archive('unreadable',value);
        if (raw()!==value) return;
        cached=hydrate(previous);
        backedUp=true;
        host.localStorage.setItem(key,copy);
        recovered=raw()===copy;
        blocked=!recovered;
        if (recovered) cachedRaw=copy;
      } catch {
        // A disabled backup store does not disable the original library.
        read();
      }
    }
    const ready=prepare();
    function change(edit) {
      const current=read();
      if (!current) return null;
      const tabs=Object.assign(empty(),current.tabs);
      const result=edit(tabs);
      if (!result) return null;
      try {
        const value=JSON.stringify(tabs);
        if (raw()!==current.value) return null;
        host.localStorage.setItem(key,value);
        if (raw()!==value) return null;
        cached=tabs;
        cachedRaw=value;
        mirror(value);
        return result;
      } catch { return null; }
    }
    function newId(tabs) {
      const base='tab_'+(host.crypto?.randomUUID?.() || Date.now()+'_'+Math.random().toString(36).slice(2));
      let id=base;
      while (tabs[id]) id+='_';
      return id;
    }
    function same(a,b) {return JSON.stringify(a)===JSON.stringify(b);}
    function save(sheet,base) {
      return change(tabs=>{
        const stale=sheet.id && (!base || !same(tabs[sheet.id],base));
        const id=sheet.id && !stale ? sheet.id : newId(tabs);
        const now=Date.now(), original=tabs[id];
        const title=stale ? (sheet.title || '未命名曲谱').slice(0,96)+'（副本）' : sheet.title;
        // Preserve data added by other releases. A stale editor always
        // forks its changes instead of replacing the newer saved music.
        const saved={...(original || base),...sheet,title,id,createdAt:original?.createdAt ?? now,updatedAt:now};
        if (stale && sheet.listed!==true) delete saved.listed;
        tabs[id]=saved;
        return {saved,conflict:!!stale};
      });
    }
    // A visibility change must never pick up unsaved notes or lyrics
    // from an open editor. Refuse a stale toggle rather than forking.
    function listSheet(id,base,listed) {
      return change(tabs=>{
        if (!tabs[id] || !same(tabs[id],base)) return false;
        tabs[id]={...tabs[id],listed:!!listed};
        return {saved:tabs[id]};
      });
    }
    function remove(id,base) {
      return change(tabs=>{
        if (!tabs[id] || !same(tabs[id],base)) return false;
        delete tabs[id];
        return true;
      });
    }
    function importSongs(sheets) {
      return change(tabs=>{
        let count=0;
        for (let row of sheets) {
          if (snapshot && !row.music) row={...row,music:snapshot(row)};
          if (row.id && same(row,tabs[row.id])) continue;
          const retain=typeof row.id==='string' && /^tab_[\w-]+$/.test(row.id) && !tabs[row.id];
          const id=retain ? row.id : newId(tabs);
          tabs[id]={...row,id,updatedAt:retain && row.updatedAt ? row.updatedAt : Date.now()};
          count++;
        }
        return {count};
      });
    }
    function remember(id) {
      try {host.localStorage.setItem(lastKey,id);} catch {}
    }
    function recent(preferred) {
      const tabs=all();
      if (preferred && tabs[preferred]) return preferred;
      try {
        const last=host.localStorage.getItem(lastKey);
        if (last && tabs[last]) return last;
      } catch {}
      return Object.values(tabs).sort((a,b)=>(b.updatedAt||0)-(a.updatedAt||0))[0]?.id || null;
    }
    function all() {return read()?.tabs || cached || empty();}
    function unreadable() {
      if (!blocked) return null;
      try {return raw();} catch {return null;}
    }
    return {ready,all,save,listSheet,remove,importSongs,remember,recent,unreadable,
      get blocked(){return blocked;},get recovered(){return recovered;},get backedUp(){return backedUp;}};
  }
  return {key,open};
})();
