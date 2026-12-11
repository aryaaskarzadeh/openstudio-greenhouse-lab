import { readFileSync } from "node:fs";
import { join } from "node:path";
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
    input: "Input",
    type: "Type",
    default: "Default",
    studio: "Studio 01",
    help: "What it controls",
    fromModel: "from the model",
    none: "—",
  },
  fa: {
    input: "ورودی",
    type: "نوع",
    default: "پیش‌فرض",
    studio: "استودیو ۰۱",
    help: "کاربرد",
    fromModel: "از مدل",
    none: "—",
  },
} as const;

function show(value: unknown): string {
  if (value === undefined || value === null) return "";
  return typeof value === "string" ? value : JSON.stringify(value);
}

/** The inputs of one measure: type, default, the Studio 01 value and help. */
export function MeasureArguments({ measure, lang = "en" }: { measure: string; lang?: Locale }) {
  const { registry, persian } = load();
  const step = registry.steps.find((s) => s.measure_dir_name === measure);
  if (!step) throw new Error(`Unknown measure: ${measure}`);
  const t = labels[lang];

  return (
    <div className="not-prose my-6 overflow-x-auto rounded-xl border border-fd-border">
      <table className="w-full border-collapse text-sm">
        <thead className="bg-fd-muted/60 text-start text-xs text-fd-muted-foreground">
          <tr>
            <th className="px-3 py-2 text-start font-medium">{t.input}</th>
            <th className="px-3 py-2 text-start font-medium">{t.default}</th>
            <th className="px-3 py-2 text-start font-medium">{t.studio}</th>
            <th className="px-3 py-2 text-start font-medium">{t.help}</th>
          </tr>
        </thead>
        <tbody>
          {step.arguments.map((arg) => {
            const example = step.example_arguments[arg.name];
            return (
              <tr key={arg.name} id={`arg-${arg.name}`} className="scroll-mt-20 border-t border-fd-border align-top">
                <td className="px-3 py-2.5" dir="ltr">
                  <code className="rounded bg-fd-muted px-1 py-0.5 font-mono text-[0.8125rem] text-fd-foreground">
                    {arg.name}
                  </code>
                  <div className="mt-1 text-xs text-fd-muted-foreground">{arg.type}</div>
                </td>
                <td className="px-3 py-2.5 font-mono text-[0.8125rem]" dir="ltr">
                  {arg.model_dependent ? (
                    <span className="font-sans text-fd-muted-foreground">{t.fromModel}</span>
                  ) : (
                    show(arg.default) || t.none
                  )}
                  {arg.choices ? (
                    <div className="mt-1 font-sans text-xs text-fd-muted-foreground">
                      {arg.choices.join(" · ")}
                    </div>
                  ) : null}
                </td>
                <td className="px-3 py-2.5 font-mono text-[0.8125rem] text-fd-primary" dir="ltr">
                  {example === undefined ? <span className="text-fd-muted-foreground">{t.none}</span> : show(example)}
                </td>
                <td className="px-3 py-2.5 leading-6 text-pretty">
                  <span dir="ltr" className="block text-xs font-medium text-fd-muted-foreground rtl:text-end">
                    {arg.display_name}
                  </span>
                  {lang === "fa" ? (persian[arg.name] ?? arg.description) : arg.description}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
