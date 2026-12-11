"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";

/** A one-line command with a copy button. Always left-to-right, like code. */
export function CopyCommand({
  command,
  copyLabel,
  copiedLabel,
}: {
  command: string;
  copyLabel: string;
  copiedLabel: string;
}) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => () => clearTimeout(timer.current), []);

  async function copy() {
    try {
      await navigator.clipboard.writeText(command);
      setCopied(true);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      /* Clipboard unavailable: the command stays selectable. */
    }
  }

  return (
    <div
      dir="ltr"
      className="flex w-full items-center gap-2 rounded-xl border border-fd-border bg-fd-background/70 py-2 ps-4 pe-2 text-start backdrop-blur-sm"
    >
      <span aria-hidden className="font-mono text-sm text-fd-primary select-none">
        $
      </span>
      <code className="min-w-0 flex-1 overflow-x-auto py-1 font-mono text-[13px] whitespace-nowrap text-fd-foreground">
        {command}
      </code>
      <button
        type="button"
        onClick={copy}
        className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg text-fd-muted-foreground transition-colors hover:bg-fd-accent hover:text-fd-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-fd-primary"
        aria-label={copied ? copiedLabel : copyLabel}
        title={copied ? copiedLabel : copyLabel}
      >
        {copied ? (
          <Check aria-hidden strokeWidth={1.75} className="size-4 text-fd-primary" />
        ) : (
          <Copy aria-hidden strokeWidth={1.75} className="size-4" />
        )}
        <span role="status" className="sr-only">
          {copied ? copiedLabel : ""}
        </span>
      </button>
    </div>
  );
}
