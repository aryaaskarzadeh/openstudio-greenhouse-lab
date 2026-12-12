import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cn } from "cn";
import { Database, Link2 } from "lucide-react";
import type { Locale } from "@/lib/i18n";

type Argument = {
  name: string;
  display_name: string;
  type: string;
  description: string;
  default: unknown;
  required: boolean;
  model_dependent: boolean;
  choices?: string[];
};

type Registry = {
  steps: {
    measure_dir_name: string;
    arguments: Argument[];
    example_arguments: Record<string, unknown>;
  }[];
};

/**
 * `measures.json` as `build_site.py` writes it from each `measure.xml`, so
 * the table always matches the shipped measures. Persian help text comes from
 * `site/inputs-fa.json`, which the build checks covers every input.
 */
function load() {
  const registry = JSON.parse(
    readFileSync(join(process.cwd(), "public", "measures.json"), "utf8"),
  ) as Registry;
  const persian = JSON.parse(
    readFileSync(join(process.cwd(), "..", "site", "inputs-fa.json"), "utf8"),
  ) as Record<string, string>;
  return { registry, persian };
}

const labels = {
  en: {
    default: "Default",
    studio: "Studio 01",
    fromModel: "from the model",
    modelHint: "Read from the model when it runs",
    required: "required",
    choices: "Choices",
    link: "Link to this input",
    none: "—",
  },
  fa: {
    default: "پیش‌فرض",
    studio: "استودیو ۰۱",
    fromModel: "از مدل",
    modelHint: "هنگام اجرا از مدل خوانده می‌شود",
    required: "الزامی",
    choices: "گزینه‌ها",
    link: "پیوند به این ورودی",
    none: "—",
  },
} as const;

function show(value: unknown): string {
  if (value === undefined || value === null) return "";
  return typeof value === "string" ? value : JSON.stringify(value);
}

const typeTone: Record<string, string> = {
  Double: "bg-(--cool-color)/10 text-(--cool-color)",
  Integer: "bg-(--cool-color)/10 text-(--cool-color)",
  Boolean: "bg-(--heat-color)/10 text-(--heat-color)",
  Choice: "bg-fd-primary/10 text-fd-primary",
};

function Chip({ label, children, tone = "muted" }: { label: string; children: React.ReactNode; tone?: "muted" | "primary" }) {
  return (
    <span className="inline-flex max-w-full items-center overflow-hidden rounded-md border border-fd-border text-xs">
      <span className="bg-fd-muted/60 px-1.5 py-0.5 text-fd-muted-foreground">{label}</span>
      <span dir="ltr" className={cn("min-w-0 px-1.5 py-0.5 font-mono text-[0.8125rem] [overflow-wrap:anywhere] [word-break:break-word]", tone === "primary" ? "bg-fd-primary/10 text-fd-primary" : "bg-fd-background text-fd-foreground")}>
        {children}
      </span>
    </span>
  );
}

/** The inputs of one measure: type, default, the Studio 01 value and help. A card per input, so it reads the same on a phone. */
export function MeasureArguments({ measure, lang = "en" }: { measure: string; lang?: Locale }) {
  const { registry, persian } = load();
  const step = registry.steps.find((s) => s.measure_dir_name === measure);
  if (!step) throw new Error(`Unknown measure: ${measure}`);
  const t = labels[lang];

  return (
    <ul className="not-prose my-6 divide-y divide-fd-border overflow-hidden rounded-xl border border-fd-border bg-fd-card/40">
      {step.arguments.map((arg) => {
        const example = step.example_arguments[arg.name];
        const def = show(arg.default);
        return (
          <li key={arg.name} id={`arg-${arg.name}`} className="group/arg scroll-mt-20 px-4 py-3.5 target:bg-fd-primary/5 sm:grid sm:grid-cols-[minmax(0,15rem)_minmax(0,1fr)] sm:gap-x-6">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 sm:block sm:space-y-1.5" dir="ltr">
              <div className="flex items-center gap-1.5">
                <a
                  href={`#arg-${arg.name}`}
                  aria-label={`${t.link}: ${arg.name}`}
                  className="rounded font-mono text-[0.8125rem] font-medium text-fd-foreground hover:underline focus-visible:outline-2 focus-visible:outline-fd-primary"
                >
                  <code className="rounded bg-fd-muted px-1 py-0.5">{arg.name}</code>
                </a>
                <Link2 aria-hidden className="size-3.5 text-fd-muted-foreground opacity-0 transition-opacity group-hover/arg:opacity-100 group-target/arg:opacity-100" />
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-medium", typeTone[arg.type] ?? "bg-fd-muted text-fd-muted-foreground")}>{arg.type}</span>
                {arg.required ? <span className="rounded-full bg-fd-muted px-2 py-0.5 text-[11px] text-fd-muted-foreground">{t.required}</span> : null}
              </div>
            </div>
            <div className="mt-2 min-w-0 sm:mt-0">
              <span dir="ltr" className="block text-xs font-medium text-fd-muted-foreground rtl:text-end">
                {arg.display_name}
              </span>
              <p className="mt-0.5 text-sm leading-6 text-pretty">{lang === "fa" ? (persian[arg.name] ?? arg.description) : arg.description}</p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {arg.model_dependent ? (
                  <span title={t.modelHint} className="inline-flex items-center gap-1 rounded-md border border-dashed border-fd-border px-1.5 py-0.5 text-xs text-fd-muted-foreground">
                    <Database aria-hidden className="size-3" />
                    {t.fromModel}
                  </span>
                ) : (
                  <Chip label={t.default}>{def || t.none}</Chip>
                )}
                {example !== undefined ? (
                  <Chip label={t.studio} tone="primary">
                    {show(example)}
                  </Chip>
                ) : null}
              </div>
              {arg.choices?.length ? (
                <div dir="ltr" className="mt-2 flex flex-wrap items-center gap-1">
                  <span className="me-1 font-sans text-xs text-fd-muted-foreground">{t.choices}</span>
                  {arg.choices.map((c) => (
                    <code key={c} className="rounded bg-fd-muted px-1 py-0.5 font-mono text-[11px]">
                      {c}
                    </code>
                  ))}
                </div>
              ) : null}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
