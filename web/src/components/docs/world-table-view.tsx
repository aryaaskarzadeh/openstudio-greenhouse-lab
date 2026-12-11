"use client";

import { ArrowDown, ArrowUp, ChevronsUpDown } from "lucide-react";
import { useMemo, useState } from "react";
import { cn } from "cn";

export type WorldRow = {
  key: string;
  name: string;
  country: string;
  outdoor: number;
  /** without, with for each metric, in column order. */
  pairs: [number, number][];
};

export type WorldColumn = { label: string; digits: number; /** true when a lower value is better. */ lowerIsBetter: boolean };

type Sort = { col: number; dir: 1 | -1 }; // col -2 city, -1 outdoor mean, >=0 pair column (sorted on the "with" value)

/** Sortable table of cities, `without → with` per metric with a delta pill. Sticky city column for narrow screens. */
export function WorldTableView({
  rows,
  columns,
  cityLabel,
  outdoorLabel,
  locale,
}: {
  rows: WorldRow[];
  columns: WorldColumn[];
  cityLabel: string;
  outdoorLabel: string;
  locale: string;
}) {
  const [sort, setSort] = useState<Sort | null>(null);
  const n = (v: number, d = 0) => v.toLocaleString(locale, { maximumFractionDigits: d, minimumFractionDigits: d });

  const sorted = useMemo(() => {
    if (!sort) return rows;
    const val = (r: WorldRow) => (sort.col === -1 ? r.outdoor : r.pairs[sort.col][1]);
    return [...rows].sort((a, b) =>
      sort.col === -2 ? sort.dir * a.name.localeCompare(b.name, locale) : sort.dir * (val(a) - val(b)),
    );
  }, [rows, sort, locale]);

  const toggle = (col: number) =>
    setSort((s) => (s?.col === col ? (s.dir === 1 ? { col, dir: -1 } : null) : { col, dir: col === -2 ? 1 : -1 }));

  const Head = ({ col, children }: { col: number; children: React.ReactNode }) => {
    const active = sort?.col === col;
    const Icon = !active ? ChevronsUpDown : sort.dir === 1 ? ArrowUp : ArrowDown;
    return (
      <th
        scope="col"
        aria-sort={!active ? "none" : sort.dir === 1 ? "ascending" : "descending"}
        className={cn("p-0 text-start font-medium", col === -2 && "sticky start-0 z-10 bg-fd-muted")}
      >
        <button
          type="button"
          onClick={() => toggle(col)}
          className="flex w-full items-center gap-1 px-3 py-2 text-start text-xs font-medium transition-colors hover:text-fd-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-fd-primary"
        >
          <span>{children}</span>
          <Icon aria-hidden className={cn("size-3 shrink-0", active ? "text-fd-primary" : "opacity-50")} />
        </button>
      </th>
    );
  };

  return (
    <div className="not-prose my-6 overflow-x-auto rounded-xl border border-fd-border">
      <table className="w-full border-collapse text-sm">
        <thead className="bg-fd-muted text-fd-muted-foreground">
          <tr>
            <Head col={-2}>{cityLabel}</Head>
            <Head col={-1}>{outdoorLabel}</Head>
            {columns.map((c, i) => (
              <Head key={c.label} col={i}>
                {c.label}
              </Head>
            ))}
          </tr>
        </thead>
        <tbody>
          {sorted.map((r) => (
            <tr key={r.key} className="group border-t border-fd-border hover:bg-fd-muted/40">
              <th scope="row" className="sticky start-0 z-10 bg-fd-background px-3 py-2 text-start font-normal group-hover:bg-fd-muted">
                <span className="block font-medium whitespace-nowrap">{r.name}</span>
                <span className="block text-xs whitespace-nowrap text-fd-muted-foreground">{r.country}</span>
              </th>
              <td className="px-3 py-2 whitespace-nowrap tabular-nums" dir="ltr">
                {n(r.outdoor, 1)} °C
              </td>
              {r.pairs.map(([a, b], i) => {
                const col = columns[i];
                const d = b - a;
                const eps = 0.5 * 10 ** -col.digits;
                const flat = Math.abs(d) < eps;
                const good = col.lowerIsBetter ? d < 0 : d > 0;
                return (
                  <td key={col.label} className="px-3 py-2" dir="ltr">
                    <span className="flex flex-col gap-1 whitespace-nowrap tabular-nums">
                      <span>
                        <span className="text-fd-muted-foreground">{n(a, col.digits)}</span> → <strong className="font-semibold">{n(b, col.digits)}</strong>
                      </span>
                      <span
                        className={cn(
                          "w-fit rounded-full px-1.5 py-px text-[11px] font-medium",
                          flat ? "bg-fd-muted text-fd-muted-foreground" : good ? "bg-fd-primary/10 text-fd-primary" : "bg-(--heat-color)/10 text-(--heat-color)",
                        )}
                      >
                        {flat ? "0" : `${d > 0 ? "+" : "−"}${n(Math.abs(d), col.digits)}`}
                      </span>
                    </span>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
