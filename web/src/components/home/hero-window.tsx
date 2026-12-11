import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { ReactNode } from "react";
import {
  CodeBlockTab,
  CodeBlockTabsList,
  CodeBlockTabsTrigger,
} from "fumadocs-ui/components/codeblock";
import { ServerCodeBlock } from "fumadocs-ui/components/codeblock.rsc";
import { FileJson } from "lucide-react";
import { getCaseStudy, ventStartRuns } from "@/lib/case-study";
import type { Dictionary } from "@/lib/dictionary";
import type { Locale } from "@/lib/i18n";
import { HeroCodeTabs } from "./hero-code-tabs";
import { TemperatureChart } from "./temperature-chart";
import { VentStartToggle } from "./vent-start-toggle";

/**
 * The teaching inputs of the three measures, from `site/studio-settings.json`
 * (the same values `measures.json` publishes), with the summer vent's season.
 */
function measureFiles() {
  const file = join(process.cwd(), "..", "site", "studio-settings.json");
  const [mass, window, report] = JSON.parse(readFileSync(file, "utf8")) as Record<
    string,
    unknown
  >[];
  const json = (value: unknown) => JSON.stringify(value, null, 2);

  return [
    {
      path: "summer_window.json",
      code: json({ ...window, start_date: "06-01", end_date: "09-30" }),
    },
    { path: "thermal_mass_and_shade.json", code: json(mass) },
    { path: "performance_report.json", code: json(report) },
  ];
}

/**
 * The hero's product window, after dimah-s3's `HeroDemo`: the measures'
 * inputs in tabs on one side, the simulation they produce on the other.
 * Below `lg` the simulation comes first.
 */
export function HeroWindow({ lang, t }: { lang: Locale; t: Dictionary["window"] }) {
  const files = measureFiles();
  const data = getCaseStudy();
  const num = (v: number, digits = 1) =>
    v.toLocaleString(lang === "fa" ? "fa-IR" : "en", {
      maximumFractionDigits: digits,
      minimumFractionDigits: digits,
    });
  const hours = (v: number) =>
    `${v.toLocaleString(lang === "fa" ? "fa-IR" : "en")} ${lang === "fa" ? "ساعت" : "h"}`;
  const lines = Math.max(...files.map((f) => f.code.split("\n").length));

  return (
    <div className="relative grid overflow-hidden rounded-2xl border border-fd-border bg-fd-card text-start shadow-[0_24px_64px_-24px_rgb(0_0_0/0.25)] lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] dark:shadow-[0_32px_96px_-24px_rgb(0_0_0/0.9)]">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-[8%] top-0 z-10 h-px bg-linear-to-r from-transparent via-fd-primary/80 to-transparent"
      />
      <div dir="ltr" className="order-last min-w-0 border-t border-fd-border bg-fd-background lg:order-first lg:border-e lg:border-t-0 rtl:lg:border-e-0 rtl:lg:border-s">
        <HeroCodeTabs
          defaultValue={files[0].path}
          className="my-0 rounded-none border-0 bg-transparent"
        >
          <CodeBlockTabsList className="h-11 border-b border-fd-border">
            {files.map((file) => (
              <CodeBlockTabsTrigger
                key={file.path}
                value={file.path}
                title={file.path}
                className="px-2.5 text-[0.8125rem]"
              >
                <FileJson aria-hidden strokeWidth={1.75} />
                {file.path.replace(".json", "")}
              </CodeBlockTabsTrigger>
            ))}
          </CodeBlockTabsList>
          <div
            className="grid"
            style={{ minHeight: `calc(${lines} * 1.1607rem + 1.75rem)` }}
          >
            {files.map((file) => (
              <CodeBlockTab key={file.path} value={file.path} className="flex flex-col">
                <ServerCodeBlock
                  code={file.code}
                  lang="json"
                  codeblock={{
                    className: "m-0 flex-1 rounded-none border-0 bg-transparent",
                    viewportProps: { className: "max-h-none" },
                  }}
                />
              </CodeBlockTab>
            ))}
          </div>
        </HeroCodeTabs>
      </div>
      <section aria-labelledby="preview-title" className="flex min-w-0 flex-col">
        <PaneHeader>
          <h2
            id="preview-title"
            className="inline-flex items-center gap-2 font-medium text-fd-foreground"
          >
            <span aria-hidden className="relative flex size-1.5">
              <span className="absolute inset-0 rounded-full bg-fd-primary opacity-75 motion-safe:animate-ping" />
              <span className="relative size-1.5 rounded-full bg-fd-primary" />
            </span>
            {t.preview}
          </h2>
          <span className="ms-auto">{t.title}</span>
        </PaneHeader>
        <div className="flex flex-1 flex-col gap-5 p-4 sm:p-5">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="text-xs text-fd-muted-foreground">{t.when}</p>
              <p dir="ltr" className="text-3xl font-semibold tracking-tight text-fd-primary tabular-nums rtl:text-end">
                {num(data.peak.sunspace)} °C
              </p>
            </div>
            <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-fd-muted-foreground">
              <Legend color="var(--color-fd-primary)">{t.sunspace}</Legend>
              <Legend color="var(--outdoor-color)">{t.outdoor}</Legend>
              <Legend color="var(--heat-color)" dashed>
                {t.limit}
              </Legend>
            </ul>
          </div>
          <TemperatureChart data={data} label={t.chartLabel} limitLabel={t.limit} />
          <dl className="grid grid-cols-3 gap-px overflow-hidden rounded-xl border border-fd-border bg-fd-border text-center">
            <Stat label={t.sunspace} value={`${num(data.peak.sunspace)} °C`} />
            <Stat label={t.outdoor} value={`${num(data.peak.outdoor)} °C`} />
            <Stat label={t.ventilation} value={`${num(data.peak.vent, 0)} m³/s`} />
          </dl>
          <VentStartToggle
            caption={t.hoursAbove}
            note={t.note}
            options={[
              { key: "june", label: t.june, value: hours(ventStartRuns.june.hoursAbove) },
              { key: "march", label: t.march, value: hours(ventStartRuns.march.hoursAbove) },
            ]}
          />
        </div>
      </section>
    </div>
  );
}

function PaneHeader({ children }: { children: ReactNode }) {
  return (
    <div className="flex h-11 shrink-0 items-center gap-3 border-b border-fd-border px-4 text-[0.8125rem] text-fd-muted-foreground">
      {children}
    </div>
  );
}

function Legend({
  color,
  dashed = false,
  children,
}: {
  color: string;
  dashed?: boolean;
  children: ReactNode;
}) {
  return (
    <li className="inline-flex items-center gap-1.5">
      <span
        aria-hidden
        className="inline-block h-0 w-4 border-t-2"
        style={{ borderColor: color, borderStyle: dashed ? "dashed" : "solid" }}
      />
      {children}
    </li>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-fd-card px-2 py-3">
      <dt className="text-xs text-fd-muted-foreground">{label}</dt>
      <dd dir="ltr" className="mt-1 text-sm font-semibold text-fd-foreground tabular-nums">{value}</dd>
    </div>
  );
}
