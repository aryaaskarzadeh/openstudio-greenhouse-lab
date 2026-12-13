"use client";

import { Fragment, useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";

const ISOLATE = /(https?:\/\/[^\s،؛»)]+|\S*\.osm\b|\.epw\b|\bEPW\b)/gi;

/**
 * A prompt to paste into a coding agent: wrapping body text with a copy
 * button. Pass the prompt as `text`; `dir="rtl"` for Persian pages. URLs and
 * file names are shown as left-to-right isolates, but the copy button always
 * copies the original `text` unchanged.
 */
export function PromptBox({ text, dir = "ltr" }: { text: string; dir?: "ltr" | "rtl" }) {
  const fa = dir === "rtl";
  const label = fa ? "پرامپت" : "Prompt";
  const copyLabel = fa ? "کپی" : "Copy";
  const copiedLabel = fa ? "کپی شد" : "Copied";
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => () => clearTimeout(timer.current), []);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      /* Clipboard unavailable: the text stays selectable. */
    }
  }

  const parts = text.split(ISOLATE);

  return (
    <div dir={dir} className="not-prose my-6 rounded-xl border border-fd-border bg-fd-card text-fd-card-foreground">
      <div className="flex items-center justify-between gap-2 border-b border-fd-border py-1.5 ps-4 pe-2">
        <span className="text-xs font-medium text-fd-muted-foreground">{label}</span>
        <button
          type="button"
          onClick={copy}
          className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2 text-xs text-fd-muted-foreground transition-colors hover:bg-fd-accent hover:text-fd-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-fd-primary"
          aria-label={copied ? copiedLabel : copyLabel}
        >
          {copied ? (
            <Check aria-hidden strokeWidth={1.75} className="size-4 text-fd-primary" />
          ) : (
            <Copy aria-hidden strokeWidth={1.75} className="size-4" />
          )}
          <span aria-hidden>{copied ? copiedLabel : copyLabel}</span>
          <span role="status" className="sr-only">
            {copied ? copiedLabel : ""}
          </span>
        </button>
      </div>
      <p className="m-0 px-4 py-3 text-[15px] leading-7 break-words whitespace-pre-wrap text-fd-foreground">
        {parts.map((part, i) =>
          i % 2 === 1 ? (
            <bdi key={i} dir="ltr" className="whitespace-nowrap [&:has(wbr)]:whitespace-normal">
              {/^https?:/i.test(part)
                ? part.split(/(?<=[/.-])/).map((seg, j) => (
                    <Fragment key={j}>
                      {seg}
                      <wbr />
                    </Fragment>
                  ))
                : part}
            </bdi>
          ) : (
            <Fragment key={i}>{part}</Fragment>
          ),
        )}
      </p>
    </div>
  );
}
