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
  for (const button of document.querySelectorAll('.copyCmd')) {
    const code = button.previousElementSibling;
    let timer;
    button.onclick = async () => {
      clearTimeout(timer);
      try {
        await navigator.clipboard.writeText(code.textContent);
        button.textContent = root.lang === 'fa' ? 'کپی شد' : 'Copied';
      } catch {
        const range = document.createRange();
        range.selectNodeContents(code);
        const selection = window.getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
        button.textContent = 'Ctrl+C';
      }
      timer = setTimeout(() => {
        button.textContent = button.dataset[root.lang];
      }, 2000);
    };
  }
  const copy = document.getElementById('copyGuide');
  if (copy && navigator.clipboard) {
    copy.hidden = false;
    copy.onclick = async () => {
      const out = document.getElementById('copied');
      const url = 'https://greenhouselab.dev/llms.txt';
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
  // Docs links in the header point at the Next.js docs; Persian visitors get the /fa copy.
  if (root.lang === 'fa') {
    for (const link of document.querySelectorAll('header a[href^="/docs/"]')) {
      link.setAttribute('href', '/fa' + link.getAttribute('href'));
    }
  }
  show();
})();

// Display public download totals for the two distributed packages.
(() => {
  const total = document.getElementById('downloadTotal');
  if (!total) return;
  const unavailable = document.getElementById('downloadUnavailable');
  const endpoint = 'https://api.github.com/repos/aryaaskarzadeh/openstudio-greenhouse-lab/releases?per_page=100';
  const packages = new Set(['Greenhouse-Lab-OpenStudio-Measures.zip', 'OpenStudio-Greenhouse-Lab-Windows-x64.zip']);

  fetch(endpoint, {credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(6000)})
    .then(response => {
      if (!response.ok || response.headers.get('Link')?.includes('rel="next"')) {
        throw new Error('Release totals unavailable');
      }
      return response.json();
    })
    .then(releases => {
      const assets = releases.flatMap(release => release.assets).filter(asset => packages.has(asset.name));
      if (!assets.length || assets.some(asset => !Number.isSafeInteger(asset.download_count) || asset.download_count < 0)) {
        throw new Error('Missing download counts');
      }
      const count = assets.reduce((sum, asset) => sum + asset.download_count, 0);
      function display() {
        const locale = document.documentElement.lang === 'fa' ? 'fa-IR' : 'en';
        total.textContent = new Intl.NumberFormat(locale).format(count);
        total.hidden = false;
      }
      document.addEventListener('toolkit-language', display);
      display();
    })
    .catch(() => { unavailable.hidden = false; });
})();

