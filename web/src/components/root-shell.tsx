import type { ReactNode } from "react";
import { RootProvider } from "fumadocs-ui/provider/next";
import { MotionProvider } from "@/components/motion-provider";
import { fumadocsI18n, type Locale, localeConfig } from "@/lib/i18n";

/**
 * `<html>` and the providers for one language. Each language is its own root
 * layout (`app/(en)` and `app/(fa)`), so a page is rendered with the right
 * `lang` and `dir` from the first byte, without client-side switching.
 */
export function RootShell({ lang, children }: { lang: Locale; children: ReactNode }) {
  const dir = localeConfig[lang].dir;

  return (
    <html
      lang={lang}
      dir={dir}
      className="motion-safe:scroll-smooth"
      data-scroll-behavior="smooth"
      suppressHydrationWarning
    >
      <head>
        <link rel="preload" href="/geist-latin.woff2" as="font" type="font/woff2" crossOrigin="" />
        {lang === "fa" ? (
          <link rel="preload" href="/vazirmatn.woff2" as="font" type="font/woff2" crossOrigin="" />
        ) : null}
      </head>
      <body className="greenhouse relative flex min-h-screen flex-col">
        <RootProvider
          dir={dir}
          i18n={fumadocsI18n(lang)}
          theme={{ enabled: true }}
          search={{ options: { type: "static", api: "/api/search" } }}
        >
          <MotionProvider>{children}</MotionProvider>
        </RootProvider>
      </body>
    </html>
  );
}
