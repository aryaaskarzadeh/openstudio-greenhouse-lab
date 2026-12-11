"use client";

import { useEffect, useState } from "react";
import type { Locale } from "@/lib/i18n";
import { gitConfig, releasesUrl } from "@/lib/shared";

/** Release assets that count as an installation package. */
const packages = new Set([
  "Greenhouse-Lab-OpenStudio-Measures.zip",
  "OpenStudio-Greenhouse-Lab-Windows-x64.zip",
]);

type Release = { assets?: { name?: unknown; download_count?: unknown }[] };

/**
 * Downloads of the measures kit and the Windows bundle across GitHub
 * releases, read in the browser as the previous site did (`site/ui.js`).
 * Nothing renders until GitHub answers with valid counts.
 */
export function DownloadCount({
  lang,
  label,
  note,
}: {
  lang: Locale;
  label: string;
  note: string;
}) {
  const [count, setCount] = useState<number | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    fetch(
      `https://api.github.com/repos/${gitConfig.user}/${gitConfig.repo}/releases?per_page=100`,
      {
        credentials: "omit",
        referrerPolicy: "no-referrer",
        signal: controller.signal,
      },
    )
      .then((response) => (response.ok ? response.json() : null))
      .then((releases: Release[] | null) => {
        if (!Array.isArray(releases)) return;
        const counts = releases
          .flatMap((release) => release.assets ?? [])
          .filter((asset) => typeof asset.name === "string" && packages.has(asset.name))
          .map((asset) => asset.download_count);
        if (!counts.length || !counts.every((n) => Number.isSafeInteger(n) && (n as number) >= 0)) return;
        setCount(counts.reduce<number>((sum, n) => sum + (n as number), 0));
      })
      .catch(() => {})
      .finally(() => clearTimeout(timer));
    return () => controller.abort();
  }, []);

  if (count === null) return null;

  return (
    <a
      href={releasesUrl}
      target="_blank"
      rel="noreferrer"
      className="group inline-flex flex-col items-center gap-0.5 text-center"
    >
      <span className="inline-flex items-baseline gap-2">
        <span className="text-xl font-semibold text-fd-primary tabular-nums">
          {count.toLocaleString(lang === "fa" ? "fa-IR" : "en")}
        </span>
        <span className="text-sm font-medium text-fd-foreground group-hover:underline">
          {label}
        </span>
      </span>
      <span className="text-xs text-fd-muted-foreground">{note}</span>
    </a>
  );
}
