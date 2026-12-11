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

  const items = [...document.querySelectorAll('.outline a')];
  const sections = items.map(a => $(a.hash.slice(1)));
  function selectLesson() {
    const current = sections.find(s => '#' + s.id === location.hash) || sections[0];
    sections.forEach((s,i) => {
      s.hidden = s !== current;
      if (s === current) items[i].setAttribute('aria-current','location');
      else items[i].removeAttribute('aria-current');
    });
    if (location.hash && location.hash !== '#top') {
      const target = location.hash === '#inputs' ? $('inputs') : current;
      target.scrollIntoView({block:'start',behavior:'instant'});
    }
  }
  window.addEventListener('hashchange',selectLesson);
  selectLesson();
})();
