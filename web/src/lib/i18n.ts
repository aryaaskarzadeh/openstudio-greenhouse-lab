import { defineI18n } from "fumadocs-core/i18n";
import { i18nProvider, uiTranslations } from "fumadocs-ui/i18n";

/**
 * The languages of the site, after dimah-portfolio's `src/i18n/locales.ts`.
 *
 * English has no URL prefix (`/docs`); Persian has `/fa` in front
 * (`/fa/docs`). Each language is its own set of pages with its own
 * `hreflang`, so search engines see both.
 */
export const localeConfig = {
  en: {
    label: "English",
    short: "EN",
    dir: "ltr",
    ogLocale: "en_US",
  },
  fa: {
    label: "فارسی",
    short: "فا",
    dir: "rtl",
    ogLocale: "fa_IR",
  },
} as const satisfies Record<
  string,
  { label: string; short: string; dir: "ltr" | "rtl"; ogLocale: string }
>;

export type Locale = keyof typeof localeConfig;

export const locales = Object.keys(localeConfig) as Locale[];

export const defaultLocale: Locale = "en";

/**
 * Content languages for Fumadocs. A translation sits next to the English page
 * as `<slug>.fa.mdx`.
 */
export const i18n = defineI18n({
  defaultLanguage: defaultLocale,
  languages: locales,
  hideLocale: "default-locale",
  parser: "dot",
});

/** `path` in `lang`: `/docs` stays as is in English and becomes `/fa/docs`. */
export function localePath(lang: Locale, path: string): string {
  if (lang === defaultLocale) return path;
  return path === "/" ? `/${lang}` : `/${lang}${path}`;
}

/** Labels of the Fumadocs UI. A key left out reads English. */
const translations = i18n
  .translations()
  .extend(uiTranslations())
  .add({
    en: { displayName: localeConfig.en.label },
    fa: {
      displayName: localeConfig.fa.label,
      "Back to Home(404 not found page)": "بازگشت به خانه",
      "Choose a language(language switcher)": "انتخاب زبان",
      "Close Search(search dialog)(aria-label)": "بستن جست‌وجو",
      "Close Sidebar(aria-label)": "بستن نوار کناری",
      "Close Sidebar(sidebar)(aria-label)": "بستن نوار کناری",
      "Collapse Sidebar(sidebar)(aria-label)": "جمع کردن نوار کناری",
      "Copied Anchor Link(heading anchor)(aria-label)": "پیوند کپی شد",
      "Copied Markdown(page actions)": "مارک‌داون کپی شد",
      "Copied Text(code block)(aria-label)": "کپی شد",
      "Copy Anchor Link(heading anchor)(aria-label)": "کپی پیوند",
      "Copy Markdown(page actions)": "کپی مارک‌داون",
      "Copy Text(code block)(aria-label)": "کپی متن",
      "Dark(theme switcher)(aria-label)": "تیره",
      "Edit on GitHub(edit page)": "ویرایش در گیت‌هاب",
      "Hide Sidebar(sidebar)": "پنهان کردن نوار کناری",
      "Language(language switcher)": "زبان",
      "Last updated on(page footer)": "آخرین به‌روزرسانی",
      "Light(theme switcher)(aria-label)": "روشن",
      "Next Page(pagination)": "صفحهٔ بعد",
      "No Headings(table of contents)": "بدون سرفصل",
      "No results found(search dialog)": "نتیجه‌ای پیدا نشد",
      "On this page(table of contents)": "در این صفحه",
      "Open Search(search trigger)(aria-label)": "باز کردن جست‌وجو",
      "Open Sidebar(aria-label)": "باز کردن نوار کناری",
      "Open Sidebar(sidebar)(aria-label)": "باز کردن نوار کناری",
      "Open in GitHub(page actions)": "باز کردن در گیت‌هاب",
      "Open(page actions)": "باز کردن",
      "Page Not Found(404 not found page)": "صفحه پیدا نشد",
      "Previous Page(pagination)": "صفحهٔ قبل",
      "Search failed(search dialog)": "جست‌وجو انجام نشد",
      "Search(search dialog)": "جست‌وجو",
      "Search(search trigger)": "جست‌وجو",
      "Show Sidebar(sidebar)": "نمایش نوار کناری",
      "Skip to Content(skip link)": "رفتن به محتوا",
      "System(theme switcher)(aria-label)": "سیستم",
      "Table of Contents(inline table of contents)": "فهرست مطالب",
      "Theme(site menu)": "پوسته",
      "Toggle Menu(home layout header)(aria-label)": "باز و بسته کردن منو",
      "Toggle Theme(theme switcher)(aria-label)": "تغییر پوسته",
      "View as Markdown(page actions)": "نمایش به‌صورت مارک‌داون",
    },
  });

/** The `i18n` prop of the Fumadocs `RootProvider`. */
export function fumadocsI18n(lang: Locale) {
  return i18nProvider(translations, lang);
}
