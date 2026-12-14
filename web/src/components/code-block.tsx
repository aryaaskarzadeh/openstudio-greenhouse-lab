"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type ComponentProps } from "react";
import { cn } from "cn";
import { Check, Clipboard } from "lucide-react";
import { CodeBlock } from "fumadocs-ui/components/codeblock";
import { copyText } from "@/lib/copy-text";

type State = "idle" | "copied" | "selected";

const labels = {
  en: { idle: "Copy", copied: "Copied", selected: "Selected: press Ctrl+C to copy" },
  fa: { idle: "کپی", copied: "کپی شد", selected: "متن انتخاب شد: برای کپی Ctrl+C را بزنید" },
} as const;

// The page language, read after hydration: code blocks are rendered without it.
const subscribe = () => () => {};
const pageLang = () => (document.documentElement.lang === "fa" ? "fa" : "en");
const serverLang = () => "en" as const;

/** The text of a code block, with the lines Fumadocs marks to ignore left out. */
function codeText(pre: HTMLPreElement) {
  const clone = pre.cloneNode(true) as HTMLPreElement;
  clone.querySelectorAll(".nd-copy-ignore").forEach((node) => node.replaceWith("\n"));
  return clone.textContent ?? "";
}

function CopyButton() {
  const ref = useRef<HTMLButtonElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const [state, setState] = useState<State>("idle");
  const t = labels[useSyncExternalStore(subscribe, pageLang, serverLang)];

  useEffect(() => () => window.clearTimeout(timer.current), []);

  async function onClick() {
    const pre = ref.current?.closest("figure")?.querySelector("pre");
    if (!pre) return;
    window.clearTimeout(timer.current);
    const copied = await copyText(codeText(pre));
    if (!copied) {
      // Neither way to copy worked: select the code so Ctrl+C or a long
      // press copies it.
      window.getSelection()?.selectAllChildren(pre);
    }
    setState(copied ? "copied" : "selected");
    timer.current = window.setTimeout(() => setState("idle"), copied ? 1500 : 4000);
  }

  return (
    <button
      ref={ref}
      type="button"
      onClick={onClick}
      title={t[state]}
      aria-label={t.idle}
      data-checked={state === "copied" || undefined}
      className="inline-flex size-8 items-center justify-center rounded-md transition-colors hover:bg-fd-accent hover:text-fd-accent-foreground focus-visible:outline-2 focus-visible:outline-fd-ring data-checked:text-fd-accent-foreground sm:size-7 [&_svg]:size-3.5"
    >
      {state === "copied" ? <Check aria-hidden /> : <Clipboard aria-hidden />}
      <span className="sr-only" aria-live="polite">
        {state === "idle" ? "" : t[state]}
      </span>
    </button>
  );
}

/**
 * Fumadocs' code block with a copy button that also works where the Clipboard
 * API is refused, and with room kept for the button so a long command never
 * runs under it.
 */
export function SiteCodeBlock({ viewportProps, title, ...props }: ComponentProps<typeof CodeBlock>) {
  return (
    <CodeBlock
      {...props}
      title={title}
      allowCopy={false}
      viewportProps={{
        ...viewportProps,
        className: cn(!title && "me-10", viewportProps?.className),
      }}
      Actions={({ className }) => (
        <div className={className}>
          <CopyButton />
        </div>
      )}
    />
  );
}
