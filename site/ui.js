'use strict';
(() => {
  const root = document.documentElement;
  const mode = document.querySelector('.mode');
  const media = matchMedia('(prefers-color-scheme: dark)');
  let saved;
  try { saved = localStorage.getItem('gl-theme'); } catch {}
  function update() {
    const dark = saved ? saved === 'dark' : media.matches;
    root.dataset.theme = dark ? 'dark' : 'light';
    mode.setAttribute('aria-pressed',String(dark));
  }
  mode.onclick = () => {
    saved = root.dataset.theme === 'dark' ? 'light' : 'dark';
    try { localStorage.setItem('gl-theme',saved); } catch {}
    update();
  };
  media.addEventListener('change',update);
  update();
  const copy = document.getElementById('copyGuide');
  if (copy && navigator.clipboard) {
    copy.hidden = false;
    copy.onclick = async () => {
      const out = document.getElementById('copied');
      const url = 'https://openstudio-greenhouse-lab.vercel.app/llms.txt';
      try {
        await navigator.clipboard.writeText(url);
        out.textContent = root.lang === 'fa' ? 'کپی شد' : 'Copied';
      } catch { out.textContent = url; }
    };
  }
  function show() {
    const panel = document.getElementById(location.hash.slice(1));
    if (panel && panel.tagName === 'DETAILS') panel.open = true;
  }
  window.addEventListener('hashchange',show);
  for (const link of document.querySelectorAll('a[href$="#agents"]')) {
    link.addEventListener('click', () => {
      const panel = document.getElementById('agents');
      if (panel) panel.open = true;
    });
  }
  show();
})();