// Local search and preview. No CDN, external search index or project upload.
(() => {
  const $ = id => document.getElementById(id);
  const local = (en,fa) => document.documentElement.lang === 'fa' ? fa : en;
  // @dimah-s3/ui/src/lib/is-field-target.ts, MIT © 2026 dimah.
  function isFieldTarget(target) {
    return target instanceof HTMLElement &&
      (target.isContentEditable || target.tagName === 'INPUT' ||
       target.tagName === 'TEXTAREA' || target.tagName === 'SELECT');
  }
  const pages = [
    ['step1','Install · weather file · EPW','نصب و فایل آب‌وهوا'],
    ['step2','Water barrels · thermal mass · shade','بشکه آب، جرم حرارتی و سایه‌بان'],
    ['step3','Summer window · free area','پنجره تابستانی و سطح آزاد'],
    ['step4','Report · room and sunspace limits','گزارش و حدود دمای اتاق و گلخانه'],
    ['step5','Read the chart · heating and cooling','نمودار گرمایش و سرمایش'],
    ['step6','Test the ventilation start date','تغییر تاریخ شروع تهویه'],
    ['export','Export CSV and PDF','خروجی CSV و PDF'],
    ['inputs','Measure inputs','ورودی‌های مژر']
  ];
  // Each argument lives on one measure page. Only the first four pages carry arg-<key> anchors; Geometry and Preset list theirs in tables.
  const measurePages = {
    'thermal-mass-and-shade': 'sunspace_zone mass_type count liters_each diameter_m water_mixing seasonal_shade shade_control solar_transmittance solar_reflectance summer_start summer_end shade_start_hour shade_end_hour shade_setpoint_c room_heat_need_c shade_hard_limit_c shade_deadband_c shade_min_minutes replace_existing winter_exchange exchange_season exchange_zone exchange_flow_m3s exchange_delta_c exchange_max_c winter_start winter_end',
    'summer-window': 'window clear_area_m2 fraction height threshold delta min_outdoor_c max_outdoor_c wind_limit season_mode start_date end_date vent_start_hour vent_end_hour keep_heat_for_room keep_heat_below_c',
    'performance-report': 'focus_zone minimum_c maximum_c plant_minimum_c plant_maximum_c room_zone room_minimum_c room_maximum_c report_language',
    'model-doctor': 'check_zone expect_free_running stop_on_errors message_language',
    'greenhouse-preset': 'zone cover_scope solar_distribution'
  };
  const pageOf = {};
  for (const [page,keys] of Object.entries(measurePages)) for (const key of keys.split(' ')) pageOf[key] = page;
  function target(id) {
    const fa = document.documentElement.lang === 'fa' ? '/fa' : '';
    if (document.body.classList.contains('manual')) return '#' + id;
    if (id === 'inputs') return fa + '/docs/measures/greenhouse-geometry';
    if (!id.startsWith('arg-')) return fa + '/docs/quickstart#' + id;
    const key = id.slice(4), page = pageOf[key];
    return fa + '/docs/measures/' + (page || 'greenhouse-geometry') + (page && page !== 'greenhouse-preset' ? '#' + id : '');
  }
  const box = $('searchDocs'), q = $('query'), hits = $('hits');
  const normalize = s => s.normalize('NFKC').toLowerCase().replace(/ي/g,'ی').replace(/ك/g,'ک').replace(/[\s‌_·-]+/g,' ').trim();
  let index;
  function showResults() {
    if (!index) {
      const fields = JSON.parse($('catalog').content.textContent);
      index = pages.concat(fields.map(([key,title,fa,desc]) => ['arg-'+key,title,fa,desc,key]));
    }
    const value = normalize(q.value);
    const matches = index.filter(entry => normalize(entry.join(' ')).includes(value));
    hits.replaceChildren();
    for (const [id,en,fa,,key] of matches.slice(0, value ? 39 : 8)) {
      const a = document.createElement('a');
      a.href = target(id);
      a.textContent = local(en,fa);
      if (key) {
        const c = document.createElement('bdi');
        c.dir = 'ltr'; c.textContent = key; a.append(' · ',c);
      }
      a.onclick = () => box.close();
      hits.append(a);
    }
    if (!matches.length) hits.textContent = local('No matches. Try a field name.','چیزی پیدا نشد. نام یک ورودی را امتحان کنید.');
  }
  function search() { q.value = '';showResults();box.showModal();q.focus(); }
  document.querySelector('.find').onclick = search;
  $('closeDocs').onclick = () => box.close();
  box.onclick = e => { if(e.target === box) box.close(); };
  q.oninput = showResults;
  q.onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) hits.querySelector('a')?.click(); };
  document.addEventListener('keydown', e => {
    if (e.defaultPrevented || isFieldTarget(e.target) || document.querySelector('dialog[open]')) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault();search(); }
  });
  const tabs = [...document.querySelectorAll('[data-test]')];
  if (!tabs.length) return;
  let active=0, reset;
  function switchRun(n) {
    active=n;
    tabs.forEach((b,i) => {
      b.setAttribute('aria-pressed',String(i===n));
      $('config'+i).hidden = $('run'+i).hidden = i!==n;
    });
    $('copyArgs').textContent=local('Copy','کپی');
  }
  tabs.forEach((b,i) => b.onclick = () => switchRun(i));
  $('copyArgs').onclick = async () => {
    const code = $('config'+active);
    try {
      await navigator.clipboard.writeText(code.textContent);
      $('copyArgs').textContent=local('Copied','کپی شد');
    } catch {
      const range = document.createRange();
      range.selectNodeContents(code);
      const selection = window.getSelection();
      selection.removeAllRanges();selection.addRange(range);
      $('copyArgs').textContent=local('Ctrl+C','Ctrl+C');
    }
    clearTimeout(reset);
    reset=setTimeout(()=>switchRun(active),2200);
  };
})();
