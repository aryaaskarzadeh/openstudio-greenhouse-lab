"use client";

import { useState } from "react";
import { cn } from "cn";

type Option = { key: string; label: string; value: string };

/**
 * Switches between two saved simulations that differ only in one input, and
 * shows the matching annual result.
 */
export function VentStartToggle({
  options,
  caption,
  note,
}: {
  options: [Option, Option];
  caption: string;
  note: string;
}) {
  const [active, setActive] = useState(options[0].key);
  const current = options.find((o) => o.key === active) ?? options[0];

  return (
    <div className="flex flex-col gap-3">
      <div
        role="radiogroup"
        aria-label={caption}
        className="inline-flex self-start rounded-lg border border-fd-border bg-fd-muted/60 p-0.5 text-xs font-medium"
      >
        {options.map((option) => (
          <button
            key={option.key}
            type="button"
            role="radio"
            aria-checked={option.key === active}
            onClick={() => setActive(option.key)}
            className={cn(
              "rounded-md px-2.5 py-1 transition-colors",
              option.key === active
                ? "bg-fd-background text-fd-foreground shadow-xs"
                : "text-fd-muted-foreground hover:text-fd-foreground",
            )}
          >
            {option.label}
          </button>
        ))}
      </div>
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-xs text-fd-muted-foreground">{caption}</span>
        <span
          aria-live="polite"
          className="text-lg font-semibold text-fd-foreground tabular-nums"
        >
          {current.value}
        </span>
      </div>
      <p className="text-xs leading-5 text-pretty text-fd-muted-foreground">{note}</p>
    </div>
  );
}
