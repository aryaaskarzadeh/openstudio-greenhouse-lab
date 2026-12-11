'use strict';
(() => {
  const $ = id => document.getElementById(id);
  const lang = () => document.documentElement.lang === 'fa';
  const checks = [...document.querySelectorAll('.checkpoint input')];
  const storageKey = 'greenhouse-lab.lessons.v1';
  let saved = [];
  try {
    const value = JSON.parse(localStorage.getItem(storageKey));
    if (Array.isArray(value)) saved = value;
  } catch { /* Progress still works when storage is disabled. */ }

  function progress() {
    const finished = checks.filter(c => c.checked).map(c => c.value);
    const format = n => n.toLocaleString(lang() ? 'fa-IR' : 'en');
    $('done').value = finished.length;
    $('count').textContent = lang()
      ? format(finished.length) + ' درس از ' + format(checks.length) + ' درس تمام شده'
      : format(finished.length) + ' of ' + format(checks.length) + ' lessons complete';
    for (const c of checks) {
      const row = document.querySelector('.outline a[href="#step' + c.value + '"]');
      row.classList.toggle('finished', c.checked);
    }
    return finished;
  }
  for (const c of checks) {
    c.checked = saved.includes(c.value);
    c.parentElement.hidden = false;
    c.addEventListener('change', () => {
      const selected = progress();
      try { localStorage.setItem(storageKey, JSON.stringify(selected)); } catch {}
    });
  }
  document.querySelector('.completion').hidden = false;

  function compute() {
    const total = $('gross').valueAsNumber, area = $('clear').valueAsNumber;
    const valid = total > 0 && area > 0 && area <= total;
    const result = $('fraction');
    result.classList.toggle('invalid', !valid);
    result.textContent = valid
      ? (area / total).toLocaleString(lang() ? 'fa-IR' : 'en', { maximumSignificantDigits: 5 })
      : lang() ? 'هر دو مقدار باید مثبت باشند و سطح آزاد از مساحت پنجره بیشتر نباشد.'
        : 'Enter positive areas. The opening cannot exceed the window area.';
  }
  document.querySelector('.exercise').hidden = false;
  for (const id of ['gross', 'clear']) $(id).addEventListener('input', compute);
  function refresh() { progress(); compute(); }
  document.addEventListener('toolkit-language', refresh);
  refresh();

  const dialog = document.querySelector('dialog');
  for (const button of document.querySelectorAll('button.shot')) {
    button.addEventListener('click', () => {
      const shot = document.createElement('div');
      shot.className = 'shot';
      shot.dir = 'ltr';
      for (const el of button.querySelectorAll('img,.pointer')) shot.append(el.cloneNode(true));
      shot.querySelector('img').loading = 'eager';
      $('zoomShot').replaceChildren(shot, button.nextElementSibling.cloneNode(true));
      dialog.showModal();
    });
  }
  dialog.addEventListener('click', e => { if (e.target === dialog) dialog.close(); });
  dialog.addEventListener('close', () => $('zoomShot').replaceChildren());

  const items = [...document.querySelectorAll('.outline a')];
  const sections = items.map(a => $(a.hash.slice(1)));
  let frame = 0;
  function track() {
    frame = 0;
    let active = 0;
    for (let i = 0; i < sections.length; i++) {
      if (sections[i].getBoundingClientRect().top <= innerHeight * 0.32) active = i;
    }
    if (scrollY + innerHeight >= document.documentElement.scrollHeight - 3) active = items.length - 1;
    items.forEach((item, i) => {
      if (active === i) item.setAttribute('aria-current', 'location');
      else item.removeAttribute('aria-current');
    });
  }
  function queue() { if (!frame) frame = requestAnimationFrame(track); }
  window.addEventListener('scroll', queue, {passive:true});
  window.addEventListener('resize', queue);
  window.addEventListener('load', queue);
  document.addEventListener('toolkit-language', queue);
  queue();
})();
