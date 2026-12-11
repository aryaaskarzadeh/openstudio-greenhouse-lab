"use client";

import { startTransition, useState, type ReactNode } from "react";
import { CodeBlockTabs } from "fumadocs-ui/components/codeblock";

/** The hero's code tabs. Switching runs in a transition, as in dimah-s3. */
export function HeroCodeTabs({
  defaultValue,
  className,
  children,
}: {
  defaultValue: string;
  className?: string;
  children: ReactNode;
}) {
  const [value, setValue] = useState(defaultValue);

  return (
    <CodeBlockTabs
      value={value}
      onValueChange={(next: string) => startTransition(() => setValue(next))}
      className={className}
    >
      {children}
    </CodeBlockTabs>
  );
}
