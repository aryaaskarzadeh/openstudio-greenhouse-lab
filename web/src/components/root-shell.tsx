import type { ReactNode } from "react";
import { preload } from "react-dom";
import { Analytics } from "@vercel/analytics/next";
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
  // One preload per font. React adds the `<link>` to the head and drops a repeat.
  preload("/geist-latin.woff2", { as: "font", type: "font/woff2", crossOrigin: "" });
  if (lang === "fa") preload("/vazirmatn.woff2", { as: "font", type: "font/woff2", crossOrigin: "" });

  return (
    <html
      lang={lang}
      dir={dir}
      className="motion-safe:scroll-smooth"
      data-scroll-behavior="smooth"
      suppressHydrationWarning
    >
      <head>
        <noscript>
          <style>{"[data-reveal-state]{opacity:1 !important;transform:none !important;filter:none !important}"}</style>
        </noscript>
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
        <Analytics />
      </body>
    </html>
  );
}
