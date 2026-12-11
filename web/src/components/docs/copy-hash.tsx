"use client";

import { Check, Copy } from "lucide-react";
import { useEffect, useRef, useState } from "react";

/**
 * A SHA-256 as a small chip: shows the first characters, the full value on
 * hover and focus (`title`), and copies the whole value on click.
 */
export function CopyHash({ hash, label, copied }: { hash: string; label: string; copied: string }) {
  const [done, setDone] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  return (
    <button
      type="button"
      dir="ltr"
      title={`SHA-256 ${hash}`}
      aria-label={`${label} ${hash}`}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(hash);
        } catch {
          return;
        }
        setDone(true);
        clearTimeout(timer.current);
        timer.current = setTimeout(() => setDone(false), 1800);
      }}
      className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-fd-border bg-fd-background px-2 py-1 font-mono text-[11px] text-fd-muted-foreground transition-colors hover:border-fd-primary/40 hover:text-fd-foreground focus-visible:outline-2 focus-visible:outline-fd-primary"
    >
      {done ? <Check aria-hidden className="size-3 text-fd-primary" /> : <Copy aria-hidden className="size-3" />}
      <span>{done ? copied : `SHA-256 ${hash.slice(0, 8)}`}</span>
      <span aria-live="polite" className="sr-only">
        {done ? copied : ""}
      </span>
    </button>
  );
}
