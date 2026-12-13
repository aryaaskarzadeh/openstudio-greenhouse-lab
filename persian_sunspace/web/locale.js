/*! Adapted from dimah-starter @repo/i18n and dimah-portfolio. See THIRD_PARTY_NOTICES.md.
MIT License

Copyright (c) 2026 dimah-kz

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
*/
(function(root){
  const localeConfig = {
    en: { label: 'English', short: 'EN', dir: 'ltr', ogLocale: 'en_US' },
    fa: { label: 'فارسی', short: 'فا', dir: 'rtl', ogLocale: 'fa_IR' }
  };
  const locales = Object.keys(localeConfig);
  const defaultLocale = 'en';
  function isValidLocale(value) { return typeof value === 'string' && locales.includes(value); }
  function resolveLocale(value) {
    if (value && isValidLocale(value)) return value;
    return defaultLocale;
  }
  function getLocaleDirection(locale) { return localeConfig[resolveLocale(locale)].dir; }
  function formatDate(value, locale, options = { dateStyle: 'medium' }) {
    return new Intl.DateTimeFormat(locale, options).format(new Date(value));
  }
  function formatNumber(value, locale, options) {
    return new Intl.NumberFormat(locale, options).format(value);
  }
  const formats = {dateTime:{ date:{dateStyle:'medium'}, month:{year:'numeric', month:'short'} }};
  const api={resolveLocale,getLocaleDirection,formatDate,formatNumber,formats,localeConfig};
  if(typeof module!=='undefined' && module.exports){module.exports=api;return;}
  root.ToolkitLocale=api;
  let pref;
  try { pref=localStorage.getItem('ost-language'); } catch {}
  api.set=function(language){
    api.lang=resolveLocale(language);
    const doc=document.documentElement;
    doc.lang=api.lang;doc.dir=getLocaleDirection(api.lang);
    try { localStorage.setItem('ost-language',api.lang); } catch {}
    document.querySelectorAll('[data-fa]').forEach(el=>{
      if(!el.hasAttribute('data-en'))el.dataset.en=el.textContent;
      el.textContent=el.dataset[api.lang];
    });
    document.querySelectorAll('[data-href-fa]').forEach(el=>{
      if(!el.dataset.hrefEn)el.dataset.hrefEn=el.getAttribute('href');
      el.setAttribute('href',api.lang==='fa'?el.dataset.hrefFa:el.dataset.hrefEn);
    });
    document.querySelectorAll('[data-label-fa]').forEach(el=>{
      if(!el.dataset.labelEn)el.dataset.labelEn=el.getAttribute('aria-label');
      el.setAttribute('aria-label',api.lang==='fa'?el.dataset.labelFa:el.dataset.labelEn);
    });
    document.querySelectorAll('[data-locale]').forEach(el=>el.setAttribute('aria-pressed',String(el.dataset.locale===api.lang)));
    document.dispatchEvent(new Event('toolkit-language'));
  };
  document.querySelectorAll('[data-locale]').forEach(el=>el.onclick=()=>api.set(el.dataset.locale));
  api.set(new URLSearchParams(location.search).get('lang')||pref);
})(globalThis);
