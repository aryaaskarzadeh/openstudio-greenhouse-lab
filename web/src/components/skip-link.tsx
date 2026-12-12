import { getDictionary } from "@/lib/dictionary";
import type { Locale } from "@/lib/i18n";

/** The first thing Tab reaches: a link past the navigation to `target`, visible only on focus. */
export function SkipLink({ lang, target }: { lang: Locale; target: string }) {
  return (
    <a href={`#${target}`} className="skip-link">
      {getDictionary(lang).skip}
    </a>
  );
}
