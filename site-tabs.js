// 每个页面一组标签。短链接直接打开对应面板，切换时不堆积浏览历史。
function siteTabs(list, onChange) {
  const tabs = [...list.querySelectorAll('.tab-btn')].map(button => {
    const name = button.dataset.tab || button.dataset.panel;
    const panel = document.getElementById((button.dataset.tab ? 'tab-' : 'panel-') + name);
    button.id ||= 'switch-' + name;
    button.setAttribute('role', 'tab');
    button.setAttribute('aria-controls', panel.id);
    panel.setAttribute('role', 'tabpanel');
    panel.setAttribute('aria-labelledby', button.id);
    return { button, panel, name };
  });

  list.setAttribute('role', 'tablist');
  let current;
  function select(next, save = false) {
    if (!next || next === current) return;
    const previous = current;
    current = next;
    for (const tab of tabs) {
      const active = tab === next;
      tab.button.classList.toggle('active', active);
      tab.button.setAttribute('aria-selected', String(active));
      tab.button.tabIndex = active ? 0 : -1;
      tab.panel.classList.toggle('active', active);
      tab.panel.hidden = !active;
    }
    if (save) {
      const hash = '#' + next.name;
      try { history.replaceState(history.state, '', hash); }
      catch { location.hash = hash; }
    }
    if (onChange) onChange(next.name, previous?.name);
  }

  for (const [i, tab] of tabs.entries()) {
    tab.button.addEventListener('click', () => select(tab, true));
    tab.button.addEventListener('keydown', event => {
      if (event.altKey || event.metaKey || event.ctrlKey) return;
      const dest = { ArrowLeft: i - 1, ArrowRight: i + 1, Home: 0, End: tabs.length - 1 }[event.key];
      if (dest === undefined) return;
      event.stopPropagation();
      event.preventDefault();
      const next = tabs[(dest + tabs.length) % tabs.length];
      select(next, true);
      next.button.focus();
    });
  }
  function fromHash() {
    const name = location.hash.slice(1);
    select(name ? tabs.find(tab => tab.name === name) : tabs[0]);
    if (!current) select(tabs[0]);
  }
  // 键盘跳到内容时保留当前栏目的短链接。
  const skip = document.querySelector('a.skip-link[href^="#"]');
  const target = skip && document.getElementById(skip.hash.slice(1));
  if (target) skip.addEventListener('click', event => {
    event.preventDefault();
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: 'nearest' });
  });
  addEventListener('hashchange', fromHash);
  fromHash();
}
