import { ChevronDown } from "lucide-react";
import { Fragment } from "react";

type Lang = "en" | "fa";

type Stage = { title: string; file: string; body: string; measure?: string };

const copy: Record<Lang, { label: string; caption: string; stages: Stage[] }> = {
  en: {
    label: "How a simulation flows through OpenStudio and EnergyPlus",
    caption:
      "OpenStudio builds and edits the model; EnergyPlus does the physics. Each kind of measure acts at one point in the chain.",
    stages: [
      { title: "You work in", file: "App · SketchUp · PAT · CLI", body: "Draw, edit and choose measures." },
      { title: "OpenStudio model", file: ".osm + .osw", body: "Geometry, constructions, schedules, loads, HVAC.", measure: "Model measures" },
      { title: "Translate", file: ".idf", body: "The SDK writes an EnergyPlus input file.", measure: "EnergyPlus measures" },
      { title: "Simulate", file: "EnergyPlus + .epw", body: "Heat balance for every zone, every timestep." },
      { title: "Results", file: ".sql · .html · .csv", body: "Energy, temperatures, comfort, sizing.", measure: "Reporting measures" },
    ],
  },
  fa: {
    label: "مسیر یک شبیه‌سازی در OpenStudio و EnergyPlus",
    caption: "OpenStudio مدل را می‌سازد و ویرایش می‌کند؛ محاسبات فیزیکی با EnergyPlus است. هر نوع مژر در یک نقطه از این زنجیره کار می‌کند.",
    stages: [
      { title: "محل کار شما", file: "App · SketchUp · PAT · CLI", body: "ترسیم، ویرایش و انتخاب مژرها." },
      { title: "مدل OpenStudio", file: ".osm + .osw", body: "هندسه، ساختارها، برنامه‌ها، بارها و تأسیسات.", measure: "مژرهای مدل" },
      { title: "ترجمه", file: ".idf", body: "SDK فایل ورودی EnergyPlus را می‌نویسد.", measure: "مژرهای EnergyPlus" },
      { title: "شبیه‌سازی", file: "EnergyPlus + .epw", body: "موازنهٔ حرارتی هر زون در هر گام زمانی." },
      { title: "نتایج", file: ".sql · .html · .csv", body: "انرژی، دما، آسایش و ابعاد تجهیزات.", measure: "مژرهای گزارشی" },
    ],
  },
};

/**
 * The OpenStudio pipeline, from interface to results, as five stages with the
 * measure type that acts at each. Plain HTML, one row per stage, so it fits
 * the docs column and phones and mirrors in RTL; file names stay left to right.
 */
export function OpenStudioDiagram({ lang = "en" }: { lang?: Lang }) {
  const t = copy[lang];
  return (
    <figure className="not-prose my-8" role="group" aria-label={t.label}>
      <div role="list" className="flex flex-col items-stretch">
        {t.stages.map((stage, i) => (
          <Fragment key={stage.title}>
            {i > 0 ? (
              <div aria-hidden className="flex justify-center py-0.5 text-fd-muted-foreground">
                <ChevronDown className="size-4" />
              </div>
            ) : null}
            <div
              role="listitem"
              className="grid gap-x-4 gap-y-2 rounded-xl border border-fd-border bg-fd-card px-4 py-3 sm:grid-cols-[14rem_minmax(0,1fr)_auto] sm:items-center"
            >
              <div className="flex min-w-0 flex-col items-start gap-1.5">
                <span className="flex items-center gap-2 text-sm font-semibold text-fd-foreground">
                  <span className="grid size-5 shrink-0 place-items-center rounded-full bg-fd-primary/15 text-xs font-semibold text-fd-primary">
                    {(i + 1).toLocaleString(lang === "fa" ? "fa-IR" : "en-US")}
                  </span>
                  {stage.title}
                </span>
                <code dir="ltr" className="rounded-md bg-fd-muted px-1.5 py-0.5 font-mono text-[0.78rem] whitespace-nowrap text-fd-foreground">
                  {stage.file}
                </code>
              </div>
              <span className="text-sm leading-snug text-pretty text-fd-muted-foreground">{stage.body}</span>
              {stage.measure ? (
                <span className="justify-self-start rounded-full border border-fd-primary/30 bg-fd-primary/10 px-2.5 py-0.5 text-xs font-medium whitespace-nowrap text-fd-primary sm:justify-self-end">
                  {stage.measure}
                </span>
              ) : (
                <span aria-hidden className="hidden sm:block" />
              )}
            </div>
          </Fragment>
        ))}
      </div>
      <figcaption className="mt-3 px-2 text-center text-sm text-pretty text-fd-muted-foreground">{t.caption}</figcaption>
    </figure>
  );
}
