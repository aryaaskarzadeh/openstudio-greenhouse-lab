import { cn } from "cn";

/** The greenhouse mark from `site/icon.svg`, drawn in the brand color. */
export function Logo({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cn("size-5 shrink-0 text-fd-primary", className)}
    >
      <path d="M2 10 12 2l10 8v11H2zM2 10h20M12 2v8m0 11v-4m0 2c-4 0-5-3-5-5 3 0 5 2 5 5Zm0-2c0-3 2-5 5-5 0 3-2 5-5 5Z" />
    </svg>
  );
}
